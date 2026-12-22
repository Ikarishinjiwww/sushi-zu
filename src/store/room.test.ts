import { effect } from '@preact/signals';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ASSET_LIMITS } from '../contracts/assets.ts';
import { layoutLeaves, normalizeDesign } from '../contracts/design.ts';
import type { DesignState } from '../contracts/design.ts';
import { HISTORY_KEEP, LOCK_TTL_MS, newRoomId } from '../contracts/room.ts';
import { LAYOUT_PRESETS } from '../presets/layouts.ts';
import { THEMES } from '../presets/themes.ts';
import { LocalAdapter, MemoryHub } from './adapters/local.ts';
import { createAdapter, defaultDesign, openRoom } from './room.ts';
import type { RoomStoreX } from './room.ts';
import { CountingAdapter, party, sleep, tinyImages } from './testkit.ts';
import type { Party } from './testkit.ts';

const NOREN = THEMES.find((t) => t.id === 'cobalt')!;
const KAITEN = THEMES.find((t) => t.id === 'lemon')!;
const TATE = LAYOUT_PRESETS[1];

let parties: Party[] = [];
async function room(guests = 1, opts: { latency?: number; join?: boolean } = {}): Promise<Party> {
  const p = await party(guests, opts);
  parties.push(p);
  return p;
}
afterEach(() => {
  for (const p of parties) {
    for (const s of p.all) expect(s.lastError.value, `lastError of ${s.uid}`).toBeNull();
    p.destroy();
  }
  parties = [];
  vi.useRealTimers();
});

function sameDesign(stores: RoomStoreX[]): void {
  // 絵の id の並びまで同じ（手元の並びは、届いたデータベースの並びに合わせる）
  const first = JSON.stringify(stores[0].design.value);
  for (const s of stores.slice(1)) expect(JSON.stringify(s.design.value)).toBe(first);
}

/** signal が何回変わったか数える */
function countChanges<T>(sig: { value: T }): { n: number; stop: () => void } {
  const c = { n: -1, stop: () => undefined as void };
  c.stop = effect(() => {
    void sig.value;
    c.n += 1;
  });
  return c;
}

describe('opening a room', () => {
  it('the creator makes the room and becomes host; a guest sees it', async () => {
    const { host, guests, hub, roomId } = await room(1, { join: false });
    const [g] = guests;
    expect(host.phase.value).toBe('ready');
    expect(host.isHost.value).toBe(true);
    expect(g.phase.value).toBe('ready');
    expect(g.isHost.value).toBe(false);
    expect(host.meta.value?.mission).toBe('lobby');
    expect(g.design.value).toEqual(defaultDesign());
    expect(typeof hub.peek(roomId, 'design/layout')).toBe('string');
    expect(host.canEdit.value).toBe(false); // 入室前
    expect(host.me.value).toBeNull();
  });

  it('a room that does not exist is missing; create never overwrites an existing room', async () => {
    const hub = new MemoryHub();
    const roomId = newRoomId();
    const lost = openRoom({ adapter: new LocalAdapter({ hub }), roomId, uid: 'zzzzzzzzzzzzzzzz' });
    await sleep(5);
    expect(lost.phase.value).toBe('missing');
    const a = openRoom({ adapter: new LocalAdapter({ hub }), roomId, uid: 'aaaaaaaaaaaaaaaa', create: { design: defaultDesign() } });
    await sleep(5);
    expect(a.isHost.value).toBe(true);
    expect(lost.phase.value).toBe('ready'); // あとから作られた部屋に気づく
    const b = openRoom({
      adapter: new LocalAdapter({ hub }),
      roomId,
      uid: 'bbbbbbbbbbbbbbbb',
      create: { design: normalizeDesign({ ...defaultDesign(), orientation: 'portrait' }, defaultDesign()) },
    });
    await sleep(5);
    expect(b.isHost.value).toBe(false);
    expect(b.meta.value?.hostUid).toBe('aaaaaaaaaaaaaaaa');
    expect(b.design.value.orientation).toBe('landscape');
    for (const s of [lost, a, b]) s.destroy();
  });

  it('createAdapter picks local without firebase', () => {
    expect(createAdapter({ firebase: null })).toBeInstanceOf(LocalAdapter);
  });
});

describe('presence', () => {
  it('join / members in join order / leave', async () => {
    const { host, guests } = await room(2);
    expect(host.members.value.map((m) => m.name)).toEqual(['人0', '人1', '人2']);
    expect(guests[0].me.value?.name).toBe('人1');
    expect(guests[0].canEdit.value).toBe(true);
    guests[0].leave();
    await sleep(5);
    expect(host.members.value.map((m) => m.name)).toEqual(['人0', '人2']);
    expect(guests[0].canEdit.value).toBe(false);
    expect(guests[0].me.value).toBeNull();
  });

  it('names are cleaned and capped; bad avatars fall back', async () => {
    const { host } = await room(0, { join: false });
    await host.join({ name: '  とても長い長い名前です\n', avatar: 'pizza' as never, device: 'phone' });
    expect(host.me.value).toMatchObject({ name: 'とても長い長い名', avatar: 'maguro', device: 'phone' });
    host.updateProfile({ avatar: 'ebi', name: '' });
    await sleep(5);
    expect(host.members.value[0]).toMatchObject({ name: 'とても長い長い名', avatar: 'ebi' });
  });

  it('cursors: others only, throttled, stale ones dropped', async () => {
    const { host, guests, adapters, hub, roomId } = await room(1);
    const g = guests[0];
    const before = adapters[1].writes.length;
    for (let i = 0; i < 10; i += 1) g.moveCursor(100 + i, 200);
    await sleep(5);
    expect(host.cursors.value[g.uid]).toMatchObject({ x: 100, y: 200 });
    await sleep(120);
    expect(host.cursors.value[g.uid]).toMatchObject({ x: 109, y: 200 }); // 最後の値は必ず届く
    expect(adapters[1].writes.length - before).toBe(2);
    expect(g.cursors.value[g.uid]).toBeUndefined();
    hub.poke(roomId, `cursors/${g.uid}/at`, Date.now() - 11_000);
    await sleep(1100);
    expect(host.cursors.value[g.uid]).toBeUndefined();
    g.hideCursor();
    await sleep(5);
    expect(hub.peek(roomId, `cursors/${g.uid}`)).toBeNull();
    g.moveCursor(Number.NaN, 1);
  });

  it('dropping the connection removes member, cursor and locks; reconnect brings them back', async () => {
    const { host, guests, hub, roomId } = await room(1);
    const g = guests[0];
    g.moveCursor(5, 5);
    expect(g.lock('theme')).toBe(true);
    await sleep(5);
    expect(host.lockOwner('theme')).toBe(g.uid);
    hub.setOnline(adapterOf(g), false);
    await sleep(5);
    expect(g.status.value).toBe('offline');
    expect(host.members.value.map((m) => m.uid)).not.toContain(g.uid);
    expect(host.lockOwner('theme')).toBeNull();
    expect(hub.peek(roomId, `cursors/${g.uid}`)).toBeNull();
    hub.setOnline(adapterOf(g), true);
    await sleep(20);
    expect(g.status.value).toBe('online');
    expect(host.members.value.map((m) => m.uid)).toContain(g.uid);
    expect(host.lockOwner('theme')).toBe(g.uid); // だれも取っていなかったので、取り直す
    // 予約し直されている
    g.moveCursor(6, 6);
    await sleep(100);
    hub.setOnline(adapterOf(g), false);
    await sleep(5);
    expect(host.members.value.map((m) => m.uid)).not.toContain(g.uid);
    expect(hub.peek(roomId, `cursors/${g.uid}`)).toBeNull();
    expect(host.lockOwner('theme')).toBeNull();
    hub.setOnline(adapterOf(g), true);
    await sleep(20);
  });

  it('a lock taken by someone else while I was away is not stolen back', async () => {
    const { host, guests, hub } = await room(1);
    const g = guests[0];
    expect(g.lock('layout')).toBe(true);
    await sleep(5);
    hub.setOnline(adapterOf(g), false);
    await sleep(5);
    expect(host.lock('layout')).toBe(true);
    hub.setOnline(adapterOf(g), true);
    await sleep(30);
    expect(g.lockOwner('layout')).toBe(host.uid);
    expect(host.lockOwner('layout')).toBeNull();
    expect(host.locks.value.layout?.uid).toBe(host.uid);
  });

  it('my member entry comes back if another tab with my uid closes', async () => {
    const { host, hub, roomId } = await room(0);
    hub.poke(roomId, `members/${host.uid}`, null);
    await sleep(450);
    expect(host.members.value.map((m) => m.uid)).toContain(host.uid);
  });
});

const adapterMap = new WeakMap<RoomStoreX, CountingAdapter>();
function adapterOf(s: RoomStoreX): CountingAdapter {
  const p = parties.find((x) => x.all.includes(s))!;
  const a = adapterMap.get(s) ?? p.adapters[p.all.indexOf(s)];
  return a;
}

describe('design mutators reach everyone', () => {
  it('every mutator', async () => {
    const p = await room(2);
    const [a, b, c] = p.all;
    const asset = await a.addAsset({ kind: 'drawing', label: 'まぐろ', mock: false }, tinyImages());
    await p.settle();
    a.setTitleVariant('katari');
    b.applyPreset(TATE);
    c.setTypeScale(1.1);
    a.setFigureMaxScale(1.0);
    b.setFlag('anata', false);
    c.setFlag('participantNames', 'sushi');
    a.applyTheme(NOREN);
    b.patchTheme({ palette: { accent: '#d7263d' }, shape: { radius: 30 } });
    c.setSlot('participant:A', asset);
    const sid = a.addSticker({ assetId: asset, anchor: 'page', x: 100, y: 120, w: 300 });
    expect(sid).not.toBeNull();
    await p.settle();
    b.updateSticker(sid!, { x: 500, rot: 15 });
    c.raiseSticker(sid!);
    const sid2 = c.addSticker({ assetId: asset, anchor: 'toi', x: 1, y: 2, w: 100, layer: 'back' });
    await p.settle();
    const d = a.design.value;
    expect(d.titleVariant).toBe('katari');
    expect(d.orientation).toBe('portrait');
    expect(d.type.scale).toBe(1.1);
    expect(d.figure.maxScale).toBe(1.0);
    expect(d.flags).toEqual({ anata: false, participantNames: 'sushi' });
    expect(d.theme.id).toBe('custom');
    expect(d.theme.palette.accent).toBe('#d7263d');
    expect(d.theme.shape.radius).toBe(30);
    expect(d.slots['participant:A']).toBe(asset);
    expect(d.stickers[sid!]).toMatchObject({ x: 500, rot: 15, by: a.uid });
    expect(d.stickers[sid2!]).toMatchObject({ layer: 'back', anchor: 'toi' });
    sameDesign(p.all);
    c.removeSticker(sid2!);
    a.setSlot('participant:A', null);
    a.applyLook({ theme: KAITEN, typeScale: 0.9, figureMaxScale: 1.2 }, 'あかるく');
    await p.settle();
    expect(b.design.value.stickers[sid2!]).toBeUndefined();
    expect(b.design.value.slots).toEqual({});
    expect(b.design.value.theme.id).toBe('lemon');
    expect(b.design.value.type.scale).toBe(0.9);
    expect(b.history.value[0].label).toBe('スタイルを「あかるく」に変更');
    sameDesign(p.all);
    // データベースの形
    expect(typeof p.hub.peek(p.roomId, 'design/layout')).toBe('string');
    expect(p.hub.peek(p.roomId, `design/stickers/${sid}/assetId`)).toBe(asset);
    expect(normalizeDesign(p.hub.peek(p.roomId, 'design'), defaultDesign())).toEqual(a.design.value);
  });

  it('mutators update the local signal synchronously and echoes do not cause re-renders', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    const ca = countChanges(a.design);
    const cb = countChanges(b.design);
    a.applyTheme(NOREN);
    expect(a.design.value.theme.id).toBe('cobalt');
    expect(ca.n).toBe(1);
    await p.settle(20);
    expect(ca.n).toBe(1); // こだまで変わらない
    expect(cb.n).toBe(1);
    const layoutRef = a.design.value.layout;
    b.setTypeScale(0.95);
    await p.settle(20);
    expect(a.design.value.layout).toBe(layoutRef); // 変わっていない部分は同じ参照
    a.applyTheme(NOREN); // 同じもの: 何もしない
    a.setTypeScale(0.95);
    await p.settle(20);
    expect(ca.n).toBe(2);
    ca.stop();
    cb.stop();
  });

  it('applyPreset goes out as one atomic update (one change on the other side)', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    const cb = countChanges(b.design);
    const before = p.adapters[0].writes.length;
    a.applyPreset(TATE);
    await p.settle(20);
    expect(cb.n).toBe(1);
    const w = p.adapters[0].writes.slice(before);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatch(/^update {2}design\/figure,design\/layout,design\/orientation,design\/type,history\//);
    expect(b.design.value.orientation).toBe('portrait');
    cb.stop();
  });

  it('cannot edit before joining or when the room is locked (but votes, likes, requests still work)', async () => {
    const p = await room(1, { join: false });
    const [h, g] = p.all;
    g.applyTheme(NOREN);
    g.setTitleVariant('katari');
    expect(g.lock('theme')).toBe(false);
    expect(g.undo()).toBe(false);
    expect(g.addSticker({ assetId: 'x', anchor: 'page', x: 0, y: 0, w: 100 })).toBeNull();
    await p.settle();
    expect(h.design.value).toEqual(defaultDesign());
    await h.join({ name: 'ほすと', avatar: 'maguro', device: 'pc' });
    await g.join({ name: 'げすと', avatar: 'ebi', device: 'pc' });
    h.setLocked(true);
    await p.settle();
    expect(g.canEdit.value).toBe(false);
    expect(h.canEdit.value).toBe(true);
    g.applyTheme(NOREN);
    g.vote('title', 'katari');
    g.toggleLike('cobalt');
    const rid = g.request('もっとあかるく', 'theme');
    await p.settle();
    expect(h.design.value.theme.id).toBe('shirokuro');
    expect(h.votes.value.title[g.uid]).toBe('katari');
    expect(h.likes.value.cobalt).toEqual([g.uid]);
    expect(h.requests.value[0].id).toBe(rid);
    g.setLocked(false); // ホストでないので何もしない
    await p.settle();
    expect(g.canEdit.value).toBe(false);
  });
});

describe('dragging (transient)', () => {
  it('sends at most one write per 80ms with a guaranteed trailing write; a non-transient call flushes now', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    const base = a.design.value.layout;
    const variants = LAYOUT_PRESETS.map((x) => x.layout);
    const start = p.adapters[0].writes.length;
    for (let i = 0; i < 12; i += 1) a.setLayout(variants[i % 2] === base ? variants[1] : variants[i % 2], { transient: true });
    a.setLayout(variants[1], { transient: true });
    await p.settle(5);
    expect(p.adapters[0].writes.length - start).toBe(1);
    await sleep(100);
    expect(p.adapters[0].writes.length - start).toBe(2);
    expect(b.design.value.layout).toEqual(a.design.value.layout);
    // 間引き中にすぐ手を離す
    a.setLayout(variants[0], { transient: true });
    a.setLayout(variants[1], { transient: true });
    a.setLayout(variants[1]);
    await p.settle(5);
    expect(b.design.value.layout).toEqual(variants[1]);
    // ドラッグはまとめて 1 件（同じ人・同じ種類・10 秒以内）
    expect(a.history.value.length).toBe(1);
    expect(a.history.value[0].kind).toBe('layout');
  });

  it('A drags a sticker (lock held) while B applies a theme: both survive, no rubber-banding', async () => {
    const p = await room(1, { latency: 10 });
    const [a, b] = p.all;
    const asset = await a.addAsset({ kind: 'drawing', label: 'え', mock: false }, tinyImages());
    await p.settle();
    const sid = a.addSticker({ assetId: asset, anchor: 'page', x: 0, y: 0, w: 200 })!;
    await p.settle();
    expect(a.lock(sid)).toBe(true);
    const xs: number[] = [];
    const stop = effect(() => {
      const s = a.design.value.stickers[sid];
      if (s) xs.push(s.x);
    });
    for (let i = 1; i <= 20; i += 1) {
      a.updateSticker(sid, { x: i * 10 }, { transient: true });
      if (i === 5) b.applyTheme(NOREN);
      await sleep(7);
    }
    a.updateSticker(sid, { x: 1000 });
    a.unlock(sid);
    await p.settle(60);
    stop();
    // x は増えるだけ（外から来た古い値に引きもどされない）
    for (let i = 1; i < xs.length; i += 1) expect(xs[i]).toBeGreaterThanOrEqual(xs[i - 1]);
    for (const s of p.all) {
      expect(s.design.value.stickers[sid].x).toBe(1000);
      expect(s.design.value.theme.id).toBe('cobalt');
    }
    sameDesign(p.all);
  });

  it('while I hold the lock and drag, others’ writes to that item are ignored; after unlock they apply again', async () => {
    const p = await room(1, { latency: 5 });
    const [a, b] = p.all;
    expect(a.lock('theme')).toBe(true);
    a.patchTheme({ shape: { radius: 5 } }, { transient: true });
    await p.settle(30);
    b.applyTheme(KAITEN); // ロックを見ずに当ててしまった（画面のバグ）
    await p.settle(30);
    expect(a.design.value.theme.shape.radius).toBe(5);
    expect(a.design.value.theme.id).toBe('custom');
    a.unlock('theme');
    await p.settle(30);
    // 手放したあとは、データベースの値（最後に書かれたもの）にそろう
    sameDesign(p.all);
  });

  it('A removes an asset B is placing: the sticker does not come back', async () => {
    const p = await room(1, { latency: 5 });
    const [a, b] = p.all;
    const asset = await a.addAsset({ kind: 'upload', label: 'け', mock: false }, tinyImages());
    await p.settle();
    a.setSlot('group', asset);
    const sid = b.addSticker({ assetId: asset, anchor: 'page', x: 10, y: 10, w: 200 })!;
    await p.settle();
    expect(b.lock(sid)).toBe(true);
    b.updateSticker(sid, { x: 50 }, { transient: true });
    a.removeAsset(asset);
    await p.settle(20);
    b.updateSticker(sid, { x: 60 }, { transient: true });
    await sleep(100);
    b.updateSticker(sid, { x: 70 });
    b.unlock(sid);
    await p.settle(30);
    for (const s of p.all) {
      expect(s.design.value.stickers[sid]).toBeUndefined();
      expect(s.design.value.slots.group).toBeUndefined();
      expect(s.assets.value).toEqual([]);
    }
    expect(p.hub.peek(p.roomId, `design/stickers/${sid}`)).toBeNull();
    expect(p.hub.peek(p.roomId, `assetData/${asset}`)).toBeNull();
    expect(p.hub.peek(p.roomId, `assetOrig/${asset}`)).toBeNull();
  });
});

describe('locks', () => {
  it('one holder at a time; owner visible; released on unlock and leave', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    expect(a.lock('layout')).toBe(true);
    expect(a.lock('layout')).toBe(true);
    await p.settle();
    expect(b.lock('layout')).toBe(false);
    expect(b.lockOwner('layout')).toBe(a.uid);
    expect(a.lockOwner('layout')).toBeNull();
    expect(b.locks.value.layout.uid).toBe(a.uid);
    a.unlock('layout');
    await p.settle();
    expect(b.lock('layout')).toBe(true);
    await p.settle();
    b.leave();
    await p.settle();
    expect(a.lockOwner('layout')).toBeNull();
    expect(a.locks.value).toEqual({});
  });

  it('an expired lock is ignored', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    p.hub.poke(p.roomId, 'locks/theme', { uid: 'ghostghostghost1', at: Date.now() - LOCK_TTL_MS - 1000 });
    await p.settle();
    expect(a.locks.value.theme).toBeUndefined();
    expect(b.lock('theme')).toBe(true);
  });

  it('two members locking at the same instant: the smaller uid wins on both screens', async () => {
    const p = await room(2, { latency: 15 });
    const [, b, c] = p.all; // b.uid < c.uid
    const rb = b.lock('theme');
    const rc = c.lock('theme');
    expect(rb && rc).toBe(true); // その瞬間は、どちらも取れたと思う
    await p.settle(120);
    for (const s of p.all) expect(s.locks.value.theme?.uid).toBe(b.uid);
    expect(c.lockOwner('theme')).toBe(b.uid);
    expect(b.lockOwner('theme')).toBeNull();
    // 逆の順でも同じ
    b.unlock('theme');
    await p.settle(60);
    const rc2 = c.lock('theme');
    const rb2 = b.lock('theme');
    expect(rc2 && rb2).toBe(true);
    await p.settle(120);
    for (const s of p.all) expect(s.locks.value.theme?.uid).toBe(b.uid);
  });

  it('held locks are refreshed while held', async () => {
    const p = await room(0);
    const [a] = p.all;
    expect(a.lock('theme')).toBe(true);
    await p.settle();
    const at0 = (p.hub.peek(p.roomId, 'locks/theme') as { at: number }).at;
    await sleep(6200);
    const at1 = (p.hub.peek(p.roomId, 'locks/theme') as { at: number }).at;
    expect(at1).toBeGreaterThan(at0 + 4000);
  }, 10_000);
});

describe('history and undo', () => {
  it('big operations record history; undo restores and deletes the entry without making a new one', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    a.applyTheme(NOREN);
    a.setTitleVariant('ketsuron');
    await p.settle();
    b.applyPreset(TATE);
    await p.settle();
    expect(b.history.value.map((h) => h.kind)).toEqual(['layout', 'title', 'theme']);
    expect(b.history.value[2].label).toBe('スタイルを「コバルト」に変更');
    expect(b.undo()).toBe(true);
    expect(b.design.value.orientation).toBe('landscape'); // すぐに見える
    await p.settle(20);
    expect(a.design.value.orientation).toBe('landscape');
    expect(a.design.value.titleVariant).toBe('ketsuron');
    expect(a.history.value.map((h) => h.kind)).toEqual(['title', 'theme']);
    expect(a.undo()).toBe(true);
    await p.settle(20);
    expect(b.design.value.titleVariant).toBe('toi');
    expect(a.undo()).toBe(true);
    await p.settle(20);
    expect(b.design.value).toEqual(defaultDesign());
    expect(a.undo()).toBe(false);
    sameDesign(p.all);
  });

  it('undo only rolls back what that operation changed (stickers placed later by others stay)', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    const asset = await a.addAsset({ kind: 'drawing', label: 'え', mock: false }, tinyImages());
    await p.settle();
    a.applyTheme(NOREN);
    await p.settle();
    const sid = b.addSticker({ assetId: asset, anchor: 'page', x: 10, y: 10, w: 100 })!;
    await p.settle();
    a.undo();
    await p.settle(20);
    for (const s of p.all) {
      expect(s.design.value.theme.id).toBe('shirokuro');
      expect(s.design.value.stickers[sid]).toBeDefined();
    }
    // ならべ方の undo は、たて・よことならべ方だけ
    b.applyPreset(TATE);
    await p.settle();
    a.setTitleVariant('katari');
    await p.settle();
    a.undo(); // 題目だけもどる
    await p.settle(20);
    expect(b.design.value.titleVariant).toBe('toi');
    expect(b.design.value.orientation).toBe('portrait');
    b.undo(); // ならべ方がもどる（type も preset の前の 1 に）
    await p.settle(20);
    expect(a.design.value.orientation).toBe('landscape');
    expect(a.design.value.type.scale).toBe(1);
    expect(a.design.value.stickers[sid]).toBeDefined();
    // 保存からもどしたものの undo は、丸ごともどる
    const snap = a.saveSnapshot('まえ');
    await p.settle();
    b.removeSticker(sid);
    await p.settle();
    a.restoreSnapshot(snap);
    await p.settle();
    expect(b.design.value.stickers[sid]).toBeDefined();
    b.undo();
    await p.settle(20);
    expect(a.design.value.stickers[sid]).toBeUndefined();
    sameDesign(p.all);
  });

  it('history is trimmed to HISTORY_KEEP', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    for (let i = 0; i < HISTORY_KEEP + 5; i += 1) {
      (i % 2 ? a : b).applyTheme(i % 2 ? NOREN : KAITEN); // 人が交互なので、まとめられない
      await p.settle(2);
    }
    await p.settle();
    expect(a.history.value.length).toBe(HISTORY_KEEP);
    expect(Object.keys(p.hub.peek(p.roomId, 'history') as object).length).toBe(HISTORY_KEEP);
  });

  it('two members pressing undo together undo one step, not two', async () => {
    const p = await room(1, { latency: 20 });
    const [a, b] = p.all;
    a.applyTheme(NOREN);
    await p.settle(80);
    b.applyTheme(KAITEN);
    await p.settle(80);
    expect(b.history.value.length).toBe(2);
    expect(a.undo()).toBe(true);
    expect(b.undo()).toBe(true);
    await p.settle(200);
    for (const s of p.all) {
      expect(s.design.value.theme.id).toBe('cobalt');
      expect(s.history.value.length).toBe(1);
    }
    // 少しずれて押した（相手の「消した」がまだ届いていない）
    b.applyTheme(KAITEN);
    await p.settle(80);
    expect(a.undo()).toBe(true);
    await sleep(25);
    b.undo();
    await p.settle(200);
    for (const s of p.all) {
      expect(s.design.value.theme.id).toBe('cobalt');
      expect(s.history.value.length).toBe(1);
    }
    sameDesign(p.all);
  });

  it('changes made while an undo is being checked are not lost', async () => {
    const p = await room(1, { latency: 20 });
    const [a, b] = p.all;
    a.applyTheme(NOREN);
    await p.settle(80);
    a.undo();
    a.setTypeScale(0.9);
    await p.settle(200);
    for (const s of p.all) {
      expect(s.design.value.theme.id).toBe('shirokuro');
      expect(s.design.value.type.scale).toBe(0.9);
    }
    sameDesign([a, b]);
  });

  it('snapshots: save, restore (with history), remove; restore drops stickers whose asset is gone', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    const asset = await a.addAsset({ kind: 'drawing', label: 'え', mock: false }, tinyImages());
    await p.settle();
    const sid = a.addSticker({ assetId: asset, anchor: 'page', x: 0, y: 0, w: 100 })!;
    a.applyTheme(NOREN);
    const snap = a.saveSnapshot('のれん版');
    await p.settle();
    expect(b.snapshots.value[0]).toMatchObject({ id: snap, name: 'のれん版', by: a.uid });
    b.applyTheme(KAITEN);
    b.removeAsset(asset);
    await p.settle();
    b.restoreSnapshot(snap);
    await p.settle();
    expect(a.design.value.theme.id).toBe('cobalt');
    expect(a.design.value.stickers[sid]).toBeUndefined();
    expect(a.history.value[0]).toMatchObject({ kind: 'restore', label: '「のれん版」を復元' });
    a.removeSnapshot(snap);
    await p.settle();
    // のこるのは、もどす前に自動でのこした形だけ
    expect(b.snapshots.value.map((x) => [x.name, x.auto])).toEqual([['復元前のデザイン', true]]);
  });

  it('import / export round-trip; import drops missing assets and records history', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    a.applyTheme(NOREN);
    a.applyPreset(TATE);
    await p.settle();
    const file = JSON.parse(JSON.stringify(a.exportDesign()));
    expect(file).toMatchObject({ v: 1, app: 'sushi-studio' });
    b.applyTheme(KAITEN);
    await p.settle();
    const withGhost: DesignState = { ...file.design, stickers: { s1: { id: 's1', assetId: 'nope', anchor: 'page', x: 0, y: 0, w: 100, rot: 0, layer: 'front', z: 1, by: 'x' } }, slots: { group: 'nope' } };
    b.importDesign({ ...file, design: withGhost });
    await p.settle();
    expect(a.design.value.theme.id).toBe('cobalt');
    expect(a.design.value.orientation).toBe('portrait');
    expect(a.design.value.stickers).toEqual({});
    expect(a.design.value.slots).toEqual({});
    expect(a.history.value[0].kind).toBe('restore');
    b.importDesign('garbage');
    b.importDesign(null);
    await p.settle();
    expect(layoutLeaves(a.design.value.layout).length).toBe(11);
  });
});

describe('missions (host only)', () => {
  it('setMission saves an automatic snapshot of the previous mission and sets the timer', async () => {
    const p = await room(1);
    const [h, g] = p.all;
    await g.setMission('narabe');
    await p.settle();
    expect(h.meta.value?.mission).toBe('lobby');
    await h.setMission('daimoku');
    await p.settle();
    expect(g.meta.value?.mission).toBe('daimoku');
    expect(g.snapshots.value).toEqual([]); // あつまる の終わりは保存しない
    const ends = g.meta.value!.missionEndsAt;
    expect(Math.abs(ends - (Date.now() + 4 * 60_000))).toBeLessThan(2000);
    await h.setMission('narabe', 0);
    await p.settle();
    expect(g.meta.value?.missionEndsAt).toBe(0);
    expect(g.snapshots.value[0]).toMatchObject({ name: '「タイトル」の終わり', auto: true });
    h.addMinutes(3);
    await p.settle();
    expect(Math.abs(g.meta.value!.missionEndsAt - (Date.now() + 3 * 60_000))).toBeLessThan(2000);
    h.addMinutes(-10);
    await p.settle();
    expect(g.meta.value!.missionEndsAt).toBeLessThanOrEqual(Date.now() + 10);
    g.addMinutes(5);
    await p.settle();
    expect(g.meta.value!.missionEndsAt).toBeLessThanOrEqual(Date.now() + 10);
  });

  it('votes, clearVotes (host only), likes toggle', async () => {
    const p = await room(1);
    const [h, g] = p.all;
    g.vote('title', 'katari');
    h.vote('orientation', 'portrait');
    g.vote('title', 'nope' as never);
    await p.settle();
    expect(h.votes.value).toEqual({ title: { [g.uid]: 'katari' }, orientation: { [h.uid]: 'portrait' } });
    g.clearVotes('title');
    await p.settle();
    expect(h.votes.value.title[g.uid]).toBe('katari');
    h.clearVotes('title');
    g.vote('orientation', null);
    await p.settle();
    expect(g.votes.value.title).toEqual({});
    g.toggleLike('cobalt');
    h.toggleLike('cobalt');
    await p.settle();
    expect(h.likes.value.cobalt).toEqual([h.uid, g.uid].sort());
    g.toggleLike('cobalt');
    g.toggleLike('bad/key');
    await p.settle();
    expect(h.likes.value.cobalt).toEqual([h.uid]);
  });

  it('sealed pack and art style', async () => {
    const p = await room(1);
    const [h, g] = p.all;
    g.setSealed({ v: 1, iv: 'abc', data: 'def', at: 1 });
    await p.settle();
    expect(h.sealed.value).toBeNull();
    h.setSealed({ v: 1, iv: 'abc', data: 'def', at: 1 });
    await p.settle();
    expect(g.sealed.value).toEqual({ v: 1, iv: 'abc', data: 'def', at: 1 });
    const asset = await g.addAsset({ kind: 'drawing', label: 'え', mock: false }, tinyImages());
    await p.settle();
    g.setArtStyle({ label: '太い線の絵', promptEn: 'thick lines', anchorAssetId: asset });
    await p.settle();
    expect(h.artStyle.value).toMatchObject({ label: '太い線の絵', anchorAssetId: asset });
    h.removeAsset(asset);
    await p.settle();
    expect(h.artStyle.value?.anchorAssetId).toBeUndefined();
    expect(h.artStyle.value?.label).toBe('太い線の絵');
    h.setArtStyle(null);
    h.setSealed(null);
    await p.settle();
    expect(g.artStyle.value).toBeNull();
    expect(g.sealed.value).toBeNull();
  });

  it('art style: sampleId（タッチの棚の見本）は英小文字と数字 24 字以内だけ通し、決めた絵が消えても残る', async () => {
    const p = await room(1);
    const [h, g] = p.all;
    const asset = await g.addAsset({ kind: 'drawing', label: 'え', mock: false }, tinyImages());
    await p.settle();
    g.setArtStyle({ label: 'ねんど', promptEn: 'clay', sampleId: 'clay', anchorAssetId: asset });
    await p.settle();
    expect(h.artStyle.value).toMatchObject({ label: 'ねんど', sampleId: 'clay', anchorAssetId: asset });
    h.removeAsset(asset);
    await p.settle();
    expect(g.artStyle.value?.anchorAssetId).toBeUndefined();
    expect(g.artStyle.value?.sampleId).toBe('clay');
    for (const bad of ['Clay', '../x', 'a'.repeat(25), '', 'clay ', 'ねんど']) {
      g.setArtStyle({ label: 'x', promptEn: 'x', sampleId: bad });
      await p.settle();
      expect(h.artStyle.value?.label).toBe('x');
      expect(h.artStyle.value?.sampleId, bad).toBeUndefined();
    }
    g.setArtStyle({ label: 'y', promptEn: 'y', sampleId: 'a'.repeat(24) });
    await p.settle();
    expect(h.artStyle.value?.sampleId).toBe('a'.repeat(24));
    // 書きこみの形が古い（sampleId 無し）ままでも読める
    g.setArtStyle({ label: 'z', promptEn: 'z' });
    await p.settle();
    expect(h.artStyle.value).toMatchObject({ label: 'z' });
    expect(h.artStyle.value?.sampleId).toBeUndefined();
  });
});

describe('assets', () => {
  it('add, list (newest first), src signal from thumb to data, rename, remove', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    const id1 = await a.addAsset({ kind: 'drawing', label: 'まぐろ', mock: false }, tinyImages());
    await sleep(3);
    const id2 = await b.addAsset({ kind: 'request', label: 'のれんの絵がとても長い名前', mock: true, reqId: 'r1', lineArt: true }, tinyImages());
    await p.settle();
    expect(a.assets.value.find((x) => x.id === id2)?.lineArt).toBe(true);
    expect('lineArt' in a.assets.value.find((x) => x.id === id1)!).toBe(false);
    expect(p.hub.peek(p.roomId, `assets/${id1}/lineArt`)).toBeNull(); // true のときだけ書く
    p.hub.poke(p.roomId, `assets/${id1}/lineArt`, 'yes');
    await p.settle();
    expect('lineArt' in a.assets.value.find((x) => x.id === id1)!).toBe(false); // true 以外は落とす
    expect(a.assets.value.map((x) => x.id)).toEqual([id2, id1]);
    expect(a.assets.value[0]).toMatchObject({ label: 'のれんの絵がとても長い名', mock: true, reqId: 'r1', by: b.uid });
    const src = b.assetSrc(id1);
    expect(b.assetSrc(id1)).toBe(src);
    expect(src.value).toMatch(/^data:image\/png;base64,/);
    await p.settle();
    expect(src.value).toBe(tinyImages().screen.data);
    expect(b.assetSrc('unknown').value).toBeNull();
    const late = b.assetSrc('kZZZZZZZZZZZZZZZZZZZ');
    expect(late.value).toBeNull();
    // あとから届いた素材にも気づく
    p.hub.poke(p.roomId, 'assets/kZZZZZZZZZZZZZZZZZZZ', { thumb: tinyImages().thumb, label: 'あと', kind: 'upload', at: 1, w: 1, h: 1 });
    await p.settle();
    expect(late.value).toBe(tinyImages().thumb);
    a.renameAsset(id1, 'まぐろ2');
    await p.settle();
    expect(b.assets.value.find((x) => x.id === id1)?.label).toBe('まぐろ2');
    expect(await b.loadOrig(id1)).toBe(tinyImages().orig.data);
    expect(await b.loadOrig('nothere')).toBeNull();
    a.removeAsset(id1);
    await p.settle();
    expect(src.value).toBeNull();
    expect(b.assets.value.map((x) => x.id)).toEqual([id2, 'kZZZZZZZZZZZZZZZZZZZ']);
  });

  it('rejects images that are too big or not images, and too many assets, with Japanese messages', async () => {
    const p = await room(0);
    const [a] = p.all;
    const big = tinyImages();
    big.screen = { ...big.screen, data: `data:image/png;base64,${'A'.repeat(500_000)}` };
    await expect(a.addAsset({ kind: 'upload', label: 'x', mock: false }, big)).rejects.toThrow(/大きすぎます/);
    const side = tinyImages();
    side.orig = { ...side.orig, w: 5000 };
    await expect(a.addAsset({ kind: 'upload', label: 'x', mock: false }, side)).rejects.toThrow(/大きすぎます/);
    const jpeg = tinyImages();
    jpeg.screen = { ...jpeg.screen, mime: 'image/jpeg' as never };
    await expect(a.addAsset({ kind: 'upload', label: 'x', mock: false }, jpeg)).rejects.toThrow(/PNG/);
    await expect(a.addAsset({ kind: 'upload', label: 'x', mock: false }, null as never)).rejects.toThrow();
    for (let i = 0; i < ASSET_LIMITS.maxAssets; i += 1) {
      p.hub.poke(p.roomId, `assets/a${i}`, { thumb: tinyImages().thumb, label: 'x', kind: 'upload', at: i, w: 1, h: 1 });
    }
    await p.settle();
    expect(a.assets.value.length).toBe(ASSET_LIMITS.maxAssets);
    await expect(a.addAsset({ kind: 'upload', label: 'x', mock: false }, tinyImages())).rejects.toThrow(/80/);
  });
});

describe('requests', () => {
  it('request trims text, keeps newest 30 shown, updateRequest / publishOptions / helperAlive', async () => {
    const p = await room(1);
    const [h, g] = p.all;
    const id = g.request('  ' + 'あ'.repeat(100) + '  ', 'participant:A', { about: { part: 'heading' }, follow: { reqId: 'x', card: 1 } });
    const empty = g.request('', 'sticker');
    await p.settle();
    const r = h.requests.value.find((x) => x.id === id)!;
    expect(r.text).toBe('あ'.repeat(80));
    expect(r).toMatchObject({ status: 'queued', target: 'participant:A', about: { part: 'heading' }, follow: { reqId: 'x', card: 1 }, by: g.uid });
    expect(h.requests.value.find((x) => x.id === empty)?.text).toBe('');
    h.updateRequest(id, { status: 'working', note: 'よみとっている' });
    h.publishOptions({ reqId: id, say: '3つ描いてみた', at: 0, cards: [{ kind: 'theme', label: 'あかるい', tokens: { ...NOREN, palette: { ...NOREN.palette, ink: '#ffffff' } } }, { kind: 'choice', label: '', followText: 'x' } as never] });
    await p.settle();
    expect(g.requests.value.find((x) => x.id === id)?.status).toBe('working');
    const o = g.options.value[id];
    expect(o.cards).toHaveLength(1);
    // 読めない色の組み合わせは、今のふんいきの色にもどされる
    expect(o.cards[0].kind === 'theme' && o.cards[0].tokens.palette.ink).toBe('#000000');
    expect(o.cards[0].kind === 'theme' && o.cards[0].tokens.fonts.title).toBe(NOREN.fonts.title);
    expect(g.helperAlive.value).toBe(false);
    h.beatHelper(true);
    await p.settle();
    expect(g.helperAlive.value).toBe(true);
    p.hub.poke(p.roomId, 'meta/helperAliveAt', Date.now() - 31_000);
    await sleep(1100);
    expect(g.helperAlive.value).toBe(false);
    for (let i = 0; i < 35; i += 1) g.request(`r${i}`, 'theme');
    await p.settle();
    expect(h.requests.value.length).toBe(30);
    expect(h.requests.value[0].text).toBe('r34');
  });
});

describe('garbage from the database never breaks the store', () => {
  const huge = 'x'.repeat(1_000_000);
  const garbage: unknown[] = [null, 0, -1, 1e308, 'str', huge, true, [], [1, 2], { a: { b: { c: 1 } } }, { v: 'nope', x: [null, 'y'] }];

  it('at every branch', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    const asset = await a.addAsset({ kind: 'drawing', label: 'え', mock: false }, tinyImages());
    await p.settle();
    const paths = [
      'meta',
      'meta/mission',
      'meta/hostUid',
      'members',
      `members/${b.uid}`,
      'members/zzz',
      'cursors',
      'cursors/zzz',
      'locks',
      'locks/theme',
      'design',
      'design/layout',
      'design/theme',
      'design/theme/palette',
      'design/stickers',
      'design/stickers/q',
      'design/slots',
      'design/type',
      'design/flags',
      'design/orientation',
      'votes',
      'votes/title',
      'likes',
      'likes/x',
      'assets',
      `assets/${asset}`,
      'assets/zz',
      `assetData/${asset}`,
      'requests',
      'requests/q',
      'options',
      'options/q',
      'artStyle',
      'snapshots',
      'snapshots/q',
      'history',
      'history/q',
      'sealed',
    ];
    for (const path of paths) {
      for (const g of garbage) {
        p.hub.poke(p.roomId, path, g === null ? null : (JSON.parse(JSON.stringify(g)) as never));
        await sleep(0);
        for (const s of p.all) {
          const d = s.design.value;
          expect(layoutLeaves(d.layout).length).toBe(11);
          expect(Array.isArray(s.members.value)).toBe(true);
          expect(Array.isArray(s.assets.value)).toBe(true);
          expect(Array.isArray(s.history.value)).toBe(true);
          expect(typeof s.canEdit.value).toBe('boolean');
          s.assetSrc(asset).value;
          s.lockOwner('theme');
        }
      }
    }
    // こわれた後でも操作できる
    p.hub.poke(p.roomId, 'meta', { v: 1, hostUid: a.uid, mission: 'lobby', createdAt: 1, missionEndsAt: 0, helperAliveAt: 0, locked: false });
    await p.settle();
    a.applyTheme(NOREN);
    expect(b.undo()).toBeTypeOf('boolean');
    a.undo();
    await p.settle(20);
    const name = (p.hub.peek(p.roomId, `members`) as Record<string, { name: string }> | null) ?? {};
    void name;
    expect(normalizeDesign(p.hub.peek(p.roomId, 'design'), defaultDesign()).theme).toBeTruthy();
  }, 60_000);

  it('huge strings are capped', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    p.hub.poke(p.roomId, `members/${b.uid}/name`, 'な'.repeat(100_000));
    p.hub.poke(p.roomId, 'requests/r1', { text: 'あ'.repeat(10_000), by: 'x', at: 1, target: 'theme', status: 'queued' });
    p.hub.poke(p.roomId, 'design/theme/name', 'ふ'.repeat(10_000));
    await p.settle();
    expect(a.members.value.find((m) => m.uid === b.uid)?.name.length).toBeLessThanOrEqual(8);
    expect(a.requests.value[0].text.length).toBe(80);
    expect(a.design.value.theme.name.length).toBe(12);
  });
});

describe('three clients converge after many interleaved operations', () => {
  it('random operations with latency', async () => {
    const p = await room(2, { latency: 4 });
    const asset = await p.host.addAsset({ kind: 'drawing', label: 'え', mock: false }, tinyImages());
    await p.settle();
    let seed = 7;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    for (let step = 0; step < 150; step += 1) {
      const s = p.all[rnd(3)];
      const ids = Object.keys(s.design.value.stickers);
      switch (rnd(9)) {
        case 0:
          s.applyTheme(THEMES[rnd(THEMES.length)]);
          break;
        case 1:
          s.applyPreset(LAYOUT_PRESETS[rnd(2)]);
          break;
        case 2:
          s.addSticker({ assetId: asset, anchor: 'page', x: rnd(3000), y: rnd(2000), w: 100 + rnd(500) });
          break;
        case 3:
          if (ids.length) s.updateSticker(ids[rnd(ids.length)], { x: rnd(3000) }, { transient: rnd(2) === 0 });
          break;
        case 4:
          if (ids.length) s.removeSticker(ids[rnd(ids.length)]);
          break;
        case 5:
          s.patchTheme({ shape: { radius: rnd(40) } }, { transient: rnd(2) === 0 });
          break;
        case 6:
          s.undo();
          break;
        case 7:
          s.setTypeScale(0.85 + rnd(7) * 0.05);
          break;
        default:
          s.setSlot('group', rnd(2) ? asset : null);
      }
      if (rnd(4) === 0) await sleep(rnd(10));
    }
    await p.settle(300);
    sameDesign(p.all);
    expect(JSON.stringify(normalizeDesign(p.hub.peek(p.roomId, 'design'), defaultDesign()))).toBe(JSON.stringify(p.host.design.value));
  }, 20_000);
});

describe('destroy', () => {
  it('leaves no timers and no listeners behind', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'Date'] });
    const hub = new MemoryHub();
    const roomId = newRoomId();
    const adapter = new LocalAdapter({ hub });
    const s = openRoom({ adapter, roomId, uid: 'aaaaaaaaaaaaaaaa', create: { design: defaultDesign() } });
    await vi.advanceTimersByTimeAsync(10);
    await s.join({ name: 'a', avatar: 'maguro', device: 'pc' });
    s.moveCursor(1, 1);
    s.moveCursor(2, 2);
    s.lock('theme');
    s.patchTheme({ shape: { radius: 3 } }, { transient: true });
    s.patchTheme({ shape: { radius: 4 } }, { transient: true });
    s.applyTheme(NOREN);
    s.undo();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    s.destroy();
    expect(vi.getTimerCount()).toBe(0);
    expect(adapter.hubClient()).toBeNull();
    expect(hub.clients.size).toBe(0);
    expect(hub.peek(roomId, 'members')).toBeNull();
    expect(hub.peek(roomId, 'locks')).toBeNull();
    // destroy のあとの操作は何もしない
    s.applyTheme(KAITEN);
    s.moveCursor(5, 5);
    expect(s.lock('x')).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    s.destroy();
  });
});

describe('history for small edits, and coalescing', () => {
  /** よこ・3だんの、まんなかの段の幅の比だけを変えたもの（境目をドラッグしたときの形） */
  function dividerAt(base: DesignState['layout'], left: number): DesignState['layout'] {
    const l = JSON.parse(JSON.stringify(base));
    l.children[1].weights = [left, 2380, 880];
    return l;
  }

  it('a divider drag (20 transient + 1 final) makes exactly one entry whose before is the pre-drag layout', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    const start = a.design.value.layout;
    expect(a.lock('layout')).toBe(true);
    for (let i = 1; i <= 20; i += 1) {
      a.setLayout(dividerAt(start, 880 + i * 10), { transient: true });
      if (i % 5 === 0) await sleep(30);
    }
    a.setLayout(dividerAt(start, 1100));
    a.unlock('layout');
    await p.settle(20);
    expect(b.history.value).toHaveLength(1);
    const h = b.history.value[0];
    expect(h).toMatchObject({ kind: 'layout', label: 'ブロックを移動', by: a.uid });
    expect(normalizeDesign(JSON.parse(h.before), defaultDesign()).layout).toEqual(start);
    expect(b.design.value.layout).toEqual(dividerAt(start, 1100));
    b.undo();
    await p.settle(20);
    expect(a.design.value.layout).toEqual(start);
    expect(a.history.value).toHaveLength(0);
  });

  it('a drag that ends where it started records nothing; a no-op call writes nothing', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    const start = a.design.value.layout;
    for (let i = 1; i <= 5; i += 1) a.setLayout(dividerAt(start, 900 + i * 20), { transient: true });
    a.setLayout(dividerAt(start, 880)); // もとの位置に戻して離す
    await p.settle(120);
    expect(b.history.value).toHaveLength(0);
    expect(b.design.value.layout).toEqual(start);
    expect(typeof p.hub.peek(p.roomId, 'design/layout') === 'string' && normalizeDesign(p.hub.peek(p.roomId, 'design'), defaultDesign()).layout).toEqual(start);
    const n = p.adapters[0].writes.length;
    a.setLayout(start);
    a.patchTheme({ shape: { radius: a.design.value.theme.shape.radius } });
    a.setTypeScale(a.design.value.type.scale);
    a.setFlag('anata', a.design.value.flags.anata);
    await p.settle();
    expect(p.adapters[0].writes.slice(n)).toEqual([]);
    // 同じ値までドラッグして戻したときは、データベースもすでに同じなので、離したときに書かない
    a.patchTheme({ shape: { radius: 20 } }, { transient: true });
    await sleep(100);
    a.patchTheme({ shape: { radius: 14 } }, { transient: true });
    await sleep(100);
    a.patchTheme({ shape: { radius: 14 } });
    await p.settle();
    expect(b.history.value).toHaveLength(0);
    expect(b.design.value.theme.id).toBe('shirokuro'); // 元にもどしただけなら 'custom' にならない
  });

  it('five theme knobs within 10 s → one entry; undo returns to before the first', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    const before = a.design.value.theme;
    for (let i = 0; i < 5; i += 1) {
      a.patchTheme({ shape: { radius: 2 + i * 7 } });
      await sleep(5);
    }
    a.patchTheme({ heading: 'band' });
    await p.settle();
    expect(b.history.value).toHaveLength(1);
    expect(b.history.value[0]).toMatchObject({ kind: 'theme', label: 'スタイルを調整' });
    expect(b.design.value.theme.shape.radius).toBe(30);
    a.undo();
    await p.settle(20);
    expect(b.design.value.theme).toEqual(before);
    expect(b.history.value).toHaveLength(0);
  });

  // 第 3 段で変えた決まり: スタイル・色・フォントの「全員に反映」は、1 回ずつがはっきりした操作なので、10 秒以内に続けてもまとめない
  //（まとめると「元に戻す」1 回で 3 つとも戻り、1 つ前に戻れない。flows-look で見つかった）
  it('style / color / font applies by one person within 10 s are NOT coalesced: undo steps back one at a time', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    a.applyTheme(NOREN);
    a.applyTheme(KAITEN);
    a.applyLook({ theme: NOREN, typeScale: 0.9 }, 'しずか');
    await p.settle();
    expect(b.history.value).toHaveLength(3);
    expect(b.history.value[0].label).toBe('スタイルを「しずか」に変更');
    expect(b.design.value.type.scale).toBe(0.9);
    b.undo();
    await p.settle(20);
    expect(a.design.value.theme.id).toBe(KAITEN.id);
    expect(a.design.value.type.scale).toBe(1); // 足された欄もいっしょにもどる
    b.undo();
    await p.settle(20);
    expect(a.design.value.theme.id).toBe(NOREN.id);
    b.undo();
    await p.settle(20);
    expect(a.design.value.theme.id).toBe('shirokuro');
  });

  it('A then B editing the same kind within 10 s → two entries; another kind → its own entry', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    a.patchTheme({ shape: { radius: 3 } });
    await p.settle();
    b.patchTheme({ shape: { radius: 9 } });
    await p.settle();
    expect(a.history.value).toHaveLength(2);
    b.setTypeScale(0.9);
    b.setFigureMaxScale(1.0);
    await p.settle();
    expect(a.history.value.map((h) => h.kind)).toEqual(['size', 'theme', 'theme']);
    expect(a.history.value[0].label).toBe('図のサイズを変更');
    a.undo(); // 文字と図の大きさがいっしょにもどる
    await p.settle(20);
    expect(b.design.value.type.scale).toBe(1);
    expect(b.design.value.figure.maxScale).toBe(defaultDesign().figure.maxScale);
    expect(b.design.value.theme.shape.radius).toBe(9);
  });

  it('flags record with plain labels', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    a.setFlag('anata', false);
    await p.settle();
    expect(b.history.value[0]).toMatchObject({ kind: 'flag', label: 'シール欄を非表示に' });
    b.setFlag('participantNames', 'sushi');
    await p.settle();
    expect(a.history.value[0].label).toBe('協力者の呼び方をすしの名前に変更');
    a.undo();
    await p.settle(20);
    expect(b.design.value.flags).toEqual({ anata: false, participantNames: 'letter' });
  });

  it('the 10 s window, and restore never coalesces', async () => {
    const p = await room(0);
    const [a] = p.all;
    a.applyTheme(NOREN);
    await p.settle();
    const first = a.history.value[0].id;
    p.hub.poke(p.roomId, `history/${first}/at`, Date.now() - 11_000);
    await p.settle();
    a.applyTheme(KAITEN);
    await p.settle();
    expect(a.history.value).toHaveLength(2);
    const snap = a.saveSnapshot('x');
    await p.settle();
    a.setTypeScale(0.9);
    a.restoreSnapshot(snap);
    a.setTypeScale(0.95);
    a.restoreSnapshot(snap);
    await p.settle();
    expect(a.history.value.map((h) => h.kind)).toEqual(['restore', 'size', 'restore', 'size', 'theme', 'theme']);
  });

  it('undo of a layout drag does not touch stickers B added meanwhile', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    const asset = await b.addAsset({ kind: 'drawing', label: 'え', mock: false }, tinyImages());
    await p.settle();
    const start = a.design.value.layout;
    a.lock('layout');
    a.setLayout(dividerAt(start, 950), { transient: true });
    const sid = b.addSticker({ assetId: asset, anchor: 'toi', x: 5, y: 5, w: 100 })!;
    b.setSlot('group', asset);
    a.setLayout(dividerAt(start, 1000), { transient: true });
    await sleep(100);
    a.unlock('layout'); // 最後の呼び出しなしで手放しても、1 件だけ残る
    await p.settle(20);
    expect(b.history.value).toHaveLength(1);
    b.undo();
    await p.settle(20);
    for (const s of p.all) {
      expect(s.design.value.layout).toEqual(start);
      expect(s.design.value.stickers[sid]).toBeDefined();
      expect(s.design.value.slots.group).toBe(asset);
    }
  });
});

describe('lastError（結合で見つかったこと: 一度出ると消えなかった）', () => {
  it('書けなかったら lastError に出て、次に書けたら消える', async () => {
    const p = await room(1);
    const a = p.adapters[0]!;
    const realUpdate = a.update.bind(a);
    let failing = true;
    a.update = (path: string, patch: Record<string, unknown>) => (failing ? Promise.reject(new Error('net down')) : realUpdate(path, patch));
    p.host.setTypeScale(0.9);
    // 1 回やり直す（800ms）まで待つ
    await sleep(1100);
    expect(p.host.lastError.value).toMatch(/net down/);
    failing = false;
    p.host.setTypeScale(0.95);
    await p.settle(30);
    expect(p.host.lastError.value).toBeNull();
  });
});

// ───── 進行役の引きつぎ（S-2。rules/PROTOCOL.md §2–§3） ─────

const KEY = 'k'.repeat(16) + 'abcdefghijklmnop';

/**
 * 新しい決まりのまねをする adapter: secret/hostKey は読めない（Permission denied）。
 * meta/hostUid を変える update は、そのときサーバーにある claim と hostKey が同じときだけ通す（ちがえば何も書かずに PERMISSION_DENIED）。
 */
class NewRulesAdapter extends CountingAdapter {
  log: string[] = [];
  private readonly hubRef: MemoryHub;
  private readonly room: string;
  constructor(hubRef: MemoryHub, room: string) {
    super({ hub: hubRef });
    this.hubRef = hubRef;
    this.room = room;
  }
  get(path: string): Promise<unknown> {
    if (path.startsWith('secret')) return Promise.reject(new Error('Permission denied'));
    return super.get(path);
  }
  update(path: string, patch: Record<string, unknown>): Promise<void> {
    if (path === '' && 'meta/hostUid' in patch) {
      const claim = this.hubRef.peek(this.room, 'secret/claim');
      const key = this.hubRef.peek(this.room, 'secret/hostKey');
      if (typeof claim !== 'string' || claim !== key) {
        this.log.push('denied');
        const e = new Error('PERMISSION_DENIED: Permission denied') as Error & { code?: string };
        e.code = 'PERMISSION_DENIED';
        this.writes.push(`update ${path} ${Object.keys(patch).sort().join(',')} (denied)`);
        return Promise.reject(e);
      }
    }
    return super.update(path, patch);
  }
}

async function keyedRoom(opts: { hostKey?: string; newRules?: boolean } = {}) {
  const hub = new MemoryHub();
  const roomId = newRoomId();
  const ha = new CountingAdapter({ hub });
  const host = openRoom({ adapter: ha, roomId, uid: 'u0'.padEnd(16, 'x'), create: { design: defaultDesign(), ...(opts.hostKey ? { hostKey: opts.hostKey } : {}) } });
  await sleep(5);
  const ca = opts.newRules ? new NewRulesAdapter(hub, roomId) : new CountingAdapter({ hub });
  const claimer = openRoom({ adapter: ca, roomId, uid: 'u9'.padEnd(16, 'x') });
  await sleep(5);
  await host.join({ name: 'しん', avatar: 'maguro', device: 'pc' });
  await claimer.join({ name: 'えむ', avatar: 'ebi', device: 'pc' });
  await sleep(5);
  ca.writes.length = 0;
  ha.writes.length = 0;
  return { hub, roomId, host, claimer, ha, ca, destroy: () => [host, claimer].forEach((s) => s.destroy()) };
}

/** isHost の値を毎回記録する */
function watchHost(s: RoomStoreX): { seen: boolean[]; stop: () => void } {
  const seen: boolean[] = [];
  const stop = effect(() => {
    seen.push(s.isHost.value);
  });
  return { seen, stop };
}

describe('host hand-over (claimHost)', () => {
  it('creating with a hostKey writes secret/hostKey in the same update as meta (path, not the secret branch)', async () => {
    const hub = new MemoryHub();
    const roomId = newRoomId();
    const a = new CountingAdapter({ hub });
    const s = openRoom({ adapter: a, roomId, uid: 'u0'.padEnd(16, 'x'), create: { design: defaultDesign(), hostKey: KEY } });
    await sleep(5);
    expect(hub.peek(roomId, 'secret/hostKey')).toBe(KEY);
    const create = a.writes.filter((w) => w.includes('meta'));
    expect(create).toEqual(['update  design,meta,secret/hostKey']);
    expect(s.lastError.value).toBeNull();
    s.destroy();
    // 鍵の長さがおかしければ書かない（部屋は作る）
    const roomId2 = newRoomId();
    const b = new CountingAdapter({ hub });
    const s2 = openRoom({ adapter: b, roomId: roomId2, uid: 'u0'.padEnd(16, 'x'), create: { design: defaultDesign(), hostKey: 'short' } });
    await sleep(5);
    expect(s2.phase.value).toBe('ready');
    expect(hub.peek(roomId2, 'secret')).toBeNull();
    s2.destroy();
  });

  it('old rules (key readable): right key → host, claim removed; wrong key → false and nothing written', async () => {
    const r = await keyedRoom({ hostKey: KEY });
    const w = watchHost(r.claimer);
    expect(await r.claimer.claimHost('x'.repeat(32))).toBe(false);
    expect(r.ca.writes).toEqual([]);
    expect(w.seen.every((v) => v === false)).toBe(true);
    expect(await r.claimer.claimHost(KEY)).toBe(true);
    await sleep(5);
    expect(r.claimer.isHost.value).toBe(true);
    expect(r.host.isHost.value).toBe(false);
    expect(r.hub.peek(r.roomId, 'meta/hostUid')).toBe(r.claimer.uid);
    expect(r.hub.peek(r.roomId, 'secret/claim')).toBeNull();
    expect(r.hub.peek(r.roomId, 'secret/hostKey')).toBe(KEY);
    expect(r.ca.writes).toEqual(['set secret/claim', 'update  meta/hostUid,secret/claim']);
    for (const s of [r.host, r.claimer]) {
      expect(s.lastError.value).toBeNull();
      expect(s.status.value).toBe('online');
    }
    w.stop();
    r.destroy();
  });

  it('isHost does not turn true before step 3 has answered', async () => {
    const r = await keyedRoom({ hostKey: KEY });
    const order: string[] = [];
    const realUpdate = r.ca.update.bind(r.ca);
    r.ca.update = (path: string, patch: Record<string, unknown>) => {
      order.push(`update sent (isHost=${r.claimer.isHost.peek()})`);
      const p = realUpdate(path, patch);
      // 手元にはもう hostUid = 自分 が見えている（Firebase と同じく、先に手元に当たる）
      order.push(`applied locally (meta.hostUid is me=${r.claimer.meta.peek()?.hostUid === r.claimer.uid}, isHost=${r.claimer.isHost.peek()})`);
      return p.then(() => {
        order.push(`update answered (isHost=${r.claimer.isHost.peek()})`);
      });
    };
    const w = watchHost(r.claimer);
    const ok = await r.claimer.claimHost(KEY);
    order.push(`claimHost returned ${ok} (isHost=${r.claimer.isHost.peek()})`);
    expect(order).toEqual([
      'update sent (isHost=false)',
      'applied locally (meta.hostUid is me=true, isHost=false)',
      'update answered (isHost=false)',
      'claimHost returned true (isHost=true)',
    ]);
    expect(w.seen[0]).toBe(false);
    expect(w.seen.indexOf(true)).toBe(w.seen.length - 1);
    w.stop();
    r.destroy();
  });

  it('new rules (key unreadable): right key → host; wrong key → false, claim removed, isHost never true, no lastError', async () => {
    const r = await keyedRoom({ hostKey: KEY, newRules: true });
    const w = watchHost(r.claimer);
    expect(await r.claimer.claimHost('w'.repeat(32))).toBe(false);
    expect((r.ca as NewRulesAdapter).log).toEqual(['denied']);
    expect(r.hub.peek(r.roomId, 'secret/claim')).toBeNull();
    expect(r.hub.peek(r.roomId, 'meta/hostUid')).toBe(r.host.uid);
    expect(r.claimer.lastError.value).toBeNull();
    expect(r.claimer.status.value).toBe('online');
    expect(w.seen.includes(true)).toBe(false);
    expect(await r.claimer.claimHost(KEY)).toBe(true);
    await sleep(5);
    expect(r.claimer.isHost.value).toBe(true);
    expect(r.host.isHost.value).toBe(false);
    expect(r.hub.peek(r.roomId, 'secret/claim')).toBeNull();
    w.stop();
    r.destroy();
  });

  it('a room without a key → false with no writes (old rules); already host → true with no writes; bad lengths → false', async () => {
    const r = await keyedRoom();
    expect(await r.claimer.claimHost(KEY)).toBe(false);
    expect(r.ca.writes).toEqual([]);
    expect(await r.host.claimHost('anything')).toBe(true);
    expect(r.ha.writes).toEqual([]);
    expect(await r.claimer.claimHost('short')).toBe(false);
    expect(await r.claimer.claimHost('x'.repeat(129))).toBe(false);
    expect(await r.claimer.claimHost(null as unknown as string)).toBe(false);
    expect(r.ca.writes).toEqual([]);
    r.destroy();
  });

  it('a read that never answers, or offline → false, nothing written, status/lastError untouched', async () => {
    const r = await keyedRoom({ hostKey: KEY });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const realGet = r.ca.get.bind(r.ca);
    r.ca.get = (path: string) => (path.startsWith('secret') ? new Promise(() => undefined) : realGet(path));
    const p = r.claimer.claimHost(KEY);
    await vi.advanceTimersByTimeAsync(9000);
    expect(await p).toBe(false);
    expect(r.ca.writes).toEqual([]);
    expect(r.claimer.lastError.value).toBeNull();
    vi.useRealTimers();
    r.ca.get = realGet;
    r.hub.setOnline(r.ca, false);
    await sleep(1);
    expect(await r.claimer.claimHost(KEY)).toBe(false);
    expect(r.ca.writes).toEqual([]);
    r.destroy();
  });

  it('the old host loses host-only powers after a hand-over', async () => {
    const r = await keyedRoom({ hostKey: KEY });
    expect(await r.claimer.claimHost(KEY)).toBe(true);
    await sleep(5);
    expect(r.host.isHost.value).toBe(false);
    r.ha.writes.length = 0;
    await r.host.setMission('daimoku');
    r.host.setLocked(true);
    r.host.clearVotes('title');
    r.host.addMinutes(3);
    r.host.setSealed(null);
    expect(r.ha.writes).toEqual([]);
    r.claimer.setLocked(true);
    await sleep(5);
    expect(r.host.canEdit.value).toBe(false);
    expect(r.claimer.canEdit.value).toBe(true);
    r.destroy();
  });
});

// ───── もどす: 3 方向でくらべる（S-1。指摘 1・2） ─────

/** undo が書いた update のキー（history の行を消すものだけ） */
function undoWrites(a: CountingAdapter): string[] {
  return a.writes.filter((w) => w.startsWith('update  ') && /(^|,)history\/[^,/]+(,|$)/.test(w.slice('update  '.length)));
}

describe('undo: three-way, never wholesale', () => {
  async function setup() {
    const p = await room(1);
    const [a, b] = p.all;
    const asset = await a.addAsset({ kind: 'drawing', label: 'え', mock: false }, tinyImages());
    await p.settle();
    return { p, a, b, asset };
  }

  it('1. undo right after a restore returns deeply to the design before the restore (pictures included)', async () => {
    const { p, a, b, asset } = await setup();
    const s1 = a.addSticker({ assetId: asset, anchor: 'page', x: 100, y: 100, w: 200 })!;
    a.applyTheme(NOREN);
    await p.settle();
    const snap = a.saveSnapshot('はじめ');
    await p.settle();
    b.applyTheme(KAITEN);
    b.applyPreset(TATE);
    b.updateSticker(s1, { x: 700 });
    const s2 = b.addSticker({ assetId: asset, anchor: 'page', x: 300, y: 300, w: 200 })!;
    await p.settle();
    const pre = JSON.parse(JSON.stringify(a.design.value));
    a.restoreSnapshot(snap);
    await p.settle();
    expect(b.design.value.stickers[s2]).toBeUndefined();
    expect(b.design.value.stickers[s1].x).toBe(100);
    p.adapters[1].writes.length = 0;
    expect(b.undo()).toBe(true);
    await p.settle(20);
    for (const s of p.all) expect(s.design.value).toEqual(pre);
    // 丸ごとは書かない: design の根も design/stickers も
    for (const w of undoWrites(p.adapters[1])) {
      const keys = w.slice('update  '.length).split(',');
      expect(keys).not.toContain('design');
      expect(keys).not.toContain('design/stickers');
      expect(keys).not.toContain('design/slots');
    }
    expect(undoWrites(p.adapters[1])).toHaveLength(1);
  });

  it('2. restore → others place 5, move 1, remove 1 → undo keeps their work and reverts the rest', async () => {
    const { p, a, b, asset } = await setup();
    const s1 = a.addSticker({ assetId: asset, anchor: 'page', x: 100, y: 100, w: 200 })!;
    const s3 = a.addSticker({ assetId: asset, anchor: 'page', x: 150, y: 150, w: 200 })!;
    await p.settle();
    const snap = a.saveSnapshot('はじめ');
    await p.settle();
    a.applyTheme(KAITEN);
    a.applyPreset(TATE);
    a.updateSticker(s1, { x: 900 });
    a.removeSticker(s3);
    const s4 = a.addSticker({ assetId: asset, anchor: 'page', x: 400, y: 400, w: 200 })!;
    await p.settle();
    const pre = JSON.parse(JSON.stringify(a.design.value));
    a.restoreSnapshot(snap);
    await p.settle();
    // そのあと 10 分: B が 5 枚置き、1 枚動かし、1 枚消す
    const placed: string[] = [];
    for (let i = 0; i < 5; i += 1) placed.push(b.addSticker({ assetId: asset, anchor: 'page', x: 50 * i, y: 500, w: 120 })!);
    b.updateSticker(s1, { x: 1234 });
    b.removeSticker(s3);
    await p.settle();
    expect(a.history.value[0].kind).toBe('restore');
    expect(a.undo()).toBe(true);
    await p.settle(20);
    for (const s of p.all) {
      const d = s.design.value;
      for (const id of placed) expect(d.stickers[id]).toBeDefined();
      expect(d.stickers[s1].x).toBe(1234);
      expect(d.stickers[s3]).toBeUndefined();
      expect(d.stickers[s4]).toEqual(pre.stickers[s4]); // 復元で消えた絵はもどる（だれもさわっていない）
      expect(d.theme).toEqual(pre.theme);
      expect(d.orientation).toBe('portrait');
      expect(d.layout).toEqual(pre.layout);
    }
    sameDesign(p.all);
  });

  it('3. the same after reading a file (importDesign)', async () => {
    const { p, a, b, asset } = await setup();
    const s1 = a.addSticker({ assetId: asset, anchor: 'page', x: 100, y: 100, w: 200 })!;
    a.applyTheme(NOREN);
    await p.settle();
    const file = JSON.parse(JSON.stringify(a.exportDesign()));
    a.applyTheme(KAITEN);
    a.updateSticker(s1, { x: 800 });
    await p.settle();
    const pre = JSON.parse(JSON.stringify(a.design.value));
    b.importDesign(file);
    await p.settle();
    expect(a.design.value.stickers[s1].x).toBe(100);
    const placed: string[] = [];
    for (let i = 0; i < 5; i += 1) placed.push(a.addSticker({ assetId: asset, anchor: 'page', x: 60 * i, y: 600, w: 120 })!);
    await p.settle();
    expect(b.undo()).toBe(true);
    await p.settle(20);
    for (const s of p.all) {
      for (const id of placed) expect(s.design.value.stickers[id]).toBeDefined();
      expect(s.design.value.stickers[s1].x).toBe(800);
      expect(s.design.value.theme).toEqual(pre.theme);
    }
    // もどした直後にもう一度読みこみ → すぐ undo → 深く等しく返る
    const pre2 = JSON.parse(JSON.stringify(a.design.value));
    b.importDesign(file);
    await p.settle();
    b.undo();
    await p.settle(20);
    for (const s of p.all) expect(s.design.value).toEqual(pre2);
  });

  it('4. coalesced history: after is the third value; undo returns to before the first', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    const orig = JSON.parse(JSON.stringify(a.design.value.theme));
    // まとめられる操作（部分ごとの調整 patchTheme）で 3 回
    a.patchTheme({ shape: { radius: 3 } });
    a.patchTheme({ shape: { radius: 9 } });
    a.patchTheme({ heading: 'marker' });
    await p.settle();
    expect(b.history.value).toHaveLength(1);
    const h = b.history.value[0];
    expect(h.after).toBeDefined();
    expect(JSON.parse(h.after!)).toEqual({ theme: JSON.parse(JSON.stringify(a.design.value.theme)) });
    const raw = p.hub.peek(p.roomId, `history/${h.id}`) as Record<string, unknown>;
    expect(typeof raw.after).toBe('string');
    expect(b.undo()).toBe(true);
    await p.settle(20);
    for (const s of p.all) expect(s.design.value.theme).toEqual(orig);
    // 文字の大きさも当てる反映（applyLook）は、それだけで 1 件。after にその欄が入る
    a.applyLook({ theme: KAITEN, typeScale: 0.9 });
    await p.settle();
    const h2 = b.history.value[0];
    expect(Object.keys(JSON.parse(h2.after!)).sort()).toEqual(['figure', 'theme', 'type']);
    expect(JSON.parse(h2.after!).type).toEqual({ scale: 0.9 });
  });

  it('5. a field changed after the entry (without a history entry) is left alone', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    a.applyLook({ theme: NOREN, typeScale: 0.9 });
    await p.settle();
    // 履歴に残らない形で theme が変わった（つまみの transient の最後の値、ほかの古い端末など）
    p.hub.poke(p.roomId, 'design/theme', JSON.parse(JSON.stringify(KAITEN)));
    await p.settle();
    expect(a.design.value.theme.id).toBe('lemon');
    expect(b.undo()).toBe(true);
    await p.settle(20);
    for (const s of p.all) {
      expect(s.design.value.theme.id).toBe('lemon'); // 残す
      expect(s.design.value.type.scale).toBe(1); // こちらは after のままだったので、もどす
      expect(s.history.value).toHaveLength(0);
    }
  });

  it('6. offline: canUndo false, undo false, nothing written; back online → canUndo true', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    a.applyTheme(NOREN);
    await p.settle();
    expect(b.canUndo.value).toBe(true);
    p.hub.setOnline(p.adapters[1], false);
    await p.settle();
    expect(b.status.value).toBe('offline');
    expect(b.canUndo.value).toBe(false);
    p.adapters[1].writes.length = 0;
    expect(b.undo()).toBe(false);
    await p.settle();
    expect(p.adapters[1].writes).toEqual([]);
    expect(b.design.value.theme.id).toBe('cobalt');
    p.hub.setOnline(p.adapters[1], true);
    await p.settle(20);
    expect(b.canUndo.value).toBe(true);
    expect(a.design.value.theme.id).toBe('cobalt');
  });

  it('7. the check times out: nothing written, the screen goes back, lastError says so', async () => {
    const p = await party(1);
    const [a, b] = p.all;
    a.applyTheme(NOREN);
    await p.settle();
    const ad = p.adapters[1];
    const realGet = ad.get.bind(ad);
    ad.get = (path: string) => (path.startsWith('history/') ? new Promise(() => undefined) : realGet(path));
    ad.writes.length = 0;
    expect(b.undo()).toBe(true);
    expect(b.design.value.theme.id).toBe('shirokuro'); // 先に見せる
    expect(b.canUndo.value).toBe(false); // 確かめている途中
    await sleep(3200);
    expect(ad.writes).toEqual([]);
    expect(b.design.value.theme.id).toBe('cobalt');
    expect(b.history.value).toHaveLength(1);
    expect(b.lastError.value).toBe('オフラインのため、元に戻せませんでした');
    expect(b.canUndo.value).toBe(true);
    expect(a.design.value.theme.id).toBe('cobalt');
    p.destroy();
  });

  it('8. two people undo the same restore at once: one step only, pictures kept', async () => {
    const p = await room(1, { latency: 20 });
    const [a, b] = p.all;
    const asset = await a.addAsset({ kind: 'drawing', label: 'え', mock: false }, tinyImages());
    await p.settle(80);
    a.applyTheme(NOREN);
    await p.settle(80);
    const snap = a.saveSnapshot('x');
    await p.settle(80);
    b.applyTheme(KAITEN);
    await p.settle(80);
    a.restoreSnapshot(snap);
    await p.settle(80);
    const sid = b.addSticker({ assetId: asset, anchor: 'page', x: 1, y: 1, w: 100 })!;
    await p.settle(80);
    expect(a.undo()).toBe(true);
    expect(b.undo()).toBe(true);
    await p.settle(200);
    for (const s of p.all) {
      expect(s.design.value.theme.id).toBe('lemon');
      expect(s.design.value.stickers[sid]).toBeDefined();
      expect(s.history.value.map((h) => h.kind)).toEqual(['theme', 'theme']);
    }
    sameDesign(p.all);
  });

  it('9. automatic snapshots before restore, import and undo of a restore; never two identical in a row', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    a.applyTheme(NOREN);
    await p.settle();
    const snap = a.saveSnapshot('のれん');
    await p.settle();
    b.applyTheme(KAITEN);
    await p.settle();
    const autos = () => a.snapshots.value.filter((s) => s.auto).map((s) => s.name);
    b.restoreSnapshot(snap);
    await p.settle();
    expect(autos()).toEqual(['復元前のデザイン']);
    expect(JSON.parse(a.snapshots.value[0].design).theme.id).toBe('lemon');
    b.undo(); // restore の undo → もどす前の形（のれん）を 1 つ
    await p.settle(20);
    expect(autos()).toEqual(['元に戻す前のデザイン', '復元前のデザイン']);
    expect(JSON.parse(a.snapshots.value[0].design).theme.id).toBe('cobalt');
    const file = a.exportDesign();
    a.applyTheme(THEMES[3]);
    await p.settle();
    a.importDesign(file);
    await p.settle();
    expect(autos()).toEqual(['読み込む前のデザイン', '元に戻す前のデザイン', '復元前のデザイン']);
    // いちばん新しい「のこした形」と同じ形なら増やさない
    a.saveSnapshot('手で');
    await p.settle();
    a.restoreSnapshot(snap);
    await p.settle();
    expect(a.snapshots.value.map((s) => s.name).slice(0, 2)).toEqual(['手で', '読み込む前のデザイン']);
    // ふつうの undo（theme）の前には増やさない
    const n = a.snapshots.value.length;
    a.applyTheme(KAITEN);
    await p.settle();
    a.undo();
    await p.settle(20);
    expect(a.snapshots.value.length).toBe(n);
  });

  it('10. an old entry without after: plain fields go back, pictures and slots are not touched', async () => {
    const { p, a, b, asset } = await setup();
    const before = JSON.parse(JSON.stringify(a.design.value));
    a.applyTheme(NOREN);
    const sid = b.addSticker({ assetId: asset, anchor: 'page', x: 1, y: 1, w: 100 })!;
    b.setSlot('group', asset);
    await p.settle();
    // 古い形の記録（after なし、restore、scope 全部）を直に入れる
    const hid = a.history.value[0].id;
    p.hub.poke(p.roomId, `history/${hid}`, null);
    p.hub.poke(p.roomId, 'history/zzold000000000001', {
      kind: 'restore',
      label: '古い',
      by: 'x',
      at: Date.now(),
      before: JSON.stringify({ ...before, layout: JSON.stringify(before.layout) }),
    });
    await p.settle();
    expect(b.history.value[0].label).toBe('古い');
    b.undo();
    await p.settle(20);
    for (const s of p.all) {
      expect(s.design.value.theme.id).toBe('shirokuro');
      expect(s.design.value.stickers[sid]).toBeDefined();
      expect(s.design.value.slots.group).toBe(asset);
    }
  });
});

describe('pending (S-5): writes not yet acknowledged by the server', () => {
  it('goes up on a write and back to 0 when it arrives; addAsset counts too', async () => {
    const p = await room(1, { latency: 20 });
    const [a] = p.all;
    await p.settle(80);
    expect(a.pending.value).toBe(0);
    a.applyTheme(NOREN);
    expect(a.pending.value).toBe(1);
    await p.settle(80);
    expect(a.pending.value).toBe(0);
    const id = a.addAsset({ kind: 'drawing', label: 'え', mock: false }, tinyImages());
    expect(a.pending.value).toBeGreaterThanOrEqual(1);
    await id;
    await p.settle(80);
    expect(a.pending.value).toBe(0);
  });

  it('does not reach 0 while offline; reaches 0 after reconnecting', async () => {
    const p = await room(1);
    const [, b] = p.all;
    p.hub.setOnline(p.adapters[1], false);
    await p.settle();
    b.vote('title', 'toi');
    b.moveCursor(5, 5);
    await p.settle(50);
    expect(b.pending.value).toBeGreaterThanOrEqual(1);
    p.hub.setOnline(p.adapters[1], true);
    await p.settle(30);
    expect(b.pending.value).toBe(0);
    expect(p.host.votes.value.title[b.uid]).toBe('toi');
  });

  it('a write that finally fails (after its retry) leaves the count and shows in lastError', async () => {
    const p = await party(1);
    const a = p.adapters[0];
    a.update = () => Promise.reject(new Error('net down'));
    p.host.setTypeScale(0.9);
    expect(p.host.pending.value).toBe(1);
    await sleep(500);
    expect(p.host.pending.value).toBe(1); // やり直しの途中は「まだ」
    await sleep(600);
    expect(p.host.pending.value).toBe(0);
    expect(p.host.lastError.value).toMatch(/net down/);
    p.destroy();
  });
});

describe('exportProject / importProject (S-6)', () => {
  /** 画面用と印刷用で中身のちがう、小さい画像 */
  function imgs(tag: number) {
    const t = tinyImages();
    return { ...t, orig: { ...t.orig, w: 2 + tag, h: 3 + tag } };
  }

  async function source() {
    const p = await room(0);
    const [a] = p.all;
    const id1 = await a.addAsset({ kind: 'drawing', label: 'まぐろ', mock: false, lineArt: true }, imgs(1));
    const id2 = await a.addAsset({ kind: 'request', label: 'のれん', mock: true, reqId: 'r1' }, imgs(2));
    await p.settle();
    a.applyTheme(NOREN);
    a.applyPreset(TATE);
    const sid = a.addSticker({ assetId: id1, anchor: 'page', x: 120, y: 130, w: 300 })!;
    a.setSlot('group', id2);
    a.setArtStyle({ label: '太い線の絵', promptEn: 'thick', anchorAssetId: id1 });
    await p.settle();
    return { p, a, id1, id2, sid };
  }

  async function fresh() {
    // 別の hub（部屋が消えたあと、自分のパソコンで開く、など）
    const hub = new MemoryHub();
    const roomId = newRoomId();
    const ad = new CountingAdapter({ hub });
    const s = openRoom({ adapter: ad, roomId, uid: 'u7'.padEnd(16, 'x'), create: { design: defaultDesign() } });
    await sleep(5);
    await s.join({ name: 'ひとり', avatar: 'maguro', device: 'pc' });
    await sleep(5);
    return { hub, roomId, ad, s };
  }

  it('export → import into an empty room elsewhere: same design, same asset ids, all three sizes, nothing dropped', async () => {
    const { a, id1, id2, sid } = await source();
    const seen: [number, number][] = [];
    const file = await a.exportProject((d, t) => seen.push([d, t]));
    expect(file).toMatchObject({ v: 1, app: 'sushi-studio', kind: 'project' });
    expect(file.artStyle?.label).toBe('太い線の絵');
    expect(file.assets.map((x) => x.meta.id).sort()).toEqual([id1, id2].sort());
    for (const x of file.assets) {
      expect(x.screen?.data).toMatch(/^data:image\/png;base64,/);
      expect(x.orig?.data).toMatch(/^data:image\/png;base64,/);
    }
    expect(seen).toEqual([[1, 2], [2, 2]]);
    const json = JSON.parse(JSON.stringify(file)); // ファイルを通したのと同じ
    const f = await fresh();
    const prog: [number, number][] = [];
    const res = await f.s.importProject(json, (d, t) => prog.push([d, t]));
    expect(res).toEqual({ ok: true, assets: 2, skipped: 0 });
    expect(prog).toEqual([[1, 2], [2, 2]]);
    await sleep(5);
    expect(f.s.design.value).toEqual(a.design.value);
    expect(f.s.design.value.stickers[sid]).toBeDefined();
    expect(f.s.design.value.slots.group).toBe(id2);
    for (const id of [id1, id2]) {
      expect(f.hub.peek(f.roomId, `assets/${id}`)).toEqual(a.assets.value.find((x) => x.id === id));
      expect(f.hub.peek(f.roomId, `assetData/${id}`)).toEqual(file.assets.find((x) => x.meta.id === id)!.screen);
      expect(f.hub.peek(f.roomId, `assetOrig/${id}`)).toEqual(file.assets.find((x) => x.meta.id === id)!.orig);
    }
    expect(f.s.artStyle.value?.label).toBe('太い線の絵');
    expect(f.s.history.value[0]).toMatchObject({ kind: 'restore', label: 'ファイルから復元' });
    expect(f.s.snapshots.value.map((x) => x.name)).toEqual(['読み込む前のデザイン']);
    // 同じ部屋にもう一度: 素材は増えない
    const again = await f.s.importProject(json);
    expect(again).toEqual({ ok: true, assets: 0, skipped: 0 });
    expect(Object.keys(f.hub.peek(f.roomId, 'assets') as object)).toHaveLength(2);
    expect(f.s.lastError.value).toBeNull();
    f.s.destroy();
  });

  it('images read once are kept: a second export reads no image again', async () => {
    const { a, p } = await source();
    const ad = p.adapters[0];
    const realGet = ad.get.bind(ad);
    const gets: string[] = [];
    ad.get = (path: string) => {
      gets.push(path);
      return realGet(path);
    };
    await a.exportProject();
    const first = gets.filter((g) => g.startsWith('asset')).length;
    expect(first).toBeGreaterThanOrEqual(2); // 印刷用は必ず読む（画面用は手元にあれば使ってよい）
    gets.length = 0;
    const f2 = await a.exportProject();
    expect(gets.filter((g) => g.startsWith('asset'))).toEqual([]);
    expect(f2.assets).toHaveLength(2);
  });

  it('a size that cannot be read is null; a broken asset in the file is skipped; the room limit is kept', async () => {
    const { a, p, id1 } = await source();
    p.hub.poke(p.roomId, `assetOrig/${id1}`, null);
    const file = JSON.parse(JSON.stringify(await a.exportProject()));
    expect(file.assets.find((x: { meta: { id: string } }) => x.meta.id === id1).orig).toBeNull();
    // こわれた素材を 1 つまぜる
    file.assets.push({ meta: { ...file.assets[0].meta, id: 'brokenassetidxx1' }, screen: { mime: 'image/gif', data: 'data:image/gif;base64,AAAA', w: 1, h: 1 }, orig: null });
    file.assets.push({ meta: { ...file.assets[0].meta, id: 'bad/id' }, screen: null, orig: null });
    file.assets.push({ meta: { ...file.assets[0].meta, id: 'nothumbxxxxxxxx1', thumb: 'javascript:alert(1)' }, screen: null, orig: null });
    const f = await fresh();
    const res = await f.s.importProject(file);
    expect(res).toEqual({ ok: true, assets: 2, skipped: 3 });
    expect(f.hub.peek(f.roomId, `assetOrig/${id1}`)).toBeNull();
    expect(f.hub.peek(f.roomId, `assetData/${id1}`)).not.toBeNull();
    f.s.destroy();
    // 上限: 部屋に 79 枚あれば、2 枚のうち 1 枚だけ
    const g = await fresh();
    for (let i = 0; i < ASSET_LIMITS.maxAssets - 1; i += 1) await g.s.addAsset({ kind: 'upload', label: `${i}`, mock: false }, tinyImages());
    await sleep(5);
    const res2 = await g.s.importProject(file);
    expect(res2).toEqual({ ok: true, assets: 1, skipped: 4 });
    expect(Object.keys(g.hub.peek(g.roomId, 'assets') as object)).toHaveLength(ASSET_LIMITS.maxAssets);
    g.s.destroy();
  });

  it('old design-only files, locked rooms, offline, and garbage', async () => {
    const { a } = await source();
    const f = await fresh();
    const old = JSON.parse(JSON.stringify(a.exportDesign()));
    expect(await f.s.importProject(old)).toEqual({ ok: true, assets: 0, skipped: 0 });
    expect(f.s.design.value.theme.id).toBe('cobalt');
    expect(f.s.design.value.stickers).toEqual({}); // 素材が無いので外れる
    const file = JSON.parse(JSON.stringify(await a.exportProject()));
    const bad: unknown[] = [
      null,
      undefined,
      [],
      'x'.repeat(5_000_000),
      42,
      { app: 'other', kind: 'project', v: 1 },
      { app: 'sushi-studio', kind: 'project', v: 2, design: file.design, assets: [] },
      { app: 'sushi-studio', kind: 'project', v: 1, design: 5, assets: 'nope' },
      { app: 'sushi-studio', kind: 'project', v: 1, design: file.design, assets: [null, 1, 'a', [], { meta: null }, { meta: { id: {} } }] },
      { ...file, assets: file.assets.map((x: Record<string, unknown>) => ({ ...x, screen: { ...(x.screen as object), data: 'x'.repeat(3_000_000) } })) },
    ];
    for (const b of bad) {
      const r = await f.s.importProject(b);
      expect(typeof r.ok).toBe('boolean');
      if (!r.ok) expect(r.reason).toMatch(/[ぁ-ん]/);
    }
    expect((await f.s.importProject(null)).ok).toBe(false);
    expect((await f.s.importProject({ app: 'sushi-studio', kind: 'project', v: 2 })).ok).toBe(false);
    f.s.destroy();
    // 鍵: 進行役でない人は読みこめない
    const p2 = await room(1);
    p2.host.setLocked(true);
    await p2.settle();
    const r2 = await p2.guests[0].importProject(file);
    expect(r2.ok).toBe(false);
    // 切れている
    p2.hub.setOnline(p2.adapters[0], false);
    await p2.settle();
    const r3 = await p2.host.importProject(file);
    expect(r3.ok).toBe(false);
    p2.hub.setOnline(p2.adapters[0], true);
    await p2.settle(20);
  });

  it('an asset write that never arrives: stop after 20 s with a gentle reason', async () => {
    const { a } = await source();
    const file = JSON.parse(JSON.stringify(await a.exportProject()));
    const f = await fresh();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const realUpdate = f.ad.update.bind(f.ad);
    f.ad.update = (path: string, patch: Record<string, unknown>) =>
      Object.keys(patch).some((k) => k.startsWith('assetOrig/')) ? new Promise(() => undefined) : realUpdate(path, patch);
    const pr = f.s.importProject(file);
    await vi.advanceTimersByTimeAsync(21_000);
    expect(await pr).toEqual({ ok: false, reason: '通信が不安定なため、イラストをすべて読み込めませんでした。もう一度お試しください' });
    expect(f.s.design.value.theme.id).toBe('shirokuro'); // デザインは当てない
    vi.useRealTimers();
    f.s.destroy();
  });
});

describe('lock during a drag (S-3)', () => {
  function dividerAt(base: DesignState['layout'], left: number): DesignState['layout'] {
    const l = JSON.parse(JSON.stringify(base));
    l.children[1].weights = [left, 2380, 880];
    return l;
  }
  it('the last drag value is not written after the room is locked; everyone converges', async () => {
    const p = await room(1, { latency: 5 });
    const [h, g] = p.all;
    const asset = await h.addAsset({ kind: 'drawing', label: 'え', mock: false }, tinyImages());
    await p.settle(30);
    const sid = g.addSticker({ assetId: asset, anchor: 'page', x: 100, y: 100, w: 200 })!;
    await p.settle(30);
    expect(g.lock(sid)).toBe(true);
    g.updateSticker(sid, { x: 300 }, { transient: true }); // すぐ送る
    g.updateSticker(sid, { x: 400 }, { transient: true }); // 80ms 待ちに入る
    h.setLocked(true);
    await sleep(30); // 鍵が届く（80ms の送りより前）
    expect(g.canEdit.value).toBe(false);
    g.updateSticker(sid, { x: 500 }); // 手を離す（変えてはいけないので何もしない）
    g.unlock(sid);
    await p.settle(150);
    expect((p.hub.peek(p.roomId, `design/stickers/${sid}`) as { x: number }).x).toBe(300);
    expect(g.design.value.stickers[sid].x).toBe(300);
    sameDesign(p.all);
  });

  it('a layout drag released after the lock writes neither the layout nor a history entry', async () => {
    const p = await room(1, { latency: 5 });
    const [h, g] = p.all;
    const start = g.design.value.layout;
    expect(g.lock('layout')).toBe(true);
    g.setLayout(dividerAt(start, 950), { transient: true });
    g.setLayout(dividerAt(start, 1000), { transient: true });
    h.setLocked(true);
    await sleep(30);
    g.unlock('layout');
    await p.settle(150);
    expect(g.history.value).toHaveLength(0);
    expect(JSON.parse(p.hub.peek(p.roomId, 'design/layout') as string)).toEqual(dividerAt(start, 950));
    sameDesign(p.all);
  });
});

describe('two tabs of the same person (S-4)', () => {
  it('only one tab can hold a lock; the other sees my uid as owner; after release the other tab can take it', async () => {
    const hub = new MemoryHub({ latency: 5 });
    const roomId = newRoomId();
    const uid = 'samexxxxxxxxxxxx';
    const a = openRoom({ adapter: new LocalAdapter({ hub }), roomId, uid, create: { design: defaultDesign() } });
    await sleep(20);
    const b = openRoom({ adapter: new LocalAdapter({ hub }), roomId, uid });
    await sleep(20);
    await a.join({ name: 'x', avatar: 'maguro', device: 'pc' });
    await b.join({ name: 'x', avatar: 'maguro', device: 'pc' });
    await sleep(30);
    expect(a.lock('layout')).toBe(true);
    expect(a.lock('layout')).toBe(true); // このタブが持っていれば true のまま
    expect(a.lockOwner('layout')).toBeNull();
    await sleep(30);
    expect(b.lock('layout')).toBe(false);
    expect(b.lockOwner('layout')).toBe(uid);
    a.unlock('layout');
    await sleep(30);
    expect(b.lockOwner('layout')).toBeNull();
    expect(b.lock('layout')).toBe(true);
    await sleep(30);
    expect(a.lock('layout')).toBe(false);
    expect(a.lastError.value).toBeNull();
    a.destroy();
    b.destroy();
  });
});

describe('cursor intake stays light (S-7)', () => {
  it('unchanged cursors keep their object; nothing changed → no signal write; the 1 s sweep does not rewrite', async () => {
    const p = await room(3);
    const [h, a, b, c] = p.all;
    a.moveCursor(10, 10);
    b.moveCursor(20, 20);
    c.moveCursor(30, 30);
    await p.settle(120);
    const first = h.cursors.value;
    expect(Object.keys(first).sort()).toEqual([a.uid, b.uid, c.uid].sort());
    const n = countChanges(h.cursors);
    a.moveCursor(11, 11);
    await p.settle(120);
    const second = h.cursors.value;
    expect(n.n).toBe(1);
    expect(second[a.uid]).not.toBe(first[a.uid]);
    expect(second[b.uid]).toBe(first[b.uid]); // 動いていない人は同じオブジェクト
    expect(second[c.uid]).toBe(first[c.uid]);
    // 同じ値がもう一度届いても（だれかが同じ場所に書いた）、signal は変わらない
    p.hub.poke(p.roomId, `cursors/${b.uid}`, { ...first[b.uid] });
    await p.settle(20);
    expect(n.n).toBe(1);
    // 期限の見回り（1 秒ごと）は、変わっていなければ書かない
    await sleep(2100);
    expect(n.n).toBe(1);
    expect(h.cursors.value).toBe(second);
    // 自分のカーソルは入らない
    h.moveCursor(5, 5);
    await p.settle(120);
    expect(h.cursors.value[h.uid]).toBeUndefined();
    n.stop();
  });
});

describe('applyFit (紙におさめる)', () => {
  it('one history entry, kind size, label 紙におさめた; theme id kept; theme is not rewritten whole', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    a.applyTheme(NOREN);
    await p.settle();
    const histBefore = b.history.value.length;
    const ad = p.adapters[0];
    ad.writes.length = 0;
    a.applyFit({ typeScale: 0.9, density: 0.94, figureMaxScale: 1.1 });
    await p.settle();
    for (const s of p.all) {
      expect(s.design.value.type.scale).toBe(0.9);
      expect(s.design.value.figure.maxScale).toBe(1.1);
      expect(s.design.value.theme.density).toBe(0.94);
      expect(s.design.value.theme.id).toBe('cobalt'); // 'custom' にしない
      expect(s.design.value.theme.name).toBe(NOREN.name);
    }
    expect(b.history.value).toHaveLength(histBefore + 1);
    const h = b.history.value[0];
    expect(h.kind).toBe('size');
    expect(h.label).toBe('はみ出しを自動調整');
    expect(h.by).toBe(a.uid);
    expect(Object.keys(JSON.parse(h.after!)).sort()).toEqual(['figure', 'theme', 'type']);
    const w = ad.writes.filter((x) => x.startsWith('update ')).join('\n');
    expect(w).toContain('design/theme/density');
    expect(w).not.toMatch(/design\/theme(,|$)/m);
  });

  it('values are clamped; omitted fields stay; nothing to change or bad input → no entry', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    const fig0 = a.design.value.figure.maxScale;
    a.applyFit({ density: 0.2 });
    await p.settle();
    expect(b.design.value.theme.density).toBe(0.9);
    expect(b.design.value.figure.maxScale).toBe(fig0);
    expect(b.design.value.type.scale).toBe(1);
    expect(JSON.parse(b.history.value[0].after!)).toEqual({ theme: JSON.parse(JSON.stringify(b.design.value.theme)) });
    const n = b.history.value.length;
    a.applyFit({});
    a.applyFit({ density: 0.9 });
    a.applyFit({ typeScale: Number.NaN, density: Number.POSITIVE_INFINITY });
    a.applyFit(null as never);
    a.applyFit('x' as never);
    await p.settle();
    expect(b.history.value).toHaveLength(n);
  });

  it('never merges with a size change just before or after; undo once returns to the overflowing state', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    const d0 = JSON.parse(JSON.stringify(a.design.value.theme));
    a.setTypeScale(1.15);
    await p.settle();
    expect(b.history.value).toHaveLength(1);
    a.applyFit({ typeScale: 0.95, density: 0.92 });
    await p.settle();
    expect(b.history.value).toHaveLength(2);
    expect(b.history.value[0].label).toBe('はみ出しを自動調整');
    a.setFigureMaxScale(1.05);
    await p.settle();
    expect(b.history.value).toHaveLength(3);
    expect(b.history.value[1].label).toBe('はみ出しを自動調整');
    expect(b.undo()).toBe(true); // 図の大きさをもどす
    await p.settle(20);
    expect(b.undo()).toBe(true); // 紙におさめた をもどす → はみ出していた形
    await p.settle(20);
    for (const s of p.all) {
      expect(s.design.value.type.scale).toBe(1.15);
      expect(s.design.value.theme).toEqual(d0);
    }
  });

  it('three-way undo: a colour picked after the fit (no history) is kept; the knobs go back', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    a.setTypeScale(1.15);
    await p.settle();
    a.applyFit({ typeScale: 0.95, density: 0.92 });
    await p.settle();
    p.hub.poke(p.roomId, 'design/theme', { ...JSON.parse(JSON.stringify(a.design.value.theme)), id: 'custom' });
    await p.settle();
    expect(b.undo()).toBe(true);
    await p.settle(20);
    for (const s of p.all) {
      expect(s.design.value.type.scale).toBe(1.15);
      expect(s.design.value.theme.id).toBe('custom'); // あとで変わった欄は残す
      expect(s.design.value.theme.density).toBe(0.92);
    }
  });

  it('does nothing while locked (guest)', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    a.setLocked(true);
    await p.settle();
    b.applyFit({ typeScale: 0.9 });
    await p.settle();
    expect(a.design.value.type.scale).toBe(1);
    expect(b.design.value.type.scale).toBe(1);
  });
});

describe('history rows without before are swept', () => {
  it('a leftover row (label/scope/after only) is removed from the room; good rows stay', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    a.applyTheme(NOREN);
    await p.settle();
    const good = b.history.value[0].id;
    p.hub.poke(p.roomId, 'history/zzleftover000001', { label: 'スタイルを「レモンスカッシュ」に変更', scope: ['theme'], after: '{}' } as never);
    await p.settle(30);
    expect(p.hub.peek(p.roomId, 'history/zzleftover000001') ?? null).toBeNull();
    expect(p.hub.peek(p.roomId, `history/${good}`)).toBeTruthy();
    for (const s of p.all) expect(s.history.value.map((h) => h.id)).toEqual([good]);
  });
  it('while offline nothing is written; the row is not shown either', async () => {
    const p = await room(1);
    const [a, b] = p.all;
    for (const ad of p.adapters) ad.hubClient()?.setOnline(false);
    await p.settle();
    p.hub.poke(p.roomId, 'history/zzleftover000002', { label: 'x' });
    await p.settle(30);
    expect(a.history.value).toHaveLength(0);
    expect(b.history.value).toHaveLength(0);
  });
});
