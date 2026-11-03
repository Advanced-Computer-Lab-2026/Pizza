import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { devApiProxy } from './devApiProxy.js'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': devApiProxy },
  },
})
