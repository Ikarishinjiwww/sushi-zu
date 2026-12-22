/**
 * 起動まわりの純粋な処理と、この端末に覚えること（localStorage は必ず try/catch で包む）。
 *
 * - どの部屋か・どの Firebase か・鍵: すべて URL の # の後ろ（parseLink）。
 * - だれか（uid）: getUid()。開発のときだけ ?as=<uid> で別の人のふりができる（e2e 用）。
 * - その部屋に入ったときの呼び名とすし: 部屋 × uid ごとに覚える（読みこみ直しても同じ人で入り直すため）。
 */
import { HOST_AVATAR, SUSHI_AVATARS, isRoomId, newRoomId, type SushiAvatar } from '../contracts/room.ts';
import type { Profile, RoomLink } from '../contracts/store.ts';
import type { FirebaseConfig } from '../contracts/sync.ts';
import { encodeFirebase, formatLink, getUid, loadProfile, newKey, parseLink } from '../store/index.ts';

export const NAME_MAX = 8;
const P = 'sushi-studio:app:';

// ───── 保存（こけても動く） ─────

const memory = new Map<string, string>();

export function readLocal(key: string): string | null {
  try {
    const v = globalThis.localStorage?.getItem(P + key);
    if (typeof v === 'string') return v;
  } catch {
    /* 下へ */
  }
  return memory.get(P + key) ?? null;
}

export function writeLocal(key: string, value: string | null): void {
  if (value === null) memory.delete(P + key);
  else memory.set(P + key, value);
  try {
    if (value === null) globalThis.localStorage?.removeItem(P + key);
    else globalThis.localStorage?.setItem(P + key, value);
  } catch {
    /* このページの中だけ覚える */
  }
}

export function readJson(key: string): unknown {
  const v = readLocal(key);
  if (v === null) return null;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
}

// ───── だれか ─────

const UID_RE = /^[a-z][a-z0-9]{15}$/;

/** 開発のときだけ ?as= を読む（公開したページでは、ほかの人になりすませない） */
export function resolveUid(search: string = typeof location !== 'undefined' ? location.search : ''): string {
  if (import.meta.env.DEV) {
    try {
      const as = new URLSearchParams(search).get('as');
      if (as && UID_RE.test(as)) return as;
    } catch {
      /* 下へ */
    }
  }
  return getUid();
}

// ───── 呼び名とすし ─────

export function cleanName(v: unknown): string {
  if (typeof v !== 'string') return '';
  // 制御文字を落とし、空白をつめる
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, NAME_MAX).join('');
}

export function isAvatar(v: unknown): v is SushiAvatar {
  // ホストだけのシャリも通す（ホストが読み込み直したとき、同じアバターで入り直せるように。ホストかどうかは店が見る）
  return v === HOST_AVATAR || (typeof v === 'string' && (SUSHI_AVATARS as readonly string[]).includes(v));
}

export function readProfileLike(v: unknown): Profile | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const name = cleanName(o.name);
  if (!name || !isAvatar(o.avatar)) return null;
  return { name, avatar: o.avatar, device: o.device === 'phone' ? 'phone' : 'pc' };
}

/** その部屋に、この uid で入ったときの呼び名とすし（入ったことがなければ null） */
export function joinedProfile(roomId: string, uid: string): Profile | null {
  return readProfileLike(readJson(`joined:${roomId}:${uid}`));
}

export function rememberJoined(roomId: string, uid: string, p: Profile | null): void {
  writeLocal(`joined:${roomId}:${uid}`, p ? JSON.stringify(p) : null);
}

/** 入る画面に、はじめに入れておく呼び名とすし */
export function prefillProfile(roomId: string, uid: string): { name: string; avatar: SushiAvatar | null } {
  const p = joinedProfile(roomId, uid) ?? readProfileLike(safeCall(loadProfile));
  return { name: p?.name ?? '', avatar: p?.avatar ?? null };
}

function safeCall<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null;
  }
}

// ───── 部屋を作った印（作った人は、読みこみ直しても作る役のまま） ─────

export function markCreated(roomId: string): void {
  writeLocal(`created:${roomId}`, '1');
}
export function wasCreated(roomId: string): boolean {
  return readLocal(`created:${roomId}`) === '1';
}

// ───── Firebase の設定 ─────

const PROBE_ROOM = 'a'.repeat(20);

/** 設定を、招待リンクと同じ検査に通す（通らなければ null） */
export function checkFirebase(cfg: Partial<FirebaseConfig> | null | undefined): FirebaseConfig | null {
  if (!cfg || typeof cfg.apiKey !== 'string' || typeof cfg.databaseURL !== 'string' || typeof cfg.projectId !== 'string') return null;
  try {
    const f = encodeFirebase({ apiKey: cfg.apiKey.trim(), databaseURL: cfg.databaseURL.trim(), projectId: cfg.projectId.trim() });
    return parseLink(`r=${PROBE_ROOM}&f=${f}`)?.firebase ?? null;
  } catch {
    return null;
  }
}

/** # の後ろの f= だけを読む（部屋がまだ無いリンク: 進行役に渡す「部屋をつくる」ためのリンク） */
export function firebaseFromHash(hash: string): FirebaseConfig | null {
  try {
    const f = new URLSearchParams(hash.replace(/^#/, '')).get('f');
    if (!f || f.length > 1000) return null;
    return parseLink(`r=${PROBE_ROOM}&f=${f}`)?.firebase ?? null;
  } catch {
    return null;
  }
}

/**
 * 貼りつけた設定を読む。Firebase の画面からそのままコピーした
 *   const firebaseConfig = { apiKey: "…", authDomain: "…", databaseURL: "…", projectId: "…", … };
 * でも、JSON でもよい。読めなければ、なぜかを返す。
 */
export function parseFirebaseSnippet(text: string): { ok: true; config: FirebaseConfig } | { ok: false; reason: string } {
  const src = typeof text === 'string' ? text.slice(0, 5000) : '';
  if (!src.trim()) return { ok: false, reason: '設定がまだ貼り付けられていません' };
  const pick = (key: string): string | undefined => {
    const re = new RegExp(`["']?\\b${key}\\b["']?\\s*:\\s*(["'\`])([^"'\`]*)\\1`);
    const m = re.exec(src);
    return m ? m[2] : undefined;
  };
  const apiKey = pick('apiKey');
  const databaseURL = pick('databaseURL');
  const projectId = pick('projectId');
  if (!apiKey || !projectId) return { ok: false, reason: 'apiKey と projectId が見つかりません。firebaseConfig の { } の中をすべてコピーしてください' };
  if (!databaseURL) return { ok: false, reason: 'databaseURL が見つかりません。Realtime Database を作成してから、設定をコピーし直してください' };
  const config = checkFirebase({ apiKey, databaseURL, projectId });
  if (!config) return { ok: false, reason: '設定の形式が正しくありません。databaseURL は https:// で始まる値です' };
  return { ok: true, config };
}

export function storedFirebase(): FirebaseConfig | null {
  const v = readJson('firebase');
  return v && typeof v === 'object' ? checkFirebase(v as Partial<FirebaseConfig>) : null;
}

export function storeFirebase(cfg: FirebaseConfig | null): void {
  writeLocal('firebase', cfg ? JSON.stringify({ apiKey: cfg.apiKey, databaseURL: cfg.databaseURL, projectId: cfg.projectId }) : null);
}

// ───── 新しい部屋 ─────

export function newRoomLink(firebase: FirebaseConfig | null): RoomLink {
  return { roomId: newRoomId(), firebase, key: newKey(), mode: null };
}

/** # を部屋のリンクに書きかえる（読みこみ直さない。?as= などの ? の後ろは残す） */
export function writeHash(link: RoomLink): void {
  const url = `${location.pathname}${location.search}#${formatLink(link)}`;
  try {
    history.replaceState(null, '', url);
  } catch {
    location.hash = formatLink(link);
  }
}

/** 入口へ（# を消して読みこみ直す） */
export function goLanding(): void {
  try {
    location.assign(`${location.pathname}${location.search}`);
  } catch {
    location.hash = '';
    location.reload();
  }
}

export { isRoomId };

// ───── 画面の形 ─────

/** スマホとして入るか（細くて、指でさわる画面） */
export function detectDevice(): 'pc' | 'phone' {
  try {
    const coarse = matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
    const narrow = Math.min(window.innerWidth, window.innerHeight) < 600;
    return coarse && narrow ? 'phone' : 'pc';
  } catch {
    return 'pc';
  }
}

/**
 * スマホの部屋にするか。端末で決める（スマホを横にしても替えない）。
 * パソコン（マウスがある端末）は、窓をとても細くしたときだけスマホの形にする。
 */
export function phoneLayout(o: { device: 'pc' | 'phone'; cam: boolean; touchFirst: boolean; width: number }): boolean {
  return o.device === 'phone' || o.cam || (!o.touchFirst && o.width < PHONE_LAYOUT_MAX_W);
}

/** 指で使うのが主な端末か（マウスやペンが無い） */
export function isTouchFirst(): boolean {
  try {
    return matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
  } catch {
    return false;
  }
}

/** パソコンの部屋の画面が入らない幅（ここより狭ければスマホの画面にする） */
export const PHONE_LAYOUT_MAX_W = 760;
