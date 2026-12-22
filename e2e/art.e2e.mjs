/**
 * 「すしと絵」「しあげ」と、紙の絵を撮ってポスターに置く流れを、本物のブラウザで確かめる。
 *   node e2e/art.e2e.mjs
 *
 * 単機の部屋（同じブラウザの中のタブどうしで同期）に、ホストとメンバー（パソコン 1280×600）とスマホ（390 幅・指）。
 * 写真はページの中で合成する（机の上の紙・少しかたむき・やわらかい影・線の絵 / 色つきの絵）。本物のファイルの入れ口に入れる。
 * どの場面も、ページのエラーと console.error が 0 件であること。写真は shots/art/ に置く。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, check, done, withServer } from './lib.mjs';

const PORT = 5189;
const OUT = new URL('../shots/art/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const PC = { width: 1280, height: 600 };
const PHONE = { width: 390, height: 844 };
const UID = { host: 'arthostaaaaaaaa1', m1: 'artmembbbbbbbbb1', ph: 'artphoneccccccc1' };

const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch(proxy ? { proxy: { server: proxy, bypass: '127.0.0.1,localhost' } } : {});
const errors = [];
const degraded = [];

function watch(page, label) {
  page.on('pageerror', (e) => errors.push(`${label}: pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${label}: console: ${m.text()}`);
  });
  return page;
}

async function until(page, fn, arg = null, timeout = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try {
      if (await page.evaluate(fn, arg)) return true;
    } catch {
      /* 読みこみ中 */
    }
    await sleep(120);
  }
  return false;
}

const shot = async (page, name) => {
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}${name}.png` });
};

async function join(page, name, sushi) {
  await page.waitForSelector('[data-testid=join]', { timeout: 15000 });
  await page.fill('[data-testid=join-name]', name);
  await page.click(`[data-testid=join] [role=radio][aria-label="${sushi}"]`);
  await page.click('[data-testid=join-submit]');
}

/** ページの中で、机の上の紙の写真を作る（JPEG の base64） */
async function makePhoto(page, kind, opts = {}) {
  return page.evaluate(
    async ({ kind, opts }) => {
      const W = opts.w ?? 1600;
      const H = opts.h ?? 1200;
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const g = c.getContext('2d');
      // 机（こい木目）
      const grad = g.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, '#5b4632');
      grad.addColorStop(1, '#3e2f22');
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);
      let seed = 7;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 260; i += 1) {
        g.strokeStyle = `rgba(${30 + rnd() * 40},${20 + rnd() * 30},${10 + rnd() * 20},${0.12 + rnd() * 0.2})`;
        g.lineWidth = 1 + rnd() * 3;
        const y = rnd() * H;
        g.beginPath();
        g.moveTo(0, y);
        g.bezierCurveTo(W * 0.3, y + rnd() * 30 - 15, W * 0.6, y + rnd() * 30 - 15, W, y + rnd() * 20 - 10);
        g.stroke();
      }
      // 紙（少しかたむけて、やわらかい影）
      const pw = W * 0.6;
      const ph = pw * 0.72;
      g.save();
      g.translate(W / 2, H / 2);
      g.rotate((opts.tilt ?? -6) * (Math.PI / 180));
      g.shadowColor = 'rgba(0,0,0,0.45)';
      g.shadowBlur = 40;
      g.shadowOffsetX = 14;
      g.shadowOffsetY = 18;
      g.fillStyle = '#f4f1ea';
      g.fillRect(-pw / 2, -ph / 2, pw, ph);
      g.shadowColor = 'transparent';
      // 紙の上の明るさのむら
      const lg = g.createLinearGradient(-pw / 2, -ph / 2, pw / 2, ph / 2);
      lg.addColorStop(0, 'rgba(255,255,255,0.25)');
      lg.addColorStop(1, 'rgba(120,110,90,0.12)');
      g.fillStyle = lg;
      g.fillRect(-pw / 2, -ph / 2, pw, ph);
      // 絵: にぎりずし
      g.lineCap = 'round';
      g.lineJoin = 'round';
      if (kind === 'color') {
        g.fillStyle = '#fbfbf6';
        g.beginPath();
        g.ellipse(0, ph * 0.1, pw * 0.3, ph * 0.18, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#e0483f';
        g.beginPath();
        g.ellipse(0, -ph * 0.06, pw * 0.33, ph * 0.15, -0.05, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#2e6b3a';
        g.fillRect(-pw * 0.05, -ph * 0.2, pw * 0.1, ph * 0.42);
        g.strokeStyle = '#2b2b2b';
        g.lineWidth = 6;
        g.beginPath();
        g.ellipse(0, -ph * 0.06, pw * 0.33, ph * 0.15, -0.05, 0, Math.PI * 2);
        g.stroke();
      } else {
        g.strokeStyle = '#26262a';
        g.lineWidth = 7;
        g.beginPath();
        g.ellipse(0, ph * 0.1, pw * 0.3, ph * 0.17, 0, 0, Math.PI * 2);
        g.stroke();
        g.beginPath();
        g.moveTo(-pw * 0.34, -ph * 0.02);
        g.bezierCurveTo(-pw * 0.2, -ph * 0.3, pw * 0.25, -ph * 0.3, pw * 0.36, -ph * 0.05);
        g.bezierCurveTo(pw * 0.2, ph * 0.04, -pw * 0.2, ph * 0.04, -pw * 0.34, -ph * 0.02);
        g.stroke();
        g.lineWidth = 4;
        for (let i = -2; i <= 2; i += 1) {
          g.beginPath();
          g.moveTo(i * pw * 0.08 - pw * 0.02, -ph * 0.2);
          g.lineTo(i * pw * 0.08 + pw * 0.03, -ph * 0.03);
          g.stroke();
        }
      }
      g.restore();
      // ほんの少しのざらつき
      const img = g.getImageData(0, 0, W, H);
      for (let i = 0; i < img.data.length; i += 4) {
        const n = (rnd() - 0.5) * 10;
        img.data[i] += n;
        img.data[i + 1] += n;
        img.data[i + 2] += n;
      }
      g.putImageData(img, 0, 0);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (let i = 0; i < buf.length; i += 1) s += String.fromCharCode(buf[i]);
      return btoa(s);
    },
    { kind, opts },
  );
}

const fileOf = (name, b64, mimeType = 'image/jpeg') => ({ name, mimeType, buffer: Buffer.from(b64, 'base64') });

const assets = (page) => page.evaluate(() => window.__app.store.assets.value.map((a) => ({ id: a.id, label: a.label, lineArt: !!a.lineArt, kind: a.kind, mock: a.mock })));
const design = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__app.store.design.value)));
const laneIds = (page) => page.evaluate(() => [...document.querySelectorAll('[data-testid=lane-strip] [data-asset-id]')].map((b) => b.getAttribute('data-asset-id')));

/** 指で引っぱる（CDP の touch。ページに指の入力を送る） */
async function touchDrag(page, from, to, { hold = 0, steps = 14 } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const pt = (x, y) => [{ x: Math.round(x), y: Math.round(y), id: 1, radiusX: 6, radiusY: 6, force: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(from.x, from.y) });
  if (hold) await sleep(hold);
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t) });
    await sleep(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

async function mouseDrag(page, from, to, steps = 16) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    await page.mouse.move(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t);
    await sleep(12);
  }
  await page.mouse.up();
}

const centerOf = async (loc) => {
  const b = await loc.boundingBox();
  return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null;
};

async function main() {
await withServer(PORT, async (base) => {
  const context = await browser.newContext({ viewport: PC, locale: 'ja-JP', ignoreHTTPSErrors: true });
  if (!proxy) await context.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));

  // ═════ 部屋を作る・入る ═════
  console.log('部屋');
  const host = watch(await context.newPage(), 'host');
  await host.goto(`${base}/?as=${UID.host}`);
  await host.waitForSelector('[data-testid=landing]');
  await host.click('[data-testid=create-solo]');
  await join(host, 'あお', 'まぐろ');
  await host.waitForSelector('[data-testid=room-pc]');
  const hash = await host.evaluate(() => location.hash);
  const m1 = watch(await context.newPage(), 'm1');
  await m1.goto(`${base}/?as=${UID.m1}${hash}`);
  await join(m1, 'みどり', 'えび');
  await m1.waitForSelector('[data-testid=room-pc]');
  check('ホストとメンバーが部屋に入る', true);

  // すしと絵 へ（ホストが進める）
  await host.evaluate(() => window.__app.store.setMission('sushi'));
  const toPanel = (p, id) => until(p, (i) => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === i, id);
  check('みんなのパネルが「すしと絵」になる', (await toPanel(host, 'sushi')) && (await toPanel(m1, 'sushi')));
  check('すしと絵では、舞台が「絵を置く・動かす」になる', await until(m1, () => window.__app.ctx.tool.value === 'stickers'));
  const editorPresent = await until(m1, () => document.querySelector('[data-testid=stage] [data-editor]')?.getAttribute('data-editor') === 'editor', null, 10000);
  console.log(`  （編集の舞台: ${editorPresent ? 'あり' : 'なし（代わり）'}）`);
  await shot(m1, 'pc-sushi-empty');

  // ═════ パソコン: ファイル → 整える → 名前 → レーン ═════
  console.log('パソコンで画像からとりこむ');
  const linePhoto = await makePhoto(m1, 'line');
  const colorPhoto = await makePhoto(m1, 'color', { tilt: 4 });
  writeFileSync(`${OUT}input-line.jpg`, Buffer.from(linePhoto, 'base64'));
  writeFileSync(`${OUT}input-color.jpg`, Buffer.from(colorPhoto, 'base64'));

  // 3 つの入口は、0 個のときもパネルにいつも出る。「いまやること」の行は文だけで、入口（add-art）が光る（同じものを 2 か所に置かない）
  check('空のとき: 入口はパネルに 1 か所だけ（行にボタンは無い）', (await m1.locator('[data-testid=add-picture]').count()) === 1 && (await m1.locator('[data-testid=panel-sushi] [data-testid=task-card] button:has-text("画像を追加")').count()) === 0);
  check('空のとき: 入口が光の相手（add-art）', await until(m1, () => document.querySelector('.ui-root[data-guide-now]')?.getAttribute('data-guide-now') === 'add-art' && !!document.querySelector('[data-testid=add-picture][data-guide=add-art]')));
  check('空のとき: 3 つの入口の高さがそろい、名前が切れない', await m1.evaluate(() => {
    const bs = [...document.querySelectorAll('[data-testid=add-picture] button')];
    const hs = bs.map((b) => Math.round(b.getBoundingClientRect().height));
    return bs.length === 3 && new Set(hs).size === 1 && bs.every((b) => b.scrollWidth <= b.clientWidth + 1);
  }));
  check('空のとき: イラスト一覧に 1 文', (await m1.textContent('[data-testid=lane-empty]'))?.includes('まだイラストがありません'));
  await m1.click('[data-testid=add-phone]');
  await m1.waitForSelector('[data-testid=cam-qr]');
  const camLink = await m1.evaluate(() => document.querySelector('[data-testid=cam-qr] [title^="http"]')?.getAttribute('title') ?? document.querySelector('[data-testid=cam-qr]')?.textContent ?? '');
  check('スマホで撮る: QR とリンクに m=cam が入る', camLink.includes('m=cam'), camLink.slice(0, 120));
  await shot(m1, 'pc-add-phone-qr');
  await m1.click('[data-testid=cam-close]');
  await until(m1, () => !document.querySelector('[data-testid=cam-qr]'));
  await m1.click('[data-testid=add-file]');
  await m1.waitForSelector('[data-testid=cutout-sheet]');
  await shot(m1, 'pc-cutout-get');

  // 読めないファイル
  await m1.setInputFiles('[data-testid=cutout-file-input]', { name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('this is not a picture at all') });
  check('読めないファイル: やさしい 1 文が出る', await until(m1, () => /読み込めません|壊れて/.test(document.querySelector('[data-testid=cutout-error]')?.textContent ?? ''), null, 10000));
  await shot(m1, 'pc-cutout-error');

  await m1.setInputFiles('[data-testid=cutout-file-input]', fileOf('drawing.jpg', linePhoto));
  check('紙の 4 すみが見つかると、角の画面を飛ばして「仕上がりを見る」になる', await until(m1, () => document.querySelector('[data-testid=cutout-sheet] [data-step=result]') !== null, null, 15000));
  check('線画が選ばれている', await until(m1, () => document.querySelector('[data-testid=cutout-sheet] [role=radiogroup][aria-label="イラストの種類"] [aria-checked=true]')?.textContent === '線画'));
  check('できあがりの見本が出る', await until(m1, () => !!document.querySelector('[data-testid=cutout-preview] canvas'), null, 10000));
  check('線の絵: 線は文字の色になる、と書いてある', await until(m1, () => (document.querySelector('[data-testid=mode-explain]')?.textContent ?? '').includes('文字の色')));
  await shot(m1, 'pc-cutout-result');

  // 「角を直す」で角の画面へ。すみを動かす（虫めがねが出る）
  await m1.click('[data-testid=cutout-corners]');
  check('「角を直す」で角の画面になる', await until(m1, () => !!document.querySelector('[data-testid=cutout-sheet] [data-step=corners] [data-testid=corner-0]'), null, 5000));
  await shot(m1, 'pc-cutout-corners');
  const c0 = await centerOf(m1.locator('[data-testid=corner-0]'));
  const before = await m1.evaluate(() => JSON.stringify(window.__cutoutCorners ?? null));
  await m1.mouse.move(c0.x, c0.y);
  await m1.mouse.down();
  await m1.mouse.move(c0.x + 20, c0.y + 14, { steps: 6 });
  const loupe = await m1.locator('[data-testid=loupe]').count();
  await shot(m1, 'pc-cutout-corner-drag');
  await m1.mouse.move(c0.x + 30, c0.y + 20, { steps: 4 });
  await m1.mouse.up();
  check('すみを動かすと虫めがねが出る', loupe === 1);
  const c0b = await centerOf(m1.locator('[data-testid=corner-0]'));
  check('すみが動く', Math.abs(c0b.x - c0.x - 30) < 4 && Math.abs(c0b.y - c0.y - 20) < 4, JSON.stringify({ c0, c0b, before }));
  await m1.click('[data-testid=cutout-next]');
  check('角の画面の「次へ」で、仕上がりの画面', await until(m1, () => !!document.querySelector('[data-testid=cutout-sheet] [data-step=result]')));
  // 種類を変える → 説明が変わる
  await m1.click('[data-testid=cutout-sheet] [role=radio]:has-text("色つき")');
  check('種類を変えると説明が変わる', await until(m1, () => (document.querySelector('[data-testid=mode-explain]')?.textContent ?? '').includes('塗った色')));
  await m1.click('[data-testid=cutout-sheet] [role=radio]:has-text("線画")');
  // 線の濃さ
  const slider = m1.locator('[data-testid=cutout-sheet] input[type=range]');
  await slider.fill('80');
  check('線の濃さを変えられる', await until(m1, () => Number(document.querySelector('[data-testid=cutout-sheet] input[type=range]')?.value) === 80));
  // 地の色
  for (const [label, bg] of [
    ['白', 'white'],
    ['濃い色', 'dark'],
    ['紙の色', 'paper'],
  ]) {
    await m1.click(`[data-testid=cutout-sheet] [role=radio]:text-is("${label}")`);
    check(`見本の地: ${label}`, await until(m1, (b) => document.querySelector('[data-testid=cutout-preview]')?.getAttribute('data-bg') === b, bg));
    if (bg === 'dark') await shot(m1, 'pc-cutout-adjust-dark');
  }
  await m1.click('[data-testid=cutout-next]');
  await m1.waitForSelector('[data-testid=cutout-name]');
  check('名前のはじめは「イラスト1」', (await m1.inputValue('[data-testid=cutout-name]')) === 'イラスト1');
  await m1.fill('[data-testid=cutout-name]', 'まぐろの線');
  await shot(m1, 'pc-cutout-name');
  // 二度押し（同じところを、すばやく 2 回。2 回目が「もう1枚」に当たっても、何も起きない）
  const sb = await centerOf(m1.locator('[data-testid=cutout-submit]'));
  await m1.mouse.click(sb.x, sb.y);
  await m1.mouse.click(sb.x, sb.y);
  await sleep(250);
  await m1.mouse.click(sb.x, sb.y);
  check('できた画面になる', await until(m1, () => !!document.querySelector('[data-testid=cutout-done]'), null, 20000));
  await shot(m1, 'pc-cutout-done');
  await sleep(500);
  let list = await assets(m1);
  check('二度押しても、絵は 1 枚だけ', list.length === 1, JSON.stringify(list));
  check('線の絵は lineArt つき・drawing', list[0]?.lineArt === true && list[0]?.kind === 'drawing' && list[0]?.label === 'まぐろの線', JSON.stringify(list[0]));
  check('ホストのレーンにも流れてくる', await until(host, () => document.querySelectorAll('[data-testid=lane-strip] [data-asset-id]').length === 1));
  const lineId = list[0].id;

  // もう 1 枚（色つき）
  await sleep(800);
  const [chooser] = await Promise.all([m1.waitForEvent('filechooser', { timeout: 3000 }).catch(() => null), m1.click('[data-testid=cutout-again]')]);
  check('もう1枚: 押すとすぐ画像をえらぶ窓が開く', !!chooser);
  check('もう1枚: はじめの画面にもどる', await until(m1, () => !!document.querySelector('[data-testid=cutout-pick]')));
  await m1.setInputFiles('[data-testid=cutout-file-input]', fileOf('color.jpg', colorPhoto));
  check('2 枚目: 仕上がりの画面', await until(m1, () => document.querySelector('[data-testid=cutout-sheet] [data-step=result]') !== null, null, 15000));
  check('2 枚目: 色つきが選ばれる', await until(m1, () => document.querySelector('[data-testid=cutout-sheet] [role=radiogroup][aria-label="イラストの種類"] [aria-checked=true]')?.textContent === '色つき', null, 5000));
  await shot(m1, 'pc-cutout-adjust-color');
  await m1.click('[data-testid=cutout-next]');
  check('2 枚目: 名前のはじめは「イラスト1」（1 枚目は名前を変えたので）', (await m1.inputValue('[data-testid=cutout-name]')) === 'イラスト1');
  // 書きこみが届くまで「レーンにのった」と言わない: 届いていない書きこみが残っている形にする（store.pending を差しかえる）
  await m1.evaluate(async () => {
    const st = window.__app.store;
    // 画面と同じ signals の部品を使う（ちがう写しだと、画面が変化に気づかない）
    const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('@preact_signals.js'));
    const { signal } = await import(url);
    window.__heldPending = signal(1);
    window.__realPending = st.pending;
    Object.defineProperty(st, 'pending', { value: window.__heldPending, configurable: true, writable: true });
    return true;
  });
  await m1.click('[data-testid=cutout-submit]');
  check('2 枚目: できた', await until(m1, () => !!document.querySelector('[data-testid=cutout-done]'), null, 20000));
  await sleep(1500);
  check('届くまでは「おくっています…」で、「レーンにのった」は出ない', await m1.evaluate(() => !!document.querySelector('[data-testid=cutout-sending]') && !document.querySelector('[data-testid=cutout-arrived]')));
  await shot(m1, 'pc-cutout-sending');
  check('8 秒こえても届かなければ「つながりが弱い」', await until(m1, () => (document.querySelector('[data-testid=cutout-sending]')?.textContent ?? '').includes('通信が不安定'), null, 10000));
  await m1.evaluate(() => (window.__heldPending.value = 0));
  check('届いたら「イラスト一覧に追加しました」', await until(m1, () => !!document.querySelector('[data-testid=cutout-arrived]'), null, 4000));
  check('届いたら、そのまま「ポスターに配置」「清書する」が押せる', (await m1.locator('[data-testid=cutout-place]').count()) === 1 && (await m1.locator('[data-testid=cutout-clean]').count()) === 1);
  await m1.evaluate(() => {
    Object.defineProperty(window.__app.store, 'pending', { value: window.__realPending, configurable: true, writable: true });
  });
  await sleep(800);
  await m1.click('[data-testid=cutout-finish]');
  check('おわると閉じる', await until(m1, () => !document.querySelector('[data-testid=cutout-sheet]')));
  list = await assets(m1);
  check('色つきの絵は lineArt なし', list.length === 2 && list[0].lineArt === false, JSON.stringify(list));
  const colorId = list[0].id;
  check('レーンは新しい順', JSON.stringify(await laneIds(host)) === JSON.stringify([colorId, lineId]));
  await shot(m1, 'pc-sushi-lane');

  globalThis.__ids = { lineId, colorId };
  globalThis.__pages = { host, m1, context, base, hash, editorPresent };
  await phase2(base, hash, context, host, m1, editorPresent, lineId, colorId);

  for (const e of errors) console.log(`  ! ${e}`);
  check('ページのエラーと console.error が 0 件', errors.length === 0, `${errors.length} 件`);
  if (degraded.length) console.log(`\n代わりで確かめたもの:\n${degraded.map((d) => `  - ${d}`).join('\n')}`);
  await context.close();
});
}

/** 指で、いくつかの点を通って動かす（CDP の touch） */
async function touchPath(page, pts, { hold = 0, stepMs = 16, steps = 8 } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const tp = (p) => [{ x: Math.round(p.x), y: Math.round(p.y), id: 1, radiusX: 6, radiusY: 6, force: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(pts[0]) });
  if (hold) await sleep(hold);
  for (let k = 1; k < pts.length; k += 1) {
    const a = pts[k - 1];
    const b = pts[k];
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }) });
      await sleep(stepMs);
    }
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

const stickers = (page) => page.evaluate(() => Object.values(window.__app.store.design.value.stickers).map((s) => ({ ...s })));
const stickerBox = (page, id) =>
  page.evaluate((i) => {
    const r = document.querySelector(`[data-testid=stage] [data-sticker="${i}"]`)?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height } : null;
  }, id);
const laneItem = (page, id) => page.locator(`[data-testid=lane-strip] [data-asset-id="${id}"]`);
/** レーンの絵のまんなか（見えるところまでレーンを動かしてから） */
async function laneAt(page, id) {
  await page.evaluate((i) => document.querySelector(`[data-testid=lane-strip] [data-asset-id="${i}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }), id);
  await sleep(350);
  return centerOf(laneItem(page, id));
}
const stagePoint = async (page, fx = 0.5, fy = 0.45) => {
  const b = await page.locator('[data-testid=stage] .poster').first().boundingBox();
  return { x: b.x + b.width * fx, y: b.y + b.height * fy };
};
/** 指でたたく（hasTouch の無い同じ context の中で、CDP の touch で） */
async function tap(page, selector) {
  const loc = page.locator(selector).first();
  await loc.waitFor({ state: 'visible', timeout: 8000 });
  await loc.scrollIntoViewIfNeeded();
  const c = await centerOf(loc);
  const cdp = await page.context().newCDPSession(page);
  const tp = [{ x: Math.round(c.x), y: Math.round(c.y), id: 1, radiusX: 6, radiusY: 6, force: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp });
  await sleep(40);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await sleep(60);
}
const toastHas = (page, text, timeout = 5000) => until(page, (t) => [...document.querySelectorAll('[role=status]')].some((e) => e.textContent.includes(t)), text, timeout);

async function phase2(base, hash, context, host, m1, editorPresent, lineId, colorId) {
  // ═════ スマホ: m=cam のリンク → 撮る → パソコンのレーンに届く ═════
  console.log('スマホで撮る');
  const phone = watch(await context.newPage(), 'phone');
  const pcdp = await context.newCDPSession(phone);
  await pcdp.send('Emulation.setDeviceMetricsOverride', { width: PHONE.width, height: PHONE.height, deviceScaleFactor: 2, mobile: true });
  await pcdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await phone.setViewportSize(PHONE);
  // カメラを開いたまま、ページが開き直したことにする（iPhone で写真がなくなる場面。印だけ前のページから残っている）
  await phone.addInitScript(() => {
    try {
      if (!sessionStorage.getItem('e2e-camera-once')) {
        sessionStorage.setItem('e2e-camera-once', '1');
        sessionStorage.setItem('sushi-studio.camera-open.v1', '1');
      }
    } catch {
      /* なくてよい */
    }
  });
  await phone.goto(`${base}/?as=${UID.ph}${hash}&m=cam`);
  await join(phone, 'しろ', 'たまご');
  check('スマホ: m=cam のリンクから、撮る画面がひらく', await until(phone, () => !!document.querySelector('[data-testid=cutout-sheet] [data-testid=cutout-shoot]'), null, 15000));
  check(
    'スマホ: カメラのあいだに開き直していたら、1 行で言い、「写真の中からえらぶ」を先に出す',
    await phone.evaluate(() => {
      const lost = document.querySelector('[data-testid=cutout-camera-lost]');
      const album = document.querySelector('[data-testid=cutout-album]');
      const shoot = document.querySelector('[data-testid=cutout-shoot]');
      return !!lost && lost.textContent.includes('再読み込み') && !!album && !!shoot && !!(album.compareDocumentPosition(shoot) & Node.DOCUMENT_POSITION_FOLLOWING);
    }),
  );
  await shot(phone, 'phone-cam-lost');
  check('スマホ: 横にはみ出さない', await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await shot(phone, 'phone-cam-get');
  const phonePhoto = await makePhoto(phone, 'line', { w: 1200, h: 1600, tilt: 8 });
  await phone.setInputFiles('[data-testid=cutout-camera-input]', fileOf('IMG_0001.jpg', phonePhoto));
  check('スマホ: 仕上がりの画面', await until(phone, () => !!document.querySelector('[data-testid=cutout-sheet] [data-step=result]'), null, 15000));
  await until(phone, () => !!document.querySelector('[data-testid=cutout-preview] canvas'), null, 10000);
  await shot(phone, 'phone-adjust-result');
  await tap(phone, '[data-testid=cutout-corners]');
  await phone.waitForSelector('[data-testid=corner-editor] [data-testid=corner-2]');
  await shot(phone, 'phone-adjust-corners');
  // 指ですみを動かす（虫めがね）
  const pc2 = await centerOf(phone.locator('[data-testid=corner-2]'));
  const tcdp = await context.newCDPSession(phone);
  const tp = (x, y) => [{ x: Math.round(x), y: Math.round(y), id: 1, radiusX: 8, radiusY: 8, force: 1 }];
  await tcdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(pc2.x, pc2.y) });
  for (let i = 1; i <= 6; i += 1) {
    await tcdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(pc2.x - i * 3, pc2.y - i * 3) });
    await sleep(20);
  }
  const phoneLoupe = await phone.locator('[data-testid=loupe]').count();
  await shot(phone, 'phone-adjust-loupe');
  await tcdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await tcdp.detach();
  check('スマホ: 指ですみを動かすと虫めがねが出る', phoneLoupe === 1);
  const pc2b = await centerOf(phone.locator('[data-testid=corner-2]'));
  check('スマホ: すみが指について動く', Math.abs(pc2b.x - (pc2.x - 18)) < 4 && Math.abs(pc2b.y - (pc2.y - 18)) < 4, JSON.stringify({ pc2, pc2b }));
  // 画面を横にしても、続きのまま
  await phone.setViewportSize({ width: 844, height: 390 });
  await sleep(400);
  await shot(phone, 'phone-adjust-landscape');
  await phone.setViewportSize(PHONE);
  await sleep(300);
  check('スマホ: 横にして戻しても、角の画面のまま', await until(phone, () => !!document.querySelector('[data-testid=cutout-sheet] [data-step=corners]') && !!document.querySelector('[data-testid=corner-editor]')));
  await tap(phone, '[data-testid=cutout-next]');
  await until(phone, () => !!document.querySelector('[data-testid=cutout-sheet] [data-step=result]'));
  await tap(phone, '[data-testid=cutout-next]');
  await phone.waitForSelector('[data-testid=cutout-name]');
  await phone.fill('[data-testid=cutout-name]', 'えびの絵');
  await shot(phone, 'phone-name');
  await tap(phone, '[data-testid=cutout-submit]');
  check('スマホ: できた画面', await until(phone, () => !!document.querySelector('[data-testid=cutout-done]'), null, 20000));
  await sleep(600);
  await shot(phone, 'phone-done');
  const arrived = (p) => until(p, () => window.__app.store.assets.value.some((a) => a.label === 'えびの絵') && [...document.querySelectorAll('[data-testid=lane-strip] [data-asset-id]')].length === 3, null, 10000);
  check('スマホで撮った絵が、2 つのパソコンのレーンに届く', (await arrived(host)) && (await arrived(m1)));
  await shot(m1, 'pc-lane-arrived');
  const phoneAsset = (await assets(m1)).find((a) => a.label === 'えびの絵');
  check('スマホの絵: 線の絵として入る', phoneAsset?.lineArt === true, JSON.stringify(phoneAsset));
  // 途中でやめると、1 回だけたずねる
  await sleep(700);
  await tap(phone, '[data-testid=cutout-finish]');
  check('スマホ: おわると、スマホのはじめの画面', await until(phone, () => !!document.querySelector('[data-testid=phone-home]')));
  await shot(phone, 'phone-home');
  await tap(phone, '[data-testid=shoot]');
  await phone.waitForSelector('[data-testid=cutout-camera-input]', { state: 'attached' });
  await phone.setInputFiles('[data-testid=cutout-camera-input]', fileOf('IMG_0002.jpg', phonePhoto));
  await until(phone, () => !!document.querySelector('[data-testid=cutout-sheet] [data-step=result], [data-testid=cutout-sheet] [data-step=corners]'), null, 15000);
  await tap(phone, '[data-testid=cutout-close]');
  check('スマホ: 途中で閉じると、すてるかたずねる', await until(phone, () => !!document.querySelector('[data-testid=leave-discard]')));
  await shot(phone, 'phone-leave');
  await tap(phone, '[data-testid=leave-stay]');
  check('スマホ: つづけると、そのまま', await until(phone, () => !document.querySelector('[data-testid=leave-discard]') && !!document.querySelector('[data-testid=cutout-sheet] [data-step=result], [data-testid=cutout-sheet] [data-step=corners]')));
  await tap(phone, '[data-testid=cutout-close]');
  await tap(phone, '[data-testid=leave-discard]');
  check('スマホ: すてて閉じる', await until(phone, () => !!document.querySelector('[data-testid=phone-home]') && !document.querySelector('[data-testid=cutout-sheet]')));
  check('スマホ: すてた絵はレーンに入らない', (await assets(m1)).length === 3);

  // ═════ レーンから舞台へ（マウス・指） ═════
  console.log('レーンから引っぱって置く');
  const handle = await m1.evaluate(() => !!window.__app.ctx.editor.value);
  if (!handle) degraded.push('編集の舞台は出ているが ctx.editor（操作口）が null のまま（src/app/stage の Fallback が後から null を書く）。舞台へ落とす確かめは、パネル側の代わりの置き方（紙の座標に変えて addSticker）で走った');
  if (editorPresent) {
    const drop = await stagePoint(m1, 0.42, 0.5);
    const from = await laneAt(m1, colorId);
    await m1.mouse.move(from.x, from.y);
    await m1.mouse.down();
    await m1.mouse.move(from.x - 30, from.y - 10, { steps: 4 });
    await m1.mouse.move(drop.x, drop.y, { steps: 12 });
    const ghost = await m1.locator('[data-testid=drag-ghost]').count();
    const dragging = await m1.evaluate(() => !!window.__app.ctx.dragAsset.value);
    await shot(m1, 'pc-drag-mouse');
    await m1.mouse.up();
    check('マウス: 持ち上げると影がつき、舞台に知らせる', ghost === 1 && dragging);
    let list = await stickers(m1);
    const s1 = list.find((x) => x.assetId === colorId);
    check('マウス: 落とした場所に絵が置かれる', !!s1);
    const b1 = s1 ? await stickerBox(m1, s1.id) : null;
    check('マウス: 絵のまんなかが、手を離したところ', !!b1 && Math.abs(b1.x - drop.x) < 24 && Math.abs(b1.y - drop.y) < 24, JSON.stringify({ b1, drop }));
    check('マウス: ホストの画面にも出る', await until(host, (i) => !!document.querySelector(`[data-testid=stage] [data-sticker="${i}"]`), s1?.id));
    check('マウス: 引っぱり終えても、メニューは開かない', (await m1.locator('[data-testid=asset-menu]').count()) === 0);
    await sleep(350);
    check('ドラッグの影は消える', (await m1.locator('[data-testid=drag-ghost]').count()) === 0 && (await m1.evaluate(() => window.__app.ctx.dragAsset.value === null)));

    // 指: 縦に引き出してから舞台へ
    await m1.locator('[data-testid=lane-strip]').scrollIntoViewIfNeeded();
    const drop2 = await stagePoint(m1, 0.62, 0.35);
    const from2 = await laneAt(m1, lineId);
    await m1.evaluate(() => { window.__plog = []; for (const t of ['pointerdown','pointermove','pointerup','pointercancel']) window.addEventListener(t, (e) => window.__plog.push(t[7] + Math.round(e.clientX) + ',' + Math.round(e.clientY) + (e.target.closest?.('[data-asset-id]') ? 'A' : '')), true); });
    await touchPath(m1, [from2, { x: from2.x + 2, y: from2.y - 40 }, { x: drop2.x, y: drop2.y }], { steps: 10 });
    list = await stickers(m1);
    const s2 = list.find((x) => x.assetId === lineId);
    check('指（縦に引き出す）: 絵が置かれる', !!s2, JSON.stringify(list.map((x) => x.assetId)) + JSON.stringify(from2) + (await m1.evaluate(() => window.__plog.slice(0, 30).join(' '))));
    const b2 = s2 ? await stickerBox(m1, s2.id) : null;
    check('指: 絵のまんなかが、指を離したところ', !!b2 && Math.abs(b2.x - drop2.x) < 24 && Math.abs(b2.y - drop2.y) < 24, JSON.stringify({ b2, drop2 }));
    check('指: ホストの画面にも出る', await until(host, (i) => !!document.querySelector(`[data-testid=stage] [data-sticker="${i}"]`), s2?.id));

    // 指: 長押ししてから横へ
    const n0 = (await stickers(m1)).length;
    const from3 = await laneAt(m1, phoneAsset.id);
    const drop3 = await stagePoint(m1, 0.25, 0.6);
    await touchPath(m1, [from3, { x: drop3.x, y: drop3.y }], { hold: 420, steps: 14 });
    check('指（長押し）: 絵が置かれる', await until(m1, (n) => Object.keys(window.__app.store.design.value.stickers).length === n + 1, n0, 2000), JSON.stringify({ from3, drop3 }));

    // 指: 横にすばやく動かすのはスクロール（置かない）
    const n1 = (await stickers(m1)).length;
    const from4 = await laneAt(m1, colorId);
    await touchPath(m1, [from4, { x: from4.x - 160, y: from4.y + 2 }], { steps: 8, stepMs: 10 });
    await sleep(300);
    check('指: 横に動かすとスクロールで、絵は置かれない', (await stickers(m1)).length === n1 && (await m1.locator('[data-testid=drag-ghost]').count()) === 0);
    // 外で離すと、もどる
    const from5 = await laneAt(m1, colorId);
    await mouseDrag(m1, from5, { x: from5.x, y: from5.y - 120 });
    await sleep(350);
    check('何もないところで離すと、もどる（置かない）', (await stickers(m1)).length === n1 && (await m1.locator('[data-testid=drag-ghost]').count()) === 0);
  } else {
    degraded.push('編集の舞台が無かったので、引っぱって置くかわりに「ポスターに置く」を確かめた');
  }

  // ポスターに置く（引っぱらずに）
  await laneItem(m1, phoneAsset.id).click();
  await m1.waitForSelector('[data-testid=asset-menu]');
  await shot(m1, 'pc-lane-menu');
  const nPlace = (await stickers(m1)).length;
  await m1.click('[data-testid=menu-place]');
  check('「ポスターに置く」: 紙のまんなかに置かれる', await until(m1, (n) => Object.keys(window.__app.store.design.value.stickers).length === n + 1, nPlace));
  check('「ポスターに置く」: 置いた絵が選ばれ、そばに帯が出る', await until(m1, () => !!window.__app.ctx.selectedSticker.value && !!document.querySelector('[data-ed-ui] [data-ed-remove]')));
  await shot(m1, 'pc-selected');

  // ═════ 選んだ絵の操作（舞台の上の帯。帯は編集の舞台が描き、このステップの操作を足す） ═════
  console.log('選んだ絵');
  const selId = await m1.evaluate(() => window.__app.ctx.selectedSticker.value);
  const get = () => m1.evaluate((i) => ({ ...window.__app.store.design.value.stickers[i] }), selId);
  const barIds = await m1.evaluate(() => [...document.querySelectorAll('[data-ed-ui] [data-ed-tool]')].map((b) => b.getAttribute('data-ed-tool')));
  check('帯に「前面へ」「清書する」「言葉で修正」', JSON.stringify(barIds) === JSON.stringify(['raise', 'finish', 'ask']), JSON.stringify(barIds));
  check('パネルに、選んだイラストの長い一覧は無い', (await m1.locator('[data-testid=panel-sushi] [data-testid=selected-sticker]').count()) === 0);
  await m1.click('[data-ed-ui] [data-ed-layer]');
  check('文字のうしろへ', await until(m1, (i) => window.__app.store.design.value.stickers[i]?.layer === 'back', selId));
  check('ホストの画面でも、文字のうしろ', await until(host, (i) => window.__app.store.design.value.stickers[i]?.layer === 'back', selId));
  await shot(m1, 'pc-selected-back');
  await m1.click('[data-ed-ui] [data-ed-layer]');
  check('文字の前へ', await until(m1, (i) => window.__app.store.design.value.stickers[i]?.layer === 'front', selId));
  const zBefore = (await get()).z;
  await m1.click('[data-ed-ui] [data-ed-tool=raise]');
  await sleep(300);
  const zs = (await stickers(m1)).filter((x) => x.layer === 'front' && x.id !== selId).map((x) => x.z);
  check('前面へ: いちばん手前', (await get()).z >= Math.max(zBefore, ...zs));
  const nReqA = await m1.evaluate(() => window.__app.store.requests.value.length);
  await m1.click('[data-ed-ui] [data-ed-tool=ask]');
  check('言葉で修正: 欄にこのイラストが添えられる', await until(m1, (id) => window.__app.ctx.askAbout.value?.assetId === id, phoneAsset.id));
  check('言葉で修正: まだ送らない', (await m1.evaluate(() => window.__app.store.requests.value.length)) === nReqA);
  await m1.evaluate(() => (window.__app.ctx.askAbout.value = null));
  const stBeforeRemove = await get();
  await m1.click('[data-ed-ui] [data-ed-remove]');
  check('外す: 絵がなくなる', await until(m1, (i) => !window.__app.store.design.value.stickers[i], selId));
  check('外す: 「イラストを外しました」', await until(m1, () => document.body.textContent.includes('イラストを外しました')));
  await m1.click('[data-ed-notice] button:has-text("元に戻す")');
  check('元に戻す: 同じところにもどる', await until(m1, (s) => Object.values(window.__app.store.design.value.stickers).some((x) => x.assetId === s.assetId && x.x === s.x && x.y === s.y && x.w === s.w && x.rot === s.rot), stBeforeRemove));

  // ═════ 場所（メニューから・引っぱって） ═════
  console.log('場所');
  await m1.evaluate(() => (window.__app.ctx.selectedSticker.value = null));
  await sleep(200);
  await m1.locator('[data-testid="slot-participant:A"]').scrollIntoViewIfNeeded();
  await m1.click('[data-testid="slot-participant:A"]');
  await m1.waitForSelector('[data-testid=slot-popover]');
  await shot(m1, 'pc-slot-popover');
  await m1.click(`[data-testid="slot-pick-${colorId}"]`);
  check('メニューから: 協力者 A の印がその絵になる', (await design(m1)).slots['participant:A'] === colorId);
  const markerShows = (p, slot) => until(p, (sl) => [...document.querySelectorAll(`[data-testid=stage] .poster [data-slot="${sl}"]`)].some((e) => e.querySelector('img, .p-lineart')), slot);
  check('ポスターの印がその絵になる（2 つの画面で）', (await markerShows(m1, 'participant:A')) && (await markerShows(host, 'participant:A')));
  // 引っぱって B へ（レーンと場所が両方見えるところで）
  await m1.evaluate(() => document.querySelector('[data-testid=lane-strip]').scrollIntoView({ block: 'start' }));
  await sleep(200);
  const tileB = await centerOf(m1.locator('[data-testid="slot-participant:B"]'));
  const fromL = await laneAt(m1, lineId);
  await m1.mouse.move(fromL.x, fromL.y);
  await m1.mouse.down();
  await m1.mouse.move(fromL.x, fromL.y + 20, { steps: 3 });
  await m1.mouse.move(tileB.x, tileB.y, { steps: 10 });
  const overTile = await m1.evaluate(() => document.querySelector('[data-testid="slot-participant:B"]')?.hasAttribute('data-drop-over'));
  await shot(m1, 'pc-drag-to-slot');
  await m1.mouse.up();
  check('引っぱって: タイルが光る', overTile === true);
  check('引っぱって: 協力者 B の印がその絵になる', await until(m1, (id) => window.__app.store.design.value.slots['participant:B'] === id, lineId, 3000), JSON.stringify((await design(m1)).slots) + lineId + (await m1.evaluate(() => document.body.innerText.slice(-300))));
  check('ポスターの B の印も（2 つの画面で）', (await markerShows(m1, 'participant:B')) && (await markerShows(host, 'participant:B')));
  // 指で引っぱって、図の行へ（下にあるので、パネルのふちで自動でスクロールする）
  await m1.evaluate(() => document.querySelector('[data-testid=lane-strip]').scrollIntoView({ block: 'start' }));
  await sleep(200);
  const fromP0 = await laneAt(m1, phoneAsset.id);
  const scrollBox = await m1.evaluate(() => {
    const el = document.querySelector('[data-testid=lane-strip]');
    let e = el.parentElement;
    while (e && !(getComputedStyle(e).overflowY === 'auto' && e.scrollHeight > e.clientHeight)) e = e.parentElement;
    const r = e.getBoundingClientRect();
    return { bottom: r.bottom, top: r.top };
  });
  const cdpS = await m1.context().newCDPSession(m1);
  const tpt = (x, y) => [{ x: Math.round(x), y: Math.round(y), id: 1, radiusX: 6, radiusY: 6, force: 1 }];
  await cdpS.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tpt(fromP0.x, fromP0.y) });
  for (let i = 1; i <= 8; i += 1) {
    await cdpS.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tpt(fromP0.x, fromP0.y + ((scrollBox.bottom - 12 - fromP0.y) * i) / 8) });
    await sleep(16);
  }
  const st0p = await m1.evaluate(() => {
    let e = document.querySelector('[data-testid=lane-strip]').parentElement;
    while (e && !(getComputedStyle(e).overflowY === 'auto' && e.scrollHeight > e.clientHeight)) e = e.parentElement;
    window.__scroller = e;
    return e.scrollTop;
  });
  const scrolled = await until(
    m1,
    (s0) => window.__scroller.scrollTop > s0 + 60 && document.querySelector('[data-testid="slot-place:self"]').getBoundingClientRect().bottom < window.__scroller.getBoundingClientRect().bottom - 30,
    st0p,
    5000,
  );
  check('指で引っぱると、パネルのふちで下へスクロールする', scrolled);
  // ふちから離すと止まる
  const midY = (scrollBox.top + scrollBox.bottom) / 2;
  for (let i = 1; i <= 4; i += 1) {
    await cdpS.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tpt(fromP0.x, scrollBox.bottom - 12 + ((midY - (scrollBox.bottom - 12)) * i) / 4) });
    await sleep(16);
  }
  await sleep(200);
  const sA = await m1.evaluate(() => window.__scroller.scrollTop);
  await sleep(300);
  check('ふちから離すと、スクロールが止まる', sA === (await m1.evaluate(() => window.__scroller.scrollTop)));
  await shot(m1, 'pc-drag-autoscroll');
  const tileRowNow = await centerOf(m1.locator('[data-testid="slot-place:self"]'));
  for (let i = 1; i <= 8; i += 1) {
    await cdpS.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tpt(fromP0.x + ((tileRowNow.x - fromP0.x) * i) / 8, midY + ((tileRowNow.y - midY) * i) / 8) });
    await sleep(16);
  }
  await cdpS.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdpS.detach();
  check('指で引っぱって: 図の行の札になる', await until(m1, (id) => window.__app.store.design.value.slots['place:self'] === id, phoneAsset.id));
  if (false) {
  const tileRow = await centerOf(m1.locator('[data-testid="slot-place:self"]'));
  const fromP = await laneAt(m1, phoneAsset.id);
  await touchPath(m1, [fromP, { x: fromP.x, y: fromP.y + 36 }, tileRow], { steps: 10 });
  }
  // メニューの「場所に使う」
  await laneItem(m1, phoneAsset.id).click();
  await m1.click('[data-testid=menu-slots]');
  await shot(m1, 'pc-lane-menu-slots');
  await m1.click('[data-testid="menu-slot-group"]');
  check('メニューの「場所に使う」: グループの印', (await design(m1)).slots.group === phoneAsset.id);
  await shot(m1, 'pc-slots-filled');

  // ═════ 呼び名 ═════
  await m1.locator('[data-testid=names-preview]').scrollIntoViewIfNeeded();
  await m1.click('[role=radiogroup][aria-label="協力者の呼び方"] [role=radio]:has-text("すしの名前")');
  check('呼び名: すしの名前（2 つの画面で）', (await until(host, () => window.__app.store.design.value.flags.participantNames === 'sushi')) && (await design(m1)).flags.participantNames === 'sushi');
  check('呼び名: 1 行の説明が変わる', !(await m1.textContent('[data-testid=names-preview]')).includes('A・B・C'));
  await m1.click('[role=radiogroup][aria-label="協力者の呼び方"] [role=radio] >> nth=0');
  check('呼び名: A・B・C にもどす', await until(host, () => window.__app.store.design.value.flags.participantNames === 'letter'));

  // ═════ しあげる（線の絵） ═════
  await laneItem(m1, lineId).click();
  await m1.click('[data-testid=menu-finish]');
  const fin = await until(m1, (id) => window.__app.store.requests.value.some((r) => r.about?.assetId === id && r.target === 'sticker' && r.text === ''), lineId);
  check('しあげる: 絵を添えた、しあげのたのみごとが出る', fin);
  check('しあげる: 下に出てくると知らせる', await toastHas(m1, '清書'));

  // ═════ けす（使っている絵） ═════
  console.log('けす');
  await laneItem(m1, colorId).click();
  await m1.click('[data-testid=menu-remove]');
  await m1.waitForSelector('[data-testid=remove-confirm]');
  const confirmText = await m1.evaluate(() => document.querySelector('[role=dialog][aria-modal=true]')?.textContent ?? '');
  check('けす: どこで使っているかを名ざす', confirmText.includes('か所') && confirmText.includes('アイコン'), confirmText);
  await shot(m1, 'pc-remove-confirm');
  await m1.click('[data-testid=remove-confirm]');
  const gone = (p) => until(p, (id) => !Object.values(window.__app.store.design.value.stickers).some((x) => x.assetId === id) && window.__app.store.design.value.slots['participant:A'] === undefined && !document.querySelector(`[data-testid=lane-strip] [data-asset-id="${id}"]`), colorId);
  check('けす: 絵と印が、みんなの画面から消える', (await gone(m1)) && (await gone(host)));

  // ═════ タッチを選ぶ（見本の棚） ═════
  console.log('タッチの棚');
  check('タッチの棚: 18 の見本が 4 つの組で出る', (await m1.locator('[data-testid=style-shelf] [data-style-id]').count()) === 18 && (await m1.locator('[data-testid=style-shelf] [role=radiogroup]').count()) === 4);
  check('タッチの棚: 「おすすめ」は 1 つまで', (await m1.locator('[data-testid=style-shelf] :text-is("おすすめ")').count()) <= 1);
  await m1.locator('[data-testid=style-shelf] [data-style-id=clay]').scrollIntoViewIfNeeded();
  await shot(m1, 'pc-touch-shelf');
  await m1.click('[data-testid=style-shelf] [data-style-id=clay]');
  check('タッチを選ぶと、ルームのタッチになる（2 つの画面で）', (await until(m1, () => window.__app.store.artStyle.value?.sampleId === 'clay')) && (await until(host, () => window.__app.store.artStyle.value?.sampleId === 'clay')));
  check('選んだら 1 行にたたみ、名前を出す', await until(m1, () => (document.querySelector('[data-testid=art-style]')?.textContent ?? '').includes('ねんど')));
  check('ほかの人の画面も、たたんで名前を出す', await until(host, () => (document.querySelector('[data-testid=art-style]')?.textContent ?? '').includes('ねんど')));
  await shot(m1, 'pc-touch-chosen');
  await m1.click('[data-testid=art-style-change]');
  await m1.click('[data-testid=art-style-reset]');
  check('「タッチを外す」で外れる（2 つの画面で）', (await until(m1, () => window.__app.store.artStyle.value === null)) && (await until(host, () => window.__app.store.artStyle.value === null)));

  await phase3(base, hash, context, host, m1, phone, editorPresent, lineId, phoneAsset.id);
}

async function phase3(base, hash, context, host, m1, phone, editorPresent, lineId, phoneId) {
  // ═════ ことばでたのむ（練習用の役） ═════
  console.log('ことばでたのむ');
  const hasAsk = await m1.evaluate(() => !!document.querySelector('[data-ask-drop] [data-testid=ask]'));
  if (!hasAsk) {
    degraded.push('src/app/ask が無かったので、ことばでたのむの確かめは代わりの欄だけ');
  } else {
    await host.click('[data-testid=host-entry]');
    await host.waitForSelector('[data-testid=host-drawer]');
    await host.fill('[data-testid=key-reader]', 'mock');
    await host.fill('[data-testid=key-painter]', 'mock');
    const remember = host.locator('[data-testid=host-helper] button', { hasText: 'キーを保存' });
    if (await remember.count()) await remember.click();
    const sw = host.locator('[data-testid=helper-switch]');
    if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
    await shot(host, 'pc-host-drawer-mock');
    check('ホスト: 練習用の役で受けつけはじめる', await until(host, () => window.__app.store.helperAlive.value, null, 15000));
    await host.keyboard.press('Escape');
    await until(host, () => !document.querySelector('[data-testid=host-drawer]'));
    check('しあげる: たのみごとが仕上がって、案が出る', await until(m1, (id) => {
      const r = window.__app.store.requests.value.find((x) => x.about?.assetId === id && x.text === '');
      return r && r.status === 'done' && (window.__app.store.options.value[r.id]?.cards?.length ?? 0) > 0;
    }, lineId, 40000));
    const nReq = await m1.evaluate(() => window.__app.store.requests.value.length);
    await m1.locator('[data-ask-drop] input').fill('のれん');
    await m1.locator('[data-ask-drop] input').press('Enter');
    const reqId = await until(m1, (n) => window.__app.store.requests.value.length === n + 1, nReq, 5000) ? await m1.evaluate(() => window.__app.store.requests.value[0].id) : null;
    check('絵をたのむ: たのみごとが出る', !!reqId);
    check('絵をたのむ: 絵の案が 3 つ出る', await until(m1, (id) => document.querySelectorAll(`[data-testid=ask-results] [data-req="${id}"] [data-testid=ask-image-card]`).length === 3, reqId, 40000));
    await m1.evaluate((id) => document.querySelector(`[data-testid=ask-results] [data-req="${id}"]`)?.scrollIntoView({ block: 'center' }), reqId);
    await shot(m1, 'pc-ask-results');
    const cardsInfo = await m1.evaluate((id) => (window.__app.store.options.value[id]?.cards ?? []).filter((c) => c.kind === 'image').map((c) => ({ assetId: c.assetId, style: c.style?.label ?? null })), reqId);
    check('案の絵に、ふんいきがついている', cardsInfo.length === 3 && cardsInfo.every((c) => c.style), JSON.stringify(cardsInfo));
    check('はじめは、絵のふんいきが決まっていない', await m1.evaluate(() => window.__app.store.artStyle.value === null));
    const n0 = (await stickers(m1)).length;
    await m1.click(`[data-testid=ask-results] [data-req="${reqId}"] [data-testid=ask-image-card] >> nth=0 >> button >> nth=0`);
    check('案を押すと、ポスターに置かれる', await until(m1, (n) => Object.keys(window.__app.store.design.value.stickers).length === n + 1, n0));
    check('はじめて使うと、絵のふんいきがそろう（2 つの画面で）', (await until(m1, () => !!window.__app.store.artStyle.value)) && (await until(host, () => !!window.__app.store.artStyle.value)));
    check('「…にそろえる」と知らせる', await toastHas(m1, 'にそろえます'));
    await shot(m1, 'pc-ask-look');
    // 2 枚目を引っぱって置く（マウス）。もう知らせない
    await m1.evaluate(() => (window.__app.ctx.selectedSticker.value = null));
    await sleep(300);
    const cardLoc = (i) => m1.locator(`[data-testid=ask-results] [data-req="${reqId}"] [data-testid=ask-image-card] >> nth=${i}`);
    await cardLoc(1).evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await sleep(200);
    const card2 = await centerOf(cardLoc(1));
    const drop = await stagePoint(m1, 0.3, 0.3);
    await mouseDrag(m1, card2, drop);
    check('案の絵も、引っぱって置ける', await until(m1, (n) => Object.keys(window.__app.store.design.value.stickers).length === n + 2, n0));
    const lookToasts = await m1.evaluate(() => [...document.querySelectorAll('[role=status]')].filter((e) => e.textContent.includes('にそろえます')).length);
    check('ふんいきを決めるのは 1 回だけ', lookToasts <= 1, String(lookToasts));
    const lookLabel = await m1.evaluate(() => window.__app.store.artStyle.value?.label);
    check('絵のふんいきの欄に名前が出る', await until(m1, (l) => (document.querySelector('[data-testid=art-style]')?.textContent ?? '').includes(l), lookLabel));
    await m1.click('[role=status]:has-text("にそろえます") button:has-text("取り消す")');
    check('〔やめる〕で、絵のふんいきが外れる（2 つの画面で）', (await until(m1, () => window.__app.store.artStyle.value === null)) && (await until(host, () => window.__app.store.artStyle.value === null)));
    // 案の絵を、ことばの欄へ引きもどす
    await m1.evaluate(() => (window.__app.ctx.selectedSticker.value = null));
    await sleep(300);
    await cardLoc(2).evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await sleep(200);
    const card3 = await centerOf(cardLoc(2));
    const askBox = await centerOf(m1.locator('[data-ask-drop]'));
    await mouseDrag(m1, card3, askBox);
    check('案の絵を、ことばの欄へ引きもどせる', await until(m1, (id) => window.__app.ctx.askAbout.value?.assetId === id, cardsInfo[2].assetId));
    await shot(m1, 'pc-ask-about');
    await m1.evaluate(() => (window.__app.ctx.askAbout.value = null));
  }

  // ═════ しあげ ═════
  console.log('しあげ');
  await host.evaluate(() => window.__app.store.setMission('shiage'));
  const toPanel = (p, id) => until(p, (i) => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === i, id);
  check('みんなのパネルが「しあげ」になる', (await toPanel(host, 'shiage')) && (await toPanel(m1, 'shiage')));
  check('しあげでは、舞台は見るだけ', await until(m1, () => window.__app.ctx.tool.value === 'view'));
  await until(m1, () => !document.querySelector('[data-check] [data-state=wait]'), null, 8000);
  await shot(host, 'pc-shiage-host');
  await shot(m1, 'pc-shiage-member');
  const state = (p, id) => p.evaluate((i) => document.querySelector(`[data-check="${i}"]`)?.getAttribute('data-state'), id);
  check('チェック: 紙におさまっている', (await state(m1, 'fits')) === 'ok');
  check('チェック: サンプルの文章だと、ホストには「!」', (await state(host, 'realText')) === 'warn');
  check('チェック: メンバーには、直せない「本番の文章」の「!」を出さない', (await state(m1, 'realText')) !== 'warn');
  check('チェック: 通ったものは 1 行にたたむ（中身は閉じている）', await m1.evaluate(() => !!document.querySelector('[data-testid=checks-ok]') && document.querySelector('[data-check=fits]')?.closest('[hidden]') !== null));
  check('チェック: 題目がまだ決まっていない', (await state(m1, 'title')) === 'warn');
  // はみ出させる（ブロックを縦に 1 列にならべる）→ もどす
  await host.evaluate(() => {
    const leaves = [];
    const walk = (n) => (n.block ? leaves.push(n.block) : n.children.forEach(walk));
    walk(window.__app.store.design.value.layout);
    window.__app.store.setLayout({ id: 'r1', dir: 'col', children: leaves.map((b) => ({ block: b })), weights: leaves.map(() => 1) });
  });
  check('はみ出すと、チェックが「!」になり cm で言う（2 つの画面で）', (await until(m1, () => document.querySelector('[data-check=fits]')?.getAttribute('data-state') === 'warn' && /用紙からはみ出しています/.test(document.querySelector('[data-check=fits]').textContent) && /はみ出しは[0-9.]+cmです/.test(document.querySelector('[data-check=fits]').textContent), null, 10000)) && (await until(host, () => document.querySelector('[data-check=fits]')?.getAttribute('data-state') === 'warn', null, 10000)));
  await shot(m1, 'pc-shiage-overflow');
  await m1.click('[data-testid=fix-fits]');
  check('直すボタンで「ならべる」が開く', await toPanel(m1, 'narabe'));
  await m1.evaluate(() => (window.__app.ctx.panel.value = 'shiage'));
  await host.evaluate(() => window.__app.store.undo());
  check('もどすと、おさまる', await until(m1, () => document.querySelector('[data-check=fits]')?.getAttribute('data-state') === 'ok', null, 10000));
  // ためし中
  await m1.evaluate(() => window.__app.ctx.tryOut({ label: '題目「ためし」', patch: { titleVariant: 'katari' }, apply: () => undefined }));
  check('ためし中は、ためしたもので見ていると言う', await until(m1, () => !!document.querySelector('[data-testid=checks-trying]')));
  await m1.evaluate(() => window.__app.ctx.stopTrying());

  // はなれて見る
  const posterW = (p) => p.evaluate(() => document.querySelector('[data-testid=stage] .poster')?.getBoundingClientRect().width ?? 0);
  const widths = {};
  for (const [label, key] of [
    ['3m', '3m'],
    ['1.5m', '1.5m'],
    ['実寸', 'actual'],
    ['全体表示', 'fit'],
  ]) {
    await host.click(`[role=radiogroup][aria-label="見る距離"] [role=radio]:text-is("${label}")`);
    await until(host, (k) => window.__app.ctx.distance.value === k, key);
    await sleep(500);
    widths[key] = await posterW(host);
    if (key === '3m') await shot(host, 'pc-shiage-3m');
  }
  check('はなれて見る: 距離で舞台の大きさが変わる', widths['3m'] < widths['1.5m'] && widths['1.5m'] < widths.actual && widths.fit !== widths['3m'] && Math.abs(widths.actual - 4494) < 60, JSON.stringify(widths));
  check('はなれて見る: 1 行の説明', (await host.textContent('[data-testid=distance-note]')).length > 6);
  // 色覚シミュレーション（舞台のポスターにだけフィルター。ほかのステップに行くと外れる）
  await m1.click('[data-testid=cvd] [role=radio]:text-is("P型")');
  check('色覚シミュレーション: P型で ctx.cvd が p', await until(m1, () => window.__app.ctx.cvd.value === 'p'));
  check('色覚シミュレーション: 舞台に data-cvd=p', await until(m1, () => !!document.querySelector('[data-cvd=p]')));
  await shot(m1, 'pc-shiage-cvd-p');
  await m1.click('[data-testid=cvd] [role=radio]:text-is("ふつう")');
  check('色覚シミュレーション: ふつうに戻せる', await until(m1, () => window.__app.ctx.cvd.value === null && !document.querySelector('[data-cvd=p]')));

  // のこす → もどす → もどす（undo）
  const nSnap = await m1.evaluate(() => window.__app.store.snapshots.value.length);
  const defName = await m1.inputValue('[data-testid=snap-name]');
  check('のこす名前のはじめは「◯時◯分の案」', /^\d{1,2}時\d{2}分の案$/.test(defName), defName);
  await m1.fill('[data-testid=snap-name]', 'テスト案');
  await m1.click('[data-testid=snap-save]');
  check('のこすと、みんなの一覧に出る', (await until(host, () => [...document.querySelectorAll('[data-testid=snaps] li')].some((e) => e.textContent.includes('テスト案')))) && (await m1.evaluate(() => window.__app.store.snapshots.value.length)) === nSnap + 1);
  await sleep(2800);
  await m1.evaluate(() => window.__app.store.setFlag('participantNames', 'sushi'));
  check('（のこしたあとで呼び名を変える）', await until(host, () => window.__app.store.design.value.flags.participantNames === 'sushi'));
  await host.click('[data-testid=snaps] li:has-text("テスト案") [data-testid=snap-restore]');
  await host.waitForSelector('[data-testid=snap-restore-go]');
  await shot(host, 'pc-shiage-restore-confirm');
  await host.click('[data-testid=snap-restore-go]');
  check('これにもどす: のこした形にもどる（2 つの画面で）', (await until(m1, () => window.__app.store.design.value.flags.participantNames === 'letter')) && (await until(host, () => window.__app.store.design.value.flags.participantNames === 'letter')));
  // お知らせの出方は外枠の担当が変えている。ここでは、もどせる状態（履歴と canUndo）を見る
  check('これにもどす: 履歴に残り、ほかの人も「もどす」が押せる', await until(m1, () => (window.__app.store.history.value[0]?.label ?? '').includes('テスト案') && window.__app.store.canUndo.value));
  await host.evaluate(() => window.__app.store.undo());
  check('もどすと、もどす前の形', await until(m1, () => window.__app.store.design.value.flags.participantNames === 'sushi'));
  // 自分ののこしたものは消せる。ほかの人のものは、ホストだけ
  const removable = await m1.evaluate(() => [...document.querySelectorAll('[data-testid=snaps] li')].map((li) => ({ name: li.textContent, x: !!li.querySelector('[data-testid=snap-remove]') })));
  check('メンバーは、自分ののこしたものだけ消せる', removable.some((r) => r.name.includes('テスト案') && r.x) && removable.filter((r) => !r.name.includes('テスト案')).every((r) => !r.x), JSON.stringify(removable));

  // 完成にする（保存 + ロック）
  check('ホストの「完成にする」は、完成前は「PDFを作成」より先', (await host.locator('[data-testid=finish]').count()) === 1 && (await host.locator('[data-testid=pdf]').count()) === 0);
  // 「チェック」の見出しの「あとN件」と、「いまやること」の行の「あとN件」は同じ数（その人の画面の「!」の数）
  for (const [who, p] of [['ホスト', host], ['メンバー', m1]]) {
    const nums = await p.evaluate(() => {
      const warn = document.querySelectorAll('[data-testid=checks] [data-state=warn]').length;
      const head = /あと(\d+)件/.exec(document.querySelector('[data-guide=checks]')?.closest('section')?.textContent ?? '')?.[1] ?? '0';
      const row = document.querySelector('[data-testid=task-card] [data-task=checks]');
      const rowN = /あと(\d+)件/.exec(row?.textContent ?? '')?.[1] ?? null;
      return { warn, head: Number(head), row: rowN === null ? null : Number(rowN), rowState: row?.getAttribute('data-state') ?? null };
    });
    check(`仕上げ・${who}: 「チェック」の「あとN件」と行の数と「!」の数が同じ`, nums.warn === nums.head && (nums.row === null ? nums.warn === 0 || nums.rowState !== 'now' : nums.row === nums.warn), JSON.stringify(nums));
  }
  check('仕上げ: 行に「完成にする」のボタンは無い（パネルの下の主ボタンだけ）', (await host.locator('[data-testid=task-card] button:has-text("完成にする")').count()) === 0);
  check('メンバーには「完成にする」が無い', (await m1.locator('[data-testid=finish]').count()) === 0);
  const nSnap2 = await host.evaluate(() => window.__app.store.snapshots.value.length);
  await host.click('[data-testid=finish]');
  // 「!」が残っていれば、完成にする前に 1 回たずねる（R2 の通しで決めた）。ここはサンプルの文章なので、たずねられる
  check('「!」が残っていれば、完成にする前にたずねる', !!(await host.waitForSelector('[data-testid=finish-go]', { timeout: 5000 }).catch(() => null)));
  check('たずねている間は、まだロックしない', await host.evaluate(() => !window.__app.store.meta.value?.locked));
  await host.click('[data-testid=finish-go]');
  check('完成にすると、ロックされ、メンバーは変えられない', await until(m1, () => window.__app.store.canEdit.value === false));
  check('完成のあとは、上のバーにタイマーを出さない', await until(host, () => !document.querySelector('[data-testid=room-bar] [role=timer]')));
  check('完成にすると「完成」の名前で保存される', await until(host, (n) => window.__app.store.snapshots.value.length === n + 1 && window.__app.store.snapshots.value.some((x) => x.name === '完成'), nSnap2));
  check('完成のお祝いが全員の画面に出る', await until(m1, () => document.body.textContent.includes('完成しました！'), null, 4000));
  await shot(m1, 'pc-shiage-finished-member');
  check('完成したら、全員に記念カード', (await m1.locator('[data-testid=memento-save]').count()) === 1 && (await host.locator('[data-testid=memento-save]').count()) === 1);
  const [dl] = await Promise.all([m1.waitForEvent('download', { timeout: 15000 }).catch(() => null), m1.click('[data-testid=memento-save]')]);
  check('記念カードを保存: PNG がダウンロードされる', !!dl && /\.png$/.test(dl.suggestedFilename()), dl?.suggestedFilename());
  if (dl) await dl.saveAs(`${OUT}memento.png`).catch(() => undefined);
  if (await m1.locator('[data-testid=compare-first]').count()) {
    await m1.click('[data-testid=compare-first]');
    check('最初のデザインと比べる: 2 枚の絵', await until(m1, () => document.querySelectorAll('[data-testid=compare] img').length === 2, null, 15000));
    await shot(m1, 'pc-shiage-compare');
    await m1.keyboard.press('Escape');
  }
  check('鍵: メンバーの「これにもどす」は押せない', await until(m1, () => [...document.querySelectorAll('[data-testid=snap-restore]')].every((b) => b.disabled)));
  await m1.evaluate(() => window.__app.store.setFlag('participantNames', 'letter'));
  await sleep(400);
  check('鍵: メンバーが変えようとしても変わらない', (await design(host)).flags.participantNames === 'sushi');
  await shot(m1, 'pc-shiage-locked-member');

  // ═════ PDF ═════
  console.log('PDF');
  // 写真の絵（線ではない）を 1 枚、置いておく
  const colorPlaced = await host.evaluate(() => Object.values(window.__app.store.design.value.stickers).some((s) => !window.__app.store.assets.value.find((a) => a.id === s.assetId)?.lineArt));
  check('（PDF の前に、色のある絵がポスターにある）', colorPlaced);
  await host.evaluate(() => {
    window.__printed = 0;
    window.print = () => {
      window.__printed += 1;
    };
  });
  await host.click('[data-testid=pdf]');
  await host.waitForSelector('[data-testid=pdf-confirm]');
  const confirmText = await host.textContent('[data-testid=pdf-confirm]');
  check('PDF の前に: まちがえやすい 3 つ', ['PDF に保存', '用紙サイズは変更しません', '背景のグラフィック'].every((t) => confirmText.includes(t)), confirmText);
  check('PDF の前に: ためし用のことばなら、続けるかたずねる', (await host.locator('[data-testid=pdf-dummy]').count()) === 1);
  await shot(host, 'pc-pdf-confirm');
  await host.click('[data-testid=pdf-go]');
  await host.click('[data-testid=pdf]').catch(() => undefined);
  check('準備中にもう一度押しても、何もしない', (await host.locator('[data-testid=pdf-confirm]').count()) === 0);
  check('印刷の画面を開く（1 回だけ）', await until(host, () => window.__printed === 1, null, 20000));
  check('印刷用のポスターが置かれている', await host.evaluate(() => !!document.querySelector('.p-print-host .poster')));
  await shot(host, 'pc-pdf-preparing');
  const pdfPath = `${OUT}poster.pdf`;
  await host.pdf({ path: pdfPath, preferCSSPageSize: true, printBackground: true });
  await host.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  check('閉じたら片づける', await until(host, () => !document.querySelector('.p-print-host') && !document.querySelector('[data-print-stage]') && !document.querySelector('[data-testid=pdf-stage]')));
  let info = '';
  let imgs = '';
  try {
    info = execFileSync('pdfinfo', [pdfPath]).toString();
    imgs = execFileSync('pdfimages', ['-list', pdfPath]).toString();
  } catch (e) {
    info = String(e);
  }
  const pages = Number(/Pages:\s+(\d+)/.exec(info)?.[1] ?? 0);
  const size = /Page size:\s+([\d.]+) x ([\d.]+)/.exec(info);
  check('PDF: ちょうど 1 枚', pages === 1, info);
  check('PDF: A0 の大きさ', !!size && Math.abs(Number(size[1]) - 3370.39) < 3 && Math.abs(Number(size[2]) - 2383.94) < 3, size?.[0]);
  const imgLines = imgs.split('\n').filter((l) => /^\s*\d+\s+\d+\s+(image|smask)/.test(l));
  check('PDF: 置いた絵が入っている（画像がある）', imgLines.some((l) => /\bimage\b/.test(l)), imgs);
  try {
    execFileSync('pdftoppm', ['-png', '-r', '12', '-singlefile', pdfPath, `${OUT}poster-pdf`]);
  } catch {
    /* 絵にできなくてもよい */
  }

  await host.click('[data-testid=shiage-unlock]');
  check('ロックを解除できる', await until(m1, () => window.__app.store.canEdit.value === true));

  // スマホの画面（仕上げ中）
  await shot(phone, 'phone-home-shiage');
}

await main();
await browser.close();
done();
