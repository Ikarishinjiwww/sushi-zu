/**
 * 「ならべる」「ふんいき」「さわって変える」「ことばでたのむ」を、本物のブラウザで確かめる。
 *   node e2e/look.e2e.mjs
 *
 * 単機の部屋（同じブラウザの 2 つのページ: 進行役 と 組員）。ことばのたのみごとは練習用の役（鍵に mock）。
 * どの場面も: ページのエラー 0、console.error 0、1280×600 で文字が切れていない。
 * 最後に 1093×520 でもう一度ひととおり見る。写真は shots/look/ に置く。
 */
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, check, done, withServer } from './lib.mjs';

const PORT = 5189;
const OUT = new URL('../shots/look/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(OUT)) if (f.endsWith('.png')) rmSync(OUT + f);

const PC = { width: 1280, height: 600 };
const SMALL = { width: 1093, height: 520 };
const UID = { host: 'hostlook0000000a', mem: 'memblook0000000b' };

const browser = await chromium.launch();
const errors = [];
const watch = (page, label) => {
  page.on('pageerror', (e) => errors.push(`${label}: pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${label}: console: ${m.text()}`);
  });
  return page;
};

async function until(page, fn, arg = null, timeout = 10000) {
  try {
    await page.waitForFunction(fn, arg, { timeout, polling: 100 });
    return true;
  } catch {
    return false;
  }
}

let shotN = 0;
const shot = async (page, name) => {
  shotN += 1;
  const w = page.viewportSize()?.width ?? 0;
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}${String(shotN).padStart(2, '0')}-${name}-${w}.png` });
};

/** 場面ごとに: エラーが増えていないか */
let errMark = 0;
function noNewErrors(name) {
  const fresh = errors.slice(errMark);
  errMark = errors.length;
  check(`${name}: エラーが出ていない`, fresh.length === 0, fresh.slice(0, 3).join(' | '));
}

/** パネルとポップオーバーの中で、切れている文字をさがす */
async function clipped(page) {
  return page.evaluate(() => {
    const roots = [...document.querySelectorAll('[data-testid=panel-slot], [data-ui-popover]')];
    const out = [];
    for (const root of roots) {
      const rb = root.getBoundingClientRect();
      for (const el of root.querySelectorAll('*')) {
        const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim());
        if (!own) continue;
        // 読み上げだけの文字（見えない）は数えない
        if (el.closest('.ui-visually-hidden')) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none') continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        // 横に流す列（選択肢の段）と、1 段だけ見せる例の列は、外へはみ出してよい（中の文字は切れてはいけない）
        const scroller = !!el.closest('[class*="tiles"], [class*="examplesRow"]');
        const cut = (cs.overflowX === 'hidden' || cs.textOverflow === 'ellipsis') && el.scrollWidth > el.clientWidth + 1;
        const outside = !scroller && r.right > rb.right + 1 && root.matches('[data-testid=panel-slot]');
        if (cut || outside) out.push(`${el.textContent.trim().slice(0, 24)}${cut ? '（…）' : '（はみ出し）'}`);
      }
    }
    return out;
  });
}
async function noClip(page, name) {
  const c = await clipped(page);
  check(`${name}: 文字が切れていない`, c.length === 0, c.slice(0, 4).join(' / '));
}

async function join(page, name, sushi) {
  await page.waitForSelector('[data-testid=join]', { timeout: 15000 });
  await page.fill('[data-testid=join-name]', name);
  await page.click(`[data-testid=join] [role=radio][aria-label="${sushi}"]`);
  await page.click('[data-testid=join-submit]');
  await page.waitForSelector('[data-testid=room-pc]', { timeout: 15000 });
}

const design = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__app.store.design.value)));
const stageVar = (page, v) => page.evaluate((name) => document.querySelector('[data-testid=stage] .poster')?.style.getPropertyValue(name) ?? '', v);
const trying = (page) => page.evaluate(() => window.__app.ctx.trying.value?.label ?? null);
const panelIs = (page, id) => until(page, (p) => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === p, id);

async function setMission(host, id, pages) {
  await host.evaluate((m) => window.__app.store.setMission(m), id);
  for (const p of pages) await panelIs(p, id);
  await sleep(300);
}

async function dismissToasts(page) {
  await page.evaluate(() => {
    for (const t of window.__app.ctx.toasts.value) window.__app.ctx.dismissToast(t.id);
  });
}

/** しあげの確かめの行（自分の画面だけ、しあげのパネルを開いて読む。終わったら前のパネルにもどす） */
async function checkRows(page) {
  const prev = await page.evaluate(() => window.__app.ctx.panel.value);
  await page.evaluate(() => (window.__app.ctx.panel.value = 'shiage'));
  await until(page, () => !!document.querySelector('[data-testid=checks] [data-check=bodySize]'));
  await until(page, () => ![...document.querySelectorAll('[data-testid=checks] [data-check]')].some((e) => e.getAttribute('data-state') === 'wait'), null, 8000);
  // はみ出しの行は、ならべるの答え（道があるか）を待ってから文を出す
  await sleep(1200);
  const rows = await page.evaluate(() =>
    Object.fromEntries([...document.querySelectorAll('[data-testid=checks] [data-check]')].map((e) => [e.getAttribute('data-check'), { state: e.getAttribute('data-state'), text: e.innerText.replace(/\s+/g, ' ') }])),
  );
  await page.evaluate((p) => (window.__app.ctx.panel.value = p), prev);
  await sleep(300);
  return rows;
}

/** 画面のポスターの測りもの（書体が読めて、落ち着いたもの） */
async function settledMetrics(page) {
  await until(page, () => window.__app.ctx.metrics.value?.fontsReady === true, null, 20000);
  let last = null;
  for (let i = 0; i < 30; i += 1) {
    await sleep(200);
    const o = await page.evaluate(() => JSON.stringify(window.__app.ctx.metrics.value && { o: window.__app.ctx.metrics.value.overflowY, b: window.__app.ctx.metrics.value.minBodyMm, t: window.__app.ctx.metrics.value.minTextMm }));
    if (o === last) break;
    last = o;
  }
  return page.evaluate(() => window.__app.ctx.metrics.value);
}

/** 舞台の倍率（自動で収めた見え方） */
const stageScale = (page) => page.evaluate(() => Number(document.querySelector('[data-testid=stage] [data-editor-stage]')?.dataset.scale ?? 0));
/** 倍率が want の ±1% に落ち着くまで待つ。落ち着いた倍率を返す */
async function scaleNear(page, want, timeout = 4000) {
  const t0 = Date.now();
  let s = await stageScale(page);
  while (Date.now() - t0 < timeout) {
    if (Math.abs(s - want) <= want * 0.01) return s;
    await sleep(150);
    s = await stageScale(page);
  }
  return s;
}

/** 「紙におさめる」の答えが出るまで待つ（ready = 〔紙におさめる〕、none = 道をえらぶ） */
const planState = (page, timeout = 20000) =>
  until(page, () => ['ready', 'none', 'failed'].includes(document.querySelector('[data-testid=narabe-fit]')?.getAttribute('data-plan') ?? ''), null, timeout).then(() =>
    page.evaluate(() => document.querySelector('[data-testid=narabe-fit]')?.getAttribute('data-plan') ?? null),
  );

async function resetLook(host, pages) {
  await host.evaluate(async () => {
    const { THEMES } = await import('/src/presets/themes.ts');
    window.__app.store.applyLook({ theme: THEMES[0], typeScale: 1, figureMaxScale: 1.3 }, 'しろくろ');
  });
  for (const p of pages) {
    await p.evaluate(() => window.__app.ctx.stopTrying());
    await until(p, () => window.__app.store.design.value.theme.id === 'shirokuro');
    await dismissToasts(p);
  }
}

await withServer(PORT, async (base) => {
  const ctx = await browser.newContext({ viewport: PC, locale: 'ja-JP' });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const host = watch(await ctx.newPage(), 'host');
  const mem = watch(await ctx.newPage(), 'member');

  // ═════ 部屋 ═════
  console.log('部屋を作る');
  await host.goto(`${base}/?as=${UID.host}`);
  await host.click('[data-testid=create-solo]');
  await join(host, 'あお', 'まぐろ');
  const hash = await host.evaluate(() => location.hash);
  await mem.goto(`${base}/?as=${UID.mem}${hash}`);
  await join(mem, 'みどり', 'えび');
  check('ふたりが部屋に入る', await until(host, () => window.__app.store.members.value.length === 2));
  const editorReal = await until(mem, () => document.querySelector('[data-testid=stage] [data-editor]')?.getAttribute('data-editor') === 'editor', null, 8000);
  const probeReal = await until(mem, () => !!window.__app.ctx.probe.value, null, 5000);
  console.log(`  編集の舞台: ${editorReal ? '本物' : '代わり'} / 測る係: ${probeReal ? 'あり' : 'なし'}`);

  // 進行役: ことばのたのみごとを、練習用の役で受けつける
  await host.click('[data-testid=host-entry]');
  await host.waitForSelector('[data-testid=key-reader]');
  await host.fill('[data-testid=key-reader]', 'mock');
  await host.fill('[data-testid=key-painter]', 'mock');
  const remember = host.locator('[data-testid=host-helper] button', { hasText: '鍵を覚える' });
  if (await remember.count()) await remember.click();
  const sw = host.locator('[data-testid=helper-switch]');
  if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
  check('進行役が受けつけはじめる', await until(mem, () => window.__app.store.helperAlive.value, null, 12000));
  await host.keyboard.press('Escape');
  await until(host, () => !document.querySelector('[data-testid=host-drawer]'));
  noNewErrors('部屋');

  // ═════ ならべる ═════
  console.log('ならべる');
  await setMission(host, 'narabe', [host, mem]);
  await dismissToasts(mem);
  check('ならべる: 舞台が ならべる の道具になる', (await mem.evaluate(() => window.__app.ctx.tool.value)) === 'layout');
  check('ならべる: おさまりの目もりが出る', await until(mem, () => !!document.querySelector('[data-testid=panel-narabe] [data-testid=fit-meter]')));
  check('ならべる: ならべ方のカードが 2 つ', (await mem.locator('[data-testid=preset-card]').count()) === 2);
  if (probeReal) check('ならべる: カードに このポスターの小さな絵', await until(mem, () => document.querySelectorAll('[data-testid=preset-card] img').length === 2, null, 20000));
  await shot(mem, 'narabe');
  await noClip(mem, 'ならべる');

  // 票
  await mem.click('[data-preset=tate-zu-chuo] [data-testid=preset-vote]');
  // 開いた直後の よこ の倍率（F-1: たて → よこ のあとも、これと同じに収まること）
  await settledMetrics(mem);
  await sleep(600);
  const landscapeScale = await stageScale(mem);
  console.log(`  開いた直後の よこ の倍率: ${landscapeScale}`);
  check('ならべる: 票が、ほかの人のカードにすしで出る', await until(host, () => !!document.querySelector('[data-preset=tate-zu-chuo] [data-testid=preset-voters] [role=img][aria-label*="みどり"]')));

  // たてをためす（おさまる大きさをさがしてから）
  await mem.click('[data-preset=tate-zu-chuo] button[aria-label="たて・図をまんなかにをためす"]');
  check('ならべる: たてをためす → 自分の紙だけ たてになる', await until(mem, () => document.querySelector('[data-testid=stage] .poster')?.getAttribute('data-orientation') === 'portrait', null, 15000));
  check('ならべる: ためし中の帯にならべ方の名前', ((await trying(mem)) ?? '').includes('たて・図をまんなかに'));
  await until(mem, () => !(window.__app.ctx.trying.value?.label ?? '').includes('はかっている'), null, 15000);
  const tryLabel = (await trying(mem)) ?? '';
  console.log(`  ためし中: ${tryLabel}`);
  check('ほかの人の紙は よこのまま', (await host.evaluate(() => document.querySelector('[data-testid=stage] .poster')?.getAttribute('data-orientation'))) === 'landscape');
  await shot(mem, 'narabe-trying-portrait');
  const trialScale = await mem.evaluate(() => window.__app.ctx.trying.value?.patch.type?.scale ?? null);
  await mem.click('[data-testid=try-bar] >> text=みんなに当てる');
  check('ならべる: 当てると、みんなの紙が たてになる', await until(host, () => document.querySelector('[data-testid=stage] .poster')?.getAttribute('data-orientation') === 'portrait'));
  const dPortrait = await design(host);
  check('ならべる: 当てた文字の大きさは、ためしたときのもの（おさまる大きさ）', dPortrait.type.scale === trialScale, `${dPortrait.type.scale} / ${trialScale}`);
  if (/はみ出す/.test(tryLabel)) {
    check('ならべる: おさまらないときは、目もりが cm で言う', await until(mem, () => /はみ出している/.test(document.querySelector('[data-testid=fit-meter]')?.textContent ?? '')));
  }
  await shot(mem, 'narabe-portrait-applied');

  // もどす
  await host.evaluate(() => window.__app.store.undo());
  check('ならべる: もどすと よこにもどる', await until(mem, () => document.querySelector('[data-testid=stage] .poster')?.getAttribute('data-orientation') === 'landscape'));
  {
    // F-1: たて（はみ出していた）→ よこ。古いたてのはみ出しで小さく収まったまま残らない
    const s = await scaleNear(mem, landscapeScale);
    check('見え方: たて → よこ のあと、倍率が開いた直後の よこ と同じ（±1%）', Math.abs(s - landscapeScale) <= landscapeScale * 0.01, `${s} / ${landscapeScale}`);
  }
  await dismissToasts(host);
  await dismissToasts(mem);
  noNewErrors('ならべる: たて・よこ');

  // ── 字が読める大きさ（何もさわっていない よこ・標準）
  {
    const m0 = await settledMetrics(mem);
    console.log(`  よこ・標準: 本文 ${m0.minBodyMm}mm・小さい字 ${m0.minTextMm}mm（${m0.minTextAt}）・はみ出し ${m0.overflowY}px`);
    const rows = await checkRows(mem);
    check('しあげ: 何もさわらない よこ・標準で「字が読める大きさ」が ok', rows.bodySize?.state === 'ok', JSON.stringify(rows.bodySize));
    check('しあげ: ok の文は 本文といちばん小さい字の両方を言う', /本文 [\d.]+mm・いちばん小さい字 [\d.]+mm/.test(rows.bodySize?.text ?? ''), rows.bodySize?.text);
    await shot(mem, 'shiage-read-ok');
  }

  /** 〔紙におさめる〕を 1 回だけ押して、おさまるのを見る。押した回数を返す */
  const pressFitOnce = async (name) => {
    const st = await planState(mem);
    check(`${name}: 〔紙におさめる〕が出る`, st === 'ready', String(st));
    const changes = await mem.evaluate(() => document.querySelector('[data-testid=fit-plan-changes]')?.innerText.replace(/\s+/g, ' ') ?? '');
    console.log(`  ${name}: 変わるもの「${changes}」`);
    check(`${name}: 何が変わるかを書く`, /→/.test(changes), changes);
    const hist = await mem.evaluate(() => window.__app.store.history.value.length);
    const themeIdBefore = await mem.evaluate(() => window.__app.store.design.value.theme.id);
    const btn = mem.locator('[data-testid=fit-meter] button', { hasText: '紙におさめる' });
    await btn.click();
    const ok = await until(mem, () => (window.__app.ctx.metrics.value?.overflowY ?? 1) <= 0 && window.__app.ctx.metrics.value.fontsReady, null, 10000);
    check(`${name}: 1 回でおさまる`, ok, String(await mem.evaluate(() => window.__app.ctx.metrics.value?.overflowY)));
    check(`${name}: 履歴は 1 件だけ増える`, (await mem.evaluate(() => window.__app.store.history.value.length)) === hist + 1 || hist >= 20);
    {
      // 履歴の文は「紙におさめた」（ふんいきを変えたことにしない）。ふんいきの id も変わらない
      const top = await mem.evaluate(() => { const h = window.__app.store.history.value[0]; return h && { kind: h.kind, label: h.label }; });
      check(`${name}: 履歴は kind size・「紙におさめた」`, top?.kind === 'size' && top?.label === '紙におさめた', JSON.stringify(top));
      check(`${name}: ふんいきの id は変わらない`, (await mem.evaluate(() => window.__app.store.design.value.theme.id)) === themeIdBefore);
      const told = await until(host, () => /が 紙におさめた/.test(document.querySelector('[data-testid=toasts]')?.textContent ?? ''), null, 5000);
      check(`${name}: ほかの人には「〇〇が 紙におさめた」と出る`, told);
      check(`${name}: 「ふんいきを「紙におさめた」」とは出ない`, !(await host.evaluate(() => /ふんいきを「紙におさめた」/.test(document.body.innerText))));
    }
    const m = await settledMetrics(mem);
    check(`${name}: 画面のポスターでも、おさまったまま`, m.overflowY <= 0, String(m.overflowY));
    const rows = await checkRows(mem);
    check(`${name}: しあげの「紙におさまっている」が ok`, rows.fits?.state === 'ok', JSON.stringify(rows.fits));
    check(`${name}: しあげの「字が読める大きさ」が ok`, rows.bodySize?.state === 'ok', JSON.stringify(rows.bodySize));
  };
  /** もどす 1 回で、前の形に返る */
  const undoOnce = async (name, before) => {
    await mem.evaluate(() => window.__app.store.undo());
    const ok = await until(mem, (b) => {
      const d = window.__app.store.design.value;
      const { stickers, slots, ...rest } = d;
      void stickers;
      void slots;
      return JSON.stringify(rest) === b;
    }, before, 6000);
    check(`${name}: 「もどす」1 回で前の形に返る`, ok);
  };
  const shape = (page) => page.evaluate(() => {
    const { stickers, slots, ...rest } = window.__app.store.design.value;
    void stickers;
    void slots;
    return JSON.stringify(rest);
  });

  // ── 文字を 1.15 にして はみ出させる → 〔紙におさめる〕1 回
  await host.evaluate(() => {
    const s = window.__app.store;
    s.setTypeScale(1.15);
    s.patchTheme({ density: 1.1 });
    s.setFigureMaxScale(1.3);
  });
  check('ならべる: 大きくすると はみ出したと言う', await until(mem, () => (window.__app.ctx.metrics.value?.overflowY ?? 0) > 0 && /はみ出している/.test(document.querySelector('[data-testid=fit-meter]')?.textContent ?? ''), null, 15000));
  await dismissToasts(mem);
  await planState(mem);
  await shot(mem, 'narabe-overflow-plan');
  let shapeBefore = await shape(mem);
  await pressFitOnce('よこ 1.15');
  {
    // F-1: はみ出して小さく収まった見え方が、〔紙におさめる〕でおさまったら もとの大きさにもどる
    const s = await scaleNear(mem, landscapeScale);
    check('見え方: たて → よこ → 〔紙におさめる〕のあと、倍率が開いた直後の よこ と同じ（±1%）', Math.abs(s - landscapeScale) <= landscapeScale * 0.01, `${s} / ${landscapeScale}`);
  }
  await shot(mem, 'narabe-fixed-once');
  await undoOnce('よこ 1.15', shapeBefore);

  // ── たて（目もりだけでは おさまらない）→ 正直な文と、結果つきの道 → 1 つ選ぶ
  await host.evaluate(async () => {
    const { LAYOUT_PRESETS } = await import('/src/presets/layouts.ts');
    const s = window.__app.store;
    s.applyPreset(LAYOUT_PRESETS[1]);
    s.patchTheme({ density: 1.04 });
    s.setFigureMaxScale(1.3);
  });
  await until(mem, () => (window.__app.ctx.metrics.value?.overflowY ?? 0) > 0, null, 10000);
  await dismissToasts(mem);
  {
    const st = await planState(mem);
    check('たて: 目もりだけでは おさまらないと分かる', st === 'none', String(st));
    const head = await mem.evaluate(() => document.querySelector('[data-testid=fit-plan-options]')?.innerText ?? '');
    console.log(`  たて: ${head.replace(/\s+/g, ' ')}`);
    check('たて: 正直な文（目もりを端まで使っても、あと … cm）', /目もりを端まで使っても、あと [\d.]+cm 入りきらない|目もりだけでおさめると/.test(head), head);
    const opts = await mem.$$eval('[data-testid=fit-option]', (els) => els.map((e) => ({ id: e.getAttribute('data-option'), fits: e.getAttribute('data-fits'), dis: e.getAttribute('aria-disabled'), text: e.innerText.replace(/\s+/g, ' ') })));
    check('たて: 道に結果が付いている', opts.length >= 2 && opts.every((o) => /おさまる|あと [\d.]+cm/.test(o.text)), JSON.stringify(opts));
    check('たて: おさまらない道は押せない見た目', opts.filter((o) => o.fits === '0').every((o) => o.dis === 'true'));
    await shot(mem, 'narabe-portrait-options');
    shapeBefore = await shape(mem);
    const pick = opts.find((o) => o.fits === '1') ?? null;
    check('たて: おさまる道がある', !!pick, JSON.stringify(opts));
    if (pick) {
      await mem.click(`[data-testid=fit-option][data-option=${pick.id}]`);
      check(`たて: 〔${pick.text}〕を選ぶと 1 回でおさまる`, await until(mem, () => (window.__app.ctx.metrics.value?.overflowY ?? 1) <= 0, null, 10000));
      const rows = await checkRows(mem);
      check('たて: 選んだあと、しあげの「紙におさまっている」が ok', rows.fits?.state === 'ok', JSON.stringify(rows.fits));
      check('たて: しあげの「字が読める大きさ」が、道の結果と食いちがわない', pick.text.includes('になる') ? rows.bodySize?.state === 'warn' : rows.bodySize?.state === 'ok', JSON.stringify(rows.bodySize));
      await shot(mem, 'narabe-portrait-picked');
      await undoOnce('たて', shapeBefore);
    }
  }
  await host.evaluate(async () => {
    const { LAYOUT_PRESETS } = await import('/src/presets/layouts.ts');
    window.__app.store.applyPreset(LAYOUT_PRESETS[0]);
    window.__app.store.patchTheme({ density: 1 });
  });
  await until(mem, () => document.querySelector('[data-testid=stage] .poster')?.getAttribute('data-orientation') === 'landscape');
  await until(mem, () => (window.__app.ctx.metrics.value?.overflowY ?? 1) <= 0, null, 10000);

  // ── すしの呼び名にして はみ出させる → 〔紙におさめる〕1 回
  await host.evaluate(() => {
    const s = window.__app.store;
    s.setTypeScale(1.1);
  });
  await until(mem, () => window.__app.store.design.value.type.scale === 1.1);
  await settledMetrics(mem);
  await host.evaluate(() => window.__app.store.setFlag('participantNames', 'sushi'));
  const sushiOver = await until(mem, () => (window.__app.ctx.metrics.value?.overflowY ?? 0) > 0, null, 10000);
  if (!sushiOver) {
    // すしの名前だけでは はみ出さないときは、文字を 1 段大きくして作る
    await host.evaluate(() => window.__app.store.setTypeScale(1.15));
    await until(mem, () => (window.__app.ctx.metrics.value?.overflowY ?? 0) > 0, null, 10000);
  }
  await dismissToasts(mem);
  shapeBefore = await shape(mem);
  await pressFitOnce('すしの名前');
  await undoOnce('すしの名前', shapeBefore);
  await host.evaluate(() => {
    const s = window.__app.store;
    s.setFlag('participantNames', 'letter');
    s.setTypeScale(1);
  });
  await until(mem, () => (window.__app.ctx.metrics.value?.overflowY ?? 1) <= 0, null, 10000);
  await shot(mem, 'narabe-fixed');
  noNewErrors('ならべる: はみ出し');

  // こまかく: 文字の大きさ・すき間・図・シールの欄
  const d0 = await design(host);
  await mem.locator('button[aria-label="文字の大きさを小さく"]').click();
  check('ならべる: 文字の大きさが ほかの人にもそろう', await until(host, (v) => Math.abs(window.__app.store.design.value.type.scale - v) < 1e-6, Math.round((d0.type.scale - 0.05) * 100) / 100));
  const dens = d0.theme.density;
  const densBtn = dens < 1.1 - 1e-6 ? 'すき間を大きく' : 'すき間を小さく';
  await mem.locator(`button[aria-label="${densBtn}"]`).click();
  check('ならべる: すき間が ほかの人にもそろう', await until(host, (v) => Math.abs(window.__app.store.design.value.theme.density - v) > 1e-6, dens));
  const fig = (await design(host)).figure.maxScale;
  // 図が紙の幅で決まっているときは、いまの大きさが上限（押せるほうを押す）
  const figDown = mem.locator('button[aria-label="図の大きさを小さく"]');
  const figUp = mem.locator('button[aria-label="図の大きさを大きく"]');
  const figBtn = (await figDown.isEnabled()) ? figDown : (await figUp.isEnabled()) ? figUp : null;
  if (figBtn) {
    await figBtn.click();
    check('ならべる: 図の大きさが ほかの人にもそろう', await until(host, (v) => Math.abs(window.__app.store.design.value.figure.maxScale - v) > 1e-6, fig));
  } else console.log(`  （図の大きさは、いま押せない: 上限 ${fig}・見えている ${await mem.evaluate(() => window.__app.ctx.metrics.value?.figureScale)}）`);
  const anata = (await design(host)).flags.anata;
  await mem.click('[data-testid=anata-switch]');
  check('ならべる: シールの欄の出し入れが ほかの人にもそろう', await until(host, (v) => window.__app.store.design.value.flags.anata === !v, anata));
  await mem.evaluate(() => window.__app.store.setTypeScale(0.85));
  check('ならべる: いちばん小さいと、そっと知らせる', await until(mem, () => !!document.querySelector('[data-testid=type-floor]')));
  await shot(mem, 'narabe-fine');
  if (probeReal) {
    check('ならべる: 余っていて、たしかめて おさまるなら「文字を1段大きく」', await until(mem, () => (document.querySelector('[data-testid=fit-meter] button')?.textContent ?? '').includes('文字を1段大きく'), null, 15000));
    await shot(mem, 'narabe-room');
    await mem.click('[data-testid=fit-meter] button');
    check('ならべる: 押すと 1 段大きくなる', await until(host, () => Math.abs(window.__app.store.design.value.type.scale - 0.9) < 1e-6));
  }

  // さいしょのならべ方にもどす
  await host.evaluate(() => {
    const s = window.__app.store;
    const l = JSON.parse(JSON.stringify(s.design.value.layout));
    const main = l.children.find((c) => c.id === 'main');
    main.weights = [1200, 2000, 900];
    s.setLayout(l);
  });
  check('ならべる: ならべ方を変えると「もどす」が押せる', await until(mem, () => document.querySelector('[data-testid=reset-layout]')?.disabled === false));
  await mem.click('[data-testid=reset-layout]');
  check('ならべる: さいしょのならべ方にもどる（みんな）', await until(host, () => JSON.stringify(window.__app.store.design.value.layout.children.find((c) => c.id === 'main')?.weights) === JSON.stringify([880, 2380, 880])));
  check('ならべる: もどしたあとは押せない', await until(mem, () => document.querySelector('[data-testid=reset-layout]')?.disabled === true));
  await host.evaluate(() => {
    const s = window.__app.store;
    s.setTypeScale(1);
    s.patchTheme({ density: 1 });
    s.setFigureMaxScale(1.3);
    s.setFlag('anata', true);
  });
  await dismissToasts(mem);
  await dismissToasts(host);
  noNewErrors('ならべる: こまかく');

  // 鍵がかかると、見るだけ
  await host.evaluate(() => window.__app.store.setLocked(true));
  check('ならべる: 鍵がかかると、見るだけと 1 行で言う', await until(mem, () => !!document.querySelector('[data-testid=narabe-readonly]')));
  check('ならべる: 鍵がかかると、こまかくは押せない', await mem.evaluate(() => document.querySelector('button[aria-label="文字の大きさを大きく"]')?.disabled === true && document.querySelector('[data-testid=anata-switch]')?.disabled === true));
  await shot(mem, 'narabe-locked');
  await host.evaluate(() => window.__app.store.setLocked(false));
  await until(mem, () => !document.querySelector('[data-testid=narabe-readonly]'));
  noNewErrors('ならべる: 鍵');

  // ═════ ふんいき: えらぶ ═════
  console.log('ふんいき: えらぶ');
  await setMission(host, 'funiki', [host, mem]);
  await dismissToasts(mem);
  await dismissToasts(host);
  check('ふんいき: 11 のふんいき', (await mem.locator('[data-testid=theme-choice]').count()) === 11);
  check('ふんいき: いまのものに印', await until(mem, () => document.querySelector('[data-theme=shirokuro]')?.getAttribute('data-applied') === 'true'));
  check('ふんいき: こい紙には ひとこと', (await mem.locator('[data-theme=yatai]').textContent()).includes('こい色の紙'));
  if (probeReal) {
    check('ふんいき: 見えているカードに このポスターの小さな絵', await until(mem, () => document.querySelectorAll('[data-testid=theme-choice] img').length >= 2, null, 25000));
    const inFlight = await mem.evaluate(async () => {
      let max = 0;
      const mod = await import('/src/app/ask/preview.tsx');
      const el = document.querySelector('[data-testid=panel-slot] aside > [tabindex="-1"]');
      for (let i = 0; i < 12; i += 1) {
        el.scrollTop += 160;
        await new Promise((r) => setTimeout(r, 120));
        max = Math.max(max, mod.thumbsInFlight());
      }
      el.scrollTop = 0;
      return max;
    });
    check('ふんいき: 小さな絵は、同時に 2 枚まで', inFlight <= 2, String(inFlight));
  }
  await shot(mem, 'funiki-gallery');
  await noClip(mem, 'ふんいき: えらぶ');
  {
    const vis = await mem.evaluate(() => {
      const sc = document.querySelector('[data-testid=panel-funiki] > [tabindex="-1"]').getBoundingClientRect();
      const cards = [...document.querySelectorAll('[data-testid=theme-choice]')].map((e) => e.getBoundingClientRect());
      return { whole: cards.filter((r) => r.top >= sc.top - 0.5 && r.bottom <= sc.bottom + 0.5).length, peek: cards.some((r) => r.top < sc.bottom - 6 && r.bottom > sc.bottom) };
    });
    check('ふんいき（1280×600）: カードが 2 段（4 枚）そっくり見えて、3 段目がのぞく', vis.whole >= 4 && vis.peek, JSON.stringify(vis));
    const likeSize = await mem.evaluate(() => {
      const b = document.querySelector('[data-theme=kaiten] button[aria-label*="いいね"]').getBoundingClientRect();
      return Math.min(b.width, b.height);
    });
    check('ふんいき: 小さい形でも いいねは押せる大きさ（44px）', likeSize >= 43.5, String(likeSize));
  }

  // ためしの帯の「まえ」「つぎ」で、ならびの前・次をためす
  await mem.click('[data-theme=noren] button[aria-label="のれんをためす"]');
  check('ふんいき: ためすと 帯に「つぎ」', await until(mem, () => !!window.__app.ctx.trying.value?.step?.next && (window.__app.ctx.trying.value?.step?.at ?? '') === '2 / 11', null, 15000), JSON.stringify(await mem.evaluate(() => window.__app.ctx.trying.value?.step?.at ?? null)));
  const stepBtn = mem.locator('[data-testid=try-next]');
  if (await stepBtn.count()) {
    await stepBtn.click();
    check('ふんいき: 〔›〕で つぎのふんいきを ためす', await until(mem, () => (window.__app.ctx.trying.value?.label ?? '').includes('かいてんずし'), null, 15000), (await trying(mem)) ?? '');
    await mem.keyboard.press('ArrowLeft');
    check('ふんいき: ← で 前のふんいきに もどる', await until(mem, () => (window.__app.ctx.trying.value?.label ?? '').includes('のれん'), null, 15000), (await trying(mem)) ?? '');
  } else {
    // 帯の〔‹〕〔›〕は外枠の担当が描く。まだ無ければ、渡した step を直に呼んで確かめる
    await mem.evaluate(() => window.__app.ctx.trying.value?.step?.next?.());
    check('ふんいき: step.next で つぎのふんいきを ためす', await until(mem, () => (window.__app.ctx.trying.value?.label ?? '').includes('かいてんずし'), null, 15000));
  }
  await shot(mem, 'funiki-step');
  await mem.evaluate(() => window.__app.ctx.stopTrying());
  await until(mem, () => !window.__app.ctx.trying.value);

  await mem.click('[data-theme=noren] button[aria-label="のれんをためす"]');
  check('ふんいき: ためすと自分の紙だけ変わる', await until(mem, () => document.querySelector('[data-testid=stage] .poster')?.style.getPropertyValue('--paper') === '#f6f1e4', null, 15000));
  await sleep(500);
  check('ふんいき: ほかの人の紙は変わらない', (await stageVar(host, '--paper')) === '#ffffff');
  await shot(mem, 'funiki-trying');
  await mem.click('[data-testid=try-bar] >> text=みんなに当てる');
  check('ふんいき: 当てると みんなの紙が変わる', await until(host, () => document.querySelector('[data-testid=stage] .poster')?.style.getPropertyValue('--paper') === '#f6f1e4'));
  check('ふんいき: 履歴に「ふんいきを「のれん」に変えた」', await until(host, () => (window.__app.store.history.value[0]?.label ?? '').includes('のれん')));
  await shot(host, 'funiki-applied-toast');
  check('ふんいき: いまのもの の印が移る', await until(host, () => document.querySelector('[data-theme=noren]')?.getAttribute('data-applied') === 'true'));
  await host.evaluate(() => window.__app.store.undo());
  check('ふんいき: もどすと、みんなもとにもどる', await until(mem, () => document.querySelector('[data-testid=stage] .poster')?.style.getPropertyValue('--paper') === '#ffffff'));
  await dismissToasts(host);
  await dismissToasts(mem);

  // いいね
  await mem.click('[data-theme=kaiten] button[aria-pressed][aria-label*="いいね"]');
  check('ふんいき: いいねが ほかの人にそろう', await until(host, () => /（1）/.test(document.querySelector('[data-theme=kaiten] button[aria-label*="いいね"]')?.getAttribute('aria-label') ?? '')));
  await mem.click('[data-theme=kaiten] button[aria-pressed][aria-label*="いいね"]');
  check('ふんいき: いいねを取り消せる', await until(host, () => /（0）/.test(document.querySelector('[data-theme=kaiten] button[aria-label*="いいね"]')?.getAttribute('aria-label') ?? '')));

  // おさまるように文字を小さくする
  if (probeReal) {
    await host.evaluate(() => window.__app.store.setTypeScale(1.15));
    await until(mem, () => window.__app.store.design.value.type.scale === 1.15);
    await mem.click('[data-theme=ehon] button[aria-label="えほんをためす"]');
    check('ふんいき: おさまる大きさで ためす', await until(mem, () => /段小さく/.test(window.__app.ctx.trying.value?.label ?? ''), null, 20000), (await trying(mem)) ?? '');
    await shot(mem, 'funiki-autofit-trying');
    await mem.click('[data-testid=try-bar] >> text=みんなに当てる');
    const dz = await design(host);
    check('ふんいき: 文字の大きさも いっしょに当たる（履歴 1 件）', dz.type.scale < 1.15 && dz.theme.id === 'ehon', `${dz.type.scale} ${dz.theme.id}`);
    check('ふんいき: 当てたあと、紙におさまっている', await until(mem, () => (window.__app.ctx.metrics.value?.overflowY ?? 1) <= 0, null, 8000));
    await shot(mem, 'funiki-autofit-applied');
  }
  await resetLook(host, [host, mem]);
  noNewErrors('ふんいき: えらぶ');

  // ═════ ふんいき: さわって変える ═════
  console.log('ふんいき: さわって変える');
  await mem.click('[data-testid=panel-funiki] [role=radio]:has-text("さわって変える")');
  check('さわって: 舞台が 部分を指さす道具になる', await until(mem, () => window.__app.ctx.tool.value === 'style'));
  await shot(mem, 'touch-invite');

  /** 舞台の上の部分を、ポインターでさわる（本物の舞台のとき） */
  const tapPart = async (pick) => {
    const pt = await mem.evaluate((which) => {
      const stage = document.querySelector('[data-testid=stage]').getBoundingClientRect();
      const els = [...document.querySelectorAll(`[data-testid=stage] .poster [data-part="${which.part}"]`)]
        .map((e) => ({ e, r: e.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 4 && r.height > 4 && r.left > stage.left + 4 && r.right < stage.right - 4 && r.top > stage.top + 4 && r.bottom < stage.bottom - 70);
      if (els.length === 0) return null;
      const key = { left: (x) => x.r.left, right: (x) => -x.r.right, top: (x) => x.r.top, bottom: (x) => -x.r.bottom }[which.edge];
      els.sort((a, b) => key(a) - key(b));
      for (const { r } of els) {
        // カードは中に語りなどが入っているので、ふちの近くをさわる
        const x = which.part === 'card' ? r.left + 5 : r.left + Math.min(r.width / 2, 30);
        const y = which.part === 'card' ? r.top + 5 : r.top + r.height / 2;
        const hit = document.elementFromPoint(x, y);
        if (hit && document.querySelector('[data-testid=stage] [data-editor]')?.contains(hit)) return { x, y, rect: { x: r.left, y: r.top, w: r.width, h: r.height } };
      }
      return null;
    }, pick);
    if (!pt) return null;
    await mem.mouse.click(pt.x, pt.y);
    return pt;
  };
  const popInside = () =>
    mem.evaluate(() => {
      const pop = document.querySelector('[data-testid=part-popover]');
      const stage = document.querySelector('[data-testid=stage]');
      if (!pop || !stage) return { ok: false, why: 'ない' };
      const p = pop.getBoundingClientRect();
      const s = stage.getBoundingClientRect();
      const ok = p.left >= s.left - 1 && p.right <= s.right + 1 && p.top >= s.top - 1 && p.bottom <= s.bottom + 1;
      return { ok, why: `${Math.round(p.left)},${Math.round(p.top)},${Math.round(p.right)},${Math.round(p.bottom)} in ${Math.round(s.left)},${Math.round(s.top)},${Math.round(s.right)},${Math.round(s.bottom)}`, p: { x: p.left, y: p.top, w: p.width, h: p.height } };
    });
  const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  if (editorReal) {
    for (const [part, edge] of [
      ['heading', 'left'],
      ['heading', 'right'],
      ['title', 'top'],
      ['body', 'bottom'],
      ['card', 'left'],
    ]) {
      await mem.evaluate(() => (window.__app.ctx.pickedPart.value = null));
      await sleep(250);
      const pt = await tapPart({ part, edge });
      if (!pt) {
        check(`さわって: ${part}（${edge}）を さわれる`, false, '見つからない');
        continue;
      }
      const ok = await until(mem, (p) => window.__app.ctx.pickedPart.value?.part === p && !!document.querySelector('[data-testid=part-popover]'), part, 4000);
      check(`さわって: ${part}（${edge}のもの）をさわると、その選択肢が出る`, ok, String(await mem.evaluate(() => window.__app.ctx.pickedPart.value?.part)));
      await sleep(350);
      const inside = await popInside();
      check(`さわって: ${part}（${edge}）のポップオーバーは舞台の中`, inside.ok, inside.why);
      if (inside.p && part !== 'card') check(`さわって: ${part}（${edge}）のポップオーバーは、その部分にかぶらない`, !overlaps(inside.p, pt.rect), JSON.stringify(pt.rect));
      await shot(mem, `touch-${part}-${edge}`);
    }
  }
  // 名前から選ぶ（舞台が無くても動く）
  await mem.evaluate(() => (window.__app.ctx.pickedPart.value = null));
  await sleep(200);
  await mem.click('[data-testid=part-chips] button:has-text("見出し")');
  check('さわって: 名前で 見出し を選べる', await until(mem, () => window.__app.ctx.pickedPart.value?.part === 'heading' && !!document.querySelector('[data-testid=part-popover]')));
  await sleep(350);
  check('さわって: ポップオーバーは舞台の中', (await popInside()).ok);
  // 舞台を動かしても、ついていく（ホイールで紙を動かす）
  const before = await popInside();
  const elBefore = await mem.evaluate(() => window.__app.ctx.pickedPart.value?.clientRect.y ?? 0);
  await mem.mouse.move(820, 300);
  await mem.mouse.wheel(0, 90);
  await sleep(700);
  const after = await popInside();
  check('さわって: 紙を動かすと、ポップオーバーがついていく', !!before.p && !!after.p && Math.abs(before.p.y - after.p.y) > 20 && after.ok, `${before.why} → ${after.why}`);
  await shot(mem, 'touch-follow-pan');
  await mem.mouse.wheel(0, -90);
  await sleep(500);
  void elBefore;
  check('さわって: ことばの欄に「見出し について」', (await mem.locator('[data-testid=part-popover] [data-testid=ask-compact]').textContent()).includes('見出し について'));
  check('さわって: 外側へ たどれる', (await mem.locator('[data-testid=part-outer]').textContent()).includes('紙と色'));
  await noClip(mem, 'さわって: 見出し');
  await shot(mem, 'touch-heading');

  // 見出しの飾り → 下書き → 当てる
  await mem.click('[data-testid=part-popover] [data-row=heading] button[title="下線"]');
  check('さわって: 選ぶと 下書きを ためし中', await until(mem, () => window.__app.ctx.trying.value?.label === 'ふんいきを少し変える'));
  check('さわって: 選んだものに印が付く', await until(mem, () => document.querySelector('[data-testid=part-popover] [data-row=heading] button[title="下線"]')?.getAttribute('aria-pressed') === 'true'));
  check('さわって: ほかの人の紙は まだ変わらない', (await design(host)).theme.heading === 'plain');
  // 読めない色を選ぶと直る
  await mem.click('[data-testid=part-popover] [role=tab]:has-text("色")');
  await mem.click('[data-testid=part-popover] [data-role=accent]').catch(() => undefined);
  await mem.click('[data-testid=part-popover] [data-row=colors] button[aria-label="目立つ色をだいだいに"]');
  check('さわって: 読めない色は直して「読みやすい色に直した」', await until(mem, () => (document.querySelector('[data-testid=part-note]')?.textContent ?? '').includes('読みやすい色に直した'), null, 3000));
  await shot(mem, 'touch-corrected');
  // 読める色は そのまま
  await mem.click('[data-testid=part-popover] [data-row=colors] button[aria-label^="目立つ色を"][aria-label$="あかに"] >> nth=0');
  check('さわって: 読める色は そのまま入る', await until(mem, () => window.__app.ctx.trying.value?.patch.theme?.palette.accent !== '#000000'));
  // Esc で閉じても 下書きは残る
  await mem.keyboard.press('Escape');
  check('さわって: Esc で閉じる', await until(mem, () => !document.querySelector('[data-testid=part-popover]')));
  check('さわって: 閉じても 下書きは残る', (await trying(mem)) === 'ふんいきを少し変える' && (await mem.locator('[data-testid=draft-note]').count()) === 1);
  await shot(mem, 'touch-draft');
  await mem.click('[data-testid=try-bar] >> text=みんなに当てる');
  check('さわって: 当てると、ほかの人の紙にも出る', await until(host, () => window.__app.store.design.value.theme.heading === 'underline'));
  const dt = await design(host);
  check('さわって: 名前に「＋」が付く', dt.theme.id === 'custom' && dt.theme.name === 'しろくろ＋', `${dt.theme.id} ${dt.theme.name}`);
  check('さわって: 履歴に残る', await until(host, () => (window.__app.store.history.value[0]?.label ?? '').includes('しろくろ＋')));
  // 本文の大きさ（下書きに文字の大きさ）
  await mem.click('[data-testid=part-chips] button:has-text("本文")');
  await until(mem, () => !!document.querySelector('[data-testid=part-popover] [data-row=size]'));
  await mem.click('[data-testid=part-popover] button[aria-label="本文の大きさを小さく"]');
  check('さわって: 本文の大きさも ためせる', await until(mem, () => window.__app.ctx.trying.value?.patch.type?.scale === 0.95));
  await mem.click('[data-testid=try-bar] >> text=やめる');
  check('さわって: やめると 下書きは消える', await until(mem, () => !window.__app.ctx.trying.value && !document.querySelector('[data-testid=draft-note]')));
  // 紙と色: こい紙を選ぶと 文字の色も合わせる
  await mem.click('[data-testid=part-chips] button:has-text("紙と色")');
  await until(mem, () => !!document.querySelector('[data-testid=part-popover] [data-row=paper-color]'));
  await mem.click('[data-testid=part-popover] [data-row=paper-color] button >> nth=-2');
  check('さわって: こい紙では、文字の色も読める色に', await until(mem, () => (document.querySelector('[data-testid=part-note]')?.textContent ?? '').includes('文字の色も'), null, 3000));
  await shot(mem, 'touch-paper-dark');
  await mem.keyboard.press('Escape');
  await mem.evaluate(() => window.__app.ctx.stopTrying());
  await resetLook(host, [host, mem]);
  await mem.click('[data-testid=panel-funiki] [role=radio]:has-text("えらぶ")');
  noNewErrors('さわって変える');

  // ═════ ことばでたのむ ═════
  console.log('ことばでたのむ');
  const reqs = (page) => page.evaluate(() => window.__app.store.requests.value.map((r) => ({ id: r.id, text: r.text, status: r.status, about: r.about ?? null })));
  const lastReqId = async (page) => (await reqs(page))[0]?.id;
  check('たのむ: はじめは 欄だけ（例のことばは出さない。カードを広く見せる）', (await mem.locator('[data-testid=panel-funiki] [data-testid=ask-examples]').count()) === 0);
  check('たのむ: 説明の 1 行は 欄の中のうすい字', ((await mem.getAttribute('[data-testid=panel-funiki] [data-testid=ask] input', 'placeholder')) ?? '').includes('案が 3 つ'));
  await mem.click('[data-testid=panel-funiki] [data-testid=ask] input');
  check('たのむ: 書く欄に入ると 例のことばが出る', await until(mem, () => document.querySelectorAll('[data-testid=ask-examples] button').length === 6));
  check('たのむ: 例のことばは 1 段だけ（場所を取らない）', await mem.evaluate(() => document.querySelector('[data-testid=ask-examples]').getBoundingClientRect().height <= 46));
  await shot(mem, 'ask-empty');
  await mem.fill('[data-testid=panel-funiki] [data-testid=ask] input', 'あったかい感じ');
  await mem.keyboard.press('Enter');
  check('たのむ: 動いているあいだ ひとことが出る', await until(mem, () => !!document.querySelector('[data-testid=ask-working]'), null, 5000));
  await shot(mem, 'ask-working');
  check('たのむ: 3 つの案が出る', await until(mem, () => document.querySelectorAll('[data-testid=ask-request]:first-child [data-testid=ask-theme-card]').length === 3, null, 30000));
  const hints = await mem.$$eval('[data-testid=ask-request]:first-child [data-testid=ask-theme-card]', (els) => els.map((e) => e.textContent));
  check('たのむ: 案には 理由のひとこと', hints.every((t) => t.length > 6), hints.join(' / '));
  check('たのむ: ほかの人にも 同じ案が出る', await until(host, () => document.querySelectorAll('[data-testid=ask-request]:first-child [data-testid=ask-theme-card]').length === 3, null, 8000));
  await shot(mem, 'ask-done');
  await noClip(mem, 'たのむ: 案');
  await mem.click('[data-testid=ask-request]:first-child [data-testid=ask-theme-card] >> nth=0 >> button[aria-pressed]');
  check('たのむ: 案を押すと ためせる', await until(mem, () => /ふんいき「/.test(window.__app.ctx.trying.value?.label ?? '') && !/はかっている/.test(window.__app.ctx.trying.value?.label ?? ''), null, 15000));
  const expectPaper = await mem.evaluate(() => window.__app.ctx.trying.value.patch.theme.palette.paper);
  await mem.click('[data-testid=try-bar] >> text=みんなに当てる');
  check('たのむ: 当てると みんなの紙が変わる', await until(host, (p) => window.__app.store.design.value.theme.palette.paper === p, expectPaper));
  await dismissToasts(mem);
  await dismissToasts(host);
  // いいね
  await mem.click('[data-testid=ask-request]:first-child [data-testid=ask-theme-card] >> nth=1 >> button[aria-label*="いいね"]');
  check('たのむ: 案へのいいねが そろう', await until(host, () => /（1）/.test(document.querySelector('[data-testid=ask-request]:first-child [data-testid=ask-theme-card]:nth-child(2) button[aria-label*="いいね"]')?.getAttribute('aria-label') ?? '')));

  // 引きもどして続きをたのむ
  const firstId = await lastReqId(mem);
  await mem.locator('[data-testid=ask-request]:first-child [data-testid=ask-theme-card] >> nth=0').dragTo(mem.locator('[data-testid=panel-funiki] [data-testid=ask]'));
  check('たのむ: 引きもどすと「〜について」の札が付く', await until(mem, () => /この案 について/.test(document.querySelector('[data-testid=panel-funiki] [data-testid=ask]')?.textContent ?? ''), null, 4000));
  check('たのむ: どの案について かが、一覧で分かる', (await mem.locator('[data-testid=ask-theme-card][class*=optAbout]').count()) === 1);
  await shot(mem, 'ask-dragged');
  await mem.fill('[data-testid=panel-funiki] [data-testid=ask] input', 'もう少しあかるく');
  await mem.keyboard.press('Enter');
  await until(mem, (f) => window.__app.store.requests.value[0]?.id !== f, firstId);
  const follow = (await reqs(mem))[0];
  check('たのむ: 続きのたのみごとに、引きもどした案が添えられる', follow?.about?.card?.reqId === firstId && follow?.about?.card?.index === 0, JSON.stringify(follow?.about));
  check('たのむ: 送ると札は外れる', await until(mem, () => !/について/.test(document.querySelector('[data-testid=panel-funiki] [data-testid=ask]')?.textContent ?? '')));
  await until(mem, () => window.__app.store.requests.value[0]?.status === 'done', null, 30000);

  // おまかせ
  await mem.click('[data-testid=panel-funiki] [data-testid=ask] button[aria-label="おまかせでたのむ"]');
  await sleep(300);
  const omakase = (await reqs(mem))[0];
  check('たのむ: 何も書かずに送ると おまかせ', omakase?.text === '', JSON.stringify(omakase));
  check('たのむ: おまかせでも 理由つきの案が 3 つ', await until(mem, () => document.querySelectorAll('[data-testid=ask-request]:first-child [data-testid=ask-theme-card]').length === 3, null, 30000));
  check('たのむ: おまかせ と出る', (await mem.locator('[data-testid=ask-request] >> nth=0').textContent()).includes('おまかせ'));

  // できないこと → やさしく ほかのやり方
  await mem.fill('[data-testid=panel-funiki] [data-testid=ask] input', '文字を書きかえて');
  await mem.keyboard.press('Enter');
  check('たのむ: できないことは、やさしく ほかのやり方を出す', await until(mem, () => !!document.querySelector('[data-testid=ask-request]:first-child [data-testid=ask-refused]'), null, 30000));
  const refusedText = await mem.locator('[data-testid=ask-request] >> nth=0').textContent();
  check('たのむ: 「できない」でとめず、選べるカードがある', refusedText.includes('かわりに') && (await mem.locator('[data-testid=ask-request] >> nth=0 >> [data-testid=ask-choice-card]').count()) >= 1, refusedText);
  check('たのむ: エラーの見た目ではない', (await mem.locator('[data-testid=ask-request] >> nth=0 >> [data-testid=ask-error]').count()) === 0);
  await shot(mem, 'ask-refused');
  // 選ぶと そのことばで たのみ直す
  const beforeChoice = await lastReqId(mem);
  await mem.click('[data-testid=ask-request] >> nth=0 >> [data-testid=ask-choice-card] >> nth=0');
  check('たのむ: 読みとりの案を押すと、たのみ直す', await until(mem, (b) => window.__app.store.requests.value[0]?.id !== b && !!window.__app.store.requests.value[0]?.follow, beforeChoice));
  await until(mem, () => window.__app.store.requests.value[0]?.status === 'done', null, 30000);
  check('たのむ: 古いものは 1 行にたたむ', (await mem.locator('[data-testid=ask-line]').count()) >= 1);
  check('たのむ: 開いているのは 5 件まで', (await mem.locator('[data-testid=ask-request]').count()) <= 5);
  await shot(mem, 'ask-history');
  noNewErrors('ことばでたのむ');

  // さわって変える から たのむ（部分について）
  await mem.click('[data-testid=panel-funiki] [role=radio]:has-text("さわって変える")');
  await mem.click('[data-testid=part-chips] button:has-text("語り")');
  await until(mem, () => !!document.querySelector('[data-testid=part-popover] [data-testid=ask-compact] input'));
  await mem.fill('[data-testid=part-popover] [data-testid=ask-compact] input', '目立たせて');
  await mem.keyboard.press('Enter');
  await sleep(300);
  const partReq = (await reqs(mem))[0];
  check('たのむ: 部分のポップオーバーから送ると、その部分について', partReq?.about?.part === 'voice' && partReq.text === '目立たせて', JSON.stringify(partReq));
  await shot(mem, 'touch-ask');
  await until(mem, () => window.__app.store.requests.value[0]?.status === 'done', null, 30000);
  await mem.keyboard.press('Escape');
  await mem.click('[data-testid=panel-funiki] [role=radio]:has-text("えらぶ")');

  // 読みこみ直しても、案は届く
  await mem.fill('[data-testid=panel-funiki] [data-testid=ask] input', 'かっこよく');
  await mem.keyboard.press('Enter');
  await sleep(200);
  const midId = await lastReqId(mem);
  await mem.reload();
  await mem.waitForSelector('[data-testid=room-pc]', { timeout: 15000 });
  await panelIs(mem, 'funiki');
  check('たのむ: 読みこみ直しても、たのみごとが出ている', await until(mem, (id) => !!document.querySelector(`[data-testid=ask-request][data-req="${id}"]`), midId, 8000));
  check('たのむ: 読みこみ直しても、案が届く', await until(mem, (id) => document.querySelectorAll(`[data-testid=ask-request][data-req="${id}"] [data-testid=ask-theme-card]`).length === 3, midId, 30000));
  await shot(mem, 'ask-after-reload');
  noNewErrors('ことばでたのむ: 読みこみ直し');

  // 受けつけをやめると、欄が わけを言う
  await host.click('[data-testid=host-entry]');
  await host.waitForSelector('[data-testid=helper-switch]');
  await host.click('[data-testid=helper-switch]');
  await host.keyboard.press('Escape');
  check('たのむ: 進行役が止めると、欄が わけを言う', await until(mem, () => (document.querySelector('[data-testid=ask-off]')?.textContent ?? '').includes('進行役の画面が開いていると使える'), null, 12000));
  await shot(mem, 'ask-off');
  await noClip(mem, 'たのむ: 止まっている');
  noNewErrors('ことばでたのむ: 止める');

  // ═════ 1093×520 ═════
  console.log('1093×520');
  await mem.setViewportSize(SMALL);
  await sleep(500);
  await shot(mem, 'small-funiki');
  await noClip(mem, '小さい画面: ふんいき');
  await mem.click('[data-testid=panel-funiki] [role=radio]:has-text("さわって変える")');
  await mem.click('[data-testid=part-chips] button:has-text("題目")');
  await until(mem, () => !!document.querySelector('[data-testid=part-popover]'));
  await sleep(400);
  check('小さい画面: ポップオーバーは舞台の中', (await popInside()).ok, (await popInside()).why);
  await shot(mem, 'small-touch-title');
  await noClip(mem, '小さい画面: 題目');
  await mem.keyboard.press('Escape');
  await setMission(host, 'narabe', [host, mem]);
  await dismissToasts(mem);
  await shot(mem, 'small-narabe');
  await noClip(mem, '小さい画面: ならべる');
  noNewErrors('小さい画面');

  // ═════ 5 つのパネル × 2 つの画面: 見出しは 96px 以内、主役のものはスクロールしなくても見える ═════
  const MAIN = {
    daimoku: '[data-testid=vote-card]',
    narabe: '[data-testid=preset-card]',
    funiki: '[data-testid=theme-choice]',
    sushi: '[data-testid=lane]',
    shiage: '[data-testid=checks] > li',
  };
  for (const vp of [PC, SMALL]) {
    await mem.setViewportSize(vp);
    for (const id of ['daimoku', 'narabe', 'funiki', 'sushi', 'shiage']) {
      await mem.evaluate((p) => (window.__app.ctx.panel.value = p), id);
      await until(mem, (p) => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === p, id);
      await sleep(700);
      await dismissToasts(mem);
      const r = await mem.evaluate((sel) => {
        const slot = document.querySelector('[data-testid=panel-slot]');
        const aside = slot.querySelector('aside');
        const head = aside.firstElementChild;
        const peek = head.querySelector(':scope > div:last-child');
        const sc = aside.querySelector(':scope > [tabindex="-1"]').getBoundingClientRect();
        const kids = [...head.children].filter((c) => c !== peek || c.tagName === 'H2' || c.tagName === 'P');
        // 見出し = ミッション・題・説明（peek は数えない）
        const top = head.getBoundingClientRect().top;
        const goal = head.querySelector('p');
        const headH = (goal ? goal.getBoundingClientRect().bottom : head.querySelector('h2').getBoundingClientRect().bottom) - top + 8;
        void kids;
        const els = [...slot.querySelectorAll(sel)].map((e) => e.getBoundingClientRect()).filter((b) => b.height > 0);
        const whole = els.filter((b) => b.top >= sc.top - 0.5 && b.bottom <= sc.bottom + 0.5).length;
        return { headH: Math.round(headH), whole, total: els.length };
      }, MAIN[id]);
      console.log(`  ${vp.width}×${vp.height} ${id}: 見出し ${r.headH}px・主役 ${r.whole}/${r.total} がそっくり見える`);
      check(`${vp.width}×${vp.height} ${id}: 見出しが 96px 以内`, r.headH <= 96, String(r.headH));
      await shot(mem, `panel-${id}`);
      await noClip(mem, `${vp.width} ${id}`);
    }
  }
  noNewErrors('5 つのパネル');

  // ═════ 題目の札: 票が 0・2・5 でも、ボタンが札の右からはみ出さない（進行役と組員、2 つの画面） ═════
  console.log('題目の札と票');
  {
    const extra = [];
    for (const [i, sushi] of ['たまご', 'いくら', 'いか'].entries()) {
      const p = watch(await ctx.newPage(), `voter${i}`);
      await p.setViewportSize(PC);
      await p.goto(`${base}/?as=votelook000000${i}0${hash}`);
      await join(p, `ひと${i + 1}`, sushi);
      extra.push(p);
    }
    await until(host, () => window.__app.store.members.value.length >= 5, null, 15000);
    await setMission(host, 'daimoku', [host, mem, ...extra]);
    const variant = await host.evaluate(() => window.__app.ctx.packs.pack.value.blocks.title.variants[1].id);
    const overflowing = (page) =>
      page.evaluate(() => {
        const out = [];
        document.querySelectorAll('[data-testid=vote-card]').forEach((card, i) => {
          const c = card.getBoundingClientRect();
          card.querySelectorAll('button').forEach((b) => {
            const r = b.getBoundingClientRect();
            if (r.width === 0) return;
            if (r.right > c.right + 0.5 || r.left < c.left - 0.5) out.push(`札${i + 1}: ${b.textContent.trim()} が ${Math.round(r.right - c.right)}px はみ出す`);
            if (r.height < 43.5 && b.closest('[data-testid=vote-card] > div:last-child')) out.push(`札${i + 1}: ${b.textContent.trim()} の高さ ${Math.round(r.height)}px`);
          });
        });
        const slot = document.querySelector('[data-testid=panel-slot]');
        if (slot && slot.scrollWidth > slot.clientWidth + 1) out.push('パネルが横にはみ出す');
        return out;
      });
    for (const n of [0, 2, 5]) {
      await host.evaluate(() => window.__app.store.clearVotes('title'));
      const voters = [host, mem, ...extra].slice(0, n);
      for (const p of voters) await p.evaluate((v) => window.__app.store.vote('title', v), variant);
      await until(host, (k) => Object.keys(window.__app.store.votes.value.title ?? {}).length === k, n, 8000);
      for (const vp of [PC, SMALL]) {
        for (const [who, p] of [['進行役', host], ['組員', mem]]) {
          await p.setViewportSize(vp);
          await sleep(500);
          await dismissToasts(p);
          const bad = await overflowing(p);
          check(`題目の札（${vp.width}×${vp.height}・${who}・${n} 票）: ボタンが札からはみ出さない・押せる高さ`, bad.length === 0, bad.join(' / '));
          if (who === '進行役' && n === 5) await shot(p, 'panel-daimoku-host-5votes');
        }
      }
    }
    await host.setViewportSize(PC);
    await mem.setViewportSize(PC);
    for (const p of extra) await p.close();
    noNewErrors('題目の札と票');
  }

  await ctx.close();

  // ═════ おそい回線: 書体が 2.5 秒おくれて届く ═════
  // 書体が読めきる前の測りもの（ちがう書体の幅）で答えを出さない。押したあと、画面のポスターがおさまり、しあげも同じことを言う
  console.log('おそい回線（書体が 2.5 秒おくれる）');
  {
    const slow = await browser.newContext({ viewport: PC, locale: 'ja-JP' });
    let delayed = 0;
    await slow.route(/fonts\.(googleapis|gstatic)\.com/, async (r) => {
      delayed += 1;
      await sleep(2500);
      await r.continue().catch(() => undefined);
    });
    const p = watch(await slow.newPage(), 'slow');
    await p.goto(`${base}/?as=slowlook000000c`);
    await p.click('[data-testid=create-solo]');
    await join(p, 'きい', 'たまご');
    await until(p, () => !!window.__app.ctx.probe.value, null, 8000);
    await p.evaluate(() => window.__app.store.setMission('narabe'));
    await panelIs(p, 'narabe');
    await p.evaluate(() => {
      const s = window.__app.store;
      s.setTypeScale(1.15);
      s.patchTheme({ density: 1.1 });
    });
    const st = await planState(p, 40000);
    check('おそい回線: 〔紙におさめる〕が出る', st === 'ready', String(st));
    await p.locator('[data-testid=fit-meter] button', { hasText: '紙におさめる' }).click();
    const m = await settledMetrics(p);
    check('おそい回線: 書体が読めたあと、画面のポスターが おさまっている', !!m && m.fontsReady && m.overflowY <= 0, JSON.stringify(m && { o: m.overflowY, f: m.fontsReady }));
    const rows = await checkRows(p);
    check('おそい回線: しあげの「紙におさまっている」と「字が読める大きさ」が ok', rows.fits?.state === 'ok' && rows.bodySize?.state === 'ok', JSON.stringify(rows));
    console.log(`  おくらせた書体の読みこみ: ${delayed} 件`);
    await shot(p, 'slow-fonts-fixed');
    noNewErrors('おそい回線');
    await slow.close();
  }
});

await browser.close();
if (errors.length) console.log(errors.slice(0, 10).join('\n'));
done();
