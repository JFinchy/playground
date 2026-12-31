import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { GATEWAY_PROXY_PATTERN, isOwnPage } from './gateway-proxy'

// The MCP gateway sends no CORS headers, so the dashboard reads it through this server:
// its two read-only routes and nothing else. `vite preview` proxies the same.
const gateway = process.env.GATEWAY_URL ?? 'http://127.0.0.1:3500'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 4000,
    proxy: {
      [GATEWAY_PROXY_PATTERN]: {
        target: gateway,
        // The gateway refuses a Host that is not loopback; Origin is passed on for it to judge.
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/gateway-api/, ''),
        // 404 for a request from any other page.
        bypass: (req) => (isOwnPage(req.headers.origin, req.headers.host) ? undefined : false),
      },
    },
  },
})
