/**
 * Safari / 古い iOS のふるまいを Chromium にまねさせて、写真の切り抜きと舞台のつまみ拡大を確かめる。
 *   node e2e/compat.e2e.mjs          （E2E_PORT でポートを替えられる。標準 5174）
 *
 * まね（画面のスレッドは addInitScript、Worker はスクリプトの先頭に足す）:
 *   noOffscreen   OffscreenCanvas が無い（iOS 16.0〜16.3。Worker でも画面のスレッドでも）
 *   noWebp        toBlob / convertToBlob に WebP をたのむと PNG が返る（Safari）
 *   cibNoOptions  createImageBitmap に options を渡すと失敗する
 * 写真は、ここで作る合成写真だけを使う（12MP、EXIF の向き 6 = 右に 90° 回して見る）。
 */
import { setTimeout as sleep } from 'node:timers/promises';
import { check, chromium, done, withServer } from './lib.mjs';

const PORT = 5174;
const UID = 'cccccccccccccccc';
const LIMITS = { thumb: { side: 240, bytes: 40_000 }, screen: { side: 1000, bytes: 350_000 }, orig: { side: 2400, bytes: 3_000_000 } };

/** ページと Worker の両方で動く、まねの本体（文字列にして入れる） */
function stubSource(flags) {
  return `(() => {
  const flags = ${JSON.stringify(flags)};
  const g = globalThis;
  if (flags.noOffscreen) {
    try { delete g.OffscreenCanvas; } catch {}
    try { Object.defineProperty(g, 'OffscreenCanvas', { value: undefined, configurable: true, writable: true }); } catch {}
  }
  if (flags.cibNoOptions && typeof g.createImageBitmap === 'function') {
    const orig = g.createImageBitmap.bind(g);
    g.createImageBitmap = (src, ...rest) => {
      const opts = rest.length === 1 || rest.length === 5 ? rest[rest.length - 1] : undefined;
      if (opts) { g.__cibRejected = (g.__cibRejected || 0) + 1; return Promise.reject(new TypeError('options not supported (stub)')); }
      return orig(src, ...rest);
    };
  }
  if (flags.noWebp) {
    const OC = g.OffscreenCanvas;
    if (OC && OC.prototype && OC.prototype.convertToBlob) {
      const c2b = OC.prototype.convertToBlob;
      OC.prototype.convertToBlob = function (o) {
        if (o && o.type === 'image/webp') o = { ...o, type: 'image/png' };
        return c2b.call(this, o);
      };
    }
    if (g.HTMLCanvasElement) {
      const tb = g.HTMLCanvasElement.prototype.toBlob;
      g.HTMLCanvasElement.prototype.toBlob = function (cb, type, q) { return tb.call(this, cb, type === 'image/webp' ? 'image/png' : type, q); };
      const tdu = g.HTMLCanvasElement.prototype.toDataURL;
      g.HTMLCanvasElement.prototype.toDataURL = function (type, q) { return tdu.call(this, type === 'image/webp' ? 'image/png' : type, q); };
    }
  }
  g.__compatStub = flags;
})();\n`;
}

/** EXIF（向きだけ）の APP1 を SOI のすぐ後ろに入れる */
function withOrientation(jpeg, orientation) {
  const app1 = Buffer.from([
    0xff, 0xe1, 0x00, 0x22, // APP1, 長さ 34
    0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // "Exif\0\0"
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, // TIFF (II), IFD0 は 8 から
    0x01, 0x00, // 項目 1 つ
    0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, orientation, 0x00, 0x00, 0x00, // 0x0112 Orientation SHORT 1
    0x00, 0x00, 0x00, 0x00, // 次の IFD なし
  ]);
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('not a jpeg');
  return Buffer.concat([jpeg.subarray(0, 2), app1, jpeg.subarray(2)]);
}

/**
 * 合成写真（見たときに縦 3024×4032）。机の上の少しかたむいた白い紙、黒い線、紙の左上に赤い四角・右下に青い四角。
 * 保存は横 4032×3024（左に 90° 回したもの）＋ EXIF の向き 6。
 */
async function makePhoto(page) {
  const b64 = await page.evaluate(async () => {
    const W = 3024;
    const H = 4032;
    const d = document.createElement('canvas');
    d.width = W;
    d.height = H;
    const x = d.getContext('2d');
    x.fillStyle = 'rgb(110,85,60)';
    x.fillRect(0, 0, W, H);
    // 紙は少しかたむける（机の上に置いて撮った写真らしく）
    x.translate(W / 2, H / 2);
    x.rotate(0.06);
    x.translate(-W / 2, -H / 2);
    const m = Math.round(W * 0.12);
    x.fillStyle = 'rgb(245,243,236)';
    x.fillRect(m, m, W - 2 * m, H - 2 * m);
    x.strokeStyle = 'rgb(20,20,20)';
    x.lineWidth = 16;
    for (let i = 0; i < 10; i += 1) {
      x.beginPath();
      x.moveTo(m + 500 + i * 110, m + 700);
      x.lineTo(W - m - 400, H - m - 900 - i * 140);
      x.stroke();
    }
    x.fillStyle = 'rgb(220,30,30)';
    x.fillRect(m + 80, m + 80, 420, 420);
    x.fillStyle = 'rgb(30,60,220)';
    x.fillRect(W - m - 500, H - m - 500, 420, 420);
    const s = document.createElement('canvas');
    s.width = H;
    s.height = W;
    const sx = s.getContext('2d');
    sx.translate(0, W);
    sx.rotate(-Math.PI / 2);
    sx.drawImage(d, 0, 0);
    const blob = await new Promise((r) => s.toBlob(r, 'image/jpeg', 0.9));
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(bin);
  });
  return withOrientation(Buffer.from(b64, 'base64'), 6);
}

/** 写真を読み、紙を見つけ、切り抜いて、向きと形式を調べる（ページの中） */
async function cutoutRun(page, jpegB64) {
  return page.evaluate(async (b64) => {
    const { cutout, cutoutDetail } = await import('/src/cutout/index.ts');
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const file = new File([bytes], 'IMG_0001.JPG', { type: 'image/jpeg' });
    const out = { stub: globalThis.__compatStub ?? null, offscreenMain: typeof OffscreenCanvas };
    const where = (r, g, b, data, w, h, alphaMin = 0) => {
      let n = 0, sx = 0, sy = 0;
      for (let y = 0; y < h; y += 2)
        for (let x = 0; x < w; x += 2) {
          const i = (y * w + x) * 4;
          if (data[i + 3] <= alphaMin) continue;
          if (Math.abs(data[i] - r) < 60 && Math.abs(data[i + 1] - g) < 60 && Math.abs(data[i + 2] - b) < 60) {
            n += 1; sx += x; sy += y;
          }
        }
      return n ? { n, x: sx / n / w, y: sy / n / h } : { n: 0 };
    };
    try {
      const img = await cutout.load(file);
      out.size = [img.w, img.h];
      out.red = where(220, 30, 30, img.data.data, img.w, img.h);
      out.blue = where(30, 60, 220, img.data.data, img.w, img.h);
      const corners = cutout.detectPaper(img);
      out.corners = !!corners;
      const res = await cutoutDetail.process(img, { mode: 'color', corners: corners ?? undefined });
      out.mimes = { thumb: res.thumb.slice(5, res.thumb.indexOf(';')), screen: res.screen.mime, orig: res.orig.mime };
      out.heads = { thumb: res.thumb.slice(0, 32), screen: res.screen.data.slice(0, 32), orig: res.orig.data.slice(0, 32) };
      out.bytes = res.bytes;
      out.dims = { screen: [res.screen.w, res.screen.h], orig: [res.orig.w, res.orig.h] };
      // 仕上がり（印刷用）を描いて、赤と青の場所を見る
      const im = new Image();
      im.src = res.orig.data;
      await im.decode();
      const c = document.createElement('canvas');
      c.width = im.naturalWidth;
      c.height = im.naturalHeight;
      const g = c.getContext('2d');
      g.drawImage(im, 0, 0);
      const px = g.getImageData(0, 0, c.width, c.height).data;
      out.result = { w: c.width, h: c.height, red: where(220, 30, 30, px, c.width, c.height, 128), blue: where(30, 60, 220, px, c.width, c.height, 128) };
      let opaque = 0;
      for (let i = 3; i < px.length; i += 4 * 7) if (px[i] > 200) opaque += 1;
      out.result.opaqueShare = opaque / (px.length / (4 * 7));
      out.cornerAlpha = px[3]; // 左上のすみ（机・紙のふち）はすきとおっている
    } catch (e) {
      out.error = String((e && e.message) || e);
    }
    return out;
  }, jpegB64);
}

/**
 * Worker のスクリプトを route で差しかえると、Worker の中の Vite の HMR がつながらず、Vite がこの 2 つを出す。
 * 開発サーバーとテストの道具のつごうで、アプリのエラーではないので数えない（ほかのエラーは全部数える）。
 */
const VITE_ROUTE_NOISE = [/^\[vite\] failed to connect to websocket/, /^Failed to send error to Vite server/];

async function openPage(browser, base, flags) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ja-JP', deviceScaleFactor: 1 });
  const src = stubSource(flags);
  await context.addInitScript({ content: src });
  // Worker のスクリプトの先頭にも同じまねを入れる（import より先に評価される本体の先頭）
  await context.route(/\/src\/cutout\/worker\.ts/, async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: src + (await res.text()) });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !VITE_ROUTE_NOISE.some((re) => re.test(m.text()))) errors.push(`console: ${m.text()}`);
  });
  await page.goto(`${base}/demo/cutout.html`);
  return { context, page, errors };
}

function checkOrientation(label, r) {
  check(`${label}: 読めた（${r.error ?? 'ok'}）`, !r.error, r.error);
  if (r.error) return false;
  check(`${label}: 縦長で読めた（EXIF の向きが当たっている）`, r.size[0] === 3000 && r.size[1] === 4000, JSON.stringify(r.size));
  check(`${label}: 赤い印が左上、青い印が右下（読みこみ）`, r.red.n > 0 && r.red.x < 0.3 && r.red.y < 0.3 && r.blue.n > 0 && r.blue.x > 0.7 && r.blue.y > 0.7, JSON.stringify({ red: r.red, blue: r.blue }));
  check(`${label}: 紙が見つかった`, r.corners);
  const o = r.result;
  check(`${label}: 仕上がりも縦長`, o.h > o.w, `${o.w}x${o.h}`);
  check(`${label}: 仕上がりでも赤が左上、青が右下`, o.red.n > 0 && o.red.x < 0.35 && o.red.y < 0.35 && o.blue.n > 0 && o.blue.x > 0.65 && o.blue.y > 0.65, JSON.stringify({ red: o.red, blue: o.blue }));
  check(`${label}: 紙の白・机はぬけている（すみが透明、不透明は一部だけ）`, r.cornerAlpha < 20 && o.opaqueShare < 0.6, JSON.stringify({ corner: r.cornerAlpha, opaque: o.opaqueShare }));
  for (const k of ['thumb', 'screen', 'orig']) {
    check(`${label}: ${k} が上限におさまる`, r.bytes[k] <= LIMITS[k].bytes, `${r.bytes[k]}`);
  }
  check(`${label}: 大きさの上限を守る`, Math.max(...r.dims.orig) <= LIMITS.orig.side && Math.max(...r.dims.screen) <= LIMITS.screen.side, JSON.stringify(r.dims));
  return true;
}

async function cutoutPass(browser, base, photoB64, label, flags, extra) {
  console.log(`\n── 切り抜き: ${label}`);
  const { context, page, errors } = await openPage(browser, base, flags);
  const r = await cutoutRun(page, photoB64);
  check(`${label}: まねが入っている（画面のスレッド）`, JSON.stringify(r.stub) === JSON.stringify(flags), JSON.stringify(r.stub));
  const workers = page.workers();
  const inWorker = workers.length ? await workers[0].evaluate(() => ({ stub: globalThis.__compatStub ?? null, off: typeof OffscreenCanvas, rej: globalThis.__cibRejected ?? 0 })).catch((e) => ({ err: String(e) })) : null;
  check(`${label}: Worker が動き、まねが入っている`, !!inWorker && JSON.stringify(inWorker.stub) === JSON.stringify(flags), JSON.stringify(inWorker));
  if (checkOrientation(label, r)) await extra?.(r, inWorker);
  check(`${label}: ページのエラーが 0 件`, errors.length === 0, errors.join(' | '));
  await context.close();
}

// ───────────── つまみ（Safari の gesture*） ─────────────

async function gesturePass(browser, base) {
  console.log('\n── 舞台のつまみ拡大（gesturestart / gesturechange / gestureend）');
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, locale: 'ja-JP', deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  await page.goto(`${base}/demo/editor.html?as=${UID}&name=${encodeURIComponent('しろ')}`);
  let ok = false;
  try {
    await page.waitForFunction(() => {
      const e = window.__editor;
      return !!(e && e.handle() && e.metrics.value && e.metrics.value.fontsReady && Object.keys(e.metrics.value.blocks).length >= 10);
    }, null, { timeout: 30000, polling: 100 });
    ok = true;
  } catch {
    /* 下で落とす */
  }
  check('舞台が開いた', ok);
  if (!ok) {
    await context.close();
    return;
  }
  await page.evaluate(() => window.__editor.handle().fit());
  await sleep(300);
  const box = await (await page.$('[data-editor-stage]')).boundingBox();
  const at = { x: box.x + box.width * 0.35, y: box.y + box.height * 0.45 };

  /** 合成の gesture イベント（Safari の GestureEvent と同じ名前の値を持たせる） */
  const fire = (type, scale, p = at) =>
    page.evaluate(([type, scale, x, y]) => {
      const st = document.querySelector('[data-editor-stage]');
      const target = document.elementFromPoint(x, y) ?? st;
      const ev = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(ev, { scale: { value: scale }, rotation: { value: 0 }, clientX: { value: x }, clientY: { value: y } });
      target.dispatchEvent(ev);
      return { prevented: ev.defaultPrevented, inside: st.contains(target) };
    }, [type, scale, p.x, p.y]);
  const view = () => page.evaluate(() => window.__editor.handle().view());
  const pageState = () => page.evaluate(() => ({ sx: window.scrollX, sy: window.scrollY, root: document.scrollingElement?.scrollTop ?? 0, vv: window.visualViewport?.scale ?? 1 }));

  const page0 = await pageState();
  const v0 = await view();
  const p0 = await page.evaluate(([x, y]) => window.__editor.handle().toPoster(x, y), [at.x, at.y]);
  const s1 = await fire('gesturestart', 1);
  const s2 = await fire('gesturechange', 1.2);
  const s3 = await fire('gesturechange', 1.5);
  const s4 = await fire('gestureend', 1.5);
  await sleep(80);
  const v1 = await view();
  const p1 = await page.evaluate(([x, y]) => window.__editor.handle().toPoster(x, y), [at.x, at.y]);
  check('つまみのイベントは舞台の中で起きた', s1.inside && s2.inside);
  check('gesturestart / change / end を止める（Safari がページを拡大しない）', s1.prevented && s2.prevented && s3.prevented && s4.prevented, JSON.stringify([s1, s2, s3, s4]));
  check('つまみで舞台が 1.5 倍になる', Math.abs(v1.s / v0.s - 1.5) < 0.02, `${v0.s} → ${v1.s}`);
  check('ポインターの下の点は動かない', Math.hypot(p1.x - p0.x, p1.y - p0.y) * v1.s < 1.5, `${JSON.stringify(p0)} → ${JSON.stringify(p1)}`);
  const page1 = await pageState();
  check('ページはスクロールも拡大もしない', JSON.stringify(page0) === JSON.stringify(page1), `${JSON.stringify(page0)} → ${JSON.stringify(page1)}`);

  // 二重に拡大しない: つまみの途中に ctrl + ホイールが来ても、拡大はつまみの分だけ
  await sleep(300);
  await page.mouse.move(at.x, at.y);
  const v2 = await view();
  await fire('gesturestart', 1);
  await fire('gesturechange', 1.25);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -240);
  await page.keyboard.up('Control');
  await sleep(60);
  await fire('gestureend', 1.25);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -240); // 終わってすぐ（同じつまみの続き）も数えない
  await page.keyboard.up('Control');
  await sleep(80);
  const v3 = await view();
  check('つまみと ctrl + ホイールが両方来ても、二重に拡大しない', Math.abs(v3.s / v2.s - 1.25) < 0.02, `${v2.s} → ${v3.s}（${(v3.s / v2.s).toFixed(3)} 倍）`);

  // つまみが終わってしばらくたてば、ctrl + ホイールの拡大はふつうに効く（gesture* を出さないブラウザと同じ）
  await sleep(400);
  const v4 = await view();
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 240);
  await page.keyboard.up('Control');
  await sleep(80);
  const v5 = await view();
  check('ふだんの ctrl + ホイールは今までどおり効く', v5.s < v4.s, `${v4.s} → ${v5.s}`);
  check('ページはスクロールも拡大もしない（最後まで）', JSON.stringify(await pageState()) === JSON.stringify(page0));
  check('つまみ: ページのエラーが 0 件', errors.length === 0, errors.join(' | '));
  await context.close();
}

await withServer(PORT, async (base) => {
  const browser = await chromium.launch();
  try {
    const helper = await browser.newPage();
    await helper.goto(`${base}/demo/cutout.html`);
    const photo = await makePhoto(helper);
    await helper.close();
    check('合成写真（12MP、EXIF の向き 6）を作った', photo.length > 100_000, `${photo.length} bytes`);
    const b64 = photo.toString('base64');

    await cutoutPass(browser, base, b64, 'ふつう', {}, (r) => {
      check('ふつう: WebP で書き出す', r.mimes.orig === 'image/webp');
    });
    await cutoutPass(browser, base, b64, '(a) OffscreenCanvas なし（iOS 16.0〜16.3）', { noOffscreen: true }, (r, w) => {
      check('(a) Worker にも画面のスレッドにも OffscreenCanvas が無い', w?.off === 'undefined' && r.offscreenMain === 'undefined', JSON.stringify({ worker: w?.off, main: r.offscreenMain }));
    });
    await cutoutPass(browser, base, b64, '(b) WebP で書き出せない（Safari）', { noWebp: true }, (r) => {
      check('(b) 3 つとも PNG', r.mimes.thumb === 'image/png' && r.mimes.screen === 'image/png' && r.mimes.orig === 'image/png', JSON.stringify(r.mimes));
      const sig = 'iVBORw0KGgo'; // PNG のはじまり（base64）
      check('(b) 中身も本当に PNG', ['thumb', 'screen', 'orig'].every((k) => r.heads[k].startsWith('data:image/png;base64,' + sig.slice(0, 10))), JSON.stringify(r.heads));
    });
    await cutoutPass(browser, base, b64, '(c) createImageBitmap が options を受けつけない', { cibNoOptions: true }, (_r, w) => {
      check('(c) Worker の中で options つきの呼び出しが本当に失敗した', (w?.rej ?? 0) >= 1, JSON.stringify(w));
    });
    await cutoutPass(browser, base, b64, '(a)+(b)+(c) ぜんぶ', { noOffscreen: true, noWebp: true, cibNoOptions: true });

    await gesturePass(browser, base);
  } finally {
    await browser.close();
  }
});
done();
