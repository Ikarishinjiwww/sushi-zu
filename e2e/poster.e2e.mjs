/**
 * ポスターの確認（node e2e/poster.e2e.mjs）。
 *
 * ダミーの内容包（と、非公開の本物の内容包があればそれも）で、
 *   ふんいき（全部）× ならべ方（全部）× 呼び名（2）× 題目（3）
 * を描き、こわれていないこと・はみ出しの量を確かめて、表にして出す。
 * 本物の内容包はリポジトリに入れない。あるときだけ実行時に読む（SUSHI_PRIVATE で場所を変えられる）。
 *
 *   --quick   組み合わせを減らす（ふんいき 3 つ）
 *   --no-pdf  PDF の確認を飛ばす
 *   --no-shots 画面の写しを飛ばす
 * 写しは shots/poster/（git に入らない）。
 */
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { check, done, launch } from './lib.mjs';

const PORT = Number(process.env.E2E_PORT || 5182);
const ROOT = new URL('..', import.meta.url).pathname;
const SHOTS = join(ROOT, 'shots', 'poster');
const PRIVATE = process.env.SUSHI_PRIVATE || join(ROOT, '..', 'sushi-private');
const REAL = join(PRIVATE, 'content.real.json');
const REF_PNG = join(PRIVATE, 'reference', 'full_Toi.png');
const args = new Set(process.argv.slice(2));
const QUICK = args.has('--quick');

mkdirSync(SHOTS, { recursive: true });

/** 開発サーバー（ほかの担当のサーバーが動いていても立てられるように --bypass-lock を付ける。すでに自分のがあれば使う） */
async function withDevServer(fn) {
  const base = `http://127.0.0.1:${PORT}`;
  const alive = async () => {
    try {
      return (await fetch(`${base}/demo/poster.html`)).ok;
    } catch {
      return false;
    }
  };
  if (await alive()) return fn(base);
  // npx をはさむと、止めたあとも子の vite が残る。vite を直接立てる
  const child = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  try {
    let up = false;
    for (let i = 0; i < 80 && !up; i += 1) {
      await sleep(250);
      up = await alive();
    }
    if (!up) throw new Error(`開発サーバーが立たなかった\n${log}`);
    return await fn(base);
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

/** いまの描画が止まるまで待つ（書体が読めて、fit が終わり、しばらく何も起きない） */
async function settle(page) {
  await sleep(120);
  await page.waitForFunction(
    () => {
      const f = window.__posterFit;
      const m = window.__poster?.getMetrics();
      return !!f && f.finished === f.passes && f.passes > 0 && !!m && m.fontsReady && document.fonts.status === 'loaded';
    },
    null,
    { timeout: 30000, polling: 50 },
  );
  // 遅れて届く書体の断片で、もう一度走ることがある。静かになるまで待つ
  for (let i = 0; i < 20; i += 1) {
    const before = await page.evaluate(() => window.__posterFit.passes);
    await sleep(160);
    const st = await page.evaluate(() => ({ p: window.__posterFit.passes, f: window.__posterFit.finished, s: document.fonts.status }));
    if (st.p === before && st.f === st.p && st.s === 'loaded') return;
  }
}

/** ページの中で、はみ出し・カードの外の文字を調べる */
function inspect() {
  const root = document.querySelector('#stage .poster');
  const k = root.getBoundingClientRect().width / root.offsetWidth;
  const tol = 1.5 * k;
  const bad = [];
  root.querySelectorAll('[data-block]').forEach((block) => {
    const id = block.getAttribute('data-block');
    const br = block.getBoundingClientRect();
    const texts = block.querySelectorAll('.p-fl > .p-fi, p, .p-label, .p-key');
    texts.forEach((t) => {
      // 図の中は、図の座標で別に調べる
      if (id === 'kekka' && t.closest('.p-fig')) return;
      const r = t.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;
      if (r.right > br.right + tol || r.left < br.left - tol || r.bottom > br.bottom + tol) {
        bad.push(`${id}: ${t.className || t.tagName} が外に ${Math.round(Math.max(r.right - br.right, br.left - r.left, r.bottom - br.bottom) / k)}px`);
      }
    });
  });
  const cardsOut = [];
  root.querySelectorAll('[data-card]').forEach((card) => {
    const cr = card.getBoundingClientRect();
    const fs = card.querySelectorAll('.p-fl > .p-fi');
    const ki = card.getBoundingClientRect().width / card.offsetWidth;
    const cs = getComputedStyle(card);
    const bw = parseFloat(cs.borderTopWidth) * ki;
    fs.forEach((t) => {
      const r = t.getBoundingClientRect();
      if (r.right > cr.right - bw + 1 || r.bottom > cr.bottom - bw + 1 || r.left < cr.left + bw - 1) cardsOut.push(card.getAttribute('data-card'));
    });
  });
  const f = window.__posterFit;
  return { bad, cardsOut: [...new Set(cardsOut)], frames: f.lastFrames, maxFrames: f.maxFrames, cardsOver: f.last?.cardsOver ?? [] };
}

const table = [];

await withDevServer(async (base) => {
  const { browser, newPage, errors } = await launch();
  const page = await newPage({ viewport: { width: 1300, height: 1000 } });
  await page.goto(`${base}/demo/poster.html?k=0.25`);
  await page.waitForFunction(() => window.__poster && document.querySelector('#stage .poster'), null, { timeout: 30000 });
  await settle(page);

  const allThemes = await page.evaluate(() => window.__poster.themes);
  const themes = QUICK ? ['shirokuro', 'lemon', 'yoru'] : allThemes;
  const presets = await page.evaluate(() => window.__poster.presets);
  const packs = [{ id: 'dummy', pack: null }];
  if (existsSync(REAL)) packs.push({ id: 'real', pack: JSON.parse(readFileSync(REAL, 'utf8')) });
  else console.log(`（本物の内容包が無いので、ダミーだけで確かめる: ${REAL}）`);
  const dummy = await page.evaluate(() => fetch('/packs/dummy.json').then((r) => r.json()));

  // 縦は、ならべ方の新しい値（文字 0.85・図 1.0）で、シールの欄あり・なしの両方を見る
  const configs = (preset) =>
    preset.startsWith('yoko')
      ? [{ tag: 'scale1.00', extra: {} }]
      : [
          { tag: '0.85/1.0 anata', extra: { scale: 0.85, maxScale: 1.0, anata: true } },
          { tag: '0.85/1.0 noanata', extra: { scale: 0.85, maxScale: 1.0, anata: false } },
        ];

  for (const { id: packId, pack } of packs) {
    console.log(`\n■ 内容包: ${packId}`);
    await page.evaluate((p) => window.__poster.setPack(p), pack ?? dummy);
    for (const preset of presets) {
      for (const theme of themes) {
        for (const { tag, extra } of configs(preset)) {
          for (const names of ['letter', 'sushi']) {
            for (const variant of ['toi', 'ketsuron', 'katari']) {
              const label = `${packId} ${preset} ${tag} ${theme} ${names} ${variant}`;
              const errBefore = errors.length;
              await page.evaluate((o) => window.__poster.setDesign(o), { theme, preset, variant, names, ...extra });
              await settle(page);
              const m = await page.evaluate(() => window.__poster.getMetrics());
              const r = await page.evaluate(inspect);
              check(`${label}: エラーなし`, errors.length === errBefore, errors.slice(errBefore).join(' / '));
              check(`${label}: 1行に収まらない行が無い`, m.fit.broken === 0, `broken=${m.fit.broken}`);
              check(`${label}: カードの外に文字が無い`, r.cardsOut.length === 0 && r.cardsOver.length === 0, [...r.cardsOut, ...r.cardsOver].join(','));
              check(`${label}: ブロックの外に文字が無い`, r.bad.length === 0, r.bad.slice(0, 3).join(' / '));
              check(`${label}: fit が 2 フレーム以内で止まる`, r.frames <= 2, `frames=${r.frames}`);
              table.push({ pack: packId, preset, cfg: tag, theme, names, variant, overflowY: m.overflowY, shrunk: m.fit.shrunk, figureScale: m.figureScale, minBodyMm: m.minBodyMm, minTextMm: m.minTextMm, minTextAt: m.minTextAt ?? '', narrow: m.tooNarrow.join(',') });
              // 何もさわらない よこ・標準は「読める」（本文 9mm 以上・読む文字ぜんぶ 8mm 以上。0.05mm の幅）
              if (preset.startsWith('yoko') && names === 'letter') {
                check(`${label}: 何もさわらなくても 読める（本文 ${m.minBodyMm}mm・小さい字 ${m.minTextMm}mm）`, m.minBodyMm >= 8.95 && m.minTextMm >= 7.95);
              }
              if (theme === 'shirokuro' && packId === 'real' && names === 'letter' && preset.startsWith('yoko')) {
                check(`${label}: 横の素案は紙に収まる（overflowY ≤ 0）`, m.overflowY <= 0, `overflowY=${m.overflowY}`);
              }
            }
          }
        }
        // 写し（ダミー・25%）
        if (packId === 'dummy' && !args.has('--no-shots')) {
          await page.evaluate((o) => window.__poster.setDesign(o), { theme, preset, variant: 'toi', names: 'letter', stickers: true, slots: false, ...configs(preset)[0].extra });
          await settle(page);
          const el = await page.$('#stage .poster');
          await el.screenshot({ path: join(SHOTS, `${preset}-${theme}.png`) });
        }
      }
    }
  }

  // ── 絵（ステッカー・場所の絵）と「見本」の印
  await page.evaluate((p) => window.__poster.setPack(p), dummy);
  await page.evaluate(() => window.__poster.setDesign({ theme: 'lemon', preset: 'yoko-3dan', variant: 'toi', names: 'sushi', stickers: true, slots: true }));
  await settle(page);
  const st = await page.evaluate(() => ({
    stickers: document.querySelectorAll('#stage [data-sticker]').length,
    slots: [...document.querySelectorAll('#stage [data-slot]')].map((e) => e.getAttribute('data-slot')),
    back: document.querySelectorAll('#stage .poster-back [data-sticker]').length,
  }));
  check('ステッカーが 4 枚ある（back 1）', st.stickers === 4 && st.back === 1, JSON.stringify(st));
  check('場所の絵（協力者・場所・グループ）が出る', st.slots.includes('participant:A') && st.slots.includes('place:screen') && st.slots.includes('group'), st.slots.join(','));
  check('絵の作られ方を示す印が、どこにも無い', (await page.evaluate(() => document.querySelector('#stage .poster').textContent.includes('見本'))) === false);

  // ── 狭い題目・anata なし・文字の大きさ（極端なところでもこわれない）
  for (const extra of [{ scale: 1.15 }, { scale: 0.85, maxScale: 0.95 }, { anata: false }]) {
    await page.evaluate((o) => window.__poster.setDesign(o), { theme: 'mint', preset: 'tate-zu-chuo', variant: 'katari', names: 'sushi', ...extra });
    await settle(page);
    const m = await page.evaluate(() => window.__poster.getMetrics());
    const r = await page.evaluate(inspect);
    check(`極端な設定 ${JSON.stringify(extra)}: 収まらない行なし・外に出る文字なし`, m.fit.broken === 0 && r.bad.length === 0 && r.cardsOut.length === 0, `${m.fit.broken} ${r.bad[0] ?? ''}`);
    if (extra.anata === false) check('anata を出さないとき、そのブロックは無い', !(await page.$('#stage [data-block="anata"]')));
  }

  // ── 本物の内容包: 素案との見くらべ
  if (packs.length > 1 && existsSync(REF_PNG) && !args.has('--no-shots')) {
    const big = await newPage({ viewport: { width: 4560, height: 3300 }, deviceScaleFactor: 1 });
    await big.goto(`${base}/demo/poster.html?k=1`);
    await big.waitForFunction(() => window.__poster && document.querySelector('#stage .poster'));
    await big.evaluate((p) => window.__poster.setPack(p), packs[1].pack);
    await big.evaluate(() => {
      window.__poster.setDesign({ theme: 'shirokuro', preset: 'yoko-3dan', variant: 'toi', names: 'letter' });
      window.__poster.setMode('print');
    });
    await settle(big);
    const mine = join(SHOTS, 'reference-mine.png');
    await (await big.$('#stage .poster')).screenshot({ path: mine });
    await big.close();
    // 左に素案、右にこの描画、下に重ね（赤 = 素案だけ、青 = この描画だけ）
    const refB64 = readFileSync(REF_PNG).toString('base64');
    const mineB64 = readFileSync(mine).toString('base64');
    const cmp = await newPage({ viewport: { width: 1200, height: 900 } });
    const png = await cmp.evaluate(
      async ([a, b]) => {
        const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
        const [ra, rb] = await Promise.all([load(`data:image/png;base64,${a}`), load(`data:image/png;base64,${b}`)]);
        const W = 4494, H = 3179, s = 0.5;
        const c = document.createElement('canvas');
        c.width = W * s * 2 + 40; c.height = H * s * 2 + 40;
        const g = c.getContext('2d');
        g.fillStyle = '#888'; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(ra, 0, 0, W, H, 0, 0, W * s, H * s);
        g.drawImage(rb, 0, 0, W, H, W * s + 40, 0, W * s, H * s);
        const t = document.createElement('canvas'); t.width = W; t.height = H;
        const tg = t.getContext('2d');
        tg.drawImage(ra, 0, 0); const da = tg.getImageData(0, 0, W, H).data;
        tg.clearRect(0, 0, W, H); tg.drawImage(rb, 0, 0, W, H, 0, 0, W, H); const id = tg.getImageData(0, 0, W, H); const db = id.data;
        for (let i = 0; i < da.length; i += 4) {
          const A = da[i] < 128, B = db[i] < 128;
          const [r, gg, bb] = A && B ? [0, 0, 0] : A ? [230, 40, 40] : B ? [40, 90, 230] : [255, 255, 255];
          db[i] = r; db[i + 1] = gg; db[i + 2] = bb; db[i + 3] = 255;
        }
        tg.putImageData(id, 0, 0);
        g.drawImage(t, 0, 0, W, H, (c.width - W * s) / 2, H * s + 40, W * s, H * s);
        return c.toDataURL('image/png').split(',')[1];
      },
      [refB64, mineB64],
    );
    writeFileSync(join(SHOTS, 'reference-compare.png'), Buffer.from(png, 'base64'));
    rmSync(mine, { force: true });
    await cmp.close();
    console.log('  ・ 素案との見くらべ: shots/poster/reference-compare.png');
  }

  // ── PDF（A0・1 ページ・書体の埋めこみ・文字が文字のまま・大きさ）
  if (!args.has('--no-pdf')) {
    await page.evaluate((p) => window.__poster.setPack(p), dummy);
    const tmp = join(ROOT, '.tmp');
    mkdirSync(tmp, { recursive: true });
    const sample = dummy.blocks.toi.label;
    const pdfThemes = QUICK ? themes : allThemes;
    for (const preset of presets) {
      for (const theme of pdfThemes) {
        await page.evaluate((o) => { window.__poster.setDesign(o); window.__poster.setMode('print'); }, { theme, preset, variant: 'toi', names: 'letter', stickers: true });
        await settle(page);
        await page.evaluate(() => window.__poster.preparePrint());
        const file = join(tmp, `poster-${preset}-${theme}.pdf`);
        await page.pdf({ path: file, preferCSSPageSize: true, printBackground: true });
        await page.evaluate(() => window.__poster.cleanupPrint());
        const info = execFileSync('pdfinfo', [file]).toString();
        const pages = Number(/Pages:\s+(\d+)/.exec(info)?.[1]);
        const [, pw, ph] = /Page size:\s+([\d.]+) x ([\d.]+)/.exec(info) ?? [];
        const land = preset.startsWith('yoko');
        const want = land ? [3370.4, 2383.9] : [2383.9, 3370.4];
        const fonts = execFileSync('pdffonts', [file]).toString().split('\n').slice(2).filter(Boolean);
        const notEmb = fonts.filter((l) => / no\s+(yes|no)\s+(yes|no)\s+\d+\s+\d+\s*$/.test(l) && !/Type 3/.test(l));
        const text = execFileSync('pdftotext', [file, '-']).toString();
        const mb = statSync(file).size / 1e6;
        check(`PDF ${preset} ${theme}: 1 ページ`, pages === 1, `pages=${pages}`);
        check(`PDF ${preset} ${theme}: A0（${want.join('×')}pt）`, Math.abs(Number(pw) - want[0]) < 3 && Math.abs(Number(ph) - want[1]) < 3, `${pw}×${ph}`);
        check(`PDF ${preset} ${theme}: 書体が埋めこまれている`, fonts.length > 0 && notEmb.length === 0, notEmb.join(' | '));
        check(`PDF ${preset} ${theme}: 文字が文字のまま`, text.includes(sample), sample);
        check(`PDF ${preset} ${theme}: 40MB 未満（${mb.toFixed(1)}MB）`, mb < 40);
        rmSync(file, { force: true });
      }
    }
    await page.evaluate(() => window.__poster.setMode('screen'));
  }

  // ── 線の絵（lineArt）: 絵の画素ではなく、テーマの文字の色で描く
  for (const theme of ['yoru', 'shirokuro']) {
    await page.evaluate((o) => window.__poster.setDesign(o), { theme, preset: 'yoko-3dan', variant: 'toi', names: 'letter', stickers: true, slots: true });
    await settle(page);
    const la = await page.evaluate(() => {
      const root = document.querySelector('#stage .poster');
      const ink = getComputedStyle(root).getPropertyValue('--ink').trim();
      const els = [...root.querySelectorAll('.p-lineart')];
      const toHex = (c) => '#' + c.match(/\d+/g).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('');
      return { n: els.length, inSticker: !!root.querySelector('[data-sticker="s4"] .p-lineart'), inMarker: !!root.querySelector('[data-slot="participant:B"] .p-lineart'), colors: [...new Set(els.map((e) => toHex(getComputedStyle(e).backgroundColor)))], ink, mask: els.every((e) => (getComputedStyle(e).maskImage || getComputedStyle(e).webkitMaskImage || '').startsWith('url(')) };
    });
    check(`線の絵（${theme}）: ステッカーと協力者の印が文字の色で描かれる`, la.inSticker && la.inMarker && la.mask && la.colors.length === 1 && la.colors[0] === la.ink, JSON.stringify(la));
  }
  if (!args.has('--no-shots')) {
    const el = await page.$('#stage [data-sticker="s4"]');
    if (el) await el.screenshot({ path: join(SHOTS, 'lineart-shirokuro.png') }).catch(() => undefined);
  }

  // ── probe（画面の外で描いて測る）
  {
    const pr = await page.evaluate(async () => {
      const P = window.__poster;
      const out = { t: {} };
      const before = JSON.stringify(P.getMetrics());
      const passes0 = window.__posterFit.passes;
      const pack = P.getPack();
      const blob64 = (b) => new Promise((r) => { if (!b) return r(null); const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(b); });
      const time = async (k, f) => { const t0 = performance.now(); const v = await f(); out.t[k] = Math.round(performance.now() - t0); return v; };
      const d = P.build({ theme: 'cobalt', preset: 'yoko-3dan', variant: 'toi', names: 'letter' });
      const r1 = await time('metricsCold', () => P.probe.render(d, { pack }));
      const r2 = await time('metricsWarm', () => P.probe.render({ ...d, titleVariant: 'ketsuron' }, { pack }));
      const r3 = await time('png1400', () => P.probe.render(d, { pack, png: true, width: 1400 }));
      const r4 = await time('png480', () => P.probe.render(d, { pack, png: true, width: 480 }));
      const r5 = await P.probe.render(d, { pack, png: true, width: 480, embedFonts: false });
      out.metricsOk = !!r1.metrics && !!r2.metrics && r1.metrics.fontsReady;
      out.overflowSame = r1.metrics && r3.metrics && r1.metrics.overflowY === r3.metrics.overflowY;
      out.png1400 = r3.png ? r3.png.size : 0;
      out.png480 = r4.png ? r4.png.size : 0;
      out.ms = { m: r2.ms, p1400: r3.ms, p480: r4.ms };
      // 書体が本当に埋めこまれたか: 書体なしの絵と、字の形が変わっているはず
      const diff = async (a, b) => {
        if (!a || !b) return -1;
        const [ia, ib] = await Promise.all([createImageBitmap(a), createImageBitmap(b)]);
        const c = new OffscreenCanvas(ia.width, ia.height);
        const g = c.getContext('2d');
        g.drawImage(ia, 0, 0); const A = g.getImageData(0, 0, ia.width, ia.height).data;
        g.clearRect(0, 0, ia.width, ia.height); g.drawImage(ib, 0, 0); const B = g.getImageData(0, 0, ia.width, ia.height).data;
        let n = 0;
        for (let i = 0; i < A.length; i += 4) if (Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]) > 90) n += 1;
        return n / (A.length / 4);
      };
      out.fontDiff = await diff(r4.png, r5.png);
      out.b1400 = await blob64(r3.png);
      out.b480 = await blob64(r4.png);
      out.bNoFont = await blob64(r5.png);
      // 内容包を渡さなければ、必ずダミーで描く（画面にどの内容包があっても）
      const r6 = await P.probe.render(d, {});
      const probeText = document.querySelector('[data-poster-probe] .poster')?.textContent ?? '';
      const dummyTitle = (await (await fetch('/packs/dummy.json')).json()).blocks.title.variants[0].h1[0];
      out.dummyUsed = !!r6.metrics && probeText.includes(dummyTitle);
      out.realAbsent = pack.kind === 'dummy' || !probeText.includes(pack.blocks.title.variants[0].h1[0]);
      // 線の絵を、こい紙の上で絵にする
      const dl = P.build({ theme: 'yoru', preset: 'yoko-3dan', variant: 'toi', names: 'letter', stickers: true });
      const r7 = await P.probe.render(dl, { pack, assets: P.assets, png: true, width: 1400 });
      out.bLine = await blob64(r7.png);
      if (r7.png && r7.metrics) {
        const a = r7.metrics.blocks.anata;
        const s4 = dl.stickers.s4;
        const k = 1400 / 4494;
        const ib = await createImageBitmap(r7.png);
        const c = new OffscreenCanvas(ib.width, ib.height); const g = c.getContext('2d'); g.drawImage(ib, 0, 0);
        const x = Math.round((a.x + s4.x) * k), y = Math.round((a.y + s4.y) * k), w = Math.round(s4.w * k), h = Math.round((s4.w * 400) / 600 * k);
        const px = g.getImageData(x, y, Math.max(1, w), Math.max(1, h)).data;
        let max = 0; for (let i = 0; i < px.length; i += 4) max = Math.max(max, 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]);
        out.lineBright = Math.round(max);
      }
      // 打ち切り: 同時に 2 つ fitTypeScale を出すと、古いほうは打ち切られる
      const dp = P.build({ theme: 'shirokuro', preset: 'tate-zu-chuo', variant: 'toi', names: 'letter', scale: 1.0, maxScale: 1.0 });
      const [f1, f2] = await Promise.all([P.probe.fitTypeScale(dp, pack, { purpose: 'a' }), time('fitTypeScale', () => P.probe.fitTypeScale(dp, pack, { purpose: 'a' }))]);
      out.cancelled = !!f1.cancelled && !f2.cancelled;
      // 呼ぶ側がちがえば（purpose がちがえば）、打ち消しあわない（結合で見つかったこと）
      const [g1, g2] = await Promise.all([P.probe.fitTypeScale(dp, pack, { purpose: 'a' }), P.probe.fitTypeScale(dp, pack, { purpose: 'b' })]);
      out.separate = !g1.cancelled && !g2.cancelled && g1.typeScale === g2.typeScale;
      out.fit = f2;
      const check = await P.probe.render({ ...dp, type: { scale: f2.typeScale } }, { pack });
      out.fitConsistent = f2.fits ? check.metrics.overflowY <= 0 : check.metrics.overflowY > 0;
      // 小さな絵のキャッシュ: 同じものには同じ URL
      const u1 = await time('thumbCold', () => P.thumbUrl(d, pack, 480));
      const u2 = await time('thumbHit', () => P.thumbUrl(d, pack, 480));
      out.thumbSame = !!u1 && u1 === u2;
      // 画面のポスターには何も起きていない
      await new Promise((r) => setTimeout(r, 400));
      out.visibleSame = JSON.stringify(P.getMetrics()) === before && window.__posterFit.passes === passes0;
      out.visiblePasses = window.__posterFit.passes - passes0;
      out.hostHidden = (() => { const h = document.querySelector('[data-poster-probe]'); const r = h.getBoundingClientRect(); return getComputedStyle(h).visibility === 'hidden' && r.width === 0 && r.height === 0; })();
      return out;
    });
    for (const [k, f] of [['b1400', 'probe-1400.png'], ['b480', 'probe-480.png'], ['bNoFont', 'probe-480-nofonts.png'], ['bLine', 'probe-lineart-yoru.png']]) {
      if (pr[k] && !args.has('--no-shots')) writeFileSync(join(SHOTS, f), Buffer.from(pr[k], 'base64'));
      delete pr[k];
    }
    check('probe: 測りものが返る', pr.metricsOk);
    check('probe: PNG（1400px・480px）が作れる', pr.png1400 > 20000 && pr.png480 > 3000, `${pr.png1400} ${pr.png480}`);
    check('probe: PNG を作っても測りものは同じ', pr.overflowSame);
    check('probe: 絵の書体はウェブの書体（書体なしの絵と字の形がちがう）', pr.fontDiff > 0.004, `diff=${pr.fontDiff}`);
    check('probe: pack なしは必ずダミーで描く', pr.dummyUsed && pr.realAbsent);
    check('probe: 線の絵がこい紙の上で明るい線になる', pr.lineBright > 180, `max=${pr.lineBright}`);
    check('probe: 同じ purpose の新しい fitTypeScale が古いものを打ち切る', pr.cancelled);
    check('probe: purpose がちがう fitTypeScale は打ち消しあわない', pr.separate);
    check('probe: fitTypeScale の答えが、描き直しても正しい', pr.fitConsistent, JSON.stringify(pr.fit));
    check('probe: thumbUrl は同じものに同じ URL', pr.thumbSame);
    check('probe: 画面のポスターの fit も測りものも変わらない', pr.visibleSame, `passes+${pr.visiblePasses}`);
    check('probe: 画面の外の箱は見えず、大きさ 0', pr.hostHidden);
    console.log(`  ・ probe の時間(ms): ${JSON.stringify(pr.t)}  内訳 ${JSON.stringify(pr.ms)}  fitTypeScale ${JSON.stringify(pr.fit)}`);
  }

  // ── 書体が 11 秒おくれて届き、loadingdone も出ない（Safari）: あとから届いた書体で合わせ直す
  //    （直しの波で見つかったこと: 8 秒の時間切れのあとに届いた書体では合わせ直さず、代わりの書体の はみ出しのまま残っていた）
  if (!args.has('--no-late-fonts')) {
    const want = {};
    for (const theme of ['cobalt', 'lemon']) {
      await page.evaluate((o) => window.__poster.setDesign(o), { theme, preset: 'yoko-3dan', variant: 'toi', names: 'letter' });
      await settle(page);
      const m = await page.evaluate(() => window.__poster.getMetrics());
      want[theme] = { overflowY: m.overflowY, fit: m.fit, blocks: JSON.stringify(m.blocks) };
    }
    const late = await browser.newContext({ viewport: { width: 1300, height: 1000 }, locale: 'ja-JP' });
    await late.addInitScript(() => {
      // Safari のように loadingdone を出さない
      const add = FontFaceSet.prototype.addEventListener;
      FontFaceSet.prototype.addEventListener = function (type, ...rest) {
        if (type === 'loadingdone') return undefined;
        return add.call(this, type, ...rest);
      };
    });
    await late.route(/fonts\.gstatic\.com/, async (r) => {
      await sleep(11000);
      await r.continue().catch(() => undefined);
    });
    const lp = await late.newPage();
    const lateErr = [];
    lp.on('pageerror', (e) => lateErr.push(e.message));
    await lp.goto(`${base}/demo/poster.html?k=0.25`);
    await lp.waitForFunction(() => window.__poster && document.querySelector('#stage .poster'), null, { timeout: 30000 });
    for (const theme of ['cobalt', 'lemon']) {
      await lp.evaluate((o) => window.__poster.setDesign(o), { theme, preset: 'yoko-3dan', variant: 'toi', names: 'letter' });
      // 書体が届いて、合わせ直しが落ち着くまで
      await lp.waitForFunction(() => document.fonts.status === 'loaded' && window.__poster.getMetrics()?.fontsReady, null, { timeout: 60000 }).catch(() => undefined);
      await sleep(1500);
      await lp.waitForFunction(() => document.fonts.status === 'loaded', null, { timeout: 60000 }).catch(() => undefined);
      await settle(lp).catch(() => undefined);
      const m = await lp.evaluate(() => window.__poster.getMetrics());
      const got = { overflowY: m.overflowY, fit: m.fit, blocks: JSON.stringify(m.blocks) };
      check(`書体が 11 秒おくれても（${theme}）: はみ出しが、書体を読んでから描いたものと同じ`, got.overflowY === want[theme].overflowY, `${got.overflowY} / ${want[theme].overflowY}`);
      check(`書体が 11 秒おくれても（${theme}）: 縮めた行・ブロックの四角も同じ`, JSON.stringify(got.fit) === JSON.stringify(want[theme].fit) && got.blocks === want[theme].blocks, `${JSON.stringify(got.fit)} / ${JSON.stringify(want[theme].fit)}`);
    }
    check('書体が 11 秒おくれても: 例外なし', lateErr.length === 0, lateErr.join(' / '));
    await late.close();
  }

  // ── 書体の配信が止められていても、OS の書体で描けて、こわれない
  {
    const ctx = await browser.newContext({ viewport: { width: 1300, height: 1000 }, locale: 'ja-JP' });
    await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
    const off = await ctx.newPage();
    const offErr = [];
    off.on('pageerror', (e) => offErr.push(e.message));
    await off.goto(`${base}/demo/poster.html?k=0.25`);
    await off.waitForFunction(() => window.__poster && document.querySelector('#stage .poster'), null, { timeout: 30000 });
    await off.evaluate(() => window.__poster.setDesign({ theme: 'lemon', preset: 'yoko-3dan', variant: 'toi', names: 'letter' }));
    await sleep(300);
    await off
      .waitForFunction(() => window.__poster.getMetrics()?.fontsReady && window.__posterFit.finished === window.__posterFit.passes, null, { timeout: 20000 })
      .catch(() => undefined);
    const m = await off.evaluate(() => window.__poster.getMetrics());
    check('書体が読めなくても描ける（例外なし・fontsReady になる）', offErr.length === 0 && !!m && m.fontsReady, `${offErr.join(' / ')} ready=${m?.fontsReady}`);
    console.log(`  ・ 書体なし（OS の書体）: overflowY=${m?.overflowY} shrunk=${m?.fit.shrunk} broken=${m?.fit.broken}`);
    await ctx.close();
  }

  // ── 12/22: 台紙・グラデーション・題目の飾り・面の影・見出しの bar（どのならべ方でも、こわれない・すき間がそろう・PDF でベクターのまま）
  {
    await page.evaluate(() => window.__poster.setMode('screen'));
    await page.evaluate((p) => window.__poster.setPack(p), dummy);
    const V2 = [
      { name: 'cobalt', palette: { ground: '#1f46e0', paper: '#ffffff', ink: '#101426', accent: '#1f46e0', mark: '#ffe45c', soft: '#eef2ff', line: '#101426' }, fonts: { title: 'line-seed' }, titleWeight: 800, heading: 'marker', label: 'pill', panel: 'open', shape: { radius: 28 } },
      { name: 'tamago', palette: { ground: '#ffd43b', paper: '#ffffff', ink: '#1a1a1a', accent: '#e03131', mark: '#ffe066', soft: '#fff9db', line: '#1a1a1a' }, fonts: { title: 'dela' }, titleWeight: 400, titleStyle: 'outline', label: 'number', panel: 'box', shape: { radius: 10 }, panelShadow: 'hard' },
      { name: 'yoru-rough', palette: { ground: '#12172b', paper: '#fbfaf5', ink: '#171a2b', accent: '#e64980', mark: '#ffe3ec', soft: '#f1efe6', line: '#171a2b' }, titleStyle: 'shadow', heading: 'bar', panel: 'fill', shape: { radius: 16, stroke: 'rough' }, panelShadow: 'soft', titleBand: 'boxed' },
      { name: 'soda-grad', palette: { paper: '#f4fbff', ground2: '#dff5ea', ink: '#12303a', accent: '#0b7285', mark: '#c5f6fa', soft: '#ffffff' }, background: { kind: 'gradient', strength: 1 }, titleStyle: 'marker', heading: 'bar', panel: 'fill', panelShadow: 'hard' },
      { name: 'band-outline', palette: { paper: '#ffffff', ink: '#1b1b1b', accent: '#d9480f', mark: '#ffe8cc', ground: '#1b1b1b' }, fonts: { title: 'wdxl' }, titleBand: 'filled', titleStyle: 'outline', heading: 'band', background: { kind: 'dots', strength: 0.5 } },
    ];
    const applyV2 = (o) =>
      (async () => {
        const { sanitizeTheme } = await import('/src/contracts/design.ts');
        const { SHIROKURO } = await import('/src/presets/themes.ts');
        const raw = JSON.parse(JSON.stringify(SHIROKURO));
        delete raw.palette.ground;
        delete raw.palette.ground2;
        for (const [k, v] of Object.entries(o.spec)) if (k !== 'name') raw[k] = v && typeof v === 'object' ? { ...(raw[k] ?? {}), ...v } : v;
        const d = window.__poster.build({ theme: 'shirokuro', preset: o.preset, variant: o.variant ?? 'toi', names: o.names ?? 'letter', ...(o.extra ?? {}) });
        d.theme = sanitizeTheme(raw, SHIROKURO);
        window.__poster.setDesign(d);
        return { ground: d.theme.palette.ground !== d.theme.palette.paper };
      })();
    const cardGaps = () => {
      const root = document.querySelector('#stage .poster');
      const k = root.getBoundingClientRect().width / root.offsetWidth;
      const pr = root.getBoundingClientRect();
      const cards = [...root.querySelectorAll('.p-block')].map((el) => {
        const r = el.getBoundingClientRect();
        return { id: el.getAttribute('data-block'), x: (r.left - pr.left) / k, y: (r.top - pr.top) / k, w: r.width / k, h: r.height / k };
      });
      const gaps = [];
      for (const a of cards)
        for (const b of cards) {
          if (a === b) continue;
          const ovY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
          const ovX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
          const between = (c, axis) => (axis === 'x' ? c.x >= a.x + a.w - 1 && c.x + c.w <= b.x + 1 && Math.min(a.y + a.h, c.y + c.h) - Math.max(a.y, c.y) > 40 : c.y >= a.y + a.h - 1 && c.y + c.h <= b.y + 1 && Math.min(a.x + a.w, c.x + c.w) - Math.max(a.x, c.x) > 40);
          if (ovY > 40 && b.x >= a.x + a.w - 1 && !cards.some((c) => c !== a && c !== b && between(c, 'x'))) gaps.push(Math.round((b.x - a.x - a.w) * 10) / 10);
          if (ovX > 40 && b.y >= a.y + a.h - 1 && !cards.some((c) => c !== a && c !== b && between(c, 'y'))) gaps.push(Math.round((b.y - a.y - a.h) * 10) / 10);
        }
      return { gaps, ground: root.getAttribute('data-ground'), style: root.getAttribute('data-title-style') };
    };
    for (const preset of presets) {
      for (const spec of V2) {
        for (const variant of ['toi', 'katari']) {
          const label = `v2 ${spec.name} ${preset} ${variant}`;
          const errBefore = errors.length;
          const extra = preset.startsWith('yoko') ? {} : { scale: 0.85, maxScale: 1.0 };
          const g = await page.evaluate(applyV2, { spec, preset, variant, extra });
          await settle(page);
          const m = await page.evaluate(() => window.__poster.getMetrics());
          const r = await page.evaluate(inspect);
          const cg = await page.evaluate(cardGaps);
          check(`${label}: エラーなし`, errors.length === errBefore, errors.slice(errBefore).join(' / '));
          check(`${label}: 1行に収まらない行が無い`, m.fit.broken === 0, `broken=${m.fit.broken}`);
          check(`${label}: カードの外に文字が無い`, r.cardsOut.length === 0 && r.cardsOver.length === 0, [...r.cardsOut, ...r.cardsOver].join(','));
          check(`${label}: ブロックの外に文字が無い`, r.bad.length === 0, r.bad.slice(0, 3).join(' / '));
          check(`${label}: fit が 2 フレーム以内で止まる`, r.frames <= 2, `frames=${r.frames}`);
          if (g.ground) {
            check(`${label}: 台紙あり（data-ground=1）`, cg.ground === '1');
            check(`${label}: カードのすき間が 24px 以上で、そろう`, cg.gaps.length > 0 && Math.min(...cg.gaps) >= 24 && Math.max(...cg.gaps) - Math.min(...cg.gaps) <= 2, cg.gaps.join(','));
          }
          table.push({ pack: 'dummy', preset, cfg: 'v2', theme: spec.name, names: 'letter', variant, overflowY: m.overflowY, shrunk: m.fit.shrunk, figureScale: m.figureScale, minBodyMm: m.minBodyMm, minTextMm: m.minTextMm, minTextAt: m.minTextAt ?? '', narrow: m.tooNarrow.join(',') });
        }
      }
    }
    // 古いデータ（ground・titleStyle・panelShadow の無いテーマ）は、今までと同じ DOM の属性になる
    const old = await page.evaluate(async () => {
      const { sanitizeTheme } = await import('/src/contracts/design.ts');
      const { THEMES, SHIROKURO } = await import('/src/presets/themes.ts');
      // 台紙・グラデーション・題目の飾り・面の影を使っていないスタイル（一式は入れかわるので、性質で選ぶ）
      const base = THEMES.find((x) => x.palette.ground === x.palette.paper && x.palette.ground2 === x.palette.paper && x.titleStyle === 'plain' && x.panelShadow === 'none' && x.background.kind !== 'gradient' && x.panel !== 'open') ?? THEMES.find((x) => x.palette.ground === x.palette.paper && x.titleStyle === 'plain' && x.panelShadow === 'none');
      const t = JSON.parse(JSON.stringify(base));
      delete t.palette.ground;
      delete t.palette.ground2;
      delete t.titleStyle;
      delete t.panelShadow;
      const d = window.__poster.build({ theme: base.id, preset: 'yoko-3dan', variant: 'toi', names: 'letter' });
      d.theme = sanitizeTheme(t, SHIROKURO);
      window.__poster.setDesign(d);
      return JSON.stringify(d.theme) === JSON.stringify(base);
    });
    await settle(page);
    const oldAttrs = await page.evaluate(() => {
      const root = document.querySelector('#stage .poster');
      return { g: root.getAttribute('data-ground'), s: root.getAttribute('data-title-style'), sh: root.getAttribute('data-panel-shadow'), rules: root.querySelectorAll('.p-rule').length };
    });
    check('v2: 古いデータを読んでも、今までと同じテーマになる', old && oldAttrs.g === '0' && oldAttrs.s === 'plain' && oldAttrs.sh === 'none' && oldAttrs.rules > 0, JSON.stringify(oldAttrs));

    // PDF: グラデーション・台紙・ふくろ文字・マーカー・面の影が、画像にならずに出る（文字は文字のまま）
    if (!args.has('--no-pdf')) {
      const tmp = join(ROOT, '.tmp');
      mkdirSync(tmp, { recursive: true });
      for (const spec of [V2[1], V2[3], { ...V2[4], name: 'grad-ground-marker', palette: { ...V2[0].palette, ground2: '#7b2ff7' }, background: { kind: 'gradient', strength: 1 }, titleStyle: 'marker', panelShadow: 'soft' }]) {
        await page.evaluate(applyV2, { spec, preset: 'yoko-3dan' });
        await page.evaluate(() => window.__poster.setMode('print'));
        await settle(page);
        await page.evaluate(() => window.__poster.preparePrint());
        const file = join(tmp, `poster-v2-${spec.name}.pdf`);
        await page.pdf({ path: file, preferCSSPageSize: true, printBackground: true });
        await page.evaluate(() => window.__poster.cleanupPrint());
        const text = execFileSync('pdftotext', [file, '-']).toString();
        const imgs = execFileSync('pdfimages', ['-list', file]).toString().split('\n').slice(2).filter(Boolean);
        const mb = statSync(file).size / 1e6;
        check(`PDF v2 ${spec.name}: 文字が文字のまま`, text.includes(dummy.blocks.toi.label), dummy.blocks.toi.label);
        check(`PDF v2 ${spec.name}: 画像が 0 枚（地・飾り・影がベクターのまま）`, imgs.length === 0, `${imgs.length} 枚`);
        check(`PDF v2 ${spec.name}: 40MB 未満（${mb.toFixed(1)}MB）`, mb < 40);
        if (!args.has('--no-shots')) {
          try {
            execFileSync('pdftoppm', ['-png', '-r', '12', '-singlefile', file, join(SHOTS, `pdf-v2-${spec.name}`)]);
          } catch {
            /* 絵は見るためだけ */
          }
        }
        rmSync(file, { force: true });
        await page.evaluate(() => window.__poster.setMode('screen'));
      }
    }
  }

  check('ページのエラーが 0 件', errors.length === 0, errors.slice(0, 5).join(' / '));
  await browser.close();
});

// ── 表
const pad = (s, n) => String(s).padEnd(n);
const W = [6, 14, 18, 11, 7, 9, 10, 7, 9, 10, 10, 8, 8];
console.log('\n' + ['pack', 'preset', 'cfg', 'theme', 'names', 'variant', 'overflowY', 'shrunk', 'figScale', 'minBodyMm', 'minTextMm', 'at', 'narrow'].map((h, i) => pad(h, W[i])).join(''));
for (const r of table) {
  console.log(
    [r.pack, r.preset, r.cfg, r.theme, r.names, r.variant, r.overflowY, r.shrunk, r.figureScale.toFixed(3), r.minBodyMm, r.minTextMm, r.minTextAt, r.narrow]
      .map((v, i) => pad(v, W[i]))
      .join(''),
  );
}
writeFileSync(join(SHOTS, 'metrics.json'), JSON.stringify(table, null, 1));
done();
