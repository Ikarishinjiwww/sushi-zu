/**
 * 授業の 1 回分を、そのまま通しで動かす（結合の確かめ）。12/22 の新しい画面の流れ。
 *   node e2e/class.e2e.mjs                  単機の部屋（同じブラウザの中の 5 つの画面）
 *   node e2e/class.e2e.mjs --firebase       本物のデータベース（設定ファイルが要る。統括だけが走らせる）
 *   node e2e/class.e2e.mjs --real-services  本物の読みとり役・描き役に 1 回だけたのむ（お金がかかる。統括だけ）
 *
 * 5 つの画面: ホスト 1280×720、メンバー 1280×600・1093×520・1366×768、スマホ 390×844（指）。
 * 入る → 集合 → タイトル → レイアウト → スタイル → イラスト → 仕上げ → 完成 → PDF を、どの場面でも全員の画面で確かめる。
 *
 * 足した確かめ（案内がうそを言わないこと）:
 *  - どのステップでも、どの画面でも、「いまやること」の「いま」（data-state="now"）は 0 個か 1 個。
 *    操作をすると、その行が done になり、次の行が「いま」になる。必須が全部できると 1 行にたたまれ、ホストには「次のステップへ」。
 *  - 根の data-guide-now の相手（[data-guide=…]）が、その画面に実際にあって、見えている（スクロールの下なら「↓」が出る）。
 *  - ステップが変わると、全員のパソコンの画面に切りかわりのカードが出て、消える（スマホはお知らせ）。
 *  - 最初の 1 回のヒントは、1 回だけ出て、読みこみ直しても二度と出ない。同時に 2 つ出ない。
 *  - タイトル・向きの「決定」は、あとから入った人・読みこみ直した人・ホストを引きついだ人の画面でも「決まった」。元に戻すと戻る。
 *  - 「みんなの♡」の数が合う（抜けた人を数えない）。下の一覧の順番は動かない。
 *  - タッチの棚: 選ぶ → 全員の画面で選ばれた印 → リクエスト → そのタッチの絵が一覧に入る。
 *  - 「反映前と比べる」: 押しているあいだだけ戻り、離すとプレビューに戻る。何も同期されない。
 *  - 1 人が読みこみ直す・1 人が抜けて入り直す・ホストが 30 秒いなくなって戻る。どれでも、みんなの画面が同じポスターになる。
 *  - 最後に、5 つの画面のポスターが同じ（設計データが深く同じ + 描いたポスターの各ブロックの位置と文字が、紙の大きさで割って同じ）。
 *  - 画面に出ている文字を、ステップごとに全部集めて、古い言い方・「AI」「生成」「モデル」・グループの人を指す古い言い方（組 + 員）・「決定済み」が無い。
 *    「文章は」で始まる、こちらから先に言う文も無い（リクエストの返事「文章はここでは変更できません」だけは可）。
 *  - ページのエラーと console.error が 0 件（回線を外したあいだのブラウザ自身のネットワークのことばだけは数えて除く）。
 *
 * 非公開の設定と鍵は、--firebase / --real-services のときだけ、実行するときに読む（リポジトリにもログにも写真にも書かない）。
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
// 既定は単機の部屋だけ（本物のデータベース・本物の描き役は、はっきり言われたときだけ）
const RUN_FIREBASE = args.has('--firebase');
const RUN_REAL = args.has('--real-services');
const RUN_LOCAL = args.has('--local') || (!RUN_FIREBASE && !RUN_REAL);

mkdirSync(OUT, { recursive: true });
// 前の通しの写真を消す（本物の読みとり役・描き役だけを動かすときは、通しの写真を残す）
if (RUN_LOCAL || RUN_FIREBASE) for (const f of readdirSync(OUT)) if (/\.(png|pdf)$/.test(f) && !f.startsWith('real-')) rmSync(OUT + f);

const VIEW = {
  host: { width: 1280, height: 720 },
  m1: { width: 1280, height: 600 },
  m2: { width: 1093, height: 520 },
  m3: { width: 1366, height: 768 },
};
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

let tag = 'local';
const shot = async (c, name) => {
  await c.page.waitForTimeout(250);
  const w = c.page.viewportSize()?.width ?? 0;
  await c.page.screenshot({ path: `${OUT}${tag}-${name}-${c.name}-${w}.png` }).catch(() => undefined);
};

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
/** 仕上げのチェックの行（パネルを一度仕上げにして読み、もとに戻す） */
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

/** ホストが「次のステップへ」を押す（上のバーのもの。集合のあいだは出ない） */
async function nextStep(host) {
  await host.page.locator('[data-testid=room-bar] [data-guide=next-step]').first().click();
}

/** 「いまやること」の行の状態（data-task → data-state）。たたまれた行も DOM に残っているので読める */
const taskStates = (c) =>
  c.page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid=task-card] [data-task]')].map((e) => [e.getAttribute('data-task'), e.getAttribute('data-state')])));
/** いまの行の id（無ければ null） */
const nowTask = (c) => c.page.evaluate(() => document.querySelector('[data-testid=task-card] [data-state=now]')?.getAttribute('data-task') ?? null);
/** 「いまやること」が 1 行にたたまれている（必須が全部できた） */
const taskDoneLine = (c) => c.page.evaluate(() => document.querySelector('[data-testid=task-card] [role=status]')?.textContent?.trim() ?? null);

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
  // ページを開き直すたびに、ヒントの見張りを付け直す（見張りの記録はページの外 = この台本で持つ）
  c.tips ??= [];
  c.acts ??= [];
  c.page.on('load', () => {
    c.acts.push(Date.now()); // 読みこみ直しも、区切り（そのあと同じヒントが出たら 2 回目）
    void armTips(c).catch(() => undefined);
  });
  return c;
}
let errMark = 0;
function noNewErrors() {
  const fresh = errors.slice(errMark);
  errMark = errors.length;
  ok('エラーが出ていない', fresh.length === 0, fresh.slice(0, 4).join(' | '));
}

// ───────────── 最初の 1 回だけのヒント ─────────────

/**
 * ページの中で、ヒントの吹き出し（coach-tip）の出入りを記録する。
 * 記録: { text, at, end }（出ていたあいだ）と、同時に出ていた数のいちばん大きい値。
 */
async function armTips(c) {
  await c.page.evaluate(() => {
    if (window.__tipObs) return;
    window.__tipLog = [];
    window.__tipMax = 0;
    let cur = null;
    const look = () => {
      const tips = [...document.querySelectorAll('[data-testid=coach-tip]')].filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 2 && r.height > 2;
      });
      window.__tipMax = Math.max(window.__tipMax, tips.length);
      const text = tips[0]?.textContent?.trim().slice(0, 60) ?? null;
      if (text !== (cur?.text ?? null)) {
        if (cur) cur.end = Date.now();
        cur = text ? { text, at: Date.now(), end: 0 } : null;
        if (cur) window.__tipLog.push(cur);
      }
    };
    // ヒントを消す操作（アプリは pointerdown / keydown を「操作」として拾う）の時刻
    window.__tipActs = [];
    for (const t of ['pointerdown', 'keydown']) window.addEventListener(t, () => window.__tipActs.push(Date.now()), true);
    window.__tipObs = new MutationObserver(look);
    window.__tipObs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
    look();
  });
}
/** ページの記録を、この台本の記録へ移す（読みこみ直す前と、確かめる前に呼ぶ） */
async function pullTips(c) {
  const got = await c.page.evaluate(() => {
    const out = { log: (window.__tipLog ?? []).map((x) => ({ ...x, end: x.end || Date.now() })), max: window.__tipMax ?? 0, acts: window.__tipActs ?? [] };
    window.__tipActs = [];
    window.__tipLog = (window.__tipLog ?? []).filter((x) => !x.end);
    window.__tipMax = 0;
    return out;
  }).catch(() => ({ log: [], max: 0 }));
  c.tipMax = Math.max(c.tipMax ?? 0, got.max);
  c.acts.push(...(got.acts ?? []));
  for (const x of got.log) {
    // 同じ吹き出しを読みなおしただけ（出ている途中の記録）は 1 つにまとめる
    const same = c.tips.find((t) => t.text === x.text && t.at === x.at);
    if (same) same.end = Math.max(same.end, x.end);
    else c.tips.push({ ...x });
  }
}
/**
 * 同じヒントが「2 回」出たか: 一度出たあと、ヒントを消す操作（押す・キー）か読みこみ直しがあって、そのあとにまた出た。
 * （操作なしで、相手が画面の外に出て隠れ、戻ってまた見えたのは、同じ 1 回のつづき）
 */
function tipRepeats(c) {
  const by = {};
  for (const t of [...c.tips].sort((a, b) => a.at - b.at)) (by[t.text] ??= []).push(t);
  const out = [];
  for (const [text, list] of Object.entries(by)) {
    let showings = 1;
    for (let i = 1; i < list.length; i += 1) if ((c.acts ?? []).some((t) => t > list[i - 1].at && t < list[i].at)) showings += 1;
    if (showings > 1) out.push(`${text.slice(0, 24)}… × ${showings}`);
  }
  return out;
}

// ───────────── 案内（いまやること・光る相手） ─────────────

/** パソコンの画面の、案内のようす */
const guideState = (c) =>
  c.page.evaluate(() => {
    const root = document.querySelector('.ui-root');
    const now = root?.getAttribute('data-guide-now') ?? null;
    const nowRows = document.querySelectorAll('[data-testid=task-card] [data-state=now]').length;
    let target = null;
    if (now) {
      const list = [...document.querySelectorAll(`.ui-root [data-guide="${now}"]`)].filter((el) => !el.closest('.ui-poster-slot'));
      const box = (el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return { r, shown: r.width >= 2 && r.height >= 2 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05 };
      };
      // 画面の中にあるか（スクロールの入れ物と、窓の両方の中）
      const inView = (el) => {
        const { r, shown } = box(el);
        if (!shown) return false;
        if (r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) return false;
        for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
          const cs = getComputedStyle(p);
          if (!/(auto|scroll|hidden)/.test(cs.overflowY + cs.overflowX)) continue;
          const q = p.getBoundingClientRect();
          if (r.bottom <= q.top + 1 || r.top >= q.bottom - 1) return false;
        }
        return true;
      };
      const reveal = !!document.querySelector('[data-testid=task-card] [data-state=now] button[aria-label="押す場所まで移動"]');
      target = { count: list.length, shown: list.some((el) => box(el).shown), inView: list.some(inView), reveal };
    }
    return {
      now,
      nowRows,
      target,
      card: document.querySelectorAll('[data-testid=task-card]').length,
      panel: document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') ?? null,
    };
  });

/**
 * 案内がうそを言わないか（パソコンの画面ぜんぶ）:
 *  「いま」の行は 0 個か 1 個。data-guide-now の相手が画面にあり、見えている（画面の外なら「↓」がある）。
 */
async function guideHonest(clients, where) {
  for (const c of clients) {
    const g = await guideState(c);
    ok(`案内（${c.name}・${where}）: 「いま」の行は 0 個か 1 個`, g.nowRows <= 1, JSON.stringify(g));
    if (g.now) {
      ok(
        `案内（${c.name}・${where}）: 光る相手 data-guide="${g.now}" が画面にあって、見えている（画面の外なら「↓」）`,
        !!g.target && g.target.count > 0 && g.target.shown && (g.target.inView || g.target.reveal),
        JSON.stringify(g),
      );
    }
    await pullTips(c);
  }
}

// ───────────── 見える文字の決まり ─────────────

/**
 * 見えている文字（文字・aria-label・title・placeholder・alt）に、使わない言い方が無いか。
 * 使わない言い方は copy/check-src.mjs と同じ一覧 + 「AI」「生成」「モデル」・グループの人を指す古い言い方（組 + 員。この台本にもその 2 字を並べて書かない）・「決定済み」・会社やサービスの名前。
 * 「文章は」で始まる、こちらから先に言う文も無いこと（リクエストの返事「文章はここでは変更できません」だけは可）。
 * 除くのは、ポスターの中（内容の文章で、画面の言い方ではない）と、人が打った名前、ホストメニューの「セキュリティ」の中の
 * 貼る場所の案内（Firebase・Realtime Database）だけ。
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
        ['組' + '員', new RegExp('組' + '員')],
        ['組の', /組の/],
        ['決定済み', /決定済み/],
        ['題目', /題目/],
        ['ふんいき', /ふんいき/],
        ['ミッション', /ミッション/],
        ['進行役', /進行役/],
        ['みんなに当て', /みんなに当て/],
        ['のこす', /のこ[さしすせそ]/],
        ['ためす', /ため[さしすせそ]/],
        ['ことばでたのむ', /ことばでたの/],
        ['もどす', /もど[さしすせそっ]/],
        ['ならべる', /ならべ/],
        ['しあげ', /しあげ/],
        ['あつまる', /あつま/],
        ['部屋', /部屋/],
        ['レーン', /(?<!プ)レーン/],
        ['控え', /控え(?!め)/],
        ['合いことば', /合いことば/],
        ['まもり', /まもり/],
        ['仕上げる（清書の意味）', /仕上げ[たてま]/],
        ['文章は…（先に言う文）', /^文章は(?!ここでは変更できません)/],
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
      const names = (window.__app?.store.members.value ?? []).map((m) => m.name).filter(Boolean);
      const out = [];
      const seen = new Set();
      const look = (text, el, kind) => {
        if (!text) return;
        let t = text;
        for (const n of names) t = t.split(n).join('□');
        const inRules = !!el?.closest?.('[data-testid=host-rules]');
        for (const [name, re, rulesOk] of BAD) {
          if (rulesOk && inRules) continue;
          if (re.test(t.trim())) {
            const k = `${name}|${kind}|${t.slice(0, 60)}`;
            if (!seen.has(k)) {
              seen.add(k);
              out.push(`${name}（${kind}）: ${t.replace(/\s+/g, ' ').slice(0, 80)}`);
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
      const inPoster = (el) => !!el.closest('.poster, .ui-poster-slot, [data-poster-probe]');
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = n.parentElement;
        if (!el || el.closest('script,style,noscript,template') || inPoster(el) || !shown(el)) continue;
        look(n.nodeValue ?? '', el, '文字');
      }
      // 1 つの文がいくつかの要素に分かれていても、ひとまとまりで見る（「文章は」で始まる文）
      for (const el of document.body.querySelectorAll('p, li, [role=status], [role=alert], label, h1, h2, h3')) {
        if (inPoster(el) || !shown(el)) continue;
        const t = (el.textContent ?? '').trim();
        if (/^文章は/.test(t) && !/^文章はここでは変更できません/.test(t)) look(t, el, 'ひとまとまりの文');
      }
      for (const el of document.body.querySelectorAll('[aria-label],[title],[placeholder],[alt]')) {
        if (inPoster(el) || !shown(el)) continue;
        for (const a of ['aria-label', 'title', 'placeholder', 'alt']) look(el.getAttribute(a) ?? '', el, a);
      }
      look(document.title, null, 'ページの題');
      return out;
    })
    .catch((e) => [`（調べられなかった: ${String(e).slice(0, 80)}）`]);
  ok(`見える文字の決まり（${where}・${c.name}）: 古い言い方・使わない言葉が無い`, hits.length === 0, hits.slice(0, 6).join(' / '));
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

/**
 * 描いたポスターの形（画面の大きさに関係なく比べられる形）: 各ブロックの位置と大きさを紙の幅・高さで割って 0.5% にまるめたものと、
 * ブロックの文字。5 つの画面で、これが同じならば、同じポスターが描かれている。
 */
const posterShape = (c) =>
  c.page.evaluate(() => {
    const poster = document.querySelector('[data-testid=stage] .poster, [data-testid=phone-sheet] .poster');
    if (!poster) return null;
    const P = poster.getBoundingClientRect();
    const q = (v) => Math.round(v * 200) / 2; // 0.5% 刻み
    const blocks = [...poster.querySelectorAll('[data-block]')].map((b) => {
      const r = b.getBoundingClientRect();
      return `${b.getAttribute('data-block')}:${q((r.left - P.left) / P.width)},${q((r.top - P.top) / P.height)},${q(r.width / P.width)},${q(r.height / P.height)}:${(b.textContent ?? '').replace(/\s+/g, '').length}`;
    });
    const stickers = [...poster.querySelectorAll('[data-sticker]')].map((s) => s.getAttribute('data-sticker')).sort();
    return { o: poster.getAttribute('data-orientation'), blocks: blocks.sort(), stickers };
  });

// ───────────── 部屋に入る ─────────────

async function join(c, name, sushi) {
  await c.page.waitForSelector('[data-testid=join]', { timeout: 20000 });
  await c.page.fill('[data-testid=join-name]', name);
  await c.page.click(`[data-testid=join] [role=radio][aria-label^="${sushi}"]`);
  await c.page.click('[data-testid=join-submit]');
}

/** ホストメニューを開く。「設定」の中のものを触るときは settings: true */
async function openHostMenu(c, { settings = false } = {}) {
  if (!(await c.page.locator('[data-testid=host-drawer]').count())) await c.page.click('[data-testid=host-entry]');
  await c.page.waitForSelector('[data-testid=host-drawer]');
  if (settings) {
    const t = c.page.locator('[data-testid=host-settings-toggle][aria-expanded=false]');
    if (await t.count()) await t.click();
    await c.page.waitForSelector('[data-testid=host-settings][data-open=true]');
  }
}
async function closeHostMenu(c) {
  await c.page.keyboard.press('Escape');
  await until(c.page, () => !document.querySelector('[data-testid=host-drawer]'));
}

async function enableHelperMock(host, keys = ['mock', 'mock']) {
  await openHostMenu(host);
  // 受付がまだなら、キーの欄は準備の表のすぐ下。受付中なら「設定」の中
  if (!(await host.page.locator('[data-testid=key-reader]').count())) await openHostMenu(host, { settings: true });
  await host.page.waitForSelector('[data-testid=key-reader]');
  await host.page.fill('[data-testid=key-reader]', keys[0]);
  await host.page.fill('[data-testid=key-painter]', keys[1]);
  const remember = host.page.locator('[data-testid=host-helper] button', { hasText: 'キーを保存' });
  if (await remember.count()) await remember.click();
  const sw = host.page.locator('[data-testid=helper-switch]');
  if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
  await closeHostMenu(host);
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

/** ステップが変わった瞬間: パソコンの全員にカードが出て、消える。スマホはカードを出さない */
async function stepCardShown(pcs, phone, where) {
  const seen = await onAll(pcs, () => !!document.querySelector('[data-testid=step-card]'), null, 4000);
  ok(`${where}: ステップが変わると、パソコンの全員に切りかわりのカードが出る`, seen.length === 0, seen.join(','));
  const gone = await onAll(pcs, () => !document.querySelector('[data-testid=step-card]'), null, 8000);
  ok(`${where}: 切りかわりのカードは消える`, gone.length === 0, gone.join(','));
  if (phone) ok(`${where}: スマホには切りかわりのカードを出さない`, (await phone.page.locator('[data-testid=step-card]').count()) === 0);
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
    const c = await browser.newContext({ viewport: VIEW.m1, locale: 'ja-JP', ignoreHTTPSErrors: true, acceptDownloads: true, ...extra });
    if (!proxy) await c.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    contexts.push(c);
    return c;
  };
  const shared = mode === 'local' ? await newCtx() : null;
  const uid = (s) => `${s}${mode === 'local' ? 'l' : 'f'}`.padEnd(16, '0');
  const as = (u) => (mode === 'local' ? `?as=${u}` : '');

  const mk = async (name, kind, view = VIEW.m1) => {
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
    } else {
      page = await (shared ?? (await newCtx({ viewport: view }))).newPage();
      await page.setViewportSize(view);
    }
    return watch({ name, kind, page, uid: uid(name), view });
  };

  const host = await mk('host', 'pc', VIEW.host);
  const m1 = await mk('mitsu', 'pc', VIEW.m1);
  const m2 = await mk('kii', 'pc', VIEW.m2);
  const m3 = await mk('nana', 'pc', VIEW.m3);
  const ph = await mk('momo', 'phone');
  const all = [host, m1, m2, m3, ph];
  const pcs = [host, m1, m2, m3];
  const members = [m1, m2, m3];
  errMark = errors.length;

  // ═════ 集合 ═════
  step(`${mode} / 集合`);
  if (mode === 'firebase') {
    const cfg = JSON.parse(readFileSync(`${PRIVATE}/firebase.json`, 'utf8'));
    const f = Buffer.from(JSON.stringify([cfg.apiKey, cfg.databaseURL, cfg.projectId])).toString('base64url');
    await host.page.goto(`${base}/#f=${f}`);
    await host.page.waitForSelector('[data-testid=landing]');
    ok('接続先の入ったリンクで、ルームを作る入口が出る', (await host.page.locator('[data-testid=create-room]').count()) === 1);
    // 本物のデータベースでは、使い捨てのルーム（zz で始まる id）だけを使う。作る端末の印とホスト用の合いことばを先に置いて、その id で作らせる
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
  ok('ルームを作ると、リンクにルームが入る', !!state.roomId && (mode === 'local' || hash.includes('&f=')));
  await join(host, 'あお', 'まぐろ');
  await host.page.waitForSelector('[data-testid=room-pc]', { timeout: 20000 });
  ok('作った直後、アドレス欄に h= が無い', !(await host.page.evaluate(() => location.hash)).includes('h='));
  await enableHelperMock(host);
  // ホストメニューの「設定」から「ホスト用リンク」をコピーできる。メンバーの招待リンク・QR には h= が入っていない
  {
    await host.page.evaluate(() => {
      window.__copied = [];
      try {
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => void window.__copied.push(String(t)) } });
      } catch {
        /* そのまま */
      }
    });
    await openHostMenu(host, { settings: true });
    await host.page.waitForSelector('[data-testid=host-drawer] [data-testid=host-link-copy]', { timeout: 10000 });
    await host.page.click('[data-testid=host-link-copy]');
    await until(host.page, () => window.__copied.length > 0, null, 5000);
    const copied = await host.page.evaluate(() => window.__copied.at(-1) ?? '');
    const rid = state.roomId;
    ok('ホスト用リンクをコピーできる（ルームと合いことば h= 入り）', copied.includes(`r=${rid}`) && /[#&]h=[A-Za-z0-9]{32}(&|$)/.test(copied), copied.replace(/h=[A-Za-z0-9]+/, 'h=…').replace(/f=[^&]+/, 'f=…').slice(0, 80));
    const inv = await host.page.evaluate(() => ({
      invite: window.__app.ctx.inviteUrl,
      links: [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')),
      text: document.body.innerText,
    }));
    ok('メンバーの招待リンクに h= が無い', inv.invite.includes(`r=${rid}`) && !/[#&?]h=/.test(inv.invite));
    ok('画面のリンク・QR の文字に、合いことばが出ない', !inv.links.some((h) => /[#&?]h=/.test(h ?? '')) && !/h=[A-Za-z0-9]{32}/.test(inv.text));
    await textRule(host, 'ホストメニュー');
    await shot(host, '0-host-drawer');
    await closeHostMenu(host);
  }
  ok('集合のあいだ、上のバーに「次のステップへ」は出ない（進めるのはパネルの「始める」）', (await host.page.locator('[data-testid=room-bar] [data-guide=next-step]').count()) === 0);
  ok('集合・ホスト: パネルに「始める」（data-guide=start）が 1 つ', (await host.page.locator('[data-testid=start][data-guide=start]').count()) === 1);

  await m1.page.goto(`${base}/${as(m1.uid)}${hash}`);
  await join(m1, 'みつ', 'えび');
  await m2.page.goto(`${base}/${as(m2.uid)}${hash}`);
  await m2.page.waitForSelector('[data-testid=join]');
  ok(
    '取られたアイコン（えび）は選べない',
    await until(m2.page, () => document.querySelector('[data-testid=join] [role=radio][aria-label^="えび"]')?.matches(':disabled, [aria-disabled=true]') === true, null, 12000),
  );
  await join(m2, 'きい', 'たまご');
  await m3.page.goto(`${base}/${as(m3.uid)}${hash}`);
  await join(m3, 'なな', 'かっぱ');
  await ph.page.goto(`${base}/${as(ph.uid)}${hash}`);
  await join(ph, 'もも', 'いくら');
  ok('スマホはスマホのルーム', await until(ph.page, () => !!document.querySelector('[data-testid=phone-room]'), null, 20000));
  let bad = await onAll(all, () => window.__app?.store.members.value.length === 5, null, 20000);
  ok('5 人が、全員の画面にそろう', bad.length === 0, bad.join(','));
  bad = await onAll(pcs, () => !!document.querySelector('[data-testid=room-bar] button[aria-label="ルームのメンバー（5人）"]'), null, 10000);
  ok('パソコンの上のバーに 5 人', bad.length === 0, bad.join(','));
  // 本当の uid（Firebase では、その端末が作ったもの）
  for (const c of all) c.uid = await c.page.evaluate(() => window.__app.store.uid);
  const avatars = await m2.page.evaluate(() => window.__app.store.members.value.map((m) => m.avatar).sort().join(','));
  ok('アイコンは全員ちがう', avatars === 'ebi,ikura,kappa,maguro,tamago', avatars);
  ok('ホストの受け付けが、全員に見える', (await onAll(all, () => window.__app.store.helperAlive.value, null, 15000)).length === 0);
  // 集合のメンバー: いまは「メンバーがそろうのを待つ」（名前とアイコンは、入った時点でできている）
  for (const c of members) {
    const st = await taskStates(c);
    ok(`集合（${c.name}）: 「名前とアイコンを決める」はできている・いまは「メンバーがそろうのを待つ」`, st.profile === 'done' && st.wait === 'now', JSON.stringify(st));
  }
  {
    const st = await taskStates(host);
    ok('集合（ホスト）: メンバーが入ったので「招待リンクをメンバーに送る」はできている', st.invite === 'done', JSON.stringify(st));
  }
  await guideHonest(pcs, '集合');
  for (const c of all) await shot(c, '0-lobby');
  ok('集合: メンバーの画面の QR・リンクにも h= が無い', (await Promise.all([m1, m2, m3, ph].map((c) => c.page.evaluate(() => !/[#&?]h=/.test(window.__app.ctx.inviteUrl) && !/h=[A-Za-z0-9]{32}/.test(document.body.innerText))))).every(Boolean));
  await textRuleAll(all, '集合');
  for (const c of all) await countCelebrations(c);
  await host.page.click('[data-testid=start]');
  bad = await onAll(pcs, () => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === 'daimoku');
  ok('ホストが「始める」と、全員のパネルがタイトル', bad.length === 0 && (await until(ph.page, () => window.__app.store.meta.value?.mission === 'daimoku')), bad.join(','));
  await stepCardShown(pcs, ph, 'タイトル');
  ok('ステップを進めると、始まりの時刻（missionAt）が全員に届く', (await onAll(all, () => (window.__app.store.meta.value?.missionAt ?? 0) > 0)).length === 0);
  noNewErrors();

  // ═════ タイトル ═════
  step(`${mode} / タイトル`);
  bad = await onAll(all, (t) => (document.querySelector('.poster [data-block="title"]')?.textContent ?? '').includes(t), TITLES.toi);
  ok('はじめは「問いかけ」のタイトル', bad.length === 0, bad.join(','));
  ok('タイトル（みつ）: いまは「3つのタイトル案を見比べる」', (await nowTask(m1)) === 'compare', String(await nowTask(m1)));
  await m1.page.click(`[data-variant=ketsuron] button[aria-label="${LABELS.ketsuron}をポスターでプレビュー"]`);
  ok('プレビューすると、した人のポスターだけ変わる', await until(m1.page, (t) => (document.querySelector('[data-testid=stage] .poster [data-block="title"]')?.textContent ?? '').includes(t), TITLES.ketsuron));
  await sleep(700);
  const others = await Promise.all([host, m2, m3, ph].map((c) => titleOf(c)));
  ok('ほかの 4 人のポスターは変わらない', others.every((t) => t.includes(TITLES.toi)), others.join(' / '));
  await shot(m1, '1-daimoku-trying');
  await textRule(m1, 'タイトル・プレビュー中');
  // 3 つとも見比べると、その行ができて、次の行（投票）が「いま」
  for (const id of ['katari', 'toi']) {
    await m1.page.click(`[data-variant=${id}] button[aria-label="${LABELS[id]}をポスターでプレビュー"]`);
    await sleep(500);
  }
  ok('3 つ見比べると「見比べる」ができて、いまは「投票する」', await until(m1.page, () => {
    const s = (t) => document.querySelector(`[data-testid=task-card] [data-task="${t}"]`)?.getAttribute('data-state');
    return s('compare') === 'done' && s('vote') === 'now';
  }, null, 6000), JSON.stringify(await taskStates(m1)));
  await m1.page.click('[data-testid=try-bar] >> text=やめる').catch(() => undefined);
  await guideHonest(pcs, 'タイトル・投票の前');
  const voteBtn = (c, id) => c.page.locator(`[data-variant=${id}] button:has-text("投票する"), [data-variant=${id}] button:has-text("投票済み")`);
  await voteBtn(m1, 'ketsuron').click();
  ok('投票すると「投票する」ができて、いまは「ホストがタイトルを決定します」', await until(m1.page, () => {
    const s = (t) => document.querySelector(`[data-testid=task-card] [data-task="${t}"]`)?.getAttribute('data-state');
    return s('vote') === 'done' && s('decide') === 'now';
  }, null, 6000), JSON.stringify(await taskStates(m1)));
  await voteBtn(m2, 'ketsuron').click();
  await voteBtn(m3, 'katari').click();
  await voteBtn(host, 'ketsuron').click();
  // スマホは票のカードで
  await tap(ph, `[data-testid=vote-card]:has-text("${LABELS.ketsuron}") button:has-text("投票する")`);
  bad = await onAll(all, () => {
    const v = window.__app.store.votes.value.title ?? {};
    const n = Object.values(v);
    return n.filter((x) => x === 'ketsuron').length === 4 && n.filter((x) => x === 'katari').length === 1;
  });
  ok('票（結論 4・語り 1）が、全員にそろう', bad.length === 0, bad.join(',') + JSON.stringify(await host.page.evaluate(() => window.__app.store.votes.value.title)));
  // 票の数は、カードの中の「4票」だけの文字（となりのアイコンの「+1」と続けて読まないよう、要素ごとに見る）
  bad = await onAll(pcs, () => [...(document.querySelector('[data-testid=panel-daimoku] [data-variant=ketsuron]')?.querySelectorAll('span') ?? [])].some((e) => /^4票/.test((e.textContent ?? '').trim())));
  ok('パソコンのカードに「4票」', bad.length === 0, bad.join(',') + ' ' + (await m1.page.evaluate(() => document.querySelector('[data-testid=panel-daimoku] [data-variant=ketsuron]')?.textContent ?? '')));
  // 人数の添え書き（スマホだけの人は数えない: パソコン 4 人のうち 4 人）
  ok('「投票する」の添え書きは、パソコンのメンバーで数える（4/4人が投票済み）', await until(m2.page, () => /4\/4人が投票済み/.test(document.querySelector('[data-testid=task-card] [data-task=vote]')?.textContent ?? ''), null, 5000), await m2.page.evaluate(() => document.querySelector('[data-testid=task-card] [data-task=vote]')?.textContent ?? ''));
  await shot(ph, '1-daimoku-vote');
  // タイトルのカード: どの画面の大きさでも、ボタンが右に切れない
  for (const c of pcs) {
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
    ok(`タイトルのカード（${c.name}・${c.view.width}×${c.view.height}）: ボタンが切れない`, clip.length === 0, clip.join(' / '));
    await shot(c, '1-daimoku-cards');
  }
  await guideHonest(pcs, 'タイトル・決定の前');
  ok('メンバーには「決定」のボタンが無い', (await m1.page.locator('[data-testid=decide-title]').count()) === 0);
  // タイトル案のプレビュー: メンバーの帯に「全員に反映」は無い（「投票 → ホストが決定」でしか決まらない）。主ボタンは「この案に投票」／「投票済み」
  await m3.page.click(`[data-variant=katari] button[aria-label="${LABELS.katari}をポスターでプレビュー"]`);
  await m3.page.waitForSelector('[data-testid=try-bar]');
  {
    const btns = await m3.page.evaluate(() => [...document.querySelectorAll('[data-testid=try-bar] button')].map((b) => (b.textContent ?? '').trim()));
    ok('タイトル案のプレビュー（メンバー）: 帯に「全員に反映」が無い', !btns.some((t) => t.includes('全員に反映')), btns.join(' / '));
    ok('タイトル案のプレビュー（メンバー）: 帯の主ボタンは「この案に投票」か「投票済み」', btns.some((t) => /この案に投票|投票済み/.test(t)), btns.join(' / '));
    await shot(m3, '1-member-title-preview');
  }
  // なな（m3）は、プレビューを開いたまま。ホストが決定する
  await host.page.click('[data-testid=decide-title]');
  ok('決定の前から開いていたプレビューは、決定で閉じる（メンバー）', await until(m3.page, () => !window.__app.ctx.trying.value && !document.querySelector('[data-testid=try-bar]'), null, 6000), await m3.page.evaluate(() => window.__app.ctx.trying.value?.label ?? 'なし'));
  // メンバーの画面から、決定を変える道が無い（店の側でも、ホストでない人の書きこみは捨てられる）
  await m3.page.evaluate(() => window.__app.store.setTitleVariant('katari'));
  await sleep(1500);
  ok('メンバーが店からタイトルを変えようとしても、決定は変わらない', (await host.page.evaluate(() => [window.__app.store.design.value.titleVariant, window.__app.store.meta.value?.decided?.title].join(','))) === 'ketsuron,ketsuron', await host.page.evaluate(() => [window.__app.store.design.value.titleVariant, window.__app.store.meta.value?.decided?.title].join(',')));
  // （守りがまだ無くて変わってしまったときは、このあとの確かめのために、ホストが戻す）
  await host.page.evaluate(() => window.__app.store.design.value.titleVariant !== 'ketsuron' && window.__app.store.setTitleVariant('ketsuron'));
  bad = await onAll(all, (t) => (document.querySelector('.poster [data-block="title"]')?.textContent ?? '').includes(t), TITLES.ketsuron);
  ok('ホストが決定すると、全員のポスターがそのタイトル', bad.length === 0, bad.join(','));
  bad = await onAll(all, () => window.__app.store.meta.value?.decided?.title === 'ketsuron');
  ok('決定（meta.decided.title）が全員に届く', bad.length === 0, bad.join(','));
  bad = await onAll(members, () => document.querySelector('[data-testid=task-card] [data-task=decide]')?.getAttribute('data-state') === 'done' || !!document.querySelector('[data-testid=task-card] [role=status]'));
  ok('メンバーの「ホストがタイトルを決定します」ができた', bad.length === 0, bad.join(','));
  ok('必須が全部できると、ホストの「いまやること」は 1 行にたたまれ、「準備ができました」', await until(host.page, () => /準備ができました/.test(document.querySelector('[data-testid=task-card] [role=status]')?.textContent ?? ''), null, 6000), String(await taskDoneLine(host)));
  ok('ホストの上のバーに「次のステップへ」', (await host.page.locator('[data-testid=room-bar] [data-guide=next-step]').count()) === 1);
  bad = await onAll(members, () => /このステップは完了です/.test(document.querySelector('[data-testid=task-card] [role=status]')?.textContent ?? ''), null, 6000);
  ok('メンバーは「このステップは完了です…」の 1 行', bad.length === 0, bad.join(','));
  await sleep(3800);
  const cel = await Promise.all(all.map(celebs));
  ok('お祝いは、全員に 1 回ずつ', cel.every((n) => n === 1), cel.join(','));
  // 読みこみ直した人の画面でも「決まった」
  await pullTips(m2);
  await m2.page.reload();
  ok('読みこみ直しても同じ人で入り直す', await until(m2.page, (n) => window.__app?.store.me.value?.name === n && !!document.querySelector('[data-testid=room-pc]'), 'きい', 20000));
  ok('読みこみ直した人の画面でも、タイトルは「決まった」', await until(m2.page, () => document.querySelector('[data-testid=task-card] [data-task=decide]')?.getAttribute('data-state') === 'done' || /このステップは完了です/.test(document.querySelector('[data-testid=task-card] [role=status]')?.textContent ?? ''), null, 12000), JSON.stringify(await taskStates(m2)));
  // 元に戻すと「決まっていない」に戻る → もう一度決定
  await host.page.click('[data-testid=undo]');
  bad = await onAll(all, (t) => (document.querySelector('.poster [data-block="title"]')?.textContent ?? '').includes(t), TITLES.toi);
  ok('「元に戻す」で、全員のタイトルが前に戻る', bad.length === 0, bad.join(','));
  bad = await onAll(members, () => {
    const s = document.querySelector('[data-testid=task-card] [data-task=decide]')?.getAttribute('data-state');
    return !!s && s !== 'done';
  });
  ok('元に戻すと、メンバーの「決定」の行は「まだ」に戻る', bad.length === 0, bad.join(','));
  await host.page.click('[data-testid=decide-title]');
  bad = await onAll(all, () => window.__app.store.meta.value?.decided?.title === 'ketsuron' && window.__app.store.design.value.titleVariant === 'ketsuron');
  ok('もう一度決定すると、全員に届く', bad.length === 0, bad.join(','));
  for (const c of all) await shot(c, '1-daimoku');
  await guideHonest(pcs, 'タイトル・決定のあと');
  await textRuleAll(all, 'タイトル');
  noNewErrors();

  // ═════ レイアウト ═════
  step(`${mode} / レイアウト`);
  await nextStep(host);
  bad = await onAll(pcs, () => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === 'narabe');
  ok('「次のステップへ」で、全員のパネルがレイアウト', bad.length === 0, bad.join(','));
  await stepCardShown(pcs, ph, 'レイアウト');
  for (const c of pcs) await dismissToasts(c);
  bad = await onAll(pcs, () => !!window.__app.ctx.editor.value && document.querySelector('[data-testid=stage] [data-editor]')?.getAttribute('data-editor') === 'editor', null, 15000);
  ok('編集の舞台が出て、操作口（ctx.editor）がつながっている', bad.length === 0, bad.join(','));
  // 見え方の道具が効く
  {
    const w0 = await m1.page.evaluate(() => document.querySelector('[data-testid=stage] .poster').getBoundingClientRect().width);
    await m1.page.click('[data-testid=stage-controls] button[aria-label="拡大"]');
    await sleep(400);
    const w1 = await m1.page.evaluate(() => document.querySelector('[data-testid=stage] .poster').getBoundingClientRect().width);
    await m1.page.click('[data-testid=stage-controls] button[aria-label="用紙全体を表示"]');
    await sleep(400);
    const w2 = await m1.page.evaluate(() => document.querySelector('[data-testid=stage] .poster').getBoundingClientRect().width);
    ok('「拡大」と「用紙全体を表示」が効く', w1 > w0 * 1.1 && Math.abs(w2 - w0) < 2, `${w0} → ${w1} → ${w2}`);
  }
  // 1280×600 と 1093×520 で、浮いている道具が重ならず、ポスターの下のふちを隠さない
  for (const c of [m1, m2]) {
    await c.page.evaluate(() => window.__app.ctx.tryOut({ label: 'レイアウト「プレビューの、少し長い名前のレイアウト」', patch: {}, apply: () => undefined }));
    await c.page.evaluate(() => window.__app.ctx.toast({ text: 'プレビューのお知らせ。左下に出ます', tone: 'info', ttl: 0 }));
    await sleep(500);
    await c.page.evaluate(() => window.__app.ctx.editor.value.fit());
    await sleep(400);
    const geo = await c.page.evaluate(() => {
      const r = (s) => document.querySelector(s)?.getBoundingClientRect();
      const tb = r('[data-testid=try-bar]');
      const ctl = r('[data-testid=stage-controls] > div');
      const toasts = [...document.querySelectorAll('[data-testid=stage] [data-testid=toasts] [role=status]')].map((e) => e.getBoundingClientRect());
      const sheet = r('[data-testid=stage] .poster');
      const hit = (a, b) => a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const st = document.querySelector('[data-testid=stage]').getBoundingClientRect();
      return {
        overlapBarControls: hit(tb, ctl),
        overlapToast: toasts.some((t) => hit(t, tb) || hit(t, ctl)),
        // 見え方の道具は舞台の右の縦の帯、プレビュー中の帯は下のふち。どちらもポスターに重ならない
        sheetBottomFree: sheet && tb && ctl ? !hit(sheet, tb) && !hit(sheet, ctl) : false,
        sheet: sheet && [Math.round(sheet.left), Math.round(sheet.top), Math.round(sheet.right), Math.round(sheet.bottom)],
        bar: tb && [Math.round(tb.left), Math.round(tb.top), Math.round(tb.right), Math.round(tb.bottom)],
        ctl: ctl && [Math.round(ctl.left), Math.round(ctl.top), Math.round(ctl.right), Math.round(ctl.bottom)],
        toastsLow: toasts.length > 0 && toasts.every((t) => t.top > st.top + st.height / 2),
      };
    });
    const vw = `${c.view.width}×${c.view.height}`;
    ok(`${vw}: プレビュー中の帯・見え方の道具・お知らせが重ならない`, !geo.overlapBarControls && !geo.overlapToast, JSON.stringify(geo));
    ok(`${vw}: 用紙全体を見ると、ポスターが道具（下の帯・右の縦の帯）に隠れない`, geo.sheetBottomFree, JSON.stringify(geo));
    ok(`${vw}: お知らせは舞台の左下（上半分にかからない）`, geo.toastsLow, JSON.stringify(geo));
    await shot(c, '2-floating');
    await c.page.evaluate(() => window.__app.ctx.stopTrying());
    await dismissToasts(c);
  }
  await sleep(300);
  await guideHonest(pcs, 'レイアウト・はじめ');

  // 向きのカード: 見こみ（文字サイズ）。入りきらない向きはプレビューだけで、投票・決定の相手にしない
  const scale0 = { host: await stageScale(host), kii: await stageScale(m2) };
  const portraitOver = (await m1.page.locator('[data-testid=preset-card][data-orientation=portrait][data-over=true]').count()) > 0;
  console.log(`  縦向きのカード: ${portraitOver ? '入りきらない' : '収まる'}`);
  ok('向きのカードが 2 枚（data-guide=orientation）', (await m1.page.locator('[data-guide=orientation] [data-testid=preset-card]').count()) === 2);
  await m1.page.click('[data-orientation=portrait] button[aria-label="縦向きをプレビュー"]');
  ok('縦向きをプレビューすると、自分のポスターだけ縦', await until(m1.page, () => document.querySelector('[data-testid=stage] .poster')?.getAttribute('data-orientation') === 'portrait', null, 15000));
  await until(m1.page, () => !/確認中/.test(window.__app.ctx.trying.value?.label ?? ''), null, 20000);
  ok('プレビューのあいだ、ほかの人は横のまま', (await Promise.all([host, m2, m3, ph].map(stageOrientation))).every((o) => o === 'landscape'));
  await shot(m1, '2-portrait-preview');
  await m1.page.click('[data-testid=try-bar] >> text=やめる').catch(() => undefined);
  if (portraitOver) {
    ok('縦が入りきらないとき: 「いまやること」は 1 行の ✓「この文章量では、横向きだけが収まります」', await until(m1.page, () => /横向きだけが収まります/.test(document.querySelector('[data-testid=task-card]')?.textContent ?? ''), null, 8000));
    ok('縦が入りきらないとき: 縦のカードに投票のボタンが無い', (await m1.page.locator('[data-orientation=portrait] [data-testid=preset-vote]').count()) === 0);
  } else {
    // 投票 → ホストが決定（横）
    for (const c of [m1, m2, m3, host]) await c.page.click('[data-orientation=landscape] [data-testid=preset-vote]');
    bad = await onAll(all, () => Object.values(window.__app.store.votes.value.orientation ?? {}).filter((x) => x === 'landscape').length === 4);
    ok('向きの票（横 4）が全員にそろう', bad.length === 0, bad.join(','));
    ok('メンバーには「向きを決定」のボタンが無い', (await m1.page.locator('[data-testid=decide-orientation]').count()) === 0);
    await m3.page.click('[data-orientation=portrait] button[aria-label="縦向きをプレビュー"]');
    await m3.page.waitForSelector('[data-testid=try-bar]');
    {
      const btns = await m3.page.evaluate(() => [...document.querySelectorAll('[data-testid=try-bar] button')].map((b) => (b.textContent ?? '').trim()));
      ok('向きのプレビュー（メンバー）: 帯に「全員に反映」が無い', !btns.some((t) => t.includes('全員に反映')), btns.join(' / '));
    }
    await host.page.click('[data-testid=decide-orientation]');
    ok('決定の前から開いていた向きのプレビューは、決定で閉じる（メンバー）', await until(m3.page, () => !window.__app.ctx.trying.value && !document.querySelector('[data-testid=try-bar]'), null, 6000), await m3.page.evaluate(() => window.__app.ctx.trying.value?.label ?? 'なし'));
    await m3.page.evaluate(async () => {
      const m = await import('/src/presets/layouts.ts');
      window.__app.store.applyPreset(m.LAYOUT_PRESETS.find((x) => x.orientation === 'portrait'));
    });
    await sleep(1500);
    ok('メンバーが店から向きを変えようとしても、決まった向きは変わらない', (await host.page.evaluate(() => window.__app.store.design.value.orientation)) === 'landscape');
    if ((await host.page.evaluate(() => window.__app.store.design.value.orientation)) !== 'landscape') {
      await host.page.click('[data-testid=undo]');
      await sleep(1500);
    }
    bad = await onAll(all, () => window.__app.store.meta.value?.decided?.orientation === 'landscape');
    ok('向きの決定（meta.decided.orientation）が全員に届く', bad.length === 0, bad.join(','));
    bad = await onAll(members, () => document.querySelector('[data-testid=task-card] [data-task=decide]')?.getAttribute('data-state') === 'done' || !!document.querySelector('[data-testid=task-card] [role=status]'), null, 6000);
    ok('メンバーの「ホストが向きを決定します」ができた', bad.length === 0, bad.join(','));
  }
  await guideHonest(pcs, 'レイアウト・向きのあと');

  // 本当のマウスで、ブロックを別の列へ（問い → 考察の上）。そのあいだ、ほかの人にカーソルと「並べ替え中」が見える
  {
    const t = await blockBox(m1, 'toi');
    const k = await blockBox(m1, 'kousatsu');
    const before = JSON.stringify((await design(m1)).layout);
    await glide(m1.page, { x: t.cx, y: t.cy }, { x: k.cx, y: k.y + Math.min(14, k.h * 0.2) }, 20, { release: false });
    await sleep(250);
    const seen = await onAll([host, m3], (u) => !!document.querySelector(`[data-ed-cursor="${u}"]`) && !!document.querySelector('[data-ed-lock="layout"]'), m1.uid, 6000);
    ok('動かしているあいだ、ほかの人にカーソルと「並べ替え中」が見える', seen.length === 0, seen.join(','));
    await shot(m3, '2-sees-arranging');
    await m1.page.mouse.move(k.cx, k.y + Math.min(14, k.h * 0.2));
    await sleep(80);
    await m1.page.mouse.up();
    bad = await onAll(all, (b) => JSON.stringify(window.__app.store.design.value.layout) !== b, before);
    ok('並べ替えが、全員の画面に届く', bad.length === 0, bad.join(','));
    const lj = await Promise.all(all.map(async (c) => JSON.stringify((await design(c)).layout)));
    ok('全員のレイアウトが同じ', lj.every((x) => x === lj[0]));
    bad = await onAll(all, () => Object.keys(window.__app.store.locks.value).length === 0, null, 8000);
    ok('離したら「並べ替え中」が消える', bad.length === 0, bad.join(','));
    ok('ブロックを動かすと、任意の「ブロックをドラッグして入れ替える」ができる', await until(m1.page, () => document.querySelector('[data-testid=task-card] [data-task=drag]')?.getAttribute('data-state') === 'done', null, 5000), JSON.stringify(await taskStates(m1)));
    // 最初の並びに戻す
    await m1.page.click('[data-testid=fine-toggle]').catch(() => undefined);
    await m1.page.locator('[data-testid=reset-layout]').scrollIntoViewIfNeeded().catch(() => undefined);
    await m1.page.click('[data-testid=reset-layout]');
    bad = await onAll(all, (b) => JSON.stringify(window.__app.store.design.value.layout) === b, before);
    ok('「最初の並びに戻す」が、全員に効く', bad.length === 0, bad.join(','));
    await m1.page.click('[data-testid=fine-toggle]').catch(() => undefined);
    for (const c of pcs) await dismissToasts(c);
  }
  // はみ出しを作って、パネルの「はみ出しを自動調整」1 回で直す
  {
    await host.page.evaluate(() => {
      const s = window.__app.store;
      s.setTypeScale(1.2);
      s.patchTheme({ density: 1.1 });
    });
    ok('大きくすると、目もりが「はみ出しています」と言う', await until(m2.page, () => (window.__app.ctx.metrics.value?.overflowY ?? 0) > 0 && /はみ出しています/.test(document.querySelector('[data-testid=fit-meter]')?.textContent ?? ''), null, 15000));
    ok('はみ出すと「用紙に収まっているか確認する」が「いま」', await until(m2.page, () => document.querySelector('[data-testid=task-card] [data-task=fit]')?.getAttribute('data-state') === 'now', null, 8000), JSON.stringify(await taskStates(m2)));
    const g = await guideState(m2);
    ok('はみ出したとき、光る相手は「はみ出しを自動調整」（パネルのボタン）', g.now === 'autofit' && (g.target?.count ?? 0) > 0, JSON.stringify(g));
    ok('「はみ出しを自動調整」は 1 か所だけ（「いまやること」の行にボタンを重ねない）', (await m2.page.locator('[data-testid=task-card] button', { hasText: 'はみ出しを自動調整' }).count()) === 0);
    await shot(m2, '2-overflow');
    const fitBtn = m2.page.locator('[data-testid=panel-narabe] [data-guide=autofit]');
    ok('「はみ出しを自動調整」が押せるようになる', await until(m2.page, () => [...document.querySelectorAll('[data-testid=panel-narabe] [data-guide=autofit]')].some((b) => !b.disabled && b.getAttribute('aria-busy') !== 'true'), null, 30000));
    const nHist = await m2.page.evaluate(() => window.__app.store.history.value.length);
    await fitBtn.first().scrollIntoViewIfNeeded();
    await fitBtn.first().click();
    ok('「はみ出しを自動調整」1 回で、用紙に収まる', await until(m2.page, () => (window.__app.ctx.metrics.value?.overflowY ?? 1) <= 0 && window.__app.ctx.metrics.value.fontsReady, null, 10000), String(await m2.page.evaluate(() => window.__app.ctx.metrics.value?.overflowY)));
    const top = await m2.page.evaluate(() => { const h = window.__app.store.history.value[0]; return h && { kind: h.kind, label: h.label, n: window.__app.store.history.value.length }; });
    ok('履歴は 1 件増える（大きさの変更）', top?.kind === 'size' && (top.n === nHist + 1 || nHist >= 20), JSON.stringify(top));
    ok('ほかの人には「きいさんが…しました」と出る', await until(m1.page, () => /きいさんが.+しました/.test(document.querySelector('[data-testid=toasts]')?.textContent ?? ''), null, 6000));
    ok('収まると「用紙に収まっているか確認する」ができる', await until(m2.page, () => document.querySelector('[data-testid=task-card] [data-task=fit]')?.getAttribute('data-state') === 'done' || !!document.querySelector('[data-testid=task-card] [role=status]'), null, 8000));
    await sleep(1500);
    const rows = await checkRows(m2);
    ok('収めたあと、仕上げの「用紙に収まっている」が ok', rows.fits?.state === 'ok', JSON.stringify(rows.fits));
    ok('収めたあと、仕上げの「文字が読める大きさ」が ok', rows.bodySize?.state === 'ok', JSON.stringify(rows.bodySize));
    const v = await scaleNear(host, scale0.host);
    ok('見え方（ホスト）: はみ出しが消えたら、倍率がはじめと同じ（±1%）', Math.abs(v - scale0.host) <= scale0.host * 0.01, `${v} / ${scale0.host}`);
    bad = await onAll(all, (scale) => window.__app.store.design.value.type.scale === scale, (await design(m2)).type.scale);
    ok('直した大きさが、全員にそろう', bad.length === 0, bad.join(','));
  }
  await guideHonest(pcs, 'レイアウト・おわり');
  for (const c of all) await shot(c, '2-narabe');
  await textRuleAll(all, 'レイアウト');
  noNewErrors();

  // ═════ スタイル ═════
  step(`${mode} / スタイル`);
  await nextStep(host);
  bad = await onAll(pcs, () => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === 'funiki');
  ok('全員のパネルがスタイル', bad.length === 0, bad.join(','));
  await stepCardShown(pcs, ph, 'スタイル');
  for (const c of pcs) await dismissToasts(c);
  const galleryOrder = (c) => c.page.evaluate(() => [...document.querySelectorAll('[data-testid=theme-gallery] [data-theme]')].map((e) => e.getAttribute('data-theme')).join(','));
  const order0 = await galleryOrder(m1);
  ok('スタイルの一覧が出る', order0.split(',').length >= 8, order0);
  ok('スタイル（みつ）: いまは「スタイルを選んで、ポスターで確認する」', (await nowTask(m1)) === 'preview', String(await nowTask(m1)));
  await guideHonest(pcs, 'スタイル・はじめ');
  // プレビュー（文字を合わせて）
  const appliedPaper = await m1.page.evaluate(() => getComputedStyle(document.querySelector('[data-testid=stage] .poster')).backgroundColor);
  await m1.page.click('[data-theme=mint] button[aria-label="ミントをプレビュー"]');
  ok('スタイルをプレビューすると、収まる大きさに合わせる', await until(m1.page, () => /^スタイル「/.test(window.__app.ctx.trying.value?.label ?? '') && !/確認中/.test(window.__app.ctx.trying.value?.label ?? ''), null, 25000), await m1.page.evaluate(() => window.__app.ctx.trying.value?.label ?? ''));
  await sleep(400);
  ok('プレビューのあいだ、ほかの人のポスターは変わらない', (await design(host)).theme.id !== 'mint');
  ok('プレビューすると「スタイルを選んで…」ができて、いまは「♡をつける」', await until(m1.page, () => {
    const s = (t) => document.querySelector(`[data-testid=task-card] [data-task="${t}"]`)?.getAttribute('data-state');
    return s('preview') === 'done' && s('like') === 'now';
  }, null, 6000), JSON.stringify(await taskStates(m1)));
  // 「反映前と比べる」: 押しているあいだだけ、いまみんなに見えているポスター。離すとプレビュー。何も同期しない
  {
    const previewPaper = await m1.page.evaluate(() => getComputedStyle(document.querySelector('[data-testid=stage] .poster')).backgroundColor);
    const hist0 = await host.page.evaluate(() => window.__app.store.history.value.length);
    const d0 = JSON.stringify(await design(host));
    const cmp = m1.page.locator('[data-testid=try-compare]');
    ok('プレビュー中の帯に「反映前と比べる」', (await cmp.count()) === 1);
    const box = await cmp.boundingBox();
    await m1.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await m1.page.mouse.down();
    const during = await until(m1.page, (p) => document.querySelector('[data-testid=stage-host]')?.getAttribute('data-comparing') === 'true' && getComputedStyle(document.querySelector('[data-testid=stage] .poster')).backgroundColor === p, appliedPaper, 4000);
    await shot(m1, '3-compare-down');
    ok('押しているあいだは、反映前のポスター（いまみんなに見えているもの）', during, `${appliedPaper} / ${await m1.page.evaluate(() => getComputedStyle(document.querySelector('[data-testid=stage] .poster')).backgroundColor)}`);
    ok('押しているあいだ「反映前のポスターを表示しています」', await m1.page.evaluate(() => /反映前のポスターを表示しています/.test(document.querySelector('[data-testid=compare-note]')?.textContent ?? '')));
    await m1.page.mouse.up();
    const after = await until(m1.page, (p) => !document.querySelector('[data-testid=stage-host]')?.getAttribute('data-comparing') && getComputedStyle(document.querySelector('[data-testid=stage] .poster')).backgroundColor === p, previewPaper, 4000);
    ok('離すと、プレビューに戻る', after && (await m1.page.evaluate(() => window.__app.ctx.trying.value?.patch.theme?.id === 'mint')));
    await sleep(600);
    ok('「反映前と比べる」は何も同期しない（ほかの人のデザイン・履歴が変わらない）', JSON.stringify(await design(host)) === d0 && (await host.page.evaluate(() => window.__app.store.history.value.length)) === hist0);
    // キーボード: Space を押しているあいだ
    await m1.page.locator('[data-testid=stage]').hover().catch(() => undefined);
    await m1.page.keyboard.down('Space');
    const kDown = await until(m1.page, () => document.querySelector('[data-testid=stage-host]')?.getAttribute('data-comparing') === 'true', null, 2000);
    await m1.page.keyboard.up('Space');
    const kUp = await until(m1.page, () => !document.querySelector('[data-testid=stage-host]')?.getAttribute('data-comparing'), null, 2000);
    ok('Space を押しているあいだも比べられる（離すと戻る）', kDown && kUp, `${kDown}/${kUp}`);
  }
  // プレビューの帯の〔‹〕〔›〕で、並びの次・前をプレビュー → ミントに戻って反映
  {
    const tid = () => m1.page.evaluate(() => window.__app.ctx.trying.value?.patch.theme?.id ?? null);
    ok('プレビューの帯に〔‹〕〔›〕', (await m1.page.locator('[data-testid=try-bar] [data-testid=try-next]').count()) === 1 && (await m1.page.locator('[data-testid=try-bar] [data-testid=try-prev]').count()) === 1);
    await m1.page.click('[data-testid=try-next]');
    ok('〔›〕で、次のスタイルをプレビュー（自分だけ）', await until(m1.page, () => { const t = window.__app.ctx.trying.value; return !!t && t.patch.theme?.id !== 'mint' && !/確認中/.test(t.label); }, null, 20000), String(await tid()));
    const nextId = await tid();
    await sleep(300);
    ok('次をプレビューしても、ほかの人のポスターは変わらない', (await design(host)).theme.id !== nextId || nextId === null);
    await m1.page.click('[data-testid=try-prev]');
    ok('〔‹〕で、もとのスタイル（ミント）に戻る', await until(m1.page, () => { const t = window.__app.ctx.trying.value; return t?.patch.theme?.id === 'mint' && !/確認中/.test(t.label); }, null, 20000), String(await tid()));
  }
  // ♡: みつ・なな → レモン、きい → ミント。「みんなの♡」の数と、下の一覧の順番
  const likeBtn = (c, id) => c.page.locator(`[data-theme=${id}] button[aria-pressed][aria-label*="♡"]`).first();
  await likeBtn(m1, 'lemon').click();
  await likeBtn(m3, 'lemon').click();
  await likeBtn(m2, 'mint').click();
  const likeCount = (id) => `(() => { const e = document.querySelector('[data-testid=likes-row] [data-like-id*="${id}"]'); const m = /♡(\\d+)/.exec(e?.querySelector('[aria-label]')?.getAttribute('aria-label') ?? e?.textContent ?? ''); return m ? Number(m[1]) : 0; })()`;
  bad = await onAll(pcs, new Function(`return ${likeCount('lemon')} === 2 && ${likeCount('mint')} === 1`), null, 8000);
  ok('「みんなの♡」: レモン 2・ミント 1（全員の画面）', bad.length === 0, bad.join(',') + ' ' + (await host.page.evaluate(() => document.querySelector('[data-testid=likes-row]')?.textContent ?? 'なし')));
  ok('♡をつけると「♡をつける」ができる', await until(m1.page, () => document.querySelector('[data-testid=task-card] [data-task=like]')?.getAttribute('data-state') === 'done', null, 5000), JSON.stringify(await taskStates(m1)));
  ok('♡の添え書きは、パソコンのメンバーで数える（3/4人が♡をつけました。♡は絵で出るので文字には無い）', await until(m1.page, () => /3\/4人が♡?をつけました/.test(document.querySelector('[data-testid=task-card] [data-task=like]')?.textContent ?? ''), null, 5000), await m1.page.evaluate(() => document.querySelector('[data-testid=task-card] [data-task=like]')?.textContent ?? ''));
  ok('♡がついても、下の一覧の順番は動かない', (await galleryOrder(m1)) === order0);
  await shot(m1, '3-likes');
  // 1 人（なな）が抜けると、その人の♡は数えない。入り直すと、また数える
  await pullTips(m3);
  // 同じ端末（同じブラウザ）で入り直す: 窓を閉じても、ブラウザ（コンテキスト = localStorage）は残す。
  // （本物のデータベースでは 1 人 1 つのコンテキストなので、新しいコンテキストで開くと別の人になってしまう）
  const m3ctx = m3.page.context();
  await m3.page.close();
  bad = await onAll([host, m1, m2], (u) => !window.__app.store.members.value.some((m) => m.uid === u), m3.uid, 20000);
  ok('抜けた人は、全員の画面のメンバーから消える', bad.length === 0, bad.join(','));
  bad = await onAll([host, m1, m2], new Function(`return ${likeCount('lemon')} === 1`), null, 8000);
  ok('「みんなの♡」: 抜けた人の♡は数えない（レモン 1）', bad.length === 0, bad.join(',') + ' ' + (await host.page.evaluate(() => document.querySelector('[data-testid=likes-row]')?.textContent ?? 'なし')));
  ok('抜けた人がいても、下の一覧の順番は動かない', (await galleryOrder(m1)) === order0);
  {
    const p = await m3ctx.newPage();
    await p.setViewportSize(VIEW.m3);
    m3.page = p;
    watch(m3);
    await m3.page.goto(`${base}/${as(uid('nana'))}${hash}`);
    // 同じ端末で入り直すと、名前とアイコンを覚えている（覚えていなければ、もう一度入る）
    const back = await until(m3.page, () => !!document.querySelector('[data-testid=room-pc]') || !!document.querySelector('[data-testid=join]'), null, 20000);
    if (back && (await m3.page.locator('[data-testid=join]').count())) await join(m3, 'なな', 'かっぱ');
    ok('抜けた人が入り直せる', await until(m3.page, () => !!document.querySelector('[data-testid=room-pc]') && window.__app.store.me.value !== null, null, 20000));
    ok('入り直した人は、スタイルのパネル', await panelIs(m3, 'funiki', 12000));
    bad = await onAll(pcs, new Function(`return ${likeCount('lemon')} === 2`), null, 10000);
    ok('入り直すと、その人の♡をまた数える（レモン 2）', bad.length === 0, bad.join(','));
    ok('入り直した人の画面でも、タイトルの決定は残っている', await m3.page.evaluate(() => window.__app.store.meta.value?.decided?.title === 'ketsuron'));
    await dismissToasts(m3);
  }
  await m1.page.click('[data-testid=try-bar] >> text=全員に反映');
  bad = await onAll(all, () => window.__app.store.design.value.theme.id === 'mint');
  ok('反映すると、全員のポスターがミント', bad.length === 0, bad.join(','));
  ok('反映したあと、用紙に収まっている', await until(m1.page, () => (window.__app.ctx.metrics.value?.overflowY ?? 1) <= 0, null, 10000));
  ok('測る係は 1 つだけ（小さな絵と共用）', (await m1.page.evaluate(() => document.querySelectorAll('[data-poster-probe]').length)) <= 1);
  bad = await onAll([host, m2, m3], () => {
    const s = document.querySelector('[data-testid=task-card] [data-task=apply]')?.getAttribute('data-state');
    return s === 'done' || !!document.querySelector('[data-testid=task-card] [role=status]');
  }, null, 8000);
  ok('だれかが反映すると、全員の「決まったら『全員に反映』」ができる', bad.length === 0, bad.join(','));
  await guideHonest(pcs, 'スタイル・反映のあと');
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
    const fig0 = (await design(m1)).figure.maxScale;
    const up = (d) => Math.round((fig0 + d <= 1.3 ? fig0 + d : Math.max(0.95, fig0 - d)) * 100) / 100;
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
    await textRuleAll(pcs, 'スタイル・お知らせ');
  }
  // 1 人を読みこみ直す（ステップの途中）
  await pullTips(m2);
  await m2.page.reload();
  ok('読みこみ直しても同じ人で入り直す（スタイル）', await until(m2.page, (n) => window.__app?.store.me.value?.name === n && !!document.querySelector('[data-testid=room-pc]'), 'きい', 20000));
  ok('読みこみ直しても、スタイルのパネル', await panelIs(m2, 'funiki', 12000));
  ok('読みこみ直しても、スタイルはミント', await until(m2.page, () => window.__app.store.design.value.theme.id === 'mint'));
  await dismissToasts(m2);
  // 部分ごとに調整: ポスターの見出しを押す → ポップオーバー → 下線 → 反映
  await m2.page.click('[data-guide=look-tabs] [role=radio] >> text="部分ごと"');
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
  ok('ポスターの見出しを押すと、その選択肢が出る', !!hp && (await until(m2.page, () => window.__app.ctx.pickedPart.value?.part === 'heading' && !!document.querySelector('[data-testid=part-popover]'), null, 5000)));
  await shot(m2, '3-part-popover');
  const headBefore = (await design(m2)).theme.heading;
  const choice = headBefore === 'underline' ? 'band' : 'underline';
  const choiceTitle = choice === 'underline' ? '下線' : '帯';
  await m2.page.click(`[data-testid=part-popover] [data-row=heading] button[title="${choiceTitle}"]`).catch(() => undefined);
  ok('選ぶと、自分だけプレビュー中', await until(m2.page, () => !!window.__app.ctx.trying.value, null, 4000));
  await m2.page.keyboard.press('Escape');
  await m2.page.click('[data-testid=try-bar] >> text=全員に反映');
  bad = await onAll(all, (h) => window.__app.store.design.value.theme.heading === h, choice);
  ok('反映すると、全員の見出しが変わる', bad.length === 0, bad.join(','));
  await m2.page.click('[data-guide=look-tabs] [role=radio] >> text="一覧"');
  for (const c of pcs) await dismissToasts(c);
  // 言葉でリクエスト（練習用の描き役）→ 3 つの案 → プレビュー → 反映
  await m1.page.fill('[data-testid=panel-funiki] [data-testid=ask] input', 'あったかい感じ');
  await m1.page.keyboard.press('Enter');
  ok('言葉でリクエストすると、3 つの案が出る', await until(m1.page, () => document.querySelectorAll('[data-testid=ask-request]:first-child [data-testid=ask-theme-card]').length === 3, null, 40000));
  bad = await onAll([host, m2, m3], () => document.querySelectorAll('[data-testid=ask-request]:first-child [data-testid=ask-theme-card]').length === 3, null, 15000);
  ok('ほかの人にも、同じ 3 つの案', bad.length === 0, bad.join(','));
  await shot(m1, '3-ask-cards');
  await m1.page.click('[data-testid=ask-request]:first-child [data-testid=ask-theme-card] >> nth=0 >> button[aria-pressed]');
  ok('案を押すと、プレビューできる', await until(m1.page, () => /スタイル「/.test(window.__app.ctx.trying.value?.label ?? '') && !/確認中/.test(window.__app.ctx.trying.value?.label ?? ''), null, 20000));
  const paper = await m1.page.evaluate(() => window.__app.ctx.trying.value.patch.theme.palette.paper);
  await m1.page.click('[data-testid=try-bar] >> text=全員に反映');
  bad = await onAll(all, (p) => window.__app.store.design.value.theme.palette.paper === p, paper);
  ok('反映すると、全員のポスターの色が変わる', bad.length === 0, bad.join(','));
  for (const c of pcs) await dismissToasts(c);
  // おまかせ
  const nOm = await m2.page.evaluate(() => window.__app.store.requests.value.length);
  await m2.page.click('[data-testid=panel-funiki] [data-testid=ask] button[aria-label="おまかせでリクエスト"]');
  await until(m2.page, (n) => window.__app.store.requests.value.length > n, nOm, 5000);
  const om = await m2.page.evaluate(() => window.__app.store.requests.value.map((r) => ({ t: r.text })).slice(0, 1));
  ok('何も書かずに送ると、おまかせ', om[0]?.t === '', JSON.stringify(om));
  ok('おまかせでも、案が 3 つ', await until(m2.page, () => document.querySelectorAll('[data-testid=ask-request]:first-child [data-testid=ask-theme-card]').length === 3, null, 40000));
  // 「文章を変えて」と頼むと「文章はここでは変更できません」と答える（この文だけは「文章は」で始まってよい）
  {
    const n = await m3.page.evaluate(() => window.__app.store.requests.value.length);
    await m3.page.fill('[data-testid=panel-funiki] [data-testid=ask] input', '文章をもっと短くして');
    await m3.page.keyboard.press('Enter');
    await until(m3.page, (k) => window.__app.store.requests.value.length > k, n, 5000);
    ok('文章を変えるリクエストには「文章はここでは変更できません」と答える', await until(m3.page, () => /文章はここでは変更できません/.test(document.querySelector('[data-testid=ask-request]:first-child')?.textContent ?? ''), null, 40000), await m3.page.evaluate(() => (document.querySelector('[data-testid=ask-request]:first-child')?.textContent ?? '').slice(0, 120)));
    await textRule(m3, 'スタイル・文章を変えるリクエストのあと');
  }

  // 1 人を 10 秒、回線から外す。そのあいだにほかの人が変える
  await setOnline(m1, false, mode);
  ok('回線が切れると、静かに「再接続中」と出る', await until(m1.page, () => !!document.querySelector('[data-testid=room-bar] [aria-label="再接続中"]'), null, 15000));
  ok('切れているあいだ、その人の「元に戻す」は押せない', await until(m1.page, () => {
    const b = document.querySelector('[data-testid=undo]');
    return !!b && (b.disabled || b.getAttribute('aria-disabled') === 'true') && window.__app.store.history.value.length > 0;
  }, null, 8000));
  {
    const before = JSON.stringify(await design(m1));
    await m1.page.locator('[data-testid=undo]').click({ force: true, timeout: 2000 }).catch(() => undefined);
    await sleep(600);
    ok('押そうとしても、何も変わらない', JSON.stringify(await design(m1)) === before);
  }
  await shot(m1, '3-offline');
  await host.page.evaluate(() => window.__app.store.patchTheme({ density: 0.96 }));
  await likeBtn(m3, 'lemon').click();
  await sleep(10000);
  await setOnline(m1, true, mode);
  ok('戻ると、つながっている', await until(m1.page, () => !document.querySelector('[data-testid=room-bar] [aria-label="再接続中"]'), null, 30000));
  ok('つながると、その人の「元に戻す」が押せる', await until(m1.page, () => {
    const b = document.querySelector('[data-testid=undo]');
    return !!b && !b.disabled && b.getAttribute('aria-disabled') !== 'true';
  }, null, 15000));
  const want = JSON.stringify(await design(host));
  ok('戻った人のデザインが、ほかの人と同じになる', await until(m1.page, (w) => JSON.stringify(window.__app.store.design.value) === w, want, 30000));
  ok('戻った人の♡も、そろう', await until(m1.page, (u) => !(window.__app.store.likes.value['theme:lemon'] ?? []).includes(u), m3.uid, 15000));
  for (const c of all) await shot(c, '3-funiki');
  await guideHonest(pcs, 'スタイル・おわり');
  await textRuleAll(all, 'スタイル');
  noNewErrors();

  // ═════ イラスト ═════
  step(`${mode} / イラスト`);
  await nextStep(host);
  bad = await onAll(pcs, () => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === 'sushi');
  ok('全員のパネルがイラスト', bad.length === 0, bad.join(','));
  await stepCardShown(pcs, ph, 'イラスト');
  for (const c of pcs) await dismissToasts(c);
  bad = await onAll(pcs, () => ['add-phone', 'add-ask', 'add-file'].every((t) => !!document.querySelector(`[data-testid=panel-sushi] [data-testid=${t}]`)), null, 8000);
  ok('イラストが 0 個でも、3 つの入口がパネルに出ている', bad.length === 0, bad.join(','));
  ok('「イラストを用意する」の行は文だけ（入口のボタンを重ねない）', (await m1.page.locator('[data-testid=task-card] [data-task=add] button:not([aria-label="押す場所まで移動"])').count()) === 0);
  ok('協力者の呼び方の行にもボタンを重ねない（パネルの切りかえだけ）', (await m1.page.locator('[data-testid=task-card] [data-task=names] button').count()) === 0);
  await guideHonest(pcs, 'イラスト・はじめ');
  // ホストを読みこみ直す（ホストのまま・受け付けが続く）
  await pullTips(host);
  await host.page.reload();
  ok('ホストが読みこみ直しても、ホストのまま', await until(host.page, () => window.__app?.store.isHost.value === true && !!document.querySelector('[data-testid=host-entry]'), null, 20000));
  ok('ホストが読みこみ直しても、受け付けが続く', (await onAll(all, () => window.__app.store.helperAlive.value, null, 25000)).length === 0);
  await panelIs(host, 'sushi');
  // タッチの棚: 選ぶ → 全員の画面で選ばれた印 → リクエスト → そのタッチの絵が一覧に入る
  {
    const shelf = m1.page.locator('[data-testid=style-shelf] [data-style-id=clay]');
    await shelf.scrollIntoViewIfNeeded();
    await shelf.click();
    bad = await onAll(all, () => window.__app.store.artStyle.value?.sampleId === 'clay', null, 10000);
    ok('タッチ（ねんど）を選ぶと、全員のルームのタッチになる', bad.length === 0, bad.join(','));
    bad = await onAll(pcs, () => /ねんど/.test(document.querySelector('[data-testid=art-style]')?.textContent ?? '') || !!document.querySelector('[data-testid=style-shelf] [data-style-id=clay][aria-pressed=true], [data-testid=style-shelf] [data-style-id=clay][aria-checked=true]'), null, 10000);
    ok('全員の画面で、選んだタッチに印', bad.length === 0, bad.join(','));
    await shot(m3, '4-art-style');
    const nReq = await m1.page.evaluate(() => window.__app.store.requests.value.length);
    await m1.page.locator('[data-ask-drop] input').fill('まぐろ');
    await m1.page.keyboard.press('Enter');
    await until(m1.page, (n) => window.__app.store.requests.value.length === n + 1, nReq, 6000);
    const reqId = await m1.page.evaluate(() => window.__app.store.requests.value[0].id);
    ok('タッチを選んだあとのリクエストに、絵の案が出る', await until(m1.page, (id) => document.querySelectorAll(`[data-testid=ask-results] [data-req="${id}"] [data-testid=ask-image-card]`).length >= 1, reqId, 60000));
    const styles = await m1.page.evaluate((id) => (window.__app.store.options.value[id]?.cards ?? []).filter((c) => c.kind === 'image').map((c) => c.style?.label ?? ''), reqId);
    ok('出た絵は、どれも選んだタッチ（ねんど）', styles.length > 0 && styles.every((l) => l === 'ねんど'), JSON.stringify(styles));
    // リクエストで描いた絵は、描けた時点でルームのイラストになる（一覧に入る）。押すとポスターに置く
    const cardAssets = await m1.page.evaluate((id) => (window.__app.store.options.value[id]?.cards ?? []).filter((c) => c.kind === 'image').map((c) => c.assetId), reqId);
    bad = await onAll(all, (ids) => ids.length > 0 && ids.every((i) => window.__app.store.assets.value.some((a) => a.id === i)), cardAssets, 12000);
    ok('そのタッチの絵が、全員のルームのイラストに入る', bad.length === 0, bad.join(',') + JSON.stringify(cardAssets));
    bad = await onAll(pcs, (ids) => ids.every((i) => !!document.querySelector(`[data-testid=lane-strip] [data-asset-id="${i}"]`)), cardAssets, 12000);
    ok('そのタッチの絵が、全員のパソコンのイラスト一覧に出る', bad.length === 0, bad.join(','));
    const nSt = await m1.page.evaluate(() => Object.keys(window.__app.store.design.value.stickers).length);
    await m1.page.evaluate((id) => document.querySelector(`[data-testid=ask-results] [data-req="${id}"]`)?.scrollIntoView({ block: 'center' }), reqId);
    await m1.page.click(`[data-testid=ask-results] [data-req="${reqId}"] [data-testid=ask-image-card] >> nth=0 >> button >> nth=0`);
    bad = await onAll(all, (n) => Object.keys(window.__app.store.design.value.stickers).length === n + 1, nSt, 12000);
    ok('案を押すと、全員のポスターに置かれる', bad.length === 0, bad.join(','));
    ok('イラストができて置かれると、「イラストを用意する」ができる（全部できたら 1 行にたたむ）', await until(m2.page, () => document.querySelector('[data-testid=task-card] [data-task=add]')?.getAttribute('data-state') === 'done' || /このステップは完了です/.test(document.querySelector('[data-testid=task-card] [role=status]')?.textContent ?? ''), null, 8000), JSON.stringify(await taskStates(m2)));
    await shot(m1, '4-art-request');
  }
  // スマホで撮る
  const linePhoto = await makePhoto(ph.page, 'line', { w: 1200, h: 1600, tilt: 7 });
  await tap(ph, '[data-testid=shoot]');
  await ph.page.waitForSelector('[data-testid=cutout-camera-input]', { state: 'attached', timeout: 15000 });
  // スマホを横にしても、撮る画面は消えない（パソコンのルームにならない）
  await ph.page.setViewportSize({ width: 844, height: 390 });
  await sleep(500);
  ok('スマホを横にしても、スマホのルームと撮る画面のまま', await ph.page.evaluate(() => !!document.querySelector('[data-testid=phone-room]') && !!document.querySelector('[data-testid=cutout-camera-input]') && !document.querySelector('[data-testid=room-pc]')));
  await shot(ph, '4-phone-rotated');
  await ph.page.setViewportSize(PHONE);
  await sleep(300);
  await ph.page.setInputFiles('[data-testid=cutout-camera-input]', fileOf('IMG_0001.jpg', linePhoto));
  ok('スマホ: 仕上がり（または角）の画面になる', await until(ph.page, () => !!document.querySelector('[data-testid=cutout-sheet] [data-step=result], [data-testid=cutout-sheet] [data-step=corners]'), null, 20000));
  ok('スマホ: 切り抜きの作業役（Worker）が動いて、仕上がりが出る', await until(ph.page, () => !!document.querySelector('[data-testid=cutout-preview] canvas') || !!document.querySelector('[data-testid=corner-editor]'), null, 15000));
  await shot(ph, '4-phone-adjust');
  await textRule(ph, 'イラスト・撮影');
  for (let i = 0; i < 3 && !(await ph.page.locator('[data-testid=cutout-name]').count()); i += 1) {
    await ph.page.waitForSelector('[data-testid=cutout-next]:not([disabled])', { timeout: 15000 });
    await tap(ph, '[data-testid=cutout-next]');
    await until(ph.page, () => !!document.querySelector('[data-testid=cutout-name]'), null, 4000);
  }
  await ph.page.waitForSelector('[data-testid=cutout-name]');
  await ph.page.fill('[data-testid=cutout-name]', 'えびの線');
  await tap(ph, '[data-testid=cutout-submit]');
  ok('スマホ: できた', await until(ph.page, () => !!document.querySelector('[data-testid=cutout-done]'), null, 25000));
  await shot(ph, '4-phone-arrived');
  bad = await onAll(pcs, () => [...document.querySelectorAll('[data-testid=lane-strip] [data-asset-id]')].some((b) => (b.getAttribute('aria-label') ?? '').startsWith('えびの線')), null, 20000);
  ok('スマホで撮った絵が、全員のイラスト一覧に届く', bad.length === 0, bad.join(','));
  await sleep(700);
  await tap(ph, '[data-testid=cutout-finish]');
  const lineId = await m1.page.evaluate(() => window.__app.store.assets.value.find((a) => a.label === 'えびの線')?.id);

  // パソコンのメンバー（みつ）が、自分の QR で自分のスマホをカメラとしてつなぐ:
  // 名前を聞かれない・メンバーの数が増えない・投票の数に入らない・撮ったイラストがその人のものとして一覧に出る
  {
    await m1.page.click('[data-testid=panel-sushi] [data-testid=add-phone]');
    await m1.page.waitForSelector('[data-testid=cam-qr]', { timeout: 8000 }).catch(() => undefined);
    const camUrl = await m1.page.evaluate(() => document.querySelector('[data-testid=cam-qr] [title^=http]')?.getAttribute('title') ?? '');
    await shot(m1, '4-cam-qr');
    await m1.page.click('[data-testid=cam-close]').catch(() => undefined);
    ok('「スマホで撮る」の QR は、自分のスマホをつなぐリンク（m=cam と、つなぐ相手 o=）', /[#&]m=cam/.test(camUrl) && /[#&]o=/.test(camUrl), camUrl.replace(/k=[^&]+/, 'k=…'));
    const cam = await mk('mitsu-cam', 'phone');
    const camHash = camUrl.slice(camUrl.indexOf('#'));
    await cam.page.goto(`${base}/${as(uid('mitsucam'))}${camHash}`);
    const sawJoin = await until(cam.page, () => !!document.querySelector('[data-testid=join]'), null, 4000);
    ok('つないだスマホ: 名前とアイコンを聞かれない', !sawJoin);
    ok('つないだスマホ: すぐ撮影の画面', await until(cam.page, () => !!document.querySelector('[data-testid=cutout-sheet], [data-testid=cutout-camera-input]'), null, 15000));
    await shot(cam, '4-cam-phone');
    bad = await onAll(all, () => window.__app.store.members.value.length === 5, null, 8000);
    ok('つないだスマホは、メンバーの数に入らない（5 人のまま）', bad.length === 0, bad.join(','));
    ok('つないだスマホには、投票の欄が出ない', (await cam.page.locator('[data-testid=vote-card]').count()) === 0);
    const camPhoto = await makePhoto(cam.page, 'line', { w: 1200, h: 1600, tilt: 3 });
    await cam.page.waitForSelector('[data-testid=cutout-camera-input]', { state: 'attached', timeout: 10000 }).catch(() => undefined);
    await cam.page.setInputFiles('[data-testid=cutout-camera-input]', fileOf('IMG_0009.jpg', camPhoto)).catch(() => undefined);
    for (let i = 0; i < 3 && !(await cam.page.locator('[data-testid=cutout-name]').count()); i += 1) {
      await cam.page.waitForSelector('[data-testid=cutout-next]:not([disabled])', { timeout: 15000 }).catch(() => undefined);
      await tap(cam, '[data-testid=cutout-next]').catch(() => undefined);
      await until(cam.page, () => !!document.querySelector('[data-testid=cutout-name]'), null, 4000);
    }
    await cam.page.fill('[data-testid=cutout-name]', 'みつのスマホの絵').catch(() => undefined);
    await tap(cam, '[data-testid=cutout-submit]').catch(() => undefined);
    bad = await onAll(pcs, (u) => window.__app.store.assets.value.some((a) => a.label === 'みつのスマホの絵' && a.by === u), m1.uid, 25000);
    ok('つないだスマホで撮ったイラストは、みつのものとして全員の一覧に出る', bad.length === 0, bad.join(',') + ' ' + JSON.stringify(await m1.page.evaluate(() => window.__app.store.assets.value.filter((a) => a.label === 'みつのスマホの絵').map((a) => a.by))));
    await cam.page.close();
  }
  // パソコンで色つきの絵を取りこむ（パネルの「画像を追加」）
  const colorPhoto = await makePhoto(m1.page, 'color', { tilt: 4 });
  await m1.page.click('[data-testid=panel-sushi] [data-testid=add-file]');
  await m1.page.waitForSelector('[data-testid=cutout-sheet]');
  await m1.page.setInputFiles('[data-testid=cutout-file-input]', fileOf('color.jpg', colorPhoto));
  ok('パソコン: 仕上がり（または角）の画面', await until(m1.page, () => !!document.querySelector('[data-testid=cutout-sheet] [data-step=result], [data-testid=cutout-sheet] [data-step=corners]'), null, 20000));
  await textRule(m1, 'イラスト・画像を追加');
  for (let i = 0; i < 3 && !(await m1.page.locator('[data-testid=cutout-name]').count()); i += 1) {
    await m1.page.click('[data-testid=cutout-next]');
    await until(m1.page, () => !!document.querySelector('[data-testid=cutout-name]'), null, 4000);
  }
  await m1.page.fill('[data-testid=cutout-name]', 'まぐろ色');
  await m1.page.click('[data-testid=cutout-submit]');
  ok('パソコン: できた', await until(m1.page, () => !!document.querySelector('[data-testid=cutout-done]'), null, 25000));
  await sleep(700);
  await m1.page.click('[data-testid=cutout-finish]');
  const colorId = await m1.page.evaluate(() => window.__app.store.assets.value.find((a) => a.label === 'まぐろ色')?.id);
  bad = await onAll(all, (id) => window.__app.store.assets.value.some((a) => a.id === id), colorId);
  ok('色つきの絵が、全員のルームに入る', !!colorId && bad.length === 0, bad.join(','));

  // ホストが 30 秒いなくなって戻る（回線を外す）。メンバーには「ホストが一時的に離れています」。そのあいだも作業できる
  await setOnline(host, false, mode);
  await sleep(30000);
  bad = await onAll(members, () => /ホストが一時的に離れています/.test(document.querySelector('[data-testid=host-away-note]')?.textContent ?? ''), null, 15000);
  ok('ホストがいないあいだ、メンバーに「ホストが一時的に離れています」', bad.length === 0, bad.join(','));
  await shot(m2, '4-host-away');
  // そのあいだにメンバーが絵を置く
  const hostAwaySticker = await m2.page.evaluate((a) => window.__app.store.addSticker({ assetId: a, anchor: 'page', x: 300, y: 300, w: 300 }), colorId);
  ok('ホストがいないあいだも、メンバーは絵を置ける', !!hostAwaySticker);
  await setOnline(host, true, mode);
  ok('ホストが戻ると、メンバーの「ホストが一時的に離れています」が消える', (await onAll(members, () => !document.querySelector('[data-testid=host-away-note]'), null, 30000)).length === 0);
  ok('戻ったホストにも、いないあいだに置いた絵がある', await until(host.page, (i) => !!window.__app.store.design.value.stickers[i], hostAwaySticker, 20000));
  await m2.page.evaluate((i) => window.__app.store.removeSticker(i), hostAwaySticker);

  // イラスト一覧からマウスで引っぱって、ブロックの上に置く → ブロックについていく
  await m1.page.evaluate(() => window.__app.ctx.editor.value?.fit());
  await sleep(300);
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
  ok('置いた絵が、全員のポスターに出る', bad.length === 0, bad.join(','));
  ok('置くと「ポスターに置く」ができる', await until(m3.page, () => document.querySelector('[data-testid=task-card] [data-task=place]')?.getAttribute('data-state') === 'done' || !!document.querySelector('[data-testid=task-card] [role=status]'), null, 8000), JSON.stringify(await taskStates(m3)));

  // 一覧の「ポスターに置く」で置くと、舞台でも選ばれている
  await m2.page.locator(`[data-testid=lane-strip] [data-asset-id="${lineId}"]`).click();
  await m2.page.waitForSelector('[data-testid=asset-menu]');
  await textRule(m2, 'イラスト・イラストのメニュー');
  await m2.page.click('[data-testid=menu-place]');
  const selId = await m2.page.evaluate(() => window.__app.ctx.selectedSticker.value);
  ok('「ポスターに配置」: 置いた絵が、舞台でも選ばれて見える', !!selId && (await until(m2.page, (i) => !!document.querySelector(`[data-ed-frame="${i}"]`), selId, 5000)));
  await shot(m2, '4-selected');
  await m2.page.evaluate(() => (window.__app.ctx.selectedSticker.value = null));
  ok('選ぶのをやめると、舞台の印も消える', await until(m2.page, (i) => !document.querySelector(`[data-ed-frame="${i}"]`), selId, 4000));

  // 協力者の場所に絵を使い、呼び方をすしの名前にする（パネルの切りかえ）
  await m2.page.locator('[data-testid="slot-participant:A"]').scrollIntoViewIfNeeded();
  await m2.page.click('[data-testid="slot-participant:A"]');
  await m2.page.waitForSelector('[data-testid=slot-popover]');
  await m2.page.click(`[data-testid="slot-pick-${colorId}"]`);
  bad = await onAll(all, () => [...document.querySelectorAll('.poster [data-slot="participant:A"]')].some((e) => e.querySelector('img, .p-lineart')), null, 12000);
  ok('協力者 A のアイコンの絵が、全員のポスターに出る', bad.length === 0, bad.join(','));
  await m2.page.locator('[data-guide=names]').scrollIntoViewIfNeeded();
  await m2.page.click('[role=radiogroup][aria-label="協力者の呼び方"] [role=radio]:has-text("すしの名前")');
  bad = await onAll(all, () => window.__app.store.design.value.flags.participantNames === 'sushi');
  ok('呼び方がすしの名前になる（全員）', bad.length === 0, bad.join(','));
  await sleep(1500);
  if ((await m2.page.evaluate(() => window.__app.ctx.metrics.value?.overflowY ?? 0)) > 0) {
    await m2.page.evaluate(() => window.__app.store.setFlag('participantNames', 'letter'));
    console.log('  （すしの名前ではみ出したので、A・B・C に戻した）');
  }
  await shot(m2, '4-names-sushi');

  // 言葉でリクエストの「清書する」（線の絵）
  await m1.page.locator(`[data-testid=lane-strip] [data-asset-id="${lineId}"]`).click();
  await m1.page.click('[data-testid=menu-finish]');
  const fin = await m1.page.evaluate(() => window.__app.store.requests.value[0]);
  ok('清書する: 線の絵を添えた、清書のリクエスト', fin?.about?.assetId === lineId && fin?.text === '', JSON.stringify(fin?.about));
  ok('清書した絵の案が出る', await until(m1.page, (id) => window.__app.store.requests.value.find((r) => r.id === id)?.status === 'done' && (window.__app.store.options.value[id]?.cards.length ?? 0) > 0, fin?.id, 60000));
  for (const c of all) await shot(c, '4-sushi');
  await guideHonest(pcs, 'イラスト・おわり');
  await textRuleAll(all, 'イラスト');
  noNewErrors();

  // ═════ 仕上げ ═════
  step(`${mode} / 仕上げ`);
  await nextStep(host);
  bad = await onAll(pcs, () => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === 'shiage');
  ok('全員のパネルが仕上げ', bad.length === 0, bad.join(','));
  await stepCardShown(pcs, ph, '仕上げ');
  for (const c of pcs) await dismissToasts(c);
  await guideHonest(pcs, '仕上げ・はじめ');
  // 離れて見る
  const widths = {};
  for (const [label, key] of [
    ['3m', '3m'],
    ['1.5m', '1.5m'],
    ['実寸', 'actual'],
    ['全体表示', 'fit'],
  ]) {
    await m2.page.click(`[role=radiogroup][aria-label="見る距離"] [role=radio]:text-is("${label}")`);
    await until(m2.page, (k) => window.__app.ctx.distance.value === k, key);
    await sleep(500);
    widths[key] = await m2.page.evaluate(() => document.querySelector('[data-testid=stage] .poster')?.getBoundingClientRect().width ?? 0);
    if (key === '3m') await shot(m2, '5-3m');
  }
  ok('離れて見ると、距離で大きさが変わる', widths['3m'] < widths['1.5m'] && widths['1.5m'] < widths.actual, JSON.stringify(widths));
  ok('「離れて見る」を使うと「離れて見て、読めるか確認する」ができる', await until(m2.page, () => document.querySelector('[data-testid=task-card] [data-task=distance]')?.getAttribute('data-state') === 'done', null, 5000), JSON.stringify(await taskStates(m2)));
  // チェック
  const checks = await m1.page.evaluate(() => [...document.querySelectorAll('[data-check]')].map((e) => ({ id: e.getAttribute('data-check'), state: e.getAttribute('data-state'), text: e.textContent.trim() })));
  const explained = await m1.page.evaluate(() =>
    [...document.querySelectorAll('[data-check]')]
      .filter((e) => e.getAttribute('data-state') !== 'ok')
      .map((e) => ({ id: e.getAttribute('data-check'), hasGo: !!e.querySelector('button'), text: e.textContent.trim() }))
      .filter((r) => !r.hasGo || r.text.length < 12),
  );
  ok('チェックは、全部よいか、わけと直し方を言っている', explained.length === 0, JSON.stringify(explained));
  console.log(`  チェック: ${checks.map((c) => `${c.id}=${c.state}`).join(' ')}`);
  ok('チェック: 用紙に収まっている', checks.find((c) => c.id === 'fits')?.state === 'ok', JSON.stringify(checks.find((c) => c.id === 'fits')));
  ok('チェック: タイトルが決まっている', checks.find((c) => c.id === 'title')?.state === 'ok', JSON.stringify(checks.find((c) => c.id === 'title')));
  await shot(m1, '5-checks');
  // 保存 → 前のものに戻す → 元に戻す
  await m1.page.fill('[data-testid=snap-name]', 'みんなの案');
  await m1.page.click('[data-testid=snap-save]');
  bad = await onAll(pcs, () => [...document.querySelectorAll('[data-testid=snaps] li')].some((e) => e.textContent.includes('みんなの案')));
  ok('保存すると、全員の一覧に出る', bad.length === 0, bad.join(','));
  const savedDesign = JSON.stringify(await design(m1));
  await sleep(2800);
  const earlier = await host.page.evaluate(() => {
    const s = window.__app.store.snapshots.value;
    return s[s.length - 1]?.name ?? null;
  });
  // 自動で保存されたものは「自動保存（◯件）」にたたまれている（12/22 夕）。たたまれていれば開く
  {
    const fold = host.page.locator('[data-testid=snaps-auto][aria-expanded=false]').first();
    if ((await fold.count()) && !(await host.page.locator(`[data-testid=snaps] li:has-text("${earlier}") [data-testid=snap-restore]`).first().isVisible().catch(() => false))) await fold.click();
  }
  await host.page.click(`[data-testid=snaps] li:has-text("${earlier}") [data-testid=snap-restore]`);
  await host.page.waitForSelector('[data-testid=snap-restore-go]');
  await textRule(host, '仕上げ・復元の確認');
  await host.page.click('[data-testid=snap-restore-go]');
  bad = await onAll(all, (s) => JSON.stringify(window.__app.store.design.value) !== s, savedDesign);
  ok(`前に保存したもの（${earlier}）を復元すると、全員のポスターが変わる`, bad.length === 0, bad.join(','));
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
  ok('置いた 2 枚が、全員のポスターに入る', bad.length === 0, bad.join(','));
  ok('上の「元に戻す」は、復元の操作のまま（絵を置いても履歴は増えない）', (await host.page.evaluate(() => window.__app.store.history.value[0]?.id ?? null)) === restoredAt);
  await host.page.click('[data-testid=undo]');
  {
    const wantD = JSON.parse(savedDesign);
    const expectD = JSON.stringify({ ...wantD, stickers: Object.keys(wantD.stickers).sort() });
    bad = await onAll(
      all,
      ([exp, ids]) => {
        const d = JSON.parse(JSON.stringify(window.__app.store.design.value));
        const kept = ids.every((i) => !!d.stickers[i]);
        const rest = { ...d, stickers: Object.keys(d.stickers).filter((k) => !ids.includes(k)).sort() };
        return kept && JSON.stringify(rest) === exp;
      },
      [expectD, newIds],
      15000,
    );
    ok('元に戻すで、保存したデザインに戻り、あとから置いた 2 枚は残る（全員）', bad.length === 0, bad.join(','));
  }
  await m2.page.evaluate((ids) => ids.forEach((i) => window.__app.store.removeSticker(i)), newIds);
  bad = await onAll(all, (s) => JSON.stringify(window.__app.store.design.value) === s, savedDesign, 15000);
  ok('片づけると、全員が保存したデザインにそろう', bad.length === 0, bad.join(','));
  for (const c of pcs) await dismissToasts(c);
  // 完成にする（ホスト。パネルの下の主ボタンだけ）
  ok('「完成にする」は 1 か所（「いまやること」の行に重ねない）', (await host.page.locator('[data-testid=task-card] button', { hasText: '完成にする' }).count()) === 0 && (await host.page.locator('[data-testid=finish]').count()) === 1);
  ok('メンバーには「完成にする」が無い', (await m1.page.locator('[data-testid=finish]').count()) === 0);
  await guideHonest(pcs, '仕上げ・完成の前');
  await host.page.locator('[data-testid=finish]').scrollIntoViewIfNeeded();
  await host.page.click('[data-testid=finish]');
  // 完成の確認の窓が出る版では、そこで「完成にする」を押す（P2）
  {
    const go = host.page.locator('[data-testid=finish-go]');
    if (await go.first().waitFor({ state: 'visible', timeout: 3000 }).then(() => true).catch(() => false)) await go.first().click();
  }
  bad = await onAll([m1, m2, m3, ph], () => window.__app.store.canEdit.value === false);
  ok('完成にすると、メンバーは変えられない（ロック）', bad.length === 0, bad.join(','));
  bad = await onAll(all, () => window.__app.store.snapshots.value.some((s) => /完成/.test(s.name)));
  ok('完成にすると、「完成」が保存される', bad.length === 0, bad.join(','));
  bad = await onAll(pcs, () => !document.querySelector('[data-testid=task-card] [data-state=now]'), null, 8000);
  ok('完成のあと、どの画面にも「いま」の行は残らない', bad.length === 0, bad.join(','));
  ok('完成のあと、ホストに「PDFを作成」', await until(host.page, () => !!document.querySelector('[data-testid=pdf]'), null, 8000));
  const lockedBefore = JSON.stringify(await design(host));
  await m1.page.evaluate(() => {
    const s = window.__app.store;
    s.setFlag('participantNames', 'letter');
    s.setTypeScale(0.9);
    s.patchTheme({ density: 1.04 });
  });
  await m1.page.click('[data-testid=undo]').catch(() => undefined);
  await sleep(1200);
  ok('ロックのあいだ、メンバーが何をしても変わらない', JSON.stringify(await design(host)) === lockedBefore);
  ok('ロック: メンバーの「復元」は押せない', await m1.page.evaluate(() => [...document.querySelectorAll('[data-testid=snap-restore]')].every((b) => b.disabled)));
  await shot(m1, '5-locked');
  for (const c of pcs) await shot(c, '5-finished');
  // PDF（ホスト）
  await host.page.evaluate(() => {
    window.__printed = 0;
    window.print = () => {
      window.__printed += 1;
    };
  });
  await host.page.click('[data-testid=pdf]');
  await host.page.waitForSelector('[data-testid=pdf-confirm]');
  await textRule(host, '仕上げ・PDF の確認');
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
  ok('PDF: A0（横）', !!size && Math.abs(Number(size[1]) - 3370.39) < 3 && Math.abs(Number(size[2]) - 2383.94) < 3, size?.[0]);
  const nImg = imgs.split('\n').filter((l) => /^\s*\d+\s+\d+\s+image/.test(l)).length;
  ok('PDF: 置いた絵が入っている', nImg >= 1, `${nImg} 枚`);
  ok('PDF: 閉じたら片づける', await until(host.page, () => !document.querySelector('.p-print-host') && !document.querySelector('[data-testid=pdf-stage]'), null, 10000));
  await guideHonest(pcs, '仕上げ・完成のあと');
  await textRuleAll(all, '仕上げ');
  noNewErrors();

  // ═════ おわり ═════
  step(`${mode} / おわり`);
  for (const c of pcs) await c.page.mouse.move(2, 2);
  await sleep(1500);
  const ds = await Promise.all(all.map(async (c) => JSON.stringify(await design(c))));
  ok('5 つの画面のデザイン（設計データ）が同じ（深く同じ）', ds.every((d) => d === ds[0]));
  // 描いたポスターの形: 画面の大きさがちがうので、各ブロックの位置と大きさを紙の大きさで割ったもの
  for (const c of pcs) await c.page.evaluate(() => window.__app.ctx.editor.value?.fit());
  await sleep(800);
  const shapes = await Promise.all(all.map(posterShape));
  const s0 = JSON.stringify(shapes[0]);
  const diff = shapes.map((s, i) => (JSON.stringify(s) === s0 ? null : `${all[i].name}: ${JSON.stringify(s).slice(0, 200)}`)).filter(Boolean);
  ok('5 つの画面で、描いたポスターの形（ブロックの位置・大きさ・文字数・絵）が同じ', !!shapes[0] && diff.length === 0, `${s0.slice(0, 200)} / ${diff.join(' | ')}`);
  bad = await onAll(all, () => Object.keys(window.__app.store.locks.value).length === 0, null, 20000);
  ok('ロック（並べ替え中など）が残っていない', bad.length === 0, bad.join(','));
  bad = await onAll(all, () => Object.keys(window.__app.store.cursors.value).length === 0, null, 15000);
  ok('カーソルが残っていない', bad.length === 0, bad.join(','));
  const hist = await Promise.all(all.map((c) => c.page.evaluate(() => window.__app.store.history.value.map((h) => `${h.id}|${h.by}|${h.kind}`))));
  ok('履歴が全員で同じ', hist.every((h) => JSON.stringify(h) === JSON.stringify(hist[0])), hist.map((h) => h.length).join(','));
  const at = await host.page.evaluate(() => window.__app.store.history.value.map((h) => h.at));
  ok('履歴: 時刻が新しい順・20 件まで', at.length > 0 && at.length <= 20 && at.every((t, i) => i === 0 || at[i - 1] >= t));
  // 最初の 1 回だけのヒント
  for (const c of pcs) await pullTips(c);
  for (const c of pcs) {
    ok(`ヒント（${c.name}）: 同時に 2 つ出ない`, (c.tipMax ?? 0) <= 1, String(c.tipMax));
    const rep = tipRepeats(c);
    ok(`ヒント（${c.name}）: どのヒントも 1 回だけ（読みこみ直しても、もう出ない）`, rep.length === 0, rep.join(' / '));
    console.log(`  ヒント（${c.name}）: ${[...new Set(c.tips.map((t) => t.text.slice(0, 16)))].join(' / ') || 'なし'}`);
  }
  ok('ヒントが、どこかの画面に 1 つ以上出た（見張りが動いている）', pcs.some((c) => c.tips.length > 0));
  noNewErrors();
  console.log(`\n  ${mode}: ${Math.round((Date.now() - t0) / 1000)} 秒`);
  if (tolerated.length) console.log(`  （回線を外したあいだのブラウザのネットワークのことば ${tolerated.length} 件は数えない）`);
  await afterClass(base, mode, { host, m1, m2, m3, ph, pcs, newCtx, shared, mk, as, uid });
  state.contexts = contexts;
  return { host, m1, m2, ph };
}

/**
 * 授業のあと:
 *  - 作品をファイルに保存して、別の新しいルームで開く（イラストごと）
 *  - ホストのブラウザを閉じて、ホスト用リンクで別のブラウザから入り直す。決定（タイトル）は引きついだ人の画面でも「決まった」。
 *    ロックを外し、ステップを進められる
 *  - 練習用の描き役が「生成り」を返しても、画面には「きなり」と出る
 */
async function afterClass(base, mode, { host, m1, m2, ph, newCtx, mk }) {
  step(`${mode} / 保存・引きつぎ`);
  // ── 作品をファイルに保存 ──
  await openHostMenu(host, { settings: true });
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
  ok('作品をファイルに保存: ルームのイラストが全部入る', saved.kind === 'project' && saved.assets?.length === nAssets && nAssets > 0, `${saved.assets?.length}/${nAssets}`);
  await closeHostMenu(host);
  // 別の新しいルーム（このブラウザの中だけのルーム）で開く
  const oc = await newCtx({ viewport: VIEW.m1 });
  const other = watch({ name: 'other', kind: 'pc', page: await oc.newPage(), uid: 'otherroomhost001', view: VIEW.m1 });
  await other.page.goto(`${base}/?as=otherroomhost001`);
  await other.page.waitForSelector('[data-testid=landing]');
  await other.page.click('[data-testid=create-solo]');
  await join(other, 'べつ', 'まぐろ');
  await other.page.waitForSelector('[data-testid=room-pc]', { timeout: 20000 });
  await openHostMenu(other, { settings: true });
  await other.page.setInputFiles('[data-testid=host-project] input[type=file]', savedPath);
  await other.page.waitForSelector('[data-testid=host-project-confirm]');
  await textRule(other, '作品を開く確認');
  await other.page.click('[data-testid=host-project-confirm]');
  ok('別のルームで開く: 「イラストn個といっしょに開いた」', await until(other.page, (n) => (document.querySelector('[data-testid=host-project-result]')?.textContent ?? '').includes(`イラスト${n}個`), nAssets, 60000), await other.page.evaluate(() => document.querySelector('[data-testid=host-project-result]')?.textContent ?? ''));
  await closeHostMenu(other);
  const got = await other.page.evaluate(() => {
    const d = window.__app.store.design.value;
    return { theme: JSON.stringify(d.theme), layout: JSON.stringify(d.layout), stickers: Object.keys(d.stickers).length };
  });
  ok('開いたルームは、同じデザイン・同じ数の絵', JSON.stringify(got) === JSON.stringify(want), `${JSON.stringify(want).slice(0, 80)} / ${got.stickers}`);
  ok('開いたルームのポスターに、絵が出る', await until(other.page, (n) => document.querySelectorAll('[data-testid=stage] .poster [data-sticker] img, [data-testid=stage] .poster [data-sticker] .p-lineart').length >= Math.min(1, n), want.stickers, 20000));
  await shot(other, '6-project-opened');
  await oc.close();

  // ── ホストのブラウザを閉じて、ホスト用リンクで別のブラウザから入り直す ──
  const roomId = await host.page.evaluate(() => window.__app.store.roomId);
  const hk = await host.page.evaluate((r) => localStorage.getItem(`sushi-studio:hostkey:${r}`), roomId);
  ok('ホストの端末に合いことばがある', /^[A-Za-z0-9]{32}$/.test(hk ?? ''));
  const hostHash = await host.page.evaluate(() => location.hash);
  ok('ホストのアドレス欄に h= が無い', !hostHash.includes('h='));
  const oldHostUid = host.uid;
  await pullTips(host);
  await host.page.close();
  ok('閉じたホストは、ルームから消える', await until(m1.page, (u) => !window.__app.store.members.value.some((m) => m.uid === u), oldHostUid, 30000));
  const h2 = await mk('host2', 'pc', VIEW.host);
  await h2.page.goto(`${base}/${mode === 'local' ? `?as=${h2.uid}` : ''}${hostHash}&h=${hk}`);
  ok('ホスト用リンクで開くと、アドレス欄から h= が消える', await until(h2.page, () => !!window.__app && !location.hash.includes('h='), null, 15000));
  ok('ホストがいないので、たずねずに引きつぐ', (await until(h2.page, () => window.__app.store.isHost.value === true, null, 20000)) && (await h2.page.locator('[data-testid=claim-take]').count()) === 0);
  await join(h2, 'あお2', 'サーモン');
  await h2.page.waitForSelector('[data-testid=host-entry]', { timeout: 20000 });
  await textRule(h2, '引きついだホスト');
  ok('ルームは、完成のロックのまま', (await h2.page.evaluate(() => window.__app.store.meta.value?.locked)) === true && (await m1.page.evaluate(() => window.__app.store.canEdit.value)) === false);
  await panelIs(h2, 'shiage', 15000);
  // 引きついだホストの画面でも、タイトルは「決まった」（タイトルのパネルを開いて見る）
  await h2.page.evaluate(() => (window.__app.ctx.panel.value = 'daimoku'));
  ok('引きついだホストの画面でも、タイトルは「決まった」', await until(h2.page, () => window.__app.store.meta.value?.decided?.title === 'ketsuron' && (!!document.querySelector('[data-testid=title-decided-line]') || /決まりました|決定しました|に決定/.test(document.querySelector('[data-testid=panel-daimoku]')?.textContent ?? '')), null, 10000), await h2.page.evaluate(() => (document.querySelector('[data-testid=panel-daimoku]')?.textContent ?? '').slice(0, 160)));
  await shot(h2, '6-host2-daimoku');
  // いまのステップ（仕上げ）のパネルへ、上のバーのステップから戻る
  await h2.page.click('button[aria-label^="6. 仕上げ"]');
  ok('上のバーのステップで、いまのステップのパネルに戻れる', await panelIs(h2, 'shiage', 15000));
  await h2.page.locator('[data-testid=shiage-unlock]').scrollIntoViewIfNeeded();
  await h2.page.locator('[data-testid=shiage-unlock]').click();
  let bad = await onAll([m1, m2, ph], () => window.__app.store.canEdit.value === true, null, 15000);
  ok('引きついだホストが、ロックを外せる（メンバーがまた変えられる）', bad.length === 0, bad.join(','));
  await h2.page.evaluate(() => window.__app.store.setMission('sushi'));
  bad = await onAll([m1, m2], () => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === 'sushi', null, 15000);
  ok('引きついだホストが、ステップを進められる（全員のパネルが変わる）', bad.length === 0 && (await until(ph.page, () => window.__app.store.meta.value?.mission === 'sushi', null, 15000)), bad.join(','));
  await shot(h2, '6-host-reclaimed');

  // ── 練習用の読みとり役が「生成り」を返しても、画面には「きなり」と出る ──
  // キーは本物の形をしたにせもの。外への呼び出しは、このページの中で練習用の役に差しかえる（どこにも出ない）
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
  // 頭だけ本物の形をした、にせのキー（もれの検査にキーの形の文字として引っかからないよう、動かすときに組み立てる）
  await enableHelperMock(h2, [['sk', 'ant', 'e2e', 'fake', 'reader'].join('-'), ['sk', 'proj', 'e2e', 'fake', 'painter'].join('-')]);
  ok('引きついだホストの受け付けが、全員に見える', (await onAll([m1, m2], () => window.__app.store.helperAlive.value, null, 20000)).length === 0);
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
  ok('リクエストの記録にも「生成」が残らない', !(await m1.page.evaluate((id) => /生成/.test(JSON.stringify(window.__app.store.options.value[id] ?? {})), kid)));
  await shot(m1, '6-kinari');
  // 鍵（にせもの）を、この端末から消す
  await h2.page.evaluate(() => {
    localStorage.removeItem('sushi-studio.helper.v1');
    localStorage.removeItem('sushi-studio.helper.resume.v1');
  }).catch(() => undefined);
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
    check('片づけ: 試したルームを消した', true);
  } catch (e) {
    check('片づけ: 試したルームを消した', false, e.message);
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
    ok('キーがある', false, 'keys.env にキーが無い');
    return;
  }
  const ctx = await browser.newContext({ viewport: VIEW.m1, locale: 'ja-JP', ignoreHTTPSErrors: true });
  const hostP = await ctx.newPage();
  const memP = await ctx.newPage();
  const host = watch({ name: 'host', page: hostP, view: VIEW.host });
  const mem = watch({ name: 'mitsu', page: memP, view: VIEW.m1 });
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
    // キーを打つ（見えない欄に。値はどこにも出さない）
    await openHostMenu(host);
    if (!(await hostP.locator('[data-testid=key-reader]').count())) await openHostMenu(host, { settings: true });
    await hostP.waitForSelector('[data-testid=key-reader]');
    ok('キーの欄は見えない文字', (await hostP.locator('[data-testid=key-reader][type=password]').count()) === 1 && (await hostP.locator('[data-testid=key-painter][type=password]').count()) === 1);
    await hostP.fill('[data-testid=key-reader]', keys.reader);
    await hostP.fill('[data-testid=key-painter]', keys.painter);
    const remember = hostP.locator('[data-testid=host-helper] button', { hasText: 'キーを保存' });
    if (await remember.count()) await remember.click();
    await hostP.locator('[data-testid=host-helper] button', { hasText: '接続を確認' }).click();
    ok(
      'つながるかの確かめが、両方とおる',
      await until(hostP, () => document.querySelectorAll('[data-testid=self-test] li[data-ok=true]').length === 2, null, 90000),
      await hostP.evaluate(() => (document.querySelector('[data-testid=self-test]')?.textContent ?? 'なし').slice(0, 200)),
    );
    const sw = hostP.locator('[data-testid=helper-switch]');
    if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
    await hostP.keyboard.press('Escape');
    ok('受けつけている', await until(memP, () => window.__app.store.helperAlive.value, null, 20000));
    // スタイルを 1 回
    await hostP.evaluate(() => window.__app.store.setMission('funiki'));
    await until(memP, () => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === 'funiki');
    await memP.fill('[data-testid=panel-funiki] [data-testid=ask] input', '夏祭りのようなあたたかい感じ');
    await memP.keyboard.press('Enter');
    ok('本物: スタイルの案が 3 つ出る', await until(memP, () => document.querySelectorAll('[data-testid=ask-request]:first-child [data-testid=ask-theme-card]').length === 3, null, 150000), await memP.evaluate(() => JSON.stringify(window.__app.store.requests.value[0] ?? null).slice(0, 200)));
    const cards = memP.locator('[data-testid=ask-request]:first-child [data-testid=ask-theme-card]');
    for (let i = 0; i < (await cards.count()); i += 1) await cards.nth(i).screenshot({ path: `${OUT}real-look-${i + 1}.png` }).catch(() => undefined);
    await memP.screenshot({ path: `${OUT}real-looks-panel.png` });
    // イラストを 1 回
    await hostP.evaluate(() => window.__app.store.setMission('sushi'));
    await until(memP, () => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === 'sushi');
    const n = await memP.evaluate(() => window.__app.store.requests.value.length);
    await memP.locator('[data-ask-drop] input').fill('湯のみ');
    await memP.keyboard.press('Enter');
    await until(memP, (k) => window.__app.store.requests.value.length === k + 1, n, 6000);
    const rid = await memP.evaluate(() => window.__app.store.requests.value[0].id);
    ok('本物: イラストが届く', await until(memP, (id) => (window.__app.store.options.value[id]?.cards ?? []).some((c) => c.kind === 'image'), rid, 240000), await memP.evaluate((id) => JSON.stringify(window.__app.store.requests.value.find((r) => r.id === id) ?? null).slice(0, 200), rid));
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
    ok('本物: イラストをファイルに保存した', !!pic);
    await memP.screenshot({ path: `${OUT}real-picture-panel.png` });
    noNewErrors();
  } finally {
    // キーをこの端末から消す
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
