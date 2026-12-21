/**
 * 部屋の画面で何か所かが使う、小さな読みもの。
 */
import { useComputed, useSignalEffect } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { RoomStore } from '../../contracts/store.ts';
import type { ConnectionState, MemberView } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';

export function useMemberViews(store: RoomStore): MemberView[] {
  return useComputed(() => {
    const host = store.meta.value?.hostUid ?? '';
    return store.members.value.map((m) => ({
      uid: m.uid,
      name: m.name,
      avatar: m.avatar,
      device: m.device,
      host: m.uid === host,
      me: m.uid === store.uid,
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
  if (solo) return 'このブラウザの中だけの部屋。同じブラウザのほかのタブとそろう';
  if (!nav || st === 'offline') return 'いまつながっていない。変えたものは手元に残り、つながると送られる';
  if (st === 'connecting') return 'つないでいる';
  return 'つながっている。みんなの画面とそろっている';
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
    setOn(/もどせ/.test(e) ? e.slice(0, 60) : WRITE_FAILED);
    const t = setTimeout(() => setOn(null), 8000);
    return () => clearTimeout(t);
  });
  return on;
}

export const WRITE_FAILED = '送れなかった変更がある。つながると送り直す';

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
