/**
 * スマホの部屋。することは少しだけ: ポスターを見る（指 2 本で拡大）、題目のときは票を入れる、そして大きな「絵を撮る」。
 * 撮る・切り抜く画面は src/app/cutout/（CutoutSheet）。まだ無ければ、やさしい一文を出す。
 */
import { useComputed, useSignalEffect } from '@preact/signals';
import type { ComponentType } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { POSTER_SIZE } from '../../contracts/design.ts';
import { Poster } from '../../poster/index.ts';
import { Button, EmptyState, Icon, PhoneBar, PhoneHome, PhoneSection, Sheet, Spinner, ToastStack, VoteCard, type ToastItem } from '../../ui/index.ts';
import type { MissionId, SushiAvatar } from '../../contracts/room.ts';

import type { AppContextX } from '../context.ts';
import { ErrorBoundary } from '../ErrorBoundary.tsx';
import { TitleSample, useDecided, useTitleVotes } from '../panels/daimoku/index.tsx';
import { isTitleDecided } from '../guide/facts.ts';
import { loadCutoutSheet, type CutoutSheetProps } from '../seams.ts';
import { posterAssets, withPreview } from '../stage/Fallback.tsx';
import { toKitToast } from '../stage/StageArea.tsx';
import s from '../app.module.css';
import ph from './phone.module.css';

/**
 * スマホの「使い方」。スマホでできることだけを書く
 * （パソコンの「使い方」は、タブ・ドラッグ・カーソルの話なので、スマホでは当てはまらない）
 */
const PHONE_HELP: { title: string; rows: { q: string; a: string }[] }[] = [
  {
    title: 'スマホでできること',
    rows: [
      { q: 'イラストを撮影', a: '紙に描いた絵を撮影すると、周りを切り抜いて、全員のイラスト一覧に追加します。ポスターにはパソコンで配置します' },
      { q: 'ポスターを見る', a: '全員と同じポスターが表示されます。2本の指で拡大できます' },
    ],
  },
  {
    title: '困ったときは',
    rows: [
      { q: 'うまく切り抜けない', a: '白い紙に濃いペンで描いて、明るい場所で真上から撮影してください' },
      { q: '画面が動かなくなった', a: 'ページを再読み込みしてください。続きから再開できます' },
    ],
  },
];
/** スマホだけで参加しているメンバーに足す 1 行（接続したスマホでは、投票はパソコンでする） */
const PHONE_HELP_VOTE = { q: '投票する', a: 'タイトルと用紙の向きに投票できます。決定するのはホストです' };

function PhoneHelp({ open, onClose, companion }: { open: boolean; onClose: () => void; companion: boolean }) {
  return (
    <Sheet open={open} onClose={onClose} title="使い方" data-testid="phone-help-sheet">
      {PHONE_HELP.map((g, i) => (
        <section class={ph.help} key={g.title}>
          <h3>{g.title}</h3>
          <dl>
            {[...g.rows, ...(i === 0 && !companion ? [PHONE_HELP_VOTE] : [])].map((r) => (
              <div key={r.q}>
                <dt>{r.q}</dt>
                <dd>{r.a}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </Sheet>
  );
}

export function PhoneRoom({ ctx }: { ctx: AppContextX }) {
  const [step, setStep] = useState<'home' | 'cam'>(ctx.link.mode === 'cam' ? 'cam' : 'home');
  const [help, setHelp] = useState(false);
  const me = ctx.store.me.value;
  const mission = ctx.store.meta.value?.mission ?? 'lobby';
  const locked = !!ctx.store.meta.value?.locked && !ctx.store.canEdit.value;
  // 撮影の画面が開いているあいだは、送信のお知らせを出さない（撮影の画面の「完了」が同じことを言うため）
  const camOpen = useRef(step === 'cam');
  camOpen.current = step === 'cam';
  useSendStatus(ctx, camOpen);
  // 鍵がかかったら、撮る画面からホームにもどす（撮った絵はレーンに入るが、置けないため）
  useEffect(() => {
    if (locked && step === 'cam') setStep('home');
  }, [locked]);
  if (!me) return null;
  const who = { kind: me.avatar, name: me.name };
  // パソコンにつないだスマホ（その人のカメラ）。投票の欄は出さない（ポスターは見られる）
  const companion = !!me.owner;
  // スマホに出す知らせは、ミッション・鍵・自分の絵の届きぐあいだけ（ほかの人の変更は出さない）。下に 1 つ。〔もどす〕は出さない
  const toasts: ToastItem[] = ctx.toastsX.value.filter((t) => t.phone).map((t) => toKitToast(t, { noAction: true }));

  return (
    <div class={s.phoneRoot} data-testid="phone-room">
      {step === 'cam' ? (
        <ErrorBoundary where="phone:cutout">
          <CutoutSeam ctx={ctx} onClose={() => setStep('home')} me={who} mission={mission} />
        </ErrorBoundary>
      ) : (
        <PhoneMain ctx={ctx} me={who} mission={mission} locked={locked} companion={companion} onShoot={() => !locked && setStep('cam')} onHelp={() => setHelp(true)} />
      )}
      <PhoneHelp open={help} onClose={() => setHelp(false)} companion={companion} />
      <ToastStack toasts={toasts} onDismiss={(id) => ctx.dismissToast(id)} placement="screen" max={1} class={step === 'cam' ? ph.toastLift : undefined} />
    </div>
  );
}

/**
 * スマホのはじめの画面（タブもステップも無い。1 枚にまとめる）:
 *   つないだスマホ（その人のカメラ）… 大きな「イラストを撮影」と、ポスター
 *   スマホだけのメンバー … ポスター →〔イラストを撮影〕→（まだ決まっていなければ）タイトルと用紙の向きの投票
 */
function PhoneMain({ ctx, me, locked, companion, onShoot, onHelp }: { ctx: AppContextX; me: { kind: SushiAvatar; name: string }; mission: MissionId; locked: boolean; companion: boolean; onShoot: () => void; onHelp: () => void }) {
  const blocked = locked ? 'ホストが編集をロックしています' : undefined;
  const sheet = (
    <ErrorBoundary where="phone:sheet">
      <PhoneSection title="ポスター">
        <PhoneSheet ctx={ctx} />
        <p class={s.phoneHint}>2本の指で拡大できます</p>
      </PhoneSection>
    </ErrorBoundary>
  );
  if (companion) {
    return (
      <PhoneHome me={me} mission="sushi" onShoot={onShoot} shootBlocked={blocked} onHelp={onHelp} sub={`${me.name}さんのスマホ`}>
        {sheet}
      </PhoneHome>
    );
  }
  const title = decidedLine(ctx, 'daimoku');
  const orient = decidedLine(ctx, 'narabe');
  return (
    <div class={ph.page} data-testid="phone-home">
      <PhoneBar me={me} onHelp={onHelp} />
      <div class={ph.body}>
        {sheet}
        <div class={ph.shoot}>
          <Button variant="primary" size="lg" block icon={locked ? 'lock' : 'camera'} disabled={locked} onClick={onShoot} data-testid="shoot">
            イラストを撮影
          </Button>
          {blocked ? <p class={ph.blocked}>{blocked}</p> : <p class={ph.shootNote}>紙に描いた絵を撮影すると、周りを切り抜いてイラスト一覧に追加します</p>}
        </div>
        {title ? (
          <p class={ph.decided} role="status" data-testid="phone-decided">
            <Icon name="check" size={16} stroke={3} />
            {title}
          </p>
        ) : (
          <ErrorBoundary where="phone:vote">
            <PhoneVote ctx={ctx} />
          </ErrorBoundary>
        )}
        {orient ? (
          <p class={ph.decided} role="status" data-testid="phone-decided-orientation">
            <Icon name="check" size={16} stroke={3} />
            {orient}
          </p>
        ) : (
          <ErrorBoundary where="phone:orient">
            <PhoneOrientVote ctx={ctx} />
          </ErrorBoundary>
        )}
      </div>
    </div>
  );
}

/** 用紙の向きの投票（スマホ）。押すと自分の票、もう一度押すと取り消す */
function PhoneOrientVote({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const { counts, mine } = useComputed(() => {
    const votes = store.votes.value.orientation ?? {};
    const ids = new Set(store.members.value.map((m) => m.uid));
    const c: Record<'landscape' | 'portrait', number> = { landscape: 0, portrait: 0 };
    for (const [uid, v] of Object.entries(votes)) if (ids.has(uid) && (v === 'landscape' || v === 'portrait')) c[v] += 1;
    const my = votes[store.uid];
    return { counts: c, mine: my === 'landscape' || my === 'portrait' ? my : null };
  }).value;
  const now = store.design.value.orientation;
  return (
    <PhoneSection title="用紙の向きに投票">
      <div class={ph.orient} role="group" aria-label="用紙の向き">
        {(['landscape', 'portrait'] as const).map((o) => (
          <button
            type="button"
            class={ph.orientCard}
            aria-pressed={mine === o ? 'true' : 'false'}
            onClick={() => store.vote('orientation', mine === o ? null : o)}
            data-testid={`phone-orient-${o}`}
            key={o}
          >
            <span class={ph.orientPaper} data-o={o} aria-hidden="true" />
            <span class={ph.orientName}>{o === 'landscape' ? '横向き' : '縦向き'}</span>
            <span class={ph.orientMeta}>
              {counts[o]}票{now === o ? '・今の向き' : ''}
            </span>
            <span class={ph.orientAct}>{mine === o ? '投票済み' : '投票する'}</span>
          </button>
        ))}
      </div>
    </PhoneSection>
  );
}

/**
 * いまのステップで決まったことの 1 行（決まっていなければ null）。
 * タイトル: パソコンと同じ isTitleDecided（決定の記録が、いまの案と同じ）。向き: 決定の記録がある（orientationDecidedNow と同じ決まり）
 */
export function decidedLine(ctx: AppContextX, mission: MissionId): string | null {
  try {
    if (mission === 'daimoku' && isTitleDecided(ctx)) {
      const id = ctx.store.design.value.titleVariant;
      const v = ctx.packs.pack.value.blocks.title.variants.find((x) => x.id === id);
      return v ? `タイトルは「${v.label}」に決まりました` : 'タイトルが決まりました';
    }
    if (mission === 'narabe' && ctx.store.meta.value?.decided?.orientation) {
      return `用紙の向きは「${ctx.store.design.value.orientation === 'portrait' ? '縦向き' : '横向き'}」に決まりました`;
    }
  } catch {
    /* 分からなければ、いつもの形 */
  }
  return null;
}

/** 絵を送ったあとの届きぐあい: 「おくっています…」→「とどいた」、8 秒こえたら「つながりが弱い」 */
export const SEND_SLOW_MS = 8000;
function useSendStatus(ctx: AppContextX, camOpen: { current: boolean }) {
  const { store } = ctx;
  const known = useRef<Set<string> | null>(null);
  const sending = useRef<{ since: number; slow: boolean } | null>(null);
  useSignalEffect(() => {
    const mine = store.assets.value.filter((a) => a.by === store.uid).map((a) => a.id);
    const n = store.pending.value;
    if (!known.current) {
      known.current = new Set(mine);
      return;
    }
    const fresh = mine.filter((id) => !known.current!.has(id));
    for (const id of fresh) known.current.add(id);
    if (fresh.length > 0) {
      sending.current = { since: Date.now(), slow: false };
      if (!camOpen.current) ctx.toast({ text: '送信中…', tone: 'info', ttl: 0, phone: true, key: 'send' });
    }
    const st = sending.current;
    if (!st || n > 0) return;
    sending.current = null;
    // 「つながりが弱い」を出していたら、それも消す
    for (const t of ctx.toastsX.peek()) if (t.key === 'send-slow' || (camOpen.current && t.key === 'send')) ctx.dismissToast(t.id);
    // 撮影の画面の「完了」が同じことを言っているあいだは、お知らせを重ねない（ホームに戻っていたら知らせる）
    if (!camOpen.current) ctx.toast({ text: '送信しました。パソコンのイラスト一覧に追加されました', tone: 'good', ttl: 5000, phone: true, key: 'send' });
  });
  useEffect(() => {
    const iv = setInterval(() => {
      const st = sending.current;
      if (!st || st.slow || Date.now() - st.since < SEND_SLOW_MS) return;
      if (store.pending.peek() === 0) return;
      st.slow = true;
      if (camOpen.current) return;
      ctx.toast({ text: '通信が不安定です。このままお待ちください（閉じると送信されません）', tone: 'warn', ttl: 0, phone: true, key: 'send-slow' });
    }, 500);
    return () => clearInterval(iv);
  }, [ctx]);
}

function PhoneVote({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const variants = ctx.packs.pack.value.blocks.title.variants;
  const { byId, mine, total } = useTitleVotes(ctx);
  const decided = useDecided(ctx);
  const tryingId = ctx.trying.value?.patch.titleVariant ?? null;
  return (
    <PhoneSection title="タイトルに投票">
      <div class={s.voteList}>
        {variants.map((v) => (
          <VoteCard
            kind={v.label}
            preview={<TitleSample ctx={ctx} variant={v} />}
            voters={byId[v.id] ?? []}
            total={total}
            voted={mine === v.id}
            onVote={() => store.vote('title', mine === v.id ? null : v.id)}
            onTry={() =>
              tryingId === v.id || v.id === store.design.peek().titleVariant
                ? ctx.stopTrying()
                : ctx.tryOut({ label: `タイトル「${v.label}」`, patch: { titleVariant: v.id }, apply: () => store.setTitleVariant(v.id) })
            }
            trying={tryingId === v.id}
            decided={decided === v.id}
          />
        ))}
      </div>
      {tryingId && (
        <div class={s.phoneTry}>
          <span>
            <Icon name="eye" size={16} /> プレビュー中（自分の画面だけ）
          </span>
          <Button size="sm" variant="quiet" onClick={() => ctx.stopTrying()}>
            やめる
          </Button>
        </div>
      )}
    </PhoneSection>
  );
}

/** 読むだけのポスター。指 2 本で拡大・移動、2 回たたくと戻る */
export function PhoneSheet({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const design = useComputed(() => withPreview(store.design.value, ctx.preview.value)).value;
  const paper = POSTER_SIZE[design.orientation] ?? POSTER_SIZE.landscape;
  const assets = useMemo(() => posterAssets(store), [store]);
  const [view, setView] = useState({ k: 1, x: 0, y: 0 });
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const start = useRef<{ d: number; k: number; cx: number; cy: number; x: number; y: number } | null>(null);
  const lastTap = useRef(0);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setW(el.clientWidth);
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => setView({ k: 1, x: 0, y: 0 }), [design.orientation]);

  const base = w > 0 ? w / paper.w : 0;
  const h = paper.h * base;

  const clampView = (v: { k: number; x: number; y: number }) => {
    const k = Math.min(8, Math.max(1, v.k));
    const maxX = 0;
    const minX = w - w * k;
    const minY = h - h * k;
    return { k, x: Math.min(maxX, Math.max(minX, v.x)), y: Math.min(0, Math.max(minY, v.y)) };
  };

  const onDown = (e: PointerEvent) => {
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* なくてもよい */
    }
    begin();
    if (pts.current.size === 1) {
      const now = Date.now();
      if (now - lastTap.current < 300) setView({ k: 1, x: 0, y: 0 });
      lastTap.current = now;
    }
  };
  const begin = () => {
    const r = box.current?.getBoundingClientRect();
    const list = [...pts.current.values()];
    if (!r || list.length === 0) return;
    const cx = list.reduce((a, p) => a + p.x, 0) / list.length - r.left;
    const cy = list.reduce((a, p) => a + p.y, 0) / list.length - r.top;
    const d = list.length > 1 ? Math.hypot(list[0]!.x - list[1]!.x, list[0]!.y - list[1]!.y) : 0;
    start.current = { d, k: view.k, cx, cy, x: view.x, y: view.y };
  };
  const onMove = (e: PointerEvent) => {
    if (!pts.current.has(e.pointerId)) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const st = start.current;
    const r = box.current?.getBoundingClientRect();
    if (!st || !r) return;
    const list = [...pts.current.values()];
    const cx = list.reduce((a, p) => a + p.x, 0) / list.length - r.left;
    const cy = list.reduce((a, p) => a + p.y, 0) / list.length - r.top;
    let k = st.k;
    if (list.length > 1 && st.d > 0) k = st.k * (Math.hypot(list[0]!.x - list[1]!.x, list[0]!.y - list[1]!.y) / st.d);
    if (k <= 1.001 && st.k <= 1.001) return; // 拡大していないときは、ページをふつうにスクロールさせる
    // 指の中心の下の点を、指について動かす
    const px = (st.cx - st.x) / st.k;
    const py = (st.cy - st.y) / st.k;
    setView(clampView({ k, x: cx - px * k, y: cy - py * k }));
  };
  const onUp = (e: PointerEvent) => {
    pts.current.delete(e.pointerId);
    begin();
  };

  const zoomed = view.k > 1.001;
  return (
    <div
      ref={box}
      class={s.phoneSheet}
      style={{ height: `${h || 200}px`, touchAction: zoomed ? 'none' : 'pan-y' }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      data-testid="phone-sheet"
      data-trying={ctx.preview.value ? 'true' : undefined}
    >
      {base > 0 && (
        <div class="ui-poster-slot" style={{ width: `${paper.w}px`, height: `${paper.h}px`, transform: `translate(${view.x}px, ${view.y}px) scale(${base * view.k})`, transformOrigin: '0 0' }}>
          <Poster pack={ctx.packs.pack.value} design={design} assets={assets} mode="screen" />
        </div>
      )}
    </div>
  );
}

/** 切り抜きの画面の継ぎ目。読めるまで待ち、読めなければ一文 */
function CutoutSeam({ ctx, onClose, me, mission }: { ctx: AppContextX; onClose: () => void; me: { kind: import('../../contracts/room.ts').SushiAvatar; name: string }; mission: import('../../contracts/room.ts').MissionId }) {
  const [Comp, setComp] = useState<ComponentType<CutoutSheetProps> | null | 'loading'>('loading');
  useEffect(() => {
    let alive = true;
    void loadCutoutSheet().then((c) => alive && setComp(() => c));
    return () => {
      alive = false;
    };
  }, []);
  if (Comp === 'loading') {
    return (
      <div class={s.phoneFallback}>
        <PhoneBar me={me} mission={mission} />
        <div class={s.phoneFallbackBody}>
          <Spinner size={22} label="開いています…" />
        </div>
      </div>
    );
  }
  if (!Comp) {
    return (
      <div class={s.phoneFallback} data-testid="cutout-missing">
        <PhoneBar me={me} mission={mission} />
        <div class={s.phoneFallbackBody}>
          <EmptyState
            title="撮影機能を準備しています"
            text="もう少しお待ちください。描いた絵は、手元に置いておいてください"
            action={
              <Button variant="primary" icon="arrowBack" onClick={onClose}>
                戻る
              </Button>
            }
          />
        </div>
      </div>
    );
  }
  return <Comp ctx={ctx} source="camera" onClose={onClose} />;
}
