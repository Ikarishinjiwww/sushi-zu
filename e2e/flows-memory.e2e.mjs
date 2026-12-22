/**
 * 道具の流れ 5: メモリ（本番のビルドで、2 つの画面を 10 分）。
 *   E2E_BASE=http://127.0.0.1:5383 node e2e/flows-memory.e2e.mjs --minutes 10
 *   （E2E_BASE は `vite build` のあとの `vite preview` の URL。開発サーバーでも動くが、数字は本番で読む）
 *
 * 本番には window.__app も ?as= も無いので、画面の操作だけで動かす。
 * ルームはこのパソコンの中だけのもの（同じ context の 2 ページ。BroadcastChannel + IndexedDB でつながる）。
 * メンバーのページは、開く前に localStorage の uid を別の人のものにして、招待リンクから入る（ホストのページは読みこみ直さない）。
 *
 * 操作（ふつうの授業の速さ。数秒に 1 つ）: スタイルのプレビューと反映・色とフォント・元に戻す・ステップの切りかえ・
 *   文字サイズの調整・画像を追加（写真の画面を通す）してポスターに置く・メンバーの読みこみ直し。
 * 1 分ごと: GC のあとのヒープ（HeapProfiler.collectGarbage → Runtime.getHeapUsage）・DOM の要素数・リスナーの数（Memory.getDOMCounters）。
 * 表を shots/p3/flows/memory-<日時>.json に出す。--snap で、はじめと終わりにヒープのスナップショットを撮る（重い）。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, check, done } from './lib.mjs';

const argv = process.argv.slice(2);
const argOf = (n, d) => (argv.indexOf(n) >= 0 ? argv[argv.indexOf(n) + 1] : d);
const MINUTES = Number(argOf('--minutes', '10'));
const SNAP = argv.includes('--snap');
const BASE = process.env.E2E_BASE ?? 'http://127.0.0.1:5383';
const OUT = new URL('../shots/p3/flows/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

let seed = Number(argOf('--seed', '20261222'));
const rand = () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};
const pick = (a) => a[Math.floor(rand() * a.length)];

const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch(proxy ? { proxy: { server: proxy, bypass: '127.0.0.1,localhost' } } : {});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'ja-JP' });
if (!proxy) await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
const errors = [];
const watch = (p, l) => {
  p.on('pageerror', (e) => errors.push(`${l}: pageerror: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errors.push(`${l}: console: ${m.text()}`));
  return p;
};
async function until(page, fn, arg = null, timeout = 10000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try {
      if (await page.evaluate(fn, arg)) return true;
    } catch {
      /* 読みこみ中 */
    }
    await sleep(200);
  }
  return false;
}
async function join(page, name, sushi) {
  await page.waitForSelector('[data-testid=join]', { timeout: 20000 });
  await page.fill('[data-testid=join-name]', name);
  await page.click(`[data-testid=join] [role=radio][aria-label="${sushi}"]`);
  await page.click('[data-testid=join-submit]');
  await page.waitForSelector('[data-testid=room-pc]', { timeout: 20000 });
}
const panelOf = (p) => p.evaluate(() => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') ?? null);

// ───── ルーム ─────
const H = watch(await ctx.newPage(), 'host');
await H.goto(`${BASE}/`);
await H.click('[data-testid=create-solo]');
await join(H, 'あお', 'まぐろ');
const hash = await H.evaluate(() => location.hash);
const M = watch(await ctx.newPage(), 'member');
await M.setViewportSize({ width: 1093, height: 520 });
// メンバーは別の人（uid を替えてから開く。読みこみ直しても同じ人のまま）
await M.addInitScript(() => {
  try {
    localStorage.setItem('sushi-studio:uid', 'membmemorytest01');
    if (!sessionStorage.getItem('flows-member')) {
      localStorage.removeItem('sushi-studio:profile');
      sessionStorage.setItem('flows-member', '1');
    }
  } catch {
    /* 使えないときはそのまま */
  }
});
await M.goto(`${BASE}/${hash}`);
await join(M, 'みどり', 'えび');
const twoPeople = await until(H, () => (document.querySelector('[data-testid=lobby-members]')?.querySelectorAll('li').length ?? 0) >= 2, null, 15000);
check('本番: 2 人が同じルームに入る（ホストの集合に 2 人）', twoPeople);

const cdp = {};
for (const [p, n] of [
  [H, 'host'],
  [M, 'member'],
]) {
  cdp[n] = await ctx.newCDPSession(p);
  await cdp[n].send('HeapProfiler.enable');
}
async function measure(n) {
  const s = cdp[n];
  await s.send('HeapProfiler.collectGarbage');
  await sleep(200);
  await s.send('HeapProfiler.collectGarbage');
  const h = await s.send('Runtime.getHeapUsage');
  const c = await s.send('Memory.getDOMCounters');
  return { heapMB: Math.round((h.usedSize / 1048576) * 10) / 10, nodes: c.nodes, listeners: c.jsEventListeners, docs: c.documents };
}
async function snapshot(n, name) {
  const s = cdp[n];
  const chunks = [];
  const on = (e) => chunks.push(e.chunk);
  s.on('HeapProfiler.addHeapSnapshotChunk', on);
  await s.send('HeapProfiler.collectGarbage');
  await s.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
  s.off('HeapProfiler.addHeapSnapshotChunk', on);
  const file = `${OUT}${name}.heapsnapshot`;
  writeFileSync(file, chunks.join(''));
  return file;
}

// ───── 操作 ─────
let photoN = 0;
async function photoB64(page) {
  return page.evaluate(async (k) => {
    const c = document.createElement('canvas');
    c.width = 900;
    c.height = 700;
    const g = c.getContext('2d');
    g.fillStyle = '#4a3828';
    g.fillRect(0, 0, 900, 700);
    g.fillStyle = '#f4f1ea';
    g.fillRect(150, 120, 600, 460);
    g.fillStyle = ['#e0483f', '#2a7fd4', '#3aa55b'][k % 3];
    g.beginPath();
    g.ellipse(450, 350, 180, 90, 0, 0, Math.PI * 2);
    g.fill();
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
    const u = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < u.length; i += 1) s += String.fromCharCode(u[i]);
    return btoa(s);
  }, photoN);
}
async function escapeAll(p) {
  for (let i = 0; i < 2; i += 1) await p.keyboard.press('Escape').catch(() => undefined);
}
async function hostGo(id, n, name) {
  await H.click(`button[aria-label^="${n}. ${name}"]`);
  const all = H.locator('[data-testid=move-everyone]');
  if (await until(H, () => !!document.querySelector('[data-testid=move-everyone]'), null, 1500)) await all.click();
  await until(H, (x) => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === x, id, 8000);
}
const ops = {
  async style(p) {
    if ((await panelOf(p)) !== 'funiki') return false;
    await p.click('[data-guide=look-tabs] [role=radio] >> text="一覧"').catch(() => undefined);
    const ids = await p.evaluate(() => [...document.querySelectorAll('[data-testid=theme-choice]:not([data-applied])')].map((e) => e.getAttribute('data-theme')));
    if (ids.length === 0) return false;
    const id = pick(ids);
    await p.click(`[data-testid=theme-choice][data-theme="${id}"] button[aria-label$="をプレビュー"]`, { timeout: 5000 });
    await until(p, () => !!document.querySelector('[data-testid=try-bar]'), null, 15000);
    await sleep(800);
    if (rand() < 0.6) await p.click('[data-testid=try-bar] >> text=全員に反映', { timeout: 15000 }).catch(() => undefined);
    else await escapeAll(p);
    return true;
  },
  async colorFont(p) {
    if ((await panelOf(p)) !== 'funiki') return false;
    const tab = rand() < 0.5 ? '色' : 'フォント';
    await p.click(`[data-guide=look-tabs] [role=radio] >> text="${tab}"`);
    const sel = tab === '色' ? '[data-testid=colorway-picker]' : '[data-testid=typeset-picker]';
    await until(p, (s) => document.querySelectorAll(`${s} [data-key] button[aria-label$="をプレビュー"]`).length >= 3, sel, 8000);
    const keys = await p.evaluate((s) => [...document.querySelectorAll(`${s} [data-key]`)].map((e) => e.getAttribute('data-key')), sel);
    const k = pick(keys);
    await p.click(`${sel} [data-key="${k}"] button[aria-label$="をプレビュー"]`, { timeout: 5000 }).catch(() => undefined);
    await until(p, () => !!document.querySelector('[data-testid=try-bar]'), null, 15000);
    await sleep(600);
    if (rand() < 0.5) await p.click('[data-testid=try-bar] >> text=全員に反映', { timeout: 15000 }).catch(() => undefined);
    else await escapeAll(p);
    return true;
  },
  async undo(p) {
    const b = p.locator('[data-testid=undo]');
    if ((await b.count()) === 0 || (await b.isDisabled())) return false;
    await b.click();
    return true;
  },
  async typeSize(p) {
    if ((await panelOf(p)) !== 'narabe') return false;
    const open = await p.locator('[data-testid=fine-toggle][aria-expanded=true]').count();
    if (!open) await p.click('[data-testid=fine-toggle]');
    const b = p.locator(`[data-testid=fine-body] button[aria-label="文字サイズを${rand() < 0.5 ? '大きく' : '小さく'}"]`);
    if ((await b.count()) === 0 || (await b.isDisabled())) return false;
    await b.click();
    return true;
  },
  async addPhoto(p) {
    if ((await panelOf(p)) !== 'sushi') return false;
    photoN += 1;
    await p.click('[data-testid=add-file]');
    await p.waitForSelector('[data-testid=cutout-file-input]', { state: 'attached', timeout: 10000 });
    await p.setInputFiles('[data-testid=cutout-file-input]', { name: `p${photoN}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(await photoB64(p), 'base64') });
    if (!(await until(p, () => !!document.querySelector('[data-testid=cutout-sheet] [data-step=adjust], [data-testid=cutout-sheet] [data-step=result]'), null, 20000))) {
      if (process.env.FLOWS_DEBUG) {
        await p.screenshot({ path: `${OUT}debug-addphoto.png` });
        console.log('    addPhoto: 整える画面にならない', await p.evaluate(() => [...document.querySelectorAll('[data-testid=cutout-sheet] [data-step]')].map((e) => e.getAttribute('data-step')).join(',') + ' / ' + (document.querySelector('[data-testid=cutout-sheet]')?.textContent ?? 'シートなし').slice(0, 200)));
      }
      return escapeAll(p).then(() => false);
    }
    await p.click('[data-testid=cutout-next]');
    await p.fill('[data-testid=cutout-name]', `しゃしん${photoN}`);
    await p.click('[data-testid=cutout-submit]');
    await until(p, () => !!document.querySelector('[data-testid=cutout-done]'), null, 25000);
    await sleep(500);
    await p.click('[data-testid=cutout-finish]').catch(() => undefined);
    return true;
  },
  async place(p) {
    // レーンの絵を、ポスターの上へ引っぱって置く
    const items = p.locator('[data-testid=lane-strip] [data-asset-id]');
    const n = await items.count();
    if (n === 0) return false;
    const item = items.nth(Math.floor(rand() * n));
    await item.scrollIntoViewIfNeeded().catch(() => undefined);
    const a = await item.boundingBox();
    const st = await p.evaluate(() => {
      const r = document.querySelector('[data-testid=stage] .poster')?.getBoundingClientRect();
      return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
    });
    if (!a || !st) return false;
    const to = { x: st.x + st.w * (0.2 + rand() * 0.6), y: st.y + st.h * (0.2 + rand() * 0.6) };
    await p.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await p.mouse.down();
    await p.mouse.move(a.x + a.width / 2 - 20, a.y + a.height / 2 - 10, { steps: 3 });
    await p.mouse.move(to.x, to.y, { steps: 10 });
    await p.mouse.up();
    return true;
  },
  async reloadMember() {
    await M.reload();
    await M.waitForSelector('[data-testid=room-pc]', { timeout: 20000 });
    return true;
  },
};

// ───── 走らせる ─────
const rows = [];
const t0 = Date.now();
const counts = {};
async function sample(min) {
  const row = { min, host: await measure('host'), member: await measure('member') };
  rows.push(row);
  console.log(`  ${String(min).padStart(2)} 分: ホスト ${row.host.heapMB}MB・要素 ${row.host.nodes}・リスナー ${row.host.listeners} ／ メンバー ${row.member.heapMB}MB・要素 ${row.member.nodes}・リスナー ${row.member.listeners}`);
}
// はじめに、スタイルのステップまで進める
await H.click('[data-testid=start]');
await until(H, () => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === 'daimoku', null, 10000);
await sleep(2500);
await hostGo('funiki', 4, 'スタイル');
await sleep(2500);
await sample(0);
if (SNAP) console.log(`  スナップショット: ${await snapshot('member', 'memory-member-start')}`);
const STEPS = [
  ['funiki', 4, 'スタイル'],
  ['sushi', 5, 'イラスト'],
  ['narabe', 3, 'レイアウト'],
];
let stepI = Math.max(0, STEPS.findIndex((x) => x[0] === argOf('--start', 'funiki')));
if (stepI > 0) await hostGo(...STEPS[stepI]);
if (process.env.FLOWS_DEBUG) console.log(`    パネル: ホスト ${await panelOf(H)}・メンバー ${await panelOf(M)}`);
let nextMin = 1;
let lastStep = Date.now();
let lastReload = Date.now();
while (Date.now() - t0 < MINUTES * 60000) {
  // 2 分ごとにステップを替える（スタイル → イラスト → レイアウト → …）。メンバーは 3 分ごとに読みこみ直す
  if (Date.now() - lastStep > 120000) {
    stepI = (stepI + 1) % STEPS.length;
    const [id, n, name] = STEPS[stepI];
    await hostGo(id, n, name).catch(() => undefined);
    lastStep = Date.now();
    await sleep(2000);
  }
  if (Date.now() - lastReload > 180000) {
    await ops.reloadMember().catch((e) => errors.push(`reload: ${e.message}`));
    counts.reload = (counts.reload ?? 0) + 1;
    lastReload = Date.now();
  }
  const step = STEPS[stepI][0];
  const choices = step === 'funiki' ? ['style', 'style', 'colorFont', 'colorFont', 'undo'] : step === 'sushi' ? ['addPhoto', 'place', 'place', 'undo'] : ['typeSize', 'typeSize', 'undo'];
  const op = pick(choices);
  const who = rand() < 0.5 ? H : M;
  try {
    const okOp = await ops[op](who);
    if (process.env.FLOWS_DEBUG && !okOp) console.log(`    ${op}: 何もしない（パネル ${await panelOf(who)}）`);
    if (okOp) counts[op] = (counts[op] ?? 0) + 1;
  } catch (e) {
    counts[`${op}-skip`] = (counts[`${op}-skip`] ?? 0) + 1;
    if (process.env.FLOWS_DEBUG) console.log(`    ${op}: ${String(e.message).split('\n')[0]}`);
    await escapeAll(who);
  }
  await sleep(1500 + rand() * 2500);
  const min = Math.floor((Date.now() - t0) / 60000);
  if (min >= nextMin) {
    await sample(min);
    nextMin = min + 1;
  }
}
await escapeAll(H);
await escapeAll(M);
await sleep(1500);
await sample(MINUTES);
if (SNAP) console.log(`  スナップショット: ${await snapshot('member', 'memory-member-end')}`);
console.log(`  操作の回数: ${JSON.stringify(counts)}`);
const first = rows[1] ?? rows[0];
const last = rows[rows.length - 1];
const grow = (k) => Math.round((last[k].heapMB - first[k].heapMB) * 10) / 10;
console.log(`  1 分 → ${MINUTES} 分のヒープの増え: ホスト ${grow('host')}MB・メンバー ${grow('member')}MB`);
writeFileSync(`${OUT}memory-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, JSON.stringify({ base: BASE, minutes: MINUTES, counts, rows, errors }, null, 2));
check(`ヒープの増えが ${MINUTES} 分で +20MB 以下（ホスト ${grow('host')}MB）`, grow('host') <= 20);
check(`ヒープの増えが ${MINUTES} 分で +20MB 以下（メンバー ${grow('member')}MB）`, grow('member') <= 20);
check('操作が回った（スタイル・色やフォント・イラスト）', (counts.style ?? 0) + (counts.colorFont ?? 0) > 5 && (counts.addPhoto ?? 0) + (counts.place ?? 0) > 2, JSON.stringify(counts));
check('ページのエラーと console.error が 0 件', errors.length === 0, errors.slice(0, 5).join(' / '));
await browser.close();
done();
