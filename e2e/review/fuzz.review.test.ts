/**
 * レビュー: 3〜4 人が同時にランダムな操作をして、全員のデザインが同じになるか（MemoryHub、遅れあり・回線切れあり）。
 *   npx vitest run --config e2e/review/vitest.review.config.mjs e2e/review/fuzz.review.test.ts
 * SEED=123 OPS=400 で変えられる。
 */
import { describe, expect, it } from 'vitest';
import { LocalAdapter, MemoryHub } from '../../src/store/adapters/local.ts';
import { defaultDesign, openRoom } from '../../src/store/room.ts';
import type { RoomStoreX } from '../../src/store/room.ts';
import { newRoomId } from '../../src/contracts/room.ts';
import { normalizeDesign } from '../../src/contracts/design.ts';
import { THEMES } from '../../src/presets/themes.ts';
import { LAYOUT_PRESETS } from '../../src/presets/layouts.ts';
import { tinyImages } from '../../src/store/testkit.ts';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 0x100000000;
  };
}

export async function runFuzz(opts: { seed: number; ops: number; clients: number; latency: number; offline: boolean; undo: boolean; restore: boolean }) {
  const r = rng(opts.seed);
  const pick = <T,>(a: T[]): T => a[Math.floor(r() * a.length)];
  const hub = new MemoryHub({ latency: opts.latency });
  const roomId = newRoomId();
  const adapters: LocalAdapter[] = [];
  const stores: RoomStoreX[] = [];
  const errors: string[] = [];
  const origWarn = console.warn;
  console.warn = (...a: unknown[]) => { errors.push(a.map(String).join(' ')); };
  try {
    for (let i = 0; i < opts.clients; i += 1) {
      const a = new LocalAdapter({ hub });
      adapters.push(a);
      stores.push(openRoom({ adapter: a, roomId, uid: `u${i}`.padEnd(16, 'x'), create: i === 0 ? { design: defaultDesign() } : undefined }));
      await sleep(opts.latency * 3 + 10);
    }
    const av = ['maguro', 'ebi', 'tamago', 'ikura', 'kappa'] as const;
    for (let i = 0; i < stores.length; i += 1) await stores[i].join({ name: `p${i}`, avatar: av[i], device: 'pc' });
    await sleep(opts.latency * 3 + 20);
    const assetIds: string[] = [];
    for (let i = 0; i < 3; i += 1) assetIds.push(await stores[0].addAsset({ kind: 'upload', label: `a${i}`, mock: false }, tinyImages()));
    await sleep(opts.latency * 3 + 20);
    const offline = new Set<number>();
    const log: string[] = [];
    for (let n = 0; n < opts.ops; n += 1) {
      const i = Math.floor(r() * stores.length);
      const s = stores[i];
      const d = s.design.peek();
      const stickers = Object.keys(d.stickers);
      const op = r();
      let what = '';
      if (opts.offline && op < 0.03) {
        const on = offline.has(i);
        hub.setOnline(adapters[i], on);
        if (on) offline.delete(i); else offline.add(i);
        what = on ? 'online' : 'offline';
      } else if (op < 0.12) { const t = pick(THEMES); s.applyTheme(t); what = `theme ${t.id}`; }
      else if (op < 0.18) { const p = pick(LAYOUT_PRESETS); s.applyPreset(p); what = `preset ${p.id ?? p.name}`; }
      else if (op < 0.26) {
        // つまみのドラッグ: ロック → transient → 最後
        if (s.lock('theme')) {
          const k = 2 + Math.floor(r() * 4);
          for (let j = 0; j < k; j += 1) { s.patchTheme({ ink: { line: 4 + Math.floor(r() * 8) } } as never, { transient: true }); await sleep(r() * 40); }
          s.patchTheme({ ink: { line: 4 + Math.floor(r() * 8) } } as never);
          s.unlock('theme');
          what = 'patchTheme drag';
        }
      } else if (op < 0.34) {
        if (s.lock('layout')) {
          const p = pick(LAYOUT_PRESETS).layout;
          s.setLayout(p, { transient: true }); await sleep(r() * 60);
          s.setLayout(pick(LAYOUT_PRESETS.filter((x) => x.orientation === d.orientation)).layout);
          s.unlock('layout');
          what = 'layout drag';
        }
      } else if (op < 0.40) { s.setTypeScale(0.85 + Math.round(r() * 6) * 0.05); what = 'type'; }
      else if (op < 0.44) { s.setFlag('anata', r() < 0.5); what = 'flag'; }
      else if (op < 0.48) { s.setTitleVariant(pick(['toi', 'ketsuron', 'katari'] as const)); what = 'title'; }
      else if (op < 0.58) { const id = s.addSticker({ assetId: pick(assetIds), anchor: 'poster', x: Math.round(r() * 3000), y: Math.round(r() * 2000), w: 300 } as never); what = `add ${id}`; }
      else if (op < 0.74 && stickers.length) {
        const id = pick(stickers);
        if (s.lock(id)) {
          const k = 2 + Math.floor(r() * 5);
          for (let j = 0; j < k; j += 1) { s.updateSticker(id, { x: Math.round(r() * 3000), y: Math.round(r() * 2000) }, { transient: true }); await sleep(r() * 50); }
          s.updateSticker(id, { x: Math.round(r() * 3000) });
          s.unlock(id);
          what = `drag ${id}`;
        }
      } else if (op < 0.79 && stickers.length) { const id = pick(stickers); if (!s.lockOwner(id)) { s.removeSticker(id); what = `rm ${id}`; } }
      else if (op < 0.82 && stickers.length) { s.raiseSticker(pick(stickers)); what = 'raise'; }
      else if (op < 0.86) { s.saveSnapshot(`s${n}`); what = 'snap'; }
      else if (opts.restore && op < 0.90 && s.snapshots.peek().length) { const sn = pick(s.snapshots.peek()); s.restoreSnapshot(sn.id); what = `restore ${sn.id}`; }
      else if (opts.undo && op < 0.97) { what = `undo ${s.undo()}`; }
      log.push(`${n} c${i} ${what}`);
      if (r() < 0.5) await sleep(r() * 30);
    }
    for (const i of offline) hub.setOnline(adapters[i], true);
    await sleep(opts.latency * 10 + 4500); // undo の確かめ（3 秒）とロックのゆとり
    const server = normalizeDesign(hub.peek(roomId, 'design'), defaultDesign());
    const views = stores.map((s) => JSON.stringify(s.design.peek()));
    return { server: JSON.stringify(server), views, errors, log, stores };
  } finally {
    console.warn = origWarn;
    for (const s of stores) s.destroy();
  }
}

describe('review: multi-client convergence (memory hub)', () => {
  const seeds = (process.env.SEEDS ?? '1,2,3,4,5,6').split(',').map(Number);
  const ops = Number(process.env.OPS ?? 250);
  for (const seed of seeds) {
    it(`seed ${seed}: everyone converges (latency 15ms, offline toggles, undo, restore)`, async () => {
      const res = await runFuzz({ seed, ops, clients: 4, latency: 15, offline: true, undo: true, restore: true });
      const diverged = res.views.map((v, i) => (v === res.server ? null : i)).filter((x) => x !== null);
      if (diverged.length) {
        console.log('DIVERGED clients', diverged, '\nlast ops:\n' + res.log.slice(-25).join('\n'));
        const a = JSON.parse(res.server), b = JSON.parse(res.views[diverged[0]!]);
        for (const k of Object.keys(a)) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) console.log('key differs:', k, JSON.stringify(a[k]).slice(0, 300), '\n vs ', JSON.stringify(b[k]).slice(0, 300));
      }
      expect(diverged).toEqual([]);
    });
  }
});
