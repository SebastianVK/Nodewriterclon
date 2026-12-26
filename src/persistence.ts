/**
 * Persistencia en disco (Fase 2).
 *
 * - En Tauri: cada proyecto vive en `projects/<id>/project.json` (formato
 *   backup v1) y sus imágenes en `projects/<id>/images/`. Los ajustes
 *   (tema, modo, anclaje, ruta y último proyecto) siguen en localStorage bajo
 *   `storygraph-settings`.
 * - En navegador: no hace nada especial; el store sigue usando
 *   localStorage (`storygraph-v2`) + Dexie como siempre.
 *
 * Autosave: debounce de 800 ms por proyecto, cola serial por id, reintentos y
 * flush al cerrar la ventana. La migración one-shot copia los datos de
 * localStorage + Dexie sin borrar el origen.
 */

import { exportBackup, parseBackupJson } from './backup';
import { blobToBase64 } from './base64';
import {
  collectImgIds,
  flushPendingImageWrites,
  getLegacyImages,
  setActiveProjectId,
} from './images';
import { useStore, type StoryState } from './store';
import { isTauri, tauriStorage } from './tauri';
import { nowIso, uid, type Card, type Connection, type Project } from './types';

const LEGACY_KEY = 'storygraph-v2';
const SAVE_DEBOUNCE_MS = 800;
const RETRY_MS = 4000;
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

type Settings = {
  theme?: 'dark' | 'light';
  mode?: 'glass' | 'performance';
  linkAnchor?: 'anchored' | 'floating';
  linkRoute?: 'curved' | 'orthogonal';
};

interface LegacyState extends Settings {
  projects?: unknown;
  cards?: unknown;
  connections?: unknown;
  codex?: unknown;
  projectName?: unknown;
  currentId?: unknown;
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/* ---------------- lectura de datos web antiguos ---------------- */

function readLegacyWebState(): LegacyState | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(LEGACY_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const record = parsed as Record<string, unknown>;
    const state = record.state && typeof record.state === 'object' ? record.state : record;
    return state as LegacyState;
  } catch {
    return null;
  }
}

function settingsFromLegacy(state: LegacyState | null): Settings {
  const out: Settings = {};
  if (!state) return out;
  if (state.theme === 'dark' || state.theme === 'light') out.theme = state.theme;
  if (state.mode === 'glass' || state.mode === 'performance') out.mode = state.mode;
  if (state.linkAnchor === 'anchored' || state.linkAnchor === 'floating') {
    out.linkAnchor = state.linkAnchor;
  }
  if (state.linkRoute === 'curved' || state.linkRoute === 'orthogonal') {
    out.linkRoute = state.linkRoute;
  }
  return out;
}

function legacyCurrentId(state: LegacyState | null): string | null {
  return state && typeof state.currentId === 'string' ? state.currentId : null;
}

function sanitizeProject(raw: unknown): Project | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === 'string' ? o.id : '';
  if (!ID_RE.test(id)) return null;
  const t = nowIso();
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const cards: Card[] = list(o.cards).map((r) => {
    const c = (r ?? {}) as Record<string, unknown>;
    return {
      ...(c as Partial<Card>),
      id: typeof c.id === 'string' ? c.id : uid(),
      title: typeof c.title === 'string' ? c.title : '',
      summary: typeof c.summary === 'string' ? c.summary : '',
      content: typeof c.content === 'string' ? c.content : '',
      color: typeof c.color === 'string' ? c.color : '#64748B',
      icon: typeof c.icon === 'string' ? c.icon : null,
      tags: Array.isArray(c.tags) ? c.tags.map((x) => String(x)) : [],
      x: typeof c.x === 'number' && Number.isFinite(c.x) ? c.x : 0,
      y: typeof c.y === 'number' && Number.isFinite(c.y) ? c.y : 0,
      type: c.type === 'start' ? 'start' : 'normal',
      groupId: c.groupId == null ? null : String(c.groupId),
      deletedAt: typeof c.deletedAt === 'string' ? c.deletedAt : null,
    } as Card;
  });
  const connections = list(o.connections).map((r) => {
    const c = (r ?? {}) as Record<string, unknown>;
    const conn: Connection = {
      id: typeof c.id === 'string' ? c.id : uid(),
      source: String(c.source ?? ''),
      target: String(c.target ?? ''),
      sourceHandle: typeof c.sourceHandle === 'string' ? c.sourceHandle : null,
      targetHandle: typeof c.targetHandle === 'string' ? c.targetHandle : null,
    };
    if (typeof c.elbow === 'number' && Number.isFinite(c.elbow)) conn.elbow = c.elbow;
    return conn;
  });
  return {
    ...(o as Partial<Project>),
    id,
    name: typeof o.name === 'string' && o.name.trim() ? o.name : 'Sin nombre',
    icon: typeof o.icon === 'string' ? o.icon : null,
    cards,
    connections,
    groups: list(o.groups) as Project['groups'],
    codex: list(o.codex) as Project['codex'],
    revisions: list(o.revisions) as Project['revisions'],
    createdAt: typeof o.createdAt === 'string' ? o.createdAt : t,
    updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : t,
  };
}

/** Proyectos del estado web (formato v2 multiproyecto o v1 proyecto único). */
function legacyProjectsFromState(state: LegacyState | null): Project[] {
  if (!state) return [];
  if (Array.isArray(state.projects)) {
    const out: Project[] = [];
    const seen = new Set<string>();
    for (const raw of state.projects) {
      const p = sanitizeProject(raw);
      if (!p) throw new Error('Hay un proyecto antiguo con un id inválido en el almacenamiento web.');
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      out.push(p);
    }
    return out;
  }
  // Formato v1: un único proyecto con `cards` en la raíz.
  if (Array.isArray(state.cards)) {
    const t = nowIso();
    const cards = (state.cards as Card[]).map((c) => ({
      ...c,
      icon: (c as Partial<Card>).icon ?? null,
      groupId: (c as Partial<Card>).groupId ?? null,
      deletedAt: (c as Partial<Card>).deletedAt ?? null,
    }));
    const codex = (Array.isArray(state.codex) ? state.codex : []).map((e) => {
      const entry = e as { type?: string };
      return { ...(e as object), type: entry.type === 'event' ? 'other' : entry.type };
    });
    const migrated: Project = {
      id: uid(),
      name: typeof state.projectName === 'string' && state.projectName ? state.projectName : 'Mi historia',
      icon: null,
      cards: cards.length > 0 ? cards : [],
      connections: (Array.isArray(state.connections) ? state.connections : []) as Connection[],
      groups: [],
      codex: codex as Project['codex'],
      revisions: [],
      createdAt: t,
      updatedAt: t,
    };
    return [migrated];
  }
  return [];
}

function countsOf(p: Project): string {
  return JSON.stringify([
    p.cards.length,
    p.connections.length,
    p.groups.length,
    p.codex.length,
    p.revisions.length,
  ]);
}

/* ---------------- migración one-shot ---------------- */

async function migrateFromWeb(): Promise<{
  settings: Settings;
  currentId: string | null;
}> {
  const state = readLegacyWebState();
  const legacyProjects = legacyProjectsFromState(state);

  // Proyectos que ya estén en disco (reintento tras un fallo a medias) no se pisan.
  const disk = await tauriStorage.listProjects();
  const diskIds = new Set(disk.map((s) => s.id));
  const written: Project[] = [];
  for (const project of legacyProjects) {
    if (diskIds.has(project.id)) continue;
    await tauriStorage.saveProject(project.id, exportBackup(project));
    written.push(project);
    diskIds.add(project.id);
  }

  // Verificar contadores de lo que acabamos de escribir.
  for (const project of written) {
    const loaded = await tauriStorage.loadProject(project.id);
    const parsed = parseBackupJson(loaded.json).project;
    if (parsed.id !== project.id || countsOf(parsed) !== countsOf(project)) {
      throw new Error(
        `La verificación del proyecto "${project.name}" falló tras escribir ${project.id} en disco.`,
      );
    }
  }

  // Imágenes: cada imagen antigua se copia a los proyectos que la referencian;
  // las huérfanas van al primer proyecto para no perderlas.
  const legacyImages = await getLegacyImages();
  const refsByProject = new Map<string, Set<string>>();
  for (const p of legacyProjects) {
    const set = new Set<string>();
    for (const c of p.cards) for (const id of collectImgIds(c.content)) set.add(id);
    refsByProject.set(p.id, set);
  }
  const firstProjectId = legacyProjects[0]?.id ?? null;
  const expected = new Map<string, Map<string, number>>();
  let imageCopies = 0;
  let imageBytes = 0;

  for (const img of legacyImages) {
    if (!ID_RE.test(img.id)) {
      throw new Error(`Hay una imagen antigua con un id inválido: ${img.id}`);
    }
    const targets: string[] = [];
    for (const p of legacyProjects) {
      if (refsByProject.get(p.id)?.has(img.id)) targets.push(p.id);
    }
    if (targets.length === 0 && firstProjectId) targets.push(firstProjectId);
    if (targets.length === 0) continue;

    const mime = img.mime || img.blob.type || 'image/png';
    let ext = (img.ext || '').trim().toLowerCase().replace(/^\./, '');
    if (!['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'].includes(ext)) {
      if (mime === 'image/jpeg') ext = 'jpg';
      else if (mime === 'image/webp') ext = 'webp';
      else if (mime === 'image/gif') ext = 'gif';
      else ext = 'png';
    }
    const b64 = await blobToBase64(img.blob);
    const size = img.blob.size;
    for (const pid of targets) {
      await tauriStorage.putImage(pid, img.id, ext, b64);
      imageCopies++;
      imageBytes += size;
      let byId = expected.get(pid);
      if (!byId) {
        byId = new Map();
        expected.set(pid, byId);
      }
      byId.set(img.id, size);
    }
  }

  // Verificar que cada imagen quedó con su tamaño real.
  for (const [pid, byId] of expected) {
    const infos = await tauriStorage.listImages(pid);
    const sizes = new Map(infos.map((i) => [i.id, i.bytes]));
    for (const [imgId, size] of byId) {
      if (!sizes.has(imgId)) {
        throw new Error(`La imagen ${imgId} no se escribió en el proyecto ${pid}.`);
      }
      const actual = sizes.get(imgId)!;
      if (actual !== size) {
        throw new Error(
          `La imagen ${imgId} del proyecto ${pid} quedó con ${actual} bytes (esperado ${size}).`,
        );
      }
    }
  }

  await tauriStorage.markMigrated({
    source: 'web-localstorage+dexie',
    projects: legacyProjects.length,
    projectsWritten: written.length,
    images: legacyImages.length,
    imageCopies,
    imageBytes,
  });

  return {
    settings: settingsFromLegacy(state),
    currentId: legacyCurrentId(state),
  };
}

/* ---------------- carga desde disco ---------------- */

async function loadProjectsFromDisk(): Promise<Project[]> {
  const summaries = await tauriStorage.listProjects();
  const projects: Project[] = [];
  for (const summary of summaries) {
    let loaded;
    try {
      loaded = await tauriStorage.loadProject(summary.id);
    } catch (err) {
      throw new Error(`No se pudo cargar el proyecto "${summary.name}" (${summary.id}): ${errText(err)}`);
    }
    let project: Project;
    try {
      project = parseBackupJson(loaded.json).project;
    } catch (err) {
      throw new Error(`El project.json de "${summary.name}" (${summary.id}) no es válido: ${errText(err)}`);
    }
    if (project.id !== summary.id) {
      throw new Error(
        `El proyecto en la carpeta ${summary.id} tiene otro id interno (${project.id}).`,
      );
    }
    projects.push(project);
  }
  // list_projects ya los devuelve por updatedAt descendente; conservamos ese orden.
  return projects;
}

/* ---------------- autosave en cola ---------------- */

let autosaveAttached = false;
let closing = false;
let allowClose = false;
let flushErrors: string[] | null = null;

const dirty = new Set<string>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
const queues = new Map<string, Promise<void>>();
const saveErrors = new Map<string, string>();
const pendingDeletes = new Set<string>();

function enqueue(id: string, op: () => Promise<void>): Promise<void> {
  const prev = queues.get(id) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(op).catch((err: unknown) => {
    const msg = errText(err);
    console.error(`[StoryGraph] Error en la cola de ${id}:`, msg);
    if (flushErrors) flushErrors.push(msg);
  });
  queues.set(id, next);
  void next.then(() => {
    if (queues.get(id) === next) queues.delete(id);
  });
  return next;
}

function clearRetryTimer(id: string): void {
  const t = retryTimers.get(id);
  if (t) {
    clearTimeout(t);
    retryTimers.delete(id);
  }
}

function scheduleRetry(id: string, kind: 'save' | 'delete'): void {
  clearRetryTimer(id);
  const t = setTimeout(() => {
    retryTimers.delete(id);
    if (kind === 'save') {
      if (useStore.getState().projects.some((p) => p.id === id)) {
        dirty.add(id);
        void enqueueSave(id);
      }
    } else {
      void enqueueDelete(id);
    }
  }, RETRY_MS);
  retryTimers.set(id, t);
}

async function saveWithRetry(id: string, json: string): Promise<void> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await tauriStorage.saveProject(id, json);
      return;
    } catch (err) {
      lastErr = err;
      if (attempt < 3) await delay(250 * attempt);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

function enqueueSave(id: string): Promise<void> {
  return enqueue(id, async () => {
    if (!dirty.has(id)) return;
    const project = useStore.getState().projects.find((p) => p.id === id);
    if (!project) {
      dirty.delete(id);
      return;
    }
    let json: string;
    try {
      json = exportBackup(project);
    } catch (err) {
      const msg = errText(err);
      saveErrors.set(id, msg);
      if (flushErrors) flushErrors.push(`Serializar ${project.name}: ${msg}`);
      else scheduleRetry(id, 'save');
      return;
    }
    // La instantánea ya está tomada: si el proyecto cambia mientras se escribe,
    // el suscriptor lo volverá a marcar como dirty y se guardará después.
    dirty.delete(id);
    try {
      await saveWithRetry(id, json);
      saveErrors.delete(id);
      clearRetryTimer(id);
    } catch (err) {
      const msg = errText(err);
      dirty.add(id);
      saveErrors.set(id, msg);
      console.error(`[StoryGraph] No se pudo guardar el proyecto ${id}:`, msg);
      if (flushErrors) flushErrors.push(`Guardar "${project.name}": ${msg}`);
      scheduleRetry(id, 'save');
    }
  });
}

function enqueueDelete(id: string): Promise<void> {
  return enqueue(id, async () => {
    if (!pendingDeletes.has(id)) return;
    // Si el proyecto volvió a existir en memoria, no borrar su carpeta.
    if (useStore.getState().projects.some((p) => p.id === id)) {
      pendingDeletes.delete(id);
      return;
    }
    let lastErr: unknown;
    let ok = false;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await tauriStorage.deleteProject(id);
        ok = true;
        break;
      } catch (err) {
        lastErr = err;
        if (attempt < 3) await delay(250 * attempt);
      }
    }
    if (ok) {
      pendingDeletes.delete(id);
      clearRetryTimer(id);
      return;
    }
    const msg = errText(lastErr);
    console.error(`[StoryGraph] No se pudo eliminar el proyecto ${id}:`, msg);
    if (flushErrors) flushErrors.push(`Eliminar ${id}: ${msg}`);
    else scheduleRetry(id, 'delete');
  });
}

function scheduleSave(id: string, ms = SAVE_DEBOUNCE_MS): void {
  dirty.add(id);
  clearRetryTimer(id);
  const existing = timers.get(id);
  if (existing) clearTimeout(existing);
  const t = setTimeout(() => {
    timers.delete(id);
    void enqueueSave(id);
  }, ms);
  timers.set(id, t);
}

function attachAutosave(): void {
  if (autosaveAttached) return;
  autosaveAttached = true;
  useStore.subscribe((state, prev) => {
    if (state.currentId !== prev.currentId) setActiveProjectId(state.currentId);
    if (state.projects === prev.projects) return;
    const prevById = new Map(prev.projects.map((p) => [p.id, p]));
    const nextIds = new Set<string>();
    for (const p of state.projects) {
      nextIds.add(p.id);
      if (prevById.get(p.id) !== p) scheduleSave(p.id);
    }
    for (const p of prev.projects) {
      if (nextIds.has(p.id)) continue;
      const t = timers.get(p.id);
      if (t) {
        clearTimeout(t);
        timers.delete(p.id);
      }
      clearRetryTimer(p.id);
      dirty.delete(p.id);
      saveErrors.delete(p.id);
      pendingDeletes.add(p.id);
      void enqueueDelete(p.id);
    }
  });
}

/** Espera a que se guarden los cambios pendientes (debounce incluido). */
export async function flushPersistence(): Promise<{ ok: boolean; errors: string[] }> {
  if (!isTauri()) return { ok: true, errors: [] };
  const errors: string[] = [];
  const prevSink = flushErrors;
  flushErrors = errors;
  try {
    try {
      await flushPendingImageWrites();
    } catch (err) {
      errors.push(`Imágenes: ${errText(err)}`);
    }
    for (let round = 0; round < 3; round++) {
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
      for (const t of retryTimers.values()) clearTimeout(t);
      retryTimers.clear();
      for (const id of [...dirty]) void enqueueSave(id);
      for (const id of [...pendingDeletes]) void enqueueDelete(id);
      const ops = [...queues.values()];
      if (ops.length === 0 && dirty.size === 0 && pendingDeletes.size === 0) break;
      await Promise.allSettled(ops);
      if (dirty.size === 0 && pendingDeletes.size === 0 && queues.size === 0) break;
    }
    for (const [id, msg] of saveErrors) {
      const line = `Proyecto ${id}: ${msg}`;
      if (!errors.some((e) => e.includes(msg))) errors.push(line);
    }
    if (dirty.size > 0 && errors.length === 0) {
      errors.push(`Quedaron ${dirty.size} proyecto(s) sin guardar.`);
    }
    if (pendingDeletes.size > 0 && errors.length === 0) {
      errors.push(`Quedaron ${pendingDeletes.size} proyecto(s) sin eliminar.`);
    }
    return { ok: errors.length === 0 && dirty.size === 0 && pendingDeletes.size === 0, errors };
  } finally {
    flushErrors = prevSink;
  }
}

/* ---------------- cierre de ventana ---------------- */

async function attachCloseHandler(): Promise<void> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  const win = getCurrentWindow();
  await win.onCloseRequested(async (event) => {
    if (allowClose) return;
    event.preventDefault();
    if (closing) return;
    closing = true;
    try {
      const result = await flushPersistence();
      if (result.ok) {
        allowClose = true;
        await win.destroy();
        return;
      }
      closing = false;
      const msg = result.errors.join('\n');
      console.error('[StoryGraph] No se pudo guardar antes de cerrar:', msg);
      try {
        window.alert(`No se pudo guardar el proyecto antes de cerrar:\n${msg}`);
      } catch {
        /* sin diálogo disponible */
      }
    } catch (err) {
      closing = false;
      const msg = errText(err);
      console.error('[StoryGraph] Error al cerrar:', msg);
    }
  });
}

/* ---------------- arranque ---------------- */

let initPromise: Promise<'tauri' | 'web'> | null = null;

/**
 * Prepara la persistencia antes de montar React.
 * En navegador no hace nada (devuelve 'web'); en Tauri migra si hace falta,
 * carga los proyectos del disco y conecta autosave + cierre.
 */
export function initPersistence(): Promise<'tauri' | 'web'> {
  if (!isTauri()) return Promise.resolve('web');
  if (initPromise) return initPromise;
  const p = (async (): Promise<'tauri' | 'web'> => {
    const status = await tauriStorage.status();
    let migrated = false;
    let settings: Settings | null = null;
    let migratedCurrentId: string | null = null;

    if (!status.migrated) {
      const result = await migrateFromWeb();
      settings = result.settings;
      migratedCurrentId = result.currentId;
      migrated = true;
    }

    const projects = await loadProjectsFromDisk();
    const ids = new Set(projects.map((p) => p.id));

    if (settings) {
      const next: Partial<StoryState> = {};
      if (settings.theme) next.theme = settings.theme;
      if (settings.mode) next.mode = settings.mode;
      if (settings.linkAnchor) next.linkAnchor = settings.linkAnchor;
      if (settings.linkRoute) next.linkRoute = settings.linkRoute;
      if (Object.keys(next).length > 0) useStore.setState(next);
    }

    let currentId: string | null;
    if (migrated) {
      currentId = migratedCurrentId && ids.has(migratedCurrentId) ? migratedCurrentId : null;
    } else {
      const saved = useStore.getState().currentId;
      currentId = saved && ids.has(saved) ? saved : null;
    }

    useStore.getState().hydrateProjects(projects, currentId);
    setActiveProjectId(currentId);

    attachAutosave();
    await attachCloseHandler();
    return 'tauri';
  })();
  initPromise = p;
  p.catch(() => {
    // Permite reintentar initPersistence() tras un error.
    if (initPromise === p) initPromise = null;
  });
  return p;
}
