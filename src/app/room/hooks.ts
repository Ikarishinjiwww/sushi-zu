/**
 * 部屋の画面で何か所かが使う、小さな読みもの。
 */
import { useComputed, useSignalEffect } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { RoomStore } from '../../contracts/store.ts';
import type { ConnectionState, MemberView } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';

/**
 * 上のバーのおはじきの並び: 入った順で、動かさない（ステップごとに入れかわると、自分の場所を毎回さがすことになる）。
 * 店の members の並びは、つながり直し・読みこみ直しで変わることがあるので、このページで最初に見た順を覚えておく
 */
const seenOrder = new Map<string, number>();
function orderOf(uid: string, joinedAt: number): number {
  let n = seenOrder.get(uid);
  if (n === undefined) {
    // はじめて見た人: 入った時刻の順に（同じページで、あとから来た人は後ろ）
    n = Number.isFinite(joinedAt) && joinedAt > 0 ? joinedAt : Date.now();
    seenOrder.set(uid, n);
  }
  return n;
}

export function useMemberViews(store: RoomStore): MemberView[] {
  return useComputed(() => {
    const host = store.meta.value?.hostUid ?? '';
    // 自分のパソコンに出た QR でつないだスマホ（store.members には入らない。owner がつないだ人）
    const cams = new Set((store.companions?.value ?? []).map((c) => c.owner).filter((x): x is string => !!x));
    const list = [...store.members.value].sort((a, b) => orderOf(a.uid, a.joinedAt) - orderOf(b.uid, b.joinedAt) || (a.uid < b.uid ? -1 : 1));
    return list.map((m) => ({
      uid: m.uid,
      name: m.name,
      avatar: m.avatar,
      device: m.device,
      host: m.uid === host,
      me: m.uid === store.uid,
      camera: cams.has(m.uid),
    }));
  }).value;
}

/** ブラウザが「つながっていない」と言っているか（Firebase が気づくより早い） */
export function useNavigatorOnline(): boolean {
  const [on, setOn] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  useEffect(() => {
    const up = () => setOn(true);
    const down = () => setOn(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return on;
}

export function useConnection(ctx: AppContextX): ConnectionState {
  const status = ctx.store.status.value;
  const navOnline = useNavigatorOnline();
  const solo = !ctx.link.firebase;
  if (solo) return status === 'offline' ? 'offline' : 'solo';
  if (!navOnline || status === 'offline') return 'offline';
  if (status === 'connecting') return 'syncing';
  return 'online';
}

export function connectionText(ctx: AppContextX): string {
  const solo = !ctx.link.firebase;
  const st = ctx.store.status.value;
  const nav = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  if (solo) return 'このブラウザの中だけのルームです。同じブラウザのほかのタブと同期します';
  if (!nav || st === 'offline') return '接続が切れています。再接続すると、自動で続きから再開します';
  if (st === 'connecting') return '接続しています…';
  return '接続済みです。全員の画面と同期しています';
}

/**
 * 書きこみの失敗は、起きてからしばらくだけ知らせる。次に書けたら（lastError が消えたら）すぐ消す。
 * 返すのは、出すことば（無ければ null）。「もどせなかった」は、そのことばのまま。ほかは「送れなかった変更がある…」
 */
export function useRecentError(ctx: AppContextX): string | null {
  const [on, setOn] = useState<string | null>(null);
  const first = useRef(true);
  useSignalEffect(() => {
    const e = ctx.store.lastError.value;
    if (first.current) {
      first.current = false;
      return;
    }
    if (!e) {
      setOn(null);
      return;
    }
    // 「元に戻せませんでした」（store の UNDO_OFFLINE）は、そのまま出す。古い言い方「もどせ」にも当てる
    setOn(/戻せ|もどせ/.test(e) ? e.slice(0, 60) : WRITE_FAILED);
    const t = setTimeout(() => setOn(null), 8000);
    return () => clearTimeout(t);
  });
  return on;
}

export const WRITE_FAILED = '送信できなかった変更があります。接続が戻ると再送信します';

/** まだ届いていない書きこみが、ms より長く残っているか（バーに「送っているところ…」を出すため） */
export const PENDING_SLOW_MS = 3000;
export function usePendingSlow(ctx: AppContextX): boolean {
  const [slow, setSlow] = useState(false);
  useSignalEffect(() => {
    const n = ctx.store.pending.value;
    if (n <= 0) {
      setSlow(false);
      return;
    }
    const t = setTimeout(() => setSlow(true), PENDING_SLOW_MS);
    return () => clearTimeout(t);
  });
  return slow;
}

/** 届いていない書きこみがあるあいだにページを閉じようとしたら、ブラウザの確かめを出す（0 のときは出さない） */
export function usePendingGuard(ctx: AppContextX): void {
  useEffect(() => {
    const on = (e: BeforeUnloadEvent) => {
      let n = 0;
      try {
        n = ctx.store.pending.peek();
      } catch {
        n = 0;
      }
      if (n > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', on);
    return () => window.removeEventListener('beforeunload', on);
  }, [ctx]);
}
