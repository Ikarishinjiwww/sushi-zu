/**
 * 画面を実際のブラウザで動かして確かめるための小さな道具。
 *   import { withServer, launch, check, done } from './lib.mjs'
 * Playwright と Chromium はこの環境に入っている（npm には入れない）。
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';

const require = createRequire(import.meta.url);
export const { chromium, devices } = require('playwright');

let failures = 0;
let passes = 0;

/** 条件を確かめる。落ちても続ける（最後に done() でまとめて落とす） */
export function check(name, ok, detail = '') {
  if (ok) {
    passes += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failures += 1;
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
  return ok;
}

export function done() {
  console.log(`\n${passes} 通った / ${failures} 落ちた`);
  process.exit(failures > 0 ? 1 : 0);
}

/** vite の開発サーバーを立てて fn を走らせ、終わったら止める。port は担当ごとに別のものを使う */
export async function withServer(port, fn) {
  // E2E_PORT があれば、そちらを使う（ほかの人のサーバーと重ならないように）
  if (process.env.E2E_PORT) port = Number(process.env.E2E_PORT);
  // npx をはさむと子の vite が残ることがあるので、vite を直接立てる
  const root = new URL('..', import.meta.url).pathname;
  const child = spawn(process.execPath, [root + 'node_modules/vite/bin/vite.js', '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const base = `http://127.0.0.1:${port}`;
  try {
    let up = false;
    for (let i = 0; i < 80 && !up; i += 1) {
      await sleep(250);
      try {
        const res = await fetch(base + '/');
        up = res.ok;
      } catch {
        /* まだ立っていない */
      }
    }
    if (!up) throw new Error(`開発サーバーが立たなかった\n${log}`);
    await fn(base);
  } finally {
    child.kill('SIGTERM');
    await new Promise((resolve) => {
      const t = setTimeout(() => {
        child.kill('SIGKILL');
        resolve();
      }, 3000);
      child.once('exit', () => {
        clearTimeout(t);
        resolve();
      });
    });
  }
}

/** ブラウザを開く。ページのエラーを errors に集める */
export async function launch(options = {}) {
  const browser = await chromium.launch();
  const errors = [];
  const newPage = async (contextOptions = {}) => {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, locale: 'ja-JP', ...options, ...contextOptions });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`console: ${m.text()}`);
    });
    return page;
  };
  return { browser, newPage, errors };
}
