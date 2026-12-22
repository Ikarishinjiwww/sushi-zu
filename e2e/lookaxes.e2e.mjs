/**
 * 色・フォントの部品の確かめ（node e2e/lookaxes.e2e.mjs）。demo/look.html（部品を、パネルの幅 360px に置いたページ）で:
 *   カードの数・押すと onTry が正しいテーマで呼ばれる・適用中の印・2 列・1093×520 で切れない・どの順に押しても最後に押したもの。
 */
import { check, done, launch, withServer } from './lib.mjs';

// 共有の開発サーバー（E2E_BASE、例 http://127.0.0.1:5300）があれば、それを使う（自分でサーバーを立てない）
const serve = (fn) => (process.env.E2E_BASE ? fn(process.env.E2E_BASE.replace(/\/$/, '')) : withServer(5356, fn));
await serve(async (base) => {
  const { browser, newPage, errors } = await launch();

  for (const vp of [
    { width: 1280, height: 720 },
    { width: 1093, height: 520 },
  ]) {
    const page = await newPage({ viewport: vp });
    const tag = `${vp.width}×${vp.height}`;
    await page.goto(`${base}/demo/look.html?what=color&theme=mint`);
    await page.waitForSelector('[data-testid="colorway-picker"] [data-testid="theme-card"]', { timeout: 60000 });

    const expectCount = await page.evaluate(async () => {
      const { lookItems } = await import('/src/app/look/logic.ts');
      const d = window.__look.design();
      return { color: lookItems(d.theme, d.theme, 'color').length, font: lookItems(d.theme, d.theme, 'font').length };
    });
    const cards = page.locator('[data-testid="colorway-picker"] [data-testid="theme-card"]');
    check(`${tag}: 色のカードの数（${expectCount.color}）`, (await cards.count()) === expectCount.color, String(await cards.count()));

    // 2 列: 最初の 2 枚は同じ高さ、3 枚目は下の段
    const boxes = await page.evaluate(() => [...document.querySelectorAll('[data-testid="colorway-picker"] [data-testid="theme-card"]')].slice(0, 3).map((e) => e.getBoundingClientRect().toJSON()));
    check(`${tag}: 2 列にならぶ`, Math.abs(boxes[0].top - boxes[1].top) < 2 && boxes[1].left > boxes[0].left + 50 && boxes[2].top > boxes[0].bottom - 2, JSON.stringify(boxes.map((b) => [b.left, b.top])));

    // 切れない: パネルの中に収まり、横にはみ出さない・名前が切れない
    const fit = await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="look-panel"]').getBoundingClientRect();
      const out = [...document.querySelectorAll('[data-testid="colorway-picker"] [data-testid="theme-card"]')].filter((e) => {
        const r = e.getBoundingClientRect();
        return r.left < panel.left - 0.5 || r.right > panel.right + 0.5;
      }).length;
      const names = [...document.querySelectorAll('[data-testid="colorway-picker"] [data-testid="theme-card"] > div:nth-child(2) > span:first-child > span')];
      const clipped = names.filter((n) => n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1).map((n) => n.textContent);
      const scrollX = document.documentElement.scrollWidth > document.documentElement.clientWidth;
      return { out, clipped, scrollX };
    });
    check(`${tag}: カードがパネルの外にはみ出さない`, fit.out === 0, String(fit.out));
    check(`${tag}: 名前が切れない`, fit.clipped.length === 0, fit.clipped.join('・'));
    check(`${tag}: ページが横にスクロールしない`, !fit.scrollX);

    // 2 色の丸が、名前の左に出ている
    const dots = await page.evaluate(() => {
      const lead = document.querySelector('[data-key="color:cobalt"] [data-testid="theme-lead"]');
      const name = document.querySelector('[data-key="color:cobalt"] [data-testid="theme-lead"] + span');
      const ds = lead ? [...lead.querySelectorAll('[data-testid="look-dot"]')].map((d) => getComputedStyle(d).backgroundColor) : [];
      return { ds, left: !!lead && !!name && lead.getBoundingClientRect().right <= name.getBoundingClientRect().left + 0.5 };
    });
    check(`${tag}: 色のカードの名前の左に 2 色の丸`, dots.left && dots.ds.join() === 'rgb(31, 63, 224),rgb(255, 228, 92)', JSON.stringify(dots));
    check(`${tag}: 色のカードは、どれも 2 色の丸を持つ`, (await page.locator('[data-testid="colorway-picker"] [data-testid="theme-lead"]').count()) === expectCount.color);

    // 適用中: いまのミントの色は、組の「ミント」
    const appliedKeys = await page.evaluate(() => [...document.querySelectorAll('[data-testid="colorway-picker"] [data-applied="1"]')].map((e) => e.getAttribute('data-key')));
    check(`${tag}: 適用中の印は「ミント」だけ`, JSON.stringify(appliedKeys) === '["color:mint"]', JSON.stringify(appliedKeys));
    check(`${tag}: 適用中の文字が出る`, (await page.locator('[data-key="color:mint"]').innerText()).includes('適用中'));

    // 押すと onTry が正しいテーマで呼ばれる
    await page.locator('[data-key="color:budou"] [data-testid="theme-card"] button').first().click();
    const t1 = await page.evaluate(async () => {
      const { recolor, colorwayById } = await import('/src/presets/colorways.ts');
      const { sanitizeTheme } = await import('/src/contracts/design.ts');
      const { SHIROKURO } = await import('/src/presets/themes.ts');
      const last = window.__look.tries.at(-1);
      const want = recolor(window.__look.design().theme, colorwayById('budou'));
      return { key: last.key, name: last.name, what: last.what, ok: JSON.stringify(last.theme) === JSON.stringify(want), safe: JSON.stringify(sanitizeTheme(last.theme, SHIROKURO)) === JSON.stringify(last.theme) };
    });
    check(`${tag}: ぶどう色を押すと onTry（key・名前・what）`, t1.key === 'color:budou' && t1.name === 'ぶどう色' && t1.what === 'color', JSON.stringify(t1));
    check(`${tag}: onTry のテーマ = recolor(いまのテーマ, ぶどう)・読める色`, t1.ok && t1.safe);
    check(`${tag}: 押したカードに「プレビュー中」`, (await page.locator('[data-key="color:budou"]').innerText()).includes('プレビュー中'));
    check(`${tag}: プレビュー中も、ミントのカードは同じテーマ（base が変わっても、ならびは同じ）`, (await cards.count()) === expectCount.color);

    // プレビュー中のまま、ほかの色を何回か押してから反映 → 最後に押した色
    for (const k of ['tomato', 'ichigo', 'cobalt', 'lemon']) await page.locator(`[data-key="color:${k}"] [data-testid="theme-card"] button`).first().click();
    await page.evaluate(() => window.__look.apply());
    const after = await page.evaluate(async () => {
      const { colorwayOf } = await import('/src/presets/colorways.ts');
      return colorwayOf(window.__look.design().theme);
    });
    check(`${tag}: 何回押しても、反映したのは最後に押した色（レモン）`, after === 'lemon', String(after));
    await page.waitForFunction(() => document.querySelector('[data-key="color:lemon"]')?.getAttribute('data-applied') === '1');
    check(`${tag}: 反映後は「レモン」に適用中`, true);

    // 元の色のカード: ミントは無い。深夜営業で確かめる
    // フォントへ切りかえ
    await page.evaluate(() => window.__look.setWhat('font'));
    await page.waitForSelector('[data-testid="typeset-picker"] [data-testid="theme-card"]');
    const fcards = page.locator('[data-testid="typeset-picker"] [data-testid="theme-card"]');
    const fexp = await page.evaluate(async () => {
      const { lookItems } = await import('/src/app/look/logic.ts');
      const d = window.__look.design();
      return lookItems(d.theme, d.theme, 'font').map((i) => i.key);
    });
    check(`${tag}: フォントのカードの数（${fexp.length}）`, (await fcards.count()) === fexp.length);
    check(`${tag}: フォントの先頭は「元のフォント」（ミントの書体は組に無い…なら）`, fexp[0] === 'font:base' || fexp.includes('font:maru'));
    await page.locator('[data-key="font:mincho"] [data-testid="theme-card"] button').first().click();
    const t2 = await page.evaluate(async () => {
      const { retype, typesetById } = await import('/src/presets/typesets.ts');
      const last = window.__look.tries.at(-1);
      const want = retype(window.__look.design().theme, typesetById('mincho'));
      return { key: last.key, what: last.what, ok: JSON.stringify(last.theme) === JSON.stringify(want), palette: JSON.stringify(last.theme.palette) === JSON.stringify(window.__look.design().theme.palette) };
    });
    check(`${tag}: 明朝を押すと onTry（what=font）・色は変わらない`, t2.key === 'font:mincho' && t2.what === 'font' && t2.ok && t2.palette, JSON.stringify(t2));
    await page.evaluate(() => window.__look.apply());
    await page.waitForFunction(() => document.querySelector('[data-key="font:mincho"]')?.getAttribute('data-applied') === '1');
    const fApplied = await page.evaluate(() => [...document.querySelectorAll('[data-testid="typeset-picker"] [data-applied="1"]')].map((e) => e.getAttribute('data-key')));
    check(`${tag}: フォントの適用中は「明朝」だけ`, JSON.stringify(fApplied) === '["font:mincho"]', JSON.stringify(fApplied));
    // 色の組はそのまま（フォントを替えても、色はレモンのまま）
    const still = await page.evaluate(async () => (await import('/src/presets/colorways.ts')).colorwayOf(window.__look.design().theme));
    check(`${tag}: フォントを替えても色はレモンのまま`, still === 'lemon', String(still));
    // 元のフォントに戻せる
    if (fexp[0] === 'font:base') {
      await page.locator('[data-key="font:base"] [data-testid="theme-card"] button').first().click();
      await page.evaluate(() => window.__look.apply());
      const back = await page.evaluate(async () => {
        const { isOriginalFonts } = await import('/src/presets/typesets.ts');
        return isOriginalFonts(window.__look.design().theme);
      });
      check(`${tag}: 「元のフォント」で、もとの書体に戻る`, back);
    }
    await page.close();
  }

  // 深夜営業: 元の色のカードがあり、トマトのあとで元に戻せる
  {
    const page = await newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(`${base}/demo/look.html?what=color&theme=shinya`);
    await page.waitForSelector('[data-testid="colorway-picker"] [data-testid="theme-card"]', { timeout: 60000 });
    const first = await page.evaluate(() => document.querySelector('[data-testid="colorway-picker"] [data-key]')?.getAttribute('data-key'));
    check('深夜営業: 先頭は「元の色」で、適用中', first === 'color:base' && (await page.locator('[data-key="color:base"]').getAttribute('data-applied')) === '1');
    await page.locator('[data-key="color:tomato"] [data-testid="theme-card"] button').first().click();
    await page.evaluate(() => window.__look.apply());
    await page.locator('[data-key="color:base"] [data-testid="theme-card"] button').first().click();
    await page.evaluate(() => window.__look.apply());
    const back = await page.evaluate(async () => (await import('/src/presets/colorways.ts')).isOriginalColors(window.__look.design().theme));
    check('深夜営業: トマト → 元の色 で、もとの色に戻る', back);
    await page.close();
  }

  check('ページのエラーなし', errors.length === 0, errors.slice(0, 3).join(' / '));
  await browser.close();
});
done();
