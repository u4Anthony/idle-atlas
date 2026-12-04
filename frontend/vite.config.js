import process from 'node:process';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The save API is the Python backend (backend/). In dev, Vite forwards /api to it on IDLE_ATLAS_PORT,
// which `npm --prefix frontend run dev` sets for both (see README.md).
const apiPort = process.env.IDLE_ATLAS_PORT;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: apiPort ? { '/api': `http://127.0.0.1:${apiPort}` } : undefined,
  },
});
