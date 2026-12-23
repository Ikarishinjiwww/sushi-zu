/**
 * AppContext を作る。画面をまたぐ状態（ためし中・お知らせ・開いているパネル・舞台の道具）はここに置く。
 * 契約は contracts/app.ts。ここで足しているのは、この画面の中だけで使う小さなもの（AppContextX）。
 */
import { batch, computed, effect, signal, untracked } from '@preact/signals';
import type { ReadonlySignal, Signal } from '@preact/signals';
import type { AiTarget, HelperHost } from '../contracts/ai.ts';
import type { AppContext, AskAbout, PreviewPatch, Toast, TryState } from '../contracts/app.ts';
import type { CutoutApi } from '../contracts/assets.ts';
import type { BlockId, ContentPack, TitleVariantId } from '../contracts/content.ts';
import { OWN_TITLE_PATH, type OwnTitle, type TextValue } from '../contracts/edits.ts';
import { mergeTextEdits } from '../content/index.ts';
import { followPack } from '../presets/start.ts';
import type { SlotId } from '../contracts/design.ts';
import type { EditorTool, PickedPart, PosterEditorHandle, PosterMetrics, PosterProbe, ViewDistance } from '../contracts/poster.ts';
import { MISSIONS } from '../contracts/room.ts';
import type { MissionId, SealedPack, SushiAvatar } from '../contracts/room.ts';
import type { PackSource, PackStore, RoomLink, RoomStore } from '../contracts/store.ts';
import { inviteUrl as makeInviteUrl, openPack, sealPack } from '../store/index.ts';
import { blockedText, targetKey, type TextTarget } from './text/open.ts';
import type { PressedSpot } from './text/pressed.ts';
import { loadHelperFactory, loadProbe } from './seams.ts';
import type { StickerTool } from './seams.ts';

/** お知らせの席。ふつうの知らせ（info / good）と、気をつける知らせ（warn）で 1 つずつ */
export type ToastSeat = 'info' | 'warn';

export interface ToastX extends Toast {
  /** だれがしたか（お知らせにすしが出る） */
  who?: { kind: SushiAvatar; name?: string };
  /**
   * 同じ key の知らせが席にあれば、id を変えずに文だけ入れかえる（出し直しのアニメーションをしない）。
   * 「同じ人が続けて変えた」をなめらかに見せるため。
   */
  key?: string;
  /**
   * 結びついた履歴の id。いちばん新しい履歴がこれでなくなったら（だれかが次の変更をしたら・もどしたら）、知らせは消える。
   * 〔もどす〕を押したときも、いちばん新しいのがこれのときだけ動く。
   */
  undoOf?: string;
  /** スマホの画面にも出す（ステップ・ロック・自分の絵の届きぐあいだけ） */
  phone?: boolean;
  /** スマホの画面にだけ出す（パソコンでは別の形で伝えるもの。ステップが変わったときのカードなど） */
  phoneOnly?: boolean;
}

export interface AppContextX extends AppContext {
  readonly toastsX: ReadonlySignal<ToastX[]>;
  toast(t: Omit<ToastX, 'id'>): void;
  /** ためしているものを舞台へ渡す形 */
  readonly preview: ReadonlySignal<PreviewPatch | null>;
  /** 処理役（進行役だけ。読めたら入る） */
  readonly helperSig: ReadonlySignal<HelperHost | null>;
  /** 測る係（読めたら入る） */
  readonly probe: ReadonlySignal<PosterProbe | null>;
  /** 配られた内容包を使っているか、使えないときの理由 */
  readonly shared: ReadonlySignal<{ state: 'none' | 'using' | 'cannot'; at: number }>;
  /** 最後に「みんなに当てる」を押した時刻（ms、Date.now()）。自分の大きな変更だけを知らせるため */
  readonly appliedAt: { readonly current: number };
  /**
   * 色覚シミュレーション（仕上げのパネルが切りかえる）。'p' = P 型、'd' = D 型、null = ふつう。
   * 舞台のポスターにだけフィルターをかける（印刷・PDF には効かない）。自分の画面だけ。
   */
  readonly cvd: Signal<'p' | 'd' | null>;
  /**
   * 「反映前と比べる」を押しているあいだ true。そのあいだ preview は null になり、舞台はいまの（全員の）ポスターを見せる。
   * プレビューが終われば、自動で false にもどる。
   */
  readonly comparing: Signal<boolean>;
  /**
   * 選んだイラストのそばの帯に足すボタン（イラストのパネルが入れる。「清書する」「言葉で修正」など）。
   * 舞台が、そのまま編集の舞台の stickerTools に渡す。null なら足さない。
   */
  readonly stickerTools: Signal<((stickerId: string) => readonly StickerTool[]) | null>;
  /** もとの内容包（直しを重ねる前）。封をして配る・直しを保存するときは、必ずこちら。packs.pack は重ねたあと */
  readonly basePack: ReadonlySignal<ContentPack>;
  /** 本番の文章をメンバーに表示する直前に呼ぶ（始まりの配置を、文章ファイルに合わせる） */
  followOnShare(): Promise<void>;
  /** 「文を直す」で開いているもの（null = 閉じている）。右のパネルに出る */
  readonly textEdit: ReadonlySignal<TextTarget | null>;
  /** 入力中の文（path → 値。変えた欄だけ）。自分の画面のポスターにだけ映る */
  readonly textDraft: Signal<Record<string, TextValue>>;
  /** 「文を直す」を開く。タイトルは案を指定できる（なければ、いまポスターに出ている案） */
  openText(block: BlockId, variant?: TitleVariantId, spot?: Pick<PressedSpot, 'group' | 'text'> | null): void;
  closeText(): void;
  /** 舞台の測りものを受けとる（編集の舞台の onMetrics） */
  setMetrics(m: PosterMetrics | null): void;
  dispose(): void;
}

/** 入力してからポスターに映すまで（ms） */
const TEXT_PREVIEW_MS = 160;

/** 同時に見える知らせの数（席の数） */
export const TOAST_CAP = 2;
export const TOAST_TTL = 5000;

export function seatOf(t: Pick<Toast, 'tone'>): ToastSeat {
  return t.tone === 'warn' ? 'warn' : 'info';
}

/**
 * 知らせを席に置く（純粋な処理）。同じ席に前のものがあれば入れかえる（積まない）。
 * 同じ key なら id をそのまま使う（文だけ変わる）。返すのは、新しい一覧と、外れた知らせの id。
 */
export function placeToast(cur: readonly ToastX[], t: ToastX): { next: ToastX[]; removed: string[]; id: string } {
  const seat = seatOf(t);
  const removed: string[] = [];
  let id = t.id;
  const next: ToastX[] = [];
  let placed = false;
  for (const x of cur) {
    // スマホだけのお知らせは、別の席（パソコンでは描かないので、パソコンのお知らせを押しのけない）
    if (seatOf(x) !== seat || !!x.phoneOnly !== !!t.phoneOnly) {
      next.push(x);
      continue;
    }
    if (placed) {
      removed.push(x.id);
      continue;
    }
    if (t.key && x.key === t.key) id = x.id;
    else removed.push(x.id);
    next.push({ ...t, id });
    placed = true;
  }
  if (!placed) next.push({ ...t, id });
  // 席は 2 つだけ（念のため、古いものから落とす）
  while (next.filter((x) => !x.phoneOnly).length > TOAST_CAP) removed.push(...next.splice(next.findIndex((x) => !x.phoneOnly), 1).map((x) => x.id));
  return { next, removed, id };
}

let toastSeq = 0;

export function createAppContext(opts: { store: RoomStore; packs: PackStore; link: RoomLink; cutout: CutoutApi }): AppContextX {
  const { store, link, cutout } = opts;
  /** もとの内容包の入れもの。直しを重ねたものは packs（画面・描く側・測る係は、ぜんぶこちらを読む） */
  const basePacks = opts.packs;
  const mergedPack = computed(() => mergeTextEdits(basePacks.pack.value, store.textEdits.value));
  const packs: PackStore = { ...basePacks, pack: mergedPack };
  const disposers: (() => void)[] = [];
  // 文章ファイルに、はじめから「自分たちの案」が入っているとき（道具で直した版を読み込み直したとき）も、投票・決定できるように
  disposers.push(effect(() => store.setPackHasOwnTitle(basePacks.pack.value.blocks.title.variants.some((v) => v.id === 'jibun'))));
  let disposed = false;

  // ───── 舞台 ─────
  const editor = signal<PosterEditorHandle | null>(null);
  const abilities = signal(false);
  const slotHints = signal(false);
  const slotPicked = signal<SlotId | null>(null);
  const styleBlock = signal<BlockId | null>(null);
  const askFocus = signal(0);
  const sketchOpen = signal(0);
  const styleShelfOpen = signal(0);
  const board = signal<{ reqId: string } | 'list' | null>(null);
  /** 舞台の見本の動き。舞台の口（役 E の handle.demo）がまだ無ければ何もしない */
  const demo = (kind: 'move' | 'width' | 'size'): void => {
    try {
      editor.peek()?.demo?.(kind);
    } catch {
      /* 見本は無くてよい */
    }
  };
  const metricsSig = signal<PosterMetrics | null>(null);
  const tool = signal<EditorTool>('free');
  const distance = signal<ViewDistance>('fit');
  const selectedSticker = signal<string | null>(null);
  const pickedPart = signal<PickedPart | null>(null);
  const dragAsset = signal<{ assetId: string; clientX: number; clientY: number } | null>(null);

  // ───── ためす ─────
  const trying = signal<TryState | null>(null);
  const comparing = signal(false);
  const cvd = signal<'p' | 'd' | null>(null);
  const stickerTools = signal<((stickerId: string) => readonly StickerTool[]) | null>(null);
  // 「文を直す」: 入力中の文は、少し待ってから自分の画面のポスターに映す（1 字ごとに測り直すと重い）
  const textEdit = signal<TextTarget | null>(null);
  const textDraft = signal<Record<string, TextValue>>({});
  const textShown = signal<Record<string, TextValue>>({});
  let textTimer: ReturnType<typeof setTimeout> | null = null;
  disposers.push(
    effect(() => {
      const d = textDraft.value;
      if (textTimer) clearTimeout(textTimer);
      if (Object.keys(d).length === 0) textShown.value = d;
      else textTimer = setTimeout(() => (textShown.value = d), TEXT_PREVIEW_MS);
    }),
    () => {
      if (textTimer) clearTimeout(textTimer);
    },
  );
  const textPatch = computed<PreviewPatch | null>(() => {
    const t = textEdit.value;
    if (!t) return null;
    const d = textShown.value;
    const at = t.variant ? { titleVariant: t.variant } : {};
    if (t.variant === 'jibun') {
      // 自分たちの案は、まるごと 1 件。タイトルが空のあいだは、まだ映さない
      const cur = store.textEdits.value[OWN_TITLE_PATH]?.value as OwnTitle | undefined;
      const own: OwnTitle = {
        h1: ((d[`${OWN_TITLE_PATH}/h1`] as string[] | undefined) ?? cur?.h1 ?? []).filter((x) => x.trim()),
        sub: (d[`${OWN_TITLE_PATH}/sub`] as string | undefined) ?? cur?.sub ?? '',
        lead: ((d[`${OWN_TITLE_PATH}/lead`] as string[] | undefined) ?? cur?.lead ?? []).filter((x) => x.trim()),
      };
      return own.h1.length ? { ...at, texts: [{ path: OWN_TITLE_PATH, value: own as never }] } : null;
    }
    const texts = Object.entries(d).map(([path, value]) => ({ path, value }));
    return texts.length || t.variant ? { ...at, ...(texts.length ? { texts } : {}) } : null;
  });
  const preview = computed<PreviewPatch | null>(() => {
    if (comparing.value) return null;
    const a = trying.value?.patch ?? null;
    const b = textPatch.value;
    return a && b ? { ...b, ...a } : (a ?? b);
  });
  // プレビューが終わったら、比べるのもやめる（押したまま反映・やめたとき、次のプレビューが反映前の形で始まらないように）
  disposers.push(
    effect(() => {
      if (!trying.value && comparing.peek()) comparing.value = false;
    }),
  );

  const appliedAt = { current: 0 };

  const stopTrying = (): void => {
    if (trying.peek()) trying.value = null;
  };

  // ───── お知らせ ─────
  const toasts = signal<ToastX[]>([]);
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  const dismissToast = (id: string): void => {
    const t = timers.get(id);
    if (t) clearTimeout(t);
    timers.delete(id);
    const cur = toasts.peek();
    if (cur.some((x) => x.id === id)) toasts.value = cur.filter((x) => x.id !== id);
  };

  const toast = (t: Omit<ToastX, 'id'>): void => {
    if (disposed || !t || typeof t.text !== 'string' || !t.text) return;
    // 結びついた履歴が、もう自分のいちばん新しい変更でなければ出さない
    if (t.undoOf && store.undoTarget.peek()?.id !== t.undoOf) return;
    toastSeq += 1;
    const fresh = `t${Date.now().toString(36)}${toastSeq}`;
    const ttl = typeof t.ttl === 'number' && t.ttl >= 0 ? t.ttl : t.action ? TOAST_TTL + 4000 : TOAST_TTL;
    let item: ToastX = { ...t, ttl, id: fresh };
    if (t.undoOf && t.action) {
      // 〔元に戻す〕は、押したときにも、自分のいちばん新しい変更がその 1 件のときだけ動く
      const undoOf = t.undoOf;
      const run = t.action.run;
      item = {
        ...item,
        action: {
          label: t.action.label,
          run: () => {
            if (store.undoTarget.peek()?.id !== undoOf) return;
            run();
          },
        },
      };
    }
    const { next, removed, id } = placeToast(toasts.peek(), item);
    for (const r of removed) {
      const tm = timers.get(r);
      if (tm) clearTimeout(tm);
      timers.delete(r);
    }
    const tm = timers.get(id);
    if (tm) clearTimeout(tm);
    timers.delete(id);
    toasts.value = next;
    // 画面に出ているあいだは、お知らせの部品が時間を数える（指を置くと止まり、消えるときに動く）。
    // 出ていなくても消えるように、ここでも少し長めに数える
    if (ttl > 0) timers.set(id, setTimeout(() => dismissToast(id), ttl * 2 + 1000));
  };

  // 履歴に結びついた知らせは、その履歴が自分のいちばん新しい変更でなくなったら消す（自分が次に変えた・元に戻した）
  disposers.push(
    effect(() => {
      const top = store.undoTarget.value?.id;
      for (const t of toasts.peek()) if (t.undoOf && t.undoOf !== top) dismissToast(t.id);
    }),
  );

  // ───── 文を直す ─────
  const openText = (block: BlockId, variant?: TitleVariantId, spot?: Pick<PressedSpot, 'group' | 'text'> | null): void => {
    const no = blockedText(store.textBlocked.peek());
    if (no) {
      toast({ text: no, tone: 'info' });
      return;
    }
    const title = block === 'title';
    const next: TextTarget = title
      ? { block, variant: variant ?? store.design.peek().titleVariant, ...(variant ? {} : { whole: true }), ...(spot ? { spot } : {}), panel: 'daimoku' }
      : { block, ...(spot ? { spot } : {}), panel: panel.peek() };
    const cur = textEdit.peek();
    // 同じ所をもう一度: 直しかけを消さない
    if (cur && targetKey(cur) === targetKey(next)) {
      if (spot) textEdit.value = { ...cur, spot };
      board.value = null;
      return;
    }
    if (cur && Object.keys(textDraft.peek()).length > 0) {
      toast({ text: '先に、入力中の文を保存するか、キャンセルしてください', tone: 'info' });
      return;
    }
    batch(() => {
      if (title) panel.value = 'daimoku';
      board.value = null;
      trying.value = null;
      textDraft.value = {};
      textEdit.value = next;
    });
  };
  // 〔保存〕を押した所に、閉じたあとのカード（スタイルなど）が来ると、のせたことになってプレビューが始まってしまう。
  // カーソルを動かすまで、のぞき見を始めない
  let hush: { x: number; y: number } | null = null;
  let pointer = { x: 0, y: 0 };
  const onPointer = (e: PointerEvent): void => {
    pointer = { x: e.clientX, y: e.clientY };
    if (hush && Math.hypot(pointer.x - hush.x, pointer.y - hush.y) > 6) hush = null;
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('pointermove', onPointer, true);
    window.addEventListener('pointerdown', onPointer, true);
    disposers.push(() => {
      window.removeEventListener('pointermove', onPointer, true);
      window.removeEventListener('pointerdown', onPointer, true);
    });
  }
  const closeText = (): void => {
    if (textEdit.peek()) hush = { ...pointer };
    batch(() => {
      textEdit.value = null;
      textDraft.value = {};
    });
  };
  // どこを直しているかを、ほかの人に知らせる（「◯◯さんが、このブロックの文を直しています」）
  let textTold = false;
  disposers.push(
    effect(() => {
      const t = textEdit.value;
      if (!store.me.value || store.status.value !== 'online') return;
      if (!t && !textTold) return;
      textTold = !!t;
      try {
        store.setPresence({ text: t ? targetKey(t) : null });
      } catch {
        /* 知らせられなくてよい */
      }
    }),
  );

  // ───── パネル ─────
  // タブ（作り直し 2）: だれでも・いつでも・どれからでも。ホストがタブを変えても、ほかの人の画面は勝手に切りかえない。
  // 入った直後: このブラウザが覚えているタブ → 無ければ、タイトルが未決定なら「タイトル」、決まっていれば「レイアウト」
  const tabKey = `sushi:tab:${store.roomId}`;
  const savedTab = ((): MissionId | null => {
    try {
      const v = localStorage.getItem(tabKey) as MissionId | null;
      return v && ['daimoku', 'narabe', 'funiki', 'sushi', 'shiage'].includes(v) ? v : null;
    } catch {
      return null;
    }
  })();
  const firstTab = (): MissionId => savedTab ?? (store.meta.peek()?.decided?.title ? 'narabe' : 'daimoku');
  const panel = signal<MissionId>(firstTab());
  tool.value = panel.peek() === 'funiki' ? 'style' : 'free';
  const hostDrawer = signal(false);
  // meta がまだ読めていないうちに決めたタブは、読めたときに 1 回だけ決め直す（覚えているタブがあれば、それのまま）
  let metaSeen = !!store.meta.peek();
  // 呼ばれたかは「どのタブを・いつ」で見る（同じタブをもう一度呼んだときも届くように）
  const callKey = (m: { mission: MissionId; missionAt?: number }) => `${m.mission}:${m.missionAt ?? 0}`;
  let lastCall: string | null = store.meta.peek() ? callKey(store.meta.peek()!) : null;
  disposers.push(
    effect(() => {
      const meta = store.meta.value;
      if (!meta) return;
      if (!metaSeen) {
        metaSeen = true;
        lastCall = callKey(meta);
        if (!savedTab) panel.value = firstTab();
        return;
      }
      const m = meta.mission;
      if (callKey(meta) === lastCall) return;
      lastCall = callKey(meta);
      // ホストの「全員をこのタブに呼ぶ」: 切りかえずに、お知らせで誘う（何かをつかんでいる人をじゃましない）
      if (m === 'lobby' || store.isHost.peek() || panel.peek() === m) return;
      const name = MISSIONS.find((x) => x.id === m)?.name ?? '';
      toast({
        text: `ホストが「${name}」を開いています`,
        tone: 'info',
        ttl: 10000,
        key: 'host-tab',
        action: { label: '開く', run: () => batch(() => ((board.value = null), (panel.value = m))) },
      });
    }),
  );
  // 舞台でブロックの〔スタイル〕が押されたら、スタイルのタブを開く（そのブロックを選ぶのは役 S）
  disposers.push(
    effect(() => {
      if (styleBlock.value && panel.peek() !== 'funiki') panel.value = 'funiki';
    }),
  );
  // 古い「集合」（'lobby'）は「タイトル」と読む。開いたタブは、このブラウザが覚え、全員に知らせる（タブの下のアイコン）
  disposers.push(
    effect(() => {
      const p = panel.value;
      if (p === 'lobby') {
        panel.value = 'daimoku';
        return;
      }
      try {
        localStorage.setItem(tabKey, p);
      } catch {
        /* 覚えられなくてよい */
      }
      // 入る前（メンバーの記録がまだ無い）に書いても残らないので、入ったときにもう一度書く
      if (!store.me.value) return;
      // つなぎ直したあとにも書き直す（切断で消えるので）
      if (store.status.value !== 'online') return;
      try {
        store.setPresence?.({ tab: p });
      } catch {
        /* 店がまだ口を持っていなくてよい */
      }
    }),
  );
  // パネルが変わったら（ミッションが変わったときも）、ためし中と指さしを終える。舞台の道具は見るだけにもどす
  let lastPanel = panel.peek();
  disposers.push(
    effect(() => {
      const p = panel.value;
      if (p === lastPanel) return;
      lastPanel = p;
      batch(() => {
        board.value = null;
        trying.value = null;
        pickedPart.value = null;
        selectedSticker.value = null;
        // 選んだブロックの道具の帯が、次のタブでもポスター（タイトル）を隠しつづけないように
        editor.peek()?.clearSelection?.();
        // 作り直し 2: 舞台はどのタブでも全部さわれる（スタイルのタブだけ、文字の部分をクリックで選べる）
        tool.value = p === 'funiki' ? 'style' : 'free';
      });
    }),
  );
  // 変える権利がなくなったら、ためし中を終える
  let couldEdit = store.canEdit.peek();
  disposers.push(
    effect(() => {
      const c = store.canEdit.value;
      if (couldEdit && !c) trying.value = null;
      couldEdit = c;
    }),
  );

  // ───── ことばでたのむ ─────
  const askAbout = signal<AskAbout | null>(null);
  const ask = (text: string, target: AiTarget): string => {
    const a = askAbout.peek();
    const about = a ? { ...(a.part ? { part: a.part } : {}), ...(a.assetId ? { assetId: a.assetId } : {}), ...(a.card ? { card: a.card } : {}) } : undefined;
    const id = store.request(typeof text === 'string' ? text : '', target, about && Object.keys(about).length > 0 ? { about } : undefined);
    askAbout.value = null;
    return id;
  };

  // ───── 処理役（進行役だけ） ─────
  const helperSig = signal<HelperHost | null>(null);
  const probe = signal<PosterProbe | null>(null);
  let helperLoading = false;
  void loadProbe().then((p) => {
    // 測る係はページに 1 つ（共用）。ここで閉じたあとでも止めない
    if (disposed) return;
    probe.value = p;
  });
  // 進行役でなくなった（ほかの端末が引きついだ）: 受けつけを止め、引き出しを閉じ、1 回だけ知らせる
  let wasHost = store.isHost.peek();
  disposers.push(
    effect(() => {
      const h = store.isHost.value;
      if (wasHost && !h) {
        const helper = helperSig.peek();
        helperSig.value = null;
        helperLoading = false;
        try {
          helper?.stop();
          helper?.destroy();
        } catch (e) {
          console.warn('[app] 受けつけを止められなかった', e);
        }
        hostDrawer.value = false;
        toast({ text: 'ホストが別のパソコンに切り替わりました', tone: 'info', ttl: 8000, phone: true });
      }
      wasHost = h;
    }),
  );
  // 入ったときに、もうポスターを見てある（AI-FIRST 7-3）: ホストの画面で、受けつけが始まり（ready）、
  // 部屋にリクエストが 1 件も無いとき、1 回だけアドバイスを自動で送る。
  // ホストメニューが開いている間は送らない（キーのあとに本番の文章を読み込むので、閉じてから、その文章で書いてもらう）。
  // 最初の同期の直後は、まだ届いていないリクエストがあるかもしれないので、少し待ってからもう一度見る（読みこみ直しで 2 回送らない）
  // 入ったときの自動のアドバイスは止めてある（ホストが送っていない言葉が、やりとりに出てしまうため）。戻すときは true
  const AUTO_FIRST_ADVICE: boolean = false;
  let autoAdviceTimer: ReturnType<typeof setTimeout> | null = null;
  const autoKey = `sushi:auto-advice:${store.roomId}`;
  disposers.push(
    effect(() => {
      if (!AUTO_FIRST_ADVICE) return;
      const h = helperSig.value;
      const ready = !!h && h.state.value === 'ready' && store.phase.value === 'ready' && store.isHost.value && !!store.me.value && !hostDrawer.value;
      if (!ready || autoAdviceTimer) return;
      try {
        if (localStorage.getItem(autoKey)) return;
      } catch {
        /* 覚えられないときも、部屋のリクエストの有無で決める */
      }
      if (store.requests.peek().length > 0) return;
      autoAdviceTimer = setTimeout(() => {
        if (disposed || store.requests.peek().length > 0 || !store.isHost.peek()) return;
        // 待っているあいだにメニューが開いたり、使えなくなっていたら（キーのまちがいなど）、1 回きりの機会を使わず、次に使えるようになるのを待つ
        if (hostDrawer.peek() || helperSig.peek()?.state.peek() !== 'ready') {
          autoAdviceTimer = null;
          return;
        }
        try {
          localStorage.setItem(autoKey, '1');
        } catch {
          /* なくてよい */
        }
        try {
          // 送るだけ。ボードは自動で開かない（ホストが入力しているパネルを、だまって取りかえない）。
          // 届いたら、カウンターの上の吹き出し〔見る〕で知らせる
          store.request('', 'auto');
        } catch (e) {
          console.warn('[app] アドバイスを送れなかった', e);
        }
      }, 2500);
    }),
  );
  disposers.push(() => {
    if (autoAdviceTimer) clearTimeout(autoAdviceTimer);
  });
  disposers.push(
    effect(() => {
      if (!store.isHost.value || helperLoading || helperSig.peek()) return;
      helperLoading = true;
      void (async () => {
        const make = await loadHelperFactory();
        if (!make || disposed) return;
        const p = await loadProbe().catch(() => null);
        if (disposed) return;
        // 読みこむあいだに進行役でなくなったら、始めない
        if (!store.isHost.peek()) {
          helperLoading = false;
          return;
        }
        try {
          const h = make({ store, cutout, probe: p, pack: () => packs.pack.peek() });
          helperSig.value = h;
          const s = h.settings.peek();
          if (s.enabled && s.anthropicKey) h.start();
        } catch (e) {
          console.warn('[app] 処理役を始められなかった', e);
        }
      })();
    }),
  );

  // ───── 配られた内容包 ─────
  const shared = signal<{ state: 'none' | 'using' | 'cannot'; at: number }>({ state: 'none', at: 0 });
  /** 配られたものに切りかえる前に使っていたもの（もどすため） */
  let before: { pack: ContentPack; source: PackSource } | null = null;
  let sealSeq = 0;
  const initDone = packs.init().catch(() => undefined);

  const revert = async (): Promise<void> => {
    const b = before;
    before = null;
    if (packs.source.peek() !== 'shared') return;
    if (b && b.source === 'file') {
      const r = await packs.loadFile(new Blob([JSON.stringify(b.pack)], { type: 'application/json' }));
      if (r.ok) return;
    }
    await packs.forget();
  };

  disposers.push(
    effect(() => {
      const sealed: SealedPack | null = store.sealed.value;
      const host = store.isHost.value;
      const seq = (sealSeq += 1);
      void (async () => {
        await initDone;
        if (disposed || seq !== sealSeq) return;
        if (!sealed) {
          shared.value = { state: 'none', at: 0 };
          await revert();
          return;
        }
        // 配っている本人（進行役）は、手元の本物をそのまま使う
        if (host) {
          shared.value = { state: 'none', at: sealed.at };
          return;
        }
        if (!link.key) {
          shared.value = { state: 'cannot', at: sealed.at };
          return;
        }
        if (shared.peek().state === 'using' && shared.peek().at === sealed.at && packs.source.peek() === 'shared') return;
        let pack: ContentPack | null = null;
        try {
          pack = await openPack(sealed, link.key);
        } catch {
          pack = null;
        }
        if (disposed || seq !== sealSeq) return;
        if (!pack) {
          shared.value = { state: 'cannot', at: sealed.at };
          return;
        }
        if (packs.source.peek() !== 'shared') before = { pack: basePacks.pack.peek(), source: packs.source.peek() };
        packs.useShared(pack);
        shared.value = { state: 'using', at: sealed.at };
      })();
    }),
  );
  // ───── 始まりの配置は、文章ファイルに合わせる ─────
  /** だれも配置と大きさを触っていなければ、新しい内容包の配置に替える（ふつうの「レイアウトを変更」と同じ 1 件。元に戻せる） */
  const follow = (from: ContentPack | null, to: ContentPack): void => {
    if (!store.isHost.peek()) return;
    const preset = followPack(store.design.peek(), from, to);
    if (preset) store.applyPreset(preset);
  };
  /** この画面を開いたときから使っていた内容包（この端末に保存してあったファイルなど） */
  let openedWith: ContentPack | null = null;
  /**
   * 本番の文章を、はじめてメンバーに表示するとき。開いたときからファイルを使っていたなら、部屋はまだ見本の配置で始まったままのことがある
   * （メンバーに見えていたのは見本）。この画面で読み込んだファイルは、読み込んだときに合わせてあるので、ここでは何もしない。
   */
  const followOnShare = async (): Promise<void> => {
    const to = basePacks.pack.peek();
    if (store.sealed.peek() || packs.source.peek() !== 'file' || to !== openedWith) return;
    const sample = await basePacks.sample().catch(() => null);
    if (!disposed && sample && basePacks.pack.peek() === to) follow(sample, to);
  };

  // 進行役: 配っている途中で別のファイルを読んだら配りなおす。ためし用にもどしたら配るのをやめる
  void initDone.then(() => {
    if (disposed) return;
    let prevPack = basePacks.pack.peek();
    openedWith = prevPack;
    let resealSeq = 0;
    disposers.push(
      effect(() => {
        const p = basePacks.pack.value;
        const src = packs.source.value;
        if (p === prevPack) return;
        const from = prevPack;
        prevPack = p;
        // ホストが文章を替えたら、始まりのままの配置もいっしょに替える
        untracked(() => follow(from, p));
        if (!store.isHost.peek() || !store.sealed.peek() || !link.key) return;
        if (src !== 'file') {
          store.setSealed(null);
          return;
        }
        const seq = (resealSeq += 1);
        const key = link.key;
        void sealPack(p, key)
          .then((sp) => {
            if (!disposed && seq === resealSeq && store.sealed.peek()) store.setSealed(sp);
          })
          .catch(() => undefined);
      }),
    );
  });

  // 自分でファイルを読んだら、配られたものは使っていない
  disposers.push(
    effect(() => {
      const src = packs.source.value;
      if (src !== 'shared' && shared.peek().state === 'using') {
        shared.value = { state: 'none', at: shared.peek().at };
        before = null;
      }
    }),
  );

  const ctx: AppContextX = {
    store,
    packs,
    basePack: basePacks.pack,
    followOnShare,
    textEdit,
    textDraft,
    openText,
    closeText,
    link,
    inviteUrl: safeInvite(link),
    cutout,
    get helper() {
      return helperSig.value;
    },
    helperSig,
    probe,
    editor,
    metrics: metricsSig,
    tool,
    distance,
    selectedSticker,
    pickedPart,
    dragAsset,
    trying,
    preview,
    tryOut(state: TryState) {
      if (!state || typeof state.apply !== 'function' || !state.patch) return;
      if (state.peek && hush) return;
      trying.value = { label: String(state.label ?? ''), patch: { ...state.patch }, apply: state.apply, ...(cleanStep(state.step) ? { step: cleanStep(state.step) } : {}), ...(state.peek ? { peek: true } : {}) };
    },
    stopTrying,
    applyTrying() {
      const t = trying.peek();
      if (!t) return;
      if (!store.canEdit.peek()) return;
      // 二度押しで 2 回当てない: 先に消してから当てる
      trying.value = null;
      appliedAt.current = Date.now();
      try {
        t.apply();
      } catch (e) {
        console.warn('[app] 当てられなかった', e);
        toast({ text: '反映できませんでした。もう一度お試しください', tone: 'warn' });
      }
    },
    askAbout,
    ask,
    panel,
    hostDrawer,
    toasts,
    toastsX: toasts,
    toast,
    dismissToast,
    askFocus,
    askWith(about?: AskAbout | null) {
      if (about) askAbout.value = about;
      askFocus.value += 1;
    },
    board,
    styleShelfOpen,
    openStyleShelf() {
      styleShelfOpen.value += 1;
    },
    sketchOpen,
    openSketch() {
      // 案のボードが開いていると、イラストのタブ（写真の窓を持っている）が出ていないので、先に閉じる
      board.value = null;
      panel.value = 'sushi';
      sketchOpen.value += 1;
    },
    abilities,
    slotHints,
    slotPicked,
    styleBlock,
    demo,
    shared,
    appliedAt,
    cvd,
    comparing,
    stickerTools,
    setMetrics(m) {
      metricsSig.value = m;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const d of disposers.splice(0)) {
        try {
          d();
        } catch {
          /* もう外れている */
        }
      }
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
      try {
        helperSig.peek()?.destroy();
      } catch {
        /* 止まっている */
      }
      // 測る係はページに 1 つ（小さな絵と共用）なので、ここでは止めない
    },
  };
  return ctx;
}

/** ためしの前・次（step）を、形を確かめて写す。何も無ければ undefined */
function cleanStep(step: TryState['step']): TryState['step'] | undefined {
  if (!step || typeof step !== 'object') return undefined;
  const prev = typeof step.prev === 'function' ? step.prev : undefined;
  const next = typeof step.next === 'function' ? step.next : undefined;
  if (!prev && !next) return undefined;
  const at = typeof step.at === 'string' && step.at.length <= 16 ? step.at : undefined;
  return { ...(prev ? { prev } : {}), ...(next ? { next } : {}), ...(at ? { at } : {}) };
}

function safeInvite(link: RoomLink): string {
  try {
    // スマホで撮るためのリンク（m=cam）は招待には入れない
    // ? の後ろ（開発用の ?as= など）は招待に入れない
    const base = typeof location !== 'undefined' ? `${location.origin}${location.pathname}` : undefined;
    return makeInviteUrl({ ...link, mode: null }, base);
  } catch {
    return typeof location !== 'undefined' ? location.href : '';
  }
}

/** 型のためだけ */
export type { Signal };
