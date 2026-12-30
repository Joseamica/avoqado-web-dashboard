import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { textosPorIdioma } from './scripts/textos-por-idioma'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), textosPorIdioma()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    host: '0.0.0.0', // Allow access from other devices on the network (iPhone, etc.)
    allowedHosts: [
      'localhost',
      '.ngrok-free.dev', // Allow all ngrok subdomains
      '.trycloudflare.com', // Allow all Cloudflare quick tunnel subdomains
      'patchiest-noncommemorational-willia.ngrok-free.dev', // Specific ngrok URL for mobile testing
    ],
    proxy: {
      // Keep API calls same-origin in dev (works with tunnels/mobile)
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      // Socket.IO websocket proxy for real-time features
      '/socket.io': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        ws: true,
      },
    },
  },
  // Strip console.log/warn in production builds (P1 audit fix 2025-12-01)
  esbuild: {
    drop: mode === 'production' ? ['console', 'debugger'] : [],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          // Separate vendor libraries into their own chunks
          vendor: ['react', 'react-dom', 'react-router-dom'],
          ui: ['@radix-ui/react-dialog', '@radix-ui/react-dropdown-menu', '@radix-ui/react-select', '@radix-ui/react-tabs'],
          charts: ['recharts'],
          forms: ['react-hook-form', '@hookform/resolvers', 'zod'],
          firebase: ['@firebase/storage'],
          utils: ['axios', 'date-fns', 'luxon', 'clsx', 'tailwind-merge'],
        },
      },
    },
    // Increase chunk size warning limit
    chunkSizeWarningLimit: 1000,
  },
}))
