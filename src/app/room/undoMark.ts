/**
 * 「元に戻す」の共通の入口と、戻せないときの文（上のバー・お知らせの〔元に戻す〕・左下の札が使う。小さく分けて、どこからでも読めるように）。
 * 戻るのは、いつも自分のいちばん新しい変更（store.undoTarget）。ほかの人の変更は戻さない。
 */
import type { RoomStore } from '../../contracts/store.ts';

type UndoStore = Pick<RoomStore, 'undo'>;
type UndoWhy = Pick<RoomStore, 'undoBlocked' | 'undoBlockedBy' | 'status' | 'canEdit'>;

/** 自分の「元に戻す」。id を渡すと、自分のいちばん新しい変更がその履歴のときだけ戻す */
export function undoMine(store: UndoStore, id?: string): boolean {
  return store.undo(id);
}

/** 戻せない理由の 1 行（戻せるときは undefined）。signal を読むので、描くときに呼べば変わったら描き直る */
export function undoWhyNot(store: UndoWhy): string | undefined {
  const why = store.undoBlocked.value;
  if (why === 'nothing') return '元に戻せる自分の変更はありません';
  if (store.status.value !== 'online') return '接続が切れているため、元に戻せません';
  if (!store.canEdit.value) return '編集がロックされているため、元に戻せません';
  if (why === 'host-decision') return 'ホストの決定は、ホストだけが元に戻せます';
  if (why === 'overwritten') {
    const name = store.undoBlockedBy.value?.name;
    return `このあと${name ? `${name}さん` : 'ほかのメンバー'}が変更したため、元に戻せません`;
  }
  return undefined;
}

/** 押したのに戻らなかったときのお知らせの文 */
export const undoFailText = (store: UndoWhy): string => undoWhyNot(store) ?? '元に戻せませんでした。もう一度お試しください';
