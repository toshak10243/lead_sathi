import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run dev`        → real app, talks to the API at VITE_API_URL
// `npm run dev:demo`   → same UI on in-memory sample data (no server needed)
// `npm run build:demo` → one self-contained HTML file (dist-demo/index.html) to show clients
export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode === 'demo' ? [viteSingleFile()] : [])],
  define: { __DEMO__: JSON.stringify(mode === 'demo') },
  build: { outDir: mode === 'demo' ? 'dist-demo' : 'dist' },
  server: { port: 5173 },
}));
