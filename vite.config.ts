import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const headers={'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'credentialless'};
export default defineConfig({
  worker:{format:'es'},
  plugins: [react()],
  base: './',
  server: { headers, host: '127.0.0.1', port: 4173, strictPort: true },
  preview: { headers, host: '127.0.0.1', port: 4173, strictPort: true },
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 1800 },
});
