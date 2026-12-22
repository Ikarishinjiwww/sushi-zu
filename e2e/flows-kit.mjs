/**
 * 道具の流れの台本（e2e/flows-*.e2e.mjs）が共通に使う小さな道具。
 *   import { open2, until, design, shot, ... } from './flows-kit.mjs'
 *
 * 2 つの画面（ホスト 1280×720 + メンバー 1093×520）を、同じルームにつなぐ。
 * 同じ context の 2 ページ（このパソコンの中だけのルーム。steps123 と同じつなぎ方）。
 * 開発サーバーの画面なので、状態を読むのには window.__app を使う。操作は、確かめたい所は画面のボタンで行う。
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as pjoin } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, check } from './lib.mjs';

export { check, sleep, execFileSync };
export const ROOT = new URL('..', import.meta.url).pathname;
export const OUT = new URL('../shots/p3/flows/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
export const BIG = { width: 1280, height: 720 };
export const SMALL = { width: 1093, height: 520 };
export const dummy = JSON.parse(readFileSync(ROOT + 'public/packs/dummy.json', 'utf8'));
export const tatePack = JSON.parse(readFileSync(ROOT + 'e2e/fixtures/tate-pack.json', 'utf8'));

const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;

/** ブラウザを開く。errors にページのエラーと console.error を集める */
export async function openBrowser() {
  const browser = await chromium.launch(proxy ? { proxy: { server: proxy, bypass: '127.0.0.1,localhost' } } : {});
  const errors = [];
  return { browser, errors };
}

export function watch(page, label, errors) {
  page.on('pageerror', (e) => errors.push(`${label}: pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${label}: console: ${m.text()}`);
  });
  return page;
}

export async function until(page, fn, arg = null, timeout = 10000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try {
      if (await page.evaluate(fn, arg)) return true;
    } catch {
      /* 読みこみ中 */
    }
    await sleep(150);
  }
  return false;
}

export async function join(page, name, sushi) {
  await page.waitForSelector('[data-testid=join]', { timeout: 20000 });
  await page.fill('[data-testid=join-name]', name);
  await page.click(`[data-testid=join] [role=radio][aria-label="${sushi}"]`);
  await page.click('[data-testid=join-submit]');
  await page.waitForSelector('[data-testid=room-pc]', { timeout: 20000 });
}

let uidN = 0;
const uid = (p) => `${p}${String(Date.now() % 1e9).padStart(9, '0')}${String((uidN += 1)).padStart(3, '0')}`.slice(0, 16).padEnd(16, 'a');

/**
 * ルームを作って、ホストとメンバーを入れる。
 * opts.blockFonts: 書体の通信を止める（書体が読めないとき）。opts.members: メンバーの数（1 か 2）
 */
export async function open2(browser, base, errors, opts = {}) {
  const ctx = await browser.newContext({ viewport: BIG, locale: 'ja-JP', deviceScaleFactor: 1, permissions: ['clipboard-read', 'clipboard-write'] });
  if (opts.blockFonts) await ctx.route(/fonts\.(googleapis|gstatic)\.com|\.woff2?(\?|$)/, (r) => r.abort());
  else if (!proxy) await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const H = watch(await ctx.newPage(), 'host', errors);
  await H.goto(`${base}/?as=${uid('host')}`);
  await H.click('[data-testid=create-solo]');
  await join(H, 'あお', 'まぐろ');
  const hash = await H.evaluate(() => location.hash);
  if (opts.solo) return { ctx, H, M: H, hash, pages: [H] };
  const M = watch(await ctx.newPage(), 'member', errors);
  await M.setViewportSize(SMALL);
  await M.goto(`${base}/?as=${uid('memb')}${hash}`);
  await join(M, 'みどり', 'えび');
  const out = { ctx, H, M, hash, pages: [H, M] };
  if ((opts.members ?? 1) >= 2) {
    const M2 = watch(await ctx.newPage(), 'member2', errors);
    await M2.setViewportSize(SMALL);
    await M2.goto(`${base}/?as=${uid('memc')}${hash}`);
    await join(M2, 'きい', 'たまご');
    out.M2 = M2;
    out.pages.push(M2);
  }
  return out;
}

export const panelIs = (page, id, timeout = 10000) => until(page, (p) => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === p, id, timeout);
export const design = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__app.store.design.value)));
export const histTop = (page) => page.evaluate(() => window.__app.store.history.value[0]?.label ?? '');
export const tryingLabel = (page) => page.evaluate(() => window.__app.ctx.trying.value?.label ?? null);
export const metrics = (page) => page.evaluate(() => {
  const m = window.__app.ctx.metrics.value;
  return m ? JSON.parse(JSON.stringify(m)) : null;
});

/** 内容包をファイルとして読み込む（集合のパネル。ホストだけ） */
export async function loadPack(H, pack, name = 'content.json') {
  const p = JSON.parse(JSON.stringify(pack));
  p.kind = 'real';
  const file = { name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(p)) };
  await H.waitForSelector('[data-testid=panel-lobby] [data-testid=pack-peek-pick]', { timeout: 20000 });
  // 画面のボタン（ファイルを選ぶ）から入れる
  const [fc] = await Promise.all([H.waitForEvent('filechooser', { timeout: 10000 }), H.click('[data-testid=panel-lobby] [data-testid=pack-peek-pick]')]);
  await fc.setFiles(file);
  return until(H, () => document.querySelector('[data-testid=pack-peek]')?.getAttribute('data-source') === 'file', null, 15000);
}

/** 読み込んだ文章を、メンバーにも表示する（暗号にして共有） */
export async function sharePack(H) {
  const row = H.locator('[data-testid=task-card] button', { hasText: 'メンバーにも表示' });
  if ((await row.count()) === 0) {
    const t = H.locator('[data-testid=task-progress][aria-expanded=false]');
    if ((await t.count()) > 0) await t.first().click();
    await sleep(300);
  }
  const btn = H.locator('[data-testid=task-card] button', { hasText: 'メンバーにも表示' }).first();
  if ((await btn.count()) > 0) {
    await btn.click();
    await H.click('[data-testid=share-pack-ok]');
    return true;
  }
  // ホストメニューのスイッチ「本番の文章をメンバーにも表示する（任意）」
  await H.click('[data-testid=host-entry]');
  await H.waitForSelector('[data-testid=share-switch]', { state: 'attached', timeout: 8000 });
  // スイッチは、ホストメニューの中でたたまれた所にあることがある（見えなくても押せる形で押す）
  const sw = H.locator('[data-testid=share-switch]');
  if (await sw.isVisible()) await sw.click();
  else await H.evaluate(() => document.querySelector('[data-testid=share-switch]')?.click());
  const ok = await until(H, () => !!window.__app.store.sealed?.value || /本番の文章を表示しました/.test(window.__app.ctx.toasts.value.map((t) => t.text).join(' ')), null, 15000);
  await H.keyboard.press('Escape');
  await sleep(400);
  return ok;
}

/** 集合 → タイトル → レイアウト（向きは orientation に決定）→ スタイル まで、ホストの画面で進める */
export async function toStep(s, target) {
  const { H, M } = s;
  const order = ['lobby', 'daimoku', 'narabe', 'funiki', 'sushi', 'shiage'];
  for (;;) {
    const now = await H.evaluate(() => window.__app.store.meta.value?.mission ?? 'lobby');
    if (order.indexOf(now) >= order.indexOf(target)) break;
    if (now === 'lobby') await H.click('[data-testid=start]');
    else await H.click('[data-testid=room-bar] [data-guide=next-step]');
    const next = order[order.indexOf(now) + 1];
    await panelIs(H, next, 15000);
    if (M !== H) await panelIs(M, next, 15000);
    await sleep(600);
  }
  // ステップのカード（StepCard）が消えるのを待つ
  await sleep(1800);
}

/** パネルを見る（ステップは変えない）。ステップの列のボタン「3. レイアウト」など */
export async function viewPanel(page, n, name, id) {
  await page.click(`button[aria-label^="${n}. ${name}"]`);
  // ホストには「自分だけ開く／全員をこのステップへ」を聞く窓が出る。ここでは自分だけ開く
  const own = page.locator('[role=dialog] button', { hasText: '自分だけ開く' });
  if (await until(page, () => !!document.querySelector('[role=dialog]'), null, 1200)) {
    if ((await own.count()) > 0) await own.first().click();
  }
  return panelIs(page, id);
}

/** 置いたイラスト用の素材を足す（画面の写真の道は art/class の台本が確かめる。ここでは、素材があることだけが要る） */
export async function addAssets(page, labels) {
  return page.evaluate(async (ls) => {
    // 64×64 の色つきの四角（透明のふちつき）
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#e0533a';
    g.fillRect(8, 8, 48, 48);
    const data = c.toDataURL('image/png');
    const img = { thumb: data, screen: { mime: 'image/png', data, w: 64, h: 64 }, orig: { mime: 'image/png', data, w: 64, h: 64 } };
    const ids = [];
    for (const label of ls) ids.push(await window.__app.store.addAsset({ kind: 'upload', label, mock: true }, img));
    return ids;
  }, labels);
}

/** ポスターの上の絵の枠と、紙の枠（画面の座標） */
export function stickerBoxes(page) {
  return page.evaluate(() => {
    const paper = document.querySelector('[data-testid=stage] .poster')?.getBoundingClientRect();
    const out = {};
    for (const el of document.querySelectorAll('[data-testid=stage] .poster [data-sticker]')) {
      const r = el.getBoundingClientRect();
      out[el.getAttribute('data-sticker')] = { x: r.left, y: r.top, w: r.width, h: r.height };
    }
    return { paper: paper ? { x: paper.left, y: paper.top, w: paper.width, h: paper.height } : null, stickers: out };
  });
}

export function blockBox(page, id) {
  return page.evaluate((b) => {
    const r = document.querySelector(`[data-testid=stage] .poster [data-block="${b}"]`)?.getBoundingClientRect();
    return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
  }, id);
}

/** お知らせを閉じる（下のボタンにかぶらないように） */
export async function dismissToasts(page) {
  await page.evaluate(() => {
    for (const t of window.__app.ctx.toasts.value) window.__app.ctx.dismissToast(t.id);
  });
}

/** 測りものが落ちつくまで待つ（同じ値が 3 回続く） */
export async function settled(page, timeout = 15000) {
  const t0 = Date.now();
  let last = '';
  let same = 0;
  while (Date.now() - t0 < timeout) {
    const m = await metrics(page);
    const k = m ? JSON.stringify([m.overflowY, m.fontsReady, m.typeScale ?? null]) : '';
    if (m && k === last) same += 1;
    else same = 0;
    last = k;
    if (same >= 3) return m;
    await sleep(250);
  }
  return metrics(page);
}

export async function shot(page, name) {
  await sleep(350);
  await page.screenshot({ path: `${OUT}${name}.png` });
  return `${OUT}${name}.png`;
}

/**
 * 「PDFを作成」の道を、ブラウザの印刷の画面の代わりに page.pdf で通す（印刷用のポスターは製品が組む）。
 * 返すもの: { file, info: pdfinfo の文字, text: pdftotext の文字, images: pdfimages の数, figW, orientation }
 */
export async function makePdf(page, name, openPdf = openPdfButton) {
  await page.evaluate(() => {
    window.__printing = null;
    window.print = () => {
      const el = document.querySelector('[data-print-stage] .poster');
      const fig = el?.querySelector('[data-figscale]');
      window.__printing = { orientation: el?.getAttribute('data-orientation') ?? null, figW: fig ? fig.offsetWidth : 0 };
    };
  });
  await openPdf(page);
  const ok = await until(page, () => !!window.__printing, null, 40000);
  if (!ok) return null;
  const meta = await page.evaluate(() => window.__printing);
  const dir = pjoin(tmpdir(), `flows-pdf-${process.pid}`);
  mkdirSync(dir, { recursive: true });
  const file = pjoin(dir, `${name}.pdf`);
  await page.pdf({ path: file, preferCSSPageSize: true, printBackground: true });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  // 組んだボタンを片づける（下のボタンにかぶらないように）
  await page.evaluate(async () => {
    const host = document.getElementById('flows-pdf');
    if (!host) return;
    const txt = await (await fetch('/src/app/print/index.tsx')).text();
    const url = (txt.match(/from\s*["'](\/node_modules\/\.vite\/deps\/preact\.js[^"']*)["']/) ?? [])[1];
    const { render } = await import(url);
    render(null, host);
    host.remove();
  });
  const run = (cmd, args) => {
    try {
      return execFileSync(cmd, args).toString();
    } catch {
      return '';
    }
  };
  const info = run('pdfinfo', [file]);
  const text = run('pdftotext', [file, '-']);
  const imgs = run('pdfimages', ['-list', file]).split('\n').slice(2).filter((l) => l.trim()).length;
  run('pdftoppm', ['-png', '-r', '10', '-singlefile', file, pjoin(OUT, name)]);
  try {
    rmSync(file);
  } catch {
    /* 消せなくてもよい */
  }
  return { ...meta, info, text, images: imgs };
}

/**
 * 製品の「PDFを作成」のボタン（src/app/print の PdfButton）を、いまの画面の ctx で 1 つ組んで押す。
 * ボタンが出るのは完成のあとだけなので、流れの途中の確かめでは、同じ部品をここに組む（押したあとの道は製品のまま）。
 */
export async function openPdfButton(page) {
  await page.evaluate(async () => {
    // 製品と同じ preact を使う（vite が付けた ?v= まで同じ URL でないと、別の preact になってフックがこわれる）
    const txt = await (await fetch('/src/app/print/index.tsx')).text();
    const url = (txt.match(/from\s*["'](\/node_modules\/\.vite\/deps\/preact\.js[^"']*)["']/) ?? [])[1];
    const { h, render } = await import(url);
    const { PdfButton } = await import('/src/app/print/index.tsx');
    let host = document.getElementById('flows-pdf');
    if (!host) {
      host = document.createElement('div');
      host.id = 'flows-pdf';
      host.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:99999;width:200px';
      document.body.appendChild(host);
    }
    render(h(PdfButton, { ctx: window.__app.ctx, problems: [] }), host);
  });
  await page.click('#flows-pdf [data-testid=pdf]');
  await page.click('[data-testid=pdf-go]', { timeout: 10000 });
}

/**
 * スタイルの一覧のカードを押してプレビューし、測り終わるまで待つ（押した直後にステップのカードが重なっていたら、もう一度押す）。
 * 返すもの: プレビューの帯の文（できなければ null）
 */
export async function previewCard(page, selector, labelRe = null, timeout = 25000) {
  // スタイルのカード（data-theme）なら、そのスタイルがプレビューされるまで待つ（前のプレビューの帯を見て早とちりしない）
  const themeId = (/data-theme="([^"]+)"/.exec(selector) ?? [])[1] ?? null;
  const before = await page.evaluate(() => JSON.stringify(window.__app.ctx.trying.value?.patch ?? null)).catch(() => 'null');
  const t0 = Date.now();
  for (let tries = 0; tries < 3 && Date.now() - t0 < timeout; tries += 1) {
    await page.click(selector);
    const ok = await until(
      page,
      ([re, tid, b]) => {
        const t = window.__app.ctx.trying.value;
        if (!t || /確認中/.test(t.label) || !document.querySelector('[data-testid=try-bar]')) return false;
        if (re && !new RegExp(re).test(t.label)) return false;
        if (tid && t.patch.theme?.id !== tid) return false;
        // 同じプレビューのまま（押したのが効いていない）なら待つ
        return JSON.stringify(t.patch) !== b || (!!tid && t.patch.theme?.id === tid);
      },
      [labelRe, themeId, before],
      8000,
    );
    if (ok) return page.evaluate(() => window.__app.ctx.trying.value?.label ?? null);
  }
  await page.screenshot({ path: `${OUT}debug-preview.png` });
  return null;
}

/** 上のバーの「元に戻す」。ほかの人の変更を戻すときに出る確認（「元に戻しますか？」）も押す */
export async function clickUndo(page) {
  await page.click('[data-testid=undo]');
  if (await until(page, () => !!document.querySelector('[data-testid=undo-confirm]'), null, 1200)) await page.click('[data-testid=undo-confirm]');
}

export function writeJson(name, obj) {
  writeFileSync(`${OUT}${name}.json`, JSON.stringify(obj, null, 2));
}
