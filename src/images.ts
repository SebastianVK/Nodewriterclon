import Dexie, { type Table } from 'dexie';
import { uid } from './types';
import type { BackupImage } from './backup';
import { base64ToBytes, blobToBase64, bytesToBase64 } from './base64';
import { isTauri, sgImageUrl, tauriStorage } from './tauri';

export interface ImageRec {
  id: string;
  blob: Blob;
  mime: string;
  ext: string;
  name: string;
  w: number;
  h: number;
  createdAt: string;
}

class ImageDB extends Dexie {
  images!: Table<ImageRec, string>;
  constructor() {
    super('storygraph-images');
    this.version(1).stores({ images: 'id, createdAt' });
  }
}

const db = new ImageDB();

const MAX_DIM = 1600;
const QUALITY = 0.85;
const IMG_ID = /[A-Za-z0-9_-]+/;

/* Proyecto activo para las funciones que no reciben projectId explícito
   (las llama la UI sobre el proyecto abierto). persistence.ts lo mantiene al día. */
let activeProjectId: string | null = null;

export function setActiveProjectId(id: string | null): void {
  activeProjectId = id;
}

function projectFor(projectId?: string): string | null {
  return projectId ?? activeProjectId;
}

/* Caché de ids existentes por proyecto en modo Tauri (para saber si `img://id`
   existe antes de devolver la URL del protocolo sg://). */
const tauriImageSets = new Map<string, Set<string>>();
const tauriImageLoads = new Map<string, Promise<Set<string>>>();

async function tauriSetFor(projectId: string): Promise<Set<string>> {
  const hit = tauriImageSets.get(projectId);
  if (hit) return hit;
  const inflight = tauriImageLoads.get(projectId);
  if (inflight) return inflight;
  const load = tauriStorage
    .listImages(projectId)
    .catch(() => [])
    .then((list) => {
      const set = new Set(list.map((i) => i.id));
      tauriImageSets.set(projectId, set);
      tauriImageLoads.delete(projectId);
      return set;
    });
  tauriImageLoads.set(projectId, load);
  return load;
}

/* Escrituras de imágenes en curso en modo Tauri: el cierre debe esperarlas. */
const pendingWrites = new Set<Promise<unknown>>();

function trackWrite<T>(promise: Promise<T>): Promise<T> {
  pendingWrites.add(promise);
  const done = () => {
    pendingWrites.delete(promise);
  };
  promise.then(done, done);
  return promise;
}

export async function flushPendingImageWrites(): Promise<void> {
  while (pendingWrites.size > 0) {
    await Promise.allSettled([...pendingWrites]);
  }
}

function extFor(mime: string): string {
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/gif') return 'gif';
  return 'png';
}

/** Ids `img://id` referenciados en un texto/markdown. */
export function collectImgIds(text: string): string[] {
  const out = new Set<string>();
  for (const m of (text || '').matchAll(/img:\/\/([A-Za-z0-9_-]+)/g)) {
    if (IMG_ID.test(m[1])) out.add(m[1]);
  }
  return [...out];
}

async function readSize(blob: Blob): Promise<{ w: number; h: number }> {
  try {
    const bmp = await createImageBitmap(blob);
    const s = { w: bmp.width, h: bmp.height };
    bmp.close();
    return s;
  } catch {
    return { w: 0, h: 0 };
  }
}

async function toBlob(canvas: HTMLCanvasElement, mime: string): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, mime, QUALITY));
}

/** Redimensiona a máx. 1600px y convierte a WebP/JPEG. Los GIF se conservan. */
async function compress(file: File): Promise<{ blob: Blob; mime: string; w: number; h: number }> {
  if (file.type === 'image/gif') {
    const { w, h } = await readSize(file);
    return { blob: file, mime: file.type, w, h };
  }
  let w = 0;
  let h = 0;
  try {
    const bmp = await createImageBitmap(file);
    w = bmp.width;
    h = bmp.height;
    const scale = Math.min(1, MAX_DIM / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('sin canvas');
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    w = canvas.width;
    h = canvas.height;
    let blob = await toBlob(canvas, 'image/webp');
    if (!blob || blob.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg');
    if (blob) return { blob, mime: blob.type, w, h };
  } catch {
    /* cae al original */
  }
  const size = await readSize(file);
  return { blob: file, mime: file.type || 'image/png', w: size.w, h: size.h };
}

export function isImageFile(f: File): boolean {
  return f.type.startsWith('image/') && f.type !== 'image/svg+xml';
}

/** Comprime y guarda una imagen; devuelve la referencia para el markdown. */
export async function putImage(
  file: File,
  projectId?: string,
): Promise<{ id: string; name: string }> {
  if (!isImageFile(file)) throw new Error('Formato de imagen no soportado (SVG no permitido).');
  const { blob, mime, w, h } = await compress(file);
  const id = uid();
  const ext = extFor(mime);
  if (isTauri()) {
    const pid = projectFor(projectId);
    if (!pid) throw new Error('No hay un proyecto activo para guardar la imagen.');
    const dataBase64 = await blobToBase64(blob);
    await trackWrite(tauriStorage.putImage(pid, id, ext, dataBase64));
    const set = await tauriSetFor(pid);
    set.add(id);
    return { id, name: file.name };
  }
  const rec: ImageRec = { id, blob, mime, ext, name: file.name, w, h, createdAt: new Date().toISOString() };
  await db.images.put(rec);
  return { id, name: file.name };
}

const urlCache = new Map<string, string>();

async function blobUrl(id: string): Promise<string | null> {
  const hit = urlCache.get(id);
  if (hit) return hit;
  const rec = await db.images.get(id);
  if (!rec) return null;
  const url = URL.createObjectURL(rec.blob);
  urlCache.set(id, url);
  return url;
}

/** URL de una imagen: `sg://` en Tauri (protocolo propio) u objectURL en web. */
export async function imageUrl(id: string, projectId?: string): Promise<string | null> {
  if (isTauri()) {
    const pid = projectFor(projectId);
    if (!pid) return null;
    await flushPendingImageWrites();
    const set = await tauriSetFor(pid);
    if (!set.has(id)) return null;
    return sgImageUrl(pid, id);
  }
  return blobUrl(id);
}

/** Reemplaza `src="img://id"` por la URL real; si falta la imagen, elimina el <img>. */
export async function resolveImgRefs(html: string, projectId?: string): Promise<string> {
  if (!html || !html.includes('img://')) return html;
  const ids = [...html.matchAll(/src="img:\/\/([A-Za-z0-9_-]+)"/g)].map((m) => m[1]);
  const map = new Map<string, string | null>();
  for (const id of new Set(ids)) map.set(id, await imageUrl(id, projectId));
  return html
    .replace(/<img[^>]*src="img:\/\/[A-Za-z0-9_-]+"[^>]*>/g, (tag) => {
      const id = tag.match(/src="img:\/\/([A-Za-z0-9_-]+)"/)?.[1] ?? '';
      const url = map.get(id) ?? null;
      return url ? tag.replace(`img://${id}`, url) : '';
    });
}

/** data URL (base64) de una imagen, para EPUB/impresión. */
export async function imageDataUrl(id: string, projectId?: string): Promise<string | null> {
  const data = await imageData(id, projectId);
  return data?.dataUrl ?? null;
}

export interface ImageBlobMeta {
  dataUrl: string;
  mime: string;
  ext: string;
}

/** data URL + metadatos (EPUB). */
export async function imageData(id: string, projectId?: string): Promise<ImageBlobMeta | null> {
  if (isTauri()) {
    const pid = projectFor(projectId);
    if (!pid) return null;
    await flushPendingImageWrites();
    try {
      const f = await tauriStorage.getImage(pid, id);
      return {
        dataUrl: `data:${f.mime};base64,${f.dataBase64}`,
        mime: f.mime,
        ext: f.ext,
      };
    } catch {
      return null;
    }
  }
  const rec = await db.images.get(id);
  if (!rec) return null;
  const bytes = new Uint8Array(await rec.blob.arrayBuffer());
  return {
    dataUrl: `data:${rec.blob.type || 'image/png'};base64,${bytesToBase64(bytes)}`,
    mime: rec.mime,
    ext: rec.ext,
  };
}

export async function getImage(id: string, projectId?: string): Promise<BackupImage | null> {
  if (isTauri()) {
    const pid = projectFor(projectId);
    if (!pid) return null;
    try {
      const f = await tauriStorage.getImage(pid, id);
      const bytes = base64ToBytes(f.dataBase64);
      return {
        id: f.id,
        blob: new Blob([bytes.buffer as ArrayBuffer], { type: f.mime }),
        mime: f.mime,
        ext: f.ext,
        name: f.name,
        w: 0,
        h: 0,
      };
    } catch {
      return null;
    }
  }
  const rec = await db.images.get(id);
  if (!rec) return null;
  return { id: rec.id, blob: rec.blob, mime: rec.mime, ext: rec.ext, name: rec.name, w: rec.w, h: rec.h };
}

export async function getImages(ids: string[], projectId?: string): Promise<BackupImage[]> {
  const out: BackupImage[] = [];
  for (const id of ids) {
    const img = await getImage(id, projectId);
    if (img) out.push(img);
  }
  return out;
}

/** Inserta imágenes importadas (del ZIP). No pisa existentes. */
export async function importImages(imgs: BackupImage[], projectId?: string): Promise<void> {
  if (isTauri()) {
    const pid = projectFor(projectId);
    if (!pid) throw new Error('No hay un proyecto activo para importar imágenes.');
    const existing = await tauriSetFor(pid);
    for (const i of imgs) {
      if (existing.has(i.id)) continue;
      const dataBase64 = await blobToBase64(i.blob);
      await trackWrite(tauriStorage.putImage(pid, i.id, i.ext, dataBase64));
      existing.add(i.id);
    }
    return;
  }
  for (const i of imgs) {
    const exists = await db.images.get(i.id);
    if (exists) continue;
    await db.images.put({
      id: i.id,
      blob: i.blob,
      mime: i.mime,
      ext: i.ext,
      name: i.name,
      w: i.w,
      h: i.h,
      createdAt: new Date().toISOString(),
    });
  }
}

/** Borra imágenes que ninguna tarjeta de ningún proyecto referencia. */
export async function purgeOrphans(
  valid: Set<string> | Map<string, Set<string>>,
  projectIds?: string[],
): Promise<void> {
  if (isTauri()) {
    const entries: [string, Set<string>][] =
      valid instanceof Map
        ? [...valid.entries()]
        : (
            projectIds && projectIds.length > 0
              ? projectIds
              : activeProjectId
                ? [activeProjectId]
                : []
          ).map((pid) => [pid, valid]);
    for (const [pid, set] of entries) {
      const removed = await tauriStorage.purgeImages(pid, [...set]).catch(() => []);
      if (removed.length) {
        const cache = tauriImageSets.get(pid);
        if (cache) for (const id of removed) cache.delete(id);
      }
    }
    return;
  }
  const all = valid instanceof Map ? valid : new Set([...(valid as Set<string>)]);
  const union = new Set<string>();
  if (all instanceof Map) {
    for (const s of all.values()) for (const id of s) union.add(id);
  } else {
    for (const id of all) union.add(id);
  }
  const keys = await db.images.toCollection().primaryKeys();
  const dead = keys.filter((k) => typeof k === 'string' && !union.has(k));
  if (dead.length) await db.images.bulkDelete(dead as string[]);
}

/** Solo migración (Fase 2): lee las imágenes antiguas de Dexie antes de copiarlas a disco. */
export async function getLegacyImages(): Promise<ImageRec[]> {
  return db.images.toArray();
}
