import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { melvorLiveSyncPlugin } from './vite-plugin-melvor-sync.js';

export default defineConfig({
  plugins: [react(), tailwindcss(), melvorLiveSyncPlugin()],
});
