/**
 * 目で見るための写真（最後の確かめ）。全ミッション × 進行役・組員・スマホを、1280×600・1093×520・390×844 で撮る。
 *   E2E_PORT=5189 node e2e/final-shots.e2e.mjs
 * 写真は shots/final/（git に入らない）。1 枚ずつ開いて、切れた文字・重なり・ずれ・調子の合わない部品を見る。
 * 新しく入った部品（左下のお知らせ・進行役のリンクの札・おさまりの札・作品をのこす所・ためしの帯の「まえ・つぎ」・版の印）も、ここで撮る。
 * 落とす確かめは、ページのエラーと console.error が 0 件、だけ（見た目は目で見る）。
 */
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, check, done, withServer } from './lib.mjs';

const PORT = 5189;
const OUT = new URL('../shots/final/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(OUT)) if (f.endsWith('.png')) rmSync(OUT + f);

const PCS = [
  { width: 1280, height: 600 },
  { width: 1093, height: 520 },
];
const PHONE = { width: 390, height: 844 };
const UID = { host: 'hostfinal000000a', mem: 'membfinal000000b', ph: 'phonfinal000000c' };
const errors = [];

async function until(page, fn, arg = null, timeout = 10000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try {
      if (await page.evaluate(fn, arg)) return true;
    } catch {
      /* 読みこみ中 */
    }
    await sleep(120);
  }
  return false;
}
const watch = (page, name) => {
  page.on('pageerror', (e) => errors.push(`${name}: pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`${name}: console: ${m.text()}`));
  return page;
};
let n = 0;
async function shoot(page, label, sizes) {
  n += 1;
  for (const vp of sizes) {
    await page.setViewportSize(vp);
    await sleep(700);
    await page.screenshot({ path: `${OUT}${String(n).padStart(2, '0')}-${label}-${vp.width}x${vp.height}.png` });
  }
}
async function join(page, name, sushi) {
  await page.waitForSelector('[data-testid=join]', { timeout: 20000 });
  await page.fill('[data-testid=join-name]', name);
  await page.click(`[data-testid=join] [role=radio][aria-label="${sushi}"]`);
  await page.click('[data-testid=join-submit]');
}
const dismiss = (page) => page.evaluate(() => window.__app.ctx.toasts.value.forEach((t) => window.__app.ctx.dismissToast(t.id)));
const panelIs = (page, id) => until(page, (p) => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === p, id, 12000);
async function mission(host, id, pcs, ph) {
  await host.evaluate((m) => window.__app.store.setMission(m), id);
  for (const p of pcs) await panelIs(p, id);
  await until(ph, (m) => window.__app.store.meta.value?.mission === m, id);
  await sleep(1200);
  for (const p of [...pcs, ph]) await dismiss(p);
  await sleep(300);
}

const browser = await chromium.launch();
await withServer(PORT, async (base) => {
  const ctx = await browser.newContext({ viewport: PCS[0], locale: 'ja-JP' });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const host = watch(await ctx.newPage(), 'host');
  const mem = watch(await ctx.newPage(), 'member');
  const ph = watch(await ctx.newPage(), 'phone');
  const cdp = await ctx.newCDPSession(ph);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: PHONE.width, height: PHONE.height, deviceScaleFactor: 2, mobile: true });
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await ph.setViewportSize(PHONE);

  await host.goto(`${base}/?as=${UID.host}`);
  await host.click('[data-testid=create-solo]');
  await join(host, 'あお', 'まぐろ');
  const hash = await host.evaluate(() => location.hash);
  await mem.goto(`${base}/?as=${UID.mem}${hash}`);
  await join(mem, 'みつ', 'えび');
  await ph.goto(`${base}/?as=${UID.ph}${hash}`);
  await join(ph, 'もも', 'いくら');
  await until(host, () => window.__app.store.members.value.length === 3, null, 20000);
  await until(ph, () => !!document.querySelector('[data-testid=phone-room]'), null, 20000);
  await sleep(1500);

  // ── あつまる（ロビー。進行役のリンクを控える札）
  await shoot(host, 'lobby-host', PCS);
  await shoot(mem, 'lobby-member', PCS);
  await shoot(ph, 'lobby-phone', [PHONE]);
  // 進行役の道具（上・作品をのこす所・いちばん下の版の印）
  await host.setViewportSize(PCS[0]);
  await host.click('[data-testid=host-entry]');
  await host.waitForSelector('[data-testid=host-drawer]');
  await sleep(600);
  await shoot(host, 'drawer-top', PCS);
  await host.evaluate(() => document.querySelector('[data-testid=host-export]')?.scrollIntoView({ block: 'center' }));
  await shoot(host, 'drawer-project', PCS);
  await host.evaluate(() => document.querySelector('[data-testid=build-stamp]')?.scrollIntoView({ block: 'end' }));
  check('進行役の道具のいちばん下に、版の印', /^版 \d\d\/\d\d \d\d:\d\d$/.test((await host.textContent('[data-testid=build-stamp]'))?.trim() ?? ''), await host.textContent('[data-testid=build-stamp]'));
  await shoot(host, 'drawer-bottom', PCS);
  await host.keyboard.press('Escape');
  await sleep(300);

  // ── 題目
  await host.click('[data-testid=start]');
  await mission(host, 'daimoku', [host, mem], ph);
  await mem.evaluate(() => {
    const s = window.__app.store;
    s.vote('title', 'ketsuron');
  });
  await host.evaluate(() => window.__app.store.vote('title', 'ketsuron'));
  await ph.evaluate(() => window.__app.store.vote('title', 'katari'));
  await sleep(800);
  await shoot(host, 'daimoku-host', PCS);
  await shoot(mem, 'daimoku-member', PCS);
  await shoot(ph, 'daimoku-phone', [PHONE]);
  await mem.setViewportSize(PCS[0]);
  await mem.click('button[aria-label$="をポスターで見る"] >> nth=1');
  await mem.waitForSelector('[data-testid=try-bar]');
  await host.evaluate(() => window.__app.store.setFigureMaxScale(1.05));
  await sleep(500);
  await shoot(mem, 'daimoku-trying-notice', PCS);
  await mem.click('[data-testid=try-bar] >> text=やめる');

  // ── ならべる（はみ出し → おさまりの札・はみ出しの札・お知らせ）
  await mission(host, 'narabe', [host, mem], ph);
  await shoot(mem, 'narabe-member', PCS);
  await host.evaluate(() => {
    const s = window.__app.store;
    s.setTypeScale(1.15);
    s.patchTheme({ density: 1.1 });
  });
  await until(mem, () => (window.__app.ctx.metrics.value?.overflowY ?? 0) > 0, null, 15000);
  await until(mem, () => [...document.querySelectorAll('[data-testid=fit-meter] button')].some((b) => b.textContent.includes('紙におさめる')), null, 30000);
  await host.evaluate(() => window.__app.ctx.toast({ text: 'ためしの気をつける知らせ', tone: 'warn', ttl: 20000 }));
  await sleep(600);
  await shoot(mem, 'narabe-overflow-plan', PCS);
  await shoot(host, 'narabe-overflow-host-notices', PCS);
  await shoot(ph, 'narabe-phone', [PHONE]);
  await mem.setViewportSize(PCS[0]);
  await mem.click('[data-preset=tate-zu-chuo] button[aria-label="たて・図をまんなかにをためす"]');
  await until(mem, () => !!window.__app.ctx.trying.value && !/はかっている/.test(window.__app.ctx.trying.value.label), null, 20000);
  await shoot(mem, 'narabe-trying-portrait', PCS);
  await mem.click('[data-testid=try-bar] >> text=やめる');
  await mem.setViewportSize(PCS[0]);
  await mem.locator('[data-testid=fit-meter] button', { hasText: '紙におさめる' }).first().click();
  await until(mem, () => (window.__app.ctx.metrics.value?.overflowY ?? 1) <= 0, null, 10000);
  await sleep(800);
  await shoot(host, 'narabe-fitted-host-notice', PCS);
  await shoot(mem, 'narabe-fitted-member', PCS);

  // ── ふんいき（ためしの帯の「まえ・つぎ」）
  await mission(host, 'funiki', [host, mem], ph);
  await shoot(mem, 'funiki-gallery', PCS);
  await mem.setViewportSize(PCS[0]);
  await mem.click('[data-theme=ehon] button[aria-label="えほんをためす"]');
  await until(mem, () => !!window.__app.ctx.trying.value && !/はかっている/.test(window.__app.ctx.trying.value.label), null, 20000);
  await host.evaluate(() => window.__app.store.setFigureMaxScale(1.0));
  await sleep(500);
  await shoot(mem, 'funiki-trying-steps', PCS);
  await mem.click('[data-testid=try-bar] >> text=やめる');
  await shoot(host, 'funiki-host', PCS);
  await shoot(ph, 'funiki-phone', [PHONE]);

  // ── すしと絵
  await mission(host, 'sushi', [host, mem], ph);
  await shoot(mem, 'sushi-member', PCS);
  await shoot(host, 'sushi-host', PCS);
  await shoot(ph, 'sushi-phone', [PHONE]);

  // ── しあげ（確かめの表・作品をのこす所・鍵）
  await mission(host, 'shiage', [host, mem], ph);
  await shoot(mem, 'shiage-member', PCS);
  await shoot(host, 'shiage-host', PCS);
  await host.evaluate(() => document.querySelector('[data-testid=shiage-lock]')?.scrollIntoView({ block: 'center' }));
  await shoot(host, 'shiage-host-bottom', PCS);
  await host.evaluate(() => window.__app.store.setLocked(true));
  await sleep(800);
  await shoot(mem, 'shiage-member-locked', PCS);
  await shoot(ph, 'shiage-phone-locked', [PHONE]);
  await host.evaluate(() => window.__app.store.setLocked(false));
  await sleep(500);

  check('ページのエラーと console.error が 0 件', errors.length === 0, errors.slice(0, 6).join('\n'));
  console.log(`\n写真: ${OUT}（${readdirSync(OUT).filter((f) => f.endsWith('.png')).length} 枚）`);
  await ctx.close();
});
await browser.close();
done();
