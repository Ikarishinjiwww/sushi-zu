/**
 * 「ことばでたのむ」を本物のブラウザで確かめる（練習用の役 = 鍵に mock）。
 *   node e2e/ai.e2e.mjs
 * 同じブラウザの 2 つのタブ: 進行役（鍵を入れる）とメンバー（たのむ）。
 * 見た目の案 / 絵 / その絵の直し / おまかせ。進行役のページを途中で読みこみ直しても、たのみごとが止まったままにならない。
 */
import { check, done, launch, withServer } from './lib.mjs';

const PORT = 5186;
const HOST = 'aaaaaaaaaaaaaaaa';
const MEMBER = 'bbbbbbbbbbbbbbbb';

async function until(page, fn, arg, timeout = 15000) {
  try {
    await page.waitForFunction(fn, arg, { timeout, polling: 100 });
    return true;
  } catch {
    return false;
  }
}

const state = (page) => page.evaluate(() => window.__aiDemo.state());

/** メンバーのページでたのむ。たのみごとの id を返す */
async function ask(page, text, target, assetId = '') {
  await page.fill('[data-k=text]', text);
  await page.selectOption('[data-k=target]', target);
  await page.selectOption('[data-k=asset]', assetId);
  const before = (await state(page)).requests.map((r) => r.id);
  await page.click('[data-act=ask]');
  await until(page, (n) => window.__aiDemo.state().requests.length > n, before.length, 5000);
  const after = (await state(page)).requests;
  return after.find((r) => !before.includes(r.id))?.id ?? null;
}

const statusOf = (page, id) => page.evaluate((i) => window.__aiDemo.state().requests.find((r) => r.id === i)?.status ?? null, id);
const cardsOf = (page, id) => page.evaluate((i) => window.__aiDemo.state().options[i]?.cards ?? null, id);

/** 絵の画像のすみが透明か（画面用の画像を canvas に描いて見る） */
async function transparentCorners(page, assetId) {
  return page.evaluate(async (id) => {
    const sig = window.__aiDemo.store.assetSrc(id);
    for (let i = 0; i < 100 && !(sig.value && sig.value.length > 200); i += 1) await new Promise((r) => setTimeout(r, 50));
    const img = new Image();
    img.src = sig.value;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let clear = 0;
    let solid = 0;
    for (let i = 3; i < d.length; i += 4) {
      if (d[i] === 0) clear += 1;
      else if (d[i] === 255) solid += 1;
    }
    return { clear, solid, w: c.width, h: c.height };
  }, assetId);
}

/**
 * 本物の probe と、練習用の役を「外の役」として差しこんだページ（?spy=1）。送った中身をすべて見る。
 * (a) いまのポスターの絵を、ラベルつきで最初の読みとりに添える
 * (b) はみ出す案は文字を下げる（上げた案は上げをやめる）
 * (c) 3 つの案の絵で見直す
 * (d) ほかの画面が読みこんだ本物の内容包の文字は、どこにも送られない
 * (e) 指さした絵を、ラベルつきで読みとりに添える
 */
/**
 * 画面の文字の安全弁: 読みとり役が案の名前に「生成り」「AI」を使っても、画面には出さない（「生成り」は「きなり」に）。
 */
async function kinariScenario(base, newPage) {
  const page = await newPage();
  await page.goto(`${base}/demo/ai.html?as=dddddddddddddddd&spy=1&kinari=1`);
  await until(page, () => window.__aiDemo && window.__aiDemo.state().isHost, null, 15000);
  await page.fill('[data-k=anthropicKey]', 'test-reader');
  await page.fill('[data-k=openaiKey]', 'test-painter');
  await page.click('[data-act=save]');
  await until(page, () => window.__aiDemo.state().helper === 'ready', null, 8000);
  const id = await ask(page, 'あたたかく', 'theme');
  check('安全弁: done', await until(page, (i) => window.__aiDemo.state().requests.find((r) => r.id === i)?.status === 'done', id, 60000));
  const cards = (await cardsOf(page, id)) ?? [];
  check('安全弁: 「生成り」は「きなり」になって画面に出る', cards[0]?.label === 'きなりと藍' && (await page.locator(`[data-req="${id}"] [data-card=theme] >> nth=0`).textContent()).includes('きなりと藍'), JSON.stringify(cards.map((c) => c.label)));
  check('安全弁: 説明のひとことも「きなり」', (cards[0]?.hint ?? '').includes('きなり'), cards[0]?.hint);
  check('安全弁: 「AI」の残る名前は「案2」', cards[1]?.label === '案2', cards[1]?.label);
  const text = await page.evaluate(() => [...document.querySelectorAll('[data-card]')].map((e) => e.innerText).join(' '));
  check('安全弁: 案のカードに「AI」「生成」が出ない', !/AI|生成/.test(text), text.match(/AI|生成/)?.[0]);
  await page.close();
}

async function spyScenario(base, newPage) {
  const page = await newPage();
  await page.goto(`${base}/demo/ai.html?as=cccccccccccccccc&spy=1`);
  await until(page, () => window.__aiDemo && window.__aiDemo.state().isHost, null, 15000);
  await page.fill('[data-k=anthropicKey]', 'test-reader');
  await page.fill('[data-k=openaiKey]', 'test-painter');
  await page.click('[data-act=save]');
  // 本物の内容包（このテストで作る）を、ほかの画面が読みこんで描いて測っている状態にする
  const real = await page.evaluate(async () => {
    const dummy = await (await fetch('/packs/dummy.json')).json();
    const strings = [];
    let n = 0;
    const skip = new Set(['id', 'kind', 'v', 'no', 'icon', 'shape', 'dir', 'style', 'variant', 't', 'letter', 'place', 'by', 'from', 'to', 'line', 'emphasis', 'align']);
    const walk = (v, key) => {
      if (typeof v === 'string') {
        if (skip.has(key) || !/[^\x00-\x7f]/.test(v)) return v;
        const s = `ほんもの${(n += 1)}のことば`;
        strings.push(s);
        return s;
      }
      if (Array.isArray(v)) return v.map((x) => walk(x, key));
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
      return v;
    };
    const pack = { ...walk(dummy, ''), v: 1, kind: 'real', name: 'ほんもののなまえ' };
    strings.push('ほんもののなまえ');
    const r = await window.__aiDemo.loadOtherPack(pack);
    const onPage = strings.filter((s) => document.body.innerText.includes(s)).length;
    return { strings, ...r, onPage };
  });
  check('本物の内容包: ページに描かれて、測られている', real.shown && real.measured && real.onPage > 10, JSON.stringify({ ...real, strings: real.strings.length }));

  const id = await ask(page, 'もっと大きく読めるように', 'theme');
  check('probe つき: done', await until(page, (i) => window.__aiDemo.state().requests.find((r) => r.id === i)?.status === 'done', id, 60000));
  const labels = await page.evaluate(async () => {
    const m = await import('/src/ai/prompts.ts');
    return { poster: m.IMAGE_LABELS.poster, pointed: m.IMAGE_LABELS.pointed, review: m.READER_REVIEW };
  });
  const sent = await page.evaluate(() => window.__aiDemo.sent.map((s) => ({ url: s.url, body: s.body })));
  const readerCalls = sent.filter((s) => s.url === 'https://api.anthropic.com/v1/messages').map((s) => JSON.parse(s.body));
  const first = readerCalls[0]?.messages?.[0]?.content ?? [];
  check(
    '(a) 最初の読みとりに、ラベルのあとに、いまのポスターの絵',
    first.length === 3 && first[1].text === labels.poster && first[2].type === 'image' && first[2].source.data.length > 10000,
    JSON.stringify(first.map((b) => b.type)),
  );
  const renders = await page.evaluate(() => window.__aiDemo.renders.map((r) => ({ themeId: r.themeId, typeScale: r.typeScale, overflowY: r.overflowY, png: !!r.png })));
  const base0 = renders[0];
  const raised = renders.filter((r) => r.themeId.startsWith('x-') && r.typeScale > 1.05);
  const dropped = raised.length > 0 && renders.some((r) => r.themeId === raised[0].themeId && r.typeScale < raised[0].typeScale);
  check(
    '(b) 上げた案がはみ出したら、上げをやめる（描いて測り直している）',
    base0 && raised.length > 0 && raised.every((r) => r.overflowY > Math.max(0, base0.overflowY)) && dropped,
    JSON.stringify(renders.slice(0, 8)),
  );
  const cards = (await state(page)).options[id]?.cards ?? [];
  check('(b) カードに残る文字の倍率は、いまより大きくない', cards.length === 3 && cards.every((c) => c.typeScale === undefined || c.typeScale <= 1), JSON.stringify(cards.map((c) => c.typeScale)));
  const review = readerCalls.find((b) => b.messages.length === 3);
  const last = review?.messages?.[2]?.content ?? [];
  check(
    '(c) 3 つの案の絵で見直す',
    !!review && review.messages[1].role === 'assistant' && last[0]?.text === labels.review && last.slice(1).filter((b) => b.type === 'image').length === 3,
    JSON.stringify(last.map((b) => b.type)),
  );

  // (e) 絵を引きもどして直す: 指さした絵を、ラベルつきで見せる
  const art = await ask(page, 'まぐろの絵がほしい', 'participant:A');
  check('probe つき: 絵も done', await until(page, (i) => window.__aiDemo.state().requests.find((r) => r.id === i)?.status === 'done', art, 60000));
  const artCards = (await state(page)).options[art]?.cards ?? [];
  const n0 = (await page.evaluate(() => window.__aiDemo.sent.length));
  const edit = await ask(page, '線をもっと太くして', 'participant:A', artCards[0]?.assetId ?? '');
  check('probe つき: 直しも done', await until(page, (i) => window.__aiDemo.state().requests.find((r) => r.id === i)?.status === 'done', edit, 60000));
  const sent2 = await page.evaluate((n) => window.__aiDemo.sent.slice(n), n0);
  const editReader = JSON.parse(sent2.find((s) => s.url === 'https://api.anthropic.com/v1/messages')?.body ?? '{}');
  const ec = editReader.messages?.[0]?.content ?? [];
  check('(e) 直すときは、ラベルのあとに指さした絵（ポスターは添えない）', ec.length === 3 && ec[1].text === labels.pointed && ec[2].type === 'image', JSON.stringify(ec.map((b) => b.type)));
  const painters = sent2.filter((s) => s.url === 'https://api.openai.com/v1/responses').map((s) => JSON.parse(s.body).input[0].content);
  check('(e) 描き役には EDIT と、その絵', painters.length === 3 && painters.every((c) => c[0].text.startsWith('EDIT.') && c.filter((x) => x.type === 'input_image').length === 1));

  // (d) 本物の内容包の文字は、どれも送られていない
  const all = await page.evaluate(() => window.__aiDemo.sent.map((s) => s.url + s.body).join('\n'));
  const leaked = real.strings.filter((s) => all.includes(s));
  check('(d) 本物の内容包の文字は、送った中身のどこにも無い', leaked.length === 0 && all.length > 100000, leaked.slice(0, 3).join(', '));
  await page.close();
}


/**
 * タッチの見本と、描き役まわりの直し（ブラウザで）:
 * (f) 棚で選んだ見本だけのタッチで、COMPANION に見本の参照（白地・不透明・長辺 1024 まで）が 1 枚つく
 * (g) ルームの絵（透明つき）を直すときの参照も、不透明になっている
 * (h) 描き役への注文に max_tool_calls: 1
 * (i) 門番が 1 枚ごとに測っている（練習用の絵は、ふち 0）
 * (j) 棚の口: 18 の見本の絵（棚用・参照用）が、この場所から読める
 */
async function sampleScenario(base, newPage) {
  const page = await newPage();
  await page.goto(`${base}/demo/ai.html?as=eeeeeeeeeeeeeeee&spy=1`);
  await until(page, () => window.__aiDemo && window.__aiDemo.state().isHost, null, 15000);
  await page.fill('[data-k=anthropicKey]', 'test-reader');
  await page.fill('[data-k=openaiKey]', 'test-painter');
  await page.click('[data-act=save]');
  await until(page, () => window.__aiDemo.state().helper === 'ready', null, 8000);
  const shelf = await page.evaluate(async () => {
    const m = await import('/src/ai/styles.ts');
    const res = await Promise.all(
      m.ART_STYLES.flatMap((s) => [s.thumb, s.ref]).map(async (u) => {
        const r = await fetch(u);
        const b = await r.blob();
        return r.ok && b.type === 'image/webp' && b.size > 1000;
      }),
    );
    window.__aiDemo.store.setArtStyle(m.styleFromSample('clay'));
    return { n: m.ART_STYLES.length, ok: res.filter(Boolean).length };
  });
  check('(j) 棚の 18 の見本（棚用・参照用 36 枚）が読める', shelf.n === 18 && shelf.ok === 36, JSON.stringify(shelf));
  check('(f) 見本を選ぶと、ルームのタッチに sampleId', await until(page, () => window.__aiDemo.state().artStyle?.sampleId === 'clay', null, 5000));
  const n0 = await page.evaluate(() => window.__aiDemo.sent.length);
  const id = await ask(page, 'えびとたまご', 'sticker');
  check('(f) done', await until(page, (i) => window.__aiDemo.state().requests.find((r) => r.id === i)?.status === 'done', id, 60000));
  /** 送った参照を読んで、大きさと、いちばん小さい透明度を測る */
  const refsInfo = (n) =>
    page.evaluate(async (from) => {
      const bodies = window.__aiDemo.sent.slice(from).filter((x) => x.url === 'https://api.openai.com/v1/responses').map((x) => JSON.parse(x.body));
      const out = [];
      for (const b of bodies) {
        const refs = b.input[0].content.filter((c) => c.type === 'input_image').map((c) => c.image_url);
        const kinds = [];
        for (const u of refs) {
          const img = new Image();
          img.src = u;
          await img.decode();
          const c = document.createElement('canvas');
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          const g = c.getContext('2d');
          g.drawImage(img, 0, 0);
          const d = g.getImageData(0, 0, c.width, c.height).data;
          let minA = 255;
          for (let i = 3; i < d.length; i += 4) if (d[i] < minA) minA = d[i];
          kinds.push({ mime: u.slice(5, u.indexOf(';')), w: c.width, h: c.height, minA });
        }
        out.push({ job: b.input[0].content[0].text.split('.')[0], maxTools: b.max_tool_calls, refs: kinds });
      }
      return out;
    }, n);
  const sentF = await refsInfo(n0);
  check(
    '(f) COMPANION に見本の参照が 1 枚。白地で不透明、長辺 1024 まで',
    sentF.length === 2 && sentF.every((x) => x.job === 'COMPANION' && x.refs.length === 1 && x.refs[0].minA === 255 && Math.max(x.refs[0].w, x.refs[0].h) <= 1024),
    JSON.stringify(sentF),
  );
  check('(h) 描き役への注文に max_tool_calls: 1', sentF.every((x) => x.maxTools === 1), JSON.stringify(sentF.map((x) => x.maxTools)));
  const cards = (await state(page)).options[id]?.cards ?? [];
  check('(f) カードのタッチ名は「ねんど」', cards.length === 2 && cards.every((c) => c.style?.label === 'ねんど'), JSON.stringify(cards.map((c) => c.style?.label)));
  // (g) ルームの絵を直す
  const n1 = await page.evaluate(() => window.__aiDemo.sent.length);
  const edit = await ask(page, '線をもっと太くして', 'participant:A', cards[0]?.assetId ?? '');
  check('(g) done', await until(page, (i) => window.__aiDemo.state().requests.find((r) => r.id === i)?.status === 'done', edit, 60000));
  const sentG = await refsInfo(n1);
  check('(g) EDIT の参照（もとは透明つき）も不透明', sentG.length === 3 && sentG.every((x) => x.job === 'EDIT' && x.refs.length === 1 && x.refs[0].minA === 255), JSON.stringify(sentG));
  const gates = await page.evaluate(() => window.__aiDemo.gates);
  check(
    '(i) 門番が 1 枚ごとに測っている（練習用の絵は 1 回で ok。帯に膜も不透明も無く、端で切れていない）',
    gates.length === 5 && gates.every((g) => g.verdict === 'ok' && g.used && g.attempt === 1 && g.measure.opaqueBand === 0 && g.measure.hazeP50 === 0 && g.measure.rim === 0),
    JSON.stringify(gates.map((g) => [g.verdict, g.measure?.opaqueBand, g.measure?.hazeP50, g.measure?.rim])),
  );
  await page.close();
}

/**
 * 門番（src/ai/gate.ts）を、本物のブラウザで通す。描き役の返す絵を、門番の確かめ用の絵（testing.ts の gatePicture）に替えたページ（&gate=…）。
 * (k) うすい膜のかかった絵: 描き直さずに膜を取って通す。一覧に入るのは取ったあとの絵（一覧の絵の透明度を、ページの中で測る）
 * (l) こわれた絵: 1 回だけ描き直し、2 回目もだめなら、そのリクエストは失敗で、画面に bad-picture の文が出る
 */
async function gateScenario(base, newPage) {
  const open = async (as, kind) => {
    const page = await newPage();
    await page.goto(`${base}/demo/ai.html?as=${as}&spy=1&gate=${kind}`);
    await until(page, () => window.__aiDemo && window.__aiDemo.state().isHost, null, 15000);
    await page.fill('[data-k=anthropicKey]', 'test-reader');
    await page.fill('[data-k=openaiKey]', 'test-painter');
    await page.click('[data-act=save]');
    await until(page, () => window.__aiDemo.state().helper === 'ready', null, 8000);
    return page;
  };
  // (k) 膜
  {
    const page = await open('gggggggggggggggg', 'film');
    const id = await ask(page, 'まぐろ', 'sticker');
    check('(k) 膜のかかった絵: リクエストは done', await until(page, (i) => window.__aiDemo.state().requests.find((r) => r.id === i)?.status === 'done', id, 60000));
    const gates = await page.evaluate(() => window.__aiDemo.gates.map((g) => ({ verdict: g.verdict, used: g.used, attempt: g.attempt })));
    check('(k) 門番の判定は cleaned（描き直さない: どれも 1 回目で使う）', gates.length > 0 && gates.every((g) => g.verdict === 'cleaned' && g.used && g.attempt === 1), JSON.stringify(gates));
    const cards = (await cardsOf(page, id)) ?? [];
    const imgs = cards.filter((c) => c.kind === 'image');
    check('(k) 絵のカードが出て、ルームのイラストになっている', imgs.length > 0 && imgs.every((c) => !!c.assetId), JSON.stringify(cards.map((c) => c.kind)));
    // 一覧の絵（画面用の画像）を canvas に描き、ふちの帯（各辺 5%）に色が残っていないか・まんなかが不透明かを測る
    const measured = await page.evaluate(async (ids) => {
      const out = [];
      for (const id of ids) {
        const sig = window.__aiDemo.store.assetSrc(id);
        for (let i = 0; i < 100 && !(sig.value && sig.value.length > 100); i += 1) await new Promise((r) => setTimeout(r, 50));
        const img = new Image();
        img.src = sig.value;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        const bw = Math.max(1, Math.round(c.width * 0.05));
        const bh = Math.max(1, Math.round(c.height * 0.05));
        let band = 0;
        let bandLit = 0;
        let maxBandA = 0;
        for (let y = 0; y < c.height; y += 1)
          for (let x = 0; x < c.width; x += 1) {
            if (!(x < bw || y < bh || x >= c.width - bw || y >= c.height - bh)) continue;
            const a = d[(y * c.width + x) * 4 + 3];
            band += 1;
            if (a > 0) bandLit += 1;
            if (a > maxBandA) maxBandA = a;
          }
        const mid = d[(Math.floor(c.height / 2) * c.width + Math.floor(c.width / 2)) * 4 + 3];
        out.push({ w: c.width, h: c.height, band, bandLit, maxBandA, mid });
      }
      return out;
    }, imgs.map((c) => c.assetId));
    check(
      '(k) 一覧に入った絵は、膜を取ったあとの絵（ふちの帯は透明・まんなかは不透明）',
      measured.length > 0 && measured.every((m) => m.bandLit === 0 && m.mid === 255),
      JSON.stringify(measured),
    );
    await page.close();
  }
  // (l) こわれた絵
  {
    const page = await open('hhhhhhhhhhhhhhhh', 'dirty');
    const id = await ask(page, 'まぐろ', 'sticker');
    check('(l) こわれた絵: リクエストは error', await until(page, (i) => window.__aiDemo.state().requests.find((r) => r.id === i)?.status === 'error', id, 60000));
    const req = (await state(page)).requests.find((r) => r.id === id);
    const BAD = 'イラストをきれいに描けませんでした。もう一度リクエストしてください';
    check('(l) 失敗の文は bad-picture の文', req?.error === BAD, req?.error);
    check('(l) 画面に bad-picture の文が出る', await until(page, (t) => document.body.innerText.includes(t), BAD, 5000));
    const gates = await page.evaluate(() => window.__aiDemo.gates.map((g) => ({ verdict: g.verdict, used: g.used, attempt: g.attempt })));
    check('(l) 1 枚ごとに 1 回だけ描き直す（どれも 2 回目まで・どれも使わない）', gates.length > 0 && gates.every((g) => g.verdict === 'broken' && !g.used && g.attempt <= 2) && gates.some((g) => g.attempt === 2), JSON.stringify(gates));
    check('(l) こわれた絵は、ルームのイラストに入らない', (await page.evaluate(() => window.__aiDemo.store.assets.value.length)) === 0);
    await page.close();
  }
}

await withServer(PORT, async (base) => {
  const { browser, newPage, errors } = await launch();
  try {
    const host = await newPage();
    await host.goto(`${base}/demo/ai.html?as=${HOST}`);
    await until(host, () => location.hash.startsWith('#r=') && window.__aiDemo && window.__aiDemo.state().isHost);
    const hash = await host.evaluate(() => location.hash);
    check('進行役のページが開いて、部屋ができる', /^#r=[a-z0-9]{20}$/.test(hash), hash);
    check('鍵がないあいだは「鍵がない」', (await state(host)).helper === 'needs-keys');

    await host.fill('[data-k=anthropicKey]', 'mock');
    await host.fill('[data-k=openaiKey]', 'mock');
    await host.click('[data-act=save]');
    check('鍵を入れると待っている', await until(host, () => window.__aiDemo.state().helper === 'ready', null, 5000));
    await host.click('[data-act=selftest]');
    check('つながるか確かめる: 両方つながる', await until(host, () => document.querySelectorAll('.ok').length === 2, null, 8000));
    const keyType = await host.evaluate(() => [...document.querySelectorAll('input[data-k$=Key]')].map((i) => i.type));
    check('鍵の欄は伏せ字', keyType.length === 2 && keyType.every((t) => t === 'password'));

    const member = await host.context().newPage();
    member.on('pageerror', (e) => errors.push(`pageerror(member): ${e.message}`));
    member.on('console', (m) => m.type() === 'error' && errors.push(`console(member): ${m.text()}`));
    await member.goto(`${base}/demo/ai.html?as=${MEMBER}${hash}`);
    check('メンバーのページから、受けつけ中が見える', await until(member, () => window.__aiDemo && window.__aiDemo.state().helperAlive, null, 10000));
    check('メンバーのページには鍵の欄がない', (await member.locator('[data-k=anthropicKey]').count()) === 0);

    // ───── 見た目 ─────
    const look = await ask(member, 'もっとあったかい感じにして', 'theme');
    check('見た目: メンバーの画面で working → done', await until(member, (i) => window.__aiDemo.state().requests.find((r) => r.id === i)?.status === 'done', look, 20000));
    const lookCards = await cardsOf(member, look);
    check('見た目: 案が 3 つ', lookCards?.length === 3 && lookCards.every((c) => c.kind === 'theme'), JSON.stringify(lookCards?.map((c) => c.kind)));
    check('見た目: 進行役の画面にも同じ案', JSON.stringify(await cardsOf(host, look)) === JSON.stringify(lookCards));
    check('見た目: カードが描かれる', (await member.locator(`[data-req="${look}"] [data-card=theme]`).count()) === 3);

    // ───── 絵 ─────
    const art = await ask(member, 'まぐろの絵がほしい', 'participant:A');
    const sawNote = await until(member, (i) => /描いています（\d\/3）/.test(window.__aiDemo.state().requests.find((r) => r.id === i)?.note ?? ''), art, 20000);
    check('絵: 「描いています（n/3）」がメンバーに見える', sawNote);
    check('絵: done', await until(member, (i) => window.__aiDemo.state().requests.find((r) => r.id === i)?.status === 'done', art, 30000));
    const artCards = await cardsOf(member, art);
    check('絵: 絵のカードが 3 つ', artCards?.length === 3 && artCards.every((c) => c.kind === 'image'));
    const assets = (await state(member)).assets;
    check('絵: 素材だなに入っている（どのたのみごとか付き）', artCards?.every((c) => assets.some((a) => a.id === c.assetId && a.reqId === art)));
    const tr = await transparentCorners(member, artCards[0].assetId);
    check('絵: 背景が透明', tr.clear > tr.w * tr.h * 0.1 && tr.solid > 100, JSON.stringify(tr));
    check('絵: 明るい紙と紺の両方で見本が出る', (await member.locator(`[data-req="${art}"] [data-card=image] img`).count()) === 6);

    // ───── その絵を直す ─────
    const edit = await ask(member, '線をもっと太くして', 'participant:A', artCards[0].assetId);
    check('直す: done', await until(member, (i) => window.__aiDemo.state().requests.find((r) => r.id === i)?.status === 'done', edit, 30000));
    check('直す: 絵が 3 つ', (await cardsOf(member, edit))?.filter((c) => c.kind === 'image').length === 3);

    // ───── おまかせ ─────
    const omakase = await ask(member, '', 'theme');
    check('おまかせ: done', await until(member, (i) => window.__aiDemo.state().requests.find((r) => r.id === i)?.status === 'done', omakase, 20000));
    check('おまかせ: 案が 3 つ（理由つき）', (await cardsOf(member, omakase))?.every((c) => c.kind === 'theme' && c.hint));

    // ───── 進行役のページを、途中で読みこみ直す ─────
    const mid = await ask(member, 'えびとたまごもほしい', 'sticker');
    check('読みこみ直し: まず working になる', await until(member, (i) => window.__aiDemo.state().requests.find((r) => r.id === i)?.status === 'working', mid, 10000));
    await host.reload();
    await until(host, () => window.__aiDemo && window.__aiDemo.state().isHost, null, 10000);
    check(
      '読みこみ直し: たのみごとは done か error で終わる（止まったままにならない）',
      await until(member, (i) => ['done', 'error'].includes(window.__aiDemo.state().requests.find((r) => r.id === i)?.status), mid, 40000),
      String(await statusOf(member, mid)),
    );
    check('読みこみ直し: 受けつけがもどる', await until(member, () => window.__aiDemo.state().helperAlive, null, 15000));
    const after = await ask(member, 'もう少し落ち着かせて', 'theme');
    check('読みこみ直しのあとも受けつける', await until(member, (i) => window.__aiDemo.state().requests.find((r) => r.id === i)?.status === 'done', after, 20000));

    // ───── 画面のことば ─────
    for (const [name, page] of [
      ['進行役', host],
      ['メンバー', member],
    ]) {
      const text = await page.evaluate(() => document.body.innerText);
      check(`${name}: 画面に「AI」「生成」も型番も出ない`, !/AI|生成|claude|gpt|astra|opus/.test(text), text.match(/AI|生成|claude|gpt|astra|opus/)?.[0]);
    }
    const all = (await state(member)).requests;
    check('どのたのみごとも、終わっている', all.every((r) => r.status === 'done' || r.status === 'error'), JSON.stringify(all.map((r) => r.status)));
    await spyScenario(base, newPage);
    await kinariScenario(base, newPage);
    await sampleScenario(base, newPage);
    await gateScenario(base, newPage);
    check('ページのエラー・コンソールのエラーが 0 件', errors.length === 0, errors.join('\n'));
  } finally {
    await browser.close();
  }
});

done();
