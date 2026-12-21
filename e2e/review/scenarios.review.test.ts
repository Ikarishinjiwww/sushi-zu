/**
 * レビュー: 決まった順番で起こす同時操作（MemoryHub）。どれも「いま落ちる」ことを確かめるテスト。
 *   npx vitest run --config e2e/review/vitest.review.config.mjs e2e/review/scenarios.review.test.ts
 */
import { describe, expect, it } from 'vitest';
import { LocalAdapter, MemoryHub } from '../../src/store/adapters/local.ts';
import { defaultDesign, openRoom } from '../../src/store/room.ts';
import type { RoomStoreX } from '../../src/store/room.ts';
import { newRoomId } from '../../src/contracts/room.ts';
import { THEMES } from '../../src/presets/themes.ts';
import { LAYOUT_PRESETS } from '../../src/presets/layouts.ts';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function room(n: number, latency = 10) {
  const hub = new MemoryHub({ latency });
  const roomId = newRoomId();
  const adapters: LocalAdapter[] = [];
  const s: RoomStoreX[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = new LocalAdapter({ hub });
    adapters.push(a);
    s.push(openRoom({ adapter: a, roomId, uid: `u${i}`.padEnd(16, 'x'), create: i === 0 ? { design: defaultDesign() } : undefined }));
    await sleep(40);
  }
  for (let i = 0; i < n; i += 1) await s[i].join({ name: `p${i}`, avatar: (['maguro', 'ebi', 'tamago', 'ikura'] as const)[i], device: 'pc' });
  await sleep(60);
  return { hub, roomId, adapters, s, destroy: () => s.forEach((x) => x.destroy()) };
}

describe('review scenarios', () => {
  it('R-undo-stale: a client that was offline presses もどす and overwrites newer changes by others', async () => {
    const { hub, adapters, s, destroy } = await room(3);
    const [a, b, c] = s;
    const T = THEMES;
    a.applyTheme(T[1]); // E1 (before = しろくろ)
    await sleep(100);
    hub.setOnline(adapters[2], false); // c goes offline (e.g. phone wifi drops)
    await sleep(50);
    b.applyTheme(T[2]); // E2
    await sleep(11000 > 0 ? 50 : 0);
    a.applyTheme(T[3]); // E3 (a, but > E1 not merged? merged only if within 10s and newest by same uid — newest is b's)
    await sleep(100);
    expect(a.design.peek().theme.id).toBe(T[3].id);
    // c still thinks E1 is the newest and presses もどす
    expect(c.history.peek()[0]?.label).toContain(T[1].name);
    c.undo();
    await sleep(3500); // undo の確かめが時間切れになる
    hub.setOnline(adapters[2], true);
    await sleep(300);
    // 期待: もどすは「いちばん新しい変更」（T3）だけをもどすか、何もしない。
    // 実際: 古い E1 の「変える前」（しろくろ）が全員に書かれ、B と A の新しいふんいきが消える
    const now = a.design.peek().theme.id;
    console.log('after stale undo, theme =', now, '(group had', T[3].id, ')');
    destroy();
    expect(now).toBe(T[3].id);
  }, 20000);

  it('R-preset-vs-drag: someone applies a layout preset while another person is dragging a divider; the preset is silently lost', async () => {
    const { s, destroy } = await room(2);
    const [a, b] = s;
    const portrait = LAYOUT_PRESETS.find((p) => p.orientation === 'portrait')!;
    expect(a.lock('layout')).toBe(true);
    a.setLayout(a.design.peek().layout, { transient: true }); // start drag (no change)
    const land = LAYOUT_PRESETS.find((p) => p.orientation === 'landscape' && JSON.stringify(p.layout) !== JSON.stringify(a.design.peek().layout))!;
    a.setLayout(land.layout, { transient: true });
    await sleep(100);
    b.applyPreset(portrait); // B presses a たて card and みんなに当てる
    await sleep(100);
    a.setLayout(land.layout);
    a.unlock('layout');
    await sleep(200);
    const d = b.design.peek();
    console.log('orientation', d.orientation, 'layout == portrait preset?', JSON.stringify(d.layout) === JSON.stringify(portrait.layout));
    destroy();
    // 期待: B の「たて」がそのまま当たる（または B が「いまは動かし中」と止められる）
    expect(d.orientation === 'portrait' && JSON.stringify(d.layout) !== JSON.stringify(land.layout)).toBe(true);
  });

  it('R-undo-restore: もどす after a restore (or file import) deletes every picture placed since, and cannot itself be undone', async () => {
    const { s, destroy } = await room(2);
    const [a, b] = s;
    const { tinyImages } = await import('../../src/store/testkit.ts');
    const asset = await a.addAsset({ kind: 'upload', label: 'e', mock: false }, tinyImages());
    await sleep(60);
    const snap = a.saveSnapshot('はじめ');
    await sleep(60);
    a.applyTheme(THEMES[2]);
    await sleep(60);
    a.restoreSnapshot(snap); // 「はじめ」にもどした（履歴 1 つ）
    await sleep(80);
    // そのあと 10 分、B が絵を 5 枚置く（絵の操作は履歴に残らない）
    for (let i = 0; i < 5; i += 1) b.addSticker({ assetId: asset, anchor: 'poster', x: 100 * i, y: 100, w: 300 } as never);
    await sleep(80);
    expect(Object.keys(a.design.peek().stickers).length).toBe(5);
    const hint = a.history.peek()[0]?.label;
    a.undo(); // だれかが上の「もどす」を押す（ふんいきをもどすつもりで）
    await sleep(3500);
    const left = Object.keys(b.design.peek().stickers).length;
    const histAfter = b.history.peek().map((h) => h.label);
    console.log('undo hint was:', hint, '| stickers left:', left, '| history now:', histAfter);
    destroy();
    expect(left).toBe(5);
  }, 20000);

  it('R-same-uid-tabs: two tabs of the same person can both take the same lock', async () => {
    const hub = new MemoryHub({ latency: 10 });
    const roomId = newRoomId();
    const a = openRoom({ adapter: new LocalAdapter({ hub }), roomId, uid: 'samexxxxxxxxxxxx', create: { design: defaultDesign() } });
    await sleep(40);
    const b = openRoom({ adapter: new LocalAdapter({ hub }), roomId, uid: 'samexxxxxxxxxxxx' });
    await sleep(40);
    await a.join({ name: 'x', avatar: 'maguro', device: 'pc' });
    await b.join({ name: 'x', avatar: 'maguro', device: 'pc' });
    await sleep(50);
    const ga = a.lock('layout');
    await sleep(50);
    const gb = b.lock('layout');
    a.destroy();
    b.destroy();
    expect([ga, gb]).not.toEqual([true, true]);
  });
});
