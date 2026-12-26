import { convertFileSrc, invoke as coreInvoke } from '@tauri-apps/api/core';
import type { ImageFile } from './bindings/ImageFile';
import type { ImageInfo } from './bindings/ImageInfo';
import type { ImportedZip } from './bindings/ImportedZip';
import type { LoadedProject } from './bindings/LoadedProject';
import type { ProjectSummary } from './bindings/ProjectSummary';
import type { SaveResult } from './bindings/SaveResult';
import type { StorageStatus } from './bindings/StorageStatus';

/** ¿La app corre dentro del shell Tauri? En navegador (npm run dev) es false. */
export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/** URL del protocolo propio `sg://` para una imagen de un proyecto. */
export function sgImageUrl(projectId: string, imageId: string): string {
  return convertFileSrc(`img/${projectId}/${imageId}`, 'sg');
}

/**
 * Envoltorio tipado de los comandos Rust de Fase 2. Solo se llama cuando
 * `isTauri()` es true; en navegador se usa localStorage + Dexie.
 */
export const tauriStorage = {
  status: () => coreInvoke<StorageStatus>('storage_status'),
  markMigrated: (summary: Record<string, unknown>) =>
    coreInvoke<void>('mark_migrated', { summary }),

  listProjects: () => coreInvoke<ProjectSummary[]>('list_projects'),
  loadProject: (id: string) => coreInvoke<LoadedProject>('load_project', { id }),
  saveProject: (id: string, json: string) =>
    coreInvoke<SaveResult>('save_project', { id, json }),
  deleteProject: (id: string) => coreInvoke<void>('delete_project', { id }),

  putImage: (projectId: string, id: string, ext: string, dataBase64: string) =>
    coreInvoke<ImageInfo>('put_image', { projectId, id, ext, dataBase64 }),
  getImage: (projectId: string, id: string) =>
    coreInvoke<ImageFile>('get_image', { projectId, id }),
  listImages: (projectId: string) => coreInvoke<ImageInfo[]>('list_images', { projectId }),
  purgeImages: (projectId: string, validIds: string[]) =>
    coreInvoke<string[]>('purge_images', { projectId, validIds }),

  exportProjectZip: async (id: string): Promise<Uint8Array<ArrayBuffer>> => {
    const res = await coreInvoke<ArrayBuffer | Uint8Array | number[]>('export_project_zip', { id });
    if (res instanceof ArrayBuffer) return new Uint8Array(res);
    if (res instanceof Uint8Array) return new Uint8Array(res);
    return Uint8Array.from(res);
  },
  importProjectZip: (zipBase64: string) =>
    coreInvoke<ImportedZip>('import_project_zip', { zipBase64 }),
};
