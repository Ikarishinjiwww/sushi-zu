/**
 * 「ことばでたのむ」を本物の二人の役で確かめる（お金がかかる。くり返し走らせない）。
 *   node e2e/ai.live.mjs
 * /home/claude/sushi-private/keys.env があるときだけ動く（ANTHROPIC_API_KEY=… / OPENAI_API_KEY=…）。
 * 鍵は Node で読んで、確認ページの伏せ字の欄に打ちこむだけ。表示しない・書き出さない・URL に入れない。
 * 結果（ふんいきの値と、絵を紙の色と紺に重ねたもの）を shots/ai/ に置き、かかった時間を出す。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { check, chromium, done, withServer } from './lib.mjs';

const PORT = 5186;
const KEYS = '/home/claude/sushi-private/keys.env';
const OUT = new URL('../shots/ai/', import.meta.url).pathname;
const HOST = 'aaaaaaaaaaaaaaaa';

if (!existsSync(KEYS)) {
  console.log('keys.env が無いので、本物での確かめはしない');
  process.exit(0);
}
const env = Object.fromEntries(
  readFileSync(KEYS, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]),
);
const anthropicKey = env.ANTHROPIC_API_KEY ?? '';
const openaiKey = env.OPENAI_API_KEY ?? '';
if (!anthropicKey || !openaiKey) {
  console.log('keys.env に鍵が 2 つそろっていない');
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });

const S = (page) => page.evaluate(() => window.__aiDemo.state());
async function until(page, fn, arg, timeout) {
  try {
    await page.waitForFunction(fn, arg, { timeout, polling: 500 });
    return true;
  } catch {
    return false;
  }
}

/** たのんで、終わるまで待つ。かかった時間（秒）と、終わった形を返す */
async function askAndWait(page, text, target, about, label) {
  const t0 = Date.now();
  const id = await page.evaluate(([t, g, a]) => window.__aiDemo.store.request(t, g, a ? { about: a } : undefined), [text, target, about]);
  const notes = new Set();
  let req = null;
  for (let i = 0; i < 1200; i += 1) {
    req = (await S(page)).requests.find((r) => r.id === id);
    if (req?.note) notes.add(req.note);
    if (req && (req.status === 'done' || req.status === 'error')) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  const sec = Math.round((Date.now() - t0) / 100) / 10;
  const st = await S(page);
  console.log(`  … ${label}: ${req?.status} ${sec}s（${[...notes].join(' → ')}）${req?.error ? ' ' + req.error : ''}`);
  return { id, sec, req, options: st.options[id] ?? null };
}

/** 絵を紙の色と紺に重ね、透明の割合を測る */
async function composite(page, assetId, paper) {
  return page.evaluate(
    async ([id, paperColor]) => {
      const url = await window.__aiDemo.store.loadOrig(id);
      const img = new Image();
      img.src = url;
      await img.decode();
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, w, h).data;
      let clear = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] < 8) clear += 1;
      const pair = document.createElement('canvas');
      const pad = Math.round(Math.max(w, h) * 0.08);
      pair.width = (w + pad * 2) * 2;
      pair.height = h + pad * 2;
      const q = pair.getContext('2d');
      q.fillStyle = paperColor;
      q.fillRect(0, 0, w + pad * 2, h + pad * 2);
      q.fillStyle = '#14213d';
      q.fillRect(w + pad * 2, 0, w + pad * 2, h + pad * 2);
      q.drawImage(img, pad, pad);
      q.drawImage(img, w + pad * 3, pad);
      return { w, h, clearRatio: clear / (w * h), png: pair.toDataURL('image/png') };
    },
    [assetId, paper],
  );
}

const save = (name, dataUrl) => writeFileSync(OUT + name, Buffer.from(dataUrl.split(',')[1], 'base64'));

await withServer(PORT, async (base) => {
  // 外へは、この環境の決まった出口を通る
  const proxyServer = process.env.HTTPS_PROXY || process.env.https_proxy;
  const browser = await chromium.launch(proxyServer ? { proxy: { server: proxyServer, bypass: '127.0.0.1,localhost' } } : {});
  const errors = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'ja-JP' });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text().slice(0, 200)}`));
    // 送った中身の形だけを覚える（鍵はヘッダーにあり、ここでは見ない）。時間も測る
    const painterBodies = [];
    const readerCalls = [];
    page.on('request', (r) => {
      try {
        if (r.method() !== 'POST') return;
        if (r.url() === 'https://api.openai.com/v1/responses') {
          const b = JSON.parse(r.postData() ?? '{}');
          const content = b.input?.[0]?.content ?? [];
          painterBodies.push({ kind: String(content[0]?.text ?? '').split('.')[0], refs: content.filter((x) => x.type === 'input_image').length });
        }
        if (r.url() === 'https://api.anthropic.com/v1/messages') {
          const b = JSON.parse(r.postData() ?? '{}');
          const entry = {
            req: r,
            start: Date.now(),
            end: null,
            shape: b.messages.map((m) => (typeof m.content === 'string' ? 'answer' : m.content.map((c) => (c.type === 'text' ? (c.text.startsWith('Picture:') ? `label(${c.text.slice(9, 25)})` : 'text') : 'image')).join('+'))),
            firstAnswer: b.messages.length === 3 ? b.messages[1].content : null,
          };
          readerCalls.push(entry);
        }
      } catch {
        /* 形が読めなければ数えない */
      }
    });
    page.on('requestfinished', (r) => {
      const e = readerCalls.find((x) => x.req === r);
      if (e) e.end = Date.now();
    });
    await page.goto(`${base}/demo/ai.html?as=${HOST}`);
    await until(page, () => window.__aiDemo && window.__aiDemo.state().isHost, null, 15000);
    await page.fill('[data-k=anthropicKey]', anthropicKey);
    await page.fill('[data-k=openaiKey]', openaiKey);
    await page.click('[data-act=save]');
    const timings = {};

    // ───── (a) 見た目（本物の probe: いまのポスターの絵・はみ出し・見直し） ─────
    const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7) ?? null;
    if (only !== 'edit') {
    const look = await askAndWait(page, 'もっとあったかい感じにして', 'theme', null, '見た目');
    timings.lookTotal = look.sec;
    check('見た目: done', look.req?.status === 'done', look.req?.error);
    const cards = look.options?.cards ?? [];
    check('見た目: 案が 3 つ', cards.length === 3 && cards.every((c) => c.kind === 'theme'), String(cards.length));
    const lookCalls = readerCalls.slice();
    for (const c of lookCalls) console.log(`    読みとり ${((c.end - c.start) / 1000).toFixed(1)}s: ${JSON.stringify(c.shape)}`);
    check('見た目: 最初の読みとりに、ラベルのあとに、いまのポスターの絵', lookCalls[0]?.shape[0]?.includes('label(the current post') && lookCalls[0].shape[0].endsWith('image'));
    const reviewCall = lookCalls.find((c) => c.firstAnswer);
    check('見た目: 見直しをした（3 枚の絵つき）', !!reviewCall && reviewCall.shape[2] === 'text+image+image+image', JSON.stringify(reviewCall?.shape));
    timings.firstPass = lookCalls[0]?.end ? (lookCalls[0].end - lookCalls[0].start) / 1000 : null;
    timings.review = reviewCall?.end ? (reviewCall.end - reviewCall.start) / 1000 : null;
    timings.rendersBetween = reviewCall && lookCalls[0]?.end ? (reviewCall.start - lookCalls[0].end) / 1000 : null;
    const unchanged = await page.evaluate(async (cs) => {
      const { sanitizeTheme } = await import('/src/contracts/design.ts');
      const { THEMES } = await import('/src/presets/themes.ts');
      return cs.map((c) => JSON.stringify(sanitizeTheme(c.tokens, THEMES[0])) === JSON.stringify(c.tokens));
    }, cards);
    check('見た目: どの案も sanitizeTheme を通しても変わらない', unchanged.length === 3 && unchanged.every(Boolean));
    // 見直し前: 最初の答えで描いた 3 枚（probe が描いたもの）。見直し後: 出したカードを、同じ probe で描く
    const before = await page.evaluate(() => window.__aiDemo.renders.filter((r) => r.themeId.startsWith('x-') && r.png).slice(0, 3));
    before.forEach((r, i) => save(`look-before-${i + 1}.png`, r.png));
    const after = await page.evaluate(async (cs) => {
      const d = window.__aiDemo.store.design.value;
      const out = [];
      for (const c of cs) {
        const r = await window.__aiDemo.probe.render({ ...d, theme: c.tokens, type: { scale: c.typeScale ?? d.type.scale }, figure: { maxScale: c.figureMaxScale ?? d.figure.maxScale } }, { png: true });
        out.push(r.png ? await new Promise((res) => { const f = new FileReader(); f.onload = () => res(f.result); f.readAsDataURL(r.png); }) : null);
      }
      return out;
    }, cards);
    after.forEach((u, i) => u && save(`look-after-${i + 1}.png`, u));
    check('見た目: 見直しの前後の絵を保存', before.length === 3 && after.filter(Boolean).length === 3);
    let firstPlan = null;
    try {
      firstPlan = JSON.parse(reviewCall?.firstAnswer ?? 'null');
    } catch {
      /* 読めなければ比べない */
    }
    writeFileSync(OUT + 'themes.json', JSON.stringify({ say: look.options?.say, beforeReview: firstPlan, afterReview: cards, timings }, null, 2));
    const brief = (t) => `${t.palette.paper}/${t.palette.ink}/${t.palette.accent} ${t.fonts.title}+${t.fonts.body} ${t.heading}/${t.label}/${t.panel}/${t.voice} bg=${t.background.kind}:${t.background.strength} band=${t.titleBand}`;
    if (firstPlan?.themes) firstPlan.themes.forEach((t, i) => console.log(`    前 ${i + 1}: ${t.label} — ${t.hint} | ${brief(t.tokens)} ts=${t.typeScale}`));
    cards.forEach((c, i) => console.log(`    後 ${i + 1}: ${c.label} — ${c.hint ?? ''} | ${brief(c.tokens)}${c.typeScale ? ` ts=${c.typeScale}` : ''}`));
    console.log(`    say: ${look.options?.say}`);
    }

    const paper = (await page.evaluate(() => window.__aiDemo.store.design.value.theme.palette.paper)) || '#ffffff';

    // ───── (b) 絵 → 見本にする → 直す ─────
    const art = await askAndWait(page, 'まぐろの絵がほしい', 'participant:A', null, '絵（まぐろ）');
    timings.picture = art.sec;
    const artCards = (art.options?.cards ?? []).filter((c) => c.kind === 'image');
    check('絵: done', art.req?.status === 'done' && artCards.length >= 1, art.req?.error);
    let i = 0;
    for (const c of artCards) {
      const r = await composite(page, c.assetId, paper);
      save(`maguro-${++i}.png`, r.png);
      check(`絵 ${i}: 透明なところがある`, r.clearRatio > 0.15, `${Math.round(r.clearRatio * 100)}%`);
    }
    if (artCards.length > 0) {
      const anchor = artCards[0];
      await page.evaluate((c) => window.__aiDemo.store.setArtStyle({ label: c.style?.label ?? '絵', promptEn: c.style?.promptEn ?? 'hand-drawn', anchorAssetId: c.assetId }), anchor);
      await new Promise((r) => setTimeout(r, 300));
      const n2 = painterBodies.length;
      const r0 = readerCalls.length;
      const edit = await askAndWait(page, '線をもっと太くして', 'participant:A', { assetId: anchor.assetId }, '直す');
      timings.edit = edit.sec;
      const editJobs = painterBodies.slice(n2);
      console.log(`    読みとり: ${JSON.stringify(readerCalls.slice(r0).map((c) => c.shape))} / 描き役: ${JSON.stringify(editJobs)}`);
      check('直す: done', edit.req?.status === 'done', edit.req?.error);
      check('直す: 読みとりに、ラベルのあとに指さした絵', readerCalls[r0]?.shape[0]?.includes('label(the one they poi') && readerCalls[r0].shape[0].endsWith('image'));
      check('直す: EDIT で、もとの絵を添えている', editJobs.length >= 1 && editJobs.every((j) => j.kind === 'EDIT' && j.refs === 1), JSON.stringify(editJobs));
      i = 0;
      for (const c of (edit.options?.cards ?? []).filter((x) => x.kind === 'image')) {
        const r = await composite(page, c.assetId, paper);
        save(`edit-${++i}.png`, r.png);
        check(`直す ${i}: 透明なところがある`, r.clearRatio > 0.15, `${Math.round(r.clearRatio * 100)}%`);
      }
      console.log(`    say: ${edit.options?.say}`);
    }
    await page.screenshot({ path: OUT + 'demo.png', fullPage: true });
    // 画面とファイルに鍵が出ていない
    const text = await page.evaluate(() => document.body.innerText);
    check('画面に鍵が出ていない', !text.includes(anthropicKey.slice(0, 20)) && !text.includes(openaiKey.slice(0, 20)));
    console.log(`  時間（秒）: ${JSON.stringify(timings)}`);
    check('ページのエラー・コンソールのエラーが 0 件', errors.length === 0, errors.join('\n'));
  } finally {
    await browser.close();
  }
});

done();
