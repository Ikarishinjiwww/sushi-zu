/// <reference types="node" />
/**
 * A. Application traffic: the app's own RoomStore (openRoom) on the app's own FirebaseAdapter,
 * pointed at the local emulator, with two or three clients, exercising every RoomStore mutator.
 *
 * Any PERMISSION_DENIED (seen by the SDK logger, the store's lastError, or a cancelled listener) fails the run.
 * Run through rules/run.mjs (which starts the emulator and loads the rules); env RULES_DB_URL points here.
 */
import { effect } from '@preact/signals';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { FirebaseAdapter, openRoom, defaultDesign, newKey, sealPack } from '../../src/store/index.ts';
import type { RoomStoreX } from '../../src/store/index.ts';
import { ASSET_LIMITS } from '../../src/contracts/assets.ts';
import { HISTORY_KEEP } from '../../src/contracts/room.ts';
import { sceneSample } from '../../src/content/scene.fixture.ts';
import { LAYOUT_PRESETS } from '../../src/presets/layouts.ts';
import { THEMES } from '../../src/presets/themes.ts';
import { REQUESTS_KEEP, SNAPSHOTS_KEEP } from '../../src/store/room.ts';

const DB_URL = process.env.RULES_DB_URL ?? 'http://127.0.0.1:9100/?ns=demo-sushi';
const HOST = new URL(DB_URL).origin;
const NS = new URL(DB_URL).searchParams.get('ns') ?? 'demo-sushi';
const CFG = { apiKey: 'demo-key', databaseURL: DB_URL, projectId: NS };
const SET = process.env.RULES_SET ?? '?';

// ───── denial detection ─────
const denials: string[] = [];
const roomWarnings: string[] = [];
const orig = { warn: console.warn, log: console.log, error: console.error };
function watch(kind: 'warn' | 'log' | 'error') {
  console[kind] = (...args: unknown[]) => {
    const s = args.map((a) => (a instanceof Error ? a.message : typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
    if (/permission[_ ]denied/i.test(s)) denials.push(s.slice(0, 300));
    if (s.includes('[room]') || s.includes('[sync]')) roomWarnings.push(s.slice(0, 300));
    orig[kind](...args);
  };
}
watch('warn');
watch('log');
watch('error');

async function adminGet(path: string): Promise<any> {
  const r = await fetch(`${HOST}/${path}.json?ns=${NS}`, { headers: { Authorization: 'Bearer owner' } });
  return r.json();
}
async function adminDel(path: string): Promise<void> {
  await fetch(`${HOST}/${path}.json?ns=${NS}`, { method: 'DELETE', headers: { Authorization: 'Bearer owner' } });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(pred: () => boolean | Promise<boolean>, label: string, ms = 8000): Promise<void> {
  const t0 = Date.now();
  while (!(await pred())) {
    if (Date.now() - t0 > ms) throw new Error(`timed out: ${label}`);
    await sleep(25);
  }
}
function newRoom(): string {
  const c = 'abcdefghijkmnpqrstuvwxyz23456789';
  let s = 'zzapp';
  while (s.length < 22) s += c[Math.floor(Math.random() * c.length)];
  return s;
}

/** realistic data URL with exactly `bytes` decoded bytes (the app's own limit check counts decoded bytes) */
function dataUrl(mime: 'image/png' | 'image/webp', bytes: number): string {
  const n = Math.floor(bytes / 3) * 4; // no padding
  return `data:${mime};base64,${'A'.repeat(n)}`;
}
function imagesAtLimit(mime: 'image/png' | 'image/webp' = 'image/png') {
  return {
    thumb: dataUrl(mime, ASSET_LIMITS.thumb.maxBytes),
    screen: { mime, data: dataUrl(mime, ASSET_LIMITS.screen.maxBytes), w: ASSET_LIMITS.screen.maxSide, h: 700 },
    orig: { mime, data: dataUrl(mime, ASSET_LIMITS.orig.maxBytes), w: ASSET_LIMITS.orig.maxSide, h: 1680 },
  };
}
function tinyImages() {
  const d = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  return { thumb: d, screen: { mime: 'image/png' as const, data: d, w: 1, h: 1 }, orig: { mime: 'image/png' as const, data: d, w: 1, h: 1 } };
}

interface Client {
  s: RoomStoreX;
  a: FirebaseAdapter;
}
const opened: Client[] = [];
const rooms: string[] = [];
function open(roomId: string, n: number, create = false, hostKey?: string, textKey?: string): Client {
  const a = new FirebaseAdapter(CFG);
  const uid = `u${n}`.padEnd(16, 'x');
  const s = openRoom({ adapter: a, roomId, uid, create: create ? { design: defaultDesign(), ...(hostKey ? { hostKey } : {}) } : undefined, textKey });
  const c = { s, a };
  opened.push(c);
  return c;
}
async function party(guests: number, opts: { hostKey?: string; textKey?: string } = {}) {
  const roomId = newRoom();
  rooms.push(roomId);
  const host = open(roomId, 0, true, opts.hostKey, opts.textKey);
  await waitFor(() => host.s.phase.value === 'ready', 'host ready');
  const gs: Client[] = [];
  for (let i = 1; i <= guests; i += 1) gs.push(open(roomId, i, false, undefined, opts.textKey));
  for (const g of gs) await waitFor(() => g.s.phase.value === 'ready', 'guest ready');
  const all = [host, ...gs];
  const avatars = ['maguro', 'ebi', 'tamago'] as const;
  for (let i = 0; i < all.length; i += 1) await all[i].s.join({ name: `人${i}`, avatar: avatars[i], device: i === 2 ? 'phone' : 'pc' });
  await waitFor(() => all.every((c) => c.s.members.value.length === all.length), 'members visible');
  return { roomId, host, guests: gs, all, stores: all.map((c) => c.s) };
}
/** wait until every pending write has been acknowledged and everyone shows the same design */
async function settle(stores: RoomStoreX[], ms = 400) {
  await sleep(ms);
  await waitFor(() => stores.every((s) => JSON.stringify(s.design.value) === JSON.stringify(stores[0].design.value)), 'designs converge');
}

function noErrors(stores: RoomStoreX[]) {
  for (const s of stores) expect(s.lastError.value, `lastError of ${s.uid}`).toBeNull();
  for (const s of stores) expect(s.status.value, `status of ${s.uid}`).toBe('online');
}

beforeAll(() => {
  orig.log(`[rules-app] rule set=${SET} db=${DB_URL}`);
});
afterEach(async () => {
  await sleep(300);
  for (const c of opened.splice(0)) {
    expect(c.s.lastError.value, `lastError of ${c.s.uid}`).toBeNull();
    c.s.destroy();
  }
  const d = denials.splice(0);
  const w = roomWarnings.splice(0);
  expect(d, 'PERMISSION_DENIED seen').toEqual([]);
  expect(w, 'store / sync warnings').toEqual([]);
});
afterAll(async () => {
  await sleep(1800); // let disconnect() writes finish before the room is wiped
  for (const r of rooms) await adminDel(`rooms/${r}`);
  console.warn = orig.warn;
  console.log = orig.log;
  console.error = orig.error;
});

// 12/22 にスタイルが入れかわった（noren・kaiten は無い）。名前は昔のまま、中身は今のスタイル。
// 見つからなければ、ここで落とす（undefined を渡すと applyTheme が何もせず、確かめが空になる）
function themeById(id: string) {
  const t = THEMES.find((x) => x.id === id);
  if (!t) throw new Error(`THEMES に ${id} が無い`);
  return t;
}
const NOREN = themeById('mint');
const KAITEN = themeById('cobalt');

describe(`application traffic under the ${SET} rules`, () => {
  it('create (with hostKey when the store supports it), guests join, profile update, leave and rejoin', async () => {
    const hostKey = 'h'.repeat(8) + Math.random().toString(36).slice(2).padEnd(24, 'q').slice(0, 24);
    const p = await party(2, { hostKey });
    const [h, g1, g2] = p.stores;
    expect(h.isHost.value).toBe(true);
    expect(g1.isHost.value).toBe(false);
    const meta = await adminGet(`rooms/${p.roomId}/meta`);
    expect(meta.hostUid).toBe(h.uid);
    const stored = await adminGet(`rooms/${p.roomId}/secret/hostKey`);
    expect(stored, 'secret/hostKey written in the creating update').toBe(hostKey);
    g1.updateProfile({ name: 'あたらしい名前です', avatar: 'ikura', device: 'phone' });
    await waitFor(() => h.members.value.find((m) => m.uid === g1.uid)?.avatar === 'ikura', 'profile update seen');
    g2.leave();
    await waitFor(() => h.members.value.length === 2, 'leave seen');
    await g2.join({ name: '戻った', avatar: 'kappa', device: 'pc' });
    await waitFor(() => h.members.value.length === 3, 'rejoin seen');
    noErrors(p.stores);
  });

  it('claimHost through openRoom + FirebaseAdapter: wrong key, right key, keyless room (PROTOCOL.md §3)', async () => {
    const hostKey = 'K'.repeat(8) + Math.random().toString(36).slice(2).padEnd(24, 'z').slice(0, 24);
    const p = await party(2, { hostKey });
    const [h, g1, g2] = p.stores;
    // 引きつぐ人の isHost を、毎回の値で記録する（新しい決まりの flash を見る）
    const seen: boolean[] = [];
    const metaSeen: string[] = [];
    const stop = effect(() => {
      seen.push(g1.isHost.value);
      metaSeen.push(g1.meta.value?.hostUid === g1.uid ? 'me' : 'host');
    });
    // 合わない合いことば: false、何も残らない、isHost は一度も true にならない
    const before = denials.length;
    expect(await g1.claimHost('W'.repeat(32))).toBe(false);
    await sleep(1600);
    const expected = denials.splice(before);
    if (SET === 'new') {
      // 決まりを見分ける読みこみ（secret/hostKey）と、はねられた 3 の update だけ
      expect(expected.length, 'denials on a wrong key under the new rules').toBeGreaterThan(0);
      for (const d of expected) expect(d).toMatch(/secret|update at \/rooms\/zzapp[a-z0-9]+ failed/);
    } else {
      expect(expected, 'no writes at all under the old rules').toEqual([]);
    }
    expect(seen.includes(true), `isHost on the claimer: ${seen.join(',')}`).toBe(false);
    // 新しい決まりでは、SDK が先に手元に当てるので meta は一瞬「自分」に見える。それでも isHost は true にならない
    orig.log(`[rules-app] ${SET}: claimer saw meta.hostUid ${metaSeen.join(' → ')}; isHost ${seen.join(' → ')}`);
    expect((await adminGet(`rooms/${p.roomId}/meta`)).hostUid).toBe(h.uid);
    expect(await adminGet(`rooms/${p.roomId}/secret/claim`)).toBeNull();
    expect(h.isHost.value).toBe(true);
    // 合う合いことば: true、席が移る、claim は残らない
    expect(await g1.claimHost(hostKey)).toBe(true);
    expect(g1.isHost.value).toBe(true);
    await waitFor(() => !h.isHost.value && g2.meta.value?.hostUid === g1.uid, 'hand-over seen by everyone');
    expect((await adminGet(`rooms/${p.roomId}/meta`)).hostUid).toBe(g1.uid);
    expect(await adminGet(`rooms/${p.roomId}/secret/claim`)).toBeNull();
    expect(await adminGet(`rooms/${p.roomId}/secret/hostKey`)).toBe(hostKey);
    stop();
    // 新しい進行役だけが進行の操作をできる（古い進行役の操作は何も書かない）
    await h.setMission('daimoku');
    g1.setLocked(true);
    await waitFor(() => g2.meta.value?.locked === true && !g2.canEdit.value && !h.canEdit.value, 'locked by the new host');
    expect(g2.meta.value?.mission).toBe('lobby');
    await g1.setMission('narabe');
    await waitFor(() => h.meta.value?.mission === 'narabe', 'mission by the new host');
    g1.setLocked(false);
    await waitFor(() => h.canEdit.value, 'unlocked');
    // すでに進行役: 書かずに true
    expect(await g1.claimHost('anything-at-all-x')).toBe(true);
    noErrors(p.stores);

    // 合いことばの無い部屋: どちらの決まりでも false、席は動かない
    const q = await party(1);
    const [qh, qg] = q.stores;
    const b2 = denials.length;
    expect(await qg.claimHost(hostKey)).toBe(false);
    await sleep(1600);
    const d2 = denials.splice(b2);
    for (const d of d2) expect(d).toMatch(/secret|update at \/rooms\/zzapp[a-z0-9]+ failed/);
    expect(qg.isHost.value).toBe(false);
    expect((await adminGet(`rooms/${q.roomId}/meta`)).hostUid).toBe(qh.uid);
    expect(await adminGet(`rooms/${q.roomId}/secret`)).toBeNull();
    noErrors(q.stores);
  }, 40000);

  it('cursors and locks (take, contend, refresh, release, leave)', async () => {
    const p = await party(2);
    const [h, g1, g2] = p.stores;
    for (let i = 0; i < 20; i += 1) {
      g1.moveCursor(100 + i * 10, 200 + i);
      g2.moveCursor(4000 - i, 3000 - i * 3);
      await sleep(30);
    }
    await waitFor(() => Object.keys(h.cursors.value).length === 2, 'cursors seen');
    g1.hideCursor();
    await waitFor(() => !h.cursors.value[g1.uid], 'cursor hidden');
    expect(g1.lock('layout')).toBe(true);
    expect(g1.lock('theme')).toBe(true);
    await waitFor(() => h.lockOwner('layout') === g1.uid, 'lock seen');
    expect(g2.lock('layout')).toBe(false);
    await sleep(6000); // a refresh (LOCK_REFRESH_MS = 5 s) goes out
    g1.unlock('layout');
    await waitFor(() => h.lockOwner('layout') === null, 'unlock seen');
    expect(g2.lock('layout')).toBe(true);
    await waitFor(() => h.lockOwner('layout') === g2.uid, 'g2 lock seen');
    g1.leave(); // releases theme lock, hides cursor, removes member
    await waitFor(() => h.lockOwner('theme') === null && h.members.value.length === 2, 'leave cleans up');
    expect(await adminGet(`rooms/${p.roomId}/locks/theme`)).toBeNull();
    noErrors(p.stores);
  }, 30000);

  it('votes, clearVotes, likes on and off', async () => {
    const p = await party(2);
    const [h, g1, g2] = p.stores;
    h.vote('title', 'toi');
    g1.vote('title', 'katari');
    g2.vote('orientation', 'portrait');
    g1.vote('orientation', 'landscape');
    await waitFor(() => Object.keys(h.votes.value.title).length === 2 && Object.keys(h.votes.value.orientation).length === 2, 'votes');
    g1.vote('title', null);
    await waitFor(() => Object.keys(h.votes.value.title).length === 1, 'vote withdrawn');
    h.clearVotes('title');
    h.clearVotes('orientation');
    await waitFor(() => Object.keys(g2.votes.value.title).length === 0 && Object.keys(g2.votes.value.orientation).length === 0, 'cleared');
    g1.toggleLike('noren');
    g2.toggleLike('noren');
    await waitFor(() => (h.likes.value.noren ?? []).length === 2, 'likes');
    g1.toggleLike('noren');
    g2.toggleLike('noren'); // last like on that target goes away
    await waitFor(() => (h.likes.value.noren ?? []).length === 0, 'likes removed');
    noErrors(p.stores);
  });

  it('every design operation, including transient drags, from three clients', async () => {
    const p = await party(2);
    const [a, b, c] = p.stores;
    const asset = await a.addAsset({ kind: 'drawing', label: 'まぐろ', mock: false }, tinyImages());
    await waitFor(() => p.stores.every((s) => s.assets.value.some((x) => x.id === asset)), 'asset seen');
    a.setTitleVariant('katari');
    b.applyPreset(LAYOUT_PRESETS[1]);
    c.setTypeScale(1.1);
    a.setFigureMaxScale(1.0);
    b.setFlag('anata', false);
    c.setFlag('participantNames', 'sushi');
    a.applyTheme(NOREN);
    await settle(p.stores);
    // transient layout drag (lock held), then the final value
    expect(b.lock('layout')).toBe(true);
    const base = b.design.value.layout as any;
    for (let i = 0; i < 25; i += 1) {
      const l = JSON.parse(JSON.stringify(base));
      if (Array.isArray(l.children) && l.children.length > 1) {
        const row = l.children.find((x: any) => x.dir === 'row') ?? l;
        if (row.weights) row.weights[0] = 1 + i / 25;
      }
      b.setLayout(l, { transient: true });
      await sleep(20);
    }
    b.setLayout(b.design.value.layout);
    b.unlock('layout');
    // transient theme knobs, then final
    expect(c.lock('theme')).toBe(true);
    for (let i = 0; i < 15; i += 1) {
      c.patchTheme({ shape: { radius: i * 2 } }, { transient: true });
      await sleep(20);
    }
    c.patchTheme({ palette: { accent: '#d7263d' }, shape: { radius: 30 } });
    c.unlock('theme');
    a.applyLook({ theme: KAITEN, typeScale: 0.9, figureMaxScale: 1.2 }, 'あかるく');
    await settle(p.stores);
    // slots and stickers
    c.setSlot('participant:A', asset);
    const sid = a.addSticker({ assetId: asset, anchor: 'page', x: 100, y: 120, w: 300 });
    expect(sid).not.toBeNull();
    await settle(p.stores);
    expect(b.lock(sid!)).toBe(true);
    for (let i = 0; i < 20; i += 1) {
      b.updateSticker(sid!, { x: 100 + i * 7, y: 120 + i * 3, rot: i - 10 }, { transient: true });
      await sleep(20);
    }
    b.updateSticker(sid!, { x: 500, rot: 15, w: 420, layer: 'back' });
    b.unlock(sid!);
    const sid2 = c.addSticker({ assetId: asset, anchor: 'toi', x: 1, y: 2, w: 100, layer: 'back' });
    await settle(p.stores);
    a.raiseSticker(sid!);
    await settle(p.stores);
    c.removeSticker(sid2!);
    a.setSlot('participant:A', null);
    a.setSlot('participant:B', asset);
    await settle(p.stores);
    const d = a.design.value;
    expect(d.titleVariant).toBe('katari');
    expect(d.stickers[sid!]).toMatchObject({ x: 500, rot: 15, layer: 'back' });
    expect(d.stickers[sid2!]).toBeUndefined();
    const raw = await adminGet(`rooms/${p.roomId}/design`);
    expect(typeof raw.layout).toBe('string');
    // remove the last sticker (design/stickers disappears entirely) and the last slot
    a.removeSticker(sid!);
    a.setSlot('participant:B', null);
    await settle(p.stores);
    expect(Object.keys(b.design.value.stickers)).toEqual([]);
    noErrors(p.stores);
  }, 40000);

  it('assets at the size limits: add (png and webp), src, loadOrig, rename, like, remove with sticker and slot', async () => {
    const p = await party(1);
    const [a, b] = p.stores;
    const big = imagesAtLimit('image/png');
    const id1 = await a.addAsset({ kind: 'drawing', label: 'まぐろの絵ですよ', mock: false, lineArt: true }, big);
    const id2 = await b.addAsset({ kind: 'request', label: 'のれん', mock: true, reqId: 'r1' }, imagesAtLimit('image/webp'));
    await waitFor(() => a.assets.value.length === 2 && b.assets.value.length === 2, 'assets seen', 30000);
    const stored = await adminGet(`rooms/${p.roomId}/assetOrig/${id1}/data`);
    expect(stored.length).toBe(big.orig.data.length);
    orig.log(`[rules-app] stored image string lengths: thumb ${big.thumb.length}, screen ${big.screen.data.length}, orig ${big.orig.data.length}`);
    const src = b.assetSrc(id1);
    await waitFor(() => src.value === big.screen.data, 'screen image loaded', 30000);
    expect(await b.loadOrig(id1)).toBe(big.orig.data);
    a.renameAsset(id1, 'まぐろ2');
    await waitFor(() => b.assets.value.find((x) => x.id === id1)?.label === 'まぐろ2', 'rename');
    b.toggleLike(id1);
    b.setSlot('participant:A', id1);
    const sid = b.addSticker({ assetId: id1, anchor: 'page', x: 10, y: 10, w: 200 });
    expect(sid).not.toBeNull();
    await settle(p.stores);
    a.removeAsset(id1);
    await waitFor(() => b.assets.value.length === 1 && Object.keys(b.design.value.stickers).length === 0, 'asset removed');
    expect(await adminGet(`rooms/${p.roomId}/assetData/${id1}`)).toBeNull();
    expect(await adminGet(`rooms/${p.roomId}/likes/${id1}`)).toBeNull();
    b.removeAsset(id2); // last asset: assets / assetData / assetOrig branches disappear
    await waitFor(() => a.assets.value.length === 0, 'last asset removed');
    expect(await adminGet(`rooms/${p.roomId}/assetOrig`)).toBeNull();
    noErrors(p.stores);
  }, 90000);

  it('requests (incl. trimming to REQUESTS_KEEP), options, art style, helper heartbeat', async () => {
    const p = await party(1);
    const [h, g] = p.stores;
    const id = g.request('  ' + 'あ'.repeat(100) + '  ', 'participant:A', { about: { part: 'heading' }, follow: { reqId: 'x', card: 1 } });
    const empty = g.request('', 'sticker');
    await waitFor(() => h.requests.value.some((r) => r.id === id) && h.requests.value.some((r) => r.id === empty), 'requests seen');
    h.updateRequest(id, { status: 'working', note: 'よみとっている' });
    h.updateRequest(empty, { status: 'error', error: 'x'.repeat(300) });
    h.publishOptions({ reqId: id, say: '3つ描いてみた', at: 0, cards: [{ kind: 'theme', label: 'あかるい', tokens: NOREN } as any] });
    await waitFor(() => !!g.options.value[id], 'options seen');
    h.updateRequest(id, { status: 'done', note: null as any });
    h.beatHelper(true);
    await waitFor(() => g.helperAlive.value, 'helper alive');
    h.beatHelper(false);
    await waitFor(() => !g.helperAlive.value, 'helper off');
    const asset = await g.addAsset({ kind: 'drawing', label: 'え', mock: false }, tinyImages());
    g.setArtStyle({ label: '太い線の絵', promptEn: 'thick lines, '.repeat(40), anchorAssetId: asset });
    await waitFor(() => h.artStyle.value?.label === '太い線の絵', 'art style');
    g.setArtStyle(null);
    await waitFor(() => h.artStyle.value === null, 'art style removed');
    for (let i = 0; i < REQUESTS_KEEP + 3; i += 1) {
      g.request(`r${i}`, 'theme');
      if (i % 10 === 9) await sleep(150);
    }
    await sleep(1500);
    const n = Object.keys((await adminGet(`rooms/${p.roomId}/requests`)) ?? {}).length;
    expect(n).toBeLessThanOrEqual(REQUESTS_KEEP);
    noErrors(p.stores);
  }, 40000);

  it('snapshots save / restore / remove (incl. trimming), undo, import / export, history trimming', async () => {
    const p = await party(1);
    const [a, b] = p.stores;
    a.applyTheme(NOREN);
    await settle(p.stores);
    const s1 = a.saveSnapshot('のれんの形');
    await waitFor(() => b.snapshots.value.some((s) => s.id === s1), 'snapshot seen');
    b.applyTheme(KAITEN);
    await settle(p.stores);
    b.restoreSnapshot(s1);
    await settle(p.stores);
    expect(a.design.value.theme.id).toBe(NOREN.id);
    expect(a.undo()).toBe(false); // a の色は、b が 2 回変えている
    expect(b.undo()).toBe(true); // undo the restore
    await settle(p.stores);
    expect(b.design.value.theme.id).toBe(KAITEN.id);
    // restore も restore の undo も、その前のデザインを自動で保存する（新しい順: 「元に戻す前のデザイン」「復元前のデザイン」）
    expect(a.snapshots.value.filter((s) => s.auto).map((s) => s.name)).toEqual(['元に戻す前のデザイン', '復元前のデザイン']);
    for (const snap of b.snapshots.value) b.removeSnapshot(snap.id); // last snapshot: branch disappears
    await waitFor(() => a.snapshots.value.length === 0, 'snapshot removed');
    const exported = a.exportDesign();
    b.applyPreset(LAYOUT_PRESETS[1]);
    await settle(p.stores);
    a.importDesign(exported.design);
    await settle(p.stores);
    expect(b.design.value.orientation).toBe(exported.design.orientation);
    // history trimming: alternate people and kinds so entries do not coalesce
    for (let i = 0; i < HISTORY_KEEP + 4; i += 1) {
      const who = i % 2 === 0 ? a : b;
      if (i % 3 === 0) who.applyTheme(i % 2 ? NOREN : KAITEN);
      else if (i % 3 === 1) who.setTitleVariant((['toi', 'ketsuron', 'katari'] as const)[i % 3]);
      else who.applyPreset(LAYOUT_PRESETS[i % 2]);
      await sleep(120);
    }
    await settle(p.stores, 800);
    const hist = (await adminGet(`rooms/${p.roomId}/history`)) ?? {};
    expect(Object.keys(hist).length).toBeLessThanOrEqual(HISTORY_KEEP);
    // undo until nothing is left
    let n = 0;
    while (a.undo() && n < HISTORY_KEEP + 5) {
      n += 1;
      await sleep(3300); // the store checks the entry before it applies (UNDO_CHECK_MS)
      if (n >= 3) break;
    }
    expect(n).toBeGreaterThan(0);
    // snapshot trimming
    for (let i = 0; i < SNAPSHOTS_KEEP + 2; i += 1) {
      a.saveSnapshot(`s${i}`, i % 2 === 0);
      if (i % 10 === 9) await sleep(300);
    }
    await sleep(1500);
    const snaps = Object.keys((await adminGet(`rooms/${p.roomId}/snapshots`)) ?? {}).length;
    expect(snaps).toBeLessThanOrEqual(SNAPSHOTS_KEEP);
    noErrors(p.stores);
  }, 90000);

  it('missions, timer, room lock, sealed pack (host only), guests blocked locally while locked', async () => {
    const p = await party(2);
    const [h, g1, g2] = p.stores;
    await h.setMission('daimoku', 8);
    await waitFor(() => g1.meta.value?.mission === 'daimoku' && (g1.meta.value?.missionEndsAt ?? 0) > 0, 'mission');
    await h.setMission('narabe', 0); // auto snapshot of the previous mission, no timer
    await waitFor(() => g1.meta.value?.mission === 'narabe', 'mission 2');
    h.addMinutes(3);
    await waitFor(() => (g2.meta.value?.missionEndsAt ?? 0) > 0, 'minutes added');
    h.addMinutes(-1);
    for (const m of ['funiki', 'sushi', 'shiage', 'lobby'] as const) await h.setMission(m);
    await waitFor(() => g2.meta.value?.mission === 'lobby', 'all missions');
    h.setLocked(true);
    await waitFor(() => g1.meta.value?.locked === true && !g1.canEdit.value, 'locked');
    g1.applyTheme(NOREN); // refused locally (no write)
    h.applyTheme(KAITEN); // host may still edit
    g1.vote('title', 'toi'); // votes still work
    await settle(p.stores);
    h.setLocked(false);
    await waitFor(() => g1.canEdit.value, 'unlocked');
    const key = newKey();
    const sealed = await sealPack({ v: 1 } as any, key).catch(() => ({ v: 1, iv: 'abc', data: 'def', at: 1 }) as any);
    h.setSealed(sealed);
    await waitFor(() => g2.sealed.value !== null, 'sealed');
    h.setSealed(null);
    await waitFor(() => g2.sealed.value === null, 'sealed removed');
    noErrors(p.stores);
  }, 30000);

  it('12/23 text edits: sealed under design/edits, own title (vote, decide, delete), undo, presence text', async () => {
    const p = await party(1, { textKey: newKey() });
    const [h, g] = p.stores;
    const pack = {
      v: 1, kind: 'dummy', name: 't',
      participants: { A: { letter: 'A', sushi: 'a' }, B: { letter: 'B', sushi: 'b' }, C: { letter: 'C', sushi: 'c' } },
      blocks: { title: { kind: 'title', id: 'title', variants: [{ id: 'toi', label: 'x', h1: ['orig'], h1Scale: 1, sub: '', lead: [] }], identity: [] } },
    } as any;
    expect(await g.setTexts([{ path: 'title/toi/h1', value: ['PLAINMARK', 'あ'.repeat(400)] }], pack)).toEqual({ ok: true, changed: 1 });
    await waitFor(() => !!h.textEdits.value['title/toi/h1'], 'edit visible');
    expect(await h.setTexts([{ path: 'title/toi/h1', value: ['PLAINMARK2'] }], pack)).toEqual({ ok: true, changed: 1 });
    await waitFor(() => g.textEdits.value['title/toi/h1']?.by === h.uid, 'second edit visible');
    expect(await g.setTexts([{ path: 'title/jibun', value: { h1: ['PLAINMARK3'], sub: '', lead: [] } }], pack)).toEqual({ ok: true, changed: 1 });
    await waitFor(() => h.hasOwnTitle.value, 'own title');
    g.vote('title', 'jibun');
    h.setTitleVariant('jibun');
    h.decide('title', 'jibun');
    g.setPresence({ tab: 'daimoku', text: 'title/toi' });
    await waitFor(() => g.meta.value?.decided?.title === 'jibun' && h.votes.value.title[g.uid] === 'jibun' && h.presence.value[g.uid]?.text === 'title/toi', 'own title used');
    expect(JSON.stringify(await adminGet(`rooms/${p.roomId}`))).not.toContain('PLAINMARK');
    expect(await h.setTexts([{ path: 'title/jibun', value: null }], pack)).toEqual({ ok: true, changed: 1 });
    await waitFor(() => !g.hasOwnTitle.value && g.design.value.titleVariant === 'toi' && !g.votes.value.title[g.uid], 'own title gone');
    expect(h.undo()).toBe(true);
    await waitFor(() => g.hasOwnTitle.value && g.design.value.titleVariant === 'jibun', 'delete undone');
    expect(await adminGet(`rooms/${p.roomId}/design/edits`)).not.toBeNull();
    // 場面の図の path（flow/cells/…・片方の向きだけの @landscape）も、往復して元に戻せる
    const tate = sceneSample();
    tate.kinds[0].name = ['a', 'b'];
    const scene = { ...pack, blocks: { ...pack.blocks, kekka: sceneSample() }, byOrientation: { portrait: { blocks: { kekka: tate } } } };
    const sceneKeys = ['kekka/flow/cells/screen/lines', 'kekka/kinds/k1/name@landscape', 'kekka/notes/n1/lines'];
    expect(await g.setTexts(sceneKeys.map((k) => ({ path: k.split('@')[0], value: ['PLAINMARK4'] })), scene)).toEqual({ ok: true, changed: 3 });
    await waitFor(() => sceneKeys.every((k) => k in h.textEdits.value), 'scene edits visible');
    expect(JSON.stringify(await adminGet(`rooms/${p.roomId}`))).not.toContain('PLAINMARK');
    expect(g.undo()).toBe(true);
    await waitFor(() => sceneKeys.every((k) => !(k in h.textEdits.value)), 'scene edits undone');
    // 上限いっぱい: 200 件 × 400 字を 1 回で、2 度（履歴に、前の 200 件の封も入る）
    const rows = Array.from({ length: 199 }, (_, i) => ({ key: '', text: `t${i}` }));
    const big = { ...pack, blocks: { ...pack.blocks, toi: { kind: 'text', id: 'toi', label: '', heading: [], headingLevel: 2, items: [{ t: 'rows', rows }] } } };
    h.setTitleVariant('toi');
    await g.setTexts([{ path: 'title/toi/h1', value: null }], pack);
    for (const c of ['あ', 'い']) expect(await g.setTexts(rows.map((_, i) => ({ path: `toi/items/0/rows/${i}/text`, value: c.repeat(400) })), big)).toEqual({ ok: true, changed: 199 });
    await waitFor(() => h.textEditsCount.value === 200 && Object.keys(h.textEdits.value).length === 200, 'full');
    orig.log('[size] design/edits', JSON.stringify(await adminGet(`rooms/${p.roomId}/design/edits`)).length);
    expect(g.undo()).toBe(true);
    await waitFor(() => String(h.textEdits.value['toi/items/0/rows/5/text']?.value).startsWith('あ'), 'full undone');
    noErrors(p.stores);
  }, 30000);

  it('12/22 fields: decide (title, orientation, undo), missionAt on a step change, art style with sampleId, orientation change moves stickers in one write', async () => {
    const p = await party(2);
    const [h, g1, g2] = p.stores;
    // 決定: タイトル・向き → 全員に届く。取り消すと、その話題だけ消える。最後の 1 つを消すと decided ごと無くなる
    h.decide('title', 'katari');
    h.decide('orientation', 'portrait');
    await waitFor(() => g1.meta.value?.decided?.title === 'katari' && g2.meta.value?.decided?.orientation === 'portrait', 'decided seen');
    expect((await adminGet(`rooms/${p.roomId}/meta/decided`))).toEqual({ title: 'katari', orientation: 'portrait' });
    h.decide('title', 'ketsuron');
    await waitFor(() => g1.meta.value?.decided?.title === 'ketsuron', 'decided again');
    h.decide('title', null);
    await waitFor(() => g2.meta.value?.decided?.title === undefined && g2.meta.value?.decided?.orientation === 'portrait', 'title undecided');
    h.decide('orientation', null);
    await waitFor(() => g1.meta.value?.decided === undefined, 'nothing decided');
    expect(await adminGet(`rooms/${p.roomId}/meta/decided`)).toBeNull();
    g1.decide('title', 'toi'); // メンバーは書かない（手元で止まる。拒否も出ない）
    await sleep(300);
    expect(await adminGet(`rooms/${p.roomId}/meta/decided`)).toBeNull();
    // ステップを進めると missionAt が書かれる。同じステップでタイマーをかけ直しても動かない
    await h.setMission('daimoku');
    await waitFor(() => (g1.meta.value?.missionAt ?? 0) > 0, 'missionAt');
    const at1 = (await adminGet(`rooms/${p.roomId}/meta/missionAt`)) as number;
    expect(typeof at1).toBe('number');
    await sleep(50);
    await h.setMission('daimoku', 3);
    await sleep(300);
    expect(await adminGet(`rooms/${p.roomId}/meta/missionAt`)).toBe(at1);
    await h.setMission('narabe');
    await waitFor(() => (g2.meta.value?.missionAt ?? 0) > at1, 'missionAt moved on');
    // タッチの棚: 見本の id つき → 外す → 絵にそろえる（anchorAssetId と sampleId の両方）
    g2.setArtStyle({ label: 'ねんど', promptEn: 'clay, '.repeat(30), sampleId: 'clay' });
    await waitFor(() => h.artStyle.value?.sampleId === 'clay' && g1.artStyle.value?.sampleId === 'clay', 'sampleId seen');
    expect(await adminGet(`rooms/${p.roomId}/artStyle/sampleId`)).toBe('clay');
    const asset = await g1.addAsset({ kind: 'drawing', label: 'え', mock: false }, tinyImages());
    g1.setArtStyle({ label: 'ねんど', promptEn: 'clay', anchorAssetId: asset, sampleId: 'watercolor' });
    await waitFor(() => h.artStyle.value?.sampleId === 'watercolor' && h.artStyle.value?.anchorAssetId === asset, 'anchor + sample');
    h.setArtStyle(null);
    await waitFor(() => g2.artStyle.value === null, 'art style removed');
    // 向きを変えるレイアウト: 紙から測った絵は、同じ書きこみで新しい紙へ移る（stickers が動く）
    const LAND = LAYOUT_PRESETS.find((x) => x.orientation === 'landscape')!;
    const PORT = LAYOUT_PRESETS.find((x) => x.orientation === 'portrait')!;
    h.applyPreset(LAND);
    await settle(p.stores);
    const sid = g1.addSticker({ assetId: asset, anchor: 'page', x: 3000, y: 1200, w: 300 })!;
    expect(sid).not.toBeNull();
    await settle(p.stores);
    const before = (await adminGet(`rooms/${p.roomId}/design/stickers/${sid}`)) as { x: number; y: number };
    g2.applyPreset(PORT);
    await settle(p.stores);
    expect(h.design.value.orientation).toBe('portrait');
    const after = (await adminGet(`rooms/${p.roomId}/design/stickers/${sid}`)) as { x: number; y: number };
    expect(after.x === before.x && after.y === before.y, `sticker moved: ${JSON.stringify(before)} → ${JSON.stringify(after)}`).toBe(false);
    expect(await adminGet(`rooms/${p.roomId}/design/orientation`)).toBe('portrait');
    // 元に戻すと、向きと絵の場所がいっしょに戻る
    expect(g2.undo()).toBe(true);
    await sleep(3500); // UNDO_CHECK_MS
    await settle(p.stores);
    expect(g1.design.value.orientation).toBe('landscape');
    expect(await adminGet(`rooms/${p.roomId}/design/stickers/${sid}`)).toMatchObject({ x: before.x, y: before.y });
    noErrors(p.stores);
  }, 40000);

  it('12/22 evening: a phone connected as a member\'s camera (members/$uid/owner) joins, adds a picture, leaves', async () => {
    const p = await party(1);
    const [h, g] = p.stores;
    const cam = open(p.roomId, 7);
    await waitFor(() => cam.s.phase.value === 'ready', 'camera ready');
    // 店がまだ owner を受けないあいだも、ふつうの join は通る（受けるようになったら、owner つきで書かれる）
    await cam.s.join({ name: g.me.value?.name ?? 'x', avatar: g.me.value?.avatar ?? 'ebi', device: 'phone', owner: g.uid } as any);
    await sleep(600);
    const raw = await adminGet(`rooms/${p.roomId}/members/${cam.s.uid}`);
    orig.log(`[rules-app] ${SET}: camera member written as ${JSON.stringify(raw)}`);
    expect(raw?.uid).toBe(cam.s.uid);
    if (raw?.owner !== undefined) expect(raw.owner).toBe(g.uid);
    const asset = await cam.s.addAsset({ kind: 'drawing', label: 'カメラの絵', mock: false }, tinyImages());
    await waitFor(() => h.assets.value.some((a) => a.id === asset), 'camera picture seen');
    cam.s.leave();
    await waitFor(async () => (await adminGet(`rooms/${p.roomId}/members/${cam.s.uid}`)) === null, 'camera left');
    noErrors([...p.stores, cam.s]);
  }, 30000);

  it('presence clean-up: destroy() and a dropped connection (server-side onDisconnect) remove member, cursor and locks', async () => {
    const p = await party(2);
    const [h, g1, g2] = p.stores;
    g1.moveCursor(10, 10);
    expect(g1.lock('theme')).toBe(true);
    const asset = await h.addAsset({ kind: 'upload', label: 'x', mock: false }, tinyImages());
    await waitFor(() => g2.assets.value.length === 1, 'asset');
    const sid = g2.addSticker({ assetId: asset, anchor: 'page', x: 1, y: 1, w: 100 })!;
    expect(g2.lock(sid)).toBe(true);
    g2.moveCursor(20, 20);
    await waitFor(() => Object.keys(h.cursors.value).length === 2 && h.lockOwner('theme') === g1.uid && h.lockOwner(sid) === g2.uid, 'presence');
    await sleep(400); // onDisconnect registrations reach the server
    // 1) a hard drop: the server runs the onDisconnect removals
    const m = await import('firebase/database');
    const db = (p.guests[0].a as any).r.db;
    m.goOffline(db);
    await waitFor(async () => (await adminGet(`rooms/${p.roomId}/members/${g1.uid}`)) === null, 'member removed by onDisconnect');
    await waitFor(async () => (await adminGet(`rooms/${p.roomId}/cursors/${g1.uid}`)) === null, 'cursor removed by onDisconnect');
    await waitFor(async () => (await adminGet(`rooms/${p.roomId}/locks/theme`)) === null, 'lock removed by onDisconnect');
    m.goOnline(db);
    await waitFor(() => h.members.value.length === 3, 'member back after reconnect', 15000);
    // 2) destroy(): client-side removes, then the connection closes
    g2.destroy();
    await waitFor(async () => (await adminGet(`rooms/${p.roomId}/members/${g2.uid}`)) === null, 'member removed on destroy');
    await waitFor(async () => (await adminGet(`rooms/${p.roomId}/locks/${sid}`)) === null, 'sticker lock removed on destroy');
    await waitFor(async () => (await adminGet(`rooms/${p.roomId}/cursors/${g2.uid}`)) === null, 'cursor removed on destroy');
    // every member gone: members branch disappears (the last child was removable)
    g1.leave();
    h.leave();
    await waitFor(async () => (await adminGet(`rooms/${p.roomId}/members`)) === null, 'members empty');
    expect(p.stores[0].lastError.value).toBeNull();
  }, 40000);

  it('random interleaved operations from three clients', async () => {
    const p = await party(2);
    const stores = p.stores;
    const assetIds: string[] = [];
    for (const s of stores) assetIds.push(await s.addAsset({ kind: 'upload', label: '絵', mock: false }, tinyImages()));
    await waitFor(() => stores.every((s) => s.assets.value.length === 3), 'assets');
    let seed = 7;
    const rnd = (n: number) => ((seed = (seed * 16807) % 2147483647) % n);
    const stickers: string[] = [];
    for (let i = 0; i < 160; i += 1) {
      const s = stores[rnd(3)];
      switch (rnd(14)) {
        case 0: s.applyTheme(THEMES[rnd(THEMES.length)]); break;
        case 1: s.applyPreset(LAYOUT_PRESETS[rnd(LAYOUT_PRESETS.length)]); break;
        case 2: s.patchTheme({ shape: { radius: rnd(40) } }, { transient: rnd(2) === 0 }); break;
        case 3: { const id = s.addSticker({ assetId: assetIds[rnd(3)], anchor: 'page', x: rnd(3000), y: rnd(2000), w: 100 + rnd(500) }); if (id) stickers.push(id); break; }
        case 4: if (stickers.length) s.updateSticker(stickers[rnd(stickers.length)], { x: rnd(3000), rot: rnd(90) }, { transient: rnd(2) === 0 }); break;
        case 5: if (stickers.length) s.removeSticker(stickers[rnd(stickers.length)]); break;
        case 6: if (stickers.length) s.raiseSticker(stickers[rnd(stickers.length)]); break;
        case 7: s.setSlot((['participant:A', 'participant:B'] as const)[rnd(2)], rnd(3) === 0 ? null : assetIds[rnd(3)]); break;
        case 8: s.moveCursor(rnd(4000), rnd(3000)); break;
        case 9: s.vote('title', (['toi', 'ketsuron', 'katari'] as const)[rnd(3)]); break;
        case 10: s.toggleLike(assetIds[rnd(3)]); break;
        case 11: s.setTypeScale(0.85 + rnd(7) * 0.05); break;
        case 12: { const id = ['layout', 'theme'][rnd(2)]; if (s.lock(id)) setTimeout(() => s.unlock(id), 50 + rnd(300)); break; }
        case 13: s.undo(); break;
      }
      await sleep(rnd(40));
    }
    await sleep(4000);
    await settle(stores, 500);
    noErrors(stores);
  }, 60000);

  it('the old room id is still usable after everyone reopens it (meta and design already exist)', async () => {
    const p = await party(1);
    const id = p.roomId;
    for (const c of opened.splice(0)) c.s.destroy();
    await sleep(1600);
    const again = open(id, 0, true); // the creator reopens with create: must not overwrite, must not be denied
    const guest = open(id, 5);
    await waitFor(() => again.s.phase.value === 'ready' && guest.s.phase.value === 'ready', 'reopened');
    expect(again.s.isHost.value).toBe(true);
    await again.s.join({ name: 'もどった', avatar: 'maguro', device: 'pc' });
    again.s.applyTheme(NOREN);
    await settle([again.s, guest.s]);
    noErrors([again.s, guest.s]);
  }, 20000);
});
