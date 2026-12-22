/**
 * 画面（src/app）を本物のブラウザで動かして確かめる。
 *   node e2e/app.e2e.mjs
 *
 * (a) 単機の部屋（同じブラウザの中で、?as= で 3 人＋スマホ 1 人のふりをする）で、
 *     あつまる → 題目 を本当に進める。読みこみ直し・内容のファイル・配る・鍵・回線が切れたとき も見る。
 * (b) /home/claude/sushi-private/firebase.json があれば、別々のブラウザ 3 つで本物の部屋を作り、
 *     入る・票・決める・回線を切る をくり返す。終わったら部屋を消す（設定の値はリポジトリに書かない）。
 * どの場面も、ページのエラーと console.error が 0 件であること。写真は shots/app/ に置く。
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as pjoin } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, check, done, withServer } from './lib.mjs';

const PORT = 5188;
const ROOT = new URL('..', import.meta.url).pathname;
const OUT = new URL('../shots/app/', import.meta.url).pathname;
// 本物のデータベース（b）は、--firebase のときだけ（統括が走らせる。設定ファイルは、そのときに読むだけ）
const PRIVATE = '/home/claude/sushi-private/firebase.json';
const RUN_FIREBASE = process.argv.includes('--firebase');
mkdirSync(OUT, { recursive: true });

const PC = { width: 1280, height: 600 };
const PHONE = { width: 390, height: 844 };
const UID = { host: 'hostaaaaaaaaaaa1', m1: 'membbbbbbbbbbbb1', m2: 'membccccccccccc2', ph: 'phoneddddddddd01', lost: 'lostxxxxxxxxxxx1' };

const dummy = JSON.parse(readFileSync(ROOT + 'public/packs/dummy.json', 'utf8'));
const TITLES = Object.fromEntries(dummy.blocks.title.variants.map((v) => [v.id, v.h1[0]]));
const LABELS = Object.fromEntries(dummy.blocks.title.variants.map((v) => [v.id, v.label]));
// 本物の代わり: ダミーを kind: "real" にして、題目だけ見分けられることばにしたもの
const real = JSON.parse(JSON.stringify(dummy));
real.kind = 'real';
real.name = 'ためしの本物';
real.blocks.title.variants = real.blocks.title.variants.map((v, i) => ({ ...v, h1: [`ほんもの題目${i + 1}`] }));
const REAL_FILE = { name: 'content.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(real)) };
const BROKEN_FILE = { name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{"v": 1, "kind": "real", "blocks": ') };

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

async function newContext(extra = {}) {
  const context = await browser.newContext({ viewport: PC, locale: 'ja-JP', ignoreHTTPSErrors: true, acceptDownloads: true, ...extra });
  if (!proxy) await context.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  return context;
}

async function until(page, fn, arg = null, timeout = 8000) {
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

const shot = async (page, name) => {
  const w = page.viewportSize()?.width ?? 0;
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}${name}-${w}.png` });
};

const titleText = (page) => page.evaluate(() => document.querySelector('[data-testid=stage] [data-block="title"], [data-testid=phone-sheet] [data-block="title"]')?.textContent ?? '');
const titleHas = (page, text, timeout = 8000) => until(page, (t) => (document.querySelector('[data-testid=stage] [data-block="title"], [data-testid=phone-sheet] [data-block="title"]')?.textContent ?? '').includes(t), text, timeout);
const panelIs = (page, id, timeout = 8000) => until(page, (p) => document.querySelector('[data-testid=panel-slot]')?.getAttribute('data-panel') === p, id, timeout);
const memberCount = (page, n, timeout = 8000) => until(page, (k) => !!document.querySelector(`[data-testid=room-bar] button[aria-label="ルームのメンバー（${k}人）"]`), n, timeout);
const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

/** お祝いが出た回数を数える（ページの中に見はりを置く） */
async function countCelebrations(page) {
  await page.evaluate(() => {
    window.__celebs = 0;
    window.__celebObs?.disconnect();
    const obs = new MutationObserver((list) => {
      for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1 && (n.matches?.('[data-testid=celebration]') || n.querySelector?.('[data-testid=celebration]'))) window.__celebs += 1;
    });
    obs.observe(document.body, { childList: true, subtree: true });
    window.__celebObs = obs;
  });
}
const celebs = (page) => page.evaluate(() => window.__celebs ?? 0);

async function join(page, name, sushi) {
  await page.waitForSelector('[data-testid=join]', { timeout: 15000 });
  await page.fill('[data-testid=join-name]', name);
  await page.click(`[data-testid=join] [role=radio][aria-label^="${sushi}"]`);
  await page.click('[data-testid=join-submit]');
}

async function openDrawer(page, { settings = false } = {}) {
  if (!(await page.locator('[data-testid=host-drawer]').count())) await page.click('[data-testid=host-entry]');
  await page.waitForSelector('[data-testid=host-drawer]');
  await page.waitForTimeout(300);
  // 授業が始まったあと（ステップ 2 から）、「授業前の準備」はたたまれている（共有のスイッチもその中）。開いておく
  const prep = page.locator('[data-testid=host-prep-toggle][aria-expanded=false]');
  if (await prep.count()) await prep.click();
  // 「設定」の中のもの（本番の文章・セキュリティ・書き出し・ホスト用リンク・受付中のキー）は、先に「設定」を開く
  if (settings) {
    const t = page.locator('[data-testid=host-settings-toggle][aria-expanded=false]');
    if (await t.count()) await t.click();
    await page.waitForSelector('[data-testid=host-settings][data-open=true]');
  }
}
async function closeDrawer(page) {
  await page.keyboard.press('Escape');
  await until(page, () => !document.querySelector('[data-testid=host-drawer]'));
}

await withServer(PORT, async (base) => {
  // ═════════════ (a) 単機の部屋 ═════════════
  console.log('(a) 単機の部屋（同じブラウザの中で 3 人＋スマホ）');
  const ctx = await newContext({ permissions: ['clipboard-read', 'clipboard-write'], acceptDownloads: true });
  const host = watch(await ctx.newPage(), 'host');

  // 入口
  await host.goto(`${base}/?as=${UID.host}`);
  await host.waitForSelector('[data-testid=landing]');
  check('入口が出る', true);
  await shot(host, 'landing');
  await host.setViewportSize(PHONE);
  await shot(host, 'landing');
  check('入口: スマホの幅で横にはみ出さない', await noHScroll(host));
  await host.setViewportSize(PC);

  // つなぐ先がわからないときは、設定を貼りつけてもらう
  await host.click('[data-testid=create-room]');
  await host.waitForSelector('[data-testid=firebase-paste]');
  await host.fill('[data-testid=firebase-paste]', 'apiKey: "abc"');
  await host.click('[data-testid=firebase-submit]');
  check('設定が足りないと、なにが足りないか言う', await until(host, () => (document.querySelector('[role=dialog]')?.textContent ?? '').includes('見つかりません')));
  await shot(host, 'landing-firebase');
  await host.keyboard.press('Escape');
  await until(host, () => !document.querySelector('[data-testid=firebase-paste]'));

  // 部屋を作る（ひとりで ためす）→ 入る画面
  await host.click('[data-testid=create-solo]');
  await host.waitForSelector('[data-testid=join]');
  const hash = await host.evaluate(() => location.hash);
  check('部屋を作ると # が部屋のリンクになる（鍵つき）', /^#r=[a-z0-9]{20}&k=[A-Za-z0-9_-]{43}$/.test(hash), hash);
  check('作った直後: アドレス欄に進行役の合いことば（h=）が無い', !hash.includes('h='));
  check('作った端末に、進行役の合いことばがしまわれる', await host.evaluate((r) => /^[A-Za-z0-9]{32}$/.test(localStorage.getItem(`sushi-studio:hostkey:${r}`) ?? ''), /r=([a-z0-9]+)/.exec(hash)?.[1]));
  await shot(host, 'join');
  await join(host, 'あお', 'まぐろ');
  check('進行役が部屋に入る', await until(host, () => !!document.querySelector('[data-testid=room-pc]')));
  check('最初は あつまる のパネル', await panelIs(host, 'lobby'));
  check('進行役には 進行役の道具 が出る', (await host.locator('[data-testid=host-entry]').count()) === 1);
  // 集合のパネルには QR が無い（「QRコードを表示」の小窓）。招待リンクは、画面が使っているもの（ctx.inviteUrl）を読む
  const invite = await host.evaluate(() => window.__app.ctx.inviteUrl ?? '');
  check('招待リンクに ?as= が入らず、部屋と鍵が入っている', !invite.includes('as=') && invite.includes(hash.slice(1)), invite);
  check('招待リンク（QR）に h= が入らない', !invite.includes('h='), invite);
  // 古い「進行役のリンクを控える」の札は、「いまやること」の行「ホスト用リンクを保存する」になった
  check('集合: ホストの「いまやること」に「ホスト用リンクを保存する」', await until(host, () => /ホスト用リンクを保存する/.test(document.querySelector('[data-testid=task-card] [data-task=host-link]')?.textContent ?? '')));
  check('Chrome の進行役には、ブラウザの注意は出ない', (await host.locator('[data-testid=host-browser-note]').count()) === 0);
  check('招待リンクは # の前に ?openExternalBrowser=1（LINE で外のブラウザに開かせる）', /\?openExternalBrowser=1#r=/.test(invite), invite);

  // 2 人目・3 人目
  const m1 = watch(await ctx.newPage(), 'm1');
  await m1.goto(`${base}/?as=${UID.m1}${hash}`);
  await m1.waitForSelector('[data-testid=join]');
  check(
    '入る画面: 取られたアイコンは選べず、「使用中」。だれが使っているかは読み上げで分かる',
    await until(m1, () => {
      const b = document.querySelector('[data-testid=join] [role=radio][aria-label^="まぐろ"]');
      return !!b && (b.disabled || b.getAttribute('aria-disabled') === 'true') && /あおさんが使用中/.test(b.getAttribute('aria-label') ?? '');
    }),
  );
  await join(m1, 'みどり', 'えび');
  const m2 = watch(await ctx.newPage(), 'm2');
  await m2.goto(`${base}/?as=${UID.m2}${hash}`);
  await join(m2, 'きいろ', 'たまご');
  let all = true;
  for (const p of [host, m1, m2]) all = (await memberCount(p, 3)) && all;
  check('3 人が、みんなの画面に出る', all);
  check('メンバーには 進行役の道具 も つぎへ も出ない', (await m1.locator('[data-testid=host-entry]').count()) === 0 && (await m1.getByRole('button', { name: '次のステップへ' }).count()) === 0);
  await shot(host, 'room-lobby');
  await shot(m1, 'room-lobby-member');

  // 自分の呼び名を変える（あつまる）
  await m2.click('[data-testid=edit-me]');
  await m2.waitForSelector('[data-testid=edit-me-save]');
  check('呼び名を変える画面: 取られたすしは選べない', await m2.evaluate(() => document.querySelector('[role=dialog] [role=radio][aria-label^="まぐろ"]')?.matches(':disabled, [aria-disabled=true]') === true));
  await m2.fill('[role=dialog] input', 'きいろ2');
  await m2.click('[data-testid=edit-me-save]');
  check('変えた呼び名が、ほかの人の画面に出る', await until(host, () => document.querySelector('[data-testid=panel-lobby]')?.textContent?.includes('きいろ2') ?? false));

  // はじめる → 全員のパネルが 題目 に
  await host.click('[data-testid=start]');
  all = true;
  for (const p of [host, m1, m2]) all = (await panelIs(p, 'daimoku')) && all;
  check('進行役が はじめる と、みんなのパネルが 題目 になる', all);
  // パソコンでは、ステップが変わったことをカード（StepCard）で知らせる（お知らせは出さない）
  check('ステップが変わったと、カードで知らせる', await until(m1, () => /ステップ2/.test(document.querySelector('[data-testid=step-card]')?.textContent ?? '') && /タイトル/.test(document.querySelector('[data-testid=step-card]')?.textContent ?? ''), null, 4000));
  check('パソコンでは、ステップが変わったお知らせ（トースト）は出さない', !(await m1.evaluate(() => [...document.querySelectorAll('[data-testid=toasts] [role=status]')].some((e) => /ステップ2/.test(e.textContent ?? '')))));
  check('ためし用のことばだと、やさしく言う', (await m1.locator('[data-testid=dummy-note]').count()) === 1);
  check('題目の見本が、題目の書体で 3 つ出る', (await m1.locator('[data-testid=title-sample]').count()) === 3);

  for (const p of [host, m1, m2]) await countCelebrations(p);

  // ためす: m1 だけが変わる
  check('最初は 問いかけ の題目', await titleHas(host, TITLES.toi));
  await m1.click(`button[aria-label="${LABELS.ketsuron}をポスターでプレビュー"]`);
  check('ためすと、自分のポスターだけ変わる', await titleHas(m1, TITLES.ketsuron));
  check('ためし中の帯が出る', (await m1.locator('[data-testid=try-bar]').count()) === 1);
  await sleep(600);
  check('ほかの人のポスターは変わらない', (await titleText(host)).includes(TITLES.toi) && (await titleText(m2)).includes(TITLES.toi));
  await shot(m1, 'room-daimoku-trying');
  await m1.click('[data-testid=try-bar] >> text=やめる');
  check('やめると、もとにもどる', await titleHas(m1, TITLES.toi));

  // 票
  const voteBtn = (p, id) => p.locator(`[data-variant=${id}] button:has-text("投票する"), [data-variant=${id}] button:has-text("投票済み")`);
  await voteBtn(m1, 'ketsuron').click();
  await voteBtn(m2, 'ketsuron').click();
  await voteBtn(host, 'katari').click();
  all = true;
  for (const p of [host, m1, m2]) {
    all =
      (await until(p, () => {
        const k = document.querySelector('[data-testid=panel-daimoku] [data-variant=ketsuron]')?.textContent ?? '';
        const t = document.querySelector('[data-testid=panel-daimoku] [data-variant=katari]')?.textContent ?? '';
        // 票の数（「2 票」。人数の書き方はカードの担当が変えることがある）
        return /(^|\D)2票/.test(k) && /(^|\D)1票(?!（)/.test(t.replace('投票する', ''));
      })) && all;
  }
  check('票が、みんなの画面に出る', all);
  await voteBtn(host, 'katari').click();
  check('もう一度押すと、票を取り消せる', await until(m1, () => /まだ投票がありません|(^|\D)0票/.test(document.querySelector('[data-testid=panel-daimoku] [data-variant=katari]')?.textContent ?? '')));
  await shot(host, 'room-daimoku');

  // 決める
  // 決定は 1 つのボタン（相手: プレビュー中の案 → 票のいちばん多い案 → いまの案）
  check('決定のボタンは「「結論」に決定」（票のいちばん多い案）', await until(host, (l) => (document.querySelector('[data-testid=decide-title]')?.textContent ?? '').includes(`「${l}」に決定`), LABELS.ketsuron));
  check('メンバーには決定のボタンが無い', (await m1.locator('[data-testid=decide-title]').count()) === 0);
  await host.click('[data-testid=decide-title]');
  all = true;
  for (const p of [host, m1, m2]) all = (await titleHas(p, TITLES.ketsuron)) && all;
  check('進行役が決めると、みんなのポスターがその題目になる', all);
  all = true;
  for (const p of [host, m1, m2]) all = (await until(p, () => !!document.querySelector('[data-testid=celebration]'), null, 5000)) && all;
  check('みんなの画面でお祝いが出る', all);
  await shot(m2, 'celebration');
  check('決まったカードに 決まった の印（メンバーの画面）', await until(m1, () => document.querySelector('[data-testid=panel-daimoku] [data-variant=ketsuron]')?.getAttribute('data-decided') === 'true'));
  check('ホストの画面: 決定のボタンの代わりに「タイトルが決まりました」', await until(host, () => /タイトルが決まりました/.test(document.querySelector('[data-testid=title-decided-line]')?.textContent ?? '') && !document.querySelector('[data-testid=decide-title]')));
  check('決定（meta.decided.title）が全員に届く', (await Promise.all([host, m1, m2].map((p) => until(p, () => window.__app.store.meta.value?.decided?.title === 'ketsuron')))).every(Boolean));
  // 18:xx の版から: 決定は「決定」の言い方 1 つ。メンバーにはお祝いのカードだけ（「…に変更しました」は重ねない）、ホストには「タイトルを「結論」に決定しました」
  check('ホストに「タイトルを「結論」に決定しました」と知らせる', await until(host, (l) => [...document.querySelectorAll('[data-testid=toasts] [role=status], [data-ui-notices] [role=status]')].some((e) => e.textContent.includes(`タイトルを「${l}」に決定しました`)), LABELS.ketsuron, 6000));
  await sleep(1200);
  check('メンバーには、決定にともなう「…に変更しました」を重ねない（お祝いのカードだけ）', !(await m1.evaluate(() => [...document.querySelectorAll('[data-testid=toasts] [role=status], [data-ui-notices] [role=status]')].some((e) => /タイトルを「.+」に変更しました/.test(e.textContent ?? '')))));
  await sleep(3600);
  const counts = [await celebs(host), await celebs(m1), await celebs(m2)];
  check('お祝いは 1 回だけ', counts.every((n) => n === 1), counts.join(','));

  // m1 が上のバーの もどす で
  await m1.click('[data-testid=undo]');
  // 12/22 夕: いちばん新しい変更がほかの人（ホスト）のものなら、確認を 1 回
  const confirmUndo = m1.locator('[role=dialog] button', { hasText: '元に戻す' });
  const asked = await confirmUndo.first().waitFor({ state: 'visible', timeout: 3000 }).then(() => true).catch(() => false);
  check('ほかの人の変更を元に戻すときは、確認が 1 回出る（「あおさんの変更（…）を元に戻しますか？」）', asked && /あおさんの変更/.test((await m1.locator('[role=dialog]').first().textContent().catch(() => '')) ?? ''));
  if (asked) await confirmUndo.first().click();
  all = true;
  for (const p of [host, m1, m2]) all = (await titleHas(p, TITLES.toi)) && all;
  check('上の もどす で、みんなの題目が前にもどる', all);
  check('もどしたら「ひとつ前にもどした」（ふつうの席）', await until(m1, () => [...document.querySelectorAll('[data-testid=toasts] [role=status], [data-ui-notices] [role=status]')].some((e) => e.textContent.includes('1つ前の状態に戻しました') && e.getAttribute('data-toast-tone') !== 'warn')));

  // 読みこみ直し
  for (const [p, name] of [
    [host, 'あお'],
    [m1, 'みどり'],
    [m2, 'きいろ2'],
  ]) {
    await p.reload();
    await countCelebrations(p);
    const ok = (await until(p, () => !!document.querySelector('[data-testid=room-pc]'), null, 12000)) && (await panelIs(p, 'daimoku')) && (await titleHas(p, TITLES.toi));
    const me = await until(p, (n) => window.__app?.store.me.value?.name === n, name);
    check(`読みこみ直しても、同じ人・同じミッション・同じ題目（${name}）`, ok && me);
  }
  check('読みこみ直しても、進行役は進行役のまま', (await host.locator('[data-testid=host-entry]').count()) === 1);
  all = true;
  for (const p of [host, m1, m2]) all = (await memberCount(p, 3, 12000)) && all;
  check('読みこみ直したあとも 3 人', all);
  await sleep(1500);
  check('読みこみ直しても、お祝いはくり返さない', (await celebs(host)) + (await celebs(m1)) + (await celebs(m2)) === 0);

  // 進行役がお皿を押すと、みんなを進めるか自分だけ見るかをたずねる
  await host.click('button[aria-label^="3. レイアウト"]');
  await host.waitForSelector('[data-testid=move-everyone]');
  await shot(host, 'host-step-ask');
  await host.getByRole('button', { name: '自分だけ開く' }).click();
  check('進行役も「自分だけ見る」なら、自分のパネルだけ変わる', (await panelIs(host, 'narabe')) && (await panelIs(m1, 'daimoku', 800)));
  await host.click('button[aria-label^="2. タイトル"]');
  check('いまのミッションのお皿で、もどれる', await panelIs(host, 'daimoku'));

  // 本番の文章（内容のファイル）。読み込むのは、そのパソコンだけ。メンバーにも見せるのは、ホストの別の操作（既定はオフ）
  await m2.click('button[aria-label^="1. 集合"]');
  check('メンバーがステップを押すと、自分だけそのパネルが開く', (await panelIs(m2, 'lobby')) && (await panelIs(host, 'daimoku', 1000)));
  check('集合・メンバー: 本番の文章の読み込みは出ない', (await m2.locator('[data-testid=pack-peek], [data-testid=pack-controls]').count()) === 0);
  // 画面のどこかに落とすと、そのパソコンだけ本番の文章になる（メンバーでも）
  const dropJson = (page, json, name = 'content.json') =>
    page.evaluate(([j, n]) => {
      const dt = new DataTransfer();
      dt.items.add(new File([j], n, { type: 'application/json' }));
      const target = document.querySelector('[data-testid=stage]') ?? document.body;
      for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, [json, name]);
  await dropJson(m2, REAL_FILE.buffer.toString());
  check('ファイルを落とすと、本番の文章になる（落とした人だけ）', await titleHas(m2, 'ほんもの題目1'));
  await sleep(400);
  check('ほかの人はサンプルのまま（送られない）', (await titleText(m1)).includes(TITLES.toi) && (await titleText(host)).includes(TITLES.toi));
  await shot(m2, 'pack-loaded');
  await m2.click('button[aria-label^="2. タイトル"]').catch(() => undefined);

  // ホストメニュー: 授業前の準備・本番の文章・共有のスイッチ
  await openDrawer(host);
  await shot(host, 'drawer');
  check('ホストメニューのいちばん上に「授業前の準備」', (await host.locator('[data-testid=host-prep]').count()) === 1);
  check('共有のスイッチは、本番の文章が無いうちは押せない', await host.evaluate(() => document.querySelector('[data-testid=share-switch]')?.disabled === true));
  await openDrawer(host, { settings: true });
  await host.evaluate(() => document.querySelector('[data-testid=host-content]')?.scrollIntoView({ block: 'start' }));
  await shot(host, 'drawer-content');
  await host.evaluate(() => document.querySelector('[data-testid=host-helper]')?.scrollIntoView({ block: 'start' }));
  await shot(host, 'drawer-helper');
  check('言葉でリクエストのキーの欄は、見えない文字で入る', (await host.locator('[data-testid=host-helper] input[type=password]').count()) === 2 || (await host.locator('[data-testid=host-helper]').textContent()).includes('いまは使えません'));
  // こわれたファイルは、理由つきで断る
  await host.setInputFiles('[data-testid=host-content] input[type=file]', BROKEN_FILE);
  check('こわれたファイルは、理由つきで断る', await until(host, () => !!document.querySelector('[data-testid=host-content] [data-testid=pack-error]')));
  await shot(host, 'pack-rejected');
  await host.setInputFiles('[data-testid=host-content] input[type=file]', REAL_FILE);
  check('ホストのパソコンにも本番の文章が入る', await titleHas(host, 'ほんもの題目1'));
  check('読み込んだだけでは、メンバーはサンプルのまま（自動で共有しない）', (await sleep(600), (await titleText(m1)).includes(TITLES.toi)));
  check('本番の文章が見えている、と出る', await until(host, () => (document.querySelector('[data-testid=host-content] [data-testid=pack-main]')?.textContent ?? '').includes('本番の文章')));
  await host.evaluate(() => document.querySelector('[data-testid=share-switch]')?.scrollIntoView({ block: 'center' }));
  await host.click('[data-testid=share-switch]');
  check('共有すると、メンバーのポスターが本番の文章になる', await titleHas(m1, 'ほんもの題目1', 10000));
  await host.click('[data-testid=share-switch]');
  check('共有をやめると、メンバーはサンプルの文章に戻る', await titleHas(m1, TITLES.toi, 10000));
  check('自分で読み込んだ人は、自分の本番の文章のまま', await titleHas(m2, 'ほんもの題目1'));
  await m2.evaluate(() => window.__app.ctx.packs.forget());
  check('サンプルの文章に戻せる', await titleHas(m2, TITLES.toi));
  await openDrawer(host);

  // 鍵
  await host.click('[data-testid=lock-switch]');
  await closeDrawer(host);
  // メンバーのパソコンには、お知らせではなく、舞台の上の 1 行で言う（スマホだけお知らせ）
  check('ロックしたと、舞台の上の 1 行で知らせる', await until(m1, () => /ホストがロック中です/.test(document.querySelector('[data-testid=locked-note]')?.textContent ?? '')));
  // 12/22 夕: タイトル案は「投票 → ホストが決定」だけで決まる（メンバーのタイトル案のプレビューに「全員に反映」は無い）。
  // プレビュー → 全員に反映 の確かめは、スタイルで行う（メンバーが自分だけスタイルのパネルを開く）
  await m1.click('button[aria-label^="4. スタイル"]');
  await panelIs(m1, 'funiki');
  const themeOf = (p) => p.evaluate(() => window.__app.store.design.value.theme.id);
  const theme0 = await themeOf(host);
  await m1.click('[data-theme=mint] button[aria-label="ミントをプレビュー"]');
  check('鍵がかかっていても、プレビューして見ることはできる', await until(m1, () => window.__app.ctx.trying.value?.patch.theme?.id === 'mint', null, 20000));
  check(
    '鍵がかかっていると、みんなに当てる は押せない',
    await until(m1, () => [...document.querySelectorAll('[data-testid=try-bar] button')].some((b) => b.textContent.includes('全員に反映') && b.disabled)),
  );
  await shot(m1, 'locked');
  await m1.click('[data-testid=try-bar] >> text=やめる');
  await openDrawer(host);
  await host.click('[data-testid=lock-switch]');
  await closeDrawer(host);
  check('鍵があいたと知らせる', await until(m1, () => document.body.textContent.includes('ロックが解除されました')));

  // プレビューして、全員に反映（スタイル）
  await m1.click('[data-theme=mint] button[aria-label="ミントをプレビュー"]');
  await until(m1, () => window.__app.ctx.trying.value?.patch.theme?.id === 'mint' && !/確認中/.test(window.__app.ctx.trying.value?.label ?? ''), null, 20000);
  check('プレビューのあいだ、ほかの人のスタイルは変わらない', (await themeOf(host)) === theme0);
  await m1.click('[data-testid=try-bar] >> text=全員に反映');
  check('全員に反映すると、みんなのポスターが変わる', (await until(host, () => window.__app.store.design.value.theme.id === 'mint')) && (await until(m2, () => window.__app.store.design.value.theme.id === 'mint')));
  check('反映したあと、プレビュー中の帯は消える', await until(m1, () => !document.querySelector('[data-testid=try-bar]')));
  await m1.click('button[aria-label^="2. タイトル"]');
  await panelIs(m1, 'daimoku');

  // 回線が切れる
  await m2.evaluate(() => window.__app.adapter.hubClient()?.setOnline(false));
  check('回線が切れると、しずかに つなぎ直している と出る', await until(m2, () => !!document.querySelector('[data-testid=room-bar] [aria-label="再接続中"]')));
  check('切れていても、画面はそのまま使える', (await m2.locator('[data-testid=oops]').count()) === 0 && (await m2.locator('[data-testid=room-pc]').count()) === 1);
  await shot(m2, 'offline');
  await m2.evaluate(() => window.__app.adapter.hubClient()?.setOnline(true));
  // 接続の点は、つながっていないときだけ出る
  check('つながると、もどる（「再接続中」が消える）', await until(m2, () => !document.querySelector('[data-testid=room-bar] [aria-label="再接続中"]')));

  // ───── お知らせ（左下・2 つの席・入れかわる・自分の小さい手直しは出ない） ─────
  const noticeStats = (page) =>
    page.evaluate(() => {
      const stage = document.querySelector('[data-testid=stage]')?.getBoundingClientRect();
      const items = [...document.querySelectorAll('[data-testid=toasts] [role=status]')];
      const mid = stage ? stage.top + stage.height / 2 : 0;
      return {
        n: items.length,
        upper: items.filter((e) => e.getBoundingClientRect().top < mid).length,
        texts: items.map((e) => e.textContent ?? ''),
        undo: items.filter((e) => [...e.querySelectorAll('button')].some((b) => b.textContent?.includes('元に戻す'))).length,
      };
    });
  const sampleNotices = async (page, ms) => {
    const out = { max: 0, upper: 0, texts: new Set(), undo: 0 };
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const st = await noticeStats(page);
      out.max = Math.max(out.max, st.n);
      out.upper = Math.max(out.upper, st.upper);
      out.undo = Math.max(out.undo, st.undo);
      for (const t of st.texts) out.texts.add(t);
      await sleep(90);
    }
    return out;
  };
  await sleep(6000); // 前の知らせが消えるまで
  const burst = (page, steps) =>
    page.evaluate(async (steps) => {
      const s = window.__app.store;
      for (const [fn, arg, wait] of steps) {
        s[fn](arg);
        await new Promise((r) => setTimeout(r, wait));
      }
    }, steps);
  const watchHost = sampleNotices(host, 3200);
  const watchM1 = sampleNotices(m1, 3200);
  await Promise.all([
    burst(m1, [['setTypeScale', 1.04, 700], ['patchTheme', { density: 0.96 }, 0]]),
    burst(m2, [['setFigureMaxScale', 0.92, 500], ['setTypeScale', 1.0, 0]]),
    burst(host, [['patchTheme', { density: 1.0 }, 900], ['setFigureMaxScale', 1.0, 0]]),
  ]);
  const [sh, s1] = await Promise.all([watchHost, watchM1]);
  check('3 人が 2 秒のあいだに 6 回変えても、見える知らせは 2 つまで', sh.max <= 2 && s1.max <= 2 && sh.max >= 1, `host ${sh.max} / m1 ${s1.max}`);
  check('知らせは舞台の上半分に出ない（ポスターの題目・まんなかをおおわない）', sh.upper === 0 && s1.upper === 0, `${sh.upper}/${s1.upper}`);
  check('ほかの人の変更の知らせに〔もどす〕は付かない', sh.undo === 0 && s1.undo === 0);
  check('自分の小さい手直しは知らせない（「あなたが」が出ない）', ![...sh.texts, ...s1.texts].some((t) => t.includes('あなた')), [...s1.texts].join(' / '));
  check('ほかの人の変更は「〇〇が …」で知らせる', [...s1.texts].some((t) => /^(あお|きいろ2)さんが/.test(t.replace(/^\s+/, ''))), [...s1.texts].join(' / '));
  await m2.evaluate(() => window.__app.store.patchTheme({ density: 0.98 }));
  await until(host, () => document.querySelectorAll('[data-testid=toasts] [role=status]').length > 0);
  await host.evaluate(() => window.__app.ctx.toast({ text: 'ためしの気をつける知らせ', tone: 'warn', ttl: 6000 }));
  await shot(host, 'notices');
  await host.setViewportSize({ width: 1093, height: 520 });
  await sleep(300);
  check('1093×520: 知らせは舞台の上半分に出ない', (await noticeStats(host)).upper === 0);
  await shot(host, 'notices');
  await host.setViewportSize(PC);

  // ───── はみ出しの札は、浮いている部品（ためしの帯・お知らせ・見え方の道具）にかくれない（F-2） ─────
  const spillBoxes = (page) =>
    page.evaluate(() => {
      const r = (e) => {
        const b = e.getBoundingClientRect();
        return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom) };
      };
      const tag = document.querySelector('[data-testid=stage] [data-ed-spill]');
      const floats = [
        ...[...document.querySelectorAll('[data-testid=stage] [data-testid=try-bar], [data-testid=stage] [data-testid=stage-controls]')].map((e) => ({ k: e.getAttribute('data-testid'), ...r(e) })),
        ...[...document.querySelectorAll('[data-testid=stage] [data-testid=toasts] [role=status]')].map((e) => ({ k: 'toast', ...r(e) })),
      ];
      const t = tag ? r(tag) : null;
      const hit = t ? floats.filter((f) => f.l < t.r && t.l < f.r && f.t < t.b && t.t < f.b) : [];
      const st = document.querySelector('[data-testid=stage]').getBoundingClientRect();
      return { tag: t, floats, hit, inside: !!t && t.l >= st.left && t.r <= st.right && t.t >= st.top && t.b <= st.bottom, text: tag?.textContent ?? '' };
    });
  const spillClear = async (page, label) => {
    await until(page, () => !!document.querySelector('[data-testid=stage] [data-ed-spill]'), null, 10000);
    await sleep(1000); // お知らせが出てくる動き・札がずれる動きが終わるまで
    const b = await spillBoxes(page);
    check(`${label}: はみ出しの札が出ていて、ことばが全部見える`, !!b.tag && b.inside && /用紙から[\d.]+cmはみ出しています/.test(b.text), JSON.stringify(b.tag));
    check(`${label}: 札が、ためしの帯・お知らせ・見え方の道具と重ならない`, !!b.tag && b.hit.length === 0, JSON.stringify({ tag: b.tag, hit: b.hit, floats: b.floats.length }));
    return b;
  };
  await sleep(6500);
  await m2.evaluate(() => window.__app.store.setTypeScale(1.15));
  await until(host, () => document.querySelectorAll('[data-testid=toasts] [role=status]').length > 0);
  await host.evaluate(() => window.__app.ctx.toast({ text: 'ためしの気をつける知らせ', tone: 'warn', ttl: 8000 }));
  {
    const b = await spillClear(host, '1280×600・お知らせ 2 つ');
    check('1280×600: お知らせが 2 つ出ている（確かめの前提）', b.floats.filter((f) => f.k === 'toast').length === 2, JSON.stringify(b.floats));
  }
  await shot(host, 'spill-notices');
  await host.setViewportSize({ width: 1093, height: 520 });
  await host.evaluate(() => window.__app.ctx.toast({ text: 'ためしの気をつける知らせ、もう一度', tone: 'warn', ttl: 8000 }));
  await spillClear(host, '1093×520・お知らせ 2 つ');
  await shot(host, 'spill-notices');
  await host.setViewportSize(PC);

  // ためし中の帯があるときは、その上に 1 つだけ
  await sleep(6500);
  // プレビュー中の帯 + はみ出しの札 + お知らせ: はみ出したままのデザインをプレビューする（中身の変わらないプレビュー。
  // スタイルのプレビューは用紙に収まる大きさに合わせ直すので、はみ出しの札が出ない）
  await m1.click('button[aria-label^="4. スタイル"]');
  await panelIs(m1, 'funiki');
  await m1.evaluate(() => window.__app.ctx.tryOut({ label: 'スタイル「プレビューの確かめ」', patch: {}, apply: () => undefined }));
  await m1.waitForSelector('[data-testid=try-bar]');
  // はみ出したまま、ほかの人が変える（文字は上限の 1.15 のまま。すき間を広げる。F-2 の確かめで、札も出ているように）
  const density0 = await m2.evaluate(() => window.__app.store.design.value.theme.density);
  await m2.evaluate(() => window.__app.store.patchTheme({ density: 1.08 }));
  check('ためし中にほかの人が変えると、帯の上に知らせが出る', await until(m1, () => document.querySelectorAll('[data-testid=toasts] [role=status]').length === 1));
  await m1.evaluate(() => window.__app.ctx.toast({ text: 'ためしの気をつける知らせ', tone: 'warn', ttl: 6000 }));
  await sleep(900); // 出てくる動きが終わるまで
  const tryBox = await m1.evaluate(() => {
    const bar = document.querySelector('[data-testid=try-bar]').getBoundingClientRect();
    const ts = [...document.querySelectorAll('[data-testid=toasts] [role=status]')].map((e) => e.getBoundingClientRect());
    return { n: ts.length, above: ts.every((r) => r.bottom <= bar.top + 1), beside: ts.every((r) => r.left >= bar.right - 1 || r.right <= bar.left + 1), bar: [Math.round(bar.left), Math.round(bar.top), Math.round(bar.right), Math.round(bar.bottom)], ts: ts.map((r) => [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]) };
  });
  // 12/22: 舞台の下のふちの列（Stage の dock）が、帯の横に空きがあれば、お知らせを帯の右に並べる（せまければ上の段）。
  // 確かめの意味（帯をふさがない・1 つだけ）は同じ。帯の上か、帯と重ならない横か
  check('ためし中の帯があるときの知らせは 1 つだけ、帯をふさがない（帯の上か、帯の横）', tryBox.n === 1 && (tryBox.above || tryBox.beside), JSON.stringify(tryBox));
  await shot(m1, 'notices-trying');
  // ためし中 + はみ出し + お知らせ（F-2）。1280×600 と 1093×520
  await spillClear(m1, '1280×600・ためし中');
  await m1.setViewportSize({ width: 1093, height: 520 });
  await m1.evaluate(() => window.__app.ctx.toast({ text: 'ためしの気をつける知らせ', tone: 'warn', ttl: 6000 }));
  await spillClear(m1, '1093×520・ためし中');
  await shot(m1, 'notices-trying');
  await m1.setViewportSize(PC);
  await sleep(400);
  // みんなに当てた → 〔もどす〕。次にほかの人が変えたら消える
  await m1.evaluate(() => window.__app.ctx.stopTrying());
  await m1.click('[data-theme=cobalt] button[aria-label="コバルトをプレビュー"]');
  await until(m1, () => window.__app.ctx.trying.value?.patch.theme?.id === 'cobalt' && !/確認中/.test(window.__app.ctx.trying.value?.label ?? ''), null, 20000);
  await m1.click('[data-testid=try-bar] >> text=全員に反映');
  check('自分がみんなに当てたら「みんなに当てた〔もどす〕」', await until(m1, () => [...document.querySelectorAll('[data-testid=toasts] [role=status]')].some((e) => e.textContent.includes('全員に反映しました') && e.textContent.includes('元に戻す'))));
  await shot(m1, 'notices-applied');
  await m2.evaluate(() => window.__app.store.setTypeScale(1.0));
  check('だれかが次に変えたら「みんなに当てた」は消える', await until(m1, () => ![...document.querySelectorAll('[data-testid=toasts] [role=status]')].some((e) => e.textContent.includes('全員に反映しました'))));
  await m2.evaluate((d) => window.__app.store.patchTheme({ density: d }), density0);
  await m1.click('button[aria-label^="2. タイトル"]');
  await panelIs(m1, 'daimoku');

  // ───── ためしの帯の〔‹〕〔›〕 ─────
  await m1.evaluate(() => {
    window.__steps = [];
    const ids = ['toi', 'ketsuron', 'katari'];
    const go = (i) =>
      window.__app.ctx.tryOut({
        label: `題目 ${i + 1}`,
        patch: { titleVariant: ids[i] },
        apply: () => window.__app.store.setTitleVariant(ids[i]),
        step: { prev: i > 0 ? () => (window.__steps.push('prev'), go(i - 1)) : undefined, next: i < 2 ? () => (window.__steps.push('next'), go(i + 1)) : undefined, at: `${i + 1} / 3` },
      });
    go(0);
  });
  await m1.waitForSelector('[data-testid=try-next]');
  await sleep(900);
  check('〔‹〕〔›〕と位置が出る（端の側は押せない）', (await m1.evaluate(() => document.querySelector('[data-testid=try-prev]').disabled && !document.querySelector('[data-testid=try-next]').disabled)) && (await m1.locator('[data-testid=try-at]').textContent()) === '1 / 3');
  const barSize = await m1.evaluate(() => {
    const b = document.querySelector('[data-testid=try-next]').getBoundingClientRect();
    const bar = document.querySelector('[data-testid=try-bar]').getBoundingClientRect();
    const ctl = document.querySelector('[data-testid=stage-controls]').getBoundingClientRect();
    return { w: b.width, h: b.height, overlap: !(bar.right <= ctl.left || bar.bottom <= ctl.top || bar.top >= ctl.bottom) };
  });
  check('1280×600: 押す大きさ 40px 以上、見え方の道具と重ならない', barSize.w >= 40 && barSize.h >= 40 && !barSize.overlap, JSON.stringify(barSize));
  await shot(m1, 'try-steps');
  const barEl = await m1.evaluate(() => {
    window.__barNode = document.querySelector('[data-testid=try-bar]');
    return !!window.__barNode;
  });
  await m1.click('[data-testid=try-next]');
  check('〔›〕で次をためす', (await titleHas(m1, TITLES.ketsuron)) && (await m1.locator('[data-testid=try-at]').textContent()) === '2 / 3');
  check('切りかえても帯は出し直さない（同じ要素のまま）', barEl && (await m1.evaluate(() => window.__barNode === document.querySelector('[data-testid=try-bar]'))));
  await m1.click('[data-testid=stage]', { position: { x: 30, y: 30 } }).catch(() => undefined);
  await m1.keyboard.press('ArrowRight');
  check('キーボードの → で次へ', await titleHas(m1, TITLES.katari));
  await m1.keyboard.press('ArrowLeft');
  check('キーボードの ← で前へ', await titleHas(m1, TITLES.ketsuron));
  await m1.evaluate(() => {
    const i = document.createElement('input');
    i.id = '__probe';
    document.body.appendChild(i);
    i.focus();
  });
  await m1.keyboard.press('ArrowRight');
  await sleep(200);
  check('文字を書く欄の中では ← → を横どりしない', (await m1.evaluate(() => window.__steps.length)) === 3);
  await m1.evaluate(() => document.getElementById('__probe')?.remove());
  await m1.click('[data-testid=try-bar] >> text=やめる');

  // 決定の記録があるあいだ、メンバーの setTitleVariant は店が捨てる（12/22 夕）。ホストが変える
  await host.evaluate(() => window.__app.store.setTitleVariant('katari'));
  await titleHas(m2, TITLES.katari);

  // スマホ
  const ph = watch(await ctx.newPage(), 'phone');
  await ph.setViewportSize(PHONE);
  await ph.goto(`${base}/?as=${UID.ph}${hash}`);
  await ph.waitForSelector('[data-testid=join]');
  await shot(ph, 'join');
  check('入る画面: スマホの幅で横にはみ出さない', await noHScroll(ph));
  await join(ph, 'もも', 'いくら');
  check('スマホは、スマホの部屋になる', await until(ph, () => !!document.querySelector('[data-testid=phone-room]')));
  check('スマホ: ポスターが見える', await titleHas(ph, TITLES.katari));
  check('スマホ: 題目のときは票が入れられる', (await ph.locator('[data-testid=phone-room] [data-testid=vote-card]').count()) === 3);
  check('スマホ: 絵を撮る がある', (await ph.locator('[data-testid=shoot]').count()) === 1);
  await shot(ph, 'phone-home');
  check('スマホ: 横にはみ出さない', await noHScroll(ph));
  await ph.click('[data-testid=shoot]');
  check('スマホ: 絵を撮る で、撮る画面（または準備中の一文）になる', await until(ph, () => !!document.querySelector('[data-testid=cutout-missing], [data-testid=phone-room] [data-testid^=cutout]'), null, 8000));
  await shot(ph, 'phone-camera');
  await ph.goto(`${base}/?as=${UID.ph}${hash}&m=cam`);
  check('m=cam のリンクは、入り直してすぐ撮る画面になる', await until(ph, () => !!document.querySelector('[data-testid=cutout-missing], [data-testid=phone-room] [data-testid^=cutout]'), null, 10000));
  check('スマホの人も、みんなの画面に出る', await memberCount(host, 4));
  // スマホ: ほかの人の変更は知らせない。鍵・ミッション・自分の絵の届きぐあいだけ
  await m2.evaluate(() => window.__app.store.patchTheme({ density: 0.97 }));
  await sleep(900);
  check('スマホ: ほかの人の変更の知らせは出ない', (await ph.locator('[data-testid=toasts] [role=status]').count()) === 0);
  await host.evaluate(() => window.__app.store.setLocked(true));
  check('スマホ: 鍵がかかったと知らせる（下に 1 つ、〔もどす〕なし）', await until(ph, () => {
    const ts = [...document.querySelectorAll('[data-testid=toasts] [role=status]')];
    return ts.length === 1 && ts[0].textContent.includes('編集をロックしました') && !ts[0].textContent.includes('元に戻す');
  }));
  check('スマホ: ロック中は「イラストを撮影」が押せず、「ホストがロック中です」と出る', await until(ph, () => {
    const b = document.querySelector('[data-testid=shoot]');
    return !!b && b.disabled && /ホストがロック中です/.test(document.querySelector('[data-testid=phone-room]')?.textContent ?? '');
  }), await ph.evaluate(() => { const b = document.querySelector('[data-testid=shoot]'); return JSON.stringify({ disabled: b?.disabled, text: (document.querySelector('[data-testid=phone-room]')?.textContent ?? '').slice(0, 160) }); }));
  await shot(ph, 'phone-locked');
  await host.evaluate(() => window.__app.store.setLocked(false));
  check('スマホ: 鍵があくと、また撮れる', await until(ph, () => document.querySelector('[data-testid=shoot]')?.disabled === false));
  await ph.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 200;
    c.height = 150;
    c.getContext('2d').fillRect(40, 40, 80, 60);
    const url = c.toDataURL('image/png');
    await window.__app.store.addAsset({ kind: 'drawing', label: 'しかく', mock: false }, { thumb: url, screen: { mime: 'image/png', data: url, w: 200, h: 150 }, orig: { mime: 'image/png', data: url, w: 200, h: 150 } });
  });
  check('スマホ: 絵を送ると「とどいた。パソコンのレーンに流れた」', await until(ph, () => [...document.querySelectorAll('[data-testid=toasts] [role=status]')].some((e) => e.textContent.includes('送信しました')), null, 10000));
  await shot(ph, 'phone-sent');

  // 見つからない部屋
  const lost = watch(await ctx.newPage(), 'lost');
  await lost.goto(`${base}/?as=${UID.lost}#r=zzzzzzzzzzzzzzzzzzzz`);
  check('無い部屋は「見つからない」になる', await until(lost, () => !!document.querySelector('[data-testid=missing]'), null, 10000));
  await shot(lost, 'missing');
  await lost.setViewportSize(PHONE);
  await shot(lost, 'missing');
  await lost.click('[data-testid=to-landing]');
  check('見つからない → 入口へ', await until(lost, () => !!document.querySelector('[data-testid=landing]')));

  // 大きさ 390 で部屋（パソコンの人がせまくしたとき）
  await m1.setViewportSize(PHONE);
  check('せまくすると、スマホの部屋に切りかわる', await until(m1, () => !!document.querySelector('[data-testid=phone-room]')));
  await shot(m1, 'room-narrow');
  await m1.setViewportSize(PC);

  // ───── 作品をまるごとファイルにのこす → 別の新しい部屋でひらく / この端末の控え ─────
  const hostIs = (page) => page.evaluate(() => window.__app?.store?.isHost.value === true);
  await host.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 400;
    c.height = 300;
    const g = c.getContext('2d');
    const ids = [];
    for (const [i, color] of ['#c33', '#36c'].entries()) {
      g.clearRect(0, 0, 400, 300);
      g.fillStyle = color;
      g.beginPath();
      g.arc(200, 150, 120, 0, 7);
      g.fill();
      const url = c.toDataURL('image/png');
      ids.push(await window.__app.store.addAsset({ kind: 'drawing', label: `まる${i}`, mock: false }, { thumb: url, screen: { mime: 'image/png', data: url, w: 400, h: 300 }, orig: { mime: 'image/png', data: url, w: 400, h: 300 } }));
    }
    await new Promise((r) => setTimeout(r, 300));
    for (const [i, id] of ids.entries()) window.__app.store.addSticker({ assetId: id, anchor: 'poster', x: 600 + i * 900, y: 1200, w: 700 });
  });
  await sleep(500);
  const designOf = (page) => page.evaluate(() => {
    const d = window.__app.store.design.value;
    return { theme: d.theme.id, layout: JSON.stringify(d.layout), title: d.titleVariant, stickers: Object.keys(d.stickers).length };
  });
  const beforeD = await designOf(host);
  const nAssets = await host.evaluate(() => window.__app.store.assets.value.length);
  await openDrawer(host, { settings: true });
  await host.evaluate(() => document.querySelector('[data-testid=host-export]')?.scrollIntoView({ block: 'start' }));
  await shot(host, 'drawer-project');
  const [dl] = await Promise.all([host.waitForEvent('download', { timeout: 20000 }), host.click('[data-testid=host-project-save]')]);
  const savedPath = pjoin(mkdtempSync(pjoin(tmpdir(), 'sushi-project-')), 'project.json');
  await dl.saveAs(savedPath);
  const saved = JSON.parse(readFileSync(savedPath, 'utf8'));
  check('作品をのこす: sushi-poster-<日時>.json に、部屋の絵がぜんぶ入る', /^sushi-poster-\d{8}-\d{4}\.json$/.test(dl.suggestedFilename()) && saved.kind === 'project' && saved.assets?.length === nAssets && nAssets >= 2, `${dl.suggestedFilename()} assets=${saved.assets?.length}/${nAssets}`);
  // この端末の控え
  await host.click('[data-testid=backup-take]');
  check('いま控える → 「この端末の控え: 時刻（絵 n 枚）」', await until(host, (n) => /\d{1,2}:\d{2}/.test(document.querySelector('[data-testid=backup-when]')?.textContent ?? '') && (document.querySelector('[data-testid=backup-when]')?.textContent ?? '').includes(`イラスト${n}個`), nAssets, 15000));
  await closeDrawer(host);
  await host.evaluate(() => {
    for (const id of Object.keys(window.__app.store.design.peek().stickers)) window.__app.store.removeSticker(id);
  });
  check('絵を全部はずした', (await designOf(host)).stickers === 0);
  await openDrawer(host, { settings: true });
  await host.evaluate(() => document.querySelector('[data-testid=host-export]')?.scrollIntoView({ block: 'start' }));
  await host.click('[data-testid=backup-restore]');
  await host.click('[data-testid=backup-confirm]');
  check('控えからもどす → 絵がもどる', await until(host, () => Object.keys(window.__app.store.design.value.stickers).length === 2, null, 20000));
  await closeDrawer(host);
  // 別の新しい部屋（別のブラウザ）でひらく
  const ctxB = await newContext();
  const other = watch(await ctxB.newPage(), 'other');
  await other.goto(`${base}/?as=otherhostaaaaa1`);
  await other.waitForSelector('[data-testid=landing]');
  await other.click('[data-testid=create-room]');
  await other.waitForSelector('[data-testid=firebase-paste], [data-testid=create-solo]').catch(() => undefined);
  if (await other.locator('[data-testid=firebase-paste]').count()) await other.keyboard.press('Escape');
  await other.click('[data-testid=create-solo]');
  await join(other, 'べつ', 'まぐろ');
  await until(other, () => !!document.querySelector('[data-testid=room-pc]'));
  await openDrawer(other, { settings: true });
  await other.setInputFiles('[data-testid=host-project] input[type=file]', savedPath);
  await other.waitForSelector('[data-testid=host-project-confirm]');
  await shot(other, 'project-open-ask');
  await other.click('[data-testid=host-project-confirm]');
  check('別の部屋でひらく → 「絵 n 枚といっしょに開いた」', await until(other, (n) => (document.querySelector('[data-testid=host-project-result]')?.textContent ?? '').includes(`イラスト${n}個`), nAssets, 30000));
  await closeDrawer(other);
  const after = await designOf(other);
  check('ひらいた部屋は、同じデザイン・同じ絵の数', after.theme === beforeD.theme && after.layout === beforeD.layout && after.title === beforeD.title && after.stickers === 2, `${JSON.stringify(beforeD)} → ${JSON.stringify(after)}`);
  check('ひらいた部屋のポスターに、絵が出る', await until(other, () => document.querySelectorAll('[data-testid=stage] .poster img').length >= 2, null, 15000));
  await shot(other, 'project-opened');
  // 同じ人の 2 つ目の窓（タブ）: 1 つ目の窓がつかんでいる絵には「ほかの窓で使っている」（ほかの人のすしは出さない）
  {
    const tab2 = watch(await ctxB.newPage(), 'other-tab2');
    await tab2.goto(`${base}/?as=otherhostaaaaa1${await other.evaluate(() => location.hash)}`);
    await until(tab2, () => !!document.querySelector('[data-testid=room-pc]') && Object.keys(window.__app.store.design.value.stickers).length === 2, null, 20000);
    const sid = await other.evaluate(() => Object.keys(window.__app.store.design.value.stickers)[0]);
    check('1 つ目の窓が絵をつかめる', await other.evaluate((i) => window.__app.store.lock(i), sid));
    check('2 つ目の窓では、その絵の持ち主が自分の uid（ほかの窓）', await until(tab2, (i) => window.__app.store.lockOwner(i) === window.__app.store.uid, sid, 8000));
    check('2 つ目の窓の紙に「ほかの窓で使っている」', await until(tab2, (i) => (document.querySelector(`[data-ed-lock="${i}"][data-other-window]`)?.textContent ?? '').includes('別のウィンドウで操作中'), sid, 8000));
    check('2 つ目の窓には、自分のすしの「ほかの人」の印が出ない', await tab2.evaluate((i) => !document.querySelector(`[data-ed-lock="${i}"]:not([data-other-window])`), sid));
    check('1 つ目の窓（持っている窓）には何も出ない', await other.evaluate((i) => !document.querySelector(`[data-ed-lock="${i}"]`), sid));
    check('2 つ目の窓ではつかめない', !(await tab2.evaluate((i) => window.__app.store.lock(i), sid)));
    await shot(tab2, 'other-window-lock');
    await other.evaluate((i) => window.__app.store.unlock(i), sid);
    check('離すと、2 つ目の窓の札も消える', await until(tab2, (i) => !document.querySelector(`[data-ed-lock="${i}"]`), sid, 8000));
    await tab2.close();
  }
  await ctxB.close();

  // ───── 進行役のリンクと引きつぎ ─────
  await openDrawer(host, { settings: true });
  await host.evaluate(() => document.querySelector('[data-testid=host-link]')?.scrollIntoView({ block: 'start' }));
  await shot(host, 'drawer-hostlink');
  await host.click('[data-testid=host-link-copy]');
  const hostLink = await host.evaluate(() => navigator.clipboard.readText());
  await closeDrawer(host);
  check('ホストメニューの「設定」からホスト用リンクをコピーできる（h= つき）', /#r=[a-z0-9]{20}.*&h=[A-Za-z0-9]{32}$/.test(hostLink), hostLink.replace(/h=.*/, 'h=…'));
  // 古い「ロビーの札が消える」は、「いまやること」の行「ホスト用リンクを保存する」が ✓ になる、に移した
  // （集合のパネルを自分だけ開いても、案内は「ステップ2を見ています」になるので、ホストメニューの「授業前の準備」で見る）
  await openDrawer(host);
  check('コピーしたら、「授業前の準備」の「ホスト用リンク」が ✓', await until(host, () => document.querySelector('[data-testid=host-prep] [data-item=hostlink]')?.getAttribute('data-done') === 'true', null, 4000), await host.evaluate(() => document.querySelector('[data-testid=host-prep]')?.textContent?.slice(0, 160) ?? 'なし'));
  await closeDrawer(host);
  const linkHash = hostLink.slice(hostLink.indexOf('#'));
  // 進行役がいるとき: たずねる
  const X = watch(await ctx.newPage(), 'claimer');
  await X.goto(`${base}/?as=claimxxxxxxxxx01${linkHash}`);
  check('進行役のリンクで開くと、アドレス欄から h= が消える', await until(X, () => !!window.__app && !location.hash.includes('h=') && location.hash.includes('r='), null, 8000));
  check('進行役がいるときは、引きつぐかたずねる', await until(X, () => !!document.querySelector('[data-testid=claim-take]'), null, 10000));
  await shot(X, 'claim-ask');
  await X.click('[data-testid=claim-take]');
  check('引きつぐ → この端末が進行役（入る前の画面でも）', await until(X, () => window.__app.store.isHost.value === true, null, 10000));
  check('前の進行役の画面: 進行役の道具が消え、「進行役がほかの端末にうつった」', (await until(host, () => !document.querySelector('[data-testid=host-entry]'), null, 8000)) && (await until(host, () => document.body.textContent.includes('ホストが別の端末に切り替わりました'))));
  check('前の進行役は、こわれずメンバーの画面のまま', (await host.locator('[data-testid=room-pc]').count()) === 1 && (await host.locator('[data-testid=oops]').count()) === 0 && !(await hostIs(host)));
  await join(X, 'かわり', 'いか');
  check('引きついだ端末に、進行役の道具と「つぎへ」', await until(X, () => !!document.querySelector('[data-testid=host-entry]'), null, 10000));
  check('引きついだ端末は、この端末に合いことばをしまう', await X.evaluate((h) => Object.keys(localStorage).some((k) => k.startsWith('sushi-studio:hostkey:') && localStorage.getItem(k) === h), linkHash.split('h=')[1]));
  // ちがう合いことば: なれない・何も変わらない
  const W = watch(await ctx.newPage(), 'wrongkey');
  const wrong = linkHash.replace(/h=[A-Za-z0-9]{32}/, 'h=' + 'Z'.repeat(32));
  await W.goto(`${base}/?as=wrongxxxxxxxxx1${wrong}`);
  if (await until(W, () => !!document.querySelector('[data-testid=claim-take]'), null, 8000)) await W.click('[data-testid=claim-take]');
  check('ちがう合いことば → 「このリンクでは、進行役になれなかった」', await until(W, () => !!window.__app && window.__app.ctx.toastsX.value.some((t) => t.text.includes('ホストになれませんでした')), null, 10000));
  check('ちがう合いことばでは、何も変わらない（進行役はそのまま）', (await hostIs(X)) && !(await hostIs(W)));
  await W.close();
  // 進行役がいないとき: たずねずに引きつぐ（前の進行役のブラウザが、自分のリンクで入り直す）
  await X.close();
  await until(host, () => !window.__app.store.members.value.some((m) => m.uid === 'claimxxxxxxxxx01'), null, 15000);
  await host.evaluate((h) => (location.hash = h), linkHash);
  await host.waitForLoadState('load');
  check('進行役がいないときは、たずねずに引きつぐ', await until(host, () => window.__app?.store?.isHost.value === true && !document.querySelector('[data-testid=claim-take]'), null, 15000));
  check('入り直しても、アドレス欄に h= が無い', await host.evaluate(() => !location.hash.includes('h=')));

  check('(a) ページのエラーが 0 件', errors.length === 0, errors.slice(0, 6).join('\n'));
  await ctx.close();

  // ═════════════ (b) 本物のデータベース ═════════════
  if (!RUN_FIREBASE || !existsSync(PRIVATE)) {
    console.log('\n(b) 本物のデータベースは飛ばす（--firebase のときだけ）');
    return;
  }
  console.log('\n(b) Firebase（別々のブラウザ 3 つ）');
  const before = errors.length;
  const cfg = JSON.parse(readFileSync(PRIVATE, 'utf8'));
  const f = Buffer.from(JSON.stringify([cfg.apiKey, cfg.databaseURL, cfg.projectId])).toString('base64url');
  let roomId = '';
  const contexts = [];
  try {
    const cH = await newContext();
    const c1 = await newContext();
    const c2 = await newContext();
    contexts.push(cH, c1, c2);
    const H = watch(await cH.newPage(), 'fb-host');
    await H.goto(`${base}/#f=${f}`);
    await H.waitForSelector('[data-testid=landing]');
    check('Firebase: つなぐ先の入ったリンクで、部屋をつくる入口が出る', (await H.locator('[data-testid=create-room]').count()) === 1);
    // 本物のデータベースでは、使い捨ての部屋（zz で始まる id）だけを使う。作る端末の印を先に置いて、その id で作らせる
    roomId = 'zzapp' + Array.from({ length: 15 }, () => 'abcdefghijkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 32)]).join('');
    const hk = Array.from({ length: 32 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 56)]).join('');
    await H.evaluate(([r, k]) => {
      localStorage.setItem(`sushi-studio:app:created:${r}`, '1');
      localStorage.setItem(`sushi-studio:hostkey:${r}`, k);
    }, [roomId, hk]);
    const kk = Buffer.from(Array.from({ length: 32 }, (_, i) => (i * 37 + 11) & 255)).toString('base64url');
    await H.goto(`${base}/#r=${roomId}&f=${f}&k=${kk}`);
    check('Firebase: 部屋を作れる', await until(H, () => !!document.querySelector('[data-testid=join]'), null, 20000));
    const fhash = await H.evaluate(() => location.hash);
    check('Firebase: リンクに部屋・つなぐ先・鍵が入る', !!roomId && fhash.includes('&f=') && /&k=[A-Za-z0-9_-]{43}/.test(fhash));
    await join(H, 'あお', 'まぐろ');
    const A = watch(await c1.newPage(), 'fb-m1');
    const B = watch(await c2.newPage(), 'fb-m2');
    await A.goto(`${base}/${fhash}`);
    await B.goto(`${base}/${fhash}`);
    await join(A, 'みどり', 'えび');
    await B.waitForSelector('[data-testid=join]');
    check('Firebase: 取られたすしは選べない', await until(B, () => document.querySelector('[data-testid=join] [role=radio][aria-label^="えび"]')?.matches(':disabled, [aria-disabled=true]') === true, null, 10000));
    await join(B, 'きいろ', 'たまご');
    all = true;
    for (const p of [H, A, B]) all = (await memberCount(p, 3, 15000)) && all;
    check('Firebase: 3 人がみんなの画面に出る', all);
    check('Firebase: つながっている', await until(A, () => !!document.querySelector('[data-testid=room-bar] [aria-label="接続済み"]'), null, 10000));
    // 部屋のまもりを確かめる（使い捨ての部屋 zzcheck… を作って、古い決まりなら消す）
    await openDrawer(H);
    await H.evaluate(() => document.querySelector('[data-testid=host-rules]')?.scrollIntoView({ block: 'start' }));
    await H.click('[data-testid=rules-check]');
    check('Firebase: まもりを確かめる → いまの本物は「まもりが古いまま」', await until(H, () => (document.querySelector('[data-testid=rules-result]')?.textContent ?? '').includes('セキュリティルールが古いまま'), null, 60000), await H.evaluate(() => document.querySelector('[data-testid=rules-result]')?.textContent ?? '(なし)'));
    check('Firebase: 古いときは〔新しい決まりをコピー〕と貼る場所の案内', (await H.locator('[data-testid=rules-copy]').count()) === 1);
    await shot(H, 'drawer-rules');
    await closeDrawer(H);
    await H.click('[data-testid=start]');
    all = true;
    for (const p of [H, A, B]) all = (await panelIs(p, 'daimoku', 12000)) && all;
    check('Firebase: はじめると、みんな 題目 になる', all);
    await A.locator('[data-variant=ketsuron] button:has-text("投票する")').click();
    await B.locator('[data-variant=ketsuron] button:has-text("投票する")').click();
    check('Firebase: 票が進行役に見える', await until(H, () => /(^|\D)2票/.test(document.querySelector('[data-testid=panel-daimoku] [data-variant=ketsuron]')?.textContent ?? ''), null, 12000));
    for (const p of [H, A, B]) await countCelebrations(p);
    await H.click('[data-testid=decide-title]');
    all = true;
    for (const p of [H, A, B]) all = (await titleHas(p, TITLES.ketsuron, 12000)) && all;
    check('Firebase: 決めた題目が、みんなのポスターに出る', all);
    all = true;
    for (const p of [A, B]) all = (await until(p, () => !!document.querySelector('[data-testid=celebration]'), null, 8000)) && all;
    check('Firebase: メンバーの画面でもお祝いが出る', all);
    await shot(A, 'firebase-decided');
    await sleep(3500);
    const n = [await celebs(H), await celebs(A), await celebs(B)];
    check('Firebase: お祝いは 1 回だけ', n.every((x) => x === 1), n.join(','));

    // 回線を切っているあいだは、ブラウザ自身がつなげなかったことを console に出す（画面には出さない）。
    // その間に出たネットワークのことばだけは数えない
    const offFrom = errors.length;
    await c1.setOffline(true);
    check('Firebase: 回線を切ると、しずかに つなぎ直している と出る', await until(A, () => !!document.querySelector('[data-testid=room-bar] [aria-label="再接続中"]'), null, 10000));
    await shot(A, 'firebase-offline');
    await c1.setOffline(false);
    check('Firebase: つながると、もどる', await until(A, () => !!document.querySelector('[data-testid=room-bar] [aria-label="接続済み"]'), null, 20000));
    await A.reload();
    check('Firebase: 読みこみ直しても同じ人で入り直す', (await until(A, () => !!document.querySelector('[data-testid=room-pc]'), null, 20000)) && (await memberCount(H, 3, 15000)));
    const NET = /ERR_INTERNET_DISCONNECTED|WebSocket connection to 'wss:\/\/[^']*firebasedatabase\.app|unload is not allowed in this document/;
    const net = errors.slice(offFrom).filter((e) => e.startsWith('fb-m1:') && NET.test(e));
    if (net.length) console.log(`  （回線を切ったあいだのブラウザのことば ${net.length} 件は数えない）`);
    const rest = [...errors.slice(before, offFrom), ...errors.slice(offFrom).filter((e) => !net.includes(e))];
    check('Firebase: ページのエラーが 0 件', rest.length === 0, rest.slice(0, 6).join('\n'));
  } finally {
    for (const c of contexts) await c.close().catch(() => undefined);
    if (roomId) {
      try {
        const { initializeApp, deleteApp } = await import('firebase/app');
        const { getDatabase, ref, remove } = await import('firebase/database');
        const app = initializeApp(cfg, `cleanup-${roomId}`);
        await Promise.race([remove(ref(getDatabase(app), `rooms/${roomId}`)), sleep(10000)]);
        await deleteApp(app);
        check('Firebase: 試した部屋を消した', true);
      } catch (e) {
        check('Firebase: 試した部屋を消した', false, e.message);
      }
    }
  }
});

await browser.close();
done();
