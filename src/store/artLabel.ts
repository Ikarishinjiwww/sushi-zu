/**
 * 絵を置く・外す・動かす ときの履歴の説明。作る側（room.ts）と、読む側（ほかの人へのお知らせ）を 1 か所に並べる
 * （lookLabel.ts と同じ理由。片方だけ文を変えると、黙ってずれる）。
 */
import type { Sticker } from '../contracts/design.ts';

export type ArtChange = 'move' | 'size' | 'rotate' | 'layer' | 'color' | 'swap';

/** 変わった所から、何をしたかを決める。大きさを変えると位置も少し動くので、位置だけが変わったときが「移動」 */
export function artChangeOf(a: Sticker, b: Sticker, sameStamp: boolean): ArtChange | null {
  if (a.assetId !== b.assetId) return sameStamp ? 'color' : 'swap';
  if (a.w !== b.w) return 'size';
  if (a.rot !== b.rot) return 'rotate';
  if (a.layer !== b.layer) return 'layer';
  if (a.anchor !== b.anchor || a.x !== b.x || a.y !== b.y) return 'move';
  return a.z !== b.z ? 'layer' : null;
}

const TAIL: Record<Exclude<ArtChange, 'swap'>, string> = {
  move: 'を移動',
  size: 'の大きさを変更',
  rotate: 'を回転',
  layer: 'の重なりを変更',
  color: 'の色を変更',
};

/** name は「スタンプ「星」」「イラスト「まぐろ」」 */
export function artChangeLabel(name: string, what: ArtChange, to = ''): string {
  return what === 'swap' ? `${name}を${to || '別のイラスト'}に入れ替え` : `${name}${TAIL[what]}`;
}

const QUIET_RE = /^(?:スタンプ|イラスト)(?:「.*」)?(?:を移動|の大きさを変更|を回転|の重なりを変更)$/;

/** ほかの人に知らせない小さな手直し（移動・大きさ・回転・重なり）か。動かすたびにお知らせが出ると、うるさい */
export function isQuietArt(h: { kind: string; label: string } | null | undefined): boolean {
  return !!h && h.kind === 'art' && QUIET_RE.test(h.label);
}
