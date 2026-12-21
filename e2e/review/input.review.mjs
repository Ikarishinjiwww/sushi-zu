/**
 * レビュー: マウスのホイール（ctrl なし）・キーボードだけで使えるか（単機の部屋、1280×600、拡大率 1.25）。
 *   node e2e/review/input.review.mjs
 */
import { setTimeout as sleep } from 'node:timers/promises';
import { check, done } from '../lib.mjs';
import { launchBrowser, until, withQuietServer } from './rt.mjs';
const errors = [];
await withQuietServer(5197, async (base) => {
  const browser = await launchBrowser();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 600 }, deviceScaleFactor: 1.25, locale: 'ja-JP' });
    await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/?as=keyboardaaaaaaa1`);
    await page.click('[data-testid=create-solo]');
    await page.waitForSelector('[data-testid=join]');
    // キーボードだけで入る
    await page.keyboard.press('Tab');
    await page.keyboard.type('きーぼ');
    let reached = false;
    for (let i = 0; i < 15 && !reached; i += 1) {
      await page.keyboard.press('Tab');
      reached = await page.evaluate(() => document.activeElement?.getAttribute('role') === 'radio');
    }
    check('キーボードで、すしを選ぶところまで行ける', reached);
    await page.keyboard.press('Space');
    let sub = false;
    for (let i = 0; i < 15 && !sub; i += 1) {
      await page.keyboard.press('Tab');
      sub = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'join-submit');
    }
    check('キーボードで「入る」まで行ける', sub);
    await page.keyboard.press('Enter');
    check('キーボードだけで入れた', await until(page, () => !!window.__app?.store?.me.value));
    await sleep(1500);
    const zoom0 = await page.evaluate(() => document.querySelector('[data-testid=stage]')?.textContent?.match(/(\d+)%/)?.[1]);
    const stage = await page.$('[data-testid=stage]');
    const bb = await stage.boundingBox();
    await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
    for (let i = 0; i < 5; i += 1) await page.mouse.wheel(0, 200);
    await sleep(400);
    const scrolled = await page.evaluate(() => ({ doc: document.scrollingElement.scrollTop, zoom: document.querySelector('[data-testid=stage]')?.textContent?.match(/(\d+)%/)?.[1] }));
    console.log('   zoom before', zoom0, 'after plain wheel', scrolled.zoom, 'page scrollTop', scrolled.doc);
    check('ctrl なしのホイールで、ページ全体はスクロールしない', scrolled.doc === 0);
    // Tab で上のバーの「もどす」まで行けるか（フォーカスが閉じこめられないか）
    const seen = new Set();
    for (let i = 0; i < 60; i += 1) {
      await page.keyboard.press('Tab');
      seen.add(await page.evaluate(() => document.activeElement?.getAttribute('data-testid') || document.activeElement?.getAttribute('aria-label') || document.activeElement?.tagName));
    }
    console.log('   focus visited:', [...seen].slice(0, 40).join(' | '));
    check('Tab で 10 種類以上のところに行ける（閉じこめられない）', seen.size >= 10, String(seen.size));
    check('エラー 0 件', errors.length === 0, errors.join('\n'));
  } finally {
    await browser.close();
  }
});
done();
