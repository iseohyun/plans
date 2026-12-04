import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { BUILD_TAG } from './src/version';

// 빌드 표시(BUILD_TAG)를 파일 이름에 넣어, 배포하면 강제 새로 고침 없이 새 파일을 받게 한다.
export default defineConfig({
  base: '/',
  plugins: [react()],
  server: { port: 5180 },
  build: {
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        entryFileNames: `assets/[name]-${BUILD_TAG}-[hash].js`,
        chunkFileNames: `assets/[name]-${BUILD_TAG}-[hash].js`,
        assetFileNames: `assets/[name]-${BUILD_TAG}-[hash].[ext]`,
        manualChunks: { firebase: ['firebase/app', 'firebase/auth', 'firebase/firestore'], leaflet: ['leaflet'] },
      },
    },
  },
});
