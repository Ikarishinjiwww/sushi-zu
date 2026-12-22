/**
 * 「ことばでたのむ」を本物の二人の役で確かめる（お金がかかる。くり返し走らせない）。
 *   node e2e/ai.live.mjs
 * /home/claude/sushi-private/keys.env があるときだけ動く（ANTHROPIC_API_KEY=… / OPENAI_API_KEY=…）。
 * 鍵は Node で読んで、確認ページの伏せ字の欄に打ちこむだけ。表示しない・書き出さない・URL に入れない。
 * 結果（ふんいきの値と、絵を紙の色と紺に重ねたもの）を shots/ai/ に置き、かかった時間を出す。
 *
 *   node e2e/ai.live.mjs --only=aiart（--only=finish で (c) だけ）
 * 描き役まわりの直しの確かめ（12/22）。結果は shots/aiart/ に置く:
 *   描き役を直接 1 回ずつ: (a) 見本を参照にした COMPANION（えび）(b) ルームの絵（透明つき）を参照にした EDIT（線を太く）
 *   (c) 写真の下書き + 見本を参照にした FINISH。それぞれ、門番の値（ふちの透明度の平均）・絵の呼び出しの数・秒。
 *   読みとり役から通して 2 回: 「まぐろのイラストがほしい」（タッチなし → NEW 3 つ、group が 3 つともちがう）、
 *   タッチ「ねんど」を選んだあとの「えびとたまご」（COMPANION 2 つ、styleLabel が「ねんど」）。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { check, chromium, done, withServer } from './lib.mjs';

const PORT = Number(process.env.E2E_PORT || 5186);
const KEYS = '/home/claude/sushi-private/keys.env';
const OUT = new URL('../shots/ai/', import.meta.url).pathname;
const OUT_ART = new URL('../shots/aiart/', import.meta.url).pathname;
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
mkdirSync(OUT_ART, { recursive: true });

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

const save = (name, dataUrl, dir = OUT) => writeFileSync(dir + name, Buffer.from(dataUrl.split(',')[1], 'base64'));

/**
 * 描き役を、ページの中で直接 1 回呼ぶ（アプリと同じ painterBody・flattenRef・門番を使う）。
 * 鍵はページの中の設定から読み、外へは返さない。返すのは数字と絵だけ。
 */
async function paintOnce(page, job, refSpecs) {
  return page.evaluate(
    async ([j, specs]) => {
      const svc = await import('/src/ai/services.ts');
      const { flattenRef } = await import('/src/ai/flatten.ts');
      const { inspectPng } = await import('/src/ai/gate.ts');
      const { loadSampleRef } = await import('/src/ai/styles.ts');
      const { base64ToBytes } = await import('/src/ai/png.ts');
      const refs = [];
      const refsMeta = [];
      for (const sp of specs) {
        const raw = sp.sample ? await loadSampleRef(sp.sample) : sp.data;
        const flat = raw ? await flattenRef(raw) : null;
        if (!flat) return { error: `参照が読めない: ${sp.sample ?? 'data'}` };
        refs.push(flat);
        refsMeta.push(flat.slice(5, flat.indexOf(';')));
      }
      const key = window.__aiDemo.helper.settings.value.openaiKey;
      const t0 = performance.now();
      const res = await fetch(svc.OPENAI_URL, { method: 'POST', headers: svc.painterHeaders(key), body: JSON.stringify(svc.painterBody(j, refs)) });
      const json = await res.json().catch(() => null);
      const sec = Math.round((performance.now() - t0) / 100) / 10;
      if (!res.ok) return { error: `HTTP ${res.status} ${json?.error?.code ?? json?.error?.type ?? ''}`, sec };
      const calls = svc.painterCalls(json);
      let b64;
      try {
        b64 = svc.painterImage(json);
      } catch (e) {
        return { error: `絵が無い: ${e?.message}`, sec, calls: calls.length };
      }
      const m = await inspectPng(base64ToBytes(b64));
      return {
        sec,
        calls: calls.length,
        statuses: calls.map((c) => c.status),
        refs: refsMeta,
        measure: m ? Object.fromEntries(Object.entries(m.measure).map(([k, v]) => [k, Math.round(v * 1000) / 1000])) : null,
        lo: m?.lo ?? null,
        verdict1: m ? m.verdict : 'unreadable',
        png: `data:image/png;base64,${b64}`,
      };
    },
    [job, refSpecs],
  );
}

/** 写真の下書き（机の上の紙に、鉛筆でえびのにぎりの線画。JPEG） */
async function sketchPhoto(page) {
  return page.evaluate(() => {
    const W = 1200;
    const H = 900;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#4b3a2a';
    g.fillRect(0, 0, W, H);
    g.save();
    g.translate(W / 2, H / 2);
    g.rotate(-0.04);
    g.shadowColor = 'rgba(0,0,0,0.4)';
    g.shadowBlur = 30;
    g.fillStyle = '#f3f0e8';
    g.fillRect(-520, -390, 1040, 780);
    g.shadowColor = 'transparent';
    g.strokeStyle = '#2a2a30';
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = 6;
    // しゃり
    g.beginPath();
    g.ellipse(0, 90, 300, 120, 0, 0, Math.PI * 2);
    g.stroke();
    // えび（体と、ひろげた尾）
    g.beginPath();
    g.moveTo(-320, 20);
    g.bezierCurveTo(-200, -170, 180, -170, 300, -20);
    g.bezierCurveTo(180, 60, -200, 60, -320, 20);
    g.stroke();
    g.beginPath();
    g.moveTo(300, -20);
    g.lineTo(400, -120);
    g.lineTo(420, 20);
    g.closePath();
    g.stroke();
    g.lineWidth = 4;
    for (let i = -3; i <= 3; i += 1) {
      g.beginPath();
      g.moveTo(i * 70, -110);
      g.quadraticCurveTo(i * 70 + 20, -40, i * 70, 30);
      g.stroke();
    }
    // 顔（下書きの持ち味）
    g.beginPath();
    g.arc(-60, 130, 8, 0, Math.PI * 2);
    g.arc(60, 130, 8, 0, Math.PI * 2);
    g.fillStyle = '#2a2a30';
    g.fill();
    g.beginPath();
    g.arc(0, 150, 26, 0.2, Math.PI - 0.2);
    g.stroke();
    g.restore();
    return c.toDataURL('image/jpeg', 0.9);
  });
}

/** 読みとり役の返事（最初のもの）から、案を取り出す */
function planFrom(texts) {
  for (const t of texts) {
    try {
      const p = JSON.parse(t);
      if (p && p.kind) return p;
    } catch {
      /* 次 */
    }
  }
  return null;
}

async function finishOnce(page, ART_REPERTOIRE, report) {
  // (c) 写真の下書き + 見本を参照にした FINISH
  const photo = await sketchPhoto(page);
  save('c-input-photo.jpg', photo, OUT_ART);
  const watercolor = ART_REPERTOIRE.find((r) => r.id === 'watercolor');
  const c = await paintOnce(
    page,
    { label: 'えび', job: 'FINISH', subject: 'the pencil sketch in the first reference: a shrimp nigiri with a fanned tail and a small smiling face on the rice. Keep their idea, pose, proportions and the face.', styleLabel: watercolor.label, style: watercolor.style, colors: '#f07c4a shrimp, #f4efe6 rice', notes: '' },
    [{ data: photo }, { sample: 'watercolor' }],
  );
  report('c-finish-photo', c);
  check('(c) FINISH: 1 回で門番を通る（ok か cleaned。描き直しなし）', !c.error && ['ok', 'cleaned'].includes(c.verdict1), c.error ?? `${c.verdict1} ${JSON.stringify(c.measure)}`);
  check('(c) FINISH: 絵の呼び出しは 1 回', c.calls === 1, String(c.calls));

}

async function aiartChecks(page, readerTexts, onlyFinish = false) {
  const { ART_REPERTOIRE } = await page.evaluate(async () => {
    const m = await import('/src/ai/prompts.ts');
    return { ART_REPERTOIRE: m.ART_REPERTOIRE.map((r) => ({ id: r.id, label: r.label, group: r.group, style: r.style })) };
  });
  const clay = ART_REPERTOIRE.find((r) => r.id === 'clay');
  const results = {};
  const report = (name, r) => {
    results[name] = r.error ? { error: r.error, sec: r.sec ?? null } : { sec: r.sec, calls: r.calls, statuses: r.statuses, refs: r.refs, measure: r.measure, lo: r.lo, verdict1: r.verdict1 };
    console.log(`  … ${name}: ${JSON.stringify(results[name])}`);
    if (r.png) save(`${name}.png`, r.png, OUT_ART);
  };

  if (onlyFinish) {
    await finishOnce(page, ART_REPERTOIRE, report);
    writeFileSync(OUT_ART + 'results-finish.json', JSON.stringify(results, null, 2));
    return;
  }
  // (a) 見本を参照にした COMPANION（えび）
  const a = await paintOnce(
    page,
    { label: 'えび', job: 'COMPANION', subject: 'one piece of shrimp (ebi) nigiri sushi, the tail fanned out, seen from a low three-quarter angle', styleLabel: clay.label, style: clay.style, colors: '#f07c4a shrimp orange, #ffffff stripes, #f4efe6 rice', notes: '' },
    [{ sample: 'clay' }],
  );
  report('a-companion-sample', a);
  check('(a) COMPANION: 1 回で門番を通る（ok か cleaned）', !a.error && ['ok', 'cleaned'].includes(a.verdict1), a.error ?? `${a.verdict1} ${JSON.stringify(a.measure)}`);
  check('(a) COMPANION: 絵の呼び出しは 1 回', a.calls === 1, String(a.calls));

  // (b) ルームの絵（(a) の絵 = 透明つき）を参照にした EDIT（線を太く）
  if (a.png) {
    const b = await paintOnce(
      page,
      { label: 'えび', job: 'EDIT', subject: 'the shrimp nigiri in the reference. Change: make every outline and contour line clearly thicker and darker. Keep the subject, pose, colours, style and size on the canvas exactly.', styleLabel: clay.label, style: clay.style, colors: '', notes: '' },
      [{ data: a.png }],
    );
    report('b-edit-room', b);
    check('(b) EDIT: 1 回で門番を通る（ok か cleaned）', !b.error && ['ok', 'cleaned'].includes(b.verdict1), b.error ?? `${b.verdict1} ${JSON.stringify(b.measure)}`);
    check('(b) EDIT: 絵の呼び出しは 1 回', b.calls === 1, String(b.calls));
  }

  await finishOnce(page, ART_REPERTOIRE, report);

  // ───── 読みとり役から通して ─────
  const gatesFrom = (n) => page.evaluate((k) => window.__aiDemo.gates.slice(k).map((g) => ({ job: g.job, attempt: g.attempt, verdict: g.verdict, used: g.used, lo: g.lo ?? null, opaqueBand: g.measure?.opaqueBand ?? null, hazeP50: g.measure?.hazeP50 ?? null, rim: g.measure?.rim ?? null })), n);
  await page.evaluate(() => window.__aiDemo.store.setArtStyle(null));
  await new Promise((r) => setTimeout(r, 300));
  let g0 = await page.evaluate(() => window.__aiDemo.gates.length);
  let t0 = readerTexts.length;
  const maguro = await askAndWait(page, 'まぐろのイラストがほしい', 'participant:A', null, '読みとり（まぐろ・タッチなし）');
  const plan1 = planFrom(readerTexts.slice(t0));
  const jobs1 = plan1?.art ?? [];
  const groups1 = jobs1.map((j) => ART_REPERTOIRE.find((r) => r.label === j.styleLabel)?.group ?? `?${j.styleLabel}`);
  console.log(`    jobs: ${JSON.stringify(jobs1.map((j) => [j.job, j.styleLabel]))} groups: ${JSON.stringify(groups1)}`);
  const gates1 = await gatesFrom(g0);
  console.log(`    門番: ${JSON.stringify(gates1)}`);
  results.readerMaguro = { sec: maguro.sec, status: maguro.req?.status, jobs: jobs1.map((j) => [j.job, j.styleLabel]), groups: groups1, gates: gates1 };
  check('読みとり（まぐろ）: NEW が 3 つ', jobs1.length === 3 && jobs1.every((j) => j.job === 'NEW'), JSON.stringify(jobs1.map((j) => j.job)));
  check('読みとり（まぐろ）: group が 3 つともちがう（どれも棚のタッチ名）', new Set(groups1).size === 3 && groups1.every((x) => !x.startsWith('?')), JSON.stringify(groups1));
  check('読みとり（まぐろ）: done', maguro.req?.status === 'done', maguro.req?.error);
  let i = 0;
  for (const card of (maguro.options?.cards ?? []).filter((x) => x.kind === 'image')) {
    const r = await composite(page, card.assetId, '#ffffff');
    save(`maguro-${++i}.png`, r.png, OUT_ART);
  }

  await page.evaluate(async () => {
    const m = await import('/src/ai/styles.ts');
    window.__aiDemo.store.setArtStyle(m.styleFromSample('clay'));
  });
  await new Promise((r) => setTimeout(r, 300));
  g0 = await page.evaluate(() => window.__aiDemo.gates.length);
  t0 = readerTexts.length;
  const ebi = await askAndWait(page, 'えびとたまご', 'sticker', null, '読みとり（えびとたまご・ねんど）');
  const plan2 = planFrom(readerTexts.slice(t0));
  const jobs2 = plan2?.art ?? [];
  const gates2 = await gatesFrom(g0);
  console.log(`    jobs: ${JSON.stringify(jobs2.map((j) => [j.job, j.styleLabel, j.label]))}`);
  console.log(`    門番: ${JSON.stringify(gates2)}`);
  results.readerEbiTamago = { sec: ebi.sec, status: ebi.req?.status, jobs: jobs2.map((j) => [j.job, j.styleLabel, j.label]), gates: gates2 };
  check('読みとり（えびとたまご）: COMPANION が 2 つ', jobs2.length === 2 && jobs2.every((j) => j.job === 'COMPANION'), JSON.stringify(jobs2.map((j) => j.job)));
  check('読みとり（えびとたまご）: styleLabel が「ねんど」', jobs2.length > 0 && jobs2.every((j) => j.styleLabel === 'ねんど'), JSON.stringify(jobs2.map((j) => j.styleLabel)));
  check('読みとり（えびとたまご）: done', ebi.req?.status === 'done', ebi.req?.error);
  i = 0;
  for (const card of (ebi.options?.cards ?? []).filter((x) => x.kind === 'image')) {
    const r = await composite(page, card.assetId, '#ffffff');
    save(`ebitamago-${++i}.png`, r.png, OUT_ART);
  }
  writeFileSync(OUT_ART + 'results.json', JSON.stringify(results, null, 2));
}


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
    // 読みとり役の答えの文（JSON の案）だけを覚える
    const readerTexts = [];
    page.on('response', async (res) => {
      try {
        if (res.url() !== 'https://api.anthropic.com/v1/messages' || res.request().method() !== 'POST') return;
        const j = await res.json();
        const t = (j.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('');
        if (t) readerTexts.push(t);
      } catch {
        /* 読めなければ覚えない */
      }
    });
    await page.goto(`${base}/demo/ai.html?as=${HOST}`);
    await until(page, () => window.__aiDemo && window.__aiDemo.state().isHost, null, 15000);
    await page.fill('[data-k=anthropicKey]', anthropicKey);
    await page.fill('[data-k=openaiKey]', openaiKey);
    await page.click('[data-act=save]');
    const timings = {};

    // ───── (a) 見た目（本物の probe: いまのポスターの絵・はみ出し・見直し） ─────
    const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7) ?? null;
    if (only === 'aiart' || only === 'finish') {
      await aiartChecks(page, readerTexts, only === 'finish');
      const text = await page.evaluate(() => document.body.innerText);
      check('画面に鍵が出ていない', !text.includes(anthropicKey.slice(0, 20)) && !text.includes(openaiKey.slice(0, 20)));
      check('ページのエラー・コンソールのエラーが 0 件', errors.length === 0, errors.join('\n'));
      return;
    }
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
