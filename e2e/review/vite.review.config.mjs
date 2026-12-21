// レビュー用: ほかの人がファイルを書きかえても、開いているページを読みこみ直さない（HMR と監視を止める）
import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';
export default defineConfig({
  root: new URL('../..', import.meta.url).pathname,
  base: './',
  plugins: [preact()],
  server: { host: '127.0.0.1', strictPort: true, hmr: false, watch: { ignored: ['**/*'] } },
});
