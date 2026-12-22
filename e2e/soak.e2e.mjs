/**
 * 長まわし（soak）: 5 人が 40 分、開きっぱなしで使いつづけたときに、重くならないか・ずれないか・たまらないかを見る。
 *   node e2e/soak.e2e.mjs                       本物のデータベース（使い捨ての部屋 zzsoak…）で 40 分
 *   node e2e/soak.e2e.mjs --minutes 3           短く（台本の確かめ）
 *   node e2e/soak.e2e.mjs --local               単機の部屋（同じブラウザの中のページどうし）
 *   node e2e/soak.e2e.mjs --seed 12345          乱数の種を決める（使った種は最初に出す）
 *
 * 5 つの画面: 進行役（1280×720）、メンバー 3 人（1280×600・1093×520・1366×768）、スマホ 1 人（390×844、指）。
 * 読みとり役・描き役は練習用（鍵は mock）。本物のサービスは呼ばない。
 *
 * 1 分ごと: 5 つの画面それぞれで、JS のヒープ（GC のあと）・DOM の要素数・聞いている数・50ms をこえる長い処理の合計、
 *   それに、ふんいきを当ててから画面が変わるまでの時間を測る。
 * 10 分ごと（短い回はもっと短く）: 操作を止めて、5 つの画面のデザインが深く同じかを見る。
 * 終わり: そろっている・ロックとカーソルが残らない・履歴 20 件まで・のこした形 40 件まで・エラー 0 件。
 *   はじめの 10 分とおわりの 10 分の中央値をくらべて、増えつづけていれば「あやしい」と印を付ける（落とさない）。
 * 記録は shots/soak/soak-<日時>.json（git に入らない）。
 *
 * 非公開の設定は、実行するときに firebase.json を読むだけ（どこにも書かない）。
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, check, done, withServer } from './lib.mjs';

// ───────────── 引数 ─────────────

const argv = process.argv.slice(2);
const argOf = (name, def) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : def;
};
const MINUTES = Math.max(1, Number(argOf('--minutes', '40')));
const LOCAL = argv.includes('--local');
const SEED = Number(argOf('--seed', String(Math.floor(Math.random() * 2 ** 31))));
const PORT = Number(process.env.E2E_PORT || argOf('--port', '5199'));
const ROOT = new URL('..', import.meta.url).pathname;
const OUT = `${ROOT}shots/soak/`;
const PRIVATE = process.env.SUSHI_PRIVATE || '/home/claude/sushi-private';
mkdirSync(OUT, { recursive: true });

console.log(`soak: ${MINUTES} 分 / ${LOCAL ? '単機の部屋' : '本物のデータベース'} / 乱数の種 ${SEED}`);

// ───────────── 時間の割りふり（40 分の台本を、短い回にも縮める） ─────────────

const LONG = MINUTES >= 20;
const PLAN = {
  missionEvery: LONG ? 6.5 : MINUTES / 5,
  reloadEvery: Math.min(5, MINUTES / 3),
  offlineEvery: Math.min(7, MINUTES / 2),
  offlineSecs: 10,
  hostReloadAt: LONG ? 15 : MINUTES * 0.45,
  convergeEvery: LONG ? 10 : MINUTES / 3,
  lockWindow: Math.min(3, MINUTES * 0.3),
  /** はじめ・おわりの何分をくらべるか */
  window: LONG ? 10 : Math.max(1, Math.round(MINUTES / 3)),
  photoEvery: LONG ? 3.5 : Math.max(0.8, MINUTES / 3),
};

// ───────────── 乱数（種で決まる） ─────────────

function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(SEED);
const rnd = (a, b) => a + (b - a) * rand();
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const chance = (p) => rand() < p;
function weighted(list) {
  const total = list.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [v, w] of list) {
    r -= w;
    if (r <= 0) return v;
  }
  return list[list.length - 1][0];
}

// ───────────── 小さな道具（class.e2e.mjs と同じやり方） ─────────────

const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch(proxy ? { proxy: { server: proxy, bypass: '127.0.0.1,localhost' } } : {});

async function until(page, fn, arg = null, timeout = 10000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try {
      if (await page.evaluate(fn, arg)) return true;
    } catch {
      /* 読みこみ中・ページの入れかわり */
    }
    await sleep(120);
  }
  return false;
}
async function onAll(clients, fn, arg = null, timeout = 12000) {
  const bad = [];
  await Promise.all(clients.map(async (c) => (!(await until(c.page, fn, arg, timeout)) ? bad.push(c.name) : null)));
  return bad;
}
async function glide(page, from, to, steps = 14) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    await page.mouse.move(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t);
    await sleep(16);
  }
  await sleep(60);
  await page.mouse.up();
}
const centerOf = async (loc) => {
  const b = await loc.boundingBox();
  return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null;
};
/** 指でたたく（CDP の touch）。スマホのページの CDP をそのまま使う */
async function tap(c, selector) {
  const loc = c.page.locator(selector).first();
  await loc.waitFor({ state: 'visible', timeout: 6000 });
  await loc.scrollIntoViewIfNeeded({ timeout: 4000 });
  const p = await centerOf(loc);
  if (!p) throw new Error('見えない');
  const tp = [{ x: Math.round(p.x), y: Math.round(p.y), id: 1, radiusX: 6, radiusY: 6, force: 1 }];
  await c.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp });
  await sleep(40);
  await c.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(80);
}
/** 机の上の紙の写真（JPEG の base64） */
async function makePhoto(page, tilt) {
  return page.evaluate(async (tilt) => {
    const W = 1200;
    const H = 1600;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#4a3828';
    g.fillRect(0, 0, W, H);
    const pw = W * 0.6;
    const ph = pw * 0.72;
    g.save();
    g.translate(W / 2, H / 2);
    g.rotate((tilt * Math.PI) / 180);
    g.fillStyle = '#f4f1ea';
    g.fillRect(-pw / 2, -ph / 2, pw, ph);
    g.strokeStyle = '#26262a';
    g.lineWidth = 7;
    g.lineCap = 'round';
    g.beginPath();
    g.ellipse(0, ph * 0.1, pw * 0.3, ph * 0.17, 0, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.moveTo(-pw * 0.32, 0);
    g.bezierCurveTo(-pw * 0.2, -ph * 0.3, pw * 0.25, -ph * 0.3, pw * 0.34, -ph * 0.04);
    g.stroke();
    g.restore();
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 1) s += String.fromCharCode(buf[i]);
    return btoa(s);
  }, tilt);
}
const median = (xs) => {
  const v = xs.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};
const minutesNow = () => (Date.now() - T0) / 60000;
const stamp = () => `${minutesNow().toFixed(1).padStart(5)}分`;
const log = (s) => console.log(`[${stamp()}] ${s}`);

/** 2 つの値の、ちがう欄の道すじ（10 個まで） */
function diffPaths(a, b, path = '', out = []) {
  if (out.length >= 10) return out;
  if (a === b) return out;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) {
    out.push(`${path || '(全体)'}: ${JSON.stringify(a)?.slice(0, 60)} ≠ ${JSON.stringify(b)?.slice(0, 60)}`);
    return out;
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) diffPaths(a[k], b[k], path ? `${path}.${k}` : k, out);
  return out;
}

// ───────────── エラーを集める（通しの台本と同じ決まり） ─────────────

const errors = [];
const tolerated = [];
const offlineNow = new Set();
const NET = /ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|ERR_NAME_NOT_RESOLVED|WebSocket connection to 'wss:\/\/[^']*firebase(io\.com|database\.app)[^']*' failed|Failed to load resource: net::ERR_|Permissions policy violation: unload is not allowed in this document/;

function watch(c) {
  c.page.on('dialog', (d) => void d.accept().catch(() => undefined));
  c.page.on('pageerror', (e) => errors.push({ at: minutesNow(), who: c.name, text: `pageerror: ${e.message}` }));
  c.page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    if (offlineNow.has(c.name) && NET.test(text)) {
      tolerated.push(`${c.name}: ${text.slice(0, 90)}`);
      return;
    }
    errors.push({ at: minutesNow(), who: c.name, text: `console: ${text}` });
  });
  return c;
}

// ───────────── 部屋に入る ─────────────

const dummy = JSON.parse(readFileSync(`${ROOT}public/packs/dummy.json`, 'utf8'));
const VARIANTS = dummy.blocks.title.variants.map((v) => v.id);
const MISSION_NAMES = { lobby: 'あつまる', daimoku: '題目', narabe: 'ならべる', funiki: 'ふんいき', sushi: 'すしと絵', shiage: 'しあげ' };
const MISSION_NO = { lobby: 1, daimoku: 2, narabe: 3, funiki: 4, sushi: 5, shiage: 6 };

async function join(c, name, sushi) {
  await c.page.waitForSelector('[data-testid=join]', { timeout: 30000 });
  await c.page.fill('[data-testid=join-name]', name);
  await c.page.click(`[data-testid=join] [role=radio][aria-label="${sushi}"]`);
  await c.page.click('[data-testid=join-submit]');
}

async function enableHelperMock(host) {
  await host.page.click('[data-testid=host-entry]');
  await host.page.waitForSelector('[data-testid=key-reader]');
  await host.page.fill('[data-testid=key-reader]', 'mock');
  await host.page.fill('[data-testid=key-painter]', 'mock');
  const remember = host.page.locator('[data-testid=host-helper] button', { hasText: 'キーを保存' });
  if (await remember.count()) await remember.click();
  const sw = host.page.locator('[data-testid=helper-switch]');
  if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
  await host.page.keyboard.press('Escape');
  await until(host.page, () => !document.querySelector('[data-testid=host-drawer]'));
}

/** 長い処理を数える（読みこみ直しても続くように、ページが開くたびに入れる） */
const LONGTASK_INIT = () => {
  window.__soak = { longMs: 0, longN: 0 };
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) {
        window.__soak.longMs += e.duration;
        window.__soak.longN += 1;
      }
    }).observe({ type: 'longtask', buffered: false });
  } catch {
    /* 無いブラウザ */
  }
};

async function setOnline(c, on) {
  if (on) {
    if (!LOCAL) await c.page.context().setOffline(false);
    else await c.page.evaluate(() => window.__app.adapter.hubClient()?.setOnline(true));
    setTimeout(() => offlineNow.delete(c.name), 6000);
  } else {
    offlineNow.add(c.name);
    if (!LOCAL) await c.page.context().setOffline(true);
    else await c.page.evaluate(() => window.__app.adapter.hubClient()?.setOnline(false));
  }
}

// ───────────── 操作（でたらめに、授業に近い重みで） ─────────────

const stats = {}; // 操作の名前 → { ok, skip, fail, lastErr }
function tally(kind, res, err) {
  const s = (stats[kind] ??= { ok: 0, skip: 0, fail: 0, lastErr: '' });
  s[res] += 1;
  if (err) s.lastErr = String(err?.message ?? err).replace(/\s+/g, ' ').slice(0, 300);
}

const T = { timeout: 4000 };
const panelOf = (c) => c.page.evaluate(() => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') ?? null);
const canEdit = (c) => c.page.evaluate(() => window.__app?.store.canEdit.value === true);

/** そのミッションのパネルを開く（進行役は「自分だけ見る」） */
async function openPanel(c, id) {
  if ((await panelOf(c)) === id) return true;
  await c.page.click(`button[aria-label^="${MISSION_NO[id]}. ${MISSION_NAMES[id]}"]`, T);
  if (c.name === 'host') {
    const self = c.page.locator('button', { hasText: '自分だけ開く' });
    if (await self.first().isVisible().catch(() => false)) await self.first().click(T);
  }
  return until(c.page, (p) => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === p, id, 5000);
}

async function tryBarFinish(c, applyP) {
  const has = await c.page.evaluate(() => !!window.__app.ctx.trying.value);
  if (!has) return false;
  await until(c.page, () => !/サイズを確認中/.test(window.__app.ctx.trying.value?.label ?? ''), null, 20000);
  const loc = c.page.locator('[data-testid=try-bar]').getByText(chance(applyP) ? '全員に反映' : 'やめる', { exact: true });
  if (await loc.count()) await loc.first().click(T);
  else await c.page.evaluate(() => window.__app.ctx.stopTrying());
  return true;
}

/** 見えていて、押せるものから 1 つ */
async function pickVisible(c, selector, { enabled = true, inStage = false, onScreen = true, text = null } = {}) {
  const idx = await c.page.evaluate(
    ([sel, en, inStage, onScreen, text]) => {
      const stage = document.querySelector('[data-testid=stage]')?.getBoundingClientRect();
      const out = [];
      [...document.querySelectorAll(sel)].forEach((e, i) => {
        const r = e.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) return;
        if (onScreen && (r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth)) return;
        if (en && e.disabled) return;
        if (text && !new RegExp(text).test(e.textContent ?? '')) return;
        if (inStage && stage) {
          const cx = r.left + Math.min(r.width / 2, 30);
          const cy = r.top + r.height / 2;
          if (cx < stage.left + 6 || cx > stage.right - 6 || cy < stage.top + 50 || cy > stage.bottom - 80) return;
        }
        out.push(i);
      });
      return out;
    },
    [selector, enabled, inStage, onScreen, text],
  );
  if (!idx.length) return null;
  const loc = c.page.locator(selector).nth(pick(idx));
  if (!onScreen) await loc.scrollIntoViewIfNeeded(T);
  return loc;
}

const ASK_WORDS = ['あったかい感じ', 'もう少しあかるく', 'しずかで上品', 'お祭りみたい', 'やさしい紙の色', 'すっきり'];
const PIC_WORDS = ['のれん', 'ゆのみ', 'ちょうちん', 'はし', 'さかな'];

const PC_ACTIONS = {
  async tryTheme(c) {
    if (!(await openPanel(c, 'funiki'))) return 'skip';
    const b = await pickVisible(c, '[data-theme] button[aria-label$="をプレビュー"]', { onScreen: false });
    if (!b) return 'skip';
    await b.click(T);
    await until(c.page, () => !!window.__app.ctx.trying.value && !/サイズを確認中/.test(window.__app.ctx.trying.value.label), null, 20000);
    for (let i = Math.floor(rnd(0, 3)); i > 0; i -= 1) {
      const nx = c.page.locator(chance(0.6) ? '[data-testid=try-next]' : '[data-testid=try-prev]');
      if (!(await nx.count())) break;
      await nx.first().click(T);
      await sleep(300);
      await until(c.page, () => !/サイズを確認中/.test(window.__app.ctx.trying.value?.label ?? ''), null, 20000);
      await sleep(rnd(400, 1500));
    }
    await sleep(rnd(500, 2000));
    await tryBarFinish(c, 0.5);
    return 'ok';
  },
  async partStyle(c) {
    if (!(await openPanel(c, 'funiki'))) return 'skip';
    await c.page.click('[data-testid=panel-funiki] [role=radio]:has-text("部分ごとに調整")', T);
    await until(c.page, () => window.__app.ctx.tool.value === 'style', null, 3000);
    const part = await pickVisible(c, '[data-testid=stage] .poster [data-part]:not([data-part=paper])', { enabled: false, inStage: true });
    let res = 'skip';
    if (part) {
      const bb = await part.boundingBox();
      await c.page.mouse.click(bb.x + Math.min(bb.width / 2, 30), bb.y + bb.height / 2);
      if (await until(c.page, () => !!document.querySelector('[data-testid=part-popover]'), null, 4000)) {
        const opt = await pickVisible(c, '[data-testid=part-popover] [data-row] button');
        if (opt) {
          await opt.click(T);
          await sleep(rnd(300, 1200));
          res = 'ok';
        }
        await c.page.keyboard.press('Escape');
        await tryBarFinish(c, 0.6);
      }
    }
    await c.page.click('[data-testid=panel-funiki] [role=radio]:has-text("一覧から選ぶ")', T).catch(() => undefined);
    return res;
  },
  async divider(c) {
    if (!(await openPanel(c, 'narabe'))) return 'skip';
    const d = await pickVisible(c, '[data-ed-divider]', { enabled: false, inStage: true });
    if (!d) return 'skip';
    const bb = await d.boundingBox();
    const p = { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 };
    const delta = rnd(-50, 50);
    await glide(c.page, p, bb.height > bb.width ? { x: p.x + delta, y: p.y } : { x: p.x, y: p.y + delta }, 10);
    return 'ok';
  },
  async moveBlock(c) {
    if (!(await openPanel(c, 'narabe'))) return 'skip';
    const ids = await c.page.evaluate(() => [...document.querySelectorAll('[data-testid=stage] .poster [data-block]')].map((e) => e.getAttribute('data-block')).filter((b) => b !== 'title'));
    if (ids.length < 2) return 'skip';
    const a = pick(ids);
    const b = pick(ids.filter((x) => x !== a));
    const box = (id) =>
      c.page.evaluate((b) => {
        const r = document.querySelector(`[data-testid=stage] .poster [data-block="${b}"]`)?.getBoundingClientRect();
        return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
      }, id);
    const ra = await box(a);
    const rb = await box(b);
    if (!ra || !rb) return 'skip';
    await glide(c.page, { x: ra.x + ra.w * 0.3, y: ra.y + Math.min(24, ra.h * 0.12) }, { x: rb.x + rb.w / 2, y: rb.y + Math.min(14, rb.h * 0.2) }, 18);
    await sleep(rnd(800, 2500));
    if (chance(0.6)) await c.page.click('[data-testid=reset-layout]', T).catch(() => undefined);
    return 'ok';
  },
  async fit(c) {
    if (!(await openPanel(c, 'narabe'))) return 'skip';
    const b = c.page.locator('[data-testid=fit-meter] button', { hasText: 'はみ出しを自動調整' });
    if (!(await b.count()) || (await b.first().isDisabled())) return 'skip';
    await b.first().click(T);
    return 'ok';
  },
  async stepper(c) {
    if (!(await openPanel(c, 'narabe'))) return 'skip';
    const b = await pickVisible(c, '[data-testid=panel-narabe] button[aria-label$="を大きく"], [data-testid=panel-narabe] button[aria-label$="を小さく"]', { onScreen: false });
    if (!b) {
      const sw = c.page.locator('[data-testid=anata-switch]');
      if (chance(0.3) && (await sw.count())) {
        await sw.click(T);
        return 'ok';
      }
      return 'skip';
    }
    await b.scrollIntoViewIfNeeded(T);
    await b.click(T);
    return 'ok';
  },
  async tryPreset(c) {
    if (!(await openPanel(c, 'narabe'))) return 'skip';
    const b = await pickVisible(c, '[data-preset] button[aria-label$="をプレビュー"]', { onScreen: false });
    if (!b) return 'skip';
    await b.scrollIntoViewIfNeeded(T);
    await b.click(T);
    await sleep(rnd(800, 2500));
    await tryBarFinish(c, 0.3);
    return 'ok';
  },
  async placeFromLane(c) {
    if (!(await openPanel(c, 'sushi'))) return 'skip';
    const n = await c.page.evaluate(() => Object.keys(window.__app.store.design.value.stickers).length);
    if (n >= 12) return PC_ACTIONS.removeSticker(c);
    const item = await pickVisible(c, '[data-testid=lane-strip] [data-asset-id]', { enabled: false, onScreen: false });
    if (!item) return 'skip';
    await item.click(T);
    if (!(await until(c.page, () => !!document.querySelector('[data-testid=asset-menu]'), null, 3000))) return 'skip';
    const place = c.page.locator('[data-testid=menu-place]');
    if (await place.isDisabled()) {
      await c.page.keyboard.press('Escape');
      return 'skip';
    }
    await place.click(T);
    await sleep(300);
    await c.page.evaluate(() => (window.__app.ctx.selectedSticker.value = null));
    return 'ok';
  },
  async moveSticker(c) {
    if (!(await openPanel(c, 'sushi'))) return 'skip';
    const s = await pickVisible(c, '[data-testid=stage] .poster [data-sticker]', { enabled: false, inStage: true });
    if (!s) return 'skip';
    const bb = await s.boundingBox();
    const p = { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 };
    await glide(c.page, p, { x: p.x + rnd(-80, 80), y: p.y + rnd(-60, 60) }, 12);
    await sleep(300);
    const r = rand();
    if (r < 0.35) {
      const h = await pickVisible(c, '[data-ed-handle=se]', { enabled: false });
      if (h) {
        const hb = await h.boundingBox();
        const hp = { x: hb.x + hb.width / 2, y: hb.y + hb.height / 2 };
        await glide(c.page, hp, { x: hp.x + rnd(-30, 40), y: hp.y + rnd(-20, 30) }, 8);
      }
    } else if (r < 0.55) {
      const l = await pickVisible(c, '[data-ed-layer]');
      if (l) await l.click(T);
    }
    await c.page.keyboard.press('Escape');
    await c.page.evaluate(() => (window.__app.ctx.selectedSticker.value = null));
    return 'ok';
  },
  async removeSticker(c) {
    if (!(await openPanel(c, 'sushi'))) return 'skip';
    const s = await pickVisible(c, '[data-testid=stage] .poster [data-sticker]', { enabled: false, inStage: true });
    if (!s) return 'skip';
    const bb = await s.boundingBox();
    await c.page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await sleep(300);
    const rm = await pickVisible(c, '[data-ed-remove]');
    if (!rm) return 'skip';
    await rm.click(T);
    return 'ok';
  },
  async removeAsset(c) {
    if (!(await openPanel(c, 'sushi'))) return 'skip';
    const n = await c.page.evaluate(() => window.__app.store.assets.value.length);
    if (n < 25) return 'skip';
    const item = await pickVisible(c, '[data-testid=lane-strip] [data-asset-id]', { enabled: false, onScreen: false });
    if (!item) return 'skip';
    await item.click(T);
    if (!(await until(c.page, () => !!document.querySelector('[data-testid=asset-menu]'), null, 3000))) return 'skip';
    const rm = c.page.locator('[data-testid=menu-remove]');
    if (await rm.isDisabled()) {
      await c.page.keyboard.press('Escape');
      return 'skip';
    }
    await rm.click(T);
    await c.page.click('[data-testid=remove-confirm]', T);
    return 'ok';
  },
  async vote(c) {
    if (chance(0.5)) {
      if (!(await openPanel(c, 'daimoku'))) return 'skip';
      const b = await pickVisible(c, '[data-variant] button', { onScreen: false, text: '投票する|投票済み' });
      if (!b) return 'skip';
      await b.click(T);
      if (c.name === 'host' && chance(0.25)) {
        const d = await pickVisible(c, '[data-variant] button', { onScreen: false, text: 'これに決定' });
        if (d) await d.click(T);
      }
      return 'ok';
    }
    if (!(await openPanel(c, 'narabe'))) return 'skip';
    const b = await pickVisible(c, '[data-testid=preset-vote]', { onScreen: false });
    if (!b) return 'skip';
    await b.click(T);
    return 'ok';
  },
  async like(c) {
    if (!(await openPanel(c, 'funiki'))) return 'skip';
    const b = await pickVisible(c, '[data-theme] button[aria-label*="いいね"]', { onScreen: false });
    if (!b) return 'skip';
    await b.click(T);
    return 'ok';
  },
  async undo(c) {
    const u = c.page.locator('[data-testid=undo]');
    if (!(await u.count()) || (await u.isDisabled())) return 'skip';
    await u.click(T);
    return 'ok';
  },
  async snapshot(c) {
    if (!(await openPanel(c, 'shiage'))) return 'skip';
    if (chance(0.8)) {
      const name = c.page.locator('[data-testid=snap-name]');
      if (!(await name.count()) || (await name.isDisabled())) return 'skip';
      await name.fill(`案${Math.floor(rnd(1, 99))}`);
      await c.page.click('[data-testid=snap-save]', T);
      return 'ok';
    }
    const r = await pickVisible(c, '[data-testid=snap-restore]', { onScreen: false });
    if (!r) return 'skip';
    await r.click(T);
    await c.page.click('[data-testid=snap-restore-go]', T);
    return 'ok';
  },
  async distance(c) {
    if (!(await openPanel(c, 'shiage'))) return 'skip';
    const r = await pickVisible(c, '[role=radiogroup][aria-label="見る距離"] [role=radio]', { onScreen: false });
    if (!r) return 'skip';
    await r.click(T);
    await sleep(rnd(800, 2000));
    await c.page.click('[role=radiogroup][aria-label="見る距離"] [role=radio]:text-is("全体表示")', T).catch(() => undefined);
    return 'ok';
  },
  async zoom(c) {
    const b = await pickVisible(c, '[data-testid=stage-controls] button[aria-label="拡大"]');
    if (!b) return 'skip';
    await b.click(T);
    await sleep(rnd(500, 1500));
    await c.page.click('[data-testid=stage-controls] button[aria-label="用紙全体を表示"]', T).catch(() => undefined);
    return 'ok';
  },
  async askTheme(c) {
    if (!(await openPanel(c, 'funiki'))) return 'skip';
    const input = c.page.locator('[data-testid=panel-funiki] [data-testid=ask] input');
    if (!(await input.count()) || (await input.isDisabled())) return 'skip';
    if (chance(0.25)) {
      const om = c.page.locator('[data-testid=panel-funiki] [data-testid=ask] button[aria-label="おまかせでリクエスト"]');
      if ((await om.count()) && !(await om.isDisabled())) {
        await om.click(T);
        return 'ok';
      }
    }
    await input.fill(pick(ASK_WORDS));
    await c.page.keyboard.press('Enter');
    return 'ok';
  },
  async tryAskCard(c) {
    if (!(await openPanel(c, 'funiki'))) return 'skip';
    const b = await pickVisible(c, '[data-testid=ask-theme-card] button[aria-pressed]', { onScreen: false });
    if (!b) return 'skip';
    await b.scrollIntoViewIfNeeded(T);
    await b.click(T);
    await sleep(rnd(800, 2000));
    await tryBarFinish(c, 0.5);
    return 'ok';
  },
  async askPicture(c) {
    if (!(await openPanel(c, 'sushi'))) return 'skip';
    const n = await c.page.evaluate(() => window.__app.store.assets.value.length);
    if (n > 55) return 'skip';
    const input = c.page.locator('[data-ask-drop] input');
    if (!(await input.count()) || (await input.first().isDisabled())) return 'skip';
    await input.first().fill(pick(PIC_WORDS));
    await c.page.keyboard.press('Enter');
    return 'ok';
  },
  async placeAskPicture(c) {
    if (!(await openPanel(c, 'sushi'))) return 'skip';
    const n = await c.page.evaluate(() => Object.keys(window.__app.store.design.value.stickers).length);
    if (n >= 12) return 'skip';
    const b = await pickVisible(c, '[data-testid=ask-image-card] button', { onScreen: false });
    if (!b) return 'skip';
    await b.scrollIntoViewIfNeeded(T);
    await b.click(T);
    await sleep(300);
    await c.page.evaluate(() => (window.__app.ctx.selectedSticker.value = null));
    return 'ok';
  },
};

const PC_WEIGHTS = [
  ['tryTheme', 10],
  ['partStyle', 6],
  ['divider', 4],
  ['moveBlock', 3],
  ['fit', 3],
  ['stepper', 5],
  ['tryPreset', 2],
  ['placeFromLane', 5],
  ['moveSticker', 6],
  ['removeSticker', 2],
  ['removeAsset', 2],
  ['vote', 3],
  ['like', 3],
  ['undo', 3],
  ['snapshot', 2],
  ['distance', 1],
  ['zoom', 2],
  ['askTheme', 2],
  ['tryAskCard', 3],
  ['askPicture', 1.5],
  ['placeAskPicture', 2],
];

// スマホ: 票・ためす・見る・絵を撮って送る
let lastPhoto = 0;
const PHONE_ACTIONS = {
  async vote(c) {
    const ok = await c.page.evaluate(() => window.__app?.store.meta.value?.mission === 'daimoku');
    if (!ok) return 'skip';
    await tap(c, chance(0.7) ? '[data-testid=vote-card] button:has-text("投票する")' : '[data-testid=vote-card] button:has-text("投票済み")');
    return 'ok';
  },
  async look(c) {
    await c.page.evaluate((y) => window.scrollTo({ top: y }), Math.floor(rnd(0, 900)));
    await sleep(rnd(500, 1500));
    await c.page.evaluate(() => window.scrollTo({ top: 0 }));
    return 'ok';
  },
  async photo(c) {
    if (minutesNow() - lastPhoto < PLAN.photoEvery) return 'skip';
    const st = await c.page.evaluate(() => ({ n: window.__app.store.assets.value.length, edit: window.__app.store.canEdit.value }));
    if (!st.edit || st.n > 55) return 'skip';
    lastPhoto = minutesNow();
    const b64 = await makePhoto(c.page, rnd(-8, 8));
    await tap(c, '[data-testid=shoot]');
    await c.page.waitForSelector('[data-testid=cutout-camera-input]', { state: 'attached', timeout: 15000 });
    await c.page.setInputFiles('[data-testid=cutout-camera-input]', { name: 'IMG.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') });
    await c.page.waitForSelector('[data-testid=cutout-next]:not([disabled])', { timeout: 20000 });
    await tap(c, '[data-testid=cutout-next]');
    if (!(await until(c.page, () => !!document.querySelector('[data-testid=cutout-name]'), null, 4000))) await tap(c, '[data-testid=cutout-next]');
    await c.page.waitForSelector('[data-testid=cutout-name]', { timeout: 6000 });
    await c.page.fill('[data-testid=cutout-name]', `えの${Math.floor(rnd(1, 99))}`);
    await tap(c, '[data-testid=cutout-submit]');
    await c.page.waitForSelector('[data-testid=cutout-done]', { timeout: 30000 });
    await sleep(800);
    await tap(c, '[data-testid=cutout-finish]');
    return 'ok';
  },
};
const PHONE_WEIGHTS = [
  ['vote', 3],
  ['look', 4],
  ['photo', 3],
];

// ───────────── 予定の出来事（読みこみ直し・回線・ミッション・鍵） ─────────────

async function waitBackIn(c) {
  const ok = await until(c.page, () => !!window.__app?.store.me.value && window.__app.store.phase.value === 'ready' && !!document.querySelector('[data-testid=room-pc], [data-testid=phone-room]'), null, 40000);
  await c.page.evaluate(() => window.__app.store.hideCursor?.()).catch(() => undefined);
  return ok;
}

const EVENTS = {
  async reload(c) {
    log(`${c.name} を読みこみ直す`);
    await c.page.reload({ timeout: 60000 });
    const ok = await waitBackIn(c);
    check(`${stamp()} 読みこみ直した ${c.name} が、同じ人で部屋にもどる`, ok);
    return 'ok';
  },
  async offline(c) {
    log(`${c.name} の回線を ${PLAN.offlineSecs} 秒外す`);
    await setOnline(c, false);
    // 外れているあいだも、その人は手を動かしつづける（ほかの loop が続く）
    await sleep(PLAN.offlineSecs * 1000);
    await setOnline(c, true);
    const ok = await until(c.page, () => window.__app.store.status.value === 'online', null, 40000);
    check(`${stamp()} 回線をもどした ${c.name} が、つながる`, ok);
    return 'ok';
  },
  async nextMission(c) {
    const cur = await c.page.evaluate(() => window.__app.store.meta.value?.mission);
    if (cur && cur !== 'shiage') {
      await c.page.getByRole('button', { name: '次のステップへ' }).click(T);
    } else {
      // しあげのあとは、ならべるにもどって、もう一周（授業の後半で行ったり来たりするように）
      await c.page.click(`button[aria-label^="3. レイアウト"]`, T);
      await c.page.click('[data-testid=move-everyone]', T);
    }
    const now = await c.page.evaluate(() => window.__app.store.meta.value?.mission);
    log(`ミッション ${cur} → ${now}`);
    return 'ok';
  },
  async lock(c) {
    await c.page.evaluate(() => window.__app.store.setLocked(true));
    log('ホストが編集をロックしました');
    return 'ok';
  },
  async unlock(c) {
    await c.page.evaluate(() => window.__app.store.setLocked(false));
    log('進行役が鍵を外した');
    return 'ok';
  },
};

// ───────────── 測る ─────────────

async function measure(c) {
  try {
    await c.cdp.send('Performance.enable').catch(() => undefined);
    await c.cdp.send('HeapProfiler.collectGarbage');
    const { metrics } = await c.cdp.send('Performance.getMetrics');
    const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
    const p = await c.page.evaluate(() => {
      const s = window.__soak ?? { longMs: 0, longN: 0 };
      const out = {
        elements: document.getElementsByTagName('*').length,
        longMs: Math.round(s.longMs),
        longN: s.longN,
        memHeap: performance.memory?.usedJSHeapSize ?? null,
        history: window.__app?.store.history.value.length ?? null,
        snapshots: window.__app?.store.snapshots.value.length ?? null,
        assets: window.__app?.store.assets.value.length ?? null,
        stickers: window.__app ? Object.keys(window.__app.store.design.value.stickers).length : null,
        requests: window.__app?.store.requests.value.length ?? null,
        toasts: document.querySelectorAll('[data-testid=toasts] [role=status]').length,
        panel: document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') ?? (document.querySelector('[data-testid=phone-room]') ? 'phone' : null),
      };
      s.longMs = 0;
      s.longN = 0;
      return out;
    });
    return {
      heapMB: Math.round((m.JSHeapUsedSize / 1e6) * 10) / 10,
      heapTotalMB: Math.round((m.JSHeapTotalSize / 1e6) * 10) / 10,
      nodes: m.Nodes,
      listeners: m.JSEventListeners,
      documents: m.Documents,
      ...p,
    };
  } catch (e) {
    return { error: String(e?.message ?? e).slice(0, 120) };
  }
}

/** ふんいきを 1 つ当てて、当てた人の画面と、ほかの人の画面が変わるまでの時間（ms） */
async function paintTiming(applier, all) {
  const out = { applier: applier.name };
  await Promise.all(
    all.map((c) =>
      c.page
        .evaluate(() => {
          window.__app.ctx.stopTrying();
          const el = () => document.querySelector('[data-testid=stage] .poster, [data-testid=phone-sheet] .poster');
          const before = el()?.getAttribute('style') ?? '';
          window.__soakSeen = null;
          const t0 = performance.now();
          const tick = () => {
            if ((el()?.getAttribute('style') ?? '') !== before) {
              // 変わった次のコマで描かれる
              requestAnimationFrame(() => (window.__soakSeen = Date.now()));
              return;
            }
            if (performance.now() - t0 < 15000) requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        })
        .catch(() => undefined),
    ),
  );
  const tApply = await applier.page.evaluate(async () => {
    const { THEMES } = await import('/src/presets/themes.ts');
    const cur = window.__app.store.design.value.theme.id;
    const opts = THEMES.filter((t) => t.id !== cur);
    const t = opts[Math.floor(Math.random() * opts.length)];
    const at = Date.now();
    window.__app.store.applyTheme(t);
    return at;
  });
  await sleep(300);
  await Promise.all(
    all.map(async (c) => {
      const ok = await until(c.page, () => window.__soakSeen !== null, null, 15000);
      const seen = ok ? await c.page.evaluate(() => window.__soakSeen).catch(() => null) : null;
      out[c.name] = seen ? seen - tApply : null;
    }),
  );
  return out;
}

/** 操作を止めて、5 つの画面がそろっているかを見る */
async function converge(all, label) {
  const read = (c) =>
    c.page.evaluate(() => {
      const s = window.__app.store;
      const j = (x) => JSON.parse(JSON.stringify(x));
      return {
        design: j(s.design.value),
        history: s.history.value.map((h) => h.id),
        snapshots: s.snapshots.value.map((h) => h.id),
        assets: s.assets.value.map((a) => a.id),
        votes: j(s.votes.value),
        likes: j(s.likes.value),
        mission: s.meta.value?.mission,
        locked: s.meta.value?.locked,
        members: s.members.value.map((m) => m.uid).sort(),
        artStyle: j(s.artStyle.value),
        status: s.status.value,
        pending: s.pending.value,
      };
    });
  let states = [];
  const t0 = Date.now();
  let same = false;
  while (Date.now() - t0 < 30000) {
    states = await Promise.all(all.map((c) => read(c).catch((e) => ({ error: String(e) }))));
    const key = (s) => JSON.stringify({ ...s, status: undefined, pending: undefined });
    same = states.every((s) => !s.error && key(s) === key(states[0])) && states.every((s) => s.status === 'online' && s.pending === 0);
    if (same) break;
    await sleep(1000);
  }
  const waited = Math.round((Date.now() - t0) / 1000);
  const diffs = [];
  if (!same) {
    for (let i = 1; i < all.length; i += 1) {
      const d = diffPaths({ ...states[0], status: undefined, pending: undefined }, { ...states[i], status: undefined, pending: undefined });
      if (d.length) diffs.push(`${all[0].name}↔${all[i].name}: ${d.join(' ; ')}`);
    }
    for (const [i, s] of states.entries()) if (s.status !== 'online' || s.pending !== 0) diffs.push(`${all[i].name}: status=${s.status} pending=${s.pending}`);
  }
  check(`${label}: 5 つの画面のデザインと部屋の記録が深く同じ`, same, diffs.slice(0, 6).join('\n      '));
  const s0 = states[0] ?? {};
  return {
    at: Math.round(minutesNow() * 10) / 10,
    label,
    same,
    waitedSecs: waited,
    diffs,
    history: s0.history?.length,
    snapshots: s0.snapshots?.length,
    assets: s0.assets?.length,
    stickers: s0.design ? Object.keys(s0.design.stickers).length : null,
    mission: s0.mission,
  };
}

// ═════════════════════════ 本体 ═════════════════════════

let T0 = Date.now();
let CURRENT_ROOM = '';
const record = {
  seed: SEED,
  minutes: MINUTES,
  mode: LOCAL ? 'local' : 'firebase',
  startedAt: new Date().toISOString(),
  plan: PLAN,
  samples: [],
  paint: [],
  converge: [],
  events: [],
};

async function soak(base) {
  const contexts = [];
  const newCtx = async (extra = {}) => {
    const c = await browser.newContext({ locale: 'ja-JP', ignoreHTTPSErrors: true, ...extra });
    if (!proxy) await c.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    await c.addInitScript(LONGTASK_INIT);
    contexts.push(c);
    return c;
  };
  const shared = LOCAL ? await newCtx({ viewport: { width: 1280, height: 600 } }) : null;
  const uidOf = (s) => `${s}soak`.padEnd(16, '0').slice(0, 16);
  const as = (u) => (LOCAL ? `?as=${u}` : '');

  const SPECS = [
    { name: 'host', kind: 'pc', vp: { width: 1280, height: 720 }, nick: 'あお', sushi: 'まぐろ' },
    { name: 'mitsu', kind: 'pc', vp: { width: 1280, height: 600 }, nick: 'みつ', sushi: 'えび' },
    { name: 'kii', kind: 'pc', vp: { width: 1093, height: 520 }, nick: 'きい', sushi: 'たまご' },
    { name: 'sora', kind: 'pc', vp: { width: 1366, height: 768 }, nick: 'そら', sushi: 'サーモン' },
    { name: 'momo', kind: 'phone', vp: { width: 390, height: 844 }, nick: 'もも', sushi: 'いくら' },
  ];
  const all = [];
  for (const sp of SPECS) {
    let page;
    if (sp.kind === 'phone') {
      if (shared) {
        page = await shared.newPage();
        const cdp = await shared.newCDPSession(page);
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: sp.vp.width, height: sp.vp.height, deviceScaleFactor: 2, mobile: true });
        await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
        await page.setViewportSize(sp.vp);
        all.push(watch({ ...sp, page, cdp, uid: uidOf(sp.name) }));
        continue;
      }
      const ctx = await newCtx({ viewport: sp.vp, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
      page = await ctx.newPage();
    } else if (shared) {
      page = await shared.newPage();
      await page.setViewportSize(sp.vp);
    } else page = await (await newCtx({ viewport: sp.vp })).newPage();
    const cdp = await page.context().newCDPSession(page);
    all.push(watch({ ...sp, page, cdp, uid: uidOf(sp.name) }));
  }
  const [host] = all;
  const phone = all.find((c) => c.kind === 'phone');
  const pcs = all.filter((c) => c.kind === 'pc');
  const members = all.filter((c) => c !== host);

  // ── 部屋を作って、5 人が入る ──
  let roomId = '';
  if (!LOCAL) {
    const cfg = JSON.parse(readFileSync(`${PRIVATE}/firebase.json`, 'utf8'));
    const f = Buffer.from(JSON.stringify([cfg.apiKey, cfg.databaseURL, cfg.projectId])).toString('base64url');
    await host.page.goto(`${base}/#f=${f}`);
    await host.page.waitForSelector('[data-testid=landing]', { timeout: 30000 });
    const zid = 'zzsoak' + Array.from({ length: 14 }, () => 'abcdefghijkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 32)]).join('');
    const hk = Array.from({ length: 32 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 56)]).join('');
    await host.page.evaluate(([r, k]) => {
      localStorage.setItem(`sushi-studio:app:created:${r}`, '1');
      localStorage.setItem(`sushi-studio:hostkey:${r}`, k);
    }, [zid, hk]);
    const kk = Buffer.from(Array.from({ length: 32 }, (_, i) => (i * 53 + 7) & 255)).toString('base64url');
    await host.page.goto(`${base}/#r=${zid}&f=${f}&k=${kk}`);
  } else {
    await host.page.goto(`${base}/${as(host.uid)}`);
    await host.page.waitForSelector('[data-testid=landing]');
    await host.page.click('[data-testid=create-solo]');
  }
  await host.page.waitForSelector('[data-testid=join]', { timeout: 30000 });
  const hash = await host.page.evaluate(() => location.hash);
  roomId = /r=([a-z0-9]+)/.exec(hash)?.[1] ?? '';
  CURRENT_ROOM = roomId;
  record.roomIdPrefix = roomId.slice(0, 6);
  await join(host, host.nick, host.sushi);
  await host.page.waitForSelector('[data-testid=room-pc]', { timeout: 30000 });
  await enableHelperMock(host);
  for (const c of members) {
    await c.page.goto(`${base}/${as(c.uid)}${hash}`);
    await join(c, c.nick, c.sushi);
  }
  let bad = await onAll(all, () => window.__app?.store.members.value.length === 5, null, 30000);
  check('はじめ: 5 人が全員の画面にそろう', bad.length === 0, bad.join(','));
  check('はじめ: スマホはスマホの部屋', await until(phone.page, () => !!document.querySelector('[data-testid=phone-room]'), null, 20000));
  check('はじめ: 進行役の受けつけがみんなに見える', (await onAll(all, () => window.__app.store.helperAlive.value, null, 20000)).length === 0);
  await host.page.click('[data-testid=start]');
  bad = await onAll(pcs, () => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === 'daimoku');
  check('はじめ: 進行役が はじめる と、全員が 題目', bad.length === 0, bad.join(','));

  // ── 回しはじめる ──
  T0 = Date.now();
  const tEnd = T0 + MINUTES * 60000;
  let paused = false;
  let stopping = false;
  for (const c of all) {
    c.busy = false;
    c.queue = [];
  }
  const sample0 = { min: 0, clients: {} };
  for (const c of all) sample0.clients[c.name] = await measure(c);
  record.samples.push(sample0);

  async function runOne(c, kind, fn, isEvent) {
    try {
      const res = await Promise.race([fn(c), sleep(isEvent ? 120000 : 60000).then(() => 'timeout')]);
      if (res === 'timeout') tally(kind, 'fail', '時間切れ');
      else tally(kind, res === 'skip' ? 'skip' : 'ok');
    } catch (e) {
      tally(kind, 'fail', e);
      // 開いたままのものを閉じる（つぎの操作が引っかからないように）
      await c.page.keyboard.press('Escape').catch(() => undefined);
      await c.page.mouse.up().catch(() => undefined);
    }
  }

  async function loop(c) {
    while (!stopping) {
      if (paused) {
        await sleep(200);
        continue;
      }
      c.busy = true;
      try {
        const ev = c.queue.shift();
        if (ev) {
          record.events.push({ at: Math.round(minutesNow() * 10) / 10, who: c.name, ev });
          // 回線を外すのは、うしろで。外れているあいだも、その人は手を動かしつづける
          if (ev === 'offline') c.bg = runOne(c, `予定:${ev}`, EVENTS[ev], true);
          else await runOne(c, `予定:${ev}`, EVENTS[ev], true);
        } else {
          // 鍵がかかっているあいだ、メンバーは見るだけ（ためすとカーソルは動く）
          const kind = c.kind === 'phone' ? weighted(PHONE_WEIGHTS) : weighted(PC_WEIGHTS);
          const fn = c.kind === 'phone' ? PHONE_ACTIONS[kind] : PC_ACTIONS[kind];
          await runOne(c, `${c.kind}:${kind}`, fn, false);
        }
      } finally {
        c.busy = false;
      }
      await sleep(rnd(1500, 5000));
    }
  }

  async function pauseAll() {
    paused = true;
    const t0 = Date.now();
    while (all.some((c) => c.busy) && Date.now() - t0 < 150000) await sleep(200);
    await Promise.all(all.map((c) => c.bg ?? null));
    const still = all.filter((c) => c.busy).map((c) => c.name);
    if (still.length) log(`止まらなかった: ${still.join(',')}`);
    // 開いているポップオーバー・ためしを閉じる。ドラッグの途中を離す
    for (const c of all) {
      await c.page.mouse.up().catch(() => undefined);
      await c.page.keyboard.press('Escape').catch(() => undefined);
    }
  }

  const loops = all.map((c) => loop(c));

  // 予定表
  const sched = [];
  for (let t = PLAN.missionEvery; t < MINUTES - PLAN.lockWindow; t += PLAN.missionEvery) sched.push({ at: t, who: host, ev: 'nextMission' });
  let ri = 0;
  const rotate = members;
  for (let t = PLAN.reloadEvery; t < MINUTES - 0.5; t += PLAN.reloadEvery) sched.push({ at: t, who: rotate[ri++ % rotate.length], ev: 'reload' });
  let oi = 1;
  for (let t = PLAN.offlineEvery; t < MINUTES - 0.5; t += PLAN.offlineEvery) sched.push({ at: t, who: rotate[oi++ % rotate.length], ev: 'offline' });
  sched.push({ at: PLAN.hostReloadAt, who: host, ev: 'reload' });
  sched.push({ at: MINUTES - PLAN.lockWindow, who: host, ev: 'lock' });
  sched.push({ at: MINUTES - PLAN.lockWindow / 2, who: host, ev: 'unlock' });
  sched.sort((a, b) => a.at - b.at);

  let nextMinute = 1;
  let nextConv = PLAN.convergeEvery;
  let applierIdx = 0;
  while (Date.now() < tEnd) {
    const m = minutesNow();
    while (sched.length && sched[0].at <= m) {
      const s = sched.shift();
      s.who.queue.push(s.ev);
    }
    const doConv = m >= nextConv && nextConv < MINUTES - 0.2;
    if (m >= nextMinute || doConv) {
      await pauseAll();
      const minute = nextMinute;
      if (doConv) {
        await sleep(5000);
        const r = await converge(all, `${stamp()} の確かめ`);
        record.converge.push(r);
        log(`そろい: ${r.same ? 'そろっている' : 'ずれている'}（${r.waitedSecs} 秒待った・履歴 ${r.history}・のこした形 ${r.snapshots}・絵 ${r.assets}・置いた絵 ${r.stickers}・${r.mission}）`);
        nextConv += PLAN.convergeEvery;
      }
      if (m >= nextMinute) {
        await sleep(1500);
        const locked = await host.page.evaluate(() => window.__app.store.meta.value?.locked === true).catch(() => false);
        const cand = locked ? [host] : pcs;
        const applier = cand[applierIdx++ % cand.length];
        const paint = await paintTiming(applier, all).catch((e) => ({ applier: applier.name, error: String(e).slice(0, 100) }));
        paint.min = minute;
        record.paint.push(paint);
        await sleep(800);
        const sample = { min: minute, clients: {} };
        for (const c of all) sample.clients[c.name] = await measure(c);
        record.samples.push(sample);
        const line = all.map((c) => {
          const x = sample.clients[c.name];
          return x.error ? `${c.name}:ERR` : `${c.name} ${x.heapMB}MB/${x.elements}/${x.listeners}/${x.longMs}ms/${paint[c.name] ?? '-'}ms`;
        });
        log(`測った ${line.join(' | ')}`);
        // 調べるとき用: SOAK_SNAP_AT=3,9 SOAK_SNAP_DIR=… で、その分にヒープのスナップショットを取る（ふだんは取らない）
        if (process.env.SOAK_SNAP_DIR && (process.env.SOAK_SNAP_AT ?? '').split(',').map(Number).includes(minute)) {
          for (const c of all.filter((x) => (process.env.SOAK_SNAP_WHO ?? 'host,momo').split(',').includes(x.name))) {
            const file = `${process.env.SOAK_SNAP_DIR}/${c.name}-${minute}.heapsnapshot`;
            writeFileSync(file, '');
            const on = (e) => appendFileSync(file, e.chunk);
            c.cdp.on('HeapProfiler.addHeapSnapshotChunk', on);
            await Promise.race([c.cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false }).catch(() => undefined), sleep(120000)]);
            c.cdp.off('HeapProfiler.addHeapSnapshotChunk', on);
          }
          log('ヒープのスナップショットを取った');
        }
        nextMinute += 1;
        // 途中の記録も書いておく（止まっても残るように）
        writeFileSync(`${OUT}soak-latest.json`, JSON.stringify({ ...record, stats, errors, tolerated: tolerated.length }, null, 1));
      }
      paused = false;
    }
    await sleep(500);
  }

  // ── おわり ──
  stopping = true;
  await Promise.race([Promise.all([...loops, ...all.map((c) => c.bg ?? null)]), sleep(180000)]);
  log('操作を止めた');
  // 予定の残り（鍵を外す、など）があれば片づける
  if (await host.page.evaluate(() => window.__app.store.meta.value?.locked === true).catch(() => false)) await EVENTS.unlock(host);
  for (const c of pcs) {
    await c.page.mouse.up().catch(() => undefined);
    await c.page.keyboard.press('Escape').catch(() => undefined);
    await c.page.mouse.move(2, 2).catch(() => undefined);
    await c.page.evaluate(() => window.__app.ctx.stopTrying()).catch(() => undefined);
  }
  await sleep(3000);
  {
    // おわりの 1 回: 測る（短い回でも、おわりの窓に入るように）
    const paint = await paintTiming(host, all).catch((e) => ({ applier: 'host', error: String(e).slice(0, 100) }));
    paint.min = MINUTES;
    record.paint.push(paint);
    await sleep(800);
    const sample = { min: MINUTES, clients: {} };
    for (const c of all) sample.clients[c.name] = await measure(c);
    record.samples.push(sample);
  }
  const fin = await converge(all, 'おわり');
  record.converge.push(fin);
  bad = await onAll(all, () => Object.keys(window.__app.store.locks.value).length === 0, null, 30000);
  check('おわり: ロックが残っていない', bad.length === 0, bad.join(','));
  bad = await onAll(all, () => Object.keys(window.__app.store.cursors.value).length === 0, null, 20000);
  check('おわり: カーソルが残っていない', bad.length === 0, bad.join(','));
  const lens = await Promise.all(all.map((c) => c.page.evaluate(() => ({ h: window.__app.store.history.value.length, s: window.__app.store.snapshots.value.length }))));
  check('おわり: 履歴は 20 件まで（全員）', lens.every((x) => x.h <= 20), lens.map((x) => x.h).join(','));
  check('おわり: のこした形は 40 件まで（全員）', lens.every((x) => x.s <= 40), lens.map((x) => x.s).join(','));
  record.final = { history: lens[0].h, snapshots: lens[0].s, stickers: fin.stickers, assets: fin.assets };

  for (const c of contexts) await c.close().catch(() => undefined);
  return roomId;
}

async function deleteRoom(roomId) {
  if (!roomId || !roomId.startsWith('zz')) return;
  try {
    const cfg = JSON.parse(readFileSync(`${PRIVATE}/firebase.json`, 'utf8'));
    const { initializeApp, deleteApp } = await import('firebase/app');
    const { getDatabase, ref, remove } = await import('firebase/database');
    const app = initializeApp(cfg, `cleanup-${roomId}`);
    await Promise.race([remove(ref(getDatabase(app), `rooms/${roomId}`)), sleep(15000)]);
    await deleteApp(app);
    check('片づけ: 試した部屋を消した', true);
  } catch (e) {
    check('片づけ: 試した部屋を消した', false, e.message);
  }
}

// ───────────── まとめ ─────────────

function summarize() {
  const names = Object.keys(record.samples[0]?.clients ?? {});
  const W = PLAN.window;
  const rows = record.samples.filter((s) => s.min >= 1);
  console.log('\n── 分ごとの表（ヒープ MB / 要素数 / 聞いている数 / 長い処理 ms / 画面が変わるまで ms）');
  console.log(`  分  | ${names.map((n) => n.padEnd(30)).join('| ')}`);
  for (const s of record.samples) {
    const p = record.paint.find((x) => x.min === s.min) ?? {};
    const cells = names.map((n) => {
      const x = s.clients[n] ?? {};
      return (x.error ? 'ERR' : `${x.heapMB}/${x.elements}/${x.listeners}/${x.longMs}/${p[n] ?? '-'}`).padEnd(30);
    });
    console.log(`  ${String(s.min).padStart(3)} | ${cells.join('| ')}`);
  }
  const first = rows.filter((s) => s.min <= W);
  const last = rows.filter((s) => s.min > MINUTES - W);
  const paintFirst = record.paint.filter((p) => p.min <= W);
  const paintLast = record.paint.filter((p) => p.min > MINUTES - W);
  const LIMITS = { heapMB: 1.5, elements: 1.3, listeners: 1.3, paint: 2 };
  const verdict = {};
  const flags = [];
  console.log(`\n── はじめの ${W} 分 と おわりの ${W} 分 の中央値`);
  for (const n of names) {
    const v = {};
    for (const k of ['heapMB', 'elements', 'listeners', 'longMs', 'nodes']) {
      const a = median(first.map((s) => s.clients[n]?.[k]));
      const b = median(last.map((s) => s.clients[n]?.[k]));
      v[k] = { start: a, end: b, ratio: a ? Math.round((b / a) * 100) / 100 : null };
    }
    const pa = median(paintFirst.map((p) => p[n]));
    const pb = median(paintLast.map((p) => p[n]));
    v.paint = { start: pa, end: pb, ratio: pa ? Math.round((pb / pa) * 100) / 100 : null };
    for (const [k, lim] of Object.entries(LIMITS)) if (v[k].ratio !== null && v[k].ratio > lim) flags.push(`${n} の ${k}: ${v[k].start} → ${v[k].end}（${v[k].ratio} 倍 > ${lim}）`);
    verdict[n] = v;
    const f = (k) => `${k} ${v[k].start}→${v[k].end}（×${v[k].ratio}）`;
    console.log(`  ${n.padEnd(6)} ${['heapMB', 'elements', 'listeners', 'longMs', 'paint'].map(f).join('  ')}`);
  }
  record.verdict = verdict;
  record.suspicious = flags;
  if (flags.length) {
    console.log('\n  ⚠ あやしい（増えつづけている）:');
    for (const f of flags) console.log(`    ⚠ あやしい: ${f}`);
  } else console.log('\n  増えつづけているものは無い（どれも めやすの中）');
  console.log('\n── 操作の数（ok / とばした / こけた）');
  for (const [k, s] of Object.entries(stats).sort()) console.log(`  ${k.padEnd(24)} ${s.ok} / ${s.skip} / ${s.fail}${s.fail ? `  最後: ${s.lastErr}` : ''}`);
  console.log(`\n── そろいの確かめ: ${record.converge.map((r) => `${r.at}分=${r.same ? 'そろう' : 'ずれ'}`).join(', ')}`);
}

await withServer(PORT, async (base) => {
  if (!LOCAL && !existsSync(`${PRIVATE}/firebase.json`)) {
    check('Firebase の設定がある', false, '無いので --local で回す');
    return;
  }
  let roomId = '';
  try {
    roomId = await soak(base);
  } catch (e) {
    check('最後まで動いた', false, String(e?.stack ?? e).slice(0, 800));
  } finally {
    if (!LOCAL) await deleteRoom(roomId || CURRENT_ROOM);
  }
  summarize();
  check('ページのエラーと console.error が 0 件', errors.length === 0, errors.slice(0, 8).map((e) => `${e.at.toFixed(1)}分 ${e.who} ${e.text.slice(0, 200)}`).join('\n'));
  if (tolerated.length) console.log(`  （回線を外したあいだのブラウザのネットワークのことば ${tolerated.length} 件は数えない）`);
  const file = `${OUT}soak-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  writeFileSync(file, JSON.stringify({ ...record, stats, errors, tolerated: tolerated.length }, null, 1));
  console.log(`\n記録: ${file}`);
});

await browser.close();
done();
