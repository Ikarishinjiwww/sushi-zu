/**
 * 部品の見本帳（demo/ui.html）を本物のブラウザで確かめる。
 *   node e2e/ui.e2e.mjs
 * 見ること: ページのエラーが 0、横にはみ出さない、部屋の画面で文字が切れない、
 * ポップオーバーが画面のはしでも画面の中に収まる、主な操作が動く。
 * 写真は shots/ui/ に置く。
 */
import { mkdirSync } from 'node:fs';
import { chromium, check, done, withServer } from './lib.mjs';

const PORT = 5184;
const OUT = new URL('../shots/ui/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

// 書体は Google Fonts から読む。外へ出られる環境ならプロキシを使い、出られなければ空の CSS を返す（エラーにしない）
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch(proxy ? { proxy: { server: proxy, bypass: '127.0.0.1,localhost' } } : {});
const errors = [];

async function open(base, hash, viewport, extra = {}) {
  const context = await browser.newContext({ viewport, locale: 'ja-JP', ignoreHTTPSErrors: true, ...extra });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${hash} ${viewport.width}: pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${hash} ${viewport.width}: console: ${m.text()}`);
  });
  if (!proxy) await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await page.goto(`${base}/demo/ui.html${hash}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(700);
  return page;
}

const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

/** 部屋の画面で、切れている文字をさがす（スクロールする箱の中の縦は除く） */
const clippedText = (page, root) =>
  page.evaluate((sel) => {
    const frame = document.querySelector(sel);
    if (!frame) return ['frame not found'];
    const out = [];
    const walker = document.createTreeWalker(frame, NodeFilter.SHOW_TEXT);
    const seen = new Set();
    while (walker.nextNode()) {
      const n = walker.currentNode;
      if (!n.textContent || !n.textContent.trim()) continue;
      const el = n.parentElement;
      if (!el || seen.has(el)) continue;
      seen.add(el);
      if (el.closest('[aria-hidden="true"]') || el.closest('[data-truncate-ok]')) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      // 自分の中で切れている（… になっている）
      if ((cs.overflow !== 'visible' || cs.textOverflow === 'ellipsis') && el.scrollWidth > el.clientWidth + 1) {
        out.push(`ellipsis: "${el.textContent.trim().slice(0, 30)}"`);
        continue;
      }
      // 外の箱で切れている
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        const as = getComputedStyle(a);
        const clipX = as.overflowX !== 'visible';
        const clipY = as.overflowY !== 'visible';
        if (!clipX && !clipY) continue;
        const ar = a.getBoundingClientRect();
        const scrollY = (as.overflowY === 'auto' || as.overflowY === 'scroll') && a.scrollHeight > a.clientHeight;
        const scrollX = (as.overflowX === 'auto' || as.overflowX === 'scroll') && a.scrollWidth > a.clientWidth;
        if (clipX && !scrollX && (r.left < ar.left - 1 || r.right > ar.right + 1)) {
          out.push(`cut x: "${el.textContent.trim().slice(0, 30)}"`);
          break;
        }
        if (clipY && !scrollY && (r.top < ar.top - 1 || r.bottom > ar.bottom + 1)) {
          out.push(`cut y: "${el.textContent.trim().slice(0, 30)}"`);
          break;
        }
        if (scrollX || scrollY) break; // スクロールすれば見える
      }
    }
    return out;
  }, root);

await withServer(PORT, async (base) => {
  // ───── 見本帳（PC の 3 つの大きさ） ─────
  for (const vp of [
    { width: 1280, height: 600 },
    { width: 1093, height: 520 },
    { width: 1920, height: 1080 },
  ]) {
    console.log(`\n見本帳 ${vp.width}×${vp.height}`);
    const page = await open(base, '', vp);
    check('横にはみ出さない', await noHScroll(page));
    check('すしが 8 つ描かれている', (await page.locator('#sushi svg[role="img"]').count()) === 8);
    await page.screenshot({ path: `${OUT}gallery-${vp.width}.png`, fullPage: vp.width === 1280 });

    if (vp.width === 1280) {
      // 舞台の下の列: ためしの帯の〔‹〕〔›〕と、左下のお知らせ（2 つの席）
      const lab = page.getByTestId('dock-lab');
      await lab.scrollIntoViewIfNeeded();
      await page.waitForTimeout(800);
      const at = () => lab.getByTestId('try-at').textContent();
      check('帯に〔‹〕〔›〕と位置（2 / 5）', (await lab.getByTestId('try-prev').count()) === 1 && (await at()) === '2 / 5');
      const bb = await lab.getByTestId('try-prev').boundingBox();
      check('〔‹〕は押せる大きさ（40px 以上）', !!bb && bb.width >= 40 && bb.height >= 40, JSON.stringify(bb));
      await lab.getByTestId('try-prev').click();
      check('〔‹〕で前へ。端では押せない', (await at()) === '1 / 5' && (await lab.getByTestId('try-prev').isDisabled()));
      for (let i = 0; i < 6; i += 1) if (!(await lab.getByTestId('try-next').isDisabled())) await lab.getByTestId('try-next').click();
      check('〔›〕で次へ。最後では押せない', (await at()) === '5 / 5' && (await lab.getByTestId('try-next').isDisabled()));
      const n1 = await lab.locator('[data-testid=toasts] [role=status]').count();
      check('帯があるとき、お知らせは 1 つだけ（帯の上）', n1 === 1);
      const geo = await lab.evaluate((el) => {
        const bar = el.querySelector('[data-testid=try-bar]').getBoundingClientRect();
        const t = el.querySelector('[data-testid=toasts] [role=status]').getBoundingClientRect();
        return { above: t.bottom <= bar.top + 0.5, left: Math.abs(t.left - bar.left) < 2 };
      });
      check('お知らせは帯のすぐ上・左そろえ', geo.above && geo.left, JSON.stringify(geo));
      await page.evaluate(() => window.__uiDemo.dockTry(false));
      await page.waitForTimeout(500);
      check('帯が無いとき、席は 2 つ（気をつける知らせが上）', await lab.evaluate((el) => {
        const ts = [...el.querySelectorAll('[data-testid=toasts] [role=status]')];
        return ts.length === 2 && ts[0].getAttribute('data-toast-tone') === 'warn' && ts[0].getBoundingClientRect().bottom <= ts[1].getBoundingClientRect().top;
      }));
      const ctlGap = await lab.evaluate((el) => {
        const c = el.querySelector('[data-testid=stage-controls]').getBoundingClientRect();
        const ts = [...el.querySelectorAll('[data-testid=toasts] [role=status]')].map((e) => e.getBoundingClientRect());
        return ts.every((r) => r.right <= c.left || r.bottom <= c.top);
      });
      check('お知らせは見え方の道具と重ならない', ctlGap);
      const firstEl = await lab.evaluate((el) => (window.__infoEl = el.querySelectorAll('[data-testid=toasts] [role=status]')[1]) !== undefined);
      await page.evaluate(() => window.__uiDemo.dockToast({ id: 'i2', text: 'みつが ならべかえた', who: { kind: 'ebi', name: 'みつ' }, duration: 0 }));
      await page.waitForTimeout(300);
      check('同じ席に来たら入れかわる（積まない・位置を動かさない）', firstEl && (await lab.evaluate((el) => {
        const ts = [...el.querySelectorAll('[data-testid=toasts] [role=status]')];
        return ts.length === 2 && ts[1] === window.__infoEl && ts[1].textContent.includes('みつが');
      })));
      await page.screenshot({ path: `${OUT}dock-lab-1280.png`, clip: await lab.boundingBox() });
      await page.evaluate(() => window.__uiDemo.dockTry(true));

      // ポップオーバー: はしと四すみで、画面の中に収まる
      const W = vp.width;
      const H = vp.height;
      const anchors = {
        左: { x: 0, y: H / 2 - 20, w: 30, h: 40 },
        右: { x: W - 30, y: H / 2 - 20, w: 30, h: 40 },
        上: { x: W / 2 - 20, y: 0, w: 40, h: 24 },
        下: { x: W / 2 - 20, y: H - 24, w: 40, h: 24 },
        左上: { x: 0, y: 0, w: 24, h: 24 },
        右下: { x: W - 24, y: H - 24, w: 24, h: 24 },
        紙ぜんぶ: { x: 20, y: 20, w: W - 40, h: H - 40 },
      };
      for (const [name, a] of Object.entries(anchors)) {
        await page.evaluate((b) => window.__uiDemo.openPopoverAt(b), a);
        await page.waitForTimeout(650);
        const box = await page.locator('[data-testid="lab-popover"]').boundingBox();
        const inside = !!box && box.x >= 0 && box.y >= 0 && box.x + box.width <= W + 0.5 && box.y + box.height <= H + 0.5;
        check(`ポップオーバーが画面の中（${name}）`, inside, JSON.stringify(box));
        if (name === '左' || name === '右') {
          const arrow = await page.locator('[data-testid="lab-popover"] [data-side]').count();
          check(`矢印が相手を指す（${name}）`, arrow === 1);
        }
        if (name === '右') await page.screenshot({ path: `${OUT}popover-right-edge.png` });
      }
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      check('Esc でポップオーバーが閉じる', (await page.locator('[data-testid="lab-popover"]').count()) === 0);

      // 動きを減らす
      await page.getByTestId('motion-toggle').click();
      const m = await page.evaluate(() => getComputedStyle(document.querySelector('.ui-root')).getPropertyValue('--ui-motion').trim());
      check('「動きを減らす」で --ui-motion が 0', m === '0', m);
    }
    await page.context().close();
  }

  // ───── 部屋の画面 ─────
  for (const [vp, hash] of [
    [{ width: 1280, height: 600 }, '#room'],
    [{ width: 1280, height: 600 }, '#room/narabe'],
    [{ width: 1280, height: 600 }, '#room/sushi'],
    [{ width: 1280, height: 600 }, '#room/shiage'],
    [{ width: 1093, height: 520 }, '#room'],
    [{ width: 1440, height: 900 }, '#room/daimoku'],
    [{ width: 1920, height: 1080 }, '#room/lobby'],
  ]) {
    console.log(`\n部屋 ${hash} ${vp.width}×${vp.height}`);
    const page = await open(base, hash, vp);
    check('横にはみ出さない', await noHScroll(page));
    const frame = await page.getByTestId('room-frame').boundingBox();
    check('部屋が画面にぴったり', !!frame && Math.abs(frame.width - vp.width) < 1 && Math.abs(frame.height - vp.height) < 1, JSON.stringify(frame));
    // 文字が切れない: 1280×600 は必ず、ほかも見ておく
    const bad = await clippedText(page, '[data-testid="room-frame"]');
    check('文字が切れていない', bad.length === 0, bad.slice(0, 6).join(' / '));
    await page.screenshot({ path: `${OUT}room${hash.replace(/[#/]/g, '-')}-${vp.width}x${vp.height}.png` });

    if (hash === '#room' && vp.width === 1280) {
      // キーボードで、上のバーへ行ける
      await page.keyboard.press('Tab');
      const focusInBar = await page.evaluate(() => !!document.activeElement?.closest('[data-testid="room-bar"]'));
      check('Tab で上のバーに入れる', focusInBar);

      // さわって変える
      await page.locator('[data-part-hit="heading"]').click();
      await page.waitForTimeout(650);
      const pop = await page.getByTestId('part-popover').boundingBox();
      const stage = await page.locator('[data-testid="room-frame"] section[aria-label="ポスター"]').boundingBox();
      check(
        '部分を押すと、舞台の中の横に選択肢が出る',
        !!pop && !!stage && pop.x >= stage.x && pop.y >= stage.y && pop.x + pop.width <= stage.x + stage.width + 0.5 && pop.y + pop.height <= stage.y + stage.height + 0.5,
        JSON.stringify(pop),
      );
      await page.screenshot({ path: `${OUT}room-part-popover-1280x600.png` });
      // 別の部分を押すと、閉じずに移る
      await page.locator('[data-part-hit="card"]').click();
      await page.waitForTimeout(650);
      check('別の部分へ、そのまま移る', (await page.getByTestId('part-popover').count()) === 1);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);

      // ためす → みんなに当てる → もどす
      await page.getByTestId('theme-card').nth(1).locator('button[aria-pressed]').first().click();
      await page.waitForTimeout(400);
      check('カードを押すと「ためし中」が出る', await page.getByTestId('try-bar').isVisible());
      await page.screenshot({ path: `${OUT}room-trying-1280x600.png` });
      await page.getByTestId('try-bar').getByRole('button', { name: 'みんなに当てる' }).click();
      await page.waitForTimeout(500);
      check('当てると「ためし中」が消える', (await page.getByTestId('try-bar').count()) === 0);
      check('「もどす」つきのお知らせが出る', await page.getByRole('button', { name: 'もどす' }).last().isVisible());
      await page.screenshot({ path: `${OUT}room-applied-1280x600.png` });

      // 進行役の道具
      await page.getByTestId('host-entry').click();
      await page.waitForTimeout(700);
      check('進行役の引き出しが開く', await page.getByTestId('host-drawer').isVisible());
      await page.screenshot({ path: `${OUT}room-host-drawer-1280x600.png` });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      check('Esc で引き出しが閉じる', (await page.getByTestId('host-drawer').count()) === 0);

      // はなれて見る
      await page.getByTestId('stage-controls').getByRole('button', { name: 'はなれて見る' }).click();
      check('はなれて見る: 距離が選べる', (await page.getByRole('radio', { name: '3 m' }).count()) === 1);
    }
    if (hash === '#room/shiage' && vp.width === 1280) {
      await page.getByTestId('save').click();
      await page.waitForTimeout(1300);
      check('のこすと、はんこが出る', (await page.getByTestId('celebration').count()) === 1);
      await page.screenshot({ path: `${OUT}room-saved-1280x600.png` });
    }
    await page.context().close();
  }

  // ───── 入口と入る（PC） ─────
  for (const hash of ['#landing', '#join']) {
    const vp = { width: 1280, height: 600 };
    console.log(`\n${hash} ${vp.width}×${vp.height}`);
    const page = await open(base, hash, vp);
    check('横にはみ出さない', await noHScroll(page));
    if (hash === '#join') {
      check('すしを選ぶまで入れない', await page.getByTestId('join-submit').isDisabled());
      await page.getByRole('radio', { name: 'えび' }).click();
      await page.getByTestId('join-name').fill('そら');
      check('呼び名とすしで入れる', await page.getByTestId('join-submit').isEnabled());
      check('ほかの人のすしは選べない', await page.getByRole('radio', { name: /まぐろ/ }).isDisabled());
    }
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}${hash.slice(1)}-1280x600.png` });
    await page.context().close();
  }

  // ───── スマホ（たて 390×844、タッチ） ─────
  for (const hash of ['#landing', '#join', '#phone-home', '#phone-adjust', '#phone-sent']) {
    const vp = { width: 390, height: 844 };
    console.log(`\nスマホ ${hash}`);
    const page = await open(base, hash, vp, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    check('横にはみ出さない', await noHScroll(page));
    if (hash === '#phone-home') {
      const shoot = await page.getByTestId('shoot').boundingBox();
      check('「絵を撮る」が大きい（親指で押せる）', !!shoot && shoot.height >= 200 && shoot.width >= 300);
      await page.getByTestId('shoot').tap();
      await page.waitForTimeout(400);
      check('撮ると整える画面へ', (await page.getByTestId('phone-adjust').count()) === 1);
    }
    if (hash === '#join') {
      await page.getByRole('radio', { name: 'いか' }).tap();
      await page.getByTestId('join-name').fill('こはる');
      check('スマホでも入れる', await page.getByTestId('join-submit').isEnabled());
    }
    await page.screenshot({ path: `${OUT}phone${hash.replace('#', '-')}.png` });
    await page.context().close();
  }

  // ───── 小さな押し場所（40px 以上） ─────
  {
    const page = await open(base, '#room', { width: 1280, height: 600 });
    const small = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-testid="room-frame"] button'))
        .filter((b) => !b.closest('[aria-hidden="true"]') && !b.hasAttribute('data-part-hit'))
        .map((b) => ({ r: b.getBoundingClientRect(), t: (b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 20) }))
        .filter(({ r }) => r.width > 0 && (r.width < 39.5 || r.height < 39.5))
        .map(({ r, t }) => `${t} ${Math.round(r.width)}×${Math.round(r.height)}`),
    );
    check('押せるものは 40px 以上', small.length === 0, small.join(' / '));
    await page.context().close();
  }

  console.log('');
  check('ページのエラーが 0', errors.length === 0, errors.slice(0, 5).join('\n'));
});

await browser.close();
done();
