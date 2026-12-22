import { signal } from '@preact/signals';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppContext, TryState } from '../../contracts/app.ts';
import type { PosterMetrics } from '../../contracts/poster.ts';
import { THEMES } from '../../presets/themes.ts';
import { party } from '../../store/testkit.ts';
import type { Party } from '../../store/testkit.ts';
import { guideFor } from './index.ts';
import type { KeyValue } from './local.ts';

function memoryKV(): KeyValue {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

const PACK = { kind: 'dummy', blocks: { title: { variants: [{ id: 'toi', label: '問いかけ' }, { id: 'ketsuron', label: '結論' }, { id: 'katari', label: '語り' }] } } };

function fakeCtx(store: Party['host']) {
  return {
    store,
    packs: { source: signal('dummy'), pack: signal(PACK) },
    link: { roomId: store.roomId, firebase: null, key: null, mode: null },
    metrics: signal<PosterMetrics | null>(null),
    trying: signal<TryState | null>(null),
    distance: signal('fit'),
    tool: signal('view'),
    pickedPart: signal(null),
    panel: signal('lobby'),
    appliedAt: { current: 0 },
  } as unknown as AppContext & {
    trying: ReturnType<typeof signal<TryState | null>>;
    distance: ReturnType<typeof signal<string>>;
    tool: ReturnType<typeof signal<string>>;
    panel: ReturnType<typeof signal<string>>;
    appliedAt: { current: number };
  };
}

const tryTitle = (id: string): TryState => ({ label: id, patch: { titleVariant: id as 'toi' }, apply: () => undefined });

let parties: Party[] = [];
afterEach(() => {
  for (const p of parties) p.destroy();
  parties = [];
});
async function room(guests: number) {
  const p = await party(guests);
  parties.push(p);
  return p;
}

describe('guideFor / useGuide の中身', () => {
  it('同じ ctx には同じもの', async () => {
    const p = await room(0);
    const ctx = fakeCtx(p.host);
    expect(guideFor(ctx, { session: memoryKV(), local: memoryKV() })).toBe(guideFor(ctx));
  });

  it('ステップが変われば行が変わる。全員の画面で同じ時に付く', async () => {
    const p = await room(1);
    const host = guideFor(fakeCtx(p.host), { session: memoryKV(), local: memoryKV() });
    const guest = guideFor(fakeCtx(p.guests[0]!), { session: memoryKV(), local: memoryKV() });
    expect(host.step.value.id).toBe('lobby');
    expect(guest.now.value?.id).toBe('wait');
    await p.host.setMission('daimoku');
    await p.settle();
    expect(guest.step.value.name).toBe('タイトル');
    expect(guest.tasks.value.map((t) => t.id)).toEqual(['compare', 'vote', 'decide']);
    expect(guest.guideNow.value).toBe('title-cards');
    p.guests[0]!.vote('title', 'katari');
    await p.settle();
    expect(guest.tasks.value.map((t) => t.state)).toEqual(['done', 'done', 'now']);
    // ホストの画面の人数も同じ時に変わる
    expect(host.tasks.value[1]!.sub).toBe('1/2人が投票済み');
  });

  it('プレビューを見はって、見たタイトル案を自動で印にする（画面の側が呼び忘れても止まらない）', async () => {
    const p = await room(0);
    await p.host.setMission('daimoku');
    const ctx = fakeCtx(p.host);
    const g = guideFor(ctx, { session: memoryKV(), local: memoryKV() });
    const release = g.retain();
    expect(g.tasks.value[0]!.sub).toBe('選ぶと、ポスターで確認できます');
    ctx.trying.value = tryTitle('ketsuron');
    // 1 つでもプレビューしたら ✓（「あと1つ」は出さない。R の 11）
    expect(g.tasks.value[0]!.state).toBe('done');
    expect(g.tasks.value[0]!.sub).toBeUndefined();
    // プレビューの帯のヒント
    expect(g.hint.value?.id).toBe('preview');
    ctx.trying.value = tryTitle('katari');
    expect(g.tasks.value[0]!.state).toBe('done');
    release();
    // 止めたあとは拾わない
    ctx.trying.value = null;
    ctx.distance.value = '3m';
    expect(g.local.distanceUsed.value).toBe(false);
  });

  it('見はりは何人が retain しても 1 つ。最後の 1 人が離すと止まる', async () => {
    const p = await room(0);
    const ctx = fakeCtx(p.host);
    const g = guideFor(ctx, { session: memoryKV(), local: memoryKV() });
    const a = g.retain();
    const b = g.retain();
    ctx.trying.value = { label: 's', patch: { theme: THEMES[1]! }, apply: () => undefined };
    expect(g.local.themePreviews.value).toBe(1); // 2 回数えない
    a();
    a(); // 2 度離しても数を狂わせない
    ctx.trying.value = { label: 's2', patch: { theme: THEMES[2]! }, apply: () => undefined };
    expect(g.local.themePreviews.value).toBe(2);
    b();
    ctx.trying.value = { label: 's3', patch: { theme: THEMES[3]! }, apply: () => undefined };
    expect(g.local.themePreviews.value).toBe(2);
  });

  it('離れて見る・部分ごとの調整を拾う。ヒントは 1 回だけ', async () => {
    const p = await room(0);
    const ctx = fakeCtx(p.host);
    const g = guideFor(ctx, { session: memoryKV(), local: memoryKV() });
    const release = g.retain();
    ctx.distance.value = '3m';
    expect(g.local.distanceUsed.value).toBe(true);
    // 「離れて見る」のヒントは出さない（下の帯が同じことを言う。P2 のたのみ）
    expect(g.hint.value).toBeNull();
    g.event('action');
    expect(g.hint.value).toBeNull();
    ctx.distance.value = 'fit';
    ctx.distance.value = '1.5m';
    expect(g.hint.value).toBeNull();
    ctx.tool.value = 'style';
    expect(g.local.partsOpened.value).toBe(true);
    expect(g.hint.value?.target).toBe('poster');
    g.event('close');
    expect(g.hint.value).toBeNull();
    release();
  });

  it('自分が全員に反映したら「元に戻す」のヒント。ほかの人の反映・前からある記録では出さない', async () => {
    const p = await room(1);
    p.guests[0]!.applyTheme(THEMES[4]!);
    await p.settle();
    const ctx = fakeCtx(p.host);
    const g = guideFor(ctx, { session: memoryKV(), local: memoryKV() });
    const release = g.retain();
    expect(g.hint.value).toBeNull();
    p.guests[0]!.applyTheme(THEMES[5]!);
    await p.settle();
    expect(g.hint.value).toBeNull();
    ctx.appliedAt.current = Date.now();
    p.host.applyTheme(THEMES[6]!);
    await p.settle();
    expect(g.hint.value?.id).toBe('undo');
    release();
  });

  it('スタイルのパネルで♡のヒント、イラストのパネルでレーンにあればレーンのヒント', async () => {
    const p = await room(0);
    const ctx = fakeCtx(p.host);
    const g = guideFor(ctx, { session: memoryKV(), local: memoryKV() });
    const release = g.retain();
    ctx.panel.value = 'funiki';
    expect(g.hint.value?.id).toBe('like');
    g.event('action');
    ctx.panel.value = 'sushi';
    expect(g.hint.value).toBeNull(); // まだレーンが空
    release();
  });

  it('読みこみ直し: 見たヒントは localStorage にあるので、もう出ない', async () => {
    const p = await room(0);
    const local = memoryKV();
    const ctxA = fakeCtx(p.host);
    const a = guideFor(ctxA, { session: memoryKV(), local });
    const ra = a.retain();
    ctxA.panel.value = 'funiki';
    expect(a.hint.value?.id).toBe('like');
    ra();
    const ctxB = fakeCtx(p.host);
    const b = guideFor(ctxB, { session: memoryKV(), local });
    const rb = b.retain();
    ctxB.panel.value = 'funiki';
    expect(b.hint.value).toBeNull();
    rb();
  });
});
