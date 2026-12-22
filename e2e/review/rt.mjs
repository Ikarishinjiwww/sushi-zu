/**
 * レビュー用の共通道具: 本物の Firebase の部屋を、アプリの画面で何人分も開く。
 * 設定の値は実行時に読むだけ。部屋は使い捨て（zzreview…）で、最後に消す。
 */
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { spawn } from 'node:child_process';
import { chromium } from '../lib.mjs';

/** HMR なしの開発サーバー（ほかの人の書きかえでページが読みこみ直されない） */
export async function withQuietServer(port, fn) {
  // E2E_PORT があれば、そちらを使う（ほかの人のサーバーと重ならないように）
  if (process.env.E2E_PORT) port = Number(process.env.E2E_PORT);
  const root = new URL('../..', import.meta.url).pathname;
  const child = spawn(process.execPath, [root + 'node_modules/vite/bin/vite.js', '--config', root + 'e2e/review/vite.review.config.mjs', '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const base = `http://127.0.0.1:${port}`;
  try {
    let up = false;
    for (let i = 0; i < 80 && !up; i += 1) {
      await sleep(250);
      try { up = (await fetch(base + '/')).ok; } catch {}
    }
    if (!up) throw new Error('server did not start\n' + log);
    await fn(base);
  } finally {
    child.kill('SIGTERM');
    await new Promise((r) => { const t = setTimeout(() => { child.kill('SIGKILL'); r(); }, 3000); child.once('exit', () => { clearTimeout(t); r(); }); });
  }
}

export const PRIVATE = '/home/claude/sushi-private/firebase.json';
export const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;

export function fbConfig() {
  return JSON.parse(readFileSync(PRIVATE, 'utf8'));
}
const b64url = (s) => Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function encF(cfg) {
  return b64url(JSON.stringify([cfg.apiKey, cfg.databaseURL, cfg.projectId]));
}
export function roomId() {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789';
  let s = 'zzreview';
  for (let i = 0; i < 14; i += 1) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}
export function key32() {
  const b = Buffer.alloc(32);
  for (let i = 0; i < 32; i += 1) b[i] = Math.floor(Math.random() * 256);
  return b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function uid(tag) {
  return (tag + 'aaaaaaaaaaaaaaaa').replace(/[^a-z0-9]/g, 'a').slice(0, 16);
}

export async function launchBrowser() {
  return chromium.launch(proxy ? { proxy: { server: proxy, bypass: '127.0.0.1,localhost' } } : {});
}

/**
 * 1 人分のページ。host なら作った印を置く。join=profile なら自動で入る。
 * hostKey: 作る端末の合いことば（部屋を作るときに一緒に書かれる）。hash: リンクに足すもの（進行役のリンクの `&h=…` など）
 */
export async function openPerson(browser, base, { room, f, k, who, host = false, hostKey = null, hash: hashExtra = '', profile = null, skew = 0, viewport = { width: 1280, height: 720 }, extra = {}, errors = [] }) {
  const context = await browser.newContext({ viewport, locale: 'ja-JP', ignoreHTTPSErrors: true, ...extra });
  if (!proxy) await context.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await context.addInitScript(
    ([room, who, host, profile, hostKey]) => {
      try {
        if (host) localStorage.setItem(`sushi-studio:app:created:${room}`, '1');
        if (hostKey && !localStorage.getItem(`sushi-studio:hostkey:${room}`)) localStorage.setItem(`sushi-studio:hostkey:${room}`, hostKey);
        if (profile) localStorage.setItem(`sushi-studio:app:joined:${room}:${who}`, JSON.stringify(profile));
      } catch {}
    },
    [room, who, host, profile, hostKey],
  );
  if (skew) await context.addInitScript((sk) => { const n = Date.now.bind(Date); Date.now = () => n() + sk; }, skew);
  const page = await context.newPage();
  const label = who.slice(0, 6);
  page.on('pageerror', (e) => errors.push(`${label}: pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${label}: console: ${m.text()}`);
  });
  const hash = `r=${room}${f ? `&f=${f}` : ''}${k ? `&k=${k}` : ''}${hashExtra}`;
  await page.goto(`${base}/?as=${who}#${hash}`);
  return { page, context, who };
}

export async function until(page, fn, arg = null, timeout = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try {
      if (await page.evaluate(fn, arg)) return true;
    } catch {}
    await sleep(150);
  }
  return false;
}

/** 部屋を消す（Node の中で Firebase SDK を使う） */
export async function deleteRoom(room) {
  const { initializeApp, deleteApp } = await import('firebase/app');
  const { getDatabase, ref, remove } = await import('firebase/database');
  const cfg = fbConfig();
  const app = initializeApp(cfg, `cleanup-${room}`);
  try {
    await remove(ref(getDatabase(app), `rooms/${room}`));
  } finally {
    await deleteApp(app);
  }
}
export async function readRoom(room, path) {
  const { initializeApp, deleteApp } = await import('firebase/app');
  const { getDatabase, ref, get } = await import('firebase/database');
  const cfg = fbConfig();
  const app = initializeApp(cfg, `read-${room}-${Math.random()}`);
  try {
    return (await get(ref(getDatabase(app), `rooms/${room}${path ? '/' + path : ''}`))).val();
  } finally {
    await deleteApp(app);
  }
}
