/**
 * 公開する形（npm run build の dist/）を、GitHub Pages と同じように「サブの場所」に置いて確かめる。
 *   npm run build && node e2e/subpath.e2e.mjs
 *
 * 小さな静的サーバーで dist を /sushi-zu/ に置く。入口 → 単機の部屋 → 入る → ふんいきを当てる →
 * ためし用の内容（./packs/dummy.json）がサブの場所から読める → 書体が読める → 編集の舞台・ことばでたのむ（練習用の役）・
 * 写真の画面の、あとから読むファイルが読める → 測る係が小さな絵を作る → 切り抜きの作業役（Worker）が動く → PDF ができる。
 * # だけで決まる道すじが、読みこみ直しても生きている。ページのエラーと console.error が 0 件。
 */
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, check, done } from './lib.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const DIST = join(ROOT, 'dist');
const BASE_PATH = '/sushi-zu/';
const PORT = Number(process.env.E2E_PORT || 5194);
const OUT = join(ROOT, 'shots', 'subpath');
mkdirSync(OUT, { recursive: true });

if (!existsSync(join(DIST, 'index.html'))) {
  console.log('dist/ が無い。先に npm run build');
  process.exit(1);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
};

/** dist を /sushi-zu/ に置くだけのサーバー（それ以外の場所は 404） */
const requests = [];
const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  requests.push(url.pathname);
  if (url.pathname === '/sushi-zu') {
    res.writeHead(301, { location: BASE_PATH });
    return res.end();
  }
  if (!url.pathname.startsWith(BASE_PATH)) {
    res.writeHead(404);
    return res.end('not here');
  }
  let rel = decodeURIComponent(url.pathname.slice(BASE_PATH.length)) || 'index.html';
  if (rel.endsWith('/')) rel += 'index.html';
  const file = normalize(join(DIST, rel));
  if (!file.startsWith(DIST) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404);
    return res.end('not found');
  }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
const base = `http://127.0.0.1:${PORT}${BASE_PATH}`;

const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch(proxy ? { proxy: { server: proxy, bypass: '127.0.0.1,localhost' } } : {});
const errors = [];
const context = await browser.newContext({ viewport: { width: 1280, height: 600 }, locale: 'ja-JP', ignoreHTTPSErrors: true });
const page = await context.newPage();
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`);
});
const seen = [];
page.on('response', (r) => seen.push({ url: r.url(), status: r.status() }));
const workers = [];
page.on('worker', (w) => workers.push(w.url()));

async function until(fn, arg = null, timeout = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try {
      if (await page.evaluate(fn, arg)) return true;
    } catch {
      /* 読みこみ中 */
    }
    await sleep(150);
  }
  return false;
}
const loaded = (re) => seen.some((s) => re.test(new URL(s.url).pathname) && s.status === 200);
const panelIs = (id, timeout) => until((p) => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === p, id, timeout);

try {
  const t0 = Date.now();
  await page.goto(base);
  check('サブの場所で入口が出る', await until(() => !!document.querySelector('[data-testid=landing]')));
  await page.click('[data-testid=create-solo]');
  await page.waitForSelector('[data-testid=join]', { timeout: 15000 });
  check('部屋のリンクは # の後ろだけ（場所はサブのまま）', new URL(page.url()).pathname === BASE_PATH && /^#r=[a-z0-9]{20}/.test(new URL(page.url()).hash), page.url());
  await page.fill('[data-testid=join-name]', 'あお');
  await page.click('[data-testid=join] [role=radio][aria-label^="まぐろ"]');
  await page.click('[data-testid=join-submit]');
  check('部屋に入る', await until(() => !!document.querySelector('[data-testid=room-pc]')));
  check('ためし用の内容が、サブの場所から読める（./packs/dummy.json）', loaded(/^\/sushi-zu\/packs\/dummy\.json$/), seen.filter((s) => /dummy/.test(s.url)).map((s) => `${s.status} ${s.url}`).join(' '));
  check('サブの場所の外へは、何も取りにいかない', !requests.some((p) => !p.startsWith(BASE_PATH) && p !== '/favicon.ico'), requests.filter((p) => !p.startsWith(BASE_PATH)).join(' '));
  check('編集の舞台（あとから読むファイル）が読める', (await until(() => document.querySelector('[data-testid=stage] [data-editor]')?.getAttribute('data-editor') === 'editor', null, 20000)) && loaded(/\/assets\/editor-[^/]+\.js$/));
  // 読みこみ直し（# だけの道すじ）
  await page.reload();
  check('読みこみ直しても、同じ部屋に入り直す', await until(() => !!document.querySelector('[data-testid=room-pc]'), null, 20000));
  check('読みこみ直しても、場所はサブのまま', new URL(page.url()).pathname === BASE_PATH);

  // 招待リンクで 2 人目が入る（公開するビルドでは ?as= が効かないので、同じブラウザの別のタブを「別の人」にする:
  // そのタブだけ、この端末の uid の欄を別の値として読む。ルームの同期は同じブラウザのタブどうし（BroadcastChannel）で、ほんとうと同じ）
  // 公開するビルドには window.__app が無いので、集合のパネルの「リンクをコピー」で、写したものを読む
  await page.evaluate(() => {
    window.__copied = [];
    try {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => void window.__copied.push(String(t)) } });
    } catch {
      /* そのまま */
    }
  });
  await page.click('[data-testid=lobby-copy-invite]');
  await until(() => window.__copied.length > 0, null, 5000);
  const invite = await page.evaluate(() => window.__copied.at(-1) ?? '');
  check('招待リンクも、サブの場所のまま（# の後ろにルーム）', invite.startsWith(base) && /#r=[a-z0-9]{20}/.test(invite), invite.replace(/k=[^&]+/, 'k=…'));
  const guest = await context.newPage();
  guest.on('pageerror', (e) => errors.push(`guest: pageerror: ${e.message}`));
  guest.on('console', (m) => {
    if (m.type() === 'error') errors.push(`guest: console: ${m.text()}`);
  });
  await guest.addInitScript(() => {
    const get = Storage.prototype.getItem;
    const set = Storage.prototype.setItem;
    const mine = { 'sushi-studio:uid': 'guestaaaaaaaaaa1', 'sushi-studio:profile': null };
    Storage.prototype.getItem = function (k) {
      return this === window.localStorage && k in mine ? mine[k] : get.call(this, k);
    };
    Storage.prototype.setItem = function (k, v) {
      if (this === window.localStorage && k in mine) {
        mine[k] = String(v);
        return;
      }
      return set.call(this, k, v);
    };
  });
  const gUntil = async (fn, arg = null, timeout = 15000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      try {
        if (await guest.evaluate(fn, arg)) return true;
      } catch {
        /* 読みこみ中 */
      }
      await sleep(150);
    }
    return false;
  };
  await guest.goto(invite);
  await guest.waitForSelector('[data-testid=join]', { timeout: 20000 });
  await guest.fill('[data-testid=join-name]', 'みつ');
  await guest.click('[data-testid=join] [role=radio][aria-label^="えび"]');
  await guest.click('[data-testid=join-submit]');
  check('招待リンクで 2 人目が入る', await gUntil(() => !!document.querySelector('[data-testid=room-pc]') && !!document.querySelector('[data-testid=room-bar] button[aria-label="ルームのメンバー（2人）"]'), null, 20000));
  check('ホストの画面にも 2 人', await until(() => !!document.querySelector('[data-testid=room-bar] button[aria-label="ルームのメンバー（2人）"]'), null, 15000));
  check('2 人目はホストではない（ホストメニューが無い）', await gUntil(() => !!document.querySelector('[data-testid=room-pc]') && !document.querySelector('[data-testid=host-entry]')));

  // ことばでたのむ（練習用の役）
  await page.click('[data-testid=host-entry]');
  await page.waitForSelector('[data-testid=key-reader]');
  await page.fill('[data-testid=key-reader]', 'mock');
  await page.fill('[data-testid=key-painter]', 'mock');
  const remember = page.locator('[data-testid=host-helper] button', { hasText: 'キーを保存' });
  if (await remember.count()) await remember.click();
  const sw = page.locator('[data-testid=helper-switch]');
  if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
  await page.keyboard.press('Escape');
  check('ことばでたのむの処理役（あとから読むファイル）が読める', loaded(/\/assets\/ai-[^/]+\.js$/));

  // ふんいき
  await page.click('[data-testid=start]');
  await panelIs('daimoku');
  check('ホストがステップを 1 つ進めると、2 人目のパネルもタイトルになる', await gUntil(() => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === 'daimoku', null, 15000));
  await guest.close();
  await page.click('[data-testid=room-bar] [data-guide=next-step]');
  await panelIs('narabe');
  await page.click('[data-testid=room-bar] [data-guide=next-step]');
  check('ふんいきのパネル', await panelIs('funiki'));
  check('測る係が、ふんいきのカードに小さな絵を作る', await until(() => document.querySelectorAll('[data-testid=theme-choice] img').length >= 1, null, 30000));
  // スタイルの値は作り直しで変わるので、当てる前のポスターの色の変数と比べる
  const paperBefore = await page.evaluate(() => document.querySelector('[data-testid=stage] .poster')?.getAttribute('style') ?? '');
  await page.click('[data-theme=cobalt] button[aria-label="コバルトをプレビュー"]');
  await until(() => !!document.querySelector('[data-testid=try-bar]'), null, 20000);
  await until(() => !/サイズを確認中/.test(document.querySelector('[data-testid=try-bar]')?.textContent ?? ''), null, 20000);
  await page.click('[data-testid=try-bar] >> text=全員に反映');
  check('スタイルを全員に反映する', await until((b) => { const v = document.querySelector('[data-testid=stage] .poster')?.getAttribute('style') ?? ''; return !!v && v !== b && !document.querySelector('[data-testid=try-bar]'); }, paperBefore, 10000));
  const fonts = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, ''));
  });
  check('書体が読める', fonts.length > 0, fonts.slice(0, 6).join(', ') || 'なし');
  await page.fill('[data-testid=panel-funiki] [data-testid=ask] input', 'あったかい感じ');
  await page.keyboard.press('Enter');
  check('ことばでたのむと、案が 3 つ出る', await until(() => document.querySelectorAll('[data-testid=ask-request]:first-child [data-testid=ask-theme-card]').length === 3, null, 40000));
  await page.screenshot({ path: join(OUT, 'funiki.png') });

  // すしと絵: 写真の画面と、切り抜きの作業役
  await page.click('[data-testid=room-bar] [data-guide=next-step]');
  await panelIs('sushi');
  // 「画像を追加」: イラストが無いあいだは「いまやること」の行のボタン、あればパネルの 3 つの入口（古い作りでは、一覧の「＋」の中）
  const addFile = page.locator('[data-testid=add-file], [data-testid=task-card] button:has-text("画像を追加")').first();
  const ready = await addFile.waitFor({ timeout: 15000 }).then(() => true).catch(() => false);
  if (!ready) {
    // 落ちたときに何が出ていたかを残す（パネルの作りが変わったのか、ステップが進まなかったのか）
    const where = await page.evaluate(() => [document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel'), [...document.querySelectorAll('[data-testid]')].map((e) => e.getAttribute('data-testid')).filter((x) => /add|lane|picture|ways|task/.test(x)).join(',')]);
    await page.screenshot({ path: join(OUT, 'sushi-missing.png') });
    throw new Error(`イラストの入口が見つからない: ${JSON.stringify(where)}`);
  }
  await addFile.click();
  check('写真の画面（あとから読むファイル）が読める', (await until(() => !!document.querySelector('[data-testid=cutout-sheet]'), null, 15000)) && loaded(/\/assets\/cutout-[^/]+\.js$/));
  const photo = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 1200;
    c.height = 900;
    const g = c.getContext('2d');
    g.fillStyle = '#4a3828';
    g.fillRect(0, 0, 1200, 900);
    g.fillStyle = '#f4f1ea';
    g.fillRect(250, 180, 700, 520);
    g.strokeStyle = '#222';
    g.lineWidth = 8;
    g.beginPath();
    g.ellipse(600, 440, 200, 120, 0, 0, Math.PI * 2);
    g.stroke();
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 1) s += String.fromCharCode(buf[i]);
    return btoa(s);
  });
  await page.setInputFiles('[data-testid=cutout-file-input]', { name: 'paper.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(photo, 'base64') });
  check('切り抜きの作業役（Worker）が動いて、できあがりが出る', (await until(() => !!document.querySelector('[data-testid=cutout-preview] canvas'), null, 25000)) && workers.some((u) => /\/sushi-zu\/assets\/worker-[^/]+\.js$/.test(new URL(u).pathname)), workers.join(' '));
  await page.click('[data-testid=cutout-next]');
  await page.click('[data-testid=cutout-submit]');
  check('絵がレーンに入る', await until(() => document.querySelectorAll('[data-testid=lane-strip] [data-asset-id]').length === 1, null, 25000));
  await sleep(700);
  await page.click('[data-testid=cutout-finish]').catch(() => undefined);
  await until(() => !document.querySelector('[data-testid=cutout-sheet]'));
  // ポスターに置く
  await page.click('[data-testid=lane-strip] [data-asset-id]');
  await page.click('[data-testid=menu-place]');
  check('絵をポスターに置ける', await until(() => document.querySelectorAll('[data-testid=stage] .poster [data-sticker]').length === 1));

  // PDF
  await page.click('[data-testid=room-bar] [data-guide=next-step]');
  await panelIs('shiage');
  await page.evaluate(() => {
    window.__printed = 0;
    window.print = () => {
      window.__printed += 1;
    };
  });
  // 「PDFを作成」は、ホストが「完成にする」（保存 + ロック）を押したあとに出る
  if ((await page.locator('[data-testid=pdf]').count()) === 0) {
    await page.locator('[data-guide=finish]:visible').first().click();
    // 完成の確認の窓が出る版では、そこで「完成にする」を押す
    const go = page.locator('[data-testid=finish-go]');
    if (await go.first().waitFor({ state: 'visible', timeout: 3000 }).then(() => true).catch(() => false)) await go.first().click();
    await page.waitForSelector('[data-testid=pdf]', { timeout: 15000 });
    await page.waitForTimeout(3500); // 完成のお祝いが消えるのを待つ
  }
  await page.click('[data-testid=pdf]');
  await page.waitForSelector('[data-testid=pdf-confirm]');
  await page.click('[data-testid=pdf-go]');
  check('印刷の画面を開く', await until(() => window.__printed === 1, null, 30000));
  const pdfPath = join(OUT, 'poster.pdf');
  await page.pdf({ path: pdfPath, preferCSSPageSize: true, printBackground: true });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  let info = '';
  try {
    info = execFileSync('pdfinfo', [pdfPath]).toString();
  } catch (e) {
    info = String(e);
  }
  const size = /Page size:\s+([\d.]+) x ([\d.]+)/.exec(info);
  check('PDF: 1 枚・A0', /Pages:\s+1\b/.test(info) && !!size && Math.abs(Number(size[1]) - 3370.39) < 3, size?.[0] ?? info.slice(0, 120));
  console.log(`  （${Math.round((Date.now() - t0) / 1000)} 秒。書体: ${fonts.slice(0, 4).join(', ')}）`);
  check('ページのエラーと console.error が 0 件', errors.length === 0, errors.slice(0, 6).join('\n'));
} finally {
  await browser.close();
  server.close();
}
done();
