/**
 * ホストの合いことば（h=）を、この端末にしまう・アドレス欄から外す。
 *
 * - しまう場所は localStorage の `sushi-studio:hostkey:<部屋>`（読み書きはこけても動く）。
 * - アドレス欄には h= を残さない（ホストがアドレス欄のリンクをそのままメンバーに配っても、もれないように）。
 * - 招待のリンクと QR には入れない（src/store/link.ts の inviteUrl が外す）。
 */
import { signal } from '@preact/signals';
import { isRoomId } from '../../contracts/room.ts';
import type { RoomLink } from '../../contracts/store.ts';
import { formatLink, hostUrl, isHostKey } from '../../store/link.ts';
import { readLocal, writeLocal } from '../boot.ts';

const KEY = (roomId: string) => `sushi-studio:hostkey:${roomId}`;
const memory = new Map<string, string>();

export function readHostKey(roomId: string): string | null {
  if (!isRoomId(roomId)) return null;
  let v: string | null = null;
  try {
    v = globalThis.localStorage?.getItem(KEY(roomId)) ?? null;
  } catch {
    v = null;
  }
  if (v === null) v = memory.get(KEY(roomId)) ?? null;
  return isHostKey(v) ? v : null;
}

export function writeHostKey(roomId: string, key: string | null): void {
  if (!isRoomId(roomId)) return;
  if (key !== null && !isHostKey(key)) return;
  if (key === null) memory.delete(KEY(roomId));
  else memory.set(KEY(roomId), key);
  try {
    if (key === null) globalThis.localStorage?.removeItem(KEY(roomId));
    else globalThis.localStorage?.setItem(KEY(roomId), key);
  } catch {
    /* このページの中だけ覚える */
  }
}

/** ホストのリンクを、この端末で 1 回でもコピーしたか（ロビーの小さい札を消すため） */
export function hostLinkCopied(roomId: string): boolean {
  void copiedTick.value; // 描画の中で読めば、コピーしたときに描き直される
  return readLocal(`hostlink-copied:${roomId}`) === '1';
}
export function markHostLinkCopied(roomId: string): void {
  writeLocal(`hostlink-copied:${roomId}`, '1');
  copiedTick.value += 1;
}
const copiedTick = signal(0);

/** アドレス欄から h= を外す（読みこみ直さない）。外したら true */
export function stripHostFromAddress(link: RoomLink): boolean {
  try {
    if (!/(^|[#&])h=/.test(location.hash)) return false;
    history.replaceState(history.state, '', `${location.pathname}${location.search}#${formatLink({ ...link, host: null })}`);
    return true;
  } catch {
    return false;
  }
}

/** この端末にしまった合いことばで作る、ホストのリンク（無ければ null） */
export function hostLinkFor(link: RoomLink): string | null {
  const k = readHostKey(link.roomId);
  if (!k) return null;
  try {
    const base = typeof location !== 'undefined' ? `${location.origin}${location.pathname}` : undefined;
    return hostUrl(link, k, base);
  } catch {
    return null;
  }
}
