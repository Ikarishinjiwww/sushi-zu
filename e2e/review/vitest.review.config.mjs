// 独立レビュー用の vitest 設定。e2e/review/*.review.test.ts だけを走らせる。
//   npx vitest run --config e2e/review/vitest.review.config.mjs [file]
import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: { environment: 'node', include: ['e2e/review/**/*.review.test.ts'], testTimeout: 180000, hookTimeout: 60000 },
});
