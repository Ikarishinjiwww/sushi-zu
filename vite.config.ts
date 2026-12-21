import preact from '@preact/preset-vite'
import { defineConfig } from 'vitest/config'

// 版の印（進行役の道具のいちばん下に「版 12/22 07:10」）。ビルドした時刻（日本の時刻）。
// 持ち主が「どの版でためしたか」を言えるようにするため。開発サーバーでは、立てた時刻
const stamp = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
  .formatToParts(new Date())
  .reduce<Record<string, string>>((o, x) => ((o[x.type] = x.value), o), {})
const BUILD_STAMP = `${stamp.month}/${stamp.day} ${stamp.hour}:${stamp.minute}`

// GitHub Pages のどの場所に置いても動くように、相対パスで出す
export default defineConfig({
  base: './',
  define: { __BUILD_STAMP__: JSON.stringify(BUILD_STAMP) },
  plugins: [preact()],
  build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 1200 },
  server: { host: '127.0.0.1', strictPort: true },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    testTimeout: 15000,
  },
})
