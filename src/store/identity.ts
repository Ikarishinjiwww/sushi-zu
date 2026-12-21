/**
 * この端末の「わたし」: uid（16 文字。localStorage に覚える）と、呼び名・すし（Profile）。
 * localStorage が使えないとき（シークレット・ブロック）は、このページの中だけ覚える。
 */
import type { Profile } from '../contracts/store.ts';
import { readProfile } from './sanitize.ts';

const UID_KEY = 'sushi-studio:uid';
const PROFILE_KEY = 'sushi-studio:profile';
const UID_RE = /^[a-z][a-z0-9]{15}$/;

const memory = new Map<string, string>();

function storage(): Storage | null {
  try {
    const s = (globalThis as { localStorage?: Storage }).localStorage;
    return s ?? null;
  } catch {
    return null;
  }
}

function read(key: string): string | null {
  try {
    const v = storage()?.getItem(key);
    if (typeof v === 'string') return v;
  } catch {
    /* 下へ */
  }
  return memory.get(key) ?? null;
}

function write(key: string, value: string): void {
  memory.set(key, value);
  try {
    storage()?.setItem(key, value);
  } catch {
    /* メモリだけ */
  }
}

/** 16 文字（先頭は英字、あとは英小文字と数字）。数字だけのキーは RTDB で配列あつかいされうるので避ける */
export function newUid(): string {
  const letters = 'abcdefghijklmnopqrstuvwxyz';
  const all = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return letters[b[0] % 26] + Array.from(b.subarray(1), (x) => all[x % 36]).join('');
}

export function getUid(): string {
  const v = read(UID_KEY);
  if (v && UID_RE.test(v)) return v;
  const uid = newUid();
  write(UID_KEY, uid);
  return uid;
}

export function loadProfile(): Profile | null {
  const v = read(PROFILE_KEY);
  if (!v) return null;
  try {
    return readProfile(JSON.parse(v));
  } catch {
    return null;
  }
}

export function saveProfile(p: Profile): void {
  const clean = readProfile(p);
  if (clean) write(PROFILE_KEY, JSON.stringify(clean));
}
