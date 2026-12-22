/**
 * src/app の純粋な処理と、AppContext のふるまい（本物の RoomStore を MemoryHub の上で動かす）。
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { CutoutApi } from '../contracts/assets.ts';
import type { ContentPack } from '../contracts/content.ts';
import { createPackStore } from '../content/index.ts';
import { newKey, sealPack } from '../store/index.ts';
import { party, sleep, type Party } from '../store/testkit.ts';
import { checkFirebase, cleanName, firebaseFromHash, parseFirebaseSnippet, readProfileLike } from './boot.ts';
import { TOAST_CAP, createAppContext, placeToast, seatOf, type AppContextX } from './context.ts';
import { appliedToAll, celebration, FINISH_NAME, sweepTick, watchRoomEvents } from './room/events.ts';
import { guideNowFor, stageNoteKind } from './room/lines.ts';
import { normalizeLayout } from '../contracts/design.ts';
import { presetFor } from '../presets/layouts.ts';
import { THEMES } from '../presets/themes.ts';
import { readFileSync } from 'node:fs';

const DUMMY: ContentPack = JSON.parse(readFileSync(new URL('../../public/packs/dummy.json', import.meta.url), 'utf8'));
const REAL: ContentPack = { ...structuredClone(DUMMY), kind: 'real', name: 'ためし' };
REAL.blocks.title.variants = REAL.blocks.title.variants.map((v) => ({ ...v, h1: ['ほんもの'] }));

function packStore() {
  const fakeFetch = (async () => new Response(JSON.stringify(DUMMY), { status: 200 })) as unknown as typeof fetch;
  return createPackStore({ kv: null, fetch: fakeFetch, dummyUrl: 'http://x/packs/dummy.json' });
}

const cutout = {} as CutoutApi;

describe('boot: 貼りつけた Firebase の設定', () => {
  const snippet = `// Import the functions you need
const firebaseConfig = {
  apiKey: "demo-web-key-0123456789",
  authDomain: "demo-proj.firebaseapp.com",
  databaseURL: "https://demo-proj-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "demo-proj",
  storageBucket: "demo-proj.appspot.com",
};`;

  it('Firebase の画面からのコピーをそのまま読む', () => {
    const r = parseFirebaseSnippet(snippet);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.config.projectId).toBe('demo-proj');
      expect(r.config.databaseURL.startsWith('https://')).toBe(true);
    }
  });
  it('JSON でも、改行がつぶれた 1 行でも読む', () => {
    const json = JSON.stringify({ apiKey: 'demo-web-key-0123456789', databaseURL: 'https://x-default-rtdb.firebaseio.com', projectId: 'x-1' });
    expect(parseFirebaseSnippet(json).ok).toBe(true);
    expect(parseFirebaseSnippet(snippet.replace(/\n/g, ' ')).ok).toBe(true);
  });
  it('足りない・おかしいときは、理由を返す', () => {
    const noDb = parseFirebaseSnippet(snippet.replace(/databaseURL[^\n]*\n/, ''));
    expect(noDb.ok).toBe(false);
    if (!noDb.ok) expect(noDb.reason).toContain('databaseURL');
    expect(parseFirebaseSnippet('').ok).toBe(false);
    expect(parseFirebaseSnippet(snippet.replace('https://', 'http://')).ok).toBe(false);
    expect(checkFirebase({ apiKey: 'x', databaseURL: 'https://a.b', projectId: 'p' })).toBeNull();
  });
  it('# の f= だけのリンクから読む（部屋はまだない）', () => {
    const r = parseFirebaseSnippet(snippet);
    if (!r.ok) throw new Error('setup');
    const f = Buffer.from(JSON.stringify([r.config.apiKey, r.config.databaseURL, r.config.projectId])).toString('base64url');
    expect(firebaseFromHash(`#f=${f}`)?.projectId).toBe('demo-proj');
    expect(firebaseFromHash('#f=@@@')).toBeNull();
    expect(firebaseFromHash('')).toBeNull();
  });
});

describe('boot: 呼び名', () => {
  it('制御文字を落とし、8 字までにする', () => {
    expect(cleanName('  あお\u0000  ')).toBe('あお');
    expect(cleanName('あいうえおかきくけこ')).toBe('あいうえおかきく');
    expect(cleanName(42)).toBe('');
  });
  it('こわれた覚えは捨てる', () => {
    expect(readProfileLike({ name: 'あお', avatar: 'maguro' })).toEqual({ name: 'あお', avatar: 'maguro', device: 'pc' });
    expect(readProfileLike({ name: 'あお', avatar: 'pizza' })).toBeNull();
    expect(readProfileLike(null)).toBeNull();
  });
});

describe('案内の光と舞台の 1 行', () => {
  it('data-guide-now: いまの行 → その場所。ほかのステップを見ているあいだは無し', () => {
    const base = { now: 'vote', done: false, isHost: false, mission: 'daimoku' as const, viewing: 'daimoku' as const };
    expect(guideNowFor(base)).toBe('vote');
    expect(guideNowFor({ ...base, viewing: 'lobby' })).toBe(null);
    expect(guideNowFor({ ...base, now: null })).toBe(null);
  });
  it('data-guide-now: ホストで全部できたら「次のステップへ」。最後のステップとメンバーでは無し', () => {
    const base = { now: null, done: true, isHost: true, mission: 'funiki' as const, viewing: 'funiki' as const };
    expect(guideNowFor(base)).toBe('next-step');
    expect(guideNowFor({ ...base, isHost: false })).toBe(null);
    expect(guideNowFor({ ...base, mission: 'shiage', viewing: 'shiage' })).toBe(null);
  });
  it('舞台の 1 行は、いちばん大事な 1 つだけ。ホストにはロック中・ホスト不在を出さない', () => {
    const base = { offline: false, locked: false, isHost: false, hostAway: false, joined: true, trying: false };
    expect(stageNoteKind(base)).toBe(null);
    expect(stageNoteKind({ ...base, offline: true, locked: true, hostAway: true })).toBe('offline');
    expect(stageNoteKind({ ...base, locked: true, hostAway: true })).toBe('locked');
    expect(stageNoteKind({ ...base, hostAway: true })).toBe('host-away');
    expect(stageNoteKind({ ...base, locked: true, isHost: true, hostAway: true })).toBe(null);
    expect(stageNoteKind({ ...base, joined: false, trying: true })).toBe('view-only');
  });
});

describe('AppContext', () => {
  let p: Party | null = null;
  const ctxs: AppContextX[] = [];
  const stops: (() => void)[] = [];
  afterEach(() => {
    for (const s of stops.splice(0)) s();
    for (const c of ctxs.splice(0)) c.dispose();
    p?.destroy();
    p = null;
  });

  async function room(key: string | null = null) {
    p = await party(1);
    const link = { roomId: p.roomId, firebase: null, key, mode: null };
    const host = createAppContext({ store: p.host, packs: packStore(), link, cutout });
    const guest = createAppContext({ store: p.guests[0]!, packs: packStore(), link, cutout });
    ctxs.push(host, guest);
    await sleep(20);
    return { host, guest, p };
  }

  /** 段の幅だけがちがう、見本の写し */
  const wide = (): ContentPack => {
    const c = structuredClone(REAL);
    const row = (c.byOrientation!.landscape!.layout!.layout as { children: { dir?: string; weights?: number[] }[] }).children.find((x) => x.dir === 'row')!;
    row.weights = row.weights!.map((w, i) => (i === 0 ? w * 1.3 : w));
    return c;
  };
  const blob = (c: ContentPack) => new Blob([JSON.stringify(c)], { type: 'application/json' });
  const layoutOf = (c: ContentPack | null) => normalizeLayout(presetFor(c, 'landscape').layout);

  it('ホストが文章ファイルを読むと、始まりのままの配置はファイルに合う（履歴 1 件・元に戻せる）。見本に戻しても同じ', async () => {
    const { host, guest } = await room();
    // ホストの続けての変更は 1 件にまとまるので、はじめの形はもう一人が当てておく
    guest.store.applyPreset(presetFor(DUMMY, 'landscape'));
    await sleep(20);
    const n = host.store.history.peek().length;
    await host.packs.loadFile(blob(wide()));
    await sleep(20);
    expect(guest.store.design.peek().layout).toEqual(layoutOf(wide()));
    expect(host.store.history.peek().length).toBe(n + 1);
    await host.packs.forget();
    await sleep(20);
    expect(guest.store.design.peek().layout).toEqual(layoutOf(DUMMY));
    await host.packs.loadFile(blob(wide()));
    await sleep(20);
    host.store.undo();
    await sleep(40);
    expect(guest.store.design.peek().layout).toEqual(layoutOf(DUMMY));
    // 元に戻したあとで共有しても、もう一度は替えない
    await host.followOnShare();
    expect(host.store.design.peek().layout).toEqual(layoutOf(DUMMY));
  });

  it('並べかえたあと・組み込みの配置の部屋・メンバーが読んだときは、配置を変えない', async () => {
    const { host, guest } = await room();
    const built = host.store.design.peek().layout;
    await host.packs.loadFile(blob(wide()));
    expect(host.store.design.peek().layout).toEqual(built);
    host.store.applyPreset(presetFor(wide(), 'landscape'));
    host.store.setTypeScale(0.95);
    const mine = host.store.design.peek().layout;
    await host.packs.forget();
    expect(host.store.design.peek().layout).toEqual(mine);
    host.store.applyPreset(presetFor(DUMMY, 'landscape'));
    await sleep(20);
    await guest.packs.loadFile(blob(wide()));
    await sleep(20);
    expect(host.store.design.peek().layout).toEqual(layoutOf(DUMMY));
  });

  it('開いたときからファイルを使っていたホストは、はじめて共有するときに、見本のままの配置をファイルに合わせる', async () => {
    p = await party(1);
    p.host.applyPreset(presetFor(DUMMY, 'landscape'));
    const saved = packStore();
    await saved.loadFile(blob(wide()));
    const host = createAppContext({ store: p.host, packs: saved, link: { roomId: p.roomId, firebase: null, key: null, mode: null }, cutout });
    ctxs.push(host);
    await sleep(20);
    expect(p.host.design.peek().layout).toEqual(layoutOf(DUMMY));
    await host.followOnShare();
    await sleep(20);
    expect(p.guests[0]!.design.peek().layout).toEqual(layoutOf(wide()));
  });

  it('配っている部屋で、ホストが別のファイルを読んでも共有は続き、見本に戻すと共有をやめる', async () => {
    const key = newKey();
    const { host } = await room(key);
    host.store.setSealed(await sealPack(REAL, key));
    await sleep(20);
    await host.packs.loadFile(blob(wide()));
    await sleep(60);
    expect(host.store.sealed.peek()).not.toBeNull();
    await host.packs.forget();
    await sleep(60);
    expect(host.store.sealed.peek()).toBeNull();
  });

  it('反映前と比べる: 押しているあいだ preview は null。プレビューが終われば比べるのも終わる', async () => {
    const { guest } = await room();
    const theme = { ...guest.store.design.peek().theme };
    guest.tryOut({ label: 't', patch: { theme }, apply: () => undefined });
    expect(guest.preview.value).not.toBeNull();
    guest.comparing.value = true;
    expect(guest.preview.value).toBeNull();
    guest.comparing.value = false;
    expect(guest.preview.value).not.toBeNull();
    guest.comparing.value = true;
    guest.stopTrying();
    expect(guest.comparing.value).toBe(false);
    guest.cvd.value = 'd';
    expect(guest.cvd.value).toBe('d');
  });

  it('ホストの「全員をこのタブに呼ぶ」: パソコンは〔開く〕つき、スマホは文だけ。全員に反映の合図が増える', async () => {
    const { host, guest } = await room();
    stops.push(watchRoomEvents(guest));
    await host.store.setMission('funiki');
    await sleep(30);
    const calls = guest.toastsX.value.filter((x) => x.text === 'ホストが「スタイル」を開いています');
    expect(calls.length).toBe(2);
    expect(calls.map((x) => [!!x.phoneOnly, x.action?.label])).toEqual(expect.arrayContaining([[true, undefined], [false, '開く']]));
    const before = sweepTick.peek();
    host.store.applyTheme(THEMES[2]!, THEMES[2]!.name);
    await sleep(30);
    expect(sweepTick.peek()).toBeGreaterThan(before);
  });

  it('ホストの「完成」の保存は、全員の画面で完成のお祝い。メンバーの同じ名前の保存は、ふつうの保存のお祝い', async () => {
    const { host, guest } = await room();
    stops.push(watchRoomEvents(guest));
    celebration.value = null;
    host.store.saveSnapshot(FINISH_NAME);
    await sleep(30);
    expect(celebration.peek()).toMatchObject({ kind: 'saved', text: '完成しました！' });
    celebration.value = null;
    guest.store.saveSnapshot(FINISH_NAME);
    await sleep(30);
    expect(celebration.peek()?.text).toBe('保存しました');
    celebration.value = null;
  });

  it('ホストの「決定」（meta.decided.title）で、全員の画面に 1 回だけお祝い', async () => {
    const { host, guest } = await room();
    stops.push(watchRoomEvents(guest));
    celebration.value = null;
    host.store.decide('title', 'katari');
    await sleep(30);
    expect(celebration.peek()).toMatchObject({ kind: 'decided', kicker: 'タイトルが決まりました！' });
    celebration.value = null;
    host.store.decide('title', 'katari');
    await sleep(30);
    expect(celebration.peek()).toBeNull();
  });

  it('決定の言い方は 1 つ: ホストに「…に決定しました」、メンバーには「…に変更しました」を出さない', async () => {
    const { host, guest } = await room();
    stops.push(watchRoomEvents(host), watchRoomEvents(guest));
    await sleep(20);
    host.store.setTitleVariant('katari');
    host.store.decide('title', 'katari');
    await sleep(1100);
    expect(host.toasts.value.some((t) => /^タイトルを「.+」に決定しました$/.test(t.text))).toBe(true);
    expect(host.toasts.value.some((t) => /変更しました$/.test(t.text))).toBe(false);
    expect(guest.toasts.value.some((t) => t.text.includes('に変更しました'))).toBe(false);
    host.store.decide('orientation', 'landscape');
    await sleep(60);
    expect(host.toasts.value.some((t) => t.text === '用紙の向きを「横」に決定しました')).toBe(true);
    expect(guest.toasts.value.some((t) => t.text === 'ホストが用紙の向きを「横」に決定しました')).toBe(true);
  });

  it('お知らせ: 席は 2 つ（ふつう・気をつける）。同じ席は入れかわる。時間で消える', async () => {
    const { guest } = await room();
    for (let i = 0; i < 6; i += 1) guest.toast({ text: `t${i}` });
    expect(guest.toasts.value.length).toBe(1);
    expect(guest.toasts.value[0]!.text).toBe('t5');
    guest.toast({ text: 'よい', tone: 'good' });
    expect(guest.toasts.value.map((t) => t.text)).toEqual(['よい']);
    guest.toast({ text: 'あぶない', tone: 'warn' });
    guest.toast({ text: 'あぶない2', tone: 'warn' });
    expect(guest.toasts.value.length).toBe(TOAST_CAP);
    expect(guest.toasts.value.map((t) => t.text).sort()).toEqual(['あぶない2', 'よい']);
    // 画面に出ていなくても消える（部品が数えないときの保険: ttl の 2 倍 + 1 秒）
    guest.toast({ text: 'short', ttl: 20 });
    await sleep(1150);
    expect(guest.toasts.value.some((t) => t.text === 'short')).toBe(false);
    const id = guest.toasts.value[0]!.id;
    guest.dismissToast(id);
    expect(guest.toasts.value.some((t) => t.id === id)).toBe(false);
  });

  it('お知らせ: 同じ key は id をそのまま、文だけ入れかわる', () => {
    const a = placeToast([], { id: 'a', text: 'きいが 文字の大きさを変えた', key: 'peer:k' });
    const b = placeToast(a.next, { id: 'b', text: 'きいが ならべかえた', key: 'peer:k' });
    expect(b.next.length).toBe(1);
    expect(b.id).toBe('a');
    expect(b.next[0]!.text).toBe('きいが ならべかえた');
    expect(b.removed).toEqual([]);
    const c = placeToast(b.next, { id: 'c', text: 'みつが ならべかえた', key: 'peer:m' });
    expect(c.id).toBe('c');
    expect(c.removed).toEqual(['a']);
    const d = placeToast(c.next, { id: 'd', text: 'はみ出した', tone: 'warn' });
    expect(d.next.map((x) => x.id)).toEqual(['c', 'd']);
    expect(seatOf({ tone: 'good' })).toBe('info');
  });

  it('お知らせ: 〔元に戻す〕つきの知らせは、ほかの人が変えても残り、自分が次に変えたら消える。押しても古いものは戻さない', async () => {
    const { host, guest, p } = await room();
    p.host.applyTheme(THEMES[1]!);
    await sleep(20);
    const top = p.host.history.peek()[0]!;
    let ran = 0;
    host.toast({ text: 'みんなに当てた', undoOf: top.id, action: { label: 'もどす', run: () => (ran += 1) } });
    expect(host.toasts.value.length).toBe(1);
    const run = host.toasts.value[0]!.action!.run;
    p.guests[0]!.applyTheme(THEMES[2]!);
    await sleep(30);
    expect(p.host.history.peek()[0]!.id).not.toBe(top.id);
    // 戻るのは自分の最後の変更なので、ほかの人の変更では消えず、押せる
    expect(p.host.undoTarget.peek()?.id).toBe(top.id);
    expect(host.toasts.value.length).toBe(1);
    run();
    expect(ran).toBe(1);
    // 自分が次に変えたら消える。覚えていたボタンを押しても、何も起きない
    p.host.setTypeScale(1.1);
    await sleep(30);
    expect(p.host.undoTarget.peek()?.id).not.toBe(top.id);
    expect(host.toasts.value.length).toBe(0);
    run();
    expect(ran).toBe(1);
    // もう自分の最後の変更でない履歴の知らせは、はじめから出さない
    host.toast({ text: 'みんなに当てた', undoOf: top.id });
    expect(host.toasts.value.length).toBe(0);
    void guest;
  });

  it('部屋の知らせ: 自分の小さい手直しは出ない。全員に反映したら〔元に戻す〕。ほかの人の変更は〔元に戻す〕なしで、だれかつき', async () => {
    const { host, guest, p } = await room();
    stops.push(watchRoomEvents(host), watchRoomEvents(guest));
    await sleep(20);
    // 自分の小さい手直し
    p.guests[0]!.setTypeScale(1.1);
    p.guests[0]!.patchTheme({ density: 0.9 });
    await sleep(30);
    expect(guest.toasts.value.length).toBe(0);
    // ほかの人（ホスト）には、だれがしたかつきで、〔もどす〕なし
    const peer = host.toastsX.value.find((t) => t.text.startsWith('人1さんが'));
    expect(peer).toBeTruthy();
    expect(peer!.action).toBeUndefined();
    expect(peer!.who?.name).toBe('人1');
    expect(host.toasts.value.length).toBe(1);
    // 自分がためして、みんなに当てた
    guest.tryOut({ label: 'スタイル', patch: { theme: THEMES[3]! }, apply: () => p.guests[0]!.applyTheme(THEMES[3]!) });
    guest.applyTrying();
    await sleep(30);
    const mineText = /^スタイルを.*変更しました$/;
    const mine = guest.toastsX.value.find((t) => mineText.test(t.text));
    expect(mine?.action?.label).toBe('元に戻す');
    expect(mine?.undoOf).toBe(p.guests[0]!.history.peek()[0]!.id);
    // ほかの人が次に変えたら、その知らせに入れかわる（知らせの席は 1 つ）
    p.host.setTitleVariant('katari');
    // ホストのタイトル・向きの変更は、決定にともなうものか少し待って見てから知らせる（決定なら、決定の言い方 1 つ）
    await sleep(1000);
    expect(guest.toasts.value.some((t) => mineText.test(t.text))).toBe(false);
    expect(guest.toasts.value.some((t) => t.text.startsWith('人0さんが'))).toBe(true);
  });

  it('みんなに当てたか: つまみ・大きさは小さい手直し、名前のあるものと、もどしたものは大きい', () => {
    const now = 100_000;
    expect(appliedToAll({ kind: 'theme', label: 'スタイルを調整' }, 0, now)).toBe(false);
    expect(appliedToAll({ kind: 'size', label: '文字サイズを変更' }, 0, now)).toBe(false);
    expect(appliedToAll({ kind: 'layout', label: 'ブロックを移動' }, 0, now)).toBe(false);
    expect(appliedToAll({ kind: 'theme', label: 'スタイルを「ミント」に変更' }, 0, now)).toBe(true);
    // 12/22 より前のルームの説明（「」の形は同じ）
    expect(appliedToAll({ kind: 'theme', label: 'ふんいきを「のれん」に変えた' }, 0, now)).toBe(true);
    expect(appliedToAll({ kind: 'restore', label: 'ファイルから復元' }, 0, now)).toBe(true);
    expect(appliedToAll({ kind: 'size', label: '文字サイズを変更' }, now - 1000, now)).toBe(true);
    expect(appliedToAll({ kind: 'size', label: '文字サイズを変更' }, now - 9000, now)).toBe(false);
  });

  it('ためす: step（前・次）は形を確かめて写す', async () => {
    const { guest } = await room();
    let n = 0;
    guest.tryOut({ label: 'a', patch: {}, apply: () => undefined, step: { next: () => (n += 1), at: '1/3' } });
    expect(guest.trying.value?.step?.at).toBe('1/3');
    expect(guest.trying.value?.step?.prev).toBeUndefined();
    guest.trying.value?.step?.next?.();
    expect(n).toBe(1);
    guest.tryOut({ label: 'b', patch: {}, apply: () => undefined, step: { prev: 'x' as unknown as () => void } });
    expect(guest.trying.value?.step).toBeUndefined();
  });

  it('ためす: 1 つだけ。当てると 1 回だけ apply して終わる', async () => {
    const { guest } = await room();
    let applied = 0;
    guest.tryOut({ label: 'a', patch: { titleVariant: 'ketsuron' }, apply: () => (applied += 100) });
    guest.tryOut({ label: 'b', patch: { titleVariant: 'katari' }, apply: () => (applied += 1) });
    expect(guest.trying.value?.label).toBe('b');
    expect(guest.preview.value).toEqual({ titleVariant: 'katari' });
    guest.applyTrying();
    guest.applyTrying();
    expect(applied).toBe(1);
    expect(guest.trying.value).toBeNull();
    guest.tryOut({ label: 'c', patch: {}, apply: () => undefined });
    guest.stopTrying();
    expect(guest.trying.value).toBeNull();
  });

  it('タブ: ホストが呼んでも勝手に切りかわらず、〔開く〕で開く。もう開いている人には出ない', async () => {
    const { host, guest, p } = await room();
    // 古い「集合」は「タイトル」と読む
    expect(guest.panel.value).toBe('daimoku');
    expect(host.panel.value).toBe('daimoku');
    guest.panel.value = 'funiki';
    await p.settle(20);
    expect(guest.tool.value).toBe('style');
    await p.host.setMission('narabe');
    await p.settle(20);
    // 作業中の画面は、そのまま
    expect(guest.panel.value).toBe('funiki');
    const call = guest.toasts.value.find((t) => t.action?.label === '開く');
    expect(call?.text).toBe('ホストが「レイアウト」を開いています');
    call!.action!.run();
    expect(guest.panel.value).toBe('narabe');
    // タブが変わったら、前のタブの道具は残らない
    expect(guest.tool.value).toBe('free');
    // もう開いているタブに呼ばれても、知らせない。ほかのタブにいれば、同じタブの呼び直しも届く
    guest.dismissToast(call!.id);
    await p.host.setMission('narabe', 0, { call: true });
    await p.settle(20);
    expect(guest.toasts.value.some((t) => t.action?.label === '開く')).toBe(false);
    guest.panel.value = 'sushi';
    await p.host.setMission('narabe', 0, { call: true });
    await p.settle(20);
    expect(guest.toasts.value.some((t) => t.action?.label === '開く')).toBe(true);
  });

  it('ためし中は、パネルが変わる・鍵がかかると終わる', async () => {
    const { guest, p } = await room();
    guest.tryOut({ label: 'x', patch: { titleVariant: 'katari' }, apply: () => undefined });
    guest.panel.value = 'funiki';
    expect(guest.trying.value).toBeNull();
    guest.tryOut({ label: 'x', patch: { titleVariant: 'katari' }, apply: () => undefined });
    p.host.setLocked(true);
    await p.settle(20);
    expect(p.guests[0]!.canEdit.value).toBe(false);
    expect(guest.trying.value).toBeNull();
  });

  it('ことばでたのむ: 指さしたものを添えて出し、指さしを消す', async () => {
    const { guest, p } = await room();
    guest.askAbout.value = { part: 'heading', label: '見出し について' };
    const id = guest.ask('もっと太く', 'theme');
    expect(id).toBeTruthy();
    expect(guest.askAbout.value).toBeNull();
    await p.settle(20);
    const req = p.host.requests.value.find((r) => r.id === id);
    expect(req?.about?.part).toBe('heading');
    expect(req?.text).toBe('もっと太く');
  });

  it('配られた内容包: 鍵があれば開いて使い、配るのをやめると前の文字にもどる', async () => {
    const key = newKey();
    const { guest, p } = await room(key);
    await guest.packs.init();
    expect(guest.packs.source.value).toBe('dummy');
    p.host.setSealed(await sealPack(REAL, key));
    await p.settle(60);
    await sleep(60);
    expect(guest.packs.source.value).toBe('shared');
    expect(guest.packs.pack.value.blocks.title.variants[0]!.h1[0]).toBe('ほんもの');
    expect(guest.shared.value.state).toBe('using');
    p.host.setSealed(null);
    await p.settle(60);
    await sleep(60);
    expect(guest.packs.source.value).toBe('dummy');
    expect(guest.shared.value.state).toBe('none');
  });

  it('配られた内容包: 鍵のないリンクでは開けない（そう言う）', async () => {
    const { guest, p } = await room(null);
    p.host.setSealed(await sealPack(REAL, newKey()));
    await p.settle(60);
    await sleep(60);
    expect(guest.packs.source.value).toBe('dummy');
    expect(guest.shared.value.state).toBe('cannot');
  });
});

import { phoneLayout } from './boot.ts';
describe('スマホの部屋にするか（結合で見つかったこと: スマホを横にするとパソコンの部屋になり、撮っている写真の画面が消えた）', () => {
  it('スマホは、横にしても（幅が広くなっても）スマホの部屋', () => {
    expect(phoneLayout({ device: 'phone', cam: false, touchFirst: true, width: 390 })).toBe(true);
    expect(phoneLayout({ device: 'phone', cam: false, touchFirst: true, width: 844 })).toBe(true);
  });
  it('タブレット（指だけ・広い）は、細くしてもパソコンの部屋', () => {
    expect(phoneLayout({ device: 'pc', cam: false, touchFirst: true, width: 700 })).toBe(false);
  });
  it('パソコンは、窓をとても細くしたときだけスマホの形。m=cam はいつもスマホの形', () => {
    expect(phoneLayout({ device: 'pc', cam: false, touchFirst: false, width: 1280 })).toBe(false);
    expect(phoneLayout({ device: 'pc', cam: false, touchFirst: false, width: 390 })).toBe(true);
    expect(phoneLayout({ device: 'pc', cam: true, touchFirst: false, width: 1280 })).toBe(true);
  });
});
