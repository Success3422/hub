import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Base path comes from VITE_BASE (default '/'). The GitHub Pages workflow
// sets VITE_BASE=/hub/ so assets and routes resolve under the project path.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd());
  return {
    base: env.VITE_BASE || '/',
    plugins: [react()],
    server: { port: 5173 },
  };
});
