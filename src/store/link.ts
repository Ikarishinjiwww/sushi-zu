/**
 * 招待リンク。すべて # の後ろ（サーバーには送られない）。
 *   #r=<部屋>&f=<base64url(JSON [apiKey, databaseURL, projectId])>&k=<base64url 32byte>&m=cam&h=<英数字 32 文字>
 *   スマホをカメラとしてつなぐリンク（m=cam）には、つなぐ相手も入る: &o=<uid>&on=<名前>&oa=<アイコン>
 * こわれた部分は落とす（例外を投げない）。部屋が読めなければ null。
 * h=（進行役の合いことば）は進行役用のリンクにだけ入る。招待の URL（inviteUrl）には、渡されても絶対に入れない。
 */
import { HOST_KEY_LEN, isRoomId } from '../contracts/room.ts';
import type { SushiAvatar } from '../contracts/room.ts';
import type { RoomLink } from '../contracts/store.ts';
import type { FirebaseConfig } from '../contracts/sync.ts';
import { isAvatar } from './sanitize.ts';
import { b64urlToBytes, bytesToB64url, fromUtf8, utf8 } from './b64.ts';

const MAX_HASH = 4000;

export function isKey(k: unknown): k is string {
  if (typeof k !== 'string' || k.length !== 43) return false;
  const b = b64urlToBytes(k);
  return b !== null && b.length === 32;
}

function isDatabaseUrl(u: unknown): u is string {
  if (typeof u !== 'string' || u.length > 300) return false;
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && url.hostname.includes('.') && url.username === '' && url.password === '';
  } catch {
    return false;
  }
}

function readFirebase(f: string | null): FirebaseConfig | null {
  if (!f || f.length > 1000) return null;
  const bytes = b64urlToBytes(f);
  if (!bytes) return null;
  const text = fromUtf8(bytes);
  if (text === null) return null;
  let arr: unknown;
  try {
    arr = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(arr) || arr.length < 3) return null;
  const [apiKey, databaseURL, projectId] = arr as unknown[];
  if (typeof apiKey !== 'string' || !/^[A-Za-z0-9_-]{10,100}$/.test(apiKey)) return null;
  if (!isDatabaseUrl(databaseURL)) return null;
  if (typeof projectId !== 'string' || !/^[a-z0-9-]{1,100}$/.test(projectId)) return null;
  return { apiKey, databaseURL: databaseURL.replace(/\/+$/, ''), projectId };
}

const HOST_KEY_RE = new RegExp(`^[A-Za-z0-9]{${HOST_KEY_LEN}}$`);

/** 進行役の合いことばの形（英数字 32 文字） */
export function isHostKey(h: unknown): h is string {
  return typeof h === 'string' && HOST_KEY_RE.test(h);
}

/** 新しい合いことば（crypto.getRandomValues で英数字 32 文字。かたよりを出さないため、62 の倍数をこえる値は捨てる） */
export function newHostKey(): string {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  while (out.length < HOST_KEY_LEN) {
    const buf = new Uint8Array(64);
    crypto.getRandomValues(buf);
    for (const b of buf) {
      if (b >= 248) continue; // 248 = 62 × 4
      out += A[b % 62];
      if (out.length === HOST_KEY_LEN) break;
    }
  }
  return out;
}

/** location.hash（# はあってもなくてもよい）から読む */
export function parseLink(hash: string): RoomLink | null {
  if (typeof hash !== 'string' || hash.length > MAX_HASH) return null;
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(hash.replace(/^#/, ''));
  } catch {
    return null;
  }
  const roomId = params.get('r');
  if (!isRoomId(roomId)) return null;
  const k = params.get('k');
  const h = params.get('h');
  const link: RoomLink = {
    roomId,
    firebase: readFirebase(params.get('f')),
    key: isKey(k) ? k : null,
    mode: params.get('m') === 'cam' ? 'cam' : null,
  };
  // 合いことばは、あるときだけ入れる（形がちがえば無いものとして読む）
  if (isHostKey(h)) link.host = h;
  // つなぐ相手は、カメラのリンクのときだけ。3 つがそろって形が正しいときだけ（どれかおかしければ、ふつうの招待）
  if (link.mode === 'cam') {
    const owner = readOwner(params.get('o'), params.get('on'), params.get('oa'));
    if (owner) link.owner = owner;
  }
  return link;
}

const OWNER_UID_RE = /^[a-z][a-z0-9]{15}$/;
/** 名前は 8 字まで。制御文字・前後の空白は落とす。空になれば null */
function ownerName(v: string | null): string | null {
  if (typeof v !== 'string') return null;
  const t = [...v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '').trim()].slice(0, 8).join('');
  return t.length > 0 ? t : null;
}
function readOwner(o: string | null, on: string | null, oa: string | null): { uid: string; name: string; avatar: SushiAvatar } | null {
  if (typeof o !== 'string' || !OWNER_UID_RE.test(o)) return null;
  const name = ownerName(on);
  if (!name) return null;
  // ホストのスマホなら oa=shari（ホストだけのアバター）もある
  if (!isAvatar(oa)) return null;
  return { uid: o, name, avatar: oa };
}

export function encodeFirebase(cfg: FirebaseConfig): string {
  return bytesToB64url(utf8(JSON.stringify([cfg.apiKey, cfg.databaseURL, cfg.projectId])));
}

/** # の後ろの部分 */
export function formatLink(link: RoomLink): string {
  const parts = [`r=${link.roomId}`];
  if (link.firebase) parts.push(`f=${encodeFirebase(link.firebase)}`);
  if (link.key && isKey(link.key)) parts.push(`k=${link.key}`);
  if (link.mode === 'cam') parts.push('m=cam');
  if (link.mode === 'cam' && link.owner) {
    const ow = readOwner(link.owner.uid, link.owner.name, link.owner.avatar);
    if (ow) parts.push(`o=${ow.uid}`, `on=${encodeURIComponent(ow.name)}`, `oa=${ow.avatar}`);
  }
  if (isHostKey(link.host)) parts.push(`h=${link.host}`);
  return parts.join('&');
}

/** LINE のアプリの中で開かれたとき、外のブラウザ（カメラと保存が確かなもの）で開かせる印。ほかのアプリは気にしない */
export const EXTERNAL_PARAM = 'openExternalBrowser';

/**
 * 招待の URL（いまのページの # より前 + ?openExternalBrowser=1 + リンク）。
 * メンバーに配るものなので、進行役の合いことば（h=）は入れない。アプリはこの ? の印を読まない。
 */
export function inviteUrl(link: RoomLink, href: string = typeof location !== 'undefined' ? location.href : ''): string {
  const i = href.indexOf('#');
  const base = i >= 0 ? href.slice(0, i) : href;
  return `${withExternal(base)}#${formatLink({ ...link, host: null })}`;
}

function withExternal(base: string): string {
  const q = base.indexOf('?');
  if (q >= 0) {
    try {
      if (new URLSearchParams(base.slice(q + 1)).get(EXTERNAL_PARAM) !== null) return base;
    } catch {
      /* 下へ */
    }
    return `${base}${base.endsWith('?') || base.endsWith('&') ? '' : '&'}${EXTERNAL_PARAM}=1`;
  }
  return `${base}?${EXTERNAL_PARAM}=1`;
}

/** 進行役用のリンク（招待の URL + h=）。合いことばの形がちがえば、招待の URL と同じ */
export function hostUrl(link: RoomLink, hostKey: string, href: string = typeof location !== 'undefined' ? location.href : ''): string {
  const i = href.indexOf('#');
  const base = i >= 0 ? href.slice(0, i) : href;
  return `${base}#${formatLink({ ...link, mode: null, host: isHostKey(hostKey) ? hostKey : null })}`;
}
