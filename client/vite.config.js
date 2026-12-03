import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Page loads like refreshing /progress get the app; data requests go to the server
const api = {
  target: 'http://localhost:3000',
  bypass: (req) => (req.headers.accept?.includes('text/html') ? '/index.html' : undefined)
};

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/auth': api,
      '/users': api,
      '/api': api,
      '/progress': api
    }
  }
});