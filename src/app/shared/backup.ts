/**
 * この端末の控え（進行役の端末だけ・自動）。部屋ごとに 2 世代（最新と 1 つ前）を IndexedDB にしまう。
 *
 * なぜ: 部屋（データベース）が消えたり、こわされたりしても、進行役のパソコンに作品がのこっていれば戻せる。
 *
 * - データベース名は `sushi-studio-backup`。中身は store.exportProject() の形（ProjectFile）そのまま。
 * - とる時: ミッションが変わったとき、それと 4 分ごと（デザインか素材が前の控えから変わっていたら）。
 *   手があいたとき（requestIdleCallback、無ければ setTimeout）に動かし、画面を止めない。
 * - 失敗しても画面には何も出さない（console.warn だけ）。
 * - 14 日より古い控えは、起動のときに消す。
 * - 読みこんだ控えは、形を確かめてから返す（こわれていたら null。落ちない）。
 */
import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { ProjectFile, RoomStore } from '../../contracts/store.ts';
import { openKV, type KV } from '../../store/idb.ts';

export const BACKUP_DB = 'sushi-studio-backup';
export const BACKUP_KEEP = 2;
export const BACKUP_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
export const BACKUP_EVERY_MS = 4 * 60 * 1000;

export interface BackupInfo {
  roomId: string;
  at: number;
  /** 控えに入っている絵（素材）の数 */
  assets: number;
}

const INDEX = 'index';
const dataKey = (roomId: string, at: number) => `b:${roomId}:${at}`;

function readIndex(v: unknown): BackupInfo[] {
  if (!Array.isArray(v)) return [];
  const out: BackupInfo[] = [];
  for (const x of v) {
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>;
    if (typeof o.roomId !== 'string' || o.roomId.length > 64) continue;
    if (typeof o.at !== 'number' || !Number.isFinite(o.at)) continue;
    const assets = typeof o.assets === 'number' && Number.isFinite(o.assets) && o.assets >= 0 ? Math.floor(o.assets) : 0;
    out.push({ roomId: o.roomId, at: o.at, assets });
  }
  return out;
}

/** 控えとして読めるか（中身の細かい検査は importProject がする。ここでは形だけ） */
export function looksLikeProject(v: unknown): v is ProjectFile {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return o.app === 'sushi-studio' && o.v === 1 && !!o.design && typeof o.design === 'object' && (o.assets === undefined || Array.isArray(o.assets));
}

export interface BackupBox {
  list(roomId: string): Promise<BackupInfo[]>;
  save(roomId: string, file: ProjectFile, now?: number): Promise<BackupInfo | null>;
  load(roomId: string, at: number): Promise<ProjectFile | null>;
  /** 古い控えを消す。消した数 */
  prune(now?: number): Promise<number>;
}

/** 控えの箱を開く。IndexedDB が使えなければ null（何もとらない） */
export function openBackupBox(kv: KV | null = openKV(BACKUP_DB)): BackupBox | null {
  if (!kv) return null;
  // 同じ箱への書きこみは 1 つずつ（目次を取りちがえない）
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const p = chain.then(fn, fn);
    chain = p.catch(() => undefined);
    return p;
  };
  const index = async () => readIndex(await kv.get(INDEX));

  return {
    async list(roomId) {
      const all = await index();
      return all.filter((x) => x.roomId === roomId).sort((a, b) => b.at - a.at);
    },
    save(roomId, file, now = Date.now()) {
      return serial(async () => {
        const assets = Array.isArray(file.assets) ? file.assets.length : 0;
        const info: BackupInfo = { roomId, at: now, assets };
        if (!(await kv.set(dataKey(roomId, now), file))) return null;
        const all = (await index()).filter((x) => !(x.roomId === roomId && x.at === now));
        const mine = [info, ...all.filter((x) => x.roomId === roomId).sort((a, b) => b.at - a.at)];
        const keep = mine.slice(0, BACKUP_KEEP);
        const drop = mine.slice(BACKUP_KEEP);
        await kv.set(INDEX, [...all.filter((x) => x.roomId !== roomId), ...keep]);
        for (const d of drop) await kv.del(dataKey(d.roomId, d.at));
        return info;
      });
    },
    async load(roomId, at) {
      const v = await kv.get(dataKey(roomId, at));
      return looksLikeProject(v) ? v : null;
    },
    prune(now = Date.now()) {
      return serial(async () => {
        const all = await index();
        const old = all.filter((x) => now - x.at > BACKUP_MAX_AGE_MS);
        if (old.length === 0) return 0;
        await kv.set(
          INDEX,
          all.filter((x) => !old.includes(x)),
        );
        for (const d of old) await kv.del(dataKey(d.roomId, d.at));
        return old.length;
      });
    },
  };
}

// ───── 自動でとる ─────

let sharedBox: BackupBox | null | undefined;
function box(): BackupBox | null {
  if (sharedBox === undefined) sharedBox = openBackupBox();
  return sharedBox;
}

/** いちばん新しい控え（引き出しに出す）。まだ読んでいなければ null */
const latestSig = signal<BackupInfo | null>(null);
export const latestBackup: ReadonlySignal<BackupInfo | null> = latestSig;

export async function refreshLatest(roomId: string): Promise<BackupInfo | null> {
  const b = box();
  if (!b) return null;
  try {
    const l = (await b.list(roomId))[0] ?? null;
    latestSig.value = l;
    return l;
  } catch {
    return null;
  }
}

/** いまの形の指紋（デザインと素材の id）。前の控えと同じなら、4 分ごとの控えはとらない */
function fingerprint(store: RoomStore): string {
  try {
    return JSON.stringify(store.design.peek()) + '|' + store.assets.peek().map((a) => a.id).join(',');
  } catch {
    return String(Math.random());
  }
}

const idle = (fn: () => void): void => {
  const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (typeof ric === 'function') ric(fn, { timeout: 5000 });
  else setTimeout(fn, 200);
};

/**
 * いま控えをとる（手があいたとき）。とれたら控えの情報、とれなければ null。画面には何も出さない。
 */
export function backupNow(store: RoomStore): Promise<BackupInfo | null> {
  const b = box();
  if (!b) return Promise.resolve(null);
  return new Promise((resolve) => {
    idle(() => {
      void (async () => {
        try {
          const file = await store.exportProject();
          const info = await b.save(store.roomId, file);
          if (info) latestSig.value = info;
          resolve(info);
        } catch (e) {
          console.warn('[backup] 控えをとれなかった', e);
          resolve(null);
        }
      })();
    });
  });
}

/** 控えから読む（形を確かめる）。無い・こわれていれば null */
export async function loadBackup(roomId: string, at: number): Promise<ProjectFile | null> {
  const b = box();
  if (!b) return null;
  try {
    return await b.load(roomId, at);
  } catch {
    return null;
  }
}

/**
 * 自動の控えを始める（進行役の端末だけで呼ぶ。スマホの画面では呼ばない）。止める関数を返す。
 * isHost は毎回見る（引きつがれたら、とるのをやめる）。
 */
export function startAutoBackup(store: RoomStore, opts: { every?: number } = {}): () => void {
  const b = box();
  if (!b) return () => undefined;
  let stopped = false;
  let lastPrint = '';
  let busy = false;
  const take = async (force: boolean) => {
    if (stopped || busy || !store.isHost.peek() || store.phase.peek() !== 'ready') return;
    const fp = fingerprint(store);
    if (!force && fp === lastPrint) return;
    busy = true;
    try {
      const info = await backupNow(store);
      if (info) lastPrint = fp;
    } finally {
      busy = false;
    }
  };
  void b.prune().catch(() => 0);
  void refreshLatest(store.roomId);
  const iv = setInterval(() => void take(false), opts.every ?? BACKUP_EVERY_MS);
  let lastMission = store.meta.peek()?.mission ?? null;
  const off = store.meta.subscribe((m) => {
    const mission = m?.mission ?? null;
    if (mission && lastMission && mission !== lastMission) void take(true);
    lastMission = mission;
  });
  return () => {
    stopped = true;
    clearInterval(iv);
    off();
  };
}

/** テスト用: 箱を差しかえる */
export function __setBackupBox(b: BackupBox | null | undefined): void {
  sharedBox = b;
  latestSig.value = null;
}
