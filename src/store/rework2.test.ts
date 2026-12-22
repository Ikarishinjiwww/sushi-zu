/**
 * 作り直し 2（12/22 夜）の店の口: ブロックごとの大きさ・だれがどのタブ・作業の前の自動保存。
 */
import { describe, expect, it } from 'vitest';
import { normalizeBlockScale } from '../contracts/design.ts';
import { party } from './testkit.ts';

describe('normalizeBlockScale', () => {
  it('範囲・5% きざみ・1 と kekka と知らない id と数でないものを落とす', () => {
    expect(normalizeBlockScale({ houhou: 1.27, toi: 3, title: 0.1, kekka: 1.2, nope: 1.2, refs: 1, shaji: 'x' })).toEqual({ houhou: 1.25, toi: 1.6, title: 0.7 });
    expect(normalizeBlockScale({})).toBeUndefined();
    expect(normalizeBlockScale(null)).toBeUndefined();
  });
});

describe('setBlockScale・setPresence', () => {
  it('引いているあいだは履歴なし、離したら 1 件。同じブロックを続けたら 1 件、元に戻す 1 回で消える', async () => {
    const p = await party(1);
    const [h, g] = p.all;
    const n0 = h.history.value.length;
    h.setBlockScale('houhou', 1.1, { transient: true });
    h.setBlockScale('houhou', 1.2, { transient: true });
    await p.settle(150);
    expect(h.history.value.length).toBe(n0);
    h.setBlockScale('houhou', 1.2);
    h.setBlockScale('houhou', 1.3);
    await p.settle();
    expect(g.design.value.blockScale).toEqual({ houhou: 1.3 });
    expect(h.history.value.length).toBe(n0 + 1);
    expect(h.history.value[0].label).toBe('「方法」の大きさを変更');
    h.setBlockScale('toi', 0.8, { label: 'といかけ' });
    await p.settle();
    expect(h.history.value[0].label).toBe('「といかけ」の大きさを変更');
    expect(h.undo()).toBe(true);
    await p.settle(30);
    expect(g.design.value.blockScale).toEqual({ houhou: 1.3 });
    expect(h.undo()).toBe(true);
    await p.settle(30);
    expect(g.design.value.blockScale).toBeUndefined();
    h.setBlockScale('kekka', 1.3);
    await p.settle();
    expect(g.design.value.blockScale).toBeUndefined();
    for (const s of p.all) expect(s.lastError.value).toBeNull();
    p.destroy();
  });

  it('タブが全員に届く。自分も入る。読みこみ直しの書き直しでも残る', async () => {
    const p = await party(1);
    const [h, g] = p.all;
    g.setPresence({ tab: 'funiki' });
    g.setPresence({ tab: 'sushi' });
    await p.settle(400);
    expect(h.presence.value[g.uid]).toEqual({ tab: 'sushi' });
    expect(g.presence.value[g.uid]).toEqual({ tab: 'sushi' });
    expect(h.presence.value[h.uid]).toEqual({});
    g.updateProfile({ name: 'あたらしい' });
    await p.settle(50);
    expect(h.presence.value[g.uid]).toEqual({ tab: 'sushi' });
    p.destroy();
  });
});

describe('setPresence: 入る前・続けて呼んだとき', () => {
  it('入る前に呼んだタブは、入ったときに書く。続けて呼んだら、最後の 1 つが必ず届く。自分の行はすぐ変わる', async () => {
    const p = await party(1, { join: false });
    const [h, g] = p.all;
    await h.join({ name: 'あお', avatar: 'maguro', device: 'pc' });
    g.setPresence({ tab: 'narabe' });
    await g.join({ name: 'き', avatar: 'tamago', device: 'pc' });
    await p.settle(50);
    expect(h.presence.value[g.uid]).toEqual({ tab: 'narabe' });
    for (const t of ['funiki', 'sushi', 'shiage', 'daimoku'] as const) g.setPresence({ tab: t });
    expect(g.presence.value[g.uid]).toEqual({ tab: 'daimoku' });
    await p.settle(450);
    expect(h.presence.value[g.uid]).toEqual({ tab: 'daimoku' });
    p.destroy();
  });
});

describe('作業の前の自動保存', () => {
  it('いちばん新しい履歴が 30 分より前なら、入ったときに 1 つだけ保存する', async () => {
    const p = await party(2, { join: false });
    const [h, a, b] = p.all;
    await h.join({ name: 'あお', avatar: 'maguro', device: 'pc' });
    h.setTypeScale(0.95);
    await p.settle();
    const hid = h.history.value[0].id;
    p.hub.poke(p.roomId, `history/${hid}/at`, Date.now() - 40 * 60_000);
    await p.settle();
    await Promise.all([a.join({ name: 'き', avatar: 'tamago', device: 'pc' }), b.join({ name: 'く', avatar: 'ikura', device: 'pc' })]);
    await new Promise((r) => setTimeout(r, 4500));
    const saved = h.snapshots.value.filter((s) => s.auto && / 作業の前$/.test(s.name));
    expect(saved.length).toBe(1);
    p.destroy();
  }, 10000);
});

describe('「やること」の印（jobs）', () => {
  it('店が自分で付ける。最初の人のまま変えない。履歴に入らない。丸ごと戻しても残る', async () => {
    const { THEMES } = await import('../presets/themes.ts');
    const { tinyImages } = await import('./testkit.ts');
    const p = await party(1);
    const [h, g] = p.all;
    const n0 = h.history.value.length;
    g.markJob('check');
    await p.settle();
    expect(h.design.value.jobs).toEqual({ check: g.uid });
    expect(h.history.value.length).toBe(n0);
    h.markJob('check');
    await p.settle();
    expect(g.design.value.jobs?.check).toBe(g.uid);
    h.applyTheme(THEMES.find((t) => t.id === 'mint')!);
    g.setBlockScale('toi', 1.2);
    await p.settle();
    expect(g.design.value.jobs).toMatchObject({ style: h.uid, layout: g.uid, check: g.uid });
    const a = await h.addAsset({ kind: 'drawing', label: 'え', mock: false }, tinyImages());
    const st = await h.addAsset({ kind: 'drawing', label: 'まる', mock: false, reqId: 'stamp:circle' }, tinyImages());
    await p.settle();
    g.addSticker({ assetId: st, anchor: 'page', x: 10, y: 10, w: 300 });
    await p.settle();
    expect(h.design.value.jobs?.stamp).toBe(g.uid);
    expect(h.design.value.jobs?.art).toBeUndefined();
    h.addSticker({ assetId: a, anchor: 'page', x: 10, y: 10, w: 300 });
    await p.settle();
    expect(g.design.value.jobs?.art).toBe(h.uid);
    const sid = h.saveSnapshot('まえ');
    await p.settle();
    h.restoreSnapshot(sid);
    await p.settle(30);
    expect(Object.keys(g.design.value.jobs ?? {}).sort()).toEqual(['art', 'check', 'layout', 'stamp', 'style']);
    for (const s of p.all) expect(s.lastError.value).toBeNull();
    p.destroy();
  });
});

describe('たのみごとの新しい欄（auto・about.block・配置の案・why・advice）', () => {
  it('店の読み取りで落とさない', async () => {
    const { readAbout, readOptions, isAiTarget } = await import('./sanitize.ts');
    expect(isAiTarget('auto')).toBe(true);
    expect(readAbout({ block: 'houhou' })).toEqual({ block: 'houhou' });
    expect(readAbout({ block: 'nope' })).toBeUndefined();
    const o = readOptions('r1', {
      say: 'はい',
      advice: true,
      cards: [
        { kind: 'arrange', label: '図を主役に', why: '図が小さい', layout: JSON.stringify({ id: 'root', dir: 'col', weights: [1], children: [{ block: 'title' }] }), blockScale: { toi: 1.27, kekka: 2 }, typeScale: 2 },
        { kind: 'arrange', label: '何もしない' },
        { kind: 'arrange', label: 'こわれた', layout: '{oops' },
      ],
    });
    expect(o?.advice).toBe(true);
    expect(o?.cards.length).toBe(1);
    const c = o!.cards[0] as Extract<NonNullable<typeof o>['cards'][number], { kind: 'arrange' }>;
    expect(c).toMatchObject({ kind: 'arrange', label: '図を主役に', why: '図が小さい', blockScale: { toi: 1.25 }, typeScale: 1.15 });
    expect(typeof c.layout).toBe('string');
  });
});
