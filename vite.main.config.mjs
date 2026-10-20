import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    rollupOptions: {
      external: ['electron', '@xenova/transformers', 'onnxruntime-node'],
    },
  },
});
