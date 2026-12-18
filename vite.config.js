import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  server: {
    host: true,
    port: 2000,
    strictPort: true, // fail loudly instead of silently moving to another port
    open: true, // open the app in the browser when the dev server starts
    proxy: { '/api': 'http://localhost:5000' },
  },
});
