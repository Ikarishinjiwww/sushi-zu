/**
 * 「スマホをカメラとしてつなぐ」リンク（m=cam）。自分のパソコンに出す QR に、自分（uid・名前・アイコン）を入れる。
 * このリンクで開いたスマホは、別のメンバーにはならず、この人のカメラになる（名前とアイコンを聞かない・投票しない）。
 * 自分がまだ入っていなければ（見ているだけ）、つなぐ相手を入れない古い形（ふつうのスマホのメンバーとして入る）。
 *
 * イラストのパネルの「スマホで撮る」と、集合のパネルのメンバーの QR の 2 か所が、これを使う。
 * ホストの招待の QR は、ふつうの招待リンクのまま（つなぐ相手を入れない）。
 */
import type { RoomLink } from '../../contracts/store.ts';
import type { SushiAvatar } from '../../contracts/room.ts';
import { inviteUrl } from '../../store/index.ts';

export interface CamLinkInput {
  link: RoomLink;
  uid: string;
  me: { name: string; avatar: SushiAvatar } | null;
  /** 招待リンク（作れなかったときの控え） */
  fallback: string;
}

export function camLinkFor({ link, uid, me, fallback }: CamLinkInput, href: string = typeof location !== 'undefined' ? `${location.origin}${location.pathname}` : ''): string {
  const owner = me ? { uid, name: me.name, avatar: me.avatar } : null;
  try {
    return inviteUrl({ ...link, mode: 'cam', owner }, href);
  } catch {
    return fallback.includes('#') ? `${fallback}&m=cam` : fallback;
  }
}
