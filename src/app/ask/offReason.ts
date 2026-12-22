/**
 * 「言葉でリクエスト」が使えない理由（欄・イラストの入口・パネルの下の欄が同じ文を出す）。
 * 欄の本体（Ask.tsx）は、あとから読みこむので、ここは小さく分けておく（入口からは、これだけを読む）。
 */
import type { AppContextX } from '../context.ts';

export const OFF_HELPER = 'ホストがルームを開いているときに使えます';
export const OFF_NOT_JOINED = 'ルームに参加するとリクエストできます';
/** ホストはいるが、まだ設定していない（メンバーの画面） */
export const OFF_NOT_SET = 'ホストが設定すると使えるようになります';
/** ホストの画面で、まだ設定していない（すぐ右に〔キーを入力〕。ホストメニューの設定が開く） */
export const OFF_NOT_SET_HOST = 'まだ設定されていません';

/**
 * 「言葉でリクエスト」が、いま使えない理由（使えるなら null）。原因ごとに言い分ける
 * （ホストの画面は開いているのに「ホストの画面が開いているときだけ」と言わない）。
 * hostAction: ホストの画面で、ホストメニューを開く一手を出すとき true
 */
export function askOffReason(ctx: AppContextX): { text: string; hostAction?: boolean } | null {
  const { store } = ctx;
  if (!store.me.value) return { text: OFF_NOT_JOINED };
  if (store.helperAlive.value) return null;
  if (store.isHost.value) return { text: OFF_NOT_SET_HOST, hostAction: true };
  const host = store.meta.value?.hostUid;
  const hostHere = !!host && store.members.value.some((m) => m.uid === host);
  return { text: hostHere ? OFF_NOT_SET : OFF_HELPER };
}
