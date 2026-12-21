/**
 * 授業の 1 回分を、そのまま通しで動かす（結合の確かめ）。
 *   node e2e/class.e2e.mjs                  単機の部屋 → 本物のデータベース
 *   node e2e/class.e2e.mjs --local          単機の部屋だけ（同じブラウザの中のページどうし）
 *   node e2e/class.e2e.mjs --firebase       本物のデータベースだけ（別々のブラウザ = 別々の人）
 *   node e2e/class.e2e.mjs --real-services  本物の読みとり役・描き役に 1 回だけたのむ（お金がかかる。1 回だけ）
 *
 * 進行役 1 人と組員 3 人（うち 1 人はスマホの大きさで指）。パソコンは 1280×600。
 * あつまる → 題目 → ならべる → ふんいき → すしと絵 → しあげ を、どの場面でも全員の画面で確かめる。
 * 途中で 1 人と進行役を読みこみ直し、1 人を 10 秒だけ回線から外す。
 * 最後に: 全員のデザインが同じ、ロックとカーソルが残っていない、履歴がそろっている、
 * ページのエラーと console.error が 0 件（回線を外したあいだのブラウザ自身のネットワークのことばだけは数えて除く）。
 *
 * 非公開の設定と鍵は、実行するときに読むだけ（リポジトリにもログにも写真にも書かない）。
 * 写真は shots/class/（git に入らない）。
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as pjoin } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, check, done, withServer } from './lib.mjs';

const PORT = Number(process.env.E2E_PORT || 5192);
const ROOT = new URL('..', import.meta.url).pathname;
const OUT = `${ROOT}shots/class/`;
const PRIVATE = process.env.SUSHI_PRIVATE || '/home/claude/sushi-private';
const args = new Set(process.argv.slice(2));
const RUN_LOCAL = args.has('--local') || (!args.has('--firebase') && !args.has('--real-services'));
const RUN_FIREBASE = args.has('--firebase') || (!args.has('--local') && !args.has('--real-services'));
const RUN_REAL = args.has('--real-services');

mkdirSync(OUT, { recursive: true });
// 前の通しの写真を消す（本物の読みとり役・描き役だけを動かすときは、通しの写真を残す）
if (RUN_LOCAL || RUN_FIREBASE) for (const f of readdirSync(OUT)) if (/\.(png|pdf)$/.test(f) && !f.startsWith('real-')) rmSync(OUT + f);

const PC = { width: 1280, height: 600 };
const PHONE = { width: 390, height: 844 };
const dummy = JSON.parse(readFileSync(`${ROOT}public/packs/dummy.json`, 'utf8'));
const TITLES = Object.fromEntries(dummy.blocks.title.variants.map((v) => [v.id, v.h1.join('')]));
const LABELS = Object.fromEntries(dummy.blocks.title.variants.map((v) => [v.id, v.label]));

const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch(proxy ? { proxy: { server: proxy, bypass: '127.0.0.1,localhost' } } : {});

// ───────────── 小さな道具 ─────────────

let section = '';
const counts = { checks: 0 };
function step(name) {
  section = name;
  console.log(`\n── ${name}`);
}
function ok(name, cond, detail = '') {
  counts.checks += 1;
  return check(`${section}: ${name}`, cond, detail);
}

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

/** 全員の画面で条件がそろうまで待つ。そろわなかった人の名前を返す */
async function onAll(clients, fn, arg = null, timeout = 12000) {
  const bad = [];
  await Promise.all(
    clients.map(async (c) => {
      if (!(await until(c.page, fn, arg, timeout))) bad.push(c.name);
    }),
  );
  return bad;
}

const shot = async (c, name) => {
  await c.page.waitForTimeout(250);
  const w = c.page.viewportSize()?.width ?? 0;
  await c.page.screenshot({ path: `${OUT}${tag}-${name}-${c.name}-${w}.png` }).catch(() => undefined);
};
let tag = 'local';

const design = (c) => c.page.evaluate(() => JSON.parse(JSON.stringify(window.__app.store.design.value)));
/** 舞台の倍率（自動で収めた見え方） */
const stageScale = (c) => c.page.evaluate(() => Number(document.querySelector('[data-testid=stage] [data-editor-stage]')?.dataset.scale ?? 0));
/** 倍率が want の ±1% に落ち着くまで待つ。落ち着いた倍率を返す */
async function scaleNear(c, want, timeout = 5000) {
  const t0 = Date.now();
  let v = await stageScale(c);
  while (Date.now() - t0 < timeout && Math.abs(v - want) > want * 0.01) {
    await sleep(150);
    v = await stageScale(c);
  }
  return v;
}
/** しあげの確かめの行（パネルを一度しあげにして読み、もとにもどす） */
async function checkRows(c) {
  const prev = await c.page.evaluate(() => window.__app.ctx.panel.value);
  await c.page.evaluate(() => (window.__app.ctx.panel.value = 'shiage'));
  await until(c.page, () => !!document.querySelector('[data-testid=checks] [data-check=bodySize]'));
  await until(c.page, () => ![...document.querySelectorAll('[data-testid=checks] [data-check]')].some((e) => e.getAttribute('data-state') === 'wait'), null, 8000);
  await sleep(1200);
  const rows = await c.page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid=checks] [data-check]')].map((e) => [e.getAttribute('data-check'), { state: e.getAttribute('data-state'), text: e.innerText.replace(/\s+/g, ' ') }])));
  await c.page.evaluate((p) => (window.__app.ctx.panel.value = p), prev);
  await sleep(300);
  return rows;
}
const titleOf = (c) =>
  c.page.evaluate(() => document.querySelector('[data-testid=stage] .poster [data-block="title"], [data-testid=phone-sheet] .poster [data-block="title"]')?.textContent ?? '');
const panelIs = (c, id, timeout = 10000) => until(c.page, (p) => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === p, id, timeout);
const stageOrientation = (c) => c.page.evaluate(() => document.querySelector('[data-testid=stage] .poster, [data-testid=phone-sheet] .poster')?.getAttribute('data-orientation'));

async function dismissToasts(c) {
  await c.page.evaluate(() => {
    for (const t of window.__app.ctx.toasts.value) window.__app.ctx.dismissToast(t.id);
  });
}

async function countCelebrations(c) {
  await c.page.evaluate(() => {
    window.__celebs = 0;
    window.__celebObs?.disconnect();
    const obs = new MutationObserver((list) => {
      for (const m of list)
        for (const n of m.addedNodes) if (n.nodeType === 1 && (n.matches?.('[data-testid=celebration]') || n.querySelector?.('[data-testid=celebration]'))) window.__celebs += 1;
    });
    obs.observe(document.body, { childList: true, subtree: true });
    window.__celebObs = obs;
  });
}
const celebs = (c) => c.page.evaluate(() => window.__celebs ?? 0);

async function glide(page, from, to, steps = 18, { release = true } = {}) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    await page.mouse.move(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t);
    await sleep(16);
  }
  if (release) {
    await sleep(60);
    await page.mouse.up();
  }
}

const blockBox = (c, id) =>
  c.page.evaluate((b) => {
    const r = document.querySelector(`[data-testid=stage] .poster [data-block="${b}"]`)?.getBoundingClientRect();
    return r ? { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 } : null;
  }, id);

const centerOf = async (loc) => {
  const b = await loc.boundingBox();
  return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null;
};

/** 指でたたく（CDP の touch） */
async function tap(c, selector) {
  const loc = c.page.locator(selector).first();
  await loc.waitFor({ state: 'visible', timeout: 10000 });
  await loc.scrollIntoViewIfNeeded();
  const p = await centerOf(loc);
  const cdp = await c.page.context().newCDPSession(c.page);
  const tp = [{ x: Math.round(p.x), y: Math.round(p.y), id: 1, radiusX: 6, radiusY: 6, force: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp });
  await sleep(40);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await sleep(80);
}

/** 机の上の紙の写真を、ページの中で作る（JPEG の base64）。kind = line（えんぴつ）/ color（色つき） */
async function makePhoto(page, kind, opts = {}) {
  return page.evaluate(
    async ({ kind, opts }) => {
      const W = opts.w ?? 1600;
      const H = opts.h ?? 1200;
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
      g.rotate((opts.tilt ?? -5) * (Math.PI / 180));
      g.shadowColor = 'rgba(0,0,0,0.4)';
      g.shadowBlur = 30;
      g.shadowOffsetX = 10;
      g.shadowOffsetY = 14;
      g.fillStyle = '#f4f1ea';
      g.fillRect(-pw / 2, -ph / 2, pw, ph);
      g.shadowColor = 'transparent';
      g.lineCap = 'round';
      g.lineJoin = 'round';
      if (kind === 'color') {
        g.fillStyle = '#e0483f';
        g.beginPath();
        g.ellipse(0, -ph * 0.05, pw * 0.3, ph * 0.15, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#fbfbf6';
        g.beginPath();
        g.ellipse(0, ph * 0.12, pw * 0.28, ph * 0.13, 0, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = '#2b2b2b';
        g.lineWidth = 6;
        g.stroke();
      } else {
        g.strokeStyle = '#26262a';
        g.lineWidth = 7;
        g.beginPath();
        g.ellipse(0, ph * 0.1, pw * 0.3, ph * 0.17, 0, 0, Math.PI * 2);
        g.stroke();
        g.beginPath();
        g.moveTo(-pw * 0.32, 0);
        g.bezierCurveTo(-pw * 0.2, -ph * 0.3, pw * 0.25, -ph * 0.3, pw * 0.34, -ph * 0.04);
        g.stroke();
      }
      g.restore();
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

// ───────────── エラーを集める ─────────────

const errors = [];
const tolerated = [];
/** 回線を外しているページ（そのあいだのネットワークのことばだけ数えて除く） */
const offlineNow = new Set();
// 回線を外したあいだと、もどった直後だけ: ブラウザのネットワークのことばと、Firebase がつなぎ直すときに
// 長いポーリングへ切りかえて unload を登録しようとして、ブラウザが出すことば
const NET = /ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|ERR_NAME_NOT_RESOLVED|WebSocket connection to 'wss:\/\/[^']*firebase(io\.com|database\.app)[^']*' failed|Failed to load resource: net::ERR_|Permissions policy violation: unload is not allowed in this document/;

function watch(c) {
  // 送りかけの変更があるときの「ページを離れる？」（beforeunload）は、読みこみ直しの台本では離れる
  c.page.on('dialog', (d) => void d.accept().catch(() => undefined));
  c.page.on('pageerror', (e) => errors.push(`${tag}/${c.name}: pageerror: ${e.message}`));
  c.page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    if (offlineNow.has(c.name) && NET.test(text)) {
      tolerated.push(`${c.name}: ${text.slice(0, 90)}`);
      return;
    }
    errors.push(`${tag}/${c.name}: console: ${text}`);
  });
  return c;
}
let errMark = 0;
function noNewErrors() {
  const fresh = errors.slice(errMark);
  errMark = errors.length;
  ok('エラーが出ていない', fresh.length === 0, fresh.slice(0, 4).join(' | '));
}

// ───────────── 見える文字の決まり ─────────────

/**
 * 見えている文字（文字・aria-label・title・placeholder・alt）に「AI」「生成」「モデル」「見本」・会社やサービスの名前が無いか。
 * 除くのは、進行役の道具の「部屋のまもり」の中の、貼る場所の案内（Firebase・Realtime Database）だけ。
 * 「AI」は前後が英字でないときだけ（ダミーの内容の「TAI」のような語の中は数えない）。
 */
async function textRule(c, where) {
  const hits = await c.page
    .evaluate(() => {
      const BAD = [
        ['AI', /(^|[^A-Za-z])AI(?![A-Za-z])/],
        ['ＡＩ', /ＡＩ/],
        ['生成', /生成/],
        ['モデル', /モデル/],
        ['見本', /見本/],
        ['Anthropic', /anthropic/i],
        ['OpenAI', /openai/i],
        ['Claude', /claude/i],
        ['GPT', /(^|[^A-Za-z])(chat)?gpt/i],
        ['Gemini', /gemini/i],
        ['Copilot', /copilot/i],
        ['Midjourney', /midjourney/i],
        ['DALL-E', /dall[·・-]?e/i],
        ['Google', /google/i],
        ['Microsoft', /microsoft/i],
        ['Firebase', /firebase/i, true],
        ['Realtime Database', /realtime\s*database/i, true],
      ];
      const out = [];
      const seen = new Set();
      const look = (text, el, kind) => {
        if (!text) return;
        const inRules = !!el?.closest?.('[data-testid=host-rules]');
        for (const [name, re, rulesOk] of BAD) {
          if (rulesOk && inRules) continue;
          if (re.test(text)) {
            const k = `${name}|${kind}|${text.slice(0, 60)}`;
            if (!seen.has(k)) {
              seen.add(k);
              out.push(`${name}（${kind}）: ${text.replace(/\s+/g, ' ').slice(0, 80)}`);
            }
          }
        }
      };
      const shown = (el) => {
        try {
          return el.checkVisibility ? el.checkVisibility({ checkVisibilityCSS: true }) : true;
        } catch {
          return true;
        }
      };
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = n.parentElement;
        if (!el || el.closest('script,style,noscript,template') || !shown(el)) continue;
        look(n.nodeValue ?? '', el, '文字');
      }
      for (const el of document.body.querySelectorAll('[aria-label],[title],[placeholder],[alt]')) {
        if (!shown(el)) continue;
        for (const a of ['aria-label', 'title', 'placeholder', 'alt']) look(el.getAttribute(a) ?? '', el, a);
      }
      look(document.title, null, 'ページの題');
      return out;
    })
    .catch((e) => [`（調べられなかった: ${String(e).slice(0, 80)}）`]);
  ok(`見える文字の決まり（${where}・${c.name}）: 「AI」「生成」「モデル」「見本」・会社の名前が無い`, hits.length === 0, hits.slice(0, 6).join(' / '));
  return hits;
}
const textRuleAll = async (clients, where) => {
  for (const c of clients) await textRule(c, where);
};

/** ms のあいだ、見えるお知らせの数と、舞台の上半分に出たかを見つづける */
async function sampleNotices(c, ms) {
  const out = { max: 0, upper: 0, texts: new Set() };
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const st = await c.page
      .evaluate(() => {
        const stage = (document.querySelector('[data-testid=stage]') ?? document.querySelector('[data-testid=phone-sheet]'))?.getBoundingClientRect();
        const items = [...document.querySelectorAll('[data-testid=toasts] [role=status]')];
        const mid = stage ? stage.top + stage.height / 2 : 0;
        return { n: items.length, upper: items.filter((e) => e.getBoundingClientRect().top < mid).length, texts: items.map((e) => e.textContent ?? '') };
      })
      .catch(() => ({ n: 0, upper: 0, texts: [] }));
    out.max = Math.max(out.max, st.n);
    out.upper = Math.max(out.upper, st.upper);
    for (const t of st.texts) out.texts.add(t);
    await sleep(90);
  }
  return out;
}

// ───────────── 部屋に入る ─────────────

async function join(c, name, sushi) {
  await c.page.waitForSelector('[data-testid=join]', { timeout: 20000 });
  await c.page.fill('[data-testid=join-name]', name);
  await c.page.click(`[data-testid=join] [role=radio][aria-label="${sushi}"]`);
  await c.page.click('[data-testid=join-submit]');
}

async function enableHelperMock(host) {
  await host.page.click('[data-testid=host-entry]');
  await host.page.waitForSelector('[data-testid=key-reader]');
  await host.page.fill('[data-testid=key-reader]', 'mock');
  await host.page.fill('[data-testid=key-painter]', 'mock');
  const remember = host.page.locator('[data-testid=host-helper] button', { hasText: '鍵を覚える' });
  if (await remember.count()) await remember.click();
  const sw = host.page.locator('[data-testid=helper-switch]');
  if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
  await host.page.keyboard.press('Escape');
  await until(host.page, () => !document.querySelector('[data-testid=host-drawer]'));
}

/** 回線を外す・もどす（単機の部屋は、同じブラウザの中の線を切る） */
async function setOnline(c, on, mode) {
  if (on) {
    if (mode === 'firebase') await c.page.context().setOffline(false);
    else await c.page.evaluate(() => window.__app.adapter.hubClient()?.setOnline(true));
    // 回線がもどってから少しのあいだに出る、つなぎ直しのことばも数えて除く
    setTimeout(() => offlineNow.delete(c.name), 6000);
  } else {
    offlineNow.add(c.name);
    if (mode === 'firebase') await c.page.context().setOffline(true);
    else await c.page.evaluate(() => window.__app.adapter.hubClient()?.setOnline(false));
  }
}

// ═════════════════════════ 授業 1 回分 ═════════════════════════

/**
 * mode = 'local' | 'firebase'
 * 返り値: { roomId }（片づけのため）
 */
async function classSession(base, mode, state) {
  tag = mode;
  const t0 = Date.now();
  const contexts = [];
  const newCtx = async (extra = {}) => {
    const c = await browser.newContext({ viewport: PC, locale: 'ja-JP', ignoreHTTPSErrors: true, ...extra });
    if (!proxy) await c.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    contexts.push(c);
    return c;
  };
  const shared = mode === 'local' ? await newCtx() : null;
  const uid = (s) => `${s}${mode === 'local' ? 'l' : 'f'}`.padEnd(16, '0');
  const as = (u) => (mode === 'local' ? `?as=${u}` : '');

  const mk = async (name, kind) => {
    let page;
    if (kind === 'phone') {
      if (shared) {
        page = await shared.newPage();
        const cdp = await shared.newCDPSession(page);
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: PHONE.width, height: PHONE.height, deviceScaleFactor: 2, mobile: true });
        await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
        // Playwright にも同じ大きさを伝える（座標がずれないように）
        await page.setViewportSize(PHONE);
      } else {
        const ctx = await newCtx({ viewport: PHONE, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
        page = await ctx.newPage();
      }
    } else page = await (shared ?? (await newCtx())).newPage();
    return watch({ name, kind, page, uid: uid(name) });
  };

  const host = await mk('host', 'pc');
  const m1 = await mk('mitsu', 'pc');
  const m2 = await mk('kii', 'pc');
  const ph = await mk('momo', 'phone');
  const all = [host, m1, m2, ph];
  const pcs = [host, m1, m2];
  errMark = errors.length;

  // ═════ あつまる ═════
  step(`${mode} / あつまる`);
  if (mode === 'firebase') {
    const cfg = JSON.parse(readFileSync(`${PRIVATE}/firebase.json`, 'utf8'));
    const f = Buffer.from(JSON.stringify([cfg.apiKey, cfg.databaseURL, cfg.projectId])).toString('base64url');
    await host.page.goto(`${base}/#f=${f}`);
    await host.page.waitForSelector('[data-testid=landing]');
    ok('つなぐ先の入ったリンクで、部屋をつくる入口が出る', (await host.page.locator('[data-testid=create-room]').count()) === 1);
    // 本物のデータベースでは、使い捨ての部屋（zz で始まる id）だけを使う。作る端末の印と合いことばを先に置いて、その id で作らせる
    const zid = 'zzclass' + Array.from({ length: 13 }, () => 'abcdefghijkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 32)]).join('');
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
  await host.page.waitForSelector('[data-testid=join]', { timeout: 20000 });
  const hash = await host.page.evaluate(() => location.hash);
  state.roomId = /r=([a-z0-9]+)/.exec(hash)?.[1] ?? '';
  ok('部屋を作ると、リンクに部屋が入る', !!state.roomId && (mode === 'local' || hash.includes('&f=')));
  await join(host, 'あお', 'まぐろ');
  await host.page.waitForSelector('[data-testid=room-pc]', { timeout: 20000 });
  ok('作った直後、アドレス欄に h= が無い', !(await host.page.evaluate(() => location.hash)).includes('h='));
  await enableHelperMock(host);
  // 進行役の道具から「進行役のリンク」をコピーできる。組員の招待リンク・QR には h= が入っていない
  {
    await host.page.evaluate(() => {
      window.__copied = [];
      try {
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => void window.__copied.push(String(t)) } });
      } catch {
        /* そのまま */
      }
    });
    await host.page.click('[data-testid=host-entry]');
    await host.page.waitForSelector('[data-testid=host-drawer] [data-testid=host-link-copy]', { timeout: 10000 });
    await host.page.click('[data-testid=host-link-copy]');
    await until(host.page, () => window.__copied.length > 0, null, 5000);
    const copied = await host.page.evaluate(() => window.__copied.at(-1) ?? '');
    const rid = state.roomId;
    ok('進行役のリンクをコピーできる（部屋と合いことば h= 入り）', copied.includes(`r=${rid}`) && /[#&]h=[A-Za-z0-9]{32}(&|$)/.test(copied), copied.replace(/h=[A-Za-z0-9]+/, 'h=…').replace(/f=[^&]+/, 'f=…').slice(0, 80));
    const inv = await host.page.evaluate(() => ({
      invite: window.__app.ctx.inviteUrl,
      links: [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')),
      text: document.body.innerText,
    }));
    ok('組員の招待リンクに h= が無い', inv.invite.includes(`r=${rid}`) && !/[#&?]h=/.test(inv.invite));
    ok('画面のリンク・QR の文字に、合いことばが出ない', !inv.links.some((h) => /[#&?]h=/.test(h ?? '')) && !/h=[A-Za-z0-9]{32}/.test(inv.text));
    await textRule(host, '進行役の道具');
    await shot(host, '0-host-drawer');
    await host.page.keyboard.press('Escape');
    await until(host.page, () => !document.querySelector('[data-testid=host-drawer]'));
  }

  await m1.page.goto(`${base}/${as(m1.uid)}${hash}`);
  await join(m1, 'みつ', 'えび');
  await m2.page.goto(`${base}/${as(m2.uid)}${hash}`);
  await m2.page.waitForSelector('[data-testid=join]');
  ok(
    '取られたすし（えび）は選べない',
    await until(m2.page, () => document.querySelector('[data-testid=join] [role=radio][aria-label^="えび"]')?.disabled === true, null, 12000),
  );
  await join(m2, 'きい', 'たまご');
  await ph.page.goto(`${base}/${as(ph.uid)}${hash}`);
  await join(ph, 'もも', 'いくら');
  ok('スマホはスマホの部屋', await until(ph.page, () => !!document.querySelector('[data-testid=phone-room]'), null, 20000));
  let bad = await onAll(all, () => window.__app?.store.members.value.length === 4, null, 20000);
  ok('4 人が、全員の画面にそろう', bad.length === 0, bad.join(','));
  bad = await onAll(pcs, () => !!document.querySelector('[data-testid=room-bar] button[aria-label="部屋にいる人（4 人）"]'), null, 10000);
  ok('パソコンの上のバーに 4 人', bad.length === 0, bad.join(','));
  // 本当の uid（Firebase では、その端末が作ったもの）
  for (const c of all) c.uid = await c.page.evaluate(() => window.__app.store.uid);
  const avatars = await m2.page.evaluate(() => window.__app.store.members.value.map((m) => m.avatar).sort().join(','));
  ok('すしは全員ちがう', avatars === 'ebi,ikura,maguro,tamago', avatars);
  ok('進行役の受けつけが、みんなに見える', (await onAll(all, () => window.__app.store.helperAlive.value, null, 15000)).length === 0);
  for (const c of all) await shot(c, '0-lobby');
  ok('ロビー: 組員の画面の QR・リンクにも h= が無い', (await Promise.all([m1, m2, ph].map((c) => c.page.evaluate(() => !/[#&?]h=/.test(window.__app.ctx.inviteUrl) && !/h=[A-Za-z0-9]{32}/.test(document.body.innerText))))).every(Boolean));
  await textRuleAll(all, 'あつまる');
  await host.page.click('[data-testid=start]');
  bad = await onAll(pcs, () => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === 'daimoku');
  ok('進行役が はじめる と、全員のパネルが 題目', bad.length === 0 && (await until(ph.page, () => window.__app.store.meta.value?.mission === 'daimoku')), bad.join(','));
  noNewErrors();

  // ═════ 題目 ═════
  step(`${mode} / 題目`);
  for (const c of all) await countCelebrations(c);
  bad = await onAll(all, (t) => (document.querySelector('.poster [data-block="title"]')?.textContent ?? '').includes(t), TITLES.toi);
  ok('はじめは 問いかけ の題目', bad.length === 0, bad.join(','));
  await m1.page.click(`button[aria-label="${LABELS.ketsuron}をポスターで見る"]`);
  ok('ためすと、ためした人の紙だけ変わる', await until(m1.page, (t) => (document.querySelector('[data-testid=stage] .poster [data-block="title"]')?.textContent ?? '').includes(t), TITLES.ketsuron));
  await sleep(700);
  const others = await Promise.all([host, m2, ph].map((c) => titleOf(c)));
  ok('ほかの 3 人の紙は変わらない', others.every((t) => t.includes(TITLES.toi)), others.join(' / '));
  await shot(m1, '1-daimoku-trying');
  await textRule(m1, '題目・ためし中');
  await m1.page.click('[data-testid=try-bar] >> text=やめる');
  const voteBtn = (c, id) => c.page.locator(`[data-variant=${id}] button:has-text("1 票入れる"), [data-variant=${id}] button:has-text("入れた")`);
  await voteBtn(m1, 'ketsuron').click();
  await voteBtn(m2, 'ketsuron').click();
  await voteBtn(host, 'katari').click();
  // スマホは票のカードで
  await tap(ph, `[data-testid=vote-card]:has-text("${LABELS.ketsuron}") button:has-text("1 票入れる")`);
  bad = await onAll(all, () => {
    const v = window.__app.store.votes.value.title ?? {};
    const n = Object.values(v);
    return n.filter((x) => x === 'ketsuron').length === 3 && n.filter((x) => x === 'katari').length === 1;
  });
  ok('票（結論 3・語り 1）が、全員にそろう', bad.length === 0, bad.join(',') + JSON.stringify(await host.page.evaluate(() => window.__app.store.votes.value.title)));
  bad = await onAll(pcs, () => /(^|\D)3 票/.test(document.querySelector('[data-variant=ketsuron]')?.textContent ?? ''));
  ok('パソコンのカードに「3 票」', bad.length === 0, bad.join(','));
  await shot(ph, '1-daimoku-vote');
  // 題目のカード: 票 0・1・3 のカードで、ボタンが右に切れない（進行役と組員、1280×600 と 1093×520）
  for (const vp of [PC, { width: 1093, height: 520 }]) {
    for (const c of [host, m1]) {
      await c.page.setViewportSize(vp);
      await sleep(400);
      const clip = await c.page.evaluate(() => {
        const panel = document.querySelector('[data-testid=panel-slot]')?.getBoundingClientRect();
        const out = [];
        for (const card of document.querySelectorAll('[data-variant]')) {
          const cr = card.getBoundingClientRect();
          for (const b of card.querySelectorAll('button')) {
            const r = b.getBoundingClientRect();
            if (r.width === 0) continue;
            const cut = r.right > cr.right + 0.5 || r.left < cr.left - 0.5 || (panel && r.right > panel.right + 0.5) || b.scrollWidth > b.clientWidth + 1;
            if (cut) out.push(`${card.getAttribute('data-variant')}:${(b.textContent ?? '').trim()}:${Math.round(r.right)}>${Math.round(cr.right)}`);
          }
        }
        return out;
      });
      ok(`題目のカード（${c.name}・${vp.width}×${vp.height}）: ボタンが切れない`, clip.length === 0, clip.join(' / '));
      await shot(c, `1-daimoku-cards-${vp.height}`);
    }
  }
  for (const c of [host, m1]) await c.page.setViewportSize(PC);
  await sleep(300);
  await host.page.locator('[data-variant=ketsuron] button:has-text("これに決める")').click();
  bad = await onAll(all, (t) => (document.querySelector('.poster [data-block="title"]')?.textContent ?? '').includes(t), TITLES.ketsuron);
  ok('進行役が決めると、全員の紙がその題目', bad.length === 0, bad.join(','));
  await sleep(3800);
  const cel = await Promise.all(all.map(celebs));
  ok('お祝いは、全員に 1 回ずつ', cel.every((n) => n === 1), cel.join(','));
  for (const c of all) await shot(c, '1-daimoku');
  await textRuleAll(all, '題目');
  noNewErrors();

  // ═════ ならべる ═════
  step(`${mode} / ならべる`);
  await host.page.getByRole('button', { name: 'つぎへ' }).click();
  bad = await onAll(pcs, () => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === 'narabe');
  ok('つぎへ で、全員のパネルが ならべる', bad.length === 0, bad.join(','));
  for (const c of pcs) await dismissToasts(c);
  bad = await onAll(pcs, () => !!window.__app.ctx.editor.value && document.querySelector('[data-testid=stage] [data-editor]')?.getAttribute('data-editor') === 'editor', null, 15000);
  ok('編集の舞台が出て、操作口（ctx.editor）がつながっている', bad.length === 0, bad.join(','));
  // 見え方の道具が効く（操作口が null だと効かなかった）
  {
    const w0 = await m1.page.evaluate(() => document.querySelector('[data-testid=stage] .poster').getBoundingClientRect().width);
    await m1.page.click('[data-testid=stage-controls] button[aria-label="大きく"]');
    await sleep(400);
    const w1 = await m1.page.evaluate(() => document.querySelector('[data-testid=stage] .poster').getBoundingClientRect().width);
    await m1.page.click('[data-testid=stage-controls] button[aria-label="紙ぜんぶを見る"]');
    await sleep(400);
    const w2 = await m1.page.evaluate(() => document.querySelector('[data-testid=stage] .poster').getBoundingClientRect().width);
    ok('「大きく」と「紙ぜんぶを見る」が効く', w1 > w0 * 1.1 && Math.abs(w2 - w0) < 2, `${w0} → ${w1} → ${w2}`);
  }
  // 1280×600 と 1093×600 で、浮いている道具が重ならず、紙の下のふちを隠さない
  for (const vw of [1280, 1093]) {
    await m1.page.setViewportSize({ width: vw, height: 600 });
    await m1.page.evaluate(() => window.__app.ctx.tryOut({ label: 'ならべ方「ためしの、すこし長い名前のならべ方」', patch: {}, apply: () => undefined }));
    await m1.page.evaluate(() => window.__app.ctx.toast({ text: 'ためしのお知らせ。左下に出る', tone: 'info', ttl: 0 }));
    await sleep(500);
    await m1.page.evaluate(() => window.__app.ctx.editor.value.fit());
    await sleep(400);
    const geo = await m1.page.evaluate(() => {
      const r = (s) => document.querySelector(s)?.getBoundingClientRect();
      const tb = r('[data-testid=try-bar]');
      const ctl = r('[data-testid=stage-controls] > div');
      const toasts = [...document.querySelectorAll('[data-testid=stage] [data-testid=toasts] [role=status]')].map((e) => e.getBoundingClientRect());
      const sheet = r('[data-testid=stage] .poster');
      const hit = (a, b) => a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      return {
        overlapBarControls: hit(tb, ctl),
        overlapToast: toasts.some((t) => hit(t, tb) || hit(t, ctl)),
        sheetBottomFree: sheet && tb && ctl ? sheet.bottom <= Math.min(tb.top, ctl.top) + 1 : false,
        // お知らせは舞台の左下（紙の上半分・題目にはかからない）
        toastsLow: (() => {
          const st = document.querySelector('[data-testid=stage]').getBoundingClientRect();
          return toasts.length > 0 && toasts.every((t) => t.top > st.top + st.height / 2);
        })(),
      };
    });
    ok(`${vw}×600: ためし中の帯・見え方の道具・お知らせが重ならない`, !geo.overlapBarControls && !geo.overlapToast, JSON.stringify(geo));
    ok(`${vw}×600: 紙ぜんぶを見ると、紙の下が道具にかくれない`, geo.sheetBottomFree, JSON.stringify(geo));
    ok(`${vw}×600: お知らせは舞台の左下（上半分にかからない）`, geo.toastsLow, JSON.stringify(geo));
    await shot(m1, `2-floating-${vw}`);
    await m1.page.evaluate(() => window.__app.ctx.stopTrying());
    await dismissToasts(m1);
  }
  await m1.page.setViewportSize(PC);
  await sleep(300);

  // 自分で動かしていない人の、よこの倍率（F-1: たて → よこ のあとも同じに収まること）
  await sleep(800);
  const scale0 = { host: await stageScale(host), kii: await stageScale(m2) };
  // たてをためす（おさまる大きさをさがして）→ みんなに当てる → もどす
  await m1.page.click('[data-preset=tate-zu-chuo] button[aria-label="たて・図をまんなかにをためす"]');
  ok('たてをためすと、自分の紙だけたて', await until(m1.page, () => document.querySelector('[data-testid=stage] .poster')?.getAttribute('data-orientation') === 'portrait', null, 15000));
  await until(m1.page, () => !(window.__app.ctx.trying.value?.label ?? '').includes('はかっている'), null, 20000);
  const trialScale = await m1.page.evaluate(() => window.__app.ctx.trying.value?.patch.type?.scale ?? null);
  ok('ためしのあいだ、ほかの人はよこのまま', (await Promise.all([host, m2, ph].map(stageOrientation))).every((o) => o === 'landscape'));
  await m1.page.click('[data-testid=try-bar] >> text=みんなに当てる');
  bad = await onAll(all, () => document.querySelector('.poster')?.getAttribute('data-orientation') === 'portrait');
  ok('当てると、全員の紙がたて', bad.length === 0, bad.join(','));
  ok('当てた文字の大きさは、ためしで合わせたもの', (await design(host)).type.scale === trialScale, String(trialScale));
  // もどす: ボタンが「だれの、なにを」もどすか言う
  const undoLabel = await m2.page.evaluate(() => document.querySelector('[data-testid=undo]')?.getAttribute('aria-label') ?? '');
  ok('「もどす」は、だれの何をもどすか言う', undoLabel.startsWith('みつ の『ならべ方を') && undoLabel.endsWith('』をもどす'), undoLabel);
  await m2.page.click('[data-testid=undo]');
  bad = await onAll(all, () => document.querySelector('.poster')?.getAttribute('data-orientation') === 'landscape');
  ok('もどすと、全員の紙がよこにもどる', bad.length === 0, bad.join(','));
  for (const c of [host, m2]) {
    const v = await scaleNear(c, scale0[c.name]);
    ok(`見え方（${c.name}）: たて → よこ のあと、倍率がはじめの よこ と同じ（±1%）`, Math.abs(v - scale0[c.name]) <= scale0[c.name] * 0.01, `${v} / ${scale0[c.name]}`);
  }
  for (const c of pcs) await dismissToasts(c);

  // 本当のマウスで、ブロックを別の列へ（問い → 考察の上）。そのあいだ、ほかの人にカーソルと「ならべかえ中」が見える
  {
    const t = await blockBox(m1, 'toi');
    const k = await blockBox(m1, 'kousatsu');
    await glide(m1.page, { x: t.cx, y: t.cy }, { x: k.cx, y: k.y + Math.min(14, k.h * 0.2) }, 20, { release: false });
    await sleep(250);
    const seen = await onAll([host, m2], (u) => !!document.querySelector(`[data-ed-cursor="${u}"]`) && !!document.querySelector('[data-ed-lock="layout"]'), m1.uid, 6000);
    const dbg = seen.length ? await host.page.evaluate((u) => ({ cursorEl: !!document.querySelector(`[data-ed-cursor="${u}"]`), lockEl: !!document.querySelector('[data-ed-lock="layout"]'), cursors: JSON.stringify(window.__app.store.cursors.value), locks: JSON.stringify(window.__app.store.locks.value), now: window.__app.store.now() }), m1.uid) : null;
    ok('動かしているあいだ、ほかの人にカーソルと「ならべかえ中」が見える', seen.length === 0, seen.join(',') + JSON.stringify(dbg));
    await shot(m2, '2-sees-arranging');
    await m1.page.mouse.move(k.cx, k.y + Math.min(14, k.h * 0.2));
    await sleep(80);
    await m1.page.mouse.up();
    const rightLeaves = (l) => {
      const find = (n) => (n.id === 'right' ? n : (n.children ?? []).map(find).find(Boolean));
      const r = find(l);
      const out = [];
      const walk = (n) => (n.block ? out.push(n.block) : (n.children ?? []).forEach(walk));
      if (r) walk(r);
      return out;
    };
    bad = await onAll(all, () => {
      const l = window.__app.store.design.value.layout;
      const find = (n) => (n.id === 'right' ? n : (n.children ?? []).map(find).find(Boolean));
      const r = find(l);
      const out = [];
      const walk = (n) => (n.block ? out.push(n.block) : (n.children ?? []).forEach(walk));
      if (r) walk(r);
      return out[0] === 'toi';
    });
    ok('問いが右の列の上へ動き、全員のならべ方がそろう', bad.length === 0, bad.join(',') + JSON.stringify(rightLeaves((await design(m1)).layout)));
    const lj = await Promise.all(all.map(async (c) => JSON.stringify((await design(c)).layout)));
    ok('全員のならべ方が同じ', lj.every((x) => x === lj[0]));
    bad = await onAll(all, () => Object.keys(window.__app.store.locks.value).length === 0, null, 8000);
    ok('離したら「ならべかえ中」が消える', bad.length === 0, bad.join(','));
  }
  // 境目を引く（列のはば）
  {
    const g = await m2.page.$eval('[data-ed-divider="main:0"]', (e) => {
      const r = e.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    const w0 = (await design(m2)).layout;
    await glide(m2.page, g, { x: g.x + 60, y: g.y }, 14);
    await sleep(500);
    const w1 = (await design(m2)).layout;
    ok('境目を引くと、列のはばが変わる', JSON.stringify(w0) !== JSON.stringify(w1));
    const target = JSON.stringify(w1);
    bad = await onAll(all, (t) => JSON.stringify(window.__app.store.design.value.layout) === t, target);
    ok('境目のはばが、全員にそろう', bad.length === 0, bad.join(','));
    // さいしょのならべ方にもどす（問いを右の列に入れると、紙に入りきらないので）
    await m2.page.click('[data-testid=reset-layout]');
    bad = await onAll(all, (t) => JSON.stringify(window.__app.store.design.value.layout) !== t, target);
    ok('さいしょのならべ方にもどす が、全員に効く', bad.length === 0, bad.join(','));
    for (const c of pcs) await dismissToasts(c);
  }
  // はみ出しを作って、目もりの一手で直す
  {
    await host.page.evaluate(() => {
      const s = window.__app.store;
      s.setTypeScale(1.2);
      s.patchTheme({ density: 1.1 });
    });
    ok('大きくすると、目もりが はみ出している と言う', await until(m2.page, () => (window.__app.ctx.metrics.value?.overflowY ?? 0) > 0 && /はみ出している/.test(document.querySelector('[data-testid=fit-meter]')?.textContent ?? ''), null, 15000));
    await shot(m2, '2-overflow');
    // 〔紙におさめる〕を 1 回だけ押す（前は目もりの一手を何回も押した）
    const fitBtn = m2.page.locator('[data-testid=fit-meter] button', { hasText: '紙におさめる' });
    ok('〔紙におさめる〕が出る', await until(m2.page, () => [...document.querySelectorAll('[data-testid=fit-meter] button')].some((b) => b.textContent.includes('紙におさめる') && !b.disabled), null, 30000));
    const nHist = await m2.page.evaluate(() => window.__app.store.history.value.length);
    await fitBtn.first().click();
    ok('〔紙におさめる〕1 回で、紙におさまる', await until(m2.page, () => (window.__app.ctx.metrics.value?.overflowY ?? 1) <= 0 && window.__app.ctx.metrics.value.fontsReady, null, 10000), String(await m2.page.evaluate(() => window.__app.ctx.metrics.value?.overflowY)));
    const top = await m2.page.evaluate(() => { const h = window.__app.store.history.value[0]; return h && { kind: h.kind, label: h.label, n: window.__app.store.history.value.length }; });
    ok('履歴は 1 件で「紙におさめた」', top?.label === '紙におさめた' && top?.kind === 'size' && (top.n === nHist + 1 || nHist >= 20), JSON.stringify(top));
    ok('ほかの人には「きいが 紙におさめた」と出る', await until(m1.page, () => /きいが 紙におさめた/.test(document.querySelector('[data-testid=toasts]')?.textContent ?? ''), null, 6000));
    await sleep(1500);
    const rows = await checkRows(m2);
    ok('おさめたあと、しあげの「紙におさまっている」が ok', rows.fits?.state === 'ok', JSON.stringify(rows.fits));
    ok('おさめたあと、しあげの「字が読める大きさ」が ok', rows.bodySize?.state === 'ok', JSON.stringify(rows.bodySize));
    for (const c of [host]) {
      const v = await scaleNear(c, scale0[c.name]);
      ok(`見え方（${c.name}）: はみ出しが消えたら、倍率がはじめの よこ にもどる（±1%）`, Math.abs(v - scale0[c.name]) <= scale0[c.name] * 0.01, `${v} / ${scale0[c.name]}`);
    }
    bad = await onAll(all, (scale) => window.__app.store.design.value.type.scale === scale, (await design(m2)).type.scale);
    ok('直した大きさが、全員にそろう', bad.length === 0, bad.join(','));
  }
  for (const c of all) await shot(c, '2-narabe');
  await textRuleAll(all, 'ならべる');
  noNewErrors();

  // ═════ ふんいき ═════
  step(`${mode} / ふんいき`);
  await host.page.getByRole('button', { name: 'つぎへ' }).click();
  bad = await onAll(pcs, () => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === 'funiki');
  ok('全員のパネルが ふんいき', bad.length === 0, bad.join(','));
  for (const c of pcs) await dismissToasts(c);
  // ためして当てる（文字を合わせて）
  await host.page.evaluate(() => window.__app.store.setTypeScale(1.15));
  await until(m1.page, () => window.__app.store.design.value.type.scale === 1.15);
  await m1.page.click('[data-theme=ehon] button[aria-label="えほんをためす"]');
  ok('ふんいきをためすと、おさまる大きさに合わせる', await until(m1.page, () => /段小さく|おさまる/.test(window.__app.ctx.trying.value?.label ?? '') && !/はかっている/.test(window.__app.ctx.trying.value?.label ?? ''), null, 25000), await m1.page.evaluate(() => window.__app.ctx.trying.value?.label ?? ''));
  await sleep(400);
  ok('ためしのあいだ、ほかの人の紙は変わらない', (await design(host)).theme.id !== 'ehon');
  // ためしの帯の「まえ・つぎ」で、ならびの次・前をためす → えほんにもどって当てる
  {
    const tid = () => m1.page.evaluate(() => window.__app.ctx.trying.value?.patch.theme?.id ?? null);
    ok('ためしの帯に〔‹〕〔›〕', (await m1.page.locator('[data-testid=try-bar] [data-testid=try-next]').count()) === 1 && (await m1.page.locator('[data-testid=try-bar] [data-testid=try-prev]').count()) === 1);
    const at0 = (await m1.page.locator('[data-testid=try-at]').count()) ? await m1.page.locator('[data-testid=try-at]').textContent() : '';
    console.log(`  ためしの帯の位置: 「${at0}」`);
    await m1.page.click('[data-testid=try-next]');
    ok('〔›〕で、つぎのふんいきをためす（自分だけ）', await until(m1.page, () => { const t = window.__app.ctx.trying.value; return !!t && t.patch.theme?.id !== 'ehon' && !/はかっている/.test(t.label); }, null, 20000), String(await tid()));
    const nextId = await tid();
    await sleep(300);
    await shot(m1, '3-try-next');
    ok('つぎをためしても、ほかの人の紙は変わらない', (await design(host)).theme.id !== nextId || nextId === null);
    await m1.page.click('[data-testid=try-prev]');
    ok('〔‹〕で、もとのふんいき（えほん）にもどる', await until(m1.page, () => { const t = window.__app.ctx.trying.value; return t?.patch.theme?.id === 'ehon' && !/はかっている/.test(t.label); }, null, 20000), String(await tid()));
    if (at0) ok('位置の字が もとにもどる', ((await m1.page.locator('[data-testid=try-at]').textContent().catch(() => '')) ?? '') === at0);
  }
  await m1.page.click('[data-testid=try-bar] >> text=みんなに当てる');
  bad = await onAll(all, () => window.__app.store.design.value.theme.id === 'ehon');
  ok('当てると、全員の紙が えほん', bad.length === 0, bad.join(','));
  ok('当てたあと、紙におさまっている', await until(m1.page, () => (window.__app.ctx.metrics.value?.overflowY ?? 1) <= 0, null, 10000));
  ok('測る係は 1 つだけ（小さな絵と共用）', (await m1.page.evaluate(() => document.querySelectorAll('[data-poster-probe]').length)) <= 1);
  // 3 人が続けて変える: 見えるお知らせは 2 つまで、舞台の上半分に出ない（全員の画面で）
  {
    for (const c of pcs) await dismissToasts(c);
    await sleep(4500);
    const watching = all.map((c) => sampleNotices(c, 3600));
    const burst = (c, steps) =>
      c.page.evaluate(async (steps) => {
        const st = window.__app.store;
        for (const [fn, arg, wait] of steps) {
          st[fn](arg);
          await new Promise((r) => setTimeout(r, wait));
        }
      }, steps);
    // ふんいき（えほん）は変えない。図の大きさを 3 人が 2 回ずつ変え、どの順で届いても、さいごは もとの値
    const fig0 = (await design(m1)).figure.maxScale;
    // 上限（1.3）にいるときは下へ（同じ値では何も変わらず、お知らせも出ない）
    const up = (d) => Math.round((fig0 + d <= 1.3 ? fig0 + d : Math.max(0.95, fig0 - d)) * 100) / 100;
    console.log(`  図の大きさ: ${fig0} → ${up(0.05)} / ${up(0.1)} / ${up(0.02)} → ${fig0}`);
    await Promise.all([
      burst(m1, [['setFigureMaxScale', up(0.05), 600], ['setFigureMaxScale', fig0, 0]]),
      burst(m2, [['setFigureMaxScale', up(0.1), 500], ['setFigureMaxScale', fig0, 0]]),
      burst(host, [['setFigureMaxScale', up(0.02), 800], ['setFigureMaxScale', fig0, 0]]),
    ]);
    const seen = await Promise.all(watching);
    ok('3 人が続けて変えても、見えるお知らせは 2 つまで（全員）', seen.every((x) => x.max <= 2) && seen.some((x) => x.max >= 1), seen.map((x, i) => `${all[i].name}:${x.max}`).join(','));
    ok('お知らせは舞台の上半分に出ない（全員）', seen.every((x) => x.upper === 0), seen.map((x, i) => `${all[i].name}:${x.upper}`).join(','));
    ok('自分の小さい手直しは知らせない（「あなたが」が出ない）', !seen.some((x) => [...x.texts].some((t) => t.includes('あなた'))));
    await shot(m1, '3-notices');
    await textRuleAll(pcs, 'ふんいき・お知らせ');
  }
  // 1 人を読みこみ直す（ミッションの途中）
  await m2.page.reload();
  ok('読みこみ直しても同じ人で入り直す', await until(m2.page, (n) => window.__app?.store.me.value?.name === n && !!document.querySelector('[data-testid=room-pc]'), 'きい', 20000));
  ok('読みこみ直しても、ふんいきのパネル', await panelIs(m2, 'funiki', 12000));
  ok('読みこみ直しても、ふんいきは えほん', await until(m2.page, () => window.__app.store.design.value.theme.id === 'ehon'));
  await dismissToasts(m2);
  // さわって変える: 紙の上の見出しをさわる → ポップオーバー → 下線 → 当てる
  await m2.page.click('[data-testid=panel-funiki] [role=radio]:has-text("さわって変える")');
  await until(m2.page, () => window.__app.ctx.tool.value === 'style');
  const hp = await m2.page.evaluate(() => {
    const stage = document.querySelector('[data-testid=stage]').getBoundingClientRect();
    for (const e of document.querySelectorAll('[data-testid=stage] .poster [data-part="heading"]')) {
      const r = e.getBoundingClientRect();
      if (r.width > 8 && r.height > 6 && r.left > stage.left + 4 && r.right < stage.right - 4 && r.top > stage.top + 60 && r.bottom < stage.bottom - 90) return { x: r.left + Math.min(r.width / 2, 30), y: r.top + r.height / 2 };
    }
    return null;
  });
  if (hp) await m2.page.mouse.click(hp.x, hp.y);
  ok('紙の上の見出しをさわると、その選択肢が出る', !!hp && (await until(m2.page, () => window.__app.ctx.pickedPart.value?.part === 'heading' && !!document.querySelector('[data-testid=part-popover]'), null, 5000)));
  await shot(m2, '3-part-popover');
  const headBefore = (await design(m2)).theme.heading;
  const choice = headBefore === 'underline' ? 'band' : 'underline';
  const choiceTitle = choice === 'underline' ? '下線' : '帯';
  await m2.page.click(`[data-testid=part-popover] [data-row=heading] button[title="${choiceTitle}"]`).catch(() => undefined);
  ok('選ぶと、自分だけためし中', await until(m2.page, () => !!window.__app.ctx.trying.value, null, 4000));
  await m2.page.keyboard.press('Escape');
  await m2.page.click('[data-testid=try-bar] >> text=みんなに当てる');
  bad = await onAll(all, (h) => window.__app.store.design.value.theme.heading === h, choice);
  ok('当てると、全員の見出しが変わる', bad.length === 0, bad.join(','));
  await m2.page.click('[data-testid=panel-funiki] [role=radio]:has-text("えらぶ")');
  for (const c of pcs) await dismissToasts(c);
  // ことばでたのむ（練習用の役）→ 3 つの案 → ためす → 当てる
  await m1.page.fill('[data-testid=panel-funiki] [data-testid=ask] input', 'あったかい感じ');
  await m1.page.keyboard.press('Enter');
  ok('ことばでたのむと、3 つの案が出る', await until(m1.page, () => document.querySelectorAll('[data-testid=ask-request]:first-child [data-testid=ask-theme-card]').length === 3, null, 40000));
  bad = await onAll([host, m2], () => document.querySelectorAll('[data-testid=ask-request]:first-child [data-testid=ask-theme-card]').length === 3, null, 15000);
  ok('ほかの人にも、同じ 3 つの案', bad.length === 0, bad.join(','));
  await shot(m1, '3-ask-cards');
  await m1.page.click('[data-testid=ask-request]:first-child [data-testid=ask-theme-card] >> nth=0 >> button[aria-pressed]');
  ok('案を押すと、ためせる', await until(m1.page, () => /ふんいき「/.test(window.__app.ctx.trying.value?.label ?? '') && !/はかっている/.test(window.__app.ctx.trying.value?.label ?? ''), null, 20000));
  const paper = await m1.page.evaluate(() => window.__app.ctx.trying.value.patch.theme.palette.paper);
  await m1.page.click('[data-testid=try-bar] >> text=みんなに当てる');
  bad = await onAll(all, (p) => window.__app.store.design.value.theme.palette.paper === p, paper);
  ok('当てると、全員の紙の色が変わる', bad.length === 0, bad.join(','));
  for (const c of pcs) await dismissToasts(c);
  // 案を引きもどして、続きをたのむ
  const firstReq = await m1.page.evaluate(() => window.__app.store.requests.value[0]?.id);
  await m1.page.locator('[data-testid=ask-request]:first-child [data-testid=ask-theme-card] >> nth=1').dragTo(m1.page.locator('[data-testid=panel-funiki] [data-testid=ask]'));
  ok('案を引きもどすと「この案 について」', await until(m1.page, () => /この案 について/.test(document.querySelector('[data-testid=panel-funiki] [data-testid=ask]')?.textContent ?? ''), null, 5000));
  await m1.page.fill('[data-testid=panel-funiki] [data-testid=ask] input', 'もう少しあかるく');
  await m1.page.keyboard.press('Enter');
  await until(m1.page, (f) => window.__app.store.requests.value[0]?.id !== f, firstReq);
  const follow = await m1.page.evaluate(() => window.__app.store.requests.value[0]?.about ?? null);
  ok('続きのたのみごとに、引きもどした案が添えられる', follow?.card?.reqId === firstReq && follow?.card?.index === 1, JSON.stringify(follow));
  ok('続きの案も 3 つ出る', await until(m1.page, () => window.__app.store.requests.value[0]?.status === 'done' && document.querySelectorAll('[data-testid=ask-request]:first-child [data-testid=ask-theme-card]').length === 3, null, 40000));
  // おまかせ
  const nOm = await m2.page.evaluate(() => {
    window.__ev = [];
    window.addEventListener('pointerup', () => {
      const b = document.querySelector('[data-testid=panel-funiki] [data-testid=ask] button[aria-label="おまかせでたのむ"]');
      const a = document.querySelector('[data-testid=panel-funiki] [data-testid=ask]');
      window.__ev.push(`up: btn=${!!b} dis=${b?.disabled} off=${a?.getAttribute('data-off')} txt=${(a?.textContent ?? '').slice(0, 60)} focus=${document.activeElement?.tagName}`);
    }, true);
    for (const t of ['pointerdown', 'click']) window.addEventListener(t, (e) => window.__ev.push(`${t}:${e.target.getAttribute?.('aria-label') ?? e.target.tagName}:${String(e.target.className).slice(0, 40)}:${e.target.parentElement?.getAttribute('data-testid') ?? ''}`), true);
    return window.__app.store.requests.value.length;
  });
  await m2.page.click('[data-testid=panel-funiki] [data-testid=ask] button[aria-label="おまかせでたのむ"]');
  await until(m2.page, (n) => window.__app.store.requests.value.length > n, nOm, 5000);
  const om = await m2.page.evaluate(() => window.__app.store.requests.value.map((r) => ({ t: r.text, by: r.by, at: r.at })).slice(0, 3));
  const omDbg = await m2.page.evaluate(() => {
    const b = document.querySelector('[data-testid=panel-funiki] [data-testid=ask] button[aria-label="おまかせでたのむ"]');
    return { ev: window.__ev, lastErr: window.__app.store.lastError.value, btn: !!b, disabled: b?.disabled, off: document.querySelector('[data-testid=panel-funiki] [data-testid=ask]')?.getAttribute('data-off'), about: window.__app.ctx.askAbout.value, alive: window.__app.store.helperAlive.value };
  });
  ok('何も書かずに送ると おまかせ', om[0]?.t === '', JSON.stringify(om) + JSON.stringify(omDbg));
  ok('おまかせでも、理由つきの案が 3 つ', await until(m2.page, () => document.querySelectorAll('[data-testid=ask-request]:first-child [data-testid=ask-theme-card]').length === 3, null, 40000));
  // いいね
  await m2.page.click('[data-theme=kaiten] button[aria-pressed][aria-label*="いいね"]');
  bad = await onAll(pcs, () => /（1）/.test(document.querySelector('[data-theme=kaiten] button[aria-label*="いいね"]')?.getAttribute('aria-label') ?? ''));
  ok('いいねが、全員にそろう', bad.length === 0, bad.join(','));

  // 1 人を 10 秒、回線から外す。そのあいだにほかの人が変える
  await setOnline(m1, false, mode);
  ok('回線が切れると、しずかに つなぎ直している と出る', await until(m1.page, () => !!document.querySelector('[data-testid=room-bar] [aria-label="つなぎ直している"]'), null, 15000));
  ok('切れているあいだ、その人の「もどす」は押せない', await until(m1.page, () => document.querySelector('[data-testid=undo]')?.disabled === true && window.__app.store.history.value.length > 0, null, 8000));
  {
    const before = JSON.stringify(await design(m1));
    await m1.page.locator('[data-testid=undo]').click({ force: true, timeout: 2000 }).catch(() => undefined);
    await sleep(600);
    ok('押そうとしても、何も変わらない', JSON.stringify(await design(m1)) === before);
  }
  await shot(m1, '3-offline');
  await host.page.evaluate(() => window.__app.store.patchTheme({ density: 0.96 }));
  await m2.page.click('[data-theme=kaiten] button[aria-pressed][aria-label*="いいね"]');
  await sleep(10000);
  await setOnline(m1, true, mode);
  ok('もどると、つながっている', await until(m1.page, () => !document.querySelector('[data-testid=room-bar] [aria-label="つなぎ直している"]'), null, 30000));
  ok('つながると、その人の「もどす」が押せる', await until(m1.page, () => document.querySelector('[data-testid=undo]')?.disabled === false, null, 15000));
  const want = JSON.stringify(await design(host));
  ok('もどった人のデザインが、ほかの人と同じになる', await until(m1.page, (w) => JSON.stringify(window.__app.store.design.value) === w, want, 30000));
  ok('もどった人のいいねも、そろう', await until(m1.page, () => (window.__app.store.likes.value['theme:kaiten'] ?? []).length === 0, null, 15000));
  for (const c of all) await shot(c, '3-funiki');
  await textRuleAll(all, 'ふんいき');
  noNewErrors();

  // ═════ すしと絵 ═════
  step(`${mode} / すしと絵`);
  await host.page.getByRole('button', { name: 'つぎへ' }).click();
  bad = await onAll(pcs, () => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === 'sushi');
  ok('全員のパネルが すしと絵', bad.length === 0, bad.join(','));
  for (const c of pcs) await dismissToasts(c);
  // 進行役を読みこみ直す（進行役のまま・受けつけが続く）
  await host.page.reload();
  ok('進行役が読みこみ直しても、進行役のまま', await until(host.page, () => window.__app?.store.isHost.value === true && !!document.querySelector('[data-testid=host-entry]'), null, 20000));
  ok('進行役が読みこみ直しても、受けつけが続く', (await onAll(all, () => window.__app.store.helperAlive.value, null, 25000)).length === 0);
  await panelIs(host, 'sushi');
  // スマホで撮る
  const linePhoto = await makePhoto(ph.page, 'line', { w: 1200, h: 1600, tilt: 7 });
  await tap(ph, '[data-testid=shoot]');
  await ph.page.waitForSelector('[data-testid=cutout-camera-input]', { state: 'attached', timeout: 15000 });
  // スマホを横にしても、撮る画面は消えない（パソコンの部屋にならない）
  await ph.page.setViewportSize({ width: 844, height: 390 });
  await sleep(500);
  ok('スマホを横にしても、スマホの部屋と撮る画面のまま', await ph.page.evaluate(() => !!document.querySelector('[data-testid=phone-room]') && !!document.querySelector('[data-testid=cutout-camera-input]') && !document.querySelector('[data-testid=room-pc]')));
  await shot(ph, '4-phone-rotated');
  await ph.page.setViewportSize(PHONE);
  await sleep(300);
  await ph.page.setInputFiles('[data-testid=cutout-camera-input]', fileOf('IMG_0001.jpg', linePhoto));
  ok('スマホ: 整える画面になる', await until(ph.page, () => !!document.querySelector('[data-testid=cutout-sheet] [data-step=adjust]'), null, 20000));
  ok('スマホ: 切り抜きの作業役（Worker）が動いて、できあがりが出る', await until(ph.page, () => !!document.querySelector('[data-testid=cutout-preview] canvas'), null, 15000));
  await shot(ph, '4-phone-adjust');
  await textRule(ph, 'すしと絵・整える');
  await ph.page.waitForSelector('[data-testid=cutout-next]:not([disabled])', { timeout: 15000 });
  await tap(ph, '[data-testid=cutout-next]');
  if (!(await until(ph.page, () => !!document.querySelector('[data-testid=cutout-name]'), null, 4000))) {
    await shot(ph, '4-phone-next-failed');
    await tap(ph, '[data-testid=cutout-next]');
  }
  await ph.page.waitForSelector('[data-testid=cutout-name]');
  await ph.page.fill('[data-testid=cutout-name]', 'えびの線');
  await tap(ph, '[data-testid=cutout-submit]');
  ok('スマホ: できた', await until(ph.page, () => !!document.querySelector('[data-testid=cutout-done]'), null, 25000));
  ok('スマホ: 送ったあと「とどいた」と出る', await until(ph.page, () => /とどいた/.test(document.body.innerText), null, 20000));
  await shot(ph, '4-phone-arrived');
  bad = await onAll(pcs, () => [...document.querySelectorAll('[data-testid=lane-strip] [data-asset-id]')].some((b) => (b.getAttribute('aria-label') ?? '').startsWith('えびの線')), null, 20000);
  ok('スマホで撮った絵が、全員のレーンに届く', bad.length === 0, bad.join(','));
  await sleep(700);
  await tap(ph, '[data-testid=cutout-finish]');
  await shot(ph, '4-phone-done');
  const lineId = await m1.page.evaluate(() => window.__app.store.assets.value.find((a) => a.label === 'えびの線')?.id);
  // パソコンで色つきの絵をとりこむ
  const colorPhoto = await makePhoto(m1.page, 'color', { tilt: 4 });
  await m1.page.click('[data-testid=lane-strip] [data-testid=lane] button >> nth=0');
  await m1.page.click('[data-testid=add-file]');
  await m1.page.waitForSelector('[data-testid=cutout-sheet]');
  await m1.page.setInputFiles('[data-testid=cutout-file-input]', fileOf('color.jpg', colorPhoto));
  ok('パソコン: 整える画面', await until(m1.page, () => !!document.querySelector('[data-testid=cutout-sheet] [data-step=adjust]'), null, 20000));
  await textRule(m1, 'すしと絵・整える');
  await m1.page.click('[data-testid=cutout-next]');
  await m1.page.fill('[data-testid=cutout-name]', 'まぐろ色');
  await m1.page.click('[data-testid=cutout-submit]');
  ok('パソコン: できた', await until(m1.page, () => !!document.querySelector('[data-testid=cutout-done]'), null, 25000));
  await sleep(700);
  await m1.page.click('[data-testid=cutout-finish]');
  const colorId = await m1.page.evaluate(() => window.__app.store.assets.value.find((a) => a.label === 'まぐろ色')?.id);
  bad = await onAll(all, (id) => window.__app.store.assets.value.some((a) => a.id === id), colorId);
  ok('色つきの絵が、全員の部屋に入る', !!colorId && bad.length === 0, bad.join(','));
  // パソコンの画面に画像を落とすと、写真の画面が開く
  await m2.page.evaluate(async (b64) => {
    const bin = atob(b64);
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) u[i] = bin.charCodeAt(i);
    const dt = new DataTransfer();
    dt.items.add(new File([u], 'drop.jpg', { type: 'image/jpeg' }));
    const target = document.querySelector('[data-testid=stage]') ?? document.body;
    for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, colorPhoto);
  ok('画像を画面に落とすと、その画像で写真の画面が開く', await until(m2.page, () => !!document.querySelector('[data-testid=cutout-sheet] [data-step=adjust]'), null, 20000));
  await shot(m2, '4-dropped-photo');
  await m2.page.keyboard.press('Escape');
  await m2.page.click('[data-testid=leave-discard]', { timeout: 5000 }).catch(() => undefined);
  await until(m2.page, () => !document.querySelector('[data-testid=cutout-sheet]'));

  // レーンからマウスで引っぱって、ブロックの上に置く → ブロックについていく
  const hb = await blockBox(m1, 'houhou');
  const laneItem = m1.page.locator(`[data-testid=lane-strip] [data-asset-id="${colorId}"]`);
  await laneItem.scrollIntoViewIfNeeded();
  const from = await centerOf(laneItem);
  const drop = { x: hb.x + hb.w * 0.5, y: hb.y + hb.h * 0.45 };
  await m1.page.mouse.move(from.x, from.y);
  await m1.page.mouse.down();
  await m1.page.mouse.move(from.x - 30, from.y - 10, { steps: 4 });
  await m1.page.mouse.move(drop.x, drop.y, { steps: 14 });
  await sleep(120);
  await m1.page.mouse.up();
  await sleep(400);
  const placed = (await design(m1)).stickers;
  const stk = Object.values(placed).filter((s) => s.assetId === colorId);
  ok('引っぱって置くと、絵は 1 枚だけ置かれる（二重に置かない）', stk.length === 1, JSON.stringify(stk));
  const sid = stk[0]?.id;
  ok('置いた絵は、落としたブロック（方法）についている', stk[0]?.anchor === 'houhou', JSON.stringify(stk[0]));
  bad = await onAll(all, (i) => !!document.querySelector(`.poster [data-sticker="${i}"]`), sid);
  ok('置いた絵が、全員の紙に出る', bad.length === 0, bad.join(','));
  const insideBlock = (b) =>
    `(() => { const s = document.querySelector('.poster [data-sticker="${sid}"]')?.getBoundingClientRect(); const k = document.querySelector('.poster [data-block="${b}"]')?.getBoundingClientRect(); if (!s || !k) return false; const cx = s.left + s.width / 2, cy = s.top + s.height / 2; return cx >= k.left && cx <= k.right && cy >= k.top && cy <= k.bottom; })()`;
  // ブロックを動かす（紙の下へ）。絵がついていく
  const before = await m1.page.evaluate((i) => document.querySelector(`.poster [data-sticker="${i}"]`)?.getBoundingClientRect().top ?? 0, sid);
  await m2.page.click('button[aria-label^="3. ならべる"]');
  await panelIs(m2, 'narabe');
  await until(m2.page, () => window.__app.ctx.tool.value === 'layout');
  {
    const h2 = await blockBox(m2, 'houhou');
    const roots = await m2.page.evaluate(() => {
      const r = document.querySelector('[data-testid=stage] .poster-flow')?.getBoundingClientRect();
      return r ? { x: r.left + r.width / 2, y: r.bottom } : null;
    });
    // 絵の上ではなく、ブロックの上のほう（見出しのあたり）をつかむ
    await glide(m2.page, { x: h2.x + h2.w * 0.3, y: h2.y + Math.min(24, h2.h * 0.12) }, { x: roots.x, y: roots.y + 6 }, 20);
    await sleep(600);
  }
  const moved = await m2.page.evaluate(() => {
    const l = window.__app.store.design.value.layout;
    const main = l.children.find((c) => c.id === 'main');
    const out = [];
    const walk = (n) => (n.block ? out.push(n.block) : (n.children ?? []).forEach(walk));
    if (main) walk(main);
    return { inMain: out.includes('houhou'), top: JSON.stringify(l.children.map((c) => c.block ?? c.id)) };
  });
  ok('方法のブロックが、まんなかの段から紙の下のほうへ動く', !moved.inMain, JSON.stringify(moved));
  bad = await onAll(all, new Function(`return ${insideBlock('houhou')}`), null, 10000);
  ok('絵がブロックについていく（全員の紙で）', bad.length === 0, bad.join(','));
  const after = await m1.page.evaluate((i) => document.querySelector(`.poster [data-sticker="${i}"]`)?.getBoundingClientRect().top ?? 0, sid);
  ok('絵が、ブロックといっしょに動いた', Math.abs(after - before) > 20, `${before} → ${after}`);
  // 紙の下に 1 段で入れると、紙に入りきらない。動かした本人に cm と直し方の一手が出る
  // 「ならべる」のパネルでは、はみ出しの知らせは出さない（パネルの目もりとポスターの赤い帯が言っている）
  ok('ならべかえで はみ出すと、ポスターの下に赤い帯が出る', await until(m2.page, () => !!document.querySelector('[data-ed-spill]'), null, 8000));
  await sleep(1200);
  ok('「ならべる」のパネルでは、はみ出しの知らせ（お知らせ）は出さない', await m2.page.evaluate(() => ![...document.querySelectorAll('[data-testid=toasts] [role=status]')].some((e) => /はみ出した/.test(e.textContent))));
  await shot(m2, '4-overflow-nudge');
  // さいしょのならべ方にもどす（絵はブロックについてもどる）
  await m2.page.click('[data-testid=reset-layout]');
  bad = await onAll(all, new Function(`return ${insideBlock('houhou')}`), null, 10000);
  ok('ならべ方をもどしても、絵はブロックについている（全員）', bad.length === 0, bad.join(','));
  ok('もどすと、紙におさまる', await until(m2.page, () => (window.__app.ctx.metrics.value?.overflowY ?? 1) <= 0, null, 10000));
  await m2.page.click('button[aria-label^="5. すしと絵"]');
  await panelIs(m2, 'sushi');

  // レーンの「ポスターに置く」で置くと、舞台でも選ばれている
  await m2.page.locator(`[data-testid=lane-strip] [data-asset-id="${lineId}"]`).click();
  await m2.page.waitForSelector('[data-testid=asset-menu]');
  await textRule(m2, 'すしと絵・絵のメニュー');
  await m2.page.click('[data-testid=menu-place]');
  const selId = await m2.page.evaluate(() => window.__app.ctx.selectedSticker.value);
  ok('「ポスターに置く」: 置いた絵が、舞台でも選ばれて見える', !!selId && (await until(m2.page, (i) => !!document.querySelector(`[data-ed-frame="${i}"]`), selId, 5000)));
  await shot(m2, '4-selected');
  await m2.page.evaluate(() => (window.__app.ctx.selectedSticker.value = null));
  ok('選ぶのをやめると、舞台の印も消える', await until(m2.page, (i) => !document.querySelector(`[data-ed-frame="${i}"]`), selId, 4000));

  // 協力者の場所に絵を使い、呼び名をすしにする
  await m2.page.locator('[data-testid="slot-participant:A"]').scrollIntoViewIfNeeded();
  await m2.page.click('[data-testid="slot-participant:A"]');
  await m2.page.waitForSelector('[data-testid=slot-popover]');
  await m2.page.click(`[data-testid="slot-pick-${colorId}"]`);
  bad = await onAll(all, () => [...document.querySelectorAll('.poster [data-slot="participant:A"]')].some((e) => e.querySelector('img, .p-lineart')), null, 12000);
  ok('協力者 A の印の絵が、全員の紙に出る', bad.length === 0, bad.join(','));
  const overBefore = await m2.page.evaluate(() => window.__app.ctx.metrics.value?.overflowY ?? 0);
  await m2.page.locator('[data-testid=names-preview]').scrollIntoViewIfNeeded();
  await m2.page.click('[role=radiogroup][aria-label="協力者の呼び名"] [role=radio]:has-text("すしの名前")');
  bad = await onAll(all, () => window.__app.store.design.value.flags.participantNames === 'sushi');
  ok('呼び名がすしになる（全員）', bad.length === 0, bad.join(','));
  bad = await onAll(all, () => [...document.querySelectorAll('.poster [data-slot="participant:A"]')].some((e) => e.querySelector('img, .p-lineart')), null, 12000);
  ok('すしの名前にしても、印の絵が全員の紙に出る', bad.length === 0, bad.join(','));
  await sleep(1500);
  const overAfter = await m2.page.evaluate(() => window.__app.ctx.metrics.value?.overflowY ?? 0);
  if (overBefore <= 0 && overAfter > 0) {
    ok('すしの名前ではみ出したら、した人に cm と一手を言う', await until(m2.page, () => [...document.querySelectorAll('[role=status]')].some((e) => e.textContent.includes('すしの名前にしたら') && e.textContent.includes('はみ出した')), null, 5000));
    await m2.page.locator('[role=status]:has-text("すしの名前にしたら") button').first().click();
    ok('その一手で、おさまる方へ', await until(m2.page, (o) => (window.__app.ctx.metrics.value?.overflowY ?? 0) < o, overAfter, 8000));
  } else console.log(`  （すしの名前にしても、はみ出さなかった: ${overBefore} → ${overAfter}）`);
  await shot(m2, '4-names-sushi');

  // ことばで絵をたのむ（練習用の役）→ 置く → 絵のふんいきが 1 回だけ決まる
  for (const c of pcs) await dismissToasts(c);
  const nReq = await m1.page.evaluate(() => window.__app.store.requests.value.length);
  await m1.page.locator('[data-ask-drop] input').fill('のれん');
  await m1.page.keyboard.press('Enter');
  await until(m1.page, (n) => window.__app.store.requests.value.length === n + 1, nReq, 6000);
  const reqId = await m1.page.evaluate(() => window.__app.store.requests.value[0].id);
  ok('絵をたのむと、絵の案が 3 つ出る', await until(m1.page, (id) => document.querySelectorAll(`[data-testid=ask-results] [data-req="${id}"] [data-testid=ask-image-card]`).length === 3, reqId, 60000));
  await m1.page.evaluate((id) => document.querySelector(`[data-testid=ask-results] [data-req="${id}"]`)?.scrollIntoView({ block: 'center' }), reqId);
  const nSt = await m1.page.evaluate(() => Object.keys(window.__app.store.design.value.stickers).length);
  await m1.page.click(`[data-testid=ask-results] [data-req="${reqId}"] [data-testid=ask-image-card] >> nth=0 >> button >> nth=0`);
  ok('案を押すと、ポスターに置かれる', await until(m1.page, (n) => Object.keys(window.__app.store.design.value.stickers).length === n + 1, nSt));
  bad = await onAll(all, () => !!window.__app.store.artStyle.value, null, 10000);
  ok('はじめて使うと、絵のふんいきが全員にそろう', bad.length === 0, bad.join(','));
  await sleep(1500);
  const looks = await m1.page.evaluate(() => [...document.querySelectorAll('[role=status]')].filter((e) => e.textContent.includes('にそろえる')).length);
  ok('絵のふんいきを決めるのは 1 回だけ', looks <= 1, String(looks));
  // しあげる（線の絵）
  await m1.page.locator(`[data-testid=lane-strip] [data-asset-id="${lineId}"]`).click();
  await m1.page.click('[data-testid=menu-finish]');
  const fin = await m1.page.evaluate(() => window.__app.store.requests.value[0]);
  ok('しあげる: 線の絵を添えた、しあげのたのみごと', fin?.about?.assetId === lineId && fin?.text === '', JSON.stringify(fin?.about));
  ok('しあげた絵の案が出る', await until(m1.page, (id) => window.__app.store.requests.value.find((r) => r.id === id)?.status === 'done' && (window.__app.store.options.value[id]?.cards.length ?? 0) > 0, fin?.id, 60000));
  for (const c of all) await shot(c, '4-sushi');
  await textRuleAll(all, 'すしと絵');
  noNewErrors();

  // ═════ しあげ ═════
  step(`${mode} / しあげ`);
  await host.page.getByRole('button', { name: 'つぎへ' }).click();
  bad = await onAll(pcs, () => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === 'shiage');
  ok('全員のパネルが しあげ', bad.length === 0, bad.join(','));
  for (const c of pcs) await dismissToasts(c);
  // はなれて見る
  const widths = {};
  for (const [label, key] of [
    ['3m', '3m'],
    ['1.5m', '1.5m'],
    ['実寸', 'actual'],
    ['ふつう', 'fit'],
  ]) {
    await m2.page.click(`[role=radiogroup][aria-label="見る距離"] [role=radio]:text-is("${label}")`);
    await until(m2.page, (k) => window.__app.ctx.distance.value === k, key);
    await sleep(500);
    widths[key] = await m2.page.evaluate(() => document.querySelector('[data-testid=stage] .poster')?.getBoundingClientRect().width ?? 0);
    if (key === '3m') await shot(m2, '5-3m');
  }
  ok('はなれて見ると、距離で大きさが変わる', widths['3m'] < widths['1.5m'] && widths['1.5m'] < widths.actual, JSON.stringify(widths));
  // チェック
  const checks = await m1.page.evaluate(() => [...document.querySelectorAll('[data-check]')].map((e) => ({ id: e.getAttribute('data-check'), state: e.getAttribute('data-state'), text: e.textContent.trim() })));
  // よくないものは、何が・どれだけ・どう直すかを言い、直す場所へのボタンがある
  const explained = await m1.page.evaluate(() =>
    [...document.querySelectorAll('[data-check]')]
      .filter((e) => e.getAttribute('data-state') !== 'ok')
      .map((e) => ({ id: e.getAttribute('data-check'), hasGo: !!e.querySelector('button'), text: e.textContent.trim() }))
      .filter((r) => !r.hasGo || r.text.length < 12),
  );
  ok('チェックは、全部よいか、わけと直し方を言っている', explained.length === 0, JSON.stringify(explained));
  console.log(`  チェック: ${checks.map((c) => `${c.id}=${c.state}`).join(' ')}`);
  ok('チェック: 紙におさまっている', checks.find((c) => c.id === 'fits')?.state === 'ok', JSON.stringify(checks.find((c) => c.id === 'fits')));
  ok('チェック: 題目が決まっている', checks.find((c) => c.id === 'title')?.state === 'ok', JSON.stringify(checks.find((c) => c.id === 'title')));
  await shot(m1, '5-checks');
  // のこす → 前のものにもどす → もどす
  await m1.page.fill('[data-testid=snap-name]', 'みんなの案');
  await m1.page.click('[data-testid=snap-save]');
  bad = await onAll(pcs, () => [...document.querySelectorAll('[data-testid=snaps] li')].some((e) => e.textContent.includes('みんなの案')));
  ok('のこすと、全員の一覧に出る', bad.length === 0, bad.join(','));
  const savedDesign = JSON.stringify(await design(m1));
  await sleep(2800);
  const earlier = await host.page.evaluate(() => {
    const s = window.__app.store.snapshots.value;
    return s[s.length - 1]?.name ?? null;
  });
  await host.page.click(`[data-testid=snaps] li:has-text("${earlier}") [data-testid=snap-restore]`);
  await host.page.waitForSelector('[data-testid=snap-restore-go]');
  await textRule(host, 'しあげ・もどす確かめ');
  await host.page.click('[data-testid=snap-restore-go]');
  bad = await onAll(all, (s) => JSON.stringify(window.__app.store.design.value) !== s, savedDesign);
  ok(`前にのこしたもの（${earlier}）にもどすと、全員の紙が変わる`, bad.length === 0, bad.join(','));
  // そのあと、ほかの人が絵を 2 枚置く → 上の「もどす」→ 置いた 2 枚は残り、ほかは のこした形にもどる
  const restoredAt = await m2.page.evaluate(() => window.__app.store.history.value[0]?.id ?? null);
  const newIds = await m2.page.evaluate(() => {
    const st = window.__app.store;
    const assets = st.assets.value;
    const ids = [];
    for (let i = 0; i < 2; i += 1) {
      const a = assets[i % assets.length];
      const id = st.addSticker({ assetId: a.id, anchor: 'page', x: 900 + i * 700, y: 2500, w: 420 });
      if (id) ids.push(id);
    }
    return ids;
  });
  ok('ほかの人が、絵を 2 枚置ける', newIds.length === 2, JSON.stringify(newIds));
  bad = await onAll(all, (ids) => ids.every((i) => !!window.__app.store.design.value.stickers[i]), newIds, 12000);
  ok('置いた 2 枚が、全員の紙に入る', bad.length === 0, bad.join(','));
  ok('上の「もどす」は、のこした形にもどす操作のまま（絵を置いても履歴は増えない）', (await host.page.evaluate(() => window.__app.store.history.value[0]?.id ?? null)) === restoredAt);
  await host.page.click('[data-testid=undo]');
  {
    const want = JSON.parse(savedDesign);
    const expect = JSON.stringify({ ...want, stickers: Object.keys(want.stickers).sort() });
    bad = await onAll(
      all,
      ([exp, ids]) => {
        const d = JSON.parse(JSON.stringify(window.__app.store.design.value));
        const kept = ids.every((i) => !!d.stickers[i]);
        const rest = { ...d, stickers: Object.keys(d.stickers).filter((k) => !ids.includes(k)).sort() };
        return kept && JSON.stringify(rest) === exp;
      },
      [expect, newIds],
      15000,
    );
    ok('もどすで、のこした形にもどり、あとから置いた 2 枚は残る（全員）', bad.length === 0, bad.join(','));
    const saved = JSON.parse(savedDesign).stickers;
    const now = (await design(host)).stickers;
    ok('のこした形の絵は、位置も大きさも のこしたとおり', Object.keys(saved).every((k) => JSON.stringify(now[k]) === JSON.stringify(saved[k])));
  }
  // あとで置いた 2 枚を片づける（このあとの確かめを、前と同じ形で続けるため）
  await m2.page.evaluate((ids) => ids.forEach((i) => window.__app.store.removeSticker(i)), newIds);
  bad = await onAll(all, (s) => JSON.stringify(window.__app.store.design.value) === s, savedDesign, 15000);
  ok('片づけると、全員が のこした形にそろう', bad.length === 0, bad.join(','));
  for (const c of pcs) await dismissToasts(c);
  // 鍵
  await host.page.click('[data-testid=shiage-lock]');
  bad = await onAll([m1, m2, ph], () => window.__app.store.canEdit.value === false);
  ok('鍵をかけると、組員は変えられない', bad.length === 0, bad.join(','));
  const lockedBefore = JSON.stringify(await design(host));
  await m1.page.evaluate(() => {
    const s = window.__app.store;
    s.setFlag('participantNames', 'letter');
    s.setTypeScale(0.9);
    s.patchTheme({ density: 1.04 });
  });
  await m1.page.click('[data-testid=undo]').catch(() => undefined);
  await sleep(1200);
  ok('鍵のあいだ、組員が何をしても変わらない', JSON.stringify(await design(host)) === lockedBefore);
  ok('鍵: 組員の「これにもどす」は押せない', await m1.page.evaluate(() => [...document.querySelectorAll('[data-testid=snap-restore]')].every((b) => b.disabled)));
  await shot(m1, '5-locked');
  // PDF（進行役）
  await host.page.evaluate(() => {
    window.__printed = 0;
    window.print = () => {
      window.__printed += 1;
    };
  });
  await host.page.click('[data-testid=pdf]');
  await host.page.waitForSelector('[data-testid=pdf-confirm]');
  await textRule(host, 'しあげ・PDF の確かめ');
  await host.page.click('[data-testid=pdf-go]');
  ok('印刷の画面を 1 回だけ開く', await until(host.page, () => window.__printed === 1, null, 30000));
  const pdfPath = `${OUT}${mode}-poster.pdf`;
  await host.page.pdf({ path: pdfPath, preferCSSPageSize: true, printBackground: true });
  await host.page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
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
  ok('PDF: ちょうど 1 枚', pages === 1, info.split('\n').find((l) => l.startsWith('Pages')) ?? info.slice(0, 200));
  ok('PDF: A0', !!size && Math.abs(Number(size[1]) - 3370.39) < 3 && Math.abs(Number(size[2]) - 2383.94) < 3, size?.[0]);
  const nImg = imgs.split('\n').filter((l) => /^\s*\d+\s+\d+\s+image/.test(l)).length;
  ok('PDF: 置いた絵が入っている', nImg >= 2, `${nImg} 枚`);
  ok('PDF: 閉じたら片づける', await until(host.page, () => !document.querySelector('.p-print-host') && !document.querySelector('[data-testid=pdf-stage]'), null, 10000));
  for (const c of all) await shot(c, '5-shiage');
  await textRuleAll(all, 'しあげ');
  noNewErrors();

  // ═════ おわり ═════
  step(`${mode} / おわり`);
  for (const c of pcs) await c.page.mouse.move(2, 2);
  await sleep(1500);
  const ds = await Promise.all(all.map(async (c) => JSON.stringify(await design(c))));
  ok('全員のデザインが同じ（深く同じ）', ds.every((d) => d === ds[0]));
  bad = await onAll(all, () => Object.keys(window.__app.store.locks.value).length === 0, null, 20000);
  ok('ロックが残っていない', bad.length === 0, bad.join(','));
  bad = await onAll(all, () => Object.keys(window.__app.store.cursors.value).length === 0, null, 15000);
  ok('カーソルが残っていない', bad.length === 0, bad.join(','));
  const hist = await Promise.all(all.map((c) => c.page.evaluate(() => window.__app.store.history.value.map((h) => `${h.id}|${h.by}|${h.kind}`))));
  ok('履歴が全員で同じ', hist.every((h) => JSON.stringify(h) === JSON.stringify(hist[0])), hist.map((h) => h.length).join(','));
  const uids = await host.page.evaluate(() => window.__app.store.members.value.map((m) => m.uid));
  ok('履歴: どれも部屋の人がしたもの・20 件まで・新しい順', hist[0].length > 0 && hist[0].length <= 20 && hist[0].every((h) => uids.includes(h.split('|')[1])));
  const at = await host.page.evaluate(() => window.__app.store.history.value.map((h) => h.at));
  ok('履歴: 時刻が新しい順', at.every((t, i) => i === 0 || at[i - 1] >= t));
  // 鍵はかけたまま（このあと、引きついだ進行役が画面から外す）
  noNewErrors();
  console.log(`\n  ${mode}: ${Math.round((Date.now() - t0) / 1000)} 秒`);
  if (tolerated.length) console.log(`  （回線を外したあいだのブラウザのネットワークのことば ${tolerated.length} 件は数えない）`);
  await afterClass(base, mode, { host, m1, m2, ph, pcs, newCtx, shared, mk, as, uid });
  state.contexts = contexts;
  return { host, m1, m2, ph };
}

/**
 * 授業のあと（足した台本）:
 *  - 作品をファイルにのこして、別の新しい部屋でひらく（絵ごと）
 *  - 進行役のブラウザを閉じて、進行役のリンクで別のブラウザから入り直し、ミッションを進められる
 */
async function afterClass(base, mode, { host, m1, m2, ph, newCtx, mk }) {
  step(`${mode} / のこす・引きつぐ`);
  // ── 作品をファイルにのこす ──
  await host.page.click('[data-testid=host-entry]');
  await host.page.waitForSelector('[data-testid=host-drawer]');
  await host.page.evaluate(() => document.querySelector('[data-testid=host-export]')?.scrollIntoView({ block: 'start' }));
  const nAssets = await host.page.evaluate(() => window.__app.store.assets.value.length);
  const want = await host.page.evaluate(() => {
    const d = window.__app.store.design.value;
    return { theme: JSON.stringify(d.theme), layout: JSON.stringify(d.layout), stickers: Object.keys(d.stickers).length };
  });
  const [dl] = await Promise.all([host.page.waitForEvent('download', { timeout: 60000 }), host.page.click('[data-testid=host-project-save]')]);
  const savedPath = pjoin(mkdtempSync(pjoin(tmpdir(), 'sushi-class-')), 'project.json');
  await dl.saveAs(savedPath);
  const saved = JSON.parse(readFileSync(savedPath, 'utf8'));
  ok('作品をファイルにのこす: 部屋の絵がぜんぶ入る', saved.kind === 'project' && saved.assets?.length === nAssets && nAssets > 0, `${saved.assets?.length}/${nAssets}`);
  await host.page.keyboard.press('Escape');
  // 別の新しい部屋（このブラウザの中だけの部屋）でひらく
  const oc = await newCtx();
  const other = watch({ name: 'other', kind: 'pc', page: await oc.newPage(), uid: 'otherroomhost001' });
  await other.page.goto(`${base}/?as=otherroomhost001`);
  await other.page.waitForSelector('[data-testid=landing]');
  await other.page.click('[data-testid=create-solo]');
  await join(other, 'べつ', 'まぐろ');
  await other.page.waitForSelector('[data-testid=room-pc]', { timeout: 20000 });
  await other.page.click('[data-testid=host-entry]');
  await other.page.waitForSelector('[data-testid=host-drawer]');
  await other.page.setInputFiles('[data-testid=host-project] input[type=file]', savedPath);
  await other.page.waitForSelector('[data-testid=host-project-confirm]');
  await textRule(other, '作品をひらく確かめ');
  await other.page.click('[data-testid=host-project-confirm]');
  ok('別の部屋でひらく: 「絵 n 枚といっしょに開いた」', await until(other.page, (n) => (document.querySelector('[data-testid=host-project-result]')?.textContent ?? '').includes(`絵 ${n} 枚`), nAssets, 60000));
  await other.page.keyboard.press('Escape');
  const got = await other.page.evaluate(() => {
    const d = window.__app.store.design.value;
    return { theme: JSON.stringify(d.theme), layout: JSON.stringify(d.layout), stickers: Object.keys(d.stickers).length };
  });
  ok('ひらいた部屋は、同じデザイン・同じ数の絵', JSON.stringify(got) === JSON.stringify(want), `${JSON.stringify(want).slice(0, 80)} / ${got.stickers}`);
  ok('ひらいた部屋のポスターに、絵が出る', await until(other.page, (n) => document.querySelectorAll('[data-testid=stage] .poster [data-sticker] img, [data-testid=stage] .poster [data-sticker] .p-lineart').length >= Math.min(1, n), want.stickers, 20000));
  await shot(other, '6-project-opened');
  await oc.close();

  // ── 進行役のブラウザを閉じて、進行役のリンクで別のブラウザから入り直す ──
  const roomId = await host.page.evaluate(() => window.__app.store.roomId);
  const hk = await host.page.evaluate((r) => localStorage.getItem(`sushi-studio:hostkey:${r}`), roomId);
  ok('進行役の端末に合いことばがある', /^[A-Za-z0-9]{32}$/.test(hk ?? ''));
  const hostHash = await host.page.evaluate(() => location.hash);
  ok('進行役のアドレス欄に h= が無い', !hostHash.includes('h='));
  const oldHostUid = host.uid;
  await host.page.close();
  // 在室が消えるまで待つ（閉じた進行役は部屋にいない）
  ok('閉じた進行役は、部屋から消える', await until(m1.page, (u) => !window.__app.store.members.value.some((m) => m.uid === u), oldHostUid, 30000));
  const h2 = await mk('host2', 'pc');
  await h2.page.goto(`${base}/${mode === 'local' ? `?as=${h2.uid}` : ''}${hostHash}&h=${hk}`);
  ok('進行役のリンクで開くと、アドレス欄から h= が消える', await until(h2.page, () => !!window.__app && !location.hash.includes('h='), null, 15000));
  ok('進行役がいないので、たずねずに引きつぐ', await until(h2.page, () => window.__app.store.isHost.value === true, null, 20000) && (await h2.page.locator('[data-testid=claim-take]').count()) === 0);
  await join(h2, 'あお2', 'サーモン');
  await h2.page.waitForSelector('[data-testid=host-entry]', { timeout: 20000 });
  ok('引きついだ進行役に、進行役の道具', true);
  await textRule(h2, '引きついだ進行役');
  // しあげでかけた鍵を、引きついだ進行役が画面から外す
  ok('部屋は、しあげでかけた鍵のまま', (await h2.page.evaluate(() => window.__app.store.meta.value?.locked)) === true && (await m1.page.evaluate(() => window.__app.store.canEdit.value)) === false);
  await panelIs(h2, 'shiage', 15000);
  await h2.page.locator('[data-testid=shiage-lock]').click();
  let bad = await onAll([m1, m2, ph], () => window.__app.store.canEdit.value === true, null, 15000);
  ok('引きついだ進行役が、鍵を外せる（組員がまた変えられる）', bad.length === 0, bad.join(','));
  await h2.page.evaluate(() => window.__app.store.setMission('sushi'));
  bad = await onAll([m1, m2], () => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === 'sushi', null, 15000);
  ok('引きついだ進行役が、ミッションを進められる（全員のパネルが変わる）', bad.length === 0 && (await until(ph.page, () => window.__app.store.meta.value?.mission === 'sushi', null, 15000)), bad.join(','));
  await shot(h2, '6-host-reclaimed');

  // ── にせの読みとり役が「生成り」を返しても、画面には「きなり」と出る ──
  // 鍵は本物の形をしたにせもの。外への呼び出しは、このページの中で練習用の役に差しかえる（どこにも出ない）
  await h2.page.evaluate(async () => {
    const { createMockFetch } = await import('/src/ai/mock.ts');
    const mock = createMockFetch({ speed: 0.5 });
    const orig = window.fetch.bind(window);
    window.__fakeCalls = { reader: 0, other: 0 };
    window.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (!/anthropic\.com|openai\.com/.test(url)) return orig(input, init);
      if (!/anthropic\.com\/v1\/messages/.test(url)) {
        window.__fakeCalls.other += 1;
        return mock(input, init);
      }
      window.__fakeCalls.reader += 1;
      return mock(input, init).then(async (res) => {
        try {
          const json = await res.clone().json();
          const block = json.content?.find((b) => b.type === 'text');
          const plan = block?.text ? JSON.parse(block.text) : null;
          if (!block || !plan?.themes?.length) return res;
          plan.themes[0].label = '生成りと藍';
          plan.themes[0].hint = '生成りの地で、やわらかく';
          block.text = JSON.stringify(plan);
          return new Response(JSON.stringify(json), { status: res.status, headers: { 'content-type': 'application/json' } });
        } catch {
          return res;
        }
      });
    };
  });
  await h2.page.click('[data-testid=host-entry]');
  await h2.page.waitForSelector('[data-testid=key-reader]');
  // 頭だけ本物の形をした、にせの鍵（もれの検査に鍵の形の文字として引っかからないよう、動かすときに組み立てる）
  await h2.page.fill('[data-testid=key-reader]', ['sk', 'ant', 'e2e', 'fake', 'reader'].join('-'));
  await h2.page.fill('[data-testid=key-painter]', ['sk', 'proj', 'e2e', 'fake', 'painter'].join('-'));
  const remember = h2.page.locator('[data-testid=host-helper] button', { hasText: '鍵を覚える' });
  if (await remember.count()) await remember.click();
  const sw = h2.page.locator('[data-testid=helper-switch]');
  if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
  await textRule(h2, '進行役の道具（引きついだあと）');
  await h2.page.keyboard.press('Escape');
  ok('引きついだ進行役の受けつけが、みんなに見える', (await onAll([m1, m2], () => window.__app.store.helperAlive.value, null, 20000)).length === 0);
  await h2.page.evaluate(() => window.__app.store.setMission('funiki'));
  await panelIs(m1, 'funiki', 15000);
  for (const c of [m1, m2]) await dismissToasts(c);
  const nReq = await m1.page.evaluate(() => window.__app.store.requests.value.length);
  await m1.page.fill('[data-testid=panel-funiki] [data-testid=ask] input', 'やさしい紙の色');
  await m1.page.keyboard.press('Enter');
  await until(m1.page, (n) => window.__app.store.requests.value.length > n, nReq, 8000);
  const kid = await m1.page.evaluate(() => window.__app.store.requests.value[0]?.id);
  ok('にせの読みとり役: 案が 3 つ出る', await until(m1.page, () => document.querySelectorAll('[data-testid=ask-request]:first-child [data-testid=ask-theme-card]').length === 3, null, 60000));
  ok('にせの読みとり役が呼ばれた（このページの中だけ）', (await h2.page.evaluate(() => window.__fakeCalls.reader)) > 0);
  for (const c of [m1, m2]) {
    const txt = await c.page.evaluate(() => [...document.querySelectorAll('[data-testid=ask-request]:first-child [data-testid=ask-theme-card]')].map((e) => e.innerText).join(' / '));
    ok(`「生成り」は「きなり」と出る（${c.name}）`, txt.includes('きなり') && !/生成/.test(txt), txt.slice(0, 120));
    await textRule(c, '読みとり役が「生成り」を返したあと');
  }
  ok('たのみごとの記録にも「生成」が残らない', !(await m1.page.evaluate((id) => /生成/.test(JSON.stringify(window.__app.store.options.value[id] ?? {})), kid)));
  await shot(m1, '6-kinari');
  noNewErrors();
}

async function deleteRoom(roomId) {
  if (!roomId) return;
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

// ═════════════════════════ 本物の読みとり役・描き役（1 回だけ） ═════════════════════════

function readKeys() {
  const env = readFileSync(`${PRIVATE}/keys.env`, 'utf8');
  const get = (k) => (new RegExp(`^${k}=(.*)$`, 'm').exec(env)?.[1] ?? '').trim().replace(/^["']|["']$/g, '');
  return { reader: get('ANTHROPIC_API_KEY'), painter: get('OPENAI_API_KEY') };
}

async function realServices(base) {
  tag = 'real';
  step('本物の読みとり役・描き役');
  const keys = readKeys();
  if (!keys.reader || !keys.painter) {
    ok('鍵がある', false, 'keys.env に鍵が無い');
    return;
  }
  const ctx = await browser.newContext({ viewport: PC, locale: 'ja-JP', ignoreHTTPSErrors: true });
  const hostP = await ctx.newPage();
  const memP = await ctx.newPage();
  const host = watch({ name: 'host', page: hostP });
  const mem = watch({ name: 'mitsu', page: memP });
  errMark = errors.length;
  try {
    await hostP.goto(`${base}/?as=realhost00000001`);
    await hostP.click('[data-testid=create-solo]');
    await join(host, 'あお', 'まぐろ');
    await hostP.waitForSelector('[data-testid=room-pc]');
    const hash = await hostP.evaluate(() => location.hash);
    await memP.goto(`${base}/?as=realmemb00000001${hash}`);
    await join(mem, 'みつ', 'えび');
    await memP.waitForSelector('[data-testid=room-pc]');
    // 鍵を打つ（見えない欄に。値はどこにも出さない）
    await hostP.click('[data-testid=host-entry]');
    await hostP.waitForSelector('[data-testid=key-reader]');
    ok('鍵の欄は見えない文字', (await hostP.locator('[data-testid=key-reader][type=password]').count()) === 1 && (await hostP.locator('[data-testid=key-painter][type=password]').count()) === 1);
    await hostP.fill('[data-testid=key-reader]', keys.reader);
    await hostP.fill('[data-testid=key-painter]', keys.painter);
    const remember = hostP.locator('[data-testid=host-helper] button', { hasText: '鍵を覚える' });
    if (await remember.count()) await remember.click();
    await hostP.locator('[data-testid=host-helper] button', { hasText: 'つながるか たしかめる' }).click();
    ok(
      'つながるかの確かめが、両方とおる',
      await until(hostP, () => document.querySelectorAll('[data-testid=self-test] li[data-ok=true]').length === 2, null, 90000),
      await hostP.evaluate(() => (document.querySelector('[data-testid=self-test]')?.textContent ?? 'なし').slice(0, 200)),
    );
    const sw = hostP.locator('[data-testid=helper-switch]');
    if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
    await hostP.keyboard.press('Escape');
    ok('受けつけている', await until(memP, () => window.__app.store.helperAlive.value, null, 20000));
    // ふんいきを 1 回
    await hostP.evaluate(() => window.__app.store.setMission('funiki'));
    await until(memP, () => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === 'funiki');
    await memP.fill('[data-testid=panel-funiki] [data-testid=ask] input', '夏祭りのようなあたたかい感じ');
    await memP.keyboard.press('Enter');
    ok('本物: ふんいきの案が 3 つ出る', await until(memP, () => document.querySelectorAll('[data-testid=ask-request]:first-child [data-testid=ask-theme-card]').length === 3, null, 150000), await memP.evaluate(() => JSON.stringify(window.__app.store.requests.value[0] ?? null).slice(0, 200)));
    const cards = memP.locator('[data-testid=ask-request]:first-child [data-testid=ask-theme-card]');
    for (let i = 0; i < (await cards.count()); i += 1) await cards.nth(i).screenshot({ path: `${OUT}real-look-${i + 1}.png` }).catch(() => undefined);
    await memP.screenshot({ path: `${OUT}real-looks-panel.png` });
    // 絵を 1 回
    await hostP.evaluate(() => window.__app.store.setMission('sushi'));
    await until(memP, () => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === 'sushi');
    const n = await memP.evaluate(() => window.__app.store.requests.value.length);
    await memP.locator('[data-ask-drop] input').fill('湯のみ');
    await memP.keyboard.press('Enter');
    await until(memP, (k) => window.__app.store.requests.value.length === k + 1, n, 6000);
    const rid = await memP.evaluate(() => window.__app.store.requests.value[0].id);
    ok('本物: 絵が届く', await until(memP, (id) => (window.__app.store.options.value[id]?.cards ?? []).some((c) => c.kind === 'image'), rid, 240000), await memP.evaluate((id) => JSON.stringify(window.__app.store.requests.value.find((r) => r.id === id) ?? null).slice(0, 200), rid));
    const pic = await memP.evaluate(async (id) => {
      const card = (window.__app.store.options.value[id]?.cards ?? []).find((c) => c.kind === 'image');
      if (!card) return null;
      const src = await window.__app.store.loadOrig(card.assetId);
      return src;
    }, rid);
    if (pic && pic.startsWith('data:image/')) {
      const ext = pic.startsWith('data:image/webp') ? 'webp' : 'png';
      writeFileSync(`${OUT}real-picture.${ext}`, Buffer.from(pic.split(',')[1], 'base64'));
    }
    ok('本物: 絵をファイルにのこした', !!pic);
    await memP.screenshot({ path: `${OUT}real-picture-panel.png` });
    noNewErrors();
  } finally {
    // 鍵をこの端末から消す
    await hostP.evaluate(() => {
      localStorage.removeItem('sushi-studio.helper.v1');
      localStorage.removeItem('sushi-studio.helper.resume.v1');
    }).catch(() => undefined);
    await ctx.close();
  }
}

// ═════════════════════════ 走らせる ═════════════════════════

await withServer(PORT, async (base) => {
  const results = {};
  if (RUN_LOCAL) {
    const t = Date.now();
    const before = counts.checks;
    const st = {};
    try {
      await classSession(base, 'local', st);
    } catch (e) {
      check('local: 最後まで動いた', false, String(e?.stack ?? e).slice(0, 600));
    } finally {
      for (const c of st.contexts ?? []) await c.close().catch(() => undefined);
    }
    results.local = { checks: counts.checks - before, secs: Math.round((Date.now() - t) / 1000) };
  }
  if (RUN_FIREBASE) {
    if (!existsSync(`${PRIVATE}/firebase.json`)) console.log('\n（Firebase の設定が無いので、本物のデータベースは飛ばす）');
    else {
      const t = Date.now();
      const before = counts.checks;
      const st = {};
      try {
        await classSession(base, 'firebase', st);
      } catch (e) {
        check('firebase: 最後まで動いた', false, String(e?.stack ?? e).slice(0, 600));
      } finally {
        for (const c of st.contexts ?? []) await c.close().catch(() => undefined);
        await deleteRoom(st.roomId);
      }
      results.firebase = { checks: counts.checks - before, secs: Math.round((Date.now() - t) / 1000) };
    }
  }
  if (RUN_REAL) await realServices(base);
  check('ページのエラーと console.error が 0 件', errors.length === 0, errors.slice(0, 8).join('\n'));
  console.log(`\n結果: ${JSON.stringify(results)}  ネットワークのことば（回線を外したあいだ）: ${tolerated.length} 件`);
});

await browser.close();
done();
