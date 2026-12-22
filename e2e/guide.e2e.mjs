/**
 * 案内（いまやること・光・最初のヒント・ステップが変わったときのカード・プレビューのキー）を、本物のブラウザで確かめる。
 *   E2E_PORT=5351 node e2e/guide.e2e.mjs
 *
 * 練習用のつなぎ（同じブラウザの中で ?as= を変えて、ホスト + メンバーの 2 人）。1280×720 と 1093×520。
 * - どのステップでも「いま」の行は 0 個か 1 個
 * - 根の data-guide-now の相手が、画面にあって見える（相手がまだ無いステップは「まだ」と数えて、落とさない）
 * - ステップが変わると、カードが出て、消える
 * - 最初のヒントは 1 回だけ（読みこみ直しても出ない）・同時に 2 つ出ない
 * - プレビュー中の Space（反映前と比べる）・Esc（やめる）・← →（前・次の案）。Enter では反映しない
 * - ページのエラーと console.error が 0 件
 * 絵は shots/app2/a/ に置く。
 */
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, check, done, withServer } from './lib.mjs';

const PORT = 5351;
const OUT = new URL('../shots/app2/a/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const BIG = { width: 1280, height: 720 };
const SMALL = { width: 1093, height: 520 };
const UID = { host: 'hostguideaaaaaa1', mem: 'membguidebbbbbb1' };
const STEPS = ['lobby', 'daimoku', 'narabe', 'funiki', 'sushi', 'shiage'];

const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch(proxy ? { proxy: { server: proxy, bypass: '127.0.0.1,localhost' } } : {});
const errors = [];
/** 相手の data-guide がまだ無かったステップ（ほかの人が作っている途中。落とさずに数える） */
const notYet = [];

function watch(page, label) {
  page.on('pageerror', (e) => errors.push(`${label}: pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${label}: console: ${m.text()}`);
  });
  return page;
}

async function until(page, fn, arg = null, timeout = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try {
      if (await page.evaluate(fn, arg)) return true;
    } catch {
      /* 読みこみ中 */
    }
    await sleep(100);
  }
  return false;
}

const shot = async (page, name) => {
  const w = page.viewportSize()?.width ?? 0;
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}${name}-${w}.png` });
};

async function join(page, name, sushi) {
  await page.waitForSelector('[data-testid=join]', { timeout: 15000 });
  await page.fill('[data-testid=join-name]', name);
  await page.click(`[data-testid=join] [role=radio][aria-label^="${sushi}"]`);
  await page.click('[data-testid=join-submit]');
  await page.waitForSelector('[data-testid=room-pc]', { timeout: 15000 });
}

/** 画面の案内のようす */
const guideState = (page) =>
  page.evaluate(() => {
    const root = document.querySelector('.ui-root');
    const now = root?.getAttribute('data-guide-now') ?? null;
    const nowRows = document.querySelectorAll('[data-testid=task-card] [data-state=now]').length;
    let target = null;
    if (now) {
      const list = [...document.querySelectorAll(`.ui-root [data-guide="${now}"]`)].filter((el) => !el.closest('.ui-poster-slot'));
      const vis = list.find((el) => {
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) return false;
        const cs = getComputedStyle(el);
        return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
      });
      target = { count: list.length, visible: !!vis };
    }
    // 「いまやること」の高さと、パネルの高さ（3 分の 1 をこえないこと）
    const card = document.querySelector('[data-testid=task-card]')?.getBoundingClientRect();
    const slot = document.querySelector('[data-testid=panel-slot]')?.getBoundingClientRect();
    // ヒントの吹き出しが、押せるもの（自分の × を除く）にかぶっていないか
    const tip = document.querySelector('[data-testid=coach-tip]');
    let covers = [];
    if (tip) {
      const t = tip.getBoundingClientRect();
      covers = [...document.querySelectorAll('button, [role=button], a[href], input')]
        .filter((b) => !tip.contains(b) && !b.closest('[data-testid=coach-tip]'))
        .filter((b) => {
          const r = b.getBoundingClientRect();
          if (r.width < 2 || r.height < 2) return false;
          const ix = Math.min(r.right, t.right) - Math.max(r.left, t.left);
          const iy = Math.min(r.bottom, t.bottom) - Math.max(r.top, t.top);
          return ix > 4 && iy > 4;
        })
        .map((b) => (b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 20));
    }
    return {
      cardH: card ? Math.round(card.height) : 0,
      slotH: slot ? Math.round(slot.height) : 0,
      covers,
      now,
      nowRows,
      target,
      tips: document.querySelectorAll('[data-testid=coach-tip]').length,
      card: document.querySelectorAll('[data-testid=task-card]').length,
      panel: document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') ?? null,
    };
  });

async function checkStep(page, who, step) {
  const g = await guideState(page);
  check(`${who}・${step}: 「いま」の行は 0 個か 1 個`, g.nowRows <= 1, JSON.stringify(g));
  if (g.now) {
    if (!g.target || g.target.count === 0) {
      notYet.push(`${who}・${step}: data-guide="${g.now}" の相手がまだ無い`);
      console.log(`  … ${who}・${step}: data-guide="${g.now}" の相手がまだ無い（まだ）`);
    } else check(`${who}・${step}: 光る相手（${g.now}）が画面にあって見える`, g.target.visible, JSON.stringify(g));
  }
  if (g.card > 0 && g.slotH > 0) check(`${who}・${step}: 「いまやること」はパネルの高さの 3 分の 1 まで（${g.cardH}/${g.slotH}px）`, g.cardH <= g.slotH / 3 + 1, JSON.stringify(g));
  if (g.tips > 0) check(`${who}・${step}: ヒントの吹き出しが、押せるものをふさがない`, g.covers.length === 0, g.covers.join(' / '));
  if (g.card === 0) {
    notYet.push(`${who}・${step}: パネルに「いまやること」がまだ無い`);
    console.log(`  … ${who}・${step}: パネルに「いまやること」がまだ無い（まだ）`);
  }
  return g;
}

/** ホストがステップを進める（ストアを直接。パネルの「始める」はほかの人の持ち場） */
const setMission = (page, id) => page.evaluate((m) => window.__app.store.setMission(m), id);

await withServer(PORT, async (base) => {
  const context = await browser.newContext({ viewport: BIG, deviceScaleFactor: 2, locale: 'ja-JP', permissions: ['clipboard-read', 'clipboard-write'] });
  if (!proxy) await context.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const host = watch(await context.newPage(), 'host');
  await host.goto(`${base}/?as=${UID.host}`);
  await host.waitForSelector('[data-testid=landing]');
  await host.click('[data-testid=create-solo]');
  const hash = await (async () => {
    await host.waitForSelector('[data-testid=join]');
    return host.evaluate(() => location.hash);
  })();
  await join(host, 'あお', 'まぐろ');
  const mem = watch(await context.newPage(), 'mem');
  await mem.goto(`${base}/?as=${UID.mem}${hash}`);
  await join(mem, 'みどり', 'えび');
  check('2 人がルームに入る', await until(host, () => window.__app.store.members.value.length === 2));

  // ── バー ──
  check('バーに「？」がある', (await host.locator('[data-testid=help]').count()) === 1);
  await host.click('[data-testid=help]');
  check('「？」で使い方が開く', await until(host, () => !!document.querySelector('[data-testid=help-sheet]')));
  await shot(host, 'help');
  await host.keyboard.press('Escape');
  check('Esc で使い方が閉じる', await until(host, () => !document.querySelector('[data-testid=help-sheet]')));
  check('メンバーには「次のステップへ」が無い', (await mem.locator('[data-guide=next-step]').count()) === 0);
  // 集合のあいだは、パネルの「始める」で進める（同じ操作を 2 か所に置かない）。バーの「次のステップへ」はステップ 2 から
  check('集合のあいだ、ホストのバーに「次のステップへ」は無い', (await host.locator('[data-testid=room-bar] [data-guide=next-step]').count()) === 0);
  await mem.click('[data-testid=undo]', { force: true });
  check('戻せるものが無いとき「元に戻す」を押すと、そう言う', await until(mem, () => document.body.textContent.includes('元に戻せる操作がありません')));

  // ── ステップごと ──
  for (const [i, step] of STEPS.entries()) {
    if (i > 0) {
      await setMission(host, step);
      // ステップが変わった瞬間のカード（全員の画面）
      const both = (await until(host, () => !!document.querySelector('[data-testid=step-card]'), null, 3000)) && (await until(mem, () => !!document.querySelector('[data-testid=step-card]'), null, 3000));
      check(`${step}: ステップが変わると、カードが出る（2 人とも）`, both);
      if (i === 1) {
        await host.setViewportSize(BIG);
        await shot(mem, 'step-card');
      }
      const gone = (await until(host, () => !document.querySelector('[data-testid=step-card]'), null, 5000)) && (await until(mem, () => !document.querySelector('[data-testid=step-card]'), null, 5000));
      check(`${step}: カードは 2.5 秒ほどで消える`, gone);
      check(`${step}: パソコンでは「進みました」のお知らせは出さない`, !(await mem.evaluate(() => [...document.querySelectorAll('[data-ui-notices]')].some((e) => e.textContent.includes('に進みました')))));
    }
    await until(mem, (s) => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === s, step);
    if (i > 0 && i < STEPS.length - 1) check(`${step}: ホストのバーに「次のステップへ」がある`, (await host.locator('[data-testid=room-bar] [data-guide=next-step]').count()) === 1);
    for (const vp of [BIG, SMALL]) {
      await host.setViewportSize(vp);
      await mem.setViewportSize(vp);
      await sleep(250);
      await checkStep(host, `ホスト${vp.width}`, step);
      await checkStep(mem, `メンバー${vp.width}`, step);
      await shot(host, `${i + 1}-${step}-host`);
      await shot(mem, `${i + 1}-${step}-member`);
    }
  }

  // ── 自分だけほかのステップを開いたとき ──
  await mem.setViewportSize(BIG);
  await mem.evaluate(() => (window.__app.ctx.panel.value = 'daimoku'));
  await sleep(200);
  const away = await guideState(mem);
  check('ほかのステップのパネルを自分だけ開くと、根に「いま」を付けない', away.now === null, JSON.stringify(away));
  check('そのパネルの「いまやること」は「ステップ2を見ています」と戻るボタン', await until(mem, () => (document.querySelector('[data-testid=guide-elsewhere]')?.textContent ?? '').includes('ステップ2を見ています')));
  await mem.click('[data-testid=guide-back]');
  check('戻るボタンで、いまのステップのパネルに戻る', await until(mem, () => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === window.__app.store.meta.value.mission));
  await mem.evaluate(() => (window.__app.ctx.panel.value = 'daimoku'));
  await sleep(200);
  await shot(mem, 'elsewhere');
  await mem.evaluate(() => (window.__app.ctx.panel.value = window.__app.store.meta.value.mission));

  // ── プレビュー中のキー（スタイルのステップで、ストアを通さずに ctx.tryOut で） ──
  await setMission(host, 'funiki');
  await until(mem, () => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === 'funiki');
  await until(mem, () => !document.querySelector('[data-testid=step-card]'), null, 5000);
  await mem.setViewportSize(BIG);
  await mem.evaluate(() => {
    const ctx = window.__app.ctx;
    window.__tries = { prev: 0, next: 0, apply: 0 };
    const design = window.__app.store.design.value;
    const theme = { ...design.theme, palette: { ...design.theme.palette } };
    ctx.tryOut({
      label: 'テスト',
      patch: { theme },
      apply: () => (window.__tries.apply += 1),
      step: { prev: () => (window.__tries.prev += 1), next: () => (window.__tries.next += 1), at: '2/5' },
    });
  });
  check('プレビューの帯が出る', await until(mem, () => !!document.querySelector('[data-testid=try-bar]')));
  check('プレビューの帯に「反映前と比べる」がある', (await mem.locator('[data-testid=try-compare]').count()) === 1);
  const tipA = await until(mem, () => document.querySelectorAll('[data-testid=coach-tip]').length === 1, null, 3000);
  check('はじめてプレビューの帯が出ると、ヒントが 1 つ出る', tipA);
  await shot(mem, 'preview-hint');
  await mem.keyboard.down('Space');
  check('Space を押しているあいだ、反映前と比べる', await until(mem, () => window.__app.ctx.comparing.value === true && window.__app.ctx.preview.value === null));
  check('比べているあいだ、舞台に「反映前のポスターを表示しています」', await until(mem, () => !!document.querySelector('[data-testid=compare-note]')));
  check('何か操作すると、ヒントは消える', await until(mem, () => document.querySelectorAll('[data-testid=coach-tip]').length === 0));
  await shot(mem, 'comparing');
  await mem.keyboard.up('Space');
  check('Space を離すと、プレビューに戻る', await until(mem, () => window.__app.ctx.comparing.value === false && window.__app.ctx.preview.value !== null && !document.querySelector('[data-testid=compare-note]')));
  await mem.keyboard.press('ArrowRight');
  await mem.keyboard.press('ArrowLeft');
  check('← → で前・次の案', await until(mem, () => window.__tries.prev === 1 && window.__tries.next === 1), JSON.stringify(await mem.evaluate(() => window.__tries)));
  await mem.focus('[data-testid=try-bar] [data-guide=apply-all]');
  await mem.keyboard.press('Enter');
  await sleep(200);
  check('Enter では反映しない', (await mem.evaluate(() => window.__tries.apply)) === 0);
  await mem.locator('body').click({ position: { x: 5, y: 300 } }).catch(() => undefined);
  await mem.keyboard.press('Escape');
  check('Esc でプレビューをやめる', await until(mem, () => !window.__app.ctx.trying.value));
  // 読みこみ直しても、同じヒントは出ない
  await mem.reload();
  await mem.waitForSelector('[data-testid=room-pc]', { timeout: 15000 });
  await sleep(500);
  await mem.evaluate(() => {
    const ctx = window.__app.ctx;
    const design = window.__app.store.design.value;
    ctx.tryOut({ label: 'テスト', patch: { theme: { ...design.theme } }, apply: () => undefined });
  });
  await until(mem, () => !!document.querySelector('[data-testid=try-bar]'));
  await sleep(800);
  check('読みこみ直しても、見たヒントはもう出ない', (await mem.locator('[data-testid=coach-tip]').count()) === 0);
  await mem.evaluate(() => window.__app.ctx.stopTrying());

  // ── 色覚シミュレーションの口 ──
  await mem.evaluate(() => (window.__app.ctx.cvd.value = 'p'));
  check('ctx.cvd で、舞台にフィルターがかかる', await until(mem, () => document.querySelector('[data-testid=stage-host]')?.getAttribute('data-cvd') === 'p' && getComputedStyle(document.querySelector('[data-testid=stage-host]')).filter.includes('sushi-cvd-p')));
  await shot(mem, 'cvd-p');
  await mem.evaluate(() => (window.__app.ctx.cvd.value = null));
  check('null で外れる', await until(mem, () => !document.querySelector('[data-testid=stage-host]')?.hasAttribute('data-cvd')));

  // ── ロック中・ホストがいない ──
  await host.evaluate(() => window.__app.store.setLocked(true));
  check('ロック中: メンバーの舞台に 1 行', await until(mem, () => !!document.querySelector('[data-testid=locked-note]')));
  await shot(mem, 'locked');
  await host.evaluate(() => window.__app.store.setLocked(false));
  check('ロックを外すと、1 行も消える', await until(mem, () => !document.querySelector('[data-testid=locked-note]')));
  await host.close();
  check('ホストがいなくなると、メンバーに「ホストが一時的に離れています」', await until(mem, () => !!document.querySelector('[data-testid=host-away-note]'), null, 15000));
  await shot(mem, 'host-away');

  await context.close();
});

await browser.close();
if (notYet.length) console.log(`\nまだ（ほかの人の持ち場の相手が無い）: ${notYet.length} 件\n  ${notYet.join('\n  ')}`);
check('ページのエラーと console.error が 0 件', errors.length === 0, errors.slice(0, 8).join(' / '));
done();
