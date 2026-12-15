import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import 'glisse/styles.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Diagnóstico de arranque del shell de escritorio (Tauri). Sólo hace algo si la
// app se lanzó con STORYGRAPH_STARTUP_LOG; en navegador no existe y se ignora.
type TauriInternals = { invoke?: (cmd: string) => Promise<unknown> }
const tauriInternals = (window as unknown as { __TAURI_INTERNALS__?: TauriInternals })
  .__TAURI_INTERNALS__

if (tauriInternals?.invoke) {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      tauriInternals.invoke?.('frontend_ready').catch(() => {})
    })
  })
}
