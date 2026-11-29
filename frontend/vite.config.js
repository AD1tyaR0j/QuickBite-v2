import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // Local dev proxies /api to the local backend by default.
  // Set VITE_DEV_PROXY_TARGET=https://quickbite-v2.onrender.com to develop against production.
  const proxyTarget = env.VITE_DEV_PROXY_TARGET || 'http://localhost:3001';

  return {
    plugins: [react()],
    build: {
      rollupOptions: {
        output: {
          // Long-lived vendor chunks: these rarely change between deploys
          manualChunks: {
            react: ['react', 'react-dom', 'react-router-dom'],
            motion: ['framer-motion'],
          },
        },
      },
    },
    server: {
      port: 5173,
      host: true,
      proxy: {
        '/api': {
          target: proxyTarget,
          changeOrigin: true,
        },
      },
    },
  };
});
