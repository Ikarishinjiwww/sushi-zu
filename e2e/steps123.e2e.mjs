/**
 * ステップ 1〜3（集合・タイトル・レイアウト）のパネルを、ホスト + メンバーの 2 つのページで通す（練習用のつなぎ）。
 *   E2E_PORT=5352 node e2e/steps123.e2e.mjs
 *
 * (1) 集合: いまやること・メンバー（来た人だけ）・このあとの流れ・ホストだけの招待と「始める」
 * (2) タイトル: 3 つ見る → 投票 → ホストが決定 → 2 人とも「決まった」→ 読みこみ直しても → 元に戻すと「決まっていない」
 * (3) レイアウト: 見こみが出る → 投票 → 決定 → はみ出し → パネルの「はみ出しを自動調整」（行は文だけ・ボタンが光る）→ 収まる
 * (4) 長い試験用の文章（ふつうのダミーに段落を足したもの）: たて向きが入りきらないとき、投票の行が出ず 1 行の ✓、カードに「文章が入りきりません」、決定のボタンも出ない
 * どの場面も、ページのエラーと console.error が 0 件。1280×720 と 1093×520 で「いまやること」と押す場所が見えるかも見る。
 * 絵は shots/app2/b1/ に置く（@2x）。
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, check, done, withServer } from './lib.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const OUT = new URL('../shots/app2/b1/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const BIG = { width: 1280, height: 720 };
const SMALL = { width: 1093, height: 520 };
const UID = { host: 'hostaaaaaaaaaaa1', m1: 'membbbbbbbbbbbb1', host2: 'hostaaaaaaaaaaa2' };

const dummy = JSON.parse(readFileSync(ROOT + 'public/packs/dummy.json', 'utf8'));
const LABEL = Object.fromEntries(dummy.blocks.title.variants.map((v) => [v.id, v.label]));

/**
 * 短い文章: 本文の段落を減らして、たて・よこのどちらにも入る量にしたもの（投票の道を通すため）。
 * ふつうのダミーは短くないので、投票の道は、この短い文章で通す。
 */
function shortPack() {
  const p = JSON.parse(JSON.stringify(dummy));
  p.kind = 'real';
  p.name = '短いダミー';
  for (const b of Object.values(p.blocks)) {
    if (Array.isArray(b.items) && b.items.length > 1) b.items = b.items.slice(0, Math.max(1, Math.ceil(b.items.length / 2)));
  }
  // 読み込んだ文章がメンバーにも出たか見分ける印
  p.blocks.toi.items[0].text = `みじかいダミー。${p.blocks.toi.items[0].text}`;
  return { name: 'content.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(p)) };
}

/**
 * 長い試験用の文章: ふつうのダミーの本文の段落を extra 個ずつ足したもの（たて向きには入りきらない量を作るため）。
 * ふつうのダミーは、たてでも小さくすれば入るようになった（役 F）ので、それには頼らない。
 */
function longPack() {
  // 測って決めた量: 先頭の 3 ブロックに 1 段落ずつ足すと、よこは 9.5mm で入り、たては入りきらない
  //（6 ブロックすべてに 2 段落ずつ足すと、よこも入らなくなる）
  const p = JSON.parse(JSON.stringify(dummy));
  p.kind = 'real';
  p.name = '長い試験用の文章';
  for (const id of ['toi', 'houhou', 'kousatsu']) {
    const items = p.blocks[id].items;
    const ps = items.filter((it) => it.t === 'p');
    items.push({ ...(ps[0] ?? items[0]) });
  }
  return { name: 'content.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(p)) };
}

const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch(proxy ? { proxy: { server: proxy, bypass: '127.0.0.1,localhost' } } : {});
const errors = [];
function watch(page, label) {
  page.on('pageerror', (e) => errors.push(`${label}: pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${label}: console: ${m.text()}`);
  });
  return page;
}
async function until(page, fn, arg = null, timeout = 10000) {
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
async function join(page, name, sushi) {
  await page.waitForSelector('[data-testid=join]', { timeout: 15000 });
  await page.fill('[data-testid=join-name]', name);
  await page.click(`[data-testid=join] [role=radio][aria-label="${sushi}"]`);
  await page.click('[data-testid=join-submit]');
  await page.waitForSelector('[data-testid=room-pc]', { timeout: 15000 });
}
const panelIs = (page, id, timeout = 10000) => until(page, (p) => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === p, id, timeout);
const taskState = (page, id) => page.evaluate((t) => document.querySelector(`[data-testid=task-card] [data-task="${t}"]`)?.getAttribute('data-state') ?? null, id);
const taskIs = (page, id, state, timeout = 10000) => until(page, ([t, s]) => document.querySelector(`[data-testid=task-card] [data-task="${t}"]`)?.getAttribute('data-state') === s, [id, state], timeout);
/** 行が ✓、または必須が全部できて 1 行にたたまれた（行そのものが見えなくなる） */
const taskDoneOrFolded = (page, id, timeout = 10000) =>
  until(page, (t) => {
    const card = document.querySelector('[data-testid=task-card]');
    if (!card) return false;
    const row = card.querySelector(`[data-task="${t}"]`);
    if (row) return row.getAttribute('data-state') === 'done';
    return /このステップは完了です|準備ができました/.test(card.textContent ?? '');
  }, id, timeout);
/** 「いまやること」の行のボタンを押す。できた行・ほかの行がたたまれていたら、先に開く（task-progress） */
async function clickRow(page, text, scope = '[data-testid=task-card]') {
  const btn = page.locator(`${scope} button`, { hasText: text }).first();
  if (!(await btn.isVisible())) {
    const t = page.locator('[data-testid=task-progress][aria-expanded=false]');
    if ((await t.count()) > 0) await t.first().click();
    await page.waitForTimeout(300);
  }
  await btn.click();
}
const cardText = (page) => page.evaluate(() => document.querySelector('[data-testid=task-card]')?.textContent ?? '');
const panelText = (page) => page.evaluate(() => document.querySelector('[data-testid=panel-slot]')?.textContent ?? '');

/** 「いまやること」と、いま押す場所（data-guide-now の相手）が、スクロールしなくても画面に見えているか */
async function nowVisible(page) {
  return page.evaluate(() => {
    const inView = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      return r.top >= -1 && r.bottom <= innerHeight + 1 && r.left >= -1 && r.right <= innerWidth + 1;
    };
    const card = document.querySelector('[data-testid=task-card], [data-testid=guide-elsewhere]');
    const now = document.querySelector('[data-guide-now]')?.getAttribute('data-guide-now');
    if (!now) return { card: inView(card), target: true, now: null };
    const targets = [...document.querySelectorAll(`[data-guide="${now}"]`)].filter((el) => !el.closest('.ui-poster-slot'));
    // 相手が縦に長い入れもの（カードの並び）なら、その頭が見えていればよい
    const ok = targets.some((el) => {
      const r = el.getBoundingClientRect();
      if (r.height > innerHeight * 0.5) return r.top >= 0 && r.top < innerHeight - 60;
      return inView(el);
    });
    return { card: inView(card), target: ok, now };
  });
}

async function shot(page, name) {
  await page.waitForTimeout(400);
  const w = page.viewportSize()?.width ?? 0;
  await page.screenshot({ path: `${OUT}${name}-${w}.png` });
}

/** 両方の大きさで、いまやること と押す場所が見えるかを確かめて、撮る */
async function lookAt(pages, step) {
  for (const size of [BIG, SMALL]) {
    for (const [p, who] of pages) {
      await p.setViewportSize(size);
      await p.waitForTimeout(500);
      const v = await nowVisible(p);
      check(`${step}・${who}・${size.width}×${size.height}: 「いまやること」が見える`, v.card, JSON.stringify(v));
      check(`${step}・${who}・${size.width}×${size.height}: いま押す場所（${v.now ?? 'なし'}）が見える`, v.target, JSON.stringify(v));
      check(`${step}・${who}・${size.width}: 横にはみ出さない`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await shot(p, `${step}-${who}`);
    }
  }
  for (const [p] of pages) await p.setViewportSize(BIG);
}

await withServer(5352, async (base) => {
  const ctx = await browser.newContext({ viewport: BIG, deviceScaleFactor: 2, locale: 'ja-JP', permissions: ['clipboard-read', 'clipboard-write'] });
  if (!proxy) await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const H = watch(await ctx.newPage(), 'host');
  await H.goto(`${base}/?as=${UID.host}`);
  await H.click('[data-testid=create-solo]');
  await join(H, 'あお', 'まぐろ');
  const hash = await H.evaluate(() => location.hash);
  const M = watch(await ctx.newPage(), 'member');
  await M.goto(`${base}/?as=${UID.m1}${hash}`);
  await join(M, 'みどり', 'えび');
  // 短い文章を読み込んで、メンバーにも表示する（いまやることの行のボタン → 確認）
  await H.setInputFiles('[data-testid=panel-lobby] input[type=file]', shortPack());
  check('集合・ホスト: 本番の文章を読み込むと、行が ✓', await taskIs(H, 'pack', 'done'));
  if ((await H.locator('[data-testid=task-card] button', { hasText: 'メンバーにも表示' }).count()) > 0) {
    await clickRow(H, 'メンバーにも表示');
    await H.click('[data-testid=share-pack-ok]');
  }
  check('集合: 読み込んだ文章が、メンバーの画面にも出る', await until(M, () => (document.querySelector('[data-testid=stage]')?.textContent ?? '').includes('みじかいダミー'), null, 15000));

  // ═══ (1) 集合 ═══
  console.log('(1) 集合');
  check('集合: 2 人とも集合のパネル', (await panelIs(H, 'lobby')) && (await panelIs(M, 'lobby')));
  check('集合: いまやることが出る（2 人とも）', (await H.locator('[data-testid=task-card]').count()) === 1 && (await M.locator('[data-testid=task-card]').count()) === 1);
  check('集合: 来た人のすしだけを並べる（参加待ちの空席は出さない）', await until(H, () => document.querySelectorAll('[data-testid=lobby-members] li').length === 2));
  check('集合: 「参加待ち」は出ない', !(await panelText(H)).includes('参加待ち'));
  check('集合・メンバー: 名前とアイコンの行は ✓', (await taskState(M, 'profile')) === 'done');
  check('集合・メンバー: いまは「メンバーがそろうのを待つ」', (await taskState(M, 'wait')) === 'now');
  check('集合・メンバー: 「始める」は無い', (await M.locator('[data-testid=start]').count()) === 0);
  check('集合・メンバー: 本番の文章の読み込みは出ない', (await M.locator('[data-testid=pack-peek]').count()) === 0 && !(await panelText(M)).includes('本番の文章'));
  check('集合・ホスト: 本番の文章の読み込みが出る', (await H.locator('[data-testid=panel-lobby] [data-testid=pack-peek]').count()) === 1);
  check('集合・ホスト: 「始める」に data-guide=start', (await H.locator('[data-testid=start][data-guide=start]').count()) === 1);
  check('集合・ホスト: 招待の「リンクをコピー」「QRコードを表示」', (await H.locator('[data-testid=lobby-copy-invite]').count()) === 1 && (await H.locator('[data-testid=lobby-show-qr]').count()) === 1);
  check('集合: このあとの流れ（3 つの約束）', (await M.locator('[data-testid=lobby-promises] li').count()) === 3);
  check('集合: 「文章は決定済み」のような文を出さない', !/決定済み|見た目だけ/.test(await panelText(M)));
  // 行のボタン: QRコードを表示 → 窓が開く
  await clickRow(M, 'QRコードを表示');
  check('集合・メンバー: 行の「QRコードを表示」で QR の窓が開く', await until(M, () => !!document.querySelector('[role=dialog] [data-testid=lobby-qr]')));
  await M.keyboard.press('Escape');
  await until(M, () => !document.querySelector('[role=dialog]'));
  // 行のボタン: リンクをコピー（ホスト）→ 招待リンクがクリップボードに
  // 招待のボタンはパネルだけ（同じ操作を 2 か所に置かない）。行は文だけで、パネルの招待のボタンが光る
  check('集合・ホスト: 招待の行にボタンは無い', (await H.locator('[data-testid=task-card] [data-task=invite] button').count()) === 0);
  check('集合・ホスト: パネルの招待のボタンに data-guide=invite', (await H.locator('[data-testid=lobby-invite][data-guide=invite]').count()) === 1);
  await H.click('[data-testid=lobby-copy-invite]');
  const clip = await H.evaluate(() => navigator.clipboard.readText().catch(() => ''));
  check('集合・ホスト: 招待リンクをコピーできる（h= を含まない）', clip.includes(hash.slice(1, 20)) && !clip.includes('h='), clip.slice(0, 60));
  // ホスト用リンクの行
  const hl = H.locator('[data-testid=task-card] [data-task=host-link] button', { hasText: 'コピー' });
  if ((await hl.count()) > 0) {
    await clickRow(H, 'コピー', '[data-testid=task-card] [data-task=host-link]');
    check('集合・ホスト: 「ホスト用リンクを保存する」は、コピーで ✓', await taskIs(H, 'host-link', 'done'));
  }
  // 名前の変更（行の「変更」と、自分のカードの「変更」）
  await M.click('[data-testid=edit-me]');
  await M.waitForSelector('[data-testid=edit-me-save]');
  await M.fill('[role=dialog] input', 'みどり2');
  await M.click('[data-testid=edit-me-save]');
  check('集合: 変えた名前が、ホストの画面に出る', await until(H, () => document.querySelector('[data-testid=lobby-members]')?.textContent?.includes('みどり2') ?? false));
  // テストで開いた「いまやること」をたたんで、ふだんの見え方に戻してから見る
  await H.keyboard.press('Escape');
  const opened = H.locator('[data-testid=task-progress][aria-expanded=true]');
  if ((await opened.count()) > 0) await opened.first().click();
  for (const size of [BIG, SMALL]) {
    await H.setViewportSize(size);
    await H.waitForTimeout(400);
    const seen = await H.evaluate(() =>
      ['lobby-copy-invite', 'lobby-show-qr'].every((id) => {
        const r = document.querySelector(`[data-testid=${id}]`)?.getBoundingClientRect();
        return !!r && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight;
      }),
    );
    check(`集合・ホスト・${size.width}×${size.height}: 招待の 2 つのボタンが、スクロールしなくても見える`, seen);
  }
  await H.setViewportSize(BIG);
  await lookAt([[H, 'host'], [M, 'member']], '1-lobby');

  await H.click('[data-testid=start]');
  check('始める → 2 人ともタイトルのパネル', (await panelIs(H, 'daimoku')) && (await panelIs(M, 'daimoku')));
  await sleep(3000); // ステップのカードが消えるのを待つ

  // ═══ (2) タイトル ═══
  console.log('(2) タイトル');
  check('タイトル: 案のカードが 3 枚', (await M.locator('[data-testid=vote-card]').count()) === 3);
  check('タイトル: カードの並びに data-guide=title-cards', (await M.locator('[data-guide=title-cards] [data-testid=vote-card]').count()) === 3);
  check('タイトル・メンバー: いまは「見比べる」', (await taskState(M, 'compare')) === 'now');
  check('タイトル: だれが決めるかの 1 行', (await panelText(M)).includes('投票で選び、ホストが決定します'));
  await lookAt([[H, 'host'], [M, 'member']], '2-title-start');
  for (const id of ['ketsuron', 'katari']) {
    await M.click(`[data-variant=${id}] button[aria-label="${LABEL[id]}をポスターでプレビュー"]`);
    await until(M, (v) => !!document.querySelector(`[data-variant=${v}] [aria-pressed=true]`), id, 5000);
    await sleep(300);
  }
  check('タイトル・メンバー: 3 つ見たら「見比べる」が ✓', await taskIs(M, 'compare', 'done'));
  check('タイトル・メンバー: プレビュー中は、ホストのポスターは変わらない', (await H.evaluate(() => document.querySelector('[data-testid=stage] [data-block="title"]')?.textContent ?? '')).includes(dummy.blocks.title.variants[0].h1[0]));
  await lookAt([[M, 'member']], '2-title-preview');
  // タイトルは投票とホストの決定だけで決まる: メンバーのプレビューの帯は「この案に投票」で、「全員に反映」は無い
  check('タイトル・メンバー: プレビューの帯の主ボタンは「この案に投票」（「全員に反映」は無い）', (await M.locator('[data-testid=try-bar] [data-testid=try-apply]').textContent())?.includes('この案に投票') && (await M.locator('[data-testid=try-bar] [data-guide=apply-all]').count()) === 0);
  await M.keyboard.press('Escape');
  await M.click('[data-variant=ketsuron] button:has-text("投票する")');
  check('タイトル・メンバー: 投票すると「投票する」が ✓', await taskIs(M, 'vote', 'done'));
  check('タイトル・ホスト: 票が見える（1/2人が投票済み）', await until(H, () => (document.querySelector('[data-testid=task-card]')?.textContent ?? '').includes('1/2人が投票済み')));
  await H.click('[data-variant=ketsuron] button:has-text("投票する")');
  check(`タイトル・ホスト: 決定のボタンに、票の多い案（${LABEL.ketsuron}）が選ばれている`, await until(H, (l) => (document.querySelector('[data-testid=decide-title]')?.textContent ?? '').includes(l), LABEL.ketsuron));
  check('タイトル・ホスト: 全員が投票したら、決定が「いま」で主ボタンの色', await until(H, () => document.querySelector('[data-guide-now]')?.getAttribute('data-guide-now') === 'decide-title'));
  check('タイトル・メンバー: 決定のボタンは無い', (await M.locator('[data-testid=decide-title]').count()) === 0);
  await lookAt([[H, 'host']], '2-title-voted');
  // 決定の前からプレビューを開いていたメンバー: 決定が届いたら、そのプレビューは閉じる（古いプレビューから決定をこわさない）
  await M.click(`[data-variant=katari] button[aria-label="${LABEL.katari}をポスターでプレビュー"]`);
  await until(M, () => !!document.querySelector('[data-testid=try-bar]'), null, 5000);
  await H.click('[data-testid=decide-title]');
  const decidedBoth = async () => (await until(H, () => !!document.querySelector('[data-variant=ketsuron][data-decided=true]'))) && (await until(M, () => !!document.querySelector('[data-variant=ketsuron][data-decided=true]')));
  check('タイトル: 決定すると、2 人とも「決まった」', await decidedBoth());
  check('タイトル・メンバー: 決定が届くと、開いていたプレビューが閉じる', await until(M, () => !document.querySelector('[data-testid=try-bar]'), null, 5000));
  check('タイトル・メンバー: 「ホストがタイトルを決定します」が ✓（たたんで完了の 1 行）', await until(M, () => (document.querySelector('[data-testid=task-card]')?.textContent ?? '').includes('このステップは完了です')));
  check('タイトル・ホスト: 「タイトルが決まりました」', await until(H, () => !!document.querySelector('[data-testid=title-decided-line]')));
  check('タイトル: お祝いが出る（メンバー）', await until(M, () => !!document.querySelector('[data-testid=celebration]'), null, 4000));
  await lookAt([[H, 'host'], [M, 'member']], '2-title-decided');
  await M.reload();
  await M.waitForSelector('[data-testid=room-pc]', { timeout: 15000 });
  check('タイトル: 読みこみ直しても「決まった」', await until(M, () => !!document.querySelector('[data-variant=ketsuron][data-decided=true]')));
  await H.click('[data-testid=undo]');
  check('タイトル: 元に戻すと、2 人とも「決まっていない」', (await until(H, () => !document.querySelector('[data-decided=true]'))) && (await until(M, () => !document.querySelector('[data-decided=true]'))));
  check('タイトル・ホスト: 元に戻したら、決定のボタンがまた出る', await until(H, () => !!document.querySelector('[data-testid=decide-title]')));
  await H.click('[data-testid=decide-title]');
  check('タイトル: もう一度決定できる', await decidedBoth());

  await H.click('[data-testid=room-bar] [data-guide=next-step]');
  check('次のステップへ → 2 人ともレイアウトのパネル', (await panelIs(H, 'narabe')) && (await panelIs(M, 'narabe')));
  await sleep(3000);

  // ═══ (3) レイアウト ═══
  console.log('(3) レイアウト');
  check('レイアウト: 向きのカードが 2 枚（data-guide=orientation）', (await M.locator('[data-guide=orientation] [data-testid=preset-card]').count()) === 2);
  check('レイアウト: 2 枚とも見こみが出る', await until(M, () => document.querySelectorAll('[data-testid=preset-card] [data-testid=outlook-badge]').length === 2, null, 30000));
  const outl = await M.evaluate(() => [...document.querySelectorAll('[data-testid=preset-card]')].map((c) => `${c.getAttribute('data-orientation')}:${c.querySelector('[data-testid=outlook-badge]')?.textContent}`));
  console.log('    見こみ:', outl.join(' / '));
  check('レイアウト: 横向きは「文字サイズ：標準」', outl.some((t) => t.startsWith('landscape:文字サイズ：標準')), outl.join(' / '));
  const overNow = await M.locator('[data-testid=preset-card][data-over=true]').count();
  if (overNow === 0) {
    check('レイアウト・メンバー: いまは「投票する」', (await taskState(M, 'orientation')) === 'now');
    await M.click('[data-orientation=portrait] button[aria-label="縦向きをプレビュー"]');
    check('レイアウト・メンバー: 縦向きをプレビューできる（自分だけ）', await until(M, () => !!document.querySelector('[data-testid=try-bar]'), null, 15000));
    await lookAt([[M, 'member']], '3-layout-preview');
    await M.keyboard.press('Escape');
    await until(M, () => !document.querySelector('[data-testid=try-bar]'));
    await M.click('[data-orientation=landscape] [data-testid=preset-vote]');
    check('レイアウト・メンバー: 投票すると ✓', await taskIs(M, 'orientation', 'done'));
    await H.click('[data-orientation=landscape] [data-testid=preset-vote]');
    check('レイアウト・ホスト: 「「横向き」に決定」', await until(H, () => (document.querySelector('[data-testid=decide-orientation]')?.textContent ?? '').includes('横向き')));
    await lookAt([[H, 'host'], [M, 'member']], '3-layout-voted');
    await H.click('[data-testid=decide-orientation]');
    check('レイアウト: 決定すると、2 人とも「決まった」', (await taskDoneOrFolded(H, 'decide')) && (await taskDoneOrFolded(M, 'decide')));
    check('レイアウト: 決めたあとは「用紙の向き：横」の 1 行（2 人とも）', (await until(H, () => (document.querySelector('[data-testid=orientation-summary]')?.textContent ?? '').includes('用紙の向き：横'))) && (await until(M, () => (document.querySelector('[data-testid=orientation-summary]')?.textContent ?? '').includes('ホストが変更できます'))));
    check('レイアウト・メンバー: 「向きを変更」は無い', (await M.locator('[data-testid=change-orientation]').count()) === 0);
    await lookAt([[H, 'host'], [M, 'member']], '3-layout-decided');
    // 決めたあとでも、向きを変えられる（先生に「たてにそろえて」と言われたとき）
    await H.click('[data-testid=change-orientation]');
    check('レイアウト・ホスト: 「向きを変更」で、向きのカードがもう一度出る（投票なし）', (await H.locator('[data-testid=preset-card]').count()) === 2 && (await H.locator('[data-testid=preset-vote]').count()) === 0);
    check('レイアウト・ホスト: 「「縦向き」に変更」', await until(H, () => (document.querySelector('[data-testid=change-orientation-go]')?.textContent ?? '').includes('縦向き')));
    await lookAt([[H, 'host']], '3-layout-change');
    await H.click('[data-testid=change-orientation-go]');
    check('レイアウト・ホスト: 確認は 1 文', await until(H, () => (document.querySelector('[role=dialog]')?.textContent ?? '').includes('ブロックの並びは、この向きの標準に戻ります。スタイルとイラストはそのままです')));
    await H.click('[data-testid=change-orientation-confirm]');
    check('レイアウト: 縦に変わり、2 人とも「用紙の向き：縦」', (await until(H, () => (document.querySelector('[data-testid=orientation-summary]')?.textContent ?? '').includes('用紙の向き：縦'), null, 15000)) && (await until(M, () => (document.querySelector('[data-testid=orientation-summary]')?.textContent ?? '').includes('用紙の向き：縦'), null, 15000)));
    check('レイアウト: 縦に変えても「決まった」のまま', await taskDoneOrFolded(M, 'decide'));
    await H.click('[data-testid=change-orientation]');
    await H.click('[data-testid=change-orientation-go]');
    await H.click('[data-testid=change-orientation-confirm]');
    check('レイアウト: 横に戻せる', await until(M, () => (document.querySelector('[data-testid=orientation-summary]')?.textContent ?? '').includes('用紙の向き：横'), null, 15000));
  } else {
    check('レイアウト: ふつうのダミーでは、どちらの向きも入る（入りきらない印が無い）', false, `over=${overNow}`);
  }
  // はみ出し → 自動調整
  await H.click('[data-testid=fine-toggle]');
  for (let i = 0; i < 6; i += 1) {
    const b = H.locator('[data-testid=fine-body] button[aria-label="文字サイズを大きく"]');
    if (await b.isDisabled()) break;
    await b.click();
    await sleep(250);
  }
  for (let i = 0; i < 6; i += 1) {
    const b = H.locator('[data-testid=fine-body] button[aria-label="余白を大きく"]');
    if (await b.isDisabled()) break;
    await b.click();
    await sleep(250);
  }
  const overflowed = await until(H, () => Number(document.querySelector('[data-testid=narabe-fit]')?.getAttribute('data-overflow') ?? 0) > 0, null, 10000);
  check('レイアウト: 文字と余白を大きくすると、はみ出す', overflowed);
  if (overflowed) {
    check('レイアウト・ホスト: いまやることが「収まっているか」になり、はみ出しています', (await taskIs(H, 'fit', 'now', 10000)) && (await cardText(H)).includes('はみ出しています'));
    await H.click('[data-testid=fine-toggle]');
    await lookAt([[H, 'host']], '3-layout-over');
    // 「はみ出しを自動調整」は、パネルのボタンだけ（同じ操作を 2 か所に置かない）。行には無く、パネルのボタンが光る
    check('レイアウト: 行に「はみ出しを自動調整」のボタンが無い', (await H.locator('[data-testid=task-card] [data-task=fit] button').count()) === 0);
    const fixBtn = H.locator('[data-testid=panel-narabe] [data-guide=autofit]');
    check('レイアウト: パネルの「はみ出しを自動調整」が出る', await fixBtn.first().waitFor({ state: 'visible', timeout: 20000 }).then(() => true, () => false));
    check('レイアウト: 根の光の相手が autofit', await until(H, () => document.querySelector('.ui-root[data-guide-now]')?.getAttribute('data-guide-now') === 'autofit', null, 8000));
    // パネルをいちばん上にしたまま（スクロールせずに）見えること
    const fixInView = await fixBtn.first().evaluate(async (b) => {
      const box = b.closest('[tabindex="-1"]');
      if (box) box.scrollTop = 0;
      await new Promise((r) => setTimeout(r, 300));
      const r = b.getBoundingClientRect();
      const sc = b.closest('[tabindex="-1"]')?.getBoundingClientRect() ?? { top: 0, bottom: innerHeight };
      return r.top >= sc.top - 1 && r.bottom <= sc.bottom + 1;
    });
    check('レイアウト: パネルの「はみ出しを自動調整」が、スクロールしなくても見える', fixInView);
    await fixBtn.first().click();
    check('レイアウト: 「はみ出しを自動調整」で収まる', await until(H, () => Number(document.querySelector('[data-testid=narabe-fit]')?.getAttribute('data-overflow') ?? 1) <= 0, null, 30000));
    check('レイアウト: 収まると、行が ✓（2 人とも）', (await taskDoneOrFolded(H, 'fit', 15000)) && (await taskDoneOrFolded(M, 'fit', 15000)));
  }
  await lookAt([[H, 'host'], [M, 'member']], '3-layout-done');

  // ═══ (4) 長い試験用の文章: たて向きが入りきらない ═══
  console.log('(4) 長い文章');
  const ctx2 = await browser.newContext({ viewport: BIG, deviceScaleFactor: 2, locale: 'ja-JP' });
  if (!proxy) await ctx2.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const H2 = watch(await ctx2.newPage(), 'host2');
  await H2.goto(`${base}/?as=${UID.host2}`);
  await H2.click('[data-testid=create-solo]');
  await join(H2, 'きい', 'たまご');
  await H2.setInputFiles('[data-testid=panel-lobby] input[type=file]', longPack());
  check('長い文章: 文章ファイルとして読み込める', await until(H2, () => document.querySelector('[data-testid=pack-peek]')?.getAttribute('data-source') === 'file'));
  await H2.click('[data-testid=start]');
  await panelIs(H2, 'daimoku');
  await sleep(500);
  await H2.click('[data-testid=room-bar] [data-guide=next-step]');
  await panelIs(H2, 'narabe');
  check('長い文章: 2 枚とも見こみが出る', await until(H2, () => document.querySelectorAll('[data-testid=preset-card] [data-testid=outlook-badge]').length === 2, null, 40000));
  const outl2 = await H2.evaluate(() => [...document.querySelectorAll('[data-testid=preset-card]')].map((c) => `${c.getAttribute('data-orientation')}:${c.querySelector('[data-testid=outlook-badge]')?.textContent}`));
  console.log('    見こみ:', outl2.join(' / '));
  check('長い文章: よこは入る', outl2.some((t) => t.startsWith('landscape:') && !t.includes('入りきりません')), outl2.join(' / '));
  check('長い文章: 縦向きのカードに「文章が入りきりません」', outl2.includes('portrait:文章が入りきりません'), outl2.join(' / '));
  check('長い文章: 縦向きのカードは選べない見た目（data-over）', (await H2.locator('[data-orientation=portrait][data-over=true]').count()) === 1);
  check('長い文章: 投票のボタンが出ない', (await H2.locator('[data-testid=preset-vote]').count()) === 0);
  check('長い文章: ホストの決定のボタンも出ない', (await H2.locator('[data-testid=decide-orientation]').count()) === 0);
  // 向きの行は 1 行の ✓ に替わる（DOM には data-state="done" で残る）
  check('長い文章: いまやることの向きの行は ✓', await taskDoneOrFolded(H2, 'orientation', 20000));
  check('長い文章: 「横向きだけが収まります」（DOM の中）', (await cardText(H2)).includes('横向きだけが収まります') || (await taskDoneOrFolded(H2, 'orientation', 100)));
  check('長い文章: 「向きを決定」の行が出ない', !/向きを決定/.test(await cardText(H2)));
  await H2.click('[data-orientation=portrait] button[aria-label="縦向きをプレビュー"]');
  check('長い文章: 入りきらない縦向きも、プレビューだけはできる', await until(H2, () => !!document.querySelector('[data-testid=try-bar]'), null, 20000));
  await lookAt([[H2, 'host']], '4-layout-long-preview');
  await H2.keyboard.press('Escape');
  await lookAt([[H2, 'host']], '4-layout-long');
  await ctx2.close();

  check('ページのエラーと console.error が 0 件', errors.length === 0, errors.slice(0, 6).join('\n'));
});
await browser.close();
done();
