/**
 * このパソコンで自分が元に戻した履歴の印。ほかの人への「…が元に戻されました」のお知らせを、自分には出さないため
 * （上のバーの「元に戻す」・お知らせの〔元に戻す〕の両方が付ける。小さく分けて、どこからでも読めるように）。
 */
export const localUndo: { id: string | null } = { id: null };

/** 自分の「元に戻す」: 印を付けてから戻す。戻せなかったら印を外す */
export function undoMine(store: { history: { peek(): readonly { id: string }[] }; undo(): boolean }): boolean {
  const top = store.history.peek()[0];
  if (top) localUndo.id = top.id;
  const ok = store.undo();
  if (!ok) localUndo.id = null;
  return ok;
}
