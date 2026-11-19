import path from 'node:path'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@/components': path.resolve(__dirname, './packages/en-ui/components'),
      '@/lib': path.resolve(__dirname, './packages/en-ui/lib'),
      '@': path.resolve(__dirname, './packages/en-ui'),
      '@en-app': path.resolve(__dirname, './packages/en-app'),
      '@en-ui': path.resolve(__dirname, './packages/en-ui'),
      '@en-platform': path.resolve(__dirname, './packages/en-platform'),
      '@en-core': path.resolve(__dirname, './packages/en-core'),
      '@en-windows': path.resolve(__dirname, './packages/en-windows'),
      '@en-envs': path.resolve(__dirname, './packages/en-envs'),
      '@en-i18n': path.resolve(__dirname, './packages/en-i18n'),
    },
  },
  base: './',
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
        completeNote: path.resolve(__dirname, 'complete-note.html'),
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
  },
})
