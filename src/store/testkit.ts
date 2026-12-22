/**
 * テスト用の道具（部屋を何人分も開く・小さな画像）。テストと確認ページからだけ使う。
 */
import type { CutoutResult } from '../contracts/assets.ts';
import { newRoomId } from '../contracts/room.ts';
import { LocalAdapter, MemoryHub } from './adapters/local.ts';
import { defaultDesign, openRoom } from './room.ts';
import type { RoomStoreX } from './room.ts';

/** 1×1 の透明な PNG */
export const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

export function tinyImages(): CutoutResult {
  const data = `data:image/png;base64,${PNG_1PX}`;
  return {
    thumb: data,
    screen: { mime: 'image/png', data, w: 1, h: 1 },
    orig: { mime: 'image/png', data, w: 1, h: 1 },
  };
}

/** 書きこみを数える adapter */
export class CountingAdapter extends LocalAdapter {
  writes: string[] = [];
  set(path: string, value: unknown): Promise<void> {
    this.writes.push(`set ${path}`);
    return super.set(path, value);
  }
  update(path: string, patch: Record<string, unknown>): Promise<void> {
    this.writes.push(`update ${path} ${Object.keys(patch).sort().join(',')}`);
    return super.update(path, patch);
  }
  remove(path: string): Promise<void> {
    this.writes.push(`remove ${path}`);
    return super.remove(path);
  }
}

export interface Party {
  hub: MemoryHub;
  roomId: string;
  host: RoomStoreX;
  guests: RoomStoreX[];
  adapters: CountingAdapter[];
  all: RoomStoreX[];
  settle(ms?: number): Promise<void>;
  destroy(): void;
}

/**
 * fn でした操作の履歴だけを消す（20 件・40 件をこえて押し出された、履歴を残さない版の人がした、と同じ状態）。
 * 「前の操作を元に戻しても、そのあとの、ほかの人の絵を巻きこまない」を確かめるため。
 */
export async function forgetHistory<T>(p: Party, fn: () => T): Promise<T> {
  await p.settle();
  const had = new Set(p.host.history.value.map((h) => h.id));
  const r = fn();
  await p.settle();
  for (const h of p.host.history.value) if (!had.has(h.id)) p.hub.poke(p.roomId, `history/${h.id}`, null);
  await p.settle();
  return r;
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * ホスト 1 人とゲスト n 人の部屋。uid は 'u0…'（ホスト）, 'u1…', 'u2…' の順に小さい。
 * join まで済ませる。
 */
export async function party(guests = 1, opts: { latency?: number; join?: boolean; textKey?: (i: number) => string | null } = {}): Promise<Party> {
  const hub = new MemoryHub({ latency: opts.latency ?? 0 });
  const roomId = newRoomId();
  const adapters: CountingAdapter[] = [];
  const mk = (i: number, create: boolean): RoomStoreX => {
    const adapter = new CountingAdapter({ hub });
    adapters.push(adapter);
    const uid = `u${i}`.padEnd(16, 'x');
    return openRoom({ adapter, roomId, uid, create: create ? { design: defaultDesign() } : undefined, textKey: opts.textKey?.(i) ?? null });
  };
  const host = mk(0, true);
  const settle = async (ms?: number) => {
    await sleep(ms ?? Math.max(5, (opts.latency ?? 0) * 3 + 5));
  };
  await settle();
  const gs: RoomStoreX[] = [];
  for (let i = 1; i <= guests; i += 1) gs.push(mk(i, false));
  await settle();
  const all = [host, ...gs];
  if (opts.join !== false) {
    const avatars = ['maguro', 'ebi', 'tamago', 'ikura', 'kappa'] as const;
    for (let i = 0; i < all.length; i += 1) {
      await all[i].join({ name: `人${i}`, avatar: avatars[i % avatars.length], device: 'pc' });
    }
    await settle();
  }
  return {
    hub,
    roomId,
    host,
    guests: gs,
    adapters,
    all,
    settle,
    destroy: () => all.forEach((s) => s.destroy()),
  };
}
