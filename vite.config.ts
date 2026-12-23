import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: './',
  server: {
    proxy: {
      '/ta': 'http://127.0.0.1:8765',
      '/api/simbase': 'http://127.0.0.1:8765',
    },
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 1600 },
})
