import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    rollupOptions: {
      input: { lab: 'index.html', accuracy: 'accuracy.html' },
    },
  },
});
