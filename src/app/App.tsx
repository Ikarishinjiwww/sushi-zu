/**
 * 画面の入口。どの画面を出すかは、URL の # の後ろだけで決まる（サーバーのルーティングはない）。
 *
 *   # に部屋がない            → 入口（部屋をつくる）
 *   部屋はあるが、まだ入っていない → 呼び名とすし（読みこみ直しで、前に入った人なら自動で入り直す）
 *   部屋がない（phase=missing） → 「その部屋は見つからない」
 *   入った                     → パソコンの部屋 / スマホの部屋（細い画面か、m=cam）
 */
import { useSignalEffect } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Profile, RoomLink, RoomStore } from '../contracts/store.ts';
import type { SyncAdapter } from '../contracts/sync.ts';
import { SUSHI_AVATARS, SUSHI_LABEL } from '../contracts/room.ts';
import { createPackStore } from '../content/index.ts';
import { cutout } from '../cutout/index.ts';
import { createAdapter, defaultDesign, openRoom, parseLink, saveProfile } from '../store/index.ts';
import { isHostKey, newHostKey } from '../store/link.ts';
import { Celebration, Icon } from '../ui/index.ts';
import { detectDevice, isTouchFirst, phoneLayout, joinedProfile, markCreated, newRoomLink, rememberJoined, resolveUid, wasCreated, writeHash } from './boot.ts';
import { createAppContext, type AppContextX } from './context.ts';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { HostClaim } from './host/HostClaim.tsx';
import { readHostKey, stripHostFromAddress, writeHostKey } from './shared/hostlink.ts';
import { PhoneRoom } from './phone/PhoneRoom.tsx';
import { RoomPC } from './room/Room.tsx';
import { celebration, useRoomEvents } from './room/events.ts';
import { usePendingGuard } from './room/hooks.ts';
import { startAutoBackup } from './shared/backup.ts';
import { Join, Missing, Waiting } from './screens/Entry.tsx';
import { Landing } from './screens/Landing.tsx';
import { loadPackFile } from './shared/PackControls.tsx';
import { useCutoutSheet } from './shared/cutoutSheet.ts';
import s from './app.module.css';

interface Session {
  link: RoomLink;
  adapter: SyncAdapter;
  store: RoomStore;
  ctx: AppContextX;
  /** 進行役用のリンク（h=）で開いたときの合いことば。引きつぎが終わるまで持つ（画面・記録には出さない） */
  claim: string | null;
}

const packs = createPackStore();
/** 部屋を作るとき、内容包が読めるのを待つ長さ */
const PACK_WAIT_MS = 5000;

function openSession(raw: RoomLink, create: boolean, newHostKey?: string): Session {
  // 合いことばは、リンクから外して別に持つ（ctx.link にも、アドレス欄にも残さない）
  const claim = isHostKey(raw.host) ? raw.host : null;
  // owner（つなぐ相手）は m=cam のときだけ。スマホをその人のカメラとしてつなぐ（入る画面を出さない）
  const link: RoomLink = { roomId: raw.roomId, firebase: raw.firebase, key: raw.key, mode: raw.mode, ...(raw.mode === 'cam' && raw.owner ? { owner: raw.owner } : {}) };
  stripHostFromAddress(link);
  const uid = resolveUid();
  const adapter = createAdapter(link);
  const creator = create || wasCreated(link.roomId);
  // 作った端末は、読みこみ直しても同じ合いことばで「作る」を渡す（部屋がもうあれば、store は何も書かない）
  const hostKey = newHostKey ?? (creator ? readHostKey(link.roomId) : null);
  const store = openRoom({
    adapter,
    roomId: link.roomId,
    uid,
    textKey: link.key,
    // 始まりの配置は、いま出ている内容包のもの（作る前に読み終えている。onCreate）
    create: creator ? { design: defaultDesign(packs.pack.peek()), ...(hostKey ? { hostKey } : {}) } : undefined,
  });
  const ctx = createAppContext({ store, packs, link, cutout });
  const session = { link, adapter, store, ctx, claim };
  if (import.meta.env.DEV) (window as unknown as { __app?: Session }).__app = session;
  return session;
}

export function App() {
  const [session, setSession] = useState<Session | null>(() => {
    const link = parseLink(location.hash);
    return link ? openSession(link, false) : null;
  });
  const [creating, setCreating] = useState(false);

  // 別の部屋のリンクに書きかわったら、読みこみ直して開き直す（いちばん確か）
  useEffect(() => {
    const onHash = () => {
      const next = parseLink(location.hash);
      const cur = session?.link.roomId ?? null;
      // 別の部屋か、進行役用のリンク（h=）が貼られたら、開き直す（開くときに h= を外して引きつぐ）
      if ((next?.roomId ?? null) !== cur || isHostKey(next?.host)) location.reload();
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [session]);

  // ページを閉じるときは、購読を止める（在室は切断で消える）
  useEffect(() => {
    if (!session) return;
    const bye = () => {
      try {
        session.ctx.dispose();
        session.store.destroy();
      } catch {
        /* 閉じるところ */
      }
    };
    // 戻るボタンで、止めたページがそのまま戻ってきたら、開き直す
    const back = (e: PageTransitionEvent) => {
      if (e.persisted) location.reload();
    };
    window.addEventListener('pagehide', bye);
    window.addEventListener('pageshow', back);
    return () => {
      window.removeEventListener('pagehide', bye);
      window.removeEventListener('pageshow', back);
    };
  }, [session]);

  if (!session) {
    return (
      <Landing
        busy={creating}
        onCreate={(firebase) => {
          if (creating) return;
          setCreating(true);
          // 内容包を読み終えてから作る（始まりの配置を内容包からもらうため）。読めない・遅いときは、組み込みの配置で作る
          void Promise.race([packs.init().catch(() => undefined), new Promise<void>((r) => setTimeout(r, PACK_WAIT_MS))]).then(() => {
            const link = newRoomLink(firebase);
            // 進行役の合いことば。この端末にしまい、部屋を作るときに 1 回だけ書く（アドレス欄・招待には入れない）
            const hostKey = newHostKey();
            writeHostKey(link.roomId, hostKey);
            markCreated(link.roomId);
            writeHash(link);
            setSession(openSession(link, true, hostKey));
          });
        }}
      />
    );
  }
  return (
    <>
      <RoomRoot session={session} />
      <ErrorBoundary where="claim" renderError={() => null}>
        <HostClaim ctx={session.ctx} claim={session.claim} />
      </ErrorBoundary>
    </>
  );
}

function useViewportWidth(): number {
  const [w, setW] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setW(window.innerWidth);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return w;
}

function RoomRoot({ session }: { session: Session }) {
  const { store, ctx } = session;
  const phase = store.phase.value;
  const me = store.me.value;
  const width = useViewportWidth();
  // スマホかどうかは端末で決める（開いたときに 1 回）。スマホを横にしても、パソコンの部屋に替えない
  // （替えると、撮っている途中の写真の画面が消える）。パソコンは、窓をとても細くしたときだけスマホの形にする
  const device = useMemo(() => detectDevice(), []);
  const touchFirst = useMemo(() => isTouchFirst(), []);
  // つなぐ相手の入った m=cam のリンク（自分のパソコンの QR を、自分のスマホで読んだ）: その人のカメラとして入る。
  // 自分を指すリンク（同じブラウザで開いた）は、ふつうの道（I2 の店も、自分を指す owner は無視する）
  const owner = ctx.link.mode === 'cam' && ctx.link.owner && ctx.link.owner.uid !== store.uid ? ctx.link.owner : null;
  const rejoin = useRef(owner ? null : joinedProfile(store.roomId, store.uid));

  // 前にこの部屋に入っていたら、同じ呼び名とすしで入り直す
  useEffect(() => {
    const p = rejoin.current;
    if (!p || store.me.peek()) return;
    void store.join({ ...p, device: detectDevice() }).catch(() => undefined);
  }, [store]);

  // つなぐスマホ: 名前とアイコンを聞かずに、持ち主の名前とアイコンで入る（同じ QR をもう一度読んでも、同じ uid で入り直すだけ）
  useEffect(() => {
    if (!owner || store.me.peek() || phase !== 'ready') return;
    void store.join({ name: owner.name, avatar: owner.avatar, device: 'phone', owner: owner.uid }).catch(() => undefined);
  }, [store, phase, !!owner]);

  // 練習用のルーム（ひとりで試す）: つなぐ先の入っていないリンク。作ったブラウザの中にしか無い
  const practice = !ctx.link.firebase;
  if (!me) {
    if (phase === 'missing') return <Missing practice={practice} />;
    if (owner) return <Waiting text={`${owner.name}さんのスマホとして接続しています`} />;
    if (rejoin.current) return phase === 'loading' ? <Waiting /> : <Waiting text="ルームに再接続しています" />;
    if (phase === 'loading') return <Waiting />;
    return (
      <Join
        store={store}
        practice={practice}
        onJoined={(p: Profile) => {
          rememberJoined(store.roomId, store.uid, p);
          try {
            saveProfile(p);
          } catch {
            /* 覚えられなくてもよい */
          }
        }}
      />
    );
  }
  if (phase === 'missing') return <Missing practice={practice} />;
  if (phase === 'loading') return <Waiting />;

  const phone = phoneLayout({ device, cam: ctx.link.mode === 'cam', touchFirst, width });
  return <Joined ctx={ctx} phone={phone} />;
}

function Joined({ ctx, phone }: { ctx: AppContextX; phone: boolean }) {
  useRoomEvents(ctx);
  usePendingGuard(ctx);
  // この端末の控え: 進行役の端末だけ（中で毎回たしかめる）。スマホの画面ではとらない
  useEffect(() => (phone ? undefined : startAutoBackup(ctx.store)), [ctx, phone]);
  useSushiClash(ctx);
  return (
    <>
      {phone ? (
        <ErrorBoundary where="phone">
          <PhoneRoom ctx={ctx} />
        </ErrorBoundary>
      ) : (
        <RoomPC ctx={ctx} />
      )}
      <Celebrate />
      {!phone && <FileDrop ctx={ctx} />}
    </>
  );
}

/** ほぼ同時に同じすしを選んだとき、あとから入った人が空いているすしに移る */
function useSushiClash(ctx: AppContextX) {
  const { store } = ctx;
  useSignalEffect(() => {
    const me = store.me.value;
    const members = store.members.value;
    if (!me) return;
    const mine = members.find((m) => m.uid === store.uid);
    if (!mine) return;
    const clash = members.find((m) => m.uid !== store.uid && m.avatar === me.avatar && (m.joinedAt < mine.joinedAt || (m.joinedAt === mine.joinedAt && m.uid < mine.uid)));
    if (!clash) return;
    const used = new Set(members.map((m) => m.avatar));
    const free = SUSHI_AVATARS.find((k) => !used.has(k));
    if (!free) return;
    const p = { name: me.name, avatar: free, device: me.device };
    store.updateProfile(p);
    rememberJoined(store.roomId, store.uid, p);
    ctx.toast({ text: `${clash.name}さんと同じアイコンだったため、${SUSHI_LABEL[free]}に変更しました。右上のメンバー一覧から変更できます`, tone: 'info', ttl: 8000 });
  });
}

function Celebrate() {
  const ev = celebration.value;
  if (!ev) return null;
  return (
    <ErrorBoundary where="celebration" renderError={() => null}>
      <Celebration
        key={ev.key}
        kind={ev.kind}
        text={ev.text}
        lines={ev.lines}
        kicker={ev.kicker}
        note={ev.note}
        fixed
        onDone={() => {
          if (celebration.peek()?.key === ev.key) celebration.value = null;
        }}
      />
    </ErrorBoundary>
  );
}

/**
 * パソコンの画面のどこに落としても:
 *   内容のファイル（.json） → 読みこむ
 *   画像 → 写真の画面（切り抜き）をその画像で開く
 */
function FileDrop({ ctx }: { ctx: AppContextX }) {
  const [over, setOver] = useState<null | 'json' | 'image'>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const Sheet = useCutoutSheet(photo !== null);
  const depth = useRef(0);
  const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types ?? []).includes('Files');
  const jsonLike = (e: DragEvent) => {
    const items = Array.from(e.dataTransfer?.items ?? []);
    return items.length === 0 || items.some((i) => i.kind === 'file' && (i.type === '' || /json/.test(i.type)));
  };
  const imageLike = (e: DragEvent) => Array.from(e.dataTransfer?.items ?? []).some((i) => i.kind === 'file' && i.type.startsWith('image/'));
  const kindOf = (e: DragEvent): null | 'json' | 'image' => (imageLike(e) ? 'image' : jsonLike(e) ? 'json' : null);
  const handlers = useMemo(
    () => ({
      enter: (e: DragEvent) => {
        if (!hasFiles(e) || e.defaultPrevented) return;
        depth.current += 1;
        const k = kindOf(e);
        if (k) setOver(k);
      },
      leave: (e: DragEvent) => {
        if (!hasFiles(e)) return;
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setOver(null);
      },
      over: (e: DragEvent) => {
        if (!hasFiles(e) || e.defaultPrevented) return;
        // ファイルを落としても、ブラウザがそのファイルを開いて部屋から出てしまわないように
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = kindOf(e) ? 'copy' : 'none';
      },
      drop: (e: DragEvent) => {
        depth.current = 0;
        setOver(null);
        if (!hasFiles(e) || e.defaultPrevented) return;
        e.preventDefault();
        const files = Array.from(e.dataTransfer?.files ?? []);
        const f = files.find((x) => /\.json$/i.test(x.name) || /json/.test(x.type));
        const img = files.find((x) => x.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|heic|heif|bmp)$/i.test(x.name));
        if (f) void loadPackFile(ctx, f);
        else if (img) {
          if (!ctx.store.canEdit.peek()) {
            ctx.toast({ text: ctx.store.meta.peek()?.locked ? '編集がロックされているため、イラストを追加できません' : 'ルームに参加するとイラストを追加できます', tone: 'warn', ttl: 5000 });
            return;
          }
          // 写真の画面がもう開いていれば、そちらに任せる（2 つ重ねない）
          if (document.querySelector('[data-testid=cutout-file-input]')) {
            ctx.toast({ text: '写真の画面にドロップすると、その写真を読み込みます', tone: 'info', ttl: 5000 });
            return;
          }
          setPhoto(img);
        } else if (files.length > 0) ctx.toast({ text: 'ドロップできるのは、文章ファイル（.json）か画像だけです', tone: 'info', ttl: 6000 });
      },
    }),
    [ctx],
  );
  useEffect(() => {
    window.addEventListener('dragenter', handlers.enter);
    window.addEventListener('dragleave', handlers.leave);
    window.addEventListener('dragover', handlers.over);
    window.addEventListener('drop', handlers.drop);
    return () => {
      window.removeEventListener('dragenter', handlers.enter);
      window.removeEventListener('dragleave', handlers.leave);
      window.removeEventListener('dragover', handlers.over);
      window.removeEventListener('drop', handlers.drop);
    };
  }, [handlers]);
  return (
    <>
      {over && (
        <div class={s.dropVeil} aria-hidden="true" data-testid="drop-veil">
          {over === 'image' ? (
            <div class={s.dropCard}>
              <Icon name="image" size={28} />
              <span>ドロップすると写真の画面で開きます</span>
              <span class={s.dropSub}>紙の白い部分を抜いて、イラスト一覧に追加します</span>
            </div>
          ) : (
            <div class={s.dropCard}>
              <Icon name="sheet" size={28} />
              <span>ドロップすると本番の文章を読み込みます</span>
              <span class={s.dropSub}>このパソコンの中だけで使われます</span>
            </div>
          )}
        </div>
      )}
      {photo && Sheet && <Sheet ctx={ctx} source="file" file={photo} onClose={() => setPhoto(null)} />}
    </>
  );
}
