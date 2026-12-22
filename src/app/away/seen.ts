/**
 * 「前回のあとの変更」の純粋な処理と、このブラウザが覚える「前にこのルームを見た時刻」（ルーム × 人ごと）。
 * localStorage は必ず try/catch で包む（読めなければ、はじめて入ったのと同じ = 何も出さない）。
 */
import type { HistoryEntry } from '../../contracts/room.ts';

const KEY = (roomId: string, uid: string) => `sushi-studio:away:seen:${roomId}:${uid}`;

export function readSeen(roomId: string, uid: string): number | null {
  try {
    const v = Number(globalThis.localStorage?.getItem(KEY(roomId, uid)));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

export function writeSeen(roomId: string, uid: string, at: number): void {
  try {
    if (Number.isFinite(at) && at > 0) globalThis.localStorage?.setItem(KEY(roomId, uid), String(Math.round(at)));
  } catch {
    /* 覚えられなくても動く */
  }
}

/** 前に見た時刻よりあとの、ほかの人の変更（新しい順） */
export function changesSince(history: readonly HistoryEntry[], seen: number | null, me: string): HistoryEntry[] {
  if (seen === null) return [];
  return history.filter((h) => h && typeof h.at === 'number' && h.at > seen && h.by !== me).sort((a, b) => b.at - a.at);
}

/** 「12/23 11:40」 */
export function seenLabel(at: number): string {
  const d = new Date(at);
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
}
