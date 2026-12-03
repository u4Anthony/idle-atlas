import process from 'node:process';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The save API is the Python backend (backend/); in dev, Vite forwards /api to it.
// IDLE_ATLAS_API_URL names it; `npm run dev` starts it on this default port.
const apiUrl = process.env.IDLE_ATLAS_API_URL || 'http://127.0.0.1:8787';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: { '/api': apiUrl },
  },
});
