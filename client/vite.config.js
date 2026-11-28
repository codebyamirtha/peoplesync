import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `npm run build`      → dist/  (Vercel / any web host)
// `npm run build:live` → ../live/ (open with VS Code "Go Live"; relative paths + #/ routes)
export default defineConfig(({ mode }) => ({
  base: mode === 'live' ? './' : '/',
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:5000', '/uploads': 'http://localhost:5000' },
  },
  build: {
    outDir: mode === 'live' ? '../live' : 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 900,
    rollupOptions: { output: { manualChunks: { charts: ['recharts'], vendor: ['react', 'react-dom', 'react-router-dom'] } } },
  },
}));
