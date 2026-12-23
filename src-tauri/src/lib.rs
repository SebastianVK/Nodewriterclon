mod storage;

use std::sync::OnceLock;
use std::time::Instant;

use tauri::webview::PageLoadEvent;
use tauri::{LogicalSize, Manager};

use storage::StorageState;

/// Marca de tiempo del inicio del proceso, para diagnóstico de arranque.
static START: OnceLock<Instant> = OnceLock::new();

fn start_instant() -> Instant {
  *START.get_or_init(Instant::now)
}

/// Diagnóstico de arranque, opt-in: sólo escribe si el proceso recibió
/// `STORYGRAPH_STARTUP_LOG` (ruta de archivo). Sin la variable no hace nada,
/// así que no afecta al uso normal.
fn trace_startup(stage: &str) {
  let Ok(path) = std::env::var("STORYGRAPH_STARTUP_LOG") else {
    return;
  };
  let elapsed = start_instant().elapsed().as_millis();
  if let Ok(mut file) = std::fs::OpenOptions::new()
    .create(true)
    .append(true)
    .open(path)
  {
    use std::io::Write;
    let _ = writeln!(file, "{stage}: {elapsed} ms");
  }
}

/// La UI avisa cuando React ya montó y pintó su primer frame.
#[tauri::command]
fn frontend_ready() {
  trace_startup("frontend_ready");
}

/// La ventana se pide a 1280x800, pero en pantallas pequeñas (1366x768) eso no
/// cabe: se recorta al área disponible para que nunca quede fuera de pantalla.
fn fit_window_to_screen(app: &tauri::AppHandle) {
  let Some(window) = app.get_webview_window("main") else {
    return;
  };
  let Some(monitor) = window.current_monitor().ok().flatten() else {
    return;
  };
  let scale = monitor.scale_factor();
  let screen = monitor.size();
  // Margen para bordes del marco y barra de tareas.
  let available = LogicalSize::new(
    screen.width as f64 / scale - 24.0,
    screen.height as f64 / scale - 88.0,
  );
  let Ok(inner) = window.inner_size() else { return };
  let current = inner.to_logical::<f64>(scale);
  if current.width > available.width || current.height > available.height {
    let _ = window.set_size(LogicalSize::new(
      current.width.min(available.width),
      current.height.min(available.height),
    ));
    let _ = window.center();
    trace_startup("window_fit");
  }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  start_instant();

  let storage_state = StorageState::from_env_or_default();
  let _ = std::fs::create_dir_all(storage_state.projects_dir());

  tauri::Builder::default()
    .manage(storage_state)
    .register_uri_scheme_protocol("sg", |ctx, request| {
      let state = ctx.app_handle().state::<StorageState>();
      storage::handle_sg_request(state.inner(), &request)
    })
    .invoke_handler(tauri::generate_handler![
      frontend_ready,
      storage::list_projects,
      storage::load_project,
      storage::save_project,
      storage::delete_project,
      storage::put_image,
      storage::get_image,
      storage::list_images,
      storage::purge_images,
      storage::export_project_zip,
      storage::import_project_zip,
      storage::storage_status,
      storage::mark_migrated
    ])
    .on_page_load(|_webview, payload| {
      if matches!(payload.event(), PageLoadEvent::Finished) {
        trace_startup("page_load_finished");
      }
    })
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      trace_startup("setup");
      fit_window_to_screen(app.handle());
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
