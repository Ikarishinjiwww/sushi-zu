/**
 * まんなかの舞台。編集の舞台（なければ代わり）と、その上の道具（プレビューの帯・見え方・お知らせ・1 行の知らせ）。
 *
 * - プレビュー中だけのキー: ← →（前・次の案）、Esc（やめる）、Space（押しているあいだ、反映前と比べる）。
 *   文字を入れる欄にいるとき・ダイアログが開いているときは効かない。Enter では反映しない（まちがって全員に反映しない）。
 * - 全員に反映されたとき（events.ts の sweepTick）、ポスターが 250ms でうつり変わる。
 * - 色覚シミュレーション（ctx.cvd）: ポスターの外側の要素に data-cvd を付け、P 型・D 型の色の見え方のフィルターをかける。
 *   印刷・PDF は別の画面（print）で作るので、効かない。
 *
 * 継ぎ目: src/editor/index.ts の PosterEditor を、読めたら使う（seams.ts の loadEditor）。
 * 読めるまで・読めなければ PosterFallback（同じ props と ref）。
 */
import { useComputed, useSignal } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { POSTER_SIZE } from '../../contracts/design.ts';
import type { ViewDistance } from '../../contracts/poster.ts';
import { Button, Dialog, Icon, Stage, StageControls, ToastStack, TryBar, cx, type Distance, type ToastItem } from '../../ui/index.ts';
import { sharedMetrics } from '../guide/facts.ts';
import { overflowCm } from '../panels/narabe/fix.ts';
import { runFitFromNudge } from '../room/overflow.ts';
import { undoFailText, undoMine } from '../room/undoMark.ts';
import { fitStateKey, planFor } from '../panels/narabe/plan.ts';
import { pressedSpot, type PressedSpot } from '../text/pressed.ts';
import { assignSlot } from '../lane/index.ts';
import { packFor } from '../../content/index.ts';
import { isFinished } from '../room/finished.ts';
import { SinceLast } from '../room/SinceLast.tsx';
import * as askModule from '../ask/index.ts';
import type { AppContextX, ToastX } from '../context.ts';
import { ErrorBoundary } from '../ErrorBoundary.tsx';
import { loadEditor, type EditorComponent } from '../seams.ts';
import { sweepTick } from '../room/events.ts';
import { useConnection } from '../room/hooks.ts';
import { stageNoteKind } from '../room/lines.ts';
import { HELPER_NAME } from '../../ui/helperName.ts';
import { PosterFallback } from './Fallback.tsx';
import { decideHooks, isOverflowTrial, voteTrialOf } from '../guide/voteTrial.ts';
import { makeHandleRefs } from './handle.ts';
import s from '../app.module.css';
import rail from './rail.module.css';

const TO_KIT: Record<ViewDistance, Distance | null> = { fit: null, '3m': '3', '1.5m': '1.5', actual: 'real' };
const FROM_KIT: Record<Distance, ViewDistance> = { '3': '3m', '1.5': '1.5m', real: 'actual' };

/** 舞台に出ている紙の倍率を、画面から測る（操作口に倍率を聞く口がないため） */
function useMeasuredZoom(host: { current: HTMLElement | null }, orientation: 'landscape' | 'portrait'): number {
  const [zoom, setZoom] = useState(0);
  useEffect(() => {
    let raf = 0;
    const read = () => {
      const el = host.current?.querySelector<HTMLElement>('.poster');
      if (!el) return;
      const w = el.getBoundingClientRect().width;
      const z = w / (POSTER_SIZE[orientation]?.w ?? 4494);
      if (Number.isFinite(z) && z > 0) setZoom((p) => (Math.abs(p - z) < 0.002 ? p : z));
    };
    const iv = setInterval(read, 400);
    const kick = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(read);
    };
    const el = host.current;
    el?.addEventListener('wheel', kick, { passive: true });
    el?.addEventListener('pointerup', kick);
    kick();
    return () => {
      clearInterval(iv);
      cancelAnimationFrame(raf);
      el?.removeEventListener('wheel', kick);
      el?.removeEventListener('pointerup', kick);
    };
  }, [orientation]);
  return zoom;
}

/** 画面の知らせ → 部品の知らせ */
export function toKitToast(t: ToastX, opts: { noAction?: boolean } = {}): ToastItem {
  return {
    id: t.id,
    text: t.text,
    who: t.who,
    tone: t.tone === 'good' ? 'ok' : t.tone === 'warn' ? 'warn' : 'plain',
    duration: t.ttl ?? 5000,
    action: t.action && !opts.noAction ? { label: t.action.label, onClick: t.action.run, icon: t.undoOf != null || /元に戻す/.test(t.action.label) ? 'undo' : undefined } : undefined,
  };
}

/** 文字を書く欄・目もり・ダイアログの中では、← → を横どりしない */
export function keyIsForField(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  if (!t || typeof t.closest !== 'function') return false;
  if (t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role=slider], [role=spinbutton], [role=radiogroup], [role=tablist], [role=listbox], [role=menu]')) return true;
  return false;
}

/** ダイアログ・シートが開いているか（そのあいだ、舞台のキーは効かせない） */
function dialogOpen(): boolean {
  try {
    return !!document.querySelector('[role=dialog], [role=alertdialog]');
  } catch {
    return false;
  }
}

/**
 * プレビュー中の Space（押しているあいだ、反映前と比べる）と Esc（やめる）。Enter は「全員に反映」に届かせない。
 * Space は、ボタンにフォーカスがあっても比べる（カードを押した直後はカードにフォーカスがあるため）。
 * ただし「全員に反映」「やめる」にフォーカスがあるときは、そのボタンを押す（キーボードだけで使う人の道）。
 */
function useCompareKeys(ctx: AppContextX) {
  useEffect(() => {
    const stop = () => {
      if (ctx.comparing.peek()) ctx.comparing.value = false;
    };
    const down = (e: KeyboardEvent) => {
      if (!ctx.trying.peek() || e.isComposing) return;
      const t = e.target as HTMLElement | null;
      if (e.key === 'Enter' && t?.closest?.('[data-testid=try-bar] [data-guide=apply-all]')) {
        e.preventDefault();
        return;
      }
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (keyIsForField(e) || dialogOpen()) return;
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        ctx.stopTrying();
        return;
      }
      if (e.key === ' ' || e.code === 'Space') {
        if (t?.closest?.('[data-testid=try-bar] button:not([data-testid=try-compare])')) return;
        e.preventDefault();
        if (!e.repeat) ctx.comparing.value = true;
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.code === 'Space') stop();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', stop);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', stop);
      stop();
    };
  }, [ctx]);
}

/** 全員に反映されたとき、ポスターを 250ms でうつり変わらせる（動きを減らす設定では何もしない） */
function useSweep(host: { current: HTMLElement | null }) {
  const first = useRef(true);
  const tick = sweepTick.value;
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const el = host.current;
    if (!el || typeof el.animate !== 'function') return;
    try {
      const root = el.closest('.ui-root');
      const reduce = root?.getAttribute('data-motion') === 'reduce' || (root?.getAttribute('data-motion') !== 'full' && matchMedia('(prefers-reduced-motion: reduce)').matches);
      if (reduce) return;
      el.animate([{ opacity: 0.35, filter: 'saturate(0.6)' }, { opacity: 1, filter: 'none' }], { duration: 250, easing: 'cubic-bezier(.2,.7,.2,1)' });
    } catch {
      /* 動かないだけ */
    }
  }, [tick]);
}

/**
 * 色覚シミュレーションのフィルター（Machado ほか 2009 の、P 型・D 型の 2 色覚の行列）。
 * フィルターは線形の RGB で計算する（feColorMatrix の既定）。舞台に 1 つだけ置く。
 */
const CVD_P = '0.152286 1.052583 -0.204868 0 0  0.114503 0.786281 0.099216 0 0  -0.003882 -0.048116 1.051998 0 0  0 0 0 1 0';
const CVD_D = '0.367322 0.860646 -0.227968 0 0  0.280085 0.672501 0.047413 0 0  -0.011820 0.042940 0.968881 0 0  0 0 0 1 0';
function CvdFilters() {
  return (
    <svg width="0" height="0" aria-hidden="true" focusable="false" style={{ position: 'absolute', width: 0, height: 0 }}>
      <filter id="sushi-cvd-p" color-interpolation-filters="linearRGB">
        <feColorMatrix type="matrix" values={CVD_P} />
      </filter>
      <filter id="sushi-cvd-d" color-interpolation-filters="linearRGB">
        <feColorMatrix type="matrix" values={CVD_D} />
      </filter>
    </svg>
  );
}

/** ホストがルームにいない（切れた・閉じた）。読みこみ直しの数秒は数えない（ちらつかせない） */
function useHostAway(ctx: AppContextX): boolean {
  const { store } = ctx;
  const away = useComputed(() => {
    const host = store.meta.value?.hostUid;
    if (!host || store.isHost.value || store.phase.value !== 'ready') return false;
    return !store.members.value.some((m) => m.uid === host);
  }).value;
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!away) {
      setShown(false);
      return;
    }
    const t = setTimeout(() => setShown(true), 6000);
    return () => clearTimeout(t);
  }, [away]);
  return away && shown;
}

/** ためし中の帯の〔‹〕〔›〕を、キーボードの ← → でも */
function useTryKeys(ctx: AppContextX) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing) return;
      const step = ctx.trying.peek()?.step;
      if (!step) return;
      if (keyIsForField(e)) return;
      if (document.querySelector('[role=dialog], [role=alertdialog]')) return;
      // 舞台で絵を選んでいるときは、← → は絵を動かす
      const t = e.target as HTMLElement | null;
      if (ctx.selectedSticker.peek() && t?.closest?.('[data-editor-stage]')) return;
      const fn = e.key === 'ArrowLeft' ? step.prev : step.next;
      if (!fn) return;
      e.preventDefault();
      try {
        fn();
      } catch (err) {
        console.warn('[app] ほかのものをためせなかった', err);
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [ctx]);
}

export function useEditorComponent(): EditorComponent | null {
  const [Editor, setEditor] = useState<EditorComponent | null>(null);
  useEffect(() => {
    let alive = true;
    void loadEditor().then((E) => alive && E && setEditor(() => E));
    return () => {
      alive = false;
    };
  }, []);
  return Editor;
}

/** お知らせが、カウンターのふきだしと重なるあいだ、ふきだしの上へ逃がす */
function useNoticeLift(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    let el: HTMLElement | null = null;
    let lift = 0;
    const place = () => {
      el = document.querySelector<HTMLElement>('[data-ui-notices]');
      const bubble = document.querySelector<HTMLElement>('[data-testid=dock-bubble]');
      if (!el) return;
      let want = 0;
      if (bubble) {
        const n = el.getBoundingClientRect();
        const b = bubble.getBoundingClientRect();
        // いまの逃がし分を引いた、もとの場所で比べる
        const bottom = n.bottom + lift;
        const top = n.top + lift;
        if (n.left < b.right + 8 && n.right > b.left - 8 && top < b.bottom && bottom > b.top - 8) want = Math.ceil(bottom - b.top + 8);
      }
      if (want === lift) return;
      lift = want;
      el.style.setProperty('--ui-notice-lift', `${want}px`);
    };
    place();
    const iv = setInterval(place, 200);
    return () => {
      clearInterval(iv);
      el?.style.removeProperty('--ui-notice-lift');
    };
  }, [on]);
}

/** 帯が低くて文字を出さないときも、のせれば名前が分かるように: 説明の無いボタンに title を付ける */
function useRailTitles(host: { current: HTMLElement | null }, distance: ViewDistance): void {
  useEffect(() => {
    for (const b of host.current?.closest('[data-testid=stage]')?.querySelectorAll<HTMLElement>('[data-testid=stage-controls] button:has(> span)') ?? []) {
      if (!b.title) b.title = b.getAttribute('aria-label') ?? '';
    }
  }, [distance]);
}

export function StageArea({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const Editor = useEditorComponent();
  const host = useRef<HTMLDivElement>(null);
  const orientation = useComputed(() => ctx.preview.value?.orientation ?? store.design.value.orientation).value;
  const zoom = useMeasuredZoom(host, orientation);
  const trying = ctx.trying.value;
  const canEdit = store.canEdit.value;
  const editorFailed = useSignal(0);

  // 舞台ごとに別の受け口を渡す。操作口を消せるのは、それを入れた舞台だけ
  // （代わりの舞台が外れるときの null が、あとから入った本物の操作口を消さないように）
  useRailTitles(host, ctx.distance.value);
  const handleRefs = useMemo(() => makeHandleRefs(ctx.editor), [ctx]);

  // ポスターの、どの文を押したか（〔文を直す〕を開くとき、その文の欄を見せる）。道具の帯のボタンを押したときは変えない
  const pressed = useRef<PressedSpot | null>(null);
  const onPressStage = (e: PointerEvent) => {
    if ((e.target as Element | null)?.closest?.('button')) return;
    const poster = host.current?.querySelector<HTMLElement>('.poster');
    pressed.current = poster ? pressedSpot(poster, packFor(ctx.packs.pack.peek(), store.design.peek().orientation), e.clientX, e.clientY) : null;
  };

  const common = {
    store,
    pack: ctx.packs.pack,
    tool: ctx.tool.value,
    distance: ctx.distance.value,
    preview: ctx.preview,
    dragAsset: ctx.dragAsset,
    onMetrics: (m: Parameters<AppContextX['setMetrics']>[0]) => ctx.setMetrics(m),
    selected: ctx.selectedSticker.value,
    onSelect: (id: string | null) => (ctx.selectedSticker.value = id),
    onPickPart: (p: Parameters<NonNullable<import('../../contracts/poster.ts').PosterEditorProps['onPickPart']>>[0]) => (ctx.pickedPart.value = p),
    pickedPart: ctx.pickedPart.value?.part ?? null,
    // 作り直し 2: 「できること」の札・絵を置ける場所・ブロックの〔スタイル〕
    affordances: ctx.abilities.value,
    slotHints: ctx.slotHints.value,
    onSlotPick: (slot: import('../../contracts/design.ts').SlotId) => {
      ctx.slotPicked.value = slot;
      // 選ぶ窓は、イラストのタブが持っている（ほかのタブで〔入れ替え〕を押したとき）
      ctx.board.value = null;
      if (ctx.panel.peek() !== 'sushi') ctx.panel.value = 'sushi';
    },
    onSlotRemove: (slot: import('../../contracts/design.ts').SlotId) => {
      if (!store.design.peek().slots[slot] || !assignSlot(ctx, slot, null)) return;
      const entry = store.undoTarget.peek()?.id;
      ctx.toast({
        text: 'イラストを外しました',
        tone: 'info',
        ttl: 6000,
        ...(entry ? { undoOf: entry, action: { label: '元に戻す', run: () => void (undoMine(store, entry) || ctx.toast({ text: undoFailText(store), tone: 'info', ttl: 3000 })) } } : {}),
      });
    },
    // 道具の帯の〔言葉で変える〕: 札を付けて、カウンターの欄にカーソルを入れる
    onAsk: (about: { block?: import('../../contracts/content.ts').BlockId; assetId?: string; label: string }) => ctx.askWith(about),
    // 道具の帯の〔文を直す〕: 右のパネルに編集を出す（タイトルは、いまポスターに出ている案）
    onEditText: (block: import('../../contracts/content.ts').BlockId) => ctx.openText(block, undefined, pressed.current?.block === block ? pressed.current : null),
    onBlockStyle: (block: import('../../contracts/content.ts').BlockId) => {
      ctx.styleBlock.value = block;
      ctx.panel.value = 'funiki';
    },
  };

  const toasts: ToastItem[] = ctx.toastsX.value.filter((t) => !t.phoneOnly).map((t) => toKitToast(t));
  useTryKeys(ctx);
  useCompareKeys(ctx);
  useSweep(host);

  const conn = useConnection(ctx);
  const hostAway = useHostAway(ctx);
  const cvd = ctx.cvd.value;
  const comparing = ctx.comparing.value;

  // 下のふちの列: 右に見え方の道具、左にためし中の帯（重ならない。せまければ帯が上の段へ）
  // タイトル案・向きのプレビュー: 帯の主ボタンは、メンバー「この案に投票」（投票済みなら取り消し）・ホスト「この案に決定」。
  // 「全員に反映」は出さない（タイトルと向きは、投票とホストの決定だけで決まる。決定のあとに古いプレビューから書きかえない）
  const vote = voteTrialOf(trying);
  const isHostNow = store.isHost.value;
  const myVote = vote ? (store.votes.value[vote.kind] ?? {})[store.uid] ?? null : null;
  const voteDecided = !!vote && !isHostNow && !!store.meta.value?.decided?.[vote.kind];
  // 決定が届いたら（新しく書かれた・変わった）、全員の画面で、その種類のプレビューを終わらせる
  // （決定のあとに、決定の前から開いていたプレビューが残らないように。お祝いのカードが出るので、お知らせは足さない）
  const decidedTitle = store.meta.value?.decided?.title ?? null;
  const decidedOrient = store.meta.value?.decided?.orientation ?? null;
  const lastDecided = useRef<{ title: unknown; orientation: unknown } | null>(null);
  useEffect(() => {
    const prev = lastDecided.current;
    lastDecided.current = { title: decidedTitle, orientation: decidedOrient };
    if (!prev) return;
    const t = voteTrialOf(ctx.trying.peek());
    if (!t) return;
    if ((t.kind === 'title' && decidedTitle && decidedTitle !== prev.title) || (t.kind === 'orientation' && decidedOrient && decidedOrient !== prev.orientation)) ctx.stopTrying();
  }, [decidedTitle, decidedOrient]);
  // 入りきらないプレビュー（文字をいちばん小さくしても）を「全員に反映」するときは、1 回たずねる
  const [askOverflow, setAskOverflow] = useState(false);
  const voteAction = () => {
    if (!vote) return;
    if (isHostNow) {
      if (vote.kind === 'title') decideHooks.title?.(vote.value);
      else decideHooks.orientation?.(vote.value);
      return;
    }
    if (myVote === vote.value) {
      store.vote(vote.kind, null);
      ctx.toast({ text: '投票を取り消しました', tone: 'info', ttl: 3000 });
    } else store.vote(vote.kind, vote.value);
  };

  const dock = [
    <StageControls
      key="controls"
      class={rail.rail}
      zoom={zoom || 0.1}
      onZoomIn={() => ctx.editor.peek()?.zoomBy(1.25)}
      onZoomOut={() => ctx.editor.peek()?.zoomBy(0.8)}
      onFit={() => {
        ctx.distance.value = 'fit';
        ctx.editor.peek()?.fit();
      }}
      distance={TO_KIT[ctx.distance.value]}
      onDistance={(dd) => {
        ctx.distance.value = dd ? FROM_KIT[dd] : 'fit';
        if (!dd) ctx.editor.peek()?.fit();
      }}
    />,
    trying && !trying.peek ? (
      <TryBar
        key="try"
        what={trying.label}
        onApply={vote ? voteAction : isOverflowTrial(trying) ? () => setAskOverflow(true) : () => ctx.applyTrying()}
        onCancel={() => ctx.stopTrying()}
        applyDisabled={vote ? !store.me.value || voteDecided : !canEdit}
        applyLabel={vote ? (isHostNow ? 'この案に決定' : myVote === vote.value ? '投票済み' : 'この案に投票') : undefined}
        applyDone={!!vote && !isHostNow && myVote === vote.value}
        applyHint={vote && !isHostNow && myVote === vote.value ? 'クリックで取り消し' : undefined}
      />
    ) : null,
  ];

  // 上のふち: 1 行の知らせ（お知らせは左下の notices）。いちばん大事な 1 つだけ
  const kind = stageNoteKind({
    offline: conn === 'offline',
    locked: store.meta.value?.locked === true,
    isHost: store.isHost.value,
    hostAway,
    joined: !!store.me.value,
    trying: !!trying,
  });
  const NOTE: Record<NonNullable<typeof kind>, { icon: 'retry' | 'lock' | 'people'; text: string; testid: string }> = {
    offline: { icon: 'retry', text: '接続が切れています。再接続すると、自動で続きから再開します', testid: 'offline-note' },
    // 仕上げで「完成」にしたあとのロックは、完成したと言う（ふつうのロックのときの文は、いままで）
    locked:
      isFinished(store)
        ? { icon: 'lock', text: '完成しました。編集はロックされています', testid: 'locked-note' }
        : { icon: 'lock', text: 'ホストが編集をロックしています', testid: 'locked-note' },
    'host-away': { icon: 'people', text: 'ホストが一時的に離れています。作業は続けられます', testid: 'host-away-note' },
    'view-only': { icon: 'lock', text: 'ルームに参加していないため、閲覧のみです', testid: 'view-only-note' },
  };
  // 「反映前と比べる」のあいだは、いま見ているのがどちらかを言う（ボタンを押している見た目だけでは、紙の上で分からない）
  const note = comparing && trying ? (
    <p key="compare" class={s.stageNoteInline} role="status" data-testid="compare-note">
      <Icon name="compare" size={16} />
      反映前のポスターを表示しています
    </p>
  ) : kind ? (
    <p key={kind} class={s.stageNoteInline} role="status" data-testid={NOTE[kind].testid}>
      <Icon name={NOTE[kind].icon} size={16} />
      {NOTE[kind].text}
    </p>
  ) : null;
  const top = [note, <SinceLast key="since" ctx={ctx} />];
  // ポスターのそば（下のふちの外・左）に、いまどちらの文章が出ているかの小さい札（サンプルの文字が「文字化け？」に見えないように）。
  // 「文章は決まっている」とは言わない。いま何が出ているかだけを言う。プレビュー中は帯が同じ場所に出るので出さない
  const source = ctx.packs.source.value;
  // その右に、どのタブでも「用紙に収まっているか」（レイアウトのパネルと同じ測りもの）
  const fitM = sharedMetrics(ctx);
  const fitOver = fitM && fitM.fontsReady && Number.isFinite(fitM.overflowY) ? fitM.overflowY : null;
  // はみ出しているとき、自動調整で収まるかを先に調べる。収まらないと分かっていて、いちばん新しい変更が自分のものなら、札のボタンは〔元に戻す〕
  const [noFit, setNoFit] = useState<string | null>(null);
  const designNow = store.design.value;
  const fitKey = fitOver !== null && fitOver > 0 ? fitStateKey(ctx, designNow, ctx.packs.pack.value) : '';
  useEffect(() => {
    if (!fitKey || !store.canEdit.peek()) return;
    let alive = true;
    let tries = 0;
    let t: ReturnType<typeof setTimeout>;
    const look = () => {
      void planFor(ctx, store.design.peek()).then((plan) => {
        if (!alive) return;
        // 測れなかった（レイアウトのタブの見こみなど、ほかの測りものと重なった）: 「収まらない」と決めつけず、少し待って測り直す
        if (!plan && (tries += 1) < 5) {
          t = setTimeout(look, 1200);
          return;
        }
        setNoFit(plan && plan.fits && plan.changes.length > 0 ? null : fitKey);
      });
    };
    t = setTimeout(look, 600);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [fitKey]);
  useNoticeLift(toasts.length > 0 && !ctx.abilities.value);
  // 〔使い方〕を開いたら、ポスターを画面に収めてから説明を見せる（説明の線が、画面の外を指さないように）
  const showUsage = ctx.abilities.value;
  useEffect(() => {
    if (!showUsage) return;
    ctx.distance.value = 'fit';
    ctx.editor.peek()?.fit();
  }, [showUsage]);
  const newest = store.history.value[0];
  const topMine = !!newest && store.canUndo.value && store.undoTarget.value?.id === newest.id;
  const fitUndo = !!fitKey && noFit === fitKey && topMine;
  const textNote = (
    // お知らせが出ているあいだは見えなくするだけ（取りのぞくと、下の空きが変わってポスターが動く）
    <div class={s.stageChips} data-hidden={toasts.length > 0 || ctx.abilities.value ? 'true' : undefined}>
      <p class={s.textSource} data-testid="text-source" data-source={source === 'dummy' ? 'sample' : 'real'}>
        <Icon name="sheet" size={14} />
        {source === 'dummy' ? 'サンプルの文章を表示中' : store.isHost.value && !store.sealed.value ? '本番の文章を表示中（このパソコンだけ）' : '本番の文章を表示中'}
      </p>
      {fitOver !== null && (
        <p class={cx(s.textSource, s.fitChip, fitOver > 0 && s.fitChipOver)} data-testid="fit-chip" data-over={fitOver > 0 ? 'true' : 'false'}>
          <Icon name={fitOver > 0 ? 'alert' : 'check'} size={14} stroke={2.6} />
          {fitOver > 0 ? `用紙から${overflowCm(fitOver).toFixed(1)}cmはみ出しています` : '用紙に収まっています'}
          {fitOver > 0 && store.canEdit.value && (
            fitUndo ? (
              <button
                type="button"
                class={s.fitChipBtn}
                onClick={() => {
                  if (!undoMine(store)) ctx.toast({ text: undoFailText(store), tone: 'info', ttl: 3000 });
                }}
                data-testid="fit-chip-undo"
              >
                元に戻す
              </button>
            ) : (
              <button type="button" class={s.fitChipBtn} onClick={() => void runFitFromNudge(ctx)} data-testid="fit-chip-fix">
                {noFit === fitKey ? '収め方を選ぶ' : '自動調整'}
              </button>
            )
          )}
        </p>
      )}
    </div>
  );
  // のぞき見（カードにのせているあいだ）: 帯は出さず、左上に小さい札だけ
  const peekNote = trying?.peek ? (
    <p class={s.peekNote} data-testid="peek-note" role="status">
      <Icon name="far" size={14} />
      プレビュー中（自分の画面だけ）：{trying.label}
    </p>
  ) : null;
  // お知らせ: 左下の 2 つの席。ためし中の帯の上に出るときは 1 つだけ（紙の上にかかるのは 1 行まで）
  // 〔使い方〕の説明が出ているあいだは、お知らせを隠す（重ならないように。閉じれば、残っているものは出る）
  const notices = toasts.length > 0 && !ctx.abilities.value ? <ToastStack toasts={toasts} onDismiss={(id) => ctx.dismissToast(id)} placement="dock" max={trying ? 1 : 2} /> : undefined;

  return (
    // 舞台の列: 上がポスター（のこりの高さぜんぶ）、下が「言葉でたのむ」のカウンター（AskDock。役 S）。
    // カウンターの段が開いて高くなると、ポスターの台が低くなり、舞台が自分で全体表示を合い直す（自分で動かしていなければ）
    <div class={s.stageCol} data-testid="stage-col">
    <Stage class={s.stageGrow} top={top} dock={dock} notices={notices} chrome={trying && !trying.peek ? undefined : textNote} data-testid="stage">
      {peekNote}
      <CvdFilters />
      <div
        ref={host}
        onPointerDownCapture={onPressStage}
        class={s.stageHost}
        data-editor={Editor && !editorFailed.value ? 'editor' : 'fallback'}
        data-cvd={cvd ?? undefined}
        data-comparing={comparing && trying ? 'true' : undefined}
        data-testid="stage-host"
      >
        {Editor && editorFailed.value < 3 ? (
          <ErrorBoundary
            where="editor"
            onReset={() => (editorFailed.value += 1)}
            renderError={(reset) => (
              <>
                <PosterFallback {...common} ref={handleRefs.rescue} />
                <p class={s.stageNoteTop} role="alert" data-testid="oops">
                  <Icon name="alert" size={16} />
                  編集機能を読み込めませんでした。表示はできます
                  <button type="button" class={s.inlineBtn} onClick={reset}>
                    再読み込み
                  </button>
                </p>
              </>
            )}
          >
            <Editor {...common} ref={handleRefs.editor} stickerTools={ctx.stickerTools.value ?? undefined} />
          </ErrorBoundary>
        ) : (
          <PosterFallback {...common} ref={handleRefs.fallback} />
        )}
      </div>
      <Dialog
        open={askOverflow && !!trying}
        onClose={() => setAskOverflow(false)}
        title="この向きでは、文章が収まりません"
        text={`${trying?.label ?? ''}。文字を最小にしても、用紙からはみ出します。このまま全員に反映しますか？`}
        actions={
          <>
            <Button variant="quiet" onClick={() => setAskOverflow(false)}>
              キャンセル
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setAskOverflow(false);
                ctx.applyTrying();
              }}
              data-testid="overflow-apply"
            >
              反映する
            </Button>
          </>
        }
      />
    </Stage>
    <AskSlot ctx={ctx} />
    </div>
  );
}

/** カウンターの置き場所。S の AskDock が出るまでは、何も置かない（空の枠を仮に置かない） */
function AskSlot({ ctx }: { ctx: AppContextX }) {
  // 名前を指して import しない（S が AskDock を出すまでも、読みこみで落ちないように）
  const Dock = (askModule as unknown as { AskDock?: (p: { ctx: AppContextX }) => preact.JSX.Element | null }).AskDock;
  if (!Dock) return null;
  return (
    <div class={s.askSlot} data-testid="ask-slot">
      {/* 〔できること〕の札の 1 枚（舞台の札は役 E。カウンターは舞台の外なので、ここで出す） */}
      {ctx.abilities.value && (
        <p class={s.askAbility} data-testid="ability-ask">
          <Icon name="arrowDown" size={14} stroke={2.6} />
          {HELPER_NAME}に言葉で頼めます。案は、ここの上のやりとりに出ます（例：図をもっと目立たせて）
        </p>
      )}
      <ErrorBoundary where="ask-dock" compact>
        <Dock ctx={ctx} />
      </ErrorBoundary>
    </div>
  );
}
