import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    // Los componentes de liquid glass (copia del registro de shadcn) se importan
    // como '@/components/liquid-glass'.
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  // Tauri: puerto fijo para que `devUrl` no se desincronice si 5173 está ocupado.
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
  },
})
