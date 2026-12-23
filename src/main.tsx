import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './lg.css'
import App from './App.tsx'
import { initPersistence } from './persistence'

// Diagnóstico de arranque del shell de escritorio (Tauri). Sólo hace algo si la
// app se lanzó con STORYGRAPH_STARTUP_LOG; en navegador no existe y se ignora.
type TauriInternals = { invoke?: (cmd: string) => Promise<unknown> }
const tauriInternals = (window as unknown as { __TAURI_INTERNALS__?: TauriInternals })
  .__TAURI_INTERNALS__

function notifyFrontendReady() {
  if (!tauriInternals?.invoke) return
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      tauriInternals.invoke?.('frontend_ready').catch(() => {})
    })
  })
}

function renderBootError(root: HTMLElement, err: unknown) {
  const message = err instanceof Error ? err.message : String(err)
  root.textContent = ''
  const wrap = document.createElement('div')
  wrap.style.cssText =
    'min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#0f1018;color:#e5e7eb;font-family:system-ui,sans-serif;'
  const box = document.createElement('div')
  box.style.cssText =
    'max-width:560px;width:100%;background:#171923;border:1px solid #2d3345;border-radius:16px;padding:24px;box-shadow:0 20px 60px rgba(0,0,0,.4);'
  const h = document.createElement('h1')
  h.textContent = 'No se pudo iniciar StoryGraph'
  h.style.cssText = 'font-size:20px;margin:0 0 10px;'
  const p = document.createElement('p')
  p.textContent =
    'No se pudieron cargar los proyectos desde el disco. No se modificó ningún archivo.'
  p.style.cssText = 'margin:0 0 12px;color:#9ca3af;line-height:1.5;'
  const pre = document.createElement('pre')
  pre.textContent = message
  pre.style.cssText =
    'white-space:pre-wrap;word-break:break-word;background:#0f1118;border:1px solid #2d3345;border-radius:10px;padding:12px;font-size:12px;color:#fca5a5;max-height:220px;overflow:auto;'
  const btn = document.createElement('button')
  btn.textContent = 'Reintentar'
  btn.style.cssText =
    'margin-top:16px;padding:10px 16px;border-radius:10px;border:0;background:#2563eb;color:#fff;font-weight:600;cursor:pointer;'
  btn.onclick = () => location.reload()
  box.append(h, p, pre, btn)
  wrap.append(box)
  root.append(wrap)
}

async function boot() {
  const rootEl = document.getElementById('root')!
  try {
    await initPersistence()
  } catch (err) {
    console.error('[StoryGraph] Error al iniciar la persistencia:', err)
    renderBootError(rootEl, err)
    return
  }
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
  notifyFrontendReady()
}

void boot()
