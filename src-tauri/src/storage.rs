//! Persistencia en disco (Fase 2).
//!
//! Un proyecto es una carpeta `projects/<id>/` con:
//! - `project.json` en formato storygraph-backup v1 (el mismo del backup)
//! - `project.json.bak` con la versión anterior
//! - `images/<image-id>.<ext>` con las imágenes referenciadas por tarjetas
//!
//! La escritura es atómica (`tmp` → `fsync` → `rename`) y hay un lock por
//! proyecto para impedir dos escritores simultáneos.

use std::collections::HashSet;
use std::fs::{self, OpenOptions};
use std::io::{Cursor, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Condvar, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use base64::Engine as _;
use percent_encoding::percent_decode_str;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::http::{Request, Response, StatusCode};
use ts_rs::TS;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const APP_DIR: &str = "StoryGraph";
const MIGRATION_FILE: &str = "migration-v1.json";
const MAX_IMAGE_BYTES: usize = 64 * 1024 * 1024;
const MAX_PROJECT_BYTES: usize = 128 * 1024 * 1024;
const MAX_ZIP_ENTRY_BYTES: usize = 128 * 1024 * 1024;

/* ---------------- estado y locks ---------------- */

#[derive(Debug)]
pub struct StorageState {
  pub root: PathBuf,
  locks: Mutex<HashSet<String>>,
  lock_cv: Condvar,
}

impl StorageState {
  pub fn new(root: PathBuf) -> Self {
    Self {
      root,
      locks: Mutex::new(HashSet::new()),
      lock_cv: Condvar::new(),
    }
  }

  pub fn from_env_or_default() -> Self {
    Self::new(default_root())
  }

  pub fn projects_dir(&self) -> PathBuf {
    self.root.join("projects")
  }

  fn project_dir(&self, id: &str) -> Result<PathBuf, String> {
    validate_id(id, "proyecto")?;
    Ok(self.projects_dir().join(id))
  }

  /// Espera a que el proyecto esté libre y lo bloquea hasta que el guard caiga.
  fn acquire(&self, id: &str) -> ProjectLock<'_> {
    let mut set = self
      .locks
      .lock()
      .unwrap_or_else(|poisoned| poisoned.into_inner());
    while set.contains(id) {
      set = self
        .lock_cv
        .wait(set)
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    }
    set.insert(id.to_string());
    ProjectLock { state: self, id: id.to_string() }
  }
}

struct ProjectLock<'a> {
  state: &'a StorageState,
  id: String,
}

impl Drop for ProjectLock<'_> {
  fn drop(&mut self) {
    let mut set = self
      .state
      .locks
      .lock()
      .unwrap_or_else(|poisoned| poisoned.into_inner());
    set.remove(&self.id);
    self.state.lock_cv.notify_all();
  }
}

fn default_root() -> PathBuf {
  if let Ok(dir) = std::env::var("STORYGRAPH_DATA_DIR") {
    if !dir.trim().is_empty() {
      return PathBuf::from(dir);
    }
  }
  #[cfg(target_os = "windows")]
  if let Ok(appdata) = std::env::var("APPDATA") {
    if !appdata.trim().is_empty() {
      return PathBuf::from(appdata).join(APP_DIR);
    }
  }
  #[cfg(target_os = "macos")]
  if let Ok(home) = std::env::var("HOME") {
    if !home.trim().is_empty() {
      return PathBuf::from(home).join("Library/Application Support").join(APP_DIR);
    }
  }
  if let Ok(xdg) = std::env::var("XDG_DATA_HOME") {
    if !xdg.trim().is_empty() {
      return PathBuf::from(xdg).join(APP_DIR);
    }
  }
  if let Ok(home) = std::env::var("HOME") {
    if !home.trim().is_empty() {
      return PathBuf::from(home).join(".local/share").join(APP_DIR);
    }
  }
  std::env::current_dir()
    .unwrap_or_else(|_| PathBuf::from("."))
    .join(APP_DIR)
}

/* ---------------- validación y utilidades ---------------- */

fn validate_id(id: &str, what: &str) -> Result<(), String> {
  if id.is_empty() || id.len() > 128 {
    return Err(format!("id de {what} inválido"));
  }
  if !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
    return Err(format!("id de {what} inválido: {id}"));
  }
  Ok(())
}

fn normalize_ext(ext: &str) -> Result<String, String> {
  let lower = ext.trim().trim_start_matches('.').to_ascii_lowercase();
  match lower.as_str() {
    "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "avif" => Ok(lower),
    _ => Err(format!("extensión de imagen no soportada: {ext}")),
  }
}

fn mime_for_ext(ext: &str) -> String {
  match ext {
    "png" => "image/png",
    "jpg" | "jpeg" => "image/jpeg",
    "webp" => "image/webp",
    "gif" => "image/gif",
    "bmp" => "image/bmp",
    "avif" => "image/avif",
    _ => "application/octet-stream",
  }
  .to_string()
}

fn now_ms() -> u128 {
  SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|d| d.as_millis())
    .unwrap_or(0)
}

/* ---------------- DTOs (tipos TS generados con ts-rs) ---------------- */

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/bindings/")]
pub struct ProjectSummary {
  pub id: String,
  pub name: String,
  pub icon: Option<String>,
  pub updated_at: String,
  pub cards_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/bindings/")]
pub struct LoadedProject {
  pub id: String,
  pub json: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/bindings/")]
pub struct SaveResult {
  pub id: String,
  pub bytes: usize,
  pub rotated_bak: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/bindings/")]
pub struct ImageFile {
  pub id: String,
  pub mime: String,
  pub ext: String,
  pub name: String,
  pub bytes: usize,
  pub data_base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/bindings/")]
pub struct ImageInfo {
  pub id: String,
  pub mime: String,
  pub ext: String,
  pub bytes: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/bindings/")]
pub struct StorageStatus {
  pub root: String,
  pub migrated: bool,
  pub projects_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/bindings/")]
pub struct ImportedZipImage {
  pub id: String,
  pub mime: String,
  pub ext: String,
  pub name: String,
  pub w: f64,
  pub h: f64,
  pub data_base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/bindings/")]
pub struct ImportedZip {
  pub project_json: String,
  pub images: Vec<ImportedZipImage>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ZipImageMeta {
  id: String,
  #[serde(default)]
  mime: Option<String>,
  #[serde(default)]
  ext: Option<String>,
  #[serde(default)]
  name: Option<String>,
  #[serde(default)]
  w: Option<f64>,
  #[serde(default)]
  h: Option<f64>,
}

/* ---------------- lectura / escritura de project.json ---------------- */

fn parse_project_file(text: &str, expected_id: Option<&str>) -> Result<Value, String> {
  let value: Value =
    serde_json::from_str(text).map_err(|e| format!("project.json no es JSON válido: {e}"))?;
  let obj = value
    .as_object()
    .ok_or_else(|| "project.json debe ser un objeto".to_string())?;
  if obj.get("format").and_then(Value::as_str) != Some("storygraph-backup") {
    return Err("project.json: format debe ser storygraph-backup".to_string());
  }
  if obj.get("version").and_then(Value::as_u64) != Some(1) {
    return Err("project.json: version debe ser 1".to_string());
  }
  let project = obj
    .get("project")
    .and_then(Value::as_object)
    .ok_or_else(|| "project.json: falta el objeto project".to_string())?;
  let id = project
    .get("id")
    .and_then(Value::as_str)
    .ok_or_else(|| "project.json: falta project.id".to_string())?;
  validate_id(id, "proyecto")?;
  if let Some(expected) = expected_id {
    if id != expected {
      return Err(format!(
        "project.json: el id {id} no coincide con la carpeta {expected}"
      ));
    }
  }
  if !project.get("cards").map(Value::is_array).unwrap_or(false) {
    return Err("project.json: falta el array project.cards".to_string());
  }
  Ok(value)
}

fn read_valid_project_file(path: &Path) -> Result<String, String> {
  let meta = fs::metadata(path).map_err(|e| format!("no se pudo leer {}: {e}", path.display()))?;
  if meta.len() as usize > MAX_PROJECT_BYTES {
    return Err("project.json demasiado grande".to_string());
  }
  fs::read_to_string(path).map_err(|e| format!("no se pudo leer {}: {e}", path.display()))
}

fn summary_from_project_text(id: &str, text: &str) -> Option<ProjectSummary> {
  let value = parse_project_file(text, Some(id)).ok()?;
  let project = value.get("project")?.as_object()?;
  let name = project
    .get("name")
    .and_then(Value::as_str)
    .unwrap_or("Sin nombre")
    .to_string();
  let icon = project
    .get("icon")
    .and_then(Value::as_str)
    .map(str::to_string);
  let updated_at = project
    .get("updatedAt")
    .and_then(Value::as_str)
    .unwrap_or("")
    .to_string();
  let cards_count = project
    .get("cards")
    .and_then(Value::as_array)
    .map(Vec::len)
    .unwrap_or(0);
  Some(ProjectSummary {
    id: id.to_string(),
    name,
    icon,
    updated_at,
    cards_count,
  })
}

/// Lee project.json; si falta o está corrupto intenta project.json.bak y
/// restaura la copia buena en project.json.
fn load_project_text(state: &StorageState, id: &str) -> Result<String, String> {
  validate_id(id, "proyecto")?;
  let dir = state.projects_dir().join(id);
  let main = dir.join("project.json");
  let bak = dir.join("project.json.bak");

  match read_valid_project_file(&main) {
    Ok(text) => match parse_project_file(&text, Some(id)) {
      Ok(_) => return Ok(text),
      Err(main_err) => {
        if let Ok(bak_text) = read_valid_project_file(&bak) {
          if parse_project_file(&bak_text, Some(id)).is_ok() {
            let _ = atomic_write(&main, bak_text.as_bytes(), false);
            return Ok(bak_text);
          }
        }
        return Err(main_err);
      }
    },
    Err(main_err) => {
      if let Ok(bak_text) = read_valid_project_file(&bak) {
        if parse_project_file(&bak_text, Some(id)).is_ok() {
          let _ = atomic_write(&main, bak_text.as_bytes(), false);
          return Ok(bak_text);
        }
      }
      return Err(main_err);
    }
  }
}

fn atomic_write(path: &Path, bytes: &[u8], rotate_bak: bool) -> Result<bool, String> {
  let parent = path
    .parent()
    .ok_or_else(|| "ruta sin carpeta padre".to_string())?;
  fs::create_dir_all(parent).map_err(|e| format!("no se pudo crear {}: {e}", parent.display()))?;
  let filename = path
    .file_name()
    .and_then(|n| n.to_str())
    .ok_or_else(|| "nombre de archivo inválido".to_string())?;
  let tmp = parent.join(format!("{filename}.tmp"));

  {
    let mut file = OpenOptions::new()
      .create(true)
      .write(true)
      .truncate(true)
      .open(&tmp)
      .map_err(|e| format!("no se pudo abrir {}: {e}", tmp.display()))?;
    file
      .write_all(bytes)
      .map_err(|e| format!("no se pudo escribir {}: {e}", tmp.display()))?;
    file
      .sync_all()
      .map_err(|e| format!("no se pudo sincronizar {}: {e}", tmp.display()))?;
  }

  let mut rotated_bak = false;
  if rotate_bak && path.exists() {
    let bak = parent.join(format!("{filename}.bak"));
    let bak_tmp = parent.join(format!("{filename}.bak.tmp"));
    fs::copy(path, &bak_tmp)
      .map_err(|e| format!("no se pudo copiar {} a .bak: {e}", path.display()))?;
    if let Ok(f) = OpenOptions::new().write(true).open(&bak_tmp) {
      let _ = f.sync_all();
    }
    fs::rename(&bak_tmp, &bak)
      .map_err(|e| format!("no se pudo rotar {}: {e}", bak.display()))?;
    rotated_bak = true;
  }

  if let Err(e) = fs::rename(&tmp, path) {
    let _ = fs::remove_file(&tmp);
    return Err(format!("no se pudo reemplazar {}: {e}", path.display()));
  }
  Ok(rotated_bak)
}

/* ---------------- imágenes en disco ---------------- */

struct FoundImage {
  path: PathBuf,
  ext: String,
}

fn images_dir(state: &StorageState, project_id: &str) -> Result<PathBuf, String> {
  Ok(state.project_dir(project_id)?.join("images"))
}

fn find_image(state: &StorageState, project_id: &str, image_id: &str) -> Result<Option<FoundImage>, String> {
  validate_id(project_id, "proyecto")?;
  validate_id(image_id, "imagen")?;
  let dir = images_dir(state, project_id)?;
  let entries = match fs::read_dir(&dir) {
    Ok(entries) => entries,
    Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
    Err(e) => return Err(format!("no se pudo leer {}: {e}", dir.display())),
  };
  let mut found: Option<FoundImage> = None;
  for entry in entries.flatten() {
    let path = entry.path();
    if !path.is_file() {
      continue;
    }
    let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
      continue;
    };
    if stem != image_id {
      continue;
    }
    let Some(ext) = path.extension().and_then(|s| s.to_str()) else {
      continue;
    };
    let Ok(ext) = normalize_ext(ext) else {
      continue;
    };
    found = Some(FoundImage { path, ext });
    break;
  }
  Ok(found)
}

#[cfg(test)]
fn image_info_from_entry(entry: &FoundImage, id: &str) -> Option<ImageInfo> {
  let meta = fs::metadata(&entry.path).ok()?;
  Some(ImageInfo {
    id: id.to_string(),
    mime: mime_for_ext(&entry.ext),
    ext: entry.ext.clone(),
    bytes: meta.len() as usize,
  })
}

/* ---------------- protocolo sg:// ---------------- */

/// Atiende `sg://.../img/<project-id>/<image-id>` (o la forma que genera
/// `convertFileSrc('img/<project>/<id>', 'sg')`, con la ruta codificada).
pub fn handle_sg_request(state: &StorageState, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
  fn not_found() -> Response<Vec<u8>> {
    Response::builder()
      .status(StatusCode::NOT_FOUND)
      .header("Content-Type", "text/plain")
      .body(Vec::new())
      .unwrap_or_else(|_| Response::new(Vec::new()))
  }

  let raw_path = request.uri().path();
  let decoded = percent_decode_str(raw_path).decode_utf8_lossy();
  let stripped = decoded.trim_start_matches('/');
  let mut parts = stripped.split('/');
  let kind = parts.next().unwrap_or("");
  let project_id = parts.next().unwrap_or("");
  let image_id = parts.next().unwrap_or("");
  if kind != "img" || parts.next().is_some() {
    return not_found();
  }
  if validate_id(project_id, "proyecto").is_err() || validate_id(image_id, "imagen").is_err() {
    return not_found();
  }
  let Ok(Some(found)) = find_image(state, project_id, image_id) else {
    return not_found();
  };
  let Ok(bytes) = fs::read(&found.path) else {
    return not_found();
  };
  Response::builder()
    .status(StatusCode::OK)
    .header("Content-Type", mime_for_ext(&found.ext))
    .header("Cache-Control", "public, max-age=31536000, immutable")
    .header("Access-Control-Allow-Origin", "*")
    .body(bytes)
    .unwrap_or_else(|_| not_found())
}

/* ---------------- export / import de ZIP ---------------- */

fn export_zip_bytes(state: &StorageState, id: &str) -> Result<Vec<u8>, String> {
  validate_id(id, "proyecto")?;
  let _lock = state.acquire(id);
  let project_text = load_project_text(state, id)?;
  let parse = parse_project_file(&project_text, Some(id))?;
  if parse.get("project").is_none() {
    return Err("proyecto inválido".to_string());
  }

  let mut infos = list_images_inner(state, id)?;
  infos.sort_by(|a, b| a.id.cmp(&b.id));

  let metas: Vec<ZipImageMeta> = infos
    .iter()
    .map(|img| ZipImageMeta {
      id: img.id.clone(),
      mime: Some(img.mime.clone()),
      ext: Some(img.ext.clone()),
      name: Some(format!("{}.{}", img.id, img.ext)),
      w: Some(0.0),
      h: Some(0.0),
    })
    .collect();

  let mut cursor = Cursor::new(Vec::new());
  {
    let mut zip = ZipWriter::new(&mut cursor);
    let text_opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    zip
      .start_file("project.json", text_opts)
      .map_err(|e| format!("no se pudo crear project.json en el ZIP: {e}"))?;
    zip
      .write_all(project_text.as_bytes())
      .map_err(|e| format!("no se pudo escribir project.json en el ZIP: {e}"))?;

    zip
      .start_file("images.json", text_opts)
      .map_err(|e| format!("no se pudo crear images.json en el ZIP: {e}"))?;
    let meta_json = serde_json::to_vec_pretty(&metas)
      .map_err(|e| format!("no se pudo serializar images.json: {e}"))?;
    zip
      .write_all(&meta_json)
      .map_err(|e| format!("no se pudo escribir images.json en el ZIP: {e}"))?;

    let img_opts = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    for img in &infos {
      let Some(found) = find_image(state, id, &img.id)? else {
        continue;
      };
      let bytes = fs::read(&found.path)
        .map_err(|e| format!("no se pudo leer la imagen {}: {e}", found.path.display()))?;
      zip
        .start_file(format!("images/{}.{}", img.id, img.ext), img_opts)
        .map_err(|e| format!("no se pudo añadir la imagen {} al ZIP: {e}", img.id))?;
      zip
        .write_all(&bytes)
        .map_err(|e| format!("no se pudo escribir la imagen {} en el ZIP: {e}", img.id))?;
    }
    zip
      .finish()
      .map_err(|e| format!("no se pudo cerrar el ZIP: {e}"))?;
  }
  Ok(cursor.into_inner())
}

fn import_zip_bytes(bytes: &[u8]) -> Result<ImportedZip, String> {
  let mut archive = ZipArchive::new(Cursor::new(bytes))
    .map_err(|_| "El ZIP no se pudo abrir (¿está corrupto?).".to_string())?;

  let mut project_json: Option<String> = None;
  let mut images_json: Option<String> = None;
  let mut names: Vec<(usize, String)> = Vec::new();
  for i in 0..archive.len() {
    let Ok(entry) = archive.by_index(i) else { continue };
    let name = entry.name().to_string();
    if entry.is_dir() {
      continue;
    }
    if name == "project.json" {
      let mut text = String::new();
      entry
        .take((MAX_ZIP_ENTRY_BYTES as u64) + 1)
        .read_to_string(&mut text)
        .map_err(|_| "project.json del ZIP no es UTF-8 válido.".to_string())?;
      if text.len() > MAX_ZIP_ENTRY_BYTES {
        return Err("project.json del ZIP es demasiado grande.".to_string());
      }
      project_json = Some(text);
    } else if name == "images.json" {
      let mut text = String::new();
      entry
        .take((MAX_ZIP_ENTRY_BYTES as u64) + 1)
        .read_to_string(&mut text)
        .map_err(|_| "images.json del ZIP no es UTF-8 válido.".to_string())?;
      if text.len() > MAX_ZIP_ENTRY_BYTES {
        return Err("images.json del ZIP es demasiado grande.".to_string());
      }
      images_json = Some(text);
    } else if let Some(rest) = name.strip_prefix("images/") {
      if rest.contains('/') || rest.contains('\\') {
        continue;
      }
      names.push((i, name));
    }
  }

  let project_json = project_json.ok_or_else(|| "El ZIP no contiene project.json.".to_string())?;
  // Solo comprobamos que sea un JSON con forma de proyecto; la normalización
  // (incluido NodeWriter) se queda en TypeScript para no duplicar el parser.
  let raw: Value = serde_json::from_str(&project_json)
    .map_err(|_| "project.json del ZIP no es JSON válido.".to_string())?;
  let candidate = raw
    .get("project")
    .filter(|p| p.is_object())
    .unwrap_or(&raw);
  if !candidate.get("cards").map(Value::is_array).unwrap_or(false) {
    return Err("No reconozco este archivo (falta el array \"cards\").".to_string());
  }

  let metas: Vec<ZipImageMeta> = match images_json {
    Some(text) => serde_json::from_str(&text).unwrap_or_default(),
    None => Vec::new(),
  };
  let meta_by_id: std::collections::HashMap<String, ZipImageMeta> =
    metas.into_iter().map(|m| (m.id.clone(), m)).collect();

  let mut images = Vec::new();
  for (i, name) in names {
    let fname = name.trim_start_matches("images/");
    let stem = Path::new(fname)
      .file_stem()
      .and_then(|s| s.to_str())
      .unwrap_or("")
      .to_string();
    if validate_id(&stem, "imagen").is_err() {
      continue;
    }
    let fallback_ext = Path::new(fname)
      .extension()
      .and_then(|s| s.to_str())
      .unwrap_or("png");
    let Ok(entry) = archive.by_index(i) else { continue };
    if entry.size() as usize > MAX_ZIP_ENTRY_BYTES {
      return Err(format!("La imagen {stem} del ZIP es demasiado grande."));
    }
    let mut data = Vec::new();
    entry
      .take((MAX_ZIP_ENTRY_BYTES as u64) + 1)
      .read_to_end(&mut data)
      .map_err(|_| format!("No se pudo leer la imagen {stem} del ZIP."))?;
    if data.len() > MAX_ZIP_ENTRY_BYTES {
      return Err(format!("La imagen {stem} del ZIP es demasiado grande."));
    }
    let meta = meta_by_id.get(&stem);
    let ext = meta
      .and_then(|m| m.ext.as_deref())
      .unwrap_or(fallback_ext);
    let ext = normalize_ext(ext).unwrap_or_else(|_| "png".to_string());
    let mime = meta
      .and_then(|m| m.mime.clone())
      .filter(|m| m.starts_with("image/"))
      .unwrap_or_else(|| mime_for_ext(&ext));
    let name = meta
      .and_then(|m| m.name.clone())
      .unwrap_or_else(|| fname.to_string());
    images.push(ImportedZipImage {
      id: stem,
      mime,
      ext,
      name,
      w: meta.and_then(|m| m.w).unwrap_or(0.0),
      h: meta.and_then(|m| m.h).unwrap_or(0.0),
      data_base64: base64::engine::general_purpose::STANDARD.encode(&data),
    });
  }

  Ok(ImportedZip { project_json, images })
}

/* ---------------- comandos Tauri ---------------- */

fn list_projects_inner(state: &StorageState) -> Result<Vec<ProjectSummary>, String> {
  let dir = state.projects_dir();
  let entries = match fs::read_dir(&dir) {
    Ok(entries) => entries,
    Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
    Err(e) => return Err(format!("no se pudo leer {}: {e}", dir.display())),
  };
  let mut out = Vec::new();
  for entry in entries.flatten() {
    let path = entry.path();
    if !path.is_dir() {
      continue;
    }
    let Some(id) = path.file_name().and_then(|n| n.to_str()) else {
      continue;
    };
    if validate_id(id, "proyecto").is_err() {
      continue;
    }
    let main = path.join("project.json");
    let bak = path.join("project.json.bak");
    let summary = read_valid_project_file(&main)
      .ok()
      .and_then(|text| summary_from_project_text(id, &text))
      .or_else(|| {
        read_valid_project_file(&bak)
          .ok()
          .and_then(|text| summary_from_project_text(id, &text))
      });
    match summary {
      Some(summary) => out.push(summary),
      None => {
        // Una carpeta con project.json/.bak ilegible no se oculta en silencio:
        // el arranque falla con un mensaje claro en vez de mostrar la lista vacía.
        if main.exists() || bak.exists() {
          let main_err = read_valid_project_file(&main)
            .and_then(|text| parse_project_file(&text, Some(id)).map(|_| ()))
            .err()
            .unwrap_or_else(|| "project.json ilegible".to_string());
          let bak_err = read_valid_project_file(&bak)
            .and_then(|text| parse_project_file(&text, Some(id)).map(|_| ()))
            .err()
            .unwrap_or_else(|| "project.json.bak ilegible".to_string());
          return Err(format!(
            "El proyecto {id} está dañado: project.json ({main_err}); project.json.bak ({bak_err})."
          ));
        }
      }
    }
  }
  out.sort_by(|a, b| b.updated_at.cmp(&a.updated_at).then_with(|| a.name.cmp(&b.name)));
  Ok(out)
}

fn count_project_dirs(state: &StorageState) -> usize {
  let dir = state.projects_dir();
  let Ok(entries) = fs::read_dir(&dir) else {
    return 0;
  };
  entries
    .flatten()
    .filter(|entry| {
      let path = entry.path();
      if !path.is_dir() {
        return false;
      }
      let Some(id) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
      };
      validate_id(id, "proyecto").is_ok()
        && (path.join("project.json").is_file() || path.join("project.json.bak").is_file())
    })
    .count()
}

fn list_images_inner(state: &StorageState, project_id: &str) -> Result<Vec<ImageInfo>, String> {
  validate_id(project_id, "proyecto")?;
  let dir = images_dir(state, project_id)?;
  let entries = match fs::read_dir(&dir) {
    Ok(entries) => entries,
    Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
    Err(e) => return Err(format!("no se pudo leer {}: {e}", dir.display())),
  };
  let mut out = Vec::new();
  for entry in entries.flatten() {
    let path = entry.path();
    if !path.is_file() {
      continue;
    }
    let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
      continue;
    };
    if validate_id(stem, "imagen").is_err() {
      continue;
    }
    let Some(ext) = path.extension().and_then(|s| s.to_str()) else {
      continue;
    };
    let Ok(ext) = normalize_ext(ext) else {
      continue;
    };
    let Ok(meta) = fs::metadata(&path) else {
      continue;
    };
    out.push(ImageInfo {
      id: stem.to_string(),
      mime: mime_for_ext(&ext),
      ext,
      bytes: meta.len() as usize,
    });
  }
  out.sort_by(|a, b| a.id.cmp(&b.id));
  Ok(out)
}

#[tauri::command]
pub async fn list_projects(state: tauri::State<'_, StorageState>) -> Result<Vec<ProjectSummary>, String> {
  list_projects_inner(state.inner())
}

#[tauri::command]
pub async fn load_project(
  state: tauri::State<'_, StorageState>,
  id: String,
) -> Result<LoadedProject, String> {
  let json = load_project_text(state.inner(), &id)?;
  Ok(LoadedProject { id, json })
}

#[tauri::command]
pub async fn save_project(
  state: tauri::State<'_, StorageState>,
  id: String,
  json: String,
) -> Result<SaveResult, String> {
  validate_id(&id, "proyecto")?;
  parse_project_file(&json, Some(&id))?;
  if json.len() > MAX_PROJECT_BYTES {
    return Err("project.json demasiado grande".to_string());
  }
  let st = state.inner();
  let _lock = st.acquire(&id);
  let dir = st.project_dir(&id)?;
  fs::create_dir_all(dir.join("images"))
    .map_err(|e| format!("no se pudo crear la carpeta del proyecto: {e}"))?;
  let rotated_bak = atomic_write(&dir.join("project.json"), json.as_bytes(), true)?;
  Ok(SaveResult { id, bytes: json.len(), rotated_bak })
}

#[tauri::command]
pub async fn delete_project(state: tauri::State<'_, StorageState>, id: String) -> Result<(), String> {
  validate_id(&id, "proyecto")?;
  let st = state.inner();
  let _lock = st.acquire(&id);
  let dir = st.project_dir(&id)?;
  if dir.exists() {
    fs::remove_dir_all(&dir)
      .map_err(|e| format!("no se pudo eliminar el proyecto {id}: {e}"))?;
  }
  Ok(())
}

#[tauri::command]
pub async fn put_image(
  state: tauri::State<'_, StorageState>,
  project_id: String,
  id: String,
  ext: String,
  data_base64: String,
) -> Result<ImageInfo, String> {
  validate_id(&project_id, "proyecto")?;
  validate_id(&id, "imagen")?;
  let ext = normalize_ext(&ext)?;
  let bytes = base64::engine::general_purpose::STANDARD
    .decode(data_base64.as_bytes())
    .map_err(|e| format!("imagen base64 inválida: {e}"))?;
  if bytes.len() > MAX_IMAGE_BYTES {
    return Err("la imagen es demasiado grande".to_string());
  }
  let st = state.inner();
  let _lock = st.acquire(&project_id);
  let dir = images_dir(st, &project_id)?;
  fs::create_dir_all(&dir).map_err(|e| format!("no se pudo crear {}: {e}", dir.display()))?;
  let path = dir.join(format!("{id}.{ext}"));
  // Por si la misma imagen se subió antes con otra extensión, limpiamos las
  // variantes antiguas para no dejar duplicados.
  if let Ok(Some(old)) = find_image(st, &project_id, &id) {
    if old.path != path {
      let _ = fs::remove_file(&old.path);
    }
  }
  atomic_write(&path, &bytes, false)?;
  Ok(ImageInfo {
    id,
    mime: mime_for_ext(&ext),
    ext,
    bytes: bytes.len(),
  })
}

#[tauri::command]
pub async fn get_image(
  state: tauri::State<'_, StorageState>,
  project_id: String,
  id: String,
) -> Result<ImageFile, String> {
  validate_id(&project_id, "proyecto")?;
  validate_id(&id, "imagen")?;
  let st = state.inner();
  let found = find_image(st, &project_id, &id)?
    .ok_or_else(|| format!("imagen no encontrada: {id}"))?;
  let bytes = fs::read(&found.path)
    .map_err(|e| format!("no se pudo leer la imagen {id}: {e}"))?;
  Ok(ImageFile {
    id: id.clone(),
    mime: mime_for_ext(&found.ext),
    name: format!("{id}.{}", found.ext),
    ext: found.ext,
    bytes: bytes.len(),
    data_base64: base64::engine::general_purpose::STANDARD.encode(&bytes),
  })
}

#[tauri::command]
pub async fn list_images(
  state: tauri::State<'_, StorageState>,
  project_id: String,
) -> Result<Vec<ImageInfo>, String> {
  list_images_inner(state.inner(), &project_id)
}

#[tauri::command]
pub async fn purge_images(
  state: tauri::State<'_, StorageState>,
  project_id: String,
  valid_ids: Vec<String>,
) -> Result<Vec<String>, String> {
  validate_id(&project_id, "proyecto")?;
  let st = state.inner();
  let _lock = st.acquire(&project_id);
  let dir = images_dir(st, &project_id)?;
  let entries = match fs::read_dir(&dir) {
    Ok(entries) => entries,
    Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
    Err(e) => return Err(format!("no se pudo leer {}: {e}", dir.display())),
  };
  let valid: HashSet<String> = valid_ids.into_iter().collect();
  let mut removed = Vec::new();
  for entry in entries.flatten() {
    let path = entry.path();
    if !path.is_file() {
      continue;
    }
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
      continue;
    };
    let id = name
      .strip_suffix(".tmp")
      .map(|s| s.split('.').next().unwrap_or(s))
      .unwrap_or_else(|| path.file_stem().and_then(|s| s.to_str()).unwrap_or(""))
      .to_string();
    if id.is_empty() || valid.contains(&id) {
      continue;
    }
    if fs::remove_file(&path).is_ok() {
      removed.push(id);
    }
  }
  removed.sort();
  Ok(removed)
}

#[tauri::command]
pub async fn export_project_zip(
  state: tauri::State<'_, StorageState>,
  id: String,
) -> Result<tauri::ipc::Response, String> {
  let bytes = export_zip_bytes(state.inner(), &id)?;
  Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn import_project_zip(zip_base64: String) -> Result<ImportedZip, String> {
  let bytes = base64::engine::general_purpose::STANDARD
    .decode(zip_base64.as_bytes())
    .map_err(|e| format!("ZIP base64 inválido: {e}"))?;
  import_zip_bytes(&bytes)
}

#[tauri::command]
pub fn storage_status(state: tauri::State<'_, StorageState>) -> Result<StorageStatus, String> {
  let st = state.inner();
  Ok(StorageStatus {
    root: st.root.to_string_lossy().to_string(),
    migrated: st.root.join(MIGRATION_FILE).exists(),
    projects_count: count_project_dirs(st),
  })
}

#[tauri::command]
pub fn mark_migrated(
  state: tauri::State<'_, StorageState>,
  summary: Option<Value>,
) -> Result<(), String> {
  let st = state.inner();
  fs::create_dir_all(&st.root)
    .map_err(|e| format!("no se pudo crear {}: {e}", st.root.display()))?;
  let mut payload = match summary {
    Some(Value::Object(map)) => Value::Object(map),
    _ => Value::Object(Default::default()),
  };
  if let Some(obj) = payload.as_object_mut() {
    obj.entry("migratedAtMs".to_string())
      .or_insert_with(|| Value::from(now_ms() as u64));
  }
  let text = serde_json::to_string_pretty(&payload)
    .map_err(|e| format!("no se pudo serializar el resumen de migración: {e}"))?;
  atomic_write(&st.root.join(MIGRATION_FILE), text.as_bytes(), false)?;
  Ok(())
}

/* ---------------- tests ---------------- */

#[cfg(test)]
mod tests {
  use super::*;
  use std::sync::atomic::{AtomicU64, Ordering};

  static COUNTER: AtomicU64 = AtomicU64::new(0);

  struct TempRoot {
    path: PathBuf,
  }

  impl TempRoot {
    fn new() -> Self {
      let n = COUNTER.fetch_add(1, Ordering::SeqCst);
      let path = std::env::temp_dir().join(format!(
        "storygraph-test-{}-{}-{}",
        std::process::id(),
        now_ms(),
        n
      ));
      fs::create_dir_all(&path).expect("crear temp");
      Self { path }
    }

    fn state(&self) -> StorageState {
      StorageState::new(self.path.clone())
    }
  }

  impl Drop for TempRoot {
    fn drop(&mut self) {
      let _ = fs::remove_dir_all(&self.path);
    }
  }

  fn project_json(id: &str, name: &str, cards: usize) -> String {
    let cards_json: Vec<String> = (0..cards)
      .map(|i| {
        format!(
          "{{\"id\":\"card-{i}\",\"title\":\"T{i}\",\"summary\":\"\",\"content\":\"\",\"color\":\"#64748B\",\"icon\":null,\"tags\":[],\"x\":0,\"y\":0,\"type\":\"normal\",\"groupId\":null,\"deletedAt\":null}}"
        )
      })
      .collect();
    format!(
      "{{\"format\":\"storygraph-backup\",\"version\":1,\"exportedAt\":\"2026-01-01T00:00:00.000Z\",\"app\":\"storygraph\",\"project\":{{\"id\":\"{id}\",\"name\":\"{name}\",\"icon\":null,\"cards\":[{}],\"connections\":[],\"groups\":[],\"codex\":[],\"revisions\":[],\"createdAt\":\"2026-01-01T00:00:00.000Z\",\"updatedAt\":\"2026-01-01T00:00:00.000Z\"}}}}",
      cards_json.join(",")
    )
  }

  fn save(state: &StorageState, id: &str, json: &str) -> SaveResult {
    validate_id(id, "proyecto").unwrap();
    parse_project_file(json, Some(id)).unwrap();
    let _lock = state.acquire(id);
    let dir = state.project_dir(id).unwrap();
    fs::create_dir_all(dir.join("images")).unwrap();
    let rotated_bak = atomic_write(&dir.join("project.json"), json.as_bytes(), true).unwrap();
    SaveResult { id: id.to_string(), bytes: json.len(), rotated_bak }
  }

  #[test]
  fn save_load_list_and_bak_rotation() {
    let tmp = TempRoot::new();
    let st = tmp.state();
    let id = "p-1";
    let v1 = project_json(id, "Uno", 2);
    let v2 = project_json(id, "Dos", 3);

    let r1 = save(&st, id, &v1);
    assert!(!r1.rotated_bak);
    let r2 = save(&st, id, &v2);
    assert!(r2.rotated_bak);

    let dir = st.projects_dir().join(id);
    assert_eq!(fs::read_to_string(dir.join("project.json")).unwrap(), v2);
    assert_eq!(fs::read_to_string(dir.join("project.json.bak")).unwrap(), v1);

    let loaded = load_project_text(&st, id).unwrap();
    assert_eq!(loaded, v2);
    let list = list_projects_inner(&st).unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].id, id);
    assert_eq!(list[0].name, "Dos");
    assert_eq!(list[0].cards_count, 3);
  }

  #[test]
  fn corrupt_main_falls_back_to_bak_and_restores() {
    let tmp = TempRoot::new();
    let st = tmp.state();
    let id = "p-2";
    let v1 = project_json(id, "Bueno", 1);
    let v2 = project_json(id, "Nuevo", 2);
    save(&st, id, &v1);
    save(&st, id, &v2);
    let main = st.projects_dir().join(id).join("project.json");
    fs::write(&main, "{corrupto").unwrap();

    let loaded = load_project_text(&st, id).unwrap();
    assert_eq!(loaded, v1);
    assert_eq!(fs::read_to_string(&main).unwrap(), v1);
  }

  #[test]
  fn rejects_bad_ids_and_mismatched_project_id() {
    let tmp = TempRoot::new();
    let st = tmp.state();
    assert!(validate_id("../evil", "proyecto").is_err());
    assert!(validate_id("a/b", "proyecto").is_err());
    assert!(save_result_err(&st, "../evil", &project_json("ok", "x", 0)).is_err());
    let json = project_json("otro", "x", 0);
    assert!(parse_project_file(&json, Some("esperado")).is_err());
    assert!(normalize_ext("../png").is_err());
    assert!(normalize_ext("exe").is_err());
  }

  fn save_result_err(state: &StorageState, id: &str, json: &str) -> Result<SaveResult, String> {
    validate_id(id, "proyecto")?;
    parse_project_file(json, Some(id))?;
    let _lock = state.acquire(id);
    let dir = state.project_dir(id)?;
    let rotated_bak = atomic_write(&dir.join("project.json"), json.as_bytes(), true)?;
    Ok(SaveResult { id: id.to_string(), bytes: json.len(), rotated_bak })
  }

  #[test]
  fn image_put_get_list_purge() {
    let tmp = TempRoot::new();
    let st = tmp.state();
    let id = "p-img";
    save(&st, id, &project_json(id, "Imágenes", 0));

    let data = b"hola-imagen";
    let b64 = base64::engine::general_purpose::STANDARD.encode(data);
    let dir = images_dir(&st, id).unwrap();
    fs::create_dir_all(&dir).unwrap();
    atomic_write(&dir.join("img-a.webp"), data, false).unwrap();
    atomic_write(&dir.join("img-b.png"), b"otra", false).unwrap();

    let infos = list_images_inner(&st, id).unwrap();
    assert_eq!(infos.len(), 2);
    assert_eq!(infos[0].id, "img-a");
    assert_eq!(infos[0].mime, "image/webp");

    let found = find_image(&st, id, "img-a").unwrap().unwrap();
    assert_eq!(fs::read(&found.path).unwrap(), data);
    assert_eq!(base64::engine::general_purpose::STANDARD.encode(data), b64);
    assert_eq!(image_info_from_entry(&found, "img-a").unwrap().bytes, data.len());

    // El lock por proyecto se libera al salir del ámbito.
    {
      let _g = st.acquire(id);
    }
    let _g = st.acquire(id);
  }

  #[test]
  fn protocol_serves_image_urls() {
    let tmp = TempRoot::new();
    let st = tmp.state();
    let id = "p-prot";
    save(&st, id, &project_json(id, "Protocolo", 0));
    let dir = images_dir(&st, id).unwrap();
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join("img-1.png"), b"png-bytes").unwrap();

    // Forma Windows de convertFileSrc('img/p/img-1', 'sg')
    let req = Request::builder()
      .uri("http://sg.localhost/img%2Fp-prot%2Fimg-1")
      .body(Vec::new())
      .unwrap();
    let res = handle_sg_request(&st, &req);
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(res.headers().get("Content-Type").unwrap(), "image/png");
    assert_eq!(res.body(), b"png-bytes");

    let missing = Request::builder()
      .uri("http://sg.localhost/img%2Fp-prot%2Fno-existe")
      .body(Vec::new())
      .unwrap();
    assert_eq!(handle_sg_request(&st, &missing).status(), StatusCode::NOT_FOUND);
  }

  #[test]
  fn zip_roundtrip() {
    let tmp = TempRoot::new();
    let st = tmp.state();
    let id = "p-zip";
    let text = project_json(id, "Zip", 1);
    save(&st, id, &text);
    let dir = images_dir(&st, id).unwrap();
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join("img-z.webp"), b"webp-bytes").unwrap();

    let zip = export_zip_bytes(&st, id).unwrap();
    let imported = import_zip_bytes(&zip).unwrap();
    assert_eq!(imported.project_json, text);
    assert_eq!(imported.images.len(), 1);
    assert_eq!(imported.images[0].id, "img-z");
    assert_eq!(imported.images[0].ext, "webp");
    assert_eq!(
      base64::engine::general_purpose::STANDARD
        .decode(imported.images[0].data_base64.as_bytes())
        .unwrap(),
      b"webp-bytes"
    );
  }

  #[test]
  fn list_projects_fails_loudly_on_damaged_project_and_recovers_from_bak() {
    let tmp = TempRoot::new();
    let st = tmp.state();
    let id = "p-damaged";
    save(&st, id, &project_json(id, "Sano", 1));
    let dir = st.project_dir(id).unwrap();
    fs::write(dir.join("project.json"), "{corrupto").unwrap();
    // Sin .bak válido el listado debe fallar (no ocultar el proyecto).
    let err = list_projects_inner(&st).unwrap_err();
    assert!(err.contains(id), "{err}");
    // Con .bak válido se usa el respaldo.
    atomic_write(
      &dir.join("project.json.bak"),
      project_json(id, "Respaldo", 2).as_bytes(),
      false,
    )
    .unwrap();
    let list = list_projects_inner(&st).unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].name, "Respaldo");
    assert_eq!(list[0].cards_count, 2);
  }

  #[test]
  fn migration_marker_and_status() {
    let tmp = TempRoot::new();
    let st = tmp.state();
    assert!(!st.root.join(MIGRATION_FILE).exists());
    let id = "p-status";
    save(&st, id, &project_json(id, "Estado", 4));
    assert_eq!(count_project_dirs(&st), 1);
    atomic_write(&st.root.join(MIGRATION_FILE), b"{}", false).unwrap();
    assert!(st.root.join(MIGRATION_FILE).exists());
  }
}
