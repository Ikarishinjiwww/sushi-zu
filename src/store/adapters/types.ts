import type { SyncAdapter, Unsubscribe } from '../../contracts/sync.ts';

/**
 * 契約（contracts/sync.ts）の SyncAdapter に、src/store の中だけで使う口を 2 つ足したもの。
 * どちらも任意。RoomStore は、あれば使う。
 */
export interface SyncAdapterX extends SyncAdapter {
  /**
   * removeOnDisconnect の予約を取り消す。
   * ロック（locks/{id}）は人から人へ渡るので、手放したあとに予約が残ると、
   * 自分が落ちたときに次の人のロックを消してしまう。
   */
  cancelRemoveOnDisconnect?(path: string): void;
  /** onValue と同じ。読む権限が無いなどで購読が打ち切られたら onCancel を呼ぶ */
  onValue(path: string, cb: (value: unknown) => void, onCancel?: (err: Error) => void): Unsubscribe;
}

export function hasCancel(a: SyncAdapter): a is SyncAdapterX & Required<Pick<SyncAdapterX, 'cancelRemoveOnDisconnect'>> {
  return typeof (a as SyncAdapterX).cancelRemoveOnDisconnect === 'function';
}
