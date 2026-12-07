import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Tauri: puerto fijo para que `devUrl` no se desincronice si 5173 está ocupado.
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
  },
})
