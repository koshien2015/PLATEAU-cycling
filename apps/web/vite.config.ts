import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { viteStaticCopy } from 'vite-plugin-static-copy'

const cesium = 'node_modules/cesium/Build/Cesium'

export default defineConfig({
  define: {
    CESIUM_BASE_URL: JSON.stringify('/cesiumStatic/'),
    BUILT_AT: JSON.stringify(new Date().toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })),
  },
  plugins: [
    react(),
    viteStaticCopy({
      targets: ['Workers', 'ThirdParty', 'Assets', 'Widgets'].map((dir) => ({
        src: `${cesium}/${dir}`,
        dest: 'cesiumStatic',
        rename: { stripBase: 4 },
      })),
    }),
  ],
  server: {
    fs: { allow: ['../..'] },
    // 開発時は gateway を --dev-origin http://localhost:5173 付きで起動する
    proxy: {
      '/api': 'http://127.0.0.1:8000',
      '/ws': { target: 'ws://127.0.0.1:8000', ws: true },
    },
  },
  build: {
    chunkSizeWarningLimit: 6000,
    rollupOptions: { input: ['index.html', 'feasibility.html'] },
  },
  test: { include: ['src/**/*.test.ts'] },
})
