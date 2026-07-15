import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const API = 'http://127.0.0.1:5000'

const proxyOpts = {
  target: API,
  changeOrigin: true,
  secure: false,
  timeout: 300000,        // 5 min — pipeline can be slow
  proxyTimeout: 300000,
}

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/process':    proxyOpts,
      '/status':     proxyOpts,
      '/download':   proxyOpts,
      '/result_url': proxyOpts,
    }
  }
})

