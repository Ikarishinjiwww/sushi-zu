/**
 * 編集の舞台の頭脳（DOM の出来事 → 見え方・木・ステッカーの操作）。描くのは PosterEditor.tsx。
 *
 * 決まり:
 * - ポスターは pointer-events: none。当たりは data-* と PosterMetrics（ポスター座標）で計算する。
 * - ポインターの動きは記録だけして、処理は 1 フレームに 1 回（requestAnimationFrame）にまとめる。
 * - 動かしているあいだはロックを持つ。手を離す・Esc・ポインターを失う・画面を離れる・外される、のどれでも必ず放す。
 * - 動かしているあいだに測らない（metrics と、始めたときに読んだ値だけを使う）。
 */
import { batch, computed, effect, signal, untracked } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import { isSceneFigure } from '../contracts/content.ts';
import type { BlockId, ContentPack, Rect } from '../contracts/content.ts';
import { BLOCK_SCALE, FIGURE_SCALE, POSTER_SIZE, TYPE_SCALE } from '../contracts/design.ts';
import { BLOCK_NAMES } from '../contracts/content.ts';
import { packWithSushi, plainRich, whoText } from '../poster/rich.ts';
import { applyTextPreview } from './textPreview.ts';
import { markBusy } from '../poster/calm.ts';
import type { DesignState, LayoutNode, SlotId, Sticker } from '../contracts/design.ts';
import { POSTER_PARTS, TYPE } from '../contracts/poster.ts';
import type { EditorTool, PickedPart, PosterEditorHandle, PosterEditorProps, PosterMetrics, PosterPart } from '../contracts/poster.ts';
import { motionReduced } from '../ui/index.ts';
import { packFor } from '../content/orientation.ts';
import { distToSeg, edgeSeg, inRect, pickZone } from './hit.ts';
import type { Seg, SRect, Zone } from './hit.ts';
import {
  CORNERS,
  anchorFor,
  boxToSticker,
  cornerPoint,
  defaultStickerW,
  hitBox,
  keepOnSheet,
  resizeBox,
  rotateBox,
  safeAspect,
  stickerToBox,
} from './sticker.ts';
import type { Box, Corner } from './sticker.ts';
import { moveDivider, previewRects, shapeKey, swapBlocks, validDrops } from './tree.ts';
import type { Drop, TreeEnv } from './tree.ts';
import {
  centeredView,
  clampPan,
  distanceScale,
  fitView,
  isNotchWheel,
  mixView,
  pinchZoomFactor,
  scaleLimits,
  snapView,
  toPosterPt,
  viewAtScale,
  wheelPx,
  wheelZoomFactor,
  zoomAt,
} from './view.ts';
import type { Size, View } from './view.ts';
import { createAutoFit, fitExtra } from './autofit.ts';
import { undoMine } from '../app/room/undoMark.ts';
import { dropWidth } from '../app/lane/actions.ts';
import { slotLabels } from '../app/lane/model.ts';

export type PreviewPatch = NonNullable<NonNullable<PosterEditorProps['preview']>['value']>;

/** ハンドルに、確かめ用の口を足したもの（アプリは PosterEditorHandle だけを使えばよい） */
export interface PosterEditorHandleX extends PosterEditorHandle {
  /** いまの見え方（画面の座標 = 舞台の左上 + (tx, ty) + ポスター座標 × s） */
  view(): View;
  /** ポスター座標 → クライアント座標 */
  toClient(x: number, y: number): { x: number; y: number };
  /** いま、何かを動かしている途中か */
  busy(): boolean;
}

export interface Notice {
  text: string;
  /** 舞台の中の画面 px（無ければ下のまんなか） */
  x?: number;
  y?: number;
  avatarUid?: string;
  tone?: 'info' | 'warn';
  action?: { label: string; run: () => void };
  key: number;
}

export interface BlockDragView {
  block: BlockId;
  /** ブロックのいまの見た目（ゴースト）の四角（画面 px） */
  ghost: SRect;
  /** 選んでいる落とし場所 */
  zone: { key: string; bar: Seg } | null;
  /** 近くの、ほかに置ける場所 */
  near: { key: string; bar: Seg }[];
  /** 落としたらこうなる（ポスター座標のだいたいの四角） */
  preview: Partial<Record<BlockId, Rect>> | null;
  /** 置けるところが近くに無い */
  refused: boolean;
  /** ほかのブロックのまんなかの上: 落とすと入れ替え（相手のブロックと、その四角。画面 px） */
  swap: { block: BlockId; rect: SRect } | null;
}

export interface DividerView {
  split: string;
  gap: number;
  atLimit: boolean;
}

export interface Lifted {
  sid: string;
  box: Box;
  mode: 'move' | 'resize' | 'rotate' | 'nudge';
}

export type Hover =
  | { kind: 'block'; block: BlockId }
  | { kind: 'divider'; split: string; gap: number }
  | { kind: 'sticker'; sid: string }
  | { kind: 'handle'; sid: string; handle: Corner | 'rotate' }
  /** ブロックの右下の角（大きさ） */
  | { kind: 'corner'; block: BlockId }
  /** ブロックの左上の札（つかむ所） */
  | { kind: 'tag'; block: BlockId }
  | null;

/** ブロックの大きさを変えている途中（自分） */
export interface SizingView {
  block: BlockId;
  /** 札に出す文（「文字 11.6mm」「図の大きさ 110%」） */
  text: string;
  /** 下限・上限に当たっている */
  atLimit: 'min' | 'max' | null;
}

/** ほかの人がしていること（どのブロックを、何で） */
export interface OtherAct {
  uid: string;
  block: BlockId;
  kind: 'move' | 'width' | 'size';
}

/** 見本の動き（自分の画面だけ。データは変えない） */
export interface DemoView {
  kind: 'move' | 'width' | 'size';
  block: BlockId;
  /** 始めた時刻（performance.now） */
  t0: number;
  /** 動かさずに矢印だけ */
  still: boolean;
}

export interface PartHL {
  part: PosterPart;
  /** ポスター座標 */
  rect: Rect;
}

type Pt = { x: number; y: number };

type Press =
  | { kind: 'block'; block: BlockId; pick?: boolean }
  | { kind: 'grip'; block: BlockId }
  | { kind: 'corner'; block: BlockId }
  | { kind: 'divider'; split: string; gap: number }
  | { kind: 'sticker'; sid: string; handle: Corner | 'rotate' | 'body' }
  | { kind: 'empty' }
  /** 押した物を、いまは動かせない（ほかの人が操作中・ロック中・プレビュー中）。引いても、用紙の移動にはしない */
  | { kind: 'blocked'; why?: string }
  | { kind: 'pick' };

type Gesture =
  | { k: 'none' }
  | { k: 'press'; pid: number; type: string; x0: number; y0: number; what: Press; timer: ReturnType<typeof setTimeout> | null; armed: boolean }
  | { k: 'pan'; pid: number; x0: number; y0: number; v0: View }
  | { k: 'pinch'; a: number; b: number; d0: number; v0: View; c0: Pt }
  | {
      k: 'block';
      pid: number;
      block: BlockId;
      grab: Pt;
      rect: Rect;
      drops: Drop[];
      zones: Zone[];
      bars: Map<string, Seg>;
      zoneKey: string | null;
      anim: Animation | null;
      t0: number;
      kTarget: number;
      bg: string | null;
      layoutKey: string;
      /** 当たりを作ったときの見え方（変わったら作りなおす） */
      zv: View;
      /** 入れ替えられる相手と、入れ替えたあとの木 */
      swaps: Map<BlockId, LayoutNode>;
      swapWith: BlockId | null;
    }
  | { k: 'divider'; pid: number; split: string; gap: number; startTree: LayoutNode; x0: number; last: LayoutNode | null; layoutKey: string }
  | { k: 'sticker'; pid: number; sid: string; mode: 'move' | 'resize' | 'rotate'; corner: Corner | null; start: Box; startSticker: Sticker; grab: Pt; aspect: number }
  | {
      k: 'size';
      /** 横いっぱいの図: 引き始めに見えていた倍率 */
      from?: number;
      pid: number;
      block: BlockId;
      rect: Rect;
      grab: Pt;
      /** 文字のブロック: 始めたときの倍率・いまの倍率。図: 始めたときの figure.maxScale・いまの値 */
      s0: number;
      last: number;
      /** 図（kekka）で、となりとの境目を動かして幅を変えるとき */
      fig: { split: string; gap: number; sign: 1 | -1; startTree: LayoutNode; last: LayoutNode | null; grew: number; raised: boolean } | null;
    };

const PX_CM = 0.02646;
const LONG_PRESS_MS = 320;
const FLIP_MS = 260;

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function isTextField(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el.closest !== 'function') return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    return !['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'color', 'file'].includes(type);
  }
  return false;
}

export function mergePreview(d: DesignState, p: PreviewPatch | null | undefined): DesignState {
  if (!p) return d;
  const out: DesignState = { ...d };
  if (p.theme) out.theme = p.theme;
  if (p.titleVariant) out.titleVariant = p.titleVariant;
  if (p.layout) out.layout = p.layout;
  if (p.orientation) out.orientation = p.orientation;
  if (p.type) out.type = p.type;
  if (p.figure) out.figure = p.figure;
  // 配置の案ののぞき見: blockScale は入れかえ（{} なら全部ふつう）
  if (p.blockScale) out.blockScale = p.blockScale;
  return out;
}

export function createController(getProps: () => PosterEditorProps) {
  const props = () => getProps();
  const store = () => getProps().store;

  // ───── DOM ─────
  let el: HTMLDivElement | null = null;
  let world: HTMLDivElement | null = null;
  let slot: HTMLDivElement | null = null;
  let rect = { left: 0, top: 0 };
  const posterEl = () => (slot ? (slot.querySelector(':scope > .poster') as HTMLElement | null) : null);

  // ───── 状態 ─────
  const vp = signal<Size>({ w: 0, h: 0 });
  const view = signal<View>({ s: 0.1, tx: 0, ty: 0 });
  const metrics = signal<PosterMetrics | null>(null);
  const tick = signal(0);
  const hover = signal<Hover>(null);
  const blockDrag = signal<BlockDragView | null>(null);
  const divider = signal<DividerView | null>(null);
  const lifted = signal<Lifted | null>(null);
  const selected = signal<string | null>(null);
  /** 選んでいるブロック（クリック・タップで選ぶ。道具の帯が出る） */
  const touchBlock = signal<BlockId | null>(null);
  /** 選んだブロックの中で、クリックした「決まった場所のイラスト」。ブロックの選択はそのままで、イラストの小さい帯を足すだけ */
  const picSlot = signal<{ slot: SlotId; block: BlockId; rect: Rect } | null>(null);
  /** ポインタがのっているブロック（うすい枠・札・つまみを出す） */
  const hoverBlock = signal<BlockId | null>(null);
  const sizing = signal<SizingView | null>(null);
  const others = signal<OtherAct | null>(null);
  const demoSig = signal<DemoView | null>(null);
  /** 「できること」の札を出すか・絵を置ける場所の枠を出すか（props から） */
  const affordSig = signal(!!props().affordances);
  const slotHintSig = signal(!!props().slotHints);
  /** 空いている「絵を置ける場所」（ポスター座標）と、札を付ける見出しの四角 */
  /** tight = 文字の上にしか置けない（引いているときの的にはするが、〔使い方〕では描かない） */
  /**
   * snug = 広げずに、印の大きさのまま枠を出す（まわりの文字をかくさない）。
   * filled = もうイラストが入っている場所（引いてきたイラストと入れ替える。引いているあいだだけ使う）
   */
  const slotTargets = signal<{ slot: SlotId; rect: Rect; tight?: boolean; snug?: boolean; filled?: boolean }[]>([]);
  const headingTarget = signal<Rect | null>(null);
  const notice = signal<Notice | null>(null);
  const partHover = signal<PartHL | null>(null);
  const partTypeRects = signal<{ part: PosterPart; rects: Rect[] } | null>(null);
  const keyPart = signal<PosterPart | null>(null);
  const dropGhost = signal<{ x: number; y: number; w: number; h: number; src: string | null } | null>(null);
  const spaceHeld = signal(false);
  const panning = signal(false);
  /** props を signal にしたもの（描くたびに書く） */
  const toolSig = signal(props().tool);
  const distanceSig = signal(props().distance ?? 'fit');
  const pickedSig = signal<PosterPart | null>(props().pickedPart ?? null);
  const previewRef = signal(props().preview);
  const dragRef = signal(props().dragAsset);

  let userMoved = false;
  let gesture: Gesture = { k: 'none' };
  const pointers = new Map<number, { x: number; y: number; type: string }>();
  let hoverPt: { x: number; y: number; type: string } | null = null;
  let raf = 0;
  let destroyed = false;
  const held = new Set<string>();
  let noticeTimer: ReturnType<typeof setTimeout> | null = null;
  let nudgeTimer: ReturnType<typeof setTimeout> | null = null;
  let nudging: { sid: string; anchor: Sticker['anchor'] } | null = null;
  let ownDivider = false;
  let flipFrom: { block: BlockId; rect: Rect; k: number } | null = null;
  let lastRects: Partial<Record<BlockId, Rect>> = {};
  const flips = new Map<Element, Animation>();
  let cursorShown = false;
  let pointerInside = false;

  // ───── 見るデザイン（ためし中は重ねる。自分が持ち上げている絵は、舞台の上に別に描く） ─────
  let stableDesign: DesignState | null = null;
  let stableKey = '';
  const previewOn = computed(() => {
    const p = previewRef.value;
    return !!(p && p.value && Object.keys(p.value).some((k) => k !== 'texts'));
  });
  const renderDesign = computed<DesignState>(() => {
    const base = store().design.value;
    const p = previewRef.value?.value ?? null;
    let d = mergePreview(base, p);
    const l = lifted.value;
    if (l && d.stickers[l.sid] && l.mode !== 'nudge') {
      const stickers = { ...d.stickers };
      delete stickers[l.sid];
      d = { ...d, stickers };
    }
    const key = JSON.stringify(d);
    if (stableDesign && key === stableKey) return stableDesign;
    stableKey = key;
    stableDesign = d;
    return d;
  });
  const sheet = computed<Size>(() => POSTER_SIZE[renderDesign.value.orientation] ?? POSTER_SIZE.landscape);

  /**
   * 舞台が描く・名前を読む内容包（文の直しは ctx.packs.pack の手前で重なっている。ここでは、入力中の文だけを重ねる）。
   * 入力中の文は自分の画面だけで、並べ替えなどの操作は止めない（previewOn に数えない）
   */
  const packRef = signal(props().pack);
  const shownPack = computed<ContentPack>(() => {
    const base = packRef.value.value;
    const texts = previewRef.value?.value?.texts;
    return texts && texts.length > 0 ? applyTextPreview(base, texts, renderDesign.value.orientation) : base;
  });
  const canEdit = computed(() => store().canEdit.value);
  /** ならべかえ・絵の操作ができるか（ためし中・鍵がかかっているときはできない） */
  const editable = computed(() => canEdit.value && !previewOn.value);
  // 離れて見ているあいだは、見るだけ（枠・札・帯を出さない）
  const tool = computed(() => (canEdit.value && (distanceSig.value ?? 'fit') === 'fit' ? toolSig.value : 'view'));
  /** ブロックの操作（動かす・幅・大きさ）を受ける道具か。'free' と 'style' は、ブロックもイラストも同時に受ける */
  const blocksOn = (t: EditorTool) => t === 'layout' || t === 'free' || t === 'style';
  /** イラストの操作（選ぶ・動かす・大きさ・回す）を受ける道具か */
  const stickersOn = (t: EditorTool) => t === 'stickers' || t === 'free' || t === 'style';
  /** ブロックとイラストを同時に受ける道具（当たりの順は DESIGN 3 章） */
  const isFree = (t: EditorTool) => t === 'free' || t === 'style';

  const memberOf = (uid: string) => store().members.value.find((m) => m.uid === uid) ?? null;
  const layoutOwner = computed(() => {
    const l = store().locks.value.layout;
    return l && l.uid !== store().uid ? l.uid : null;
  });

  // ───── 座標 ─────
  const local = (clientX: number, clientY: number): Pt => ({ x: clientX - rect.left, y: clientY - rect.top });
  const toPoster = (lx: number, ly: number): Pt => toPosterPt(view.peek(), lx, ly);
  const sToScreen = (r: Rect, v: View = view.peek()): SRect => {
    return { x: v.tx + r.x * v.s, y: v.ty + r.y * v.s, w: r.w * v.s, h: r.h * v.s };
  };
  function refreshRect() {
    if (!el) return;
    const r = el.getBoundingClientRect();
    rect = { left: r.left, top: r.top };
  }
  const env = (): TreeEnv => {
    const d = renderDesign.peek();
    const m = metrics.peek();
    const present = m ? new Set(Object.keys(m.blocks) as BlockId[]) : null;
    // 図の幅の下限は、その向きで描く内容包で決まる（読めなければ決め打ちの値のまま）
    let pack: TreeEnv['pack'] = null;
    try {
      const p = shownPack.peek();
      pack = p ? packFor(p, d.orientation) : null;
    } catch {
      pack = null;
    }
    return { orientation: d.orientation, density: d.theme.density, present, pack };
  };
  const layoutKey = () => JSON.stringify(store().design.peek().layout);

  // ───── 見え方 ─────
  /** 画面の画素にそろえて書く（ポスターと印が同じ位置に、にじまずに出る） */
  function putView(v: View) {
    stopGlide();
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = null;
    moving = false;
    following = false;
    // 舞台の左上が画素の途中にあるときも、画面の画素にそろえる（層の文字がにじまない）
    const at = snapView({ s: v.s, tx: v.tx + rect.left, ty: v.ty + rect.top }, typeof devicePixelRatio === 'number' && devicePixelRatio > 0 ? devicePixelRatio : 1);
    const next = { s: v.s, tx: at.tx - rect.left, ty: at.ty - rect.top };
    const cur = view.peek();
    if (next.s !== cur.s || next.tx !== cur.tx || next.ty !== cur.ty) view.value = next;
    else paintView();
  }
  /** 倍率の上限・下限と、紙が画面から消えない範囲に収める */
  function constrain(v: View): View {
    const lim = scaleLimits(vp.peek(), sheet.peek());
    const dist = distanceScale(distanceSig.peek());
    const s = dist ?? Math.min(lim.max, Math.max(lim.min, v.s));
    return clampPan({ s, tx: v.tx, ty: v.ty }, vp.peek(), sheet.peek());
  }

  // ───── 動いているあいだの見え方（拡大・移動を、指に吸いつかせる） ─────
  //
  // 紙は 4494×3179px の文字の層で、倍率を変えるたびに描き直すと 1 コマ 40ms かかる（12/22 に測った）。そこで、
  //  - world（紙）は、さいごに止まったときの倍率 base で描いたままにして、
  //  - 動いているあいだは、その外の cam（合成の層）だけを拡大・移動する（描き直さない。その間は少しぼけてよい）。
  //  - 止まって SETTLE_MS たったら、world をいまの倍率で描き直して、くっきりさせる。
  // 見え方（view）は小数のまま持つ。画素にそろえるのは止まったときだけ（毎回そろえると、誤差がたまって中心がずれる）。
  const SETTLE_MS = 130;
  let base: View = view.peek();
  let moving = false;
  /** 舞台の大きさが変わるのに、自動でついていっている途中（fitLive）。止まったら、fit() で収めて描き直す */
  let following = false;
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  /** 重ねている印（枠・札・帯）を描いた見え方。動いているあいだは古いまま（描き直さない）。止まったら追いつく */
  const shown = signal<View>(view.peek());
  /** 動きはじめに読む、直に書きかえる要素と、選んでいるものの枠 */
  let dom: { cam: HTMLElement | null; shadow: HTMLElement | null; edge: HTMLElement | null; marks: HTMLElement | null; live: HTMLElement | null } | null = null;
  let liveBox: Box | null = null;
  let marksMode: 'still' | 'shift' | 'away' = 'still';

  const holdingObject = () => gesture.k === 'block' || gesture.k === 'divider' || gesture.k === 'sticker' || gesture.k === 'size';

  const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  /** 動いている途中の見え方を当てる。1 コマに 1 回だけ呼ぶ */
  function putLive(v: View) {
    following = false;
    moveLive(constrain(v), true);
  }
  function moveLive(next: View, user: boolean) {
    const cur = view.peek();
    if (next.s === cur.s && next.tx === cur.tx && next.ty === cur.ty) return;
    if (!moving) {
      moving = true;
      // 選んでいるものの枠は、拡大のあいだも紙について動かす
      const sid = selected.peek();
      const st = sid ? store().design.peek().stickers[sid] : null;
      const b = touchBlock.peek();
      const r = b ? metrics.peek()?.blocks[b] : null;
      liveBox = st ? boxOf(st) : r ? { cx: r.x + r.w / 2, cy: r.y + r.h / 2, w: r.w, h: r.h, rot: 0 } : null;
    }
    if (user) userMoved = true;
    markBusy();
    view.value = next;
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, SETTLE_MS);
  }
  function settle() {
    settleTimer = null;
    if (destroyed || !moving) return;
    if (glideBusy()) {
      settleTimer = setTimeout(settle, SETTLE_MS);
      return;
    }
    if (following) {
      // 舞台の大きさが落ち着いた: いまの大きさで収めて、描き直す（止まった形は、いつも fit() と同じ）
      refreshRect();
      fit();
    }
    // ふつうの止まり方。大きさが 0 で収められなかったときも、ここで動きを終える
    if (moving) putView(view.peek());
    // 止まったところで、ポインタの下のものを見直す
    schedule();
  }

  /**
   * 紙の層（cam）を「動いている層」としてブラウザに扱わせる。12/22 に測って、この組み合わせに決めた:
   *  - 層は、止まっているあいだも持っておく（translateZ）。動きはじめに作ると 80〜110ms 引っかかる。
   *  - will-change: transform は使わない。付けると、1.5 倍を超えた所で Chrome が紙ぜんぶ（4494×3179）を実寸で描き直して 100ms 止まる。
   *    付けたまま止まると、縮めた文字も甘くなる。
   *  - かわりに、外の箱で「ほとんど動かない」アニメーションを、動いているあいだだけ流す。動きの途中の層は、
   *    1.5 倍ごとに、見えている分だけが描き直される（1 回 30ms ほど）。止まったら流すのをやめて、くっきり描き直す。
   */
  let roll: Animation | null = null;
  function holdRoll(on: boolean) {
    if (on === !!roll) return;
    roll?.cancel();
    roll = null;
    const box = dom?.cam?.parentElement;
    if (!on || !box) return;
    try {
      roll = box.animate([{ transform: 'translateX(0px)' }, { transform: 'translateX(0.01px)' }], { duration: 100000, iterations: Infinity });
    } catch {
      roll = null;
    }
  }
  /** view を DOM に書く（Preact を通さない。紙・ふち・印が同じコマで動く） */
  function paintView() {
    if (!el || !world) return;
    if (!dom || !dom.marks) {
      const q = (k: string) => el!.querySelector<HTMLElement>(`[data-ed-part-of="${k}"]`);
      dom = { cam: world.parentElement, shadow: q('shadow'), edge: q('edge'), marks: q('marks'), live: q('live') };
    }
    const v = view.peek();
    const sz = sheet.peek();
    if (!moving) {
      base = v;
      world.style.transform = `translate(${v.tx}px, ${v.ty}px) scale(${v.s})`;
    }
    const k = v.s / base.s;
    if (dom.cam) {
      holdRoll(moving);
      dom.cam.style.transform = moving ? `translate3d(${v.tx - k * base.tx}px, ${v.ty - k * base.ty}px, 0) scale(${k})` : 'translateZ(0)';
    }
    for (const e of [dom.shadow, dom.edge]) {
      if (!e) continue;
      e.style.transform = `translate(${v.tx}px, ${v.ty}px)`;
      e.style.width = `${sz.w * v.s}px`;
      e.style.height = `${sz.h * v.s}px`;
    }
    el.dataset.scale = String(Math.round(v.s * 10000) / 10000);
    paintMarks(v);
  }
  function setMarks(mode: typeof marksMode) {
    if (marksMode === mode) return;
    marksMode = mode;
    if (dom?.marks) dom.marks.dataset.mode = mode;
    if (dom?.live) dom.live.dataset.on = mode === 'away' && liveBox ? '1' : '0';
  }
  function paintMarks(v: View) {
    // 止まっている・物を引いている途中は、印を描き直して追いつかせる
    if (!moving || holdingObject()) {
      if (shown.peek() === v) marksCaughtUp(v);
      else shown.value = v;
      return;
    }
    const at = shown.peek();
    if (v.s === at.s && marksMode !== 'away') {
      // 移動だけ: 印の層を、そのままずらす
      setMarks('shift');
      if (dom?.marks) dom.marks.style.transform = `translate(${v.tx - at.tx}px, ${v.ty - at.ty}px)`;
      return;
    }
    // 拡大: 札や帯は引っこめて、選んでいるものの枠だけを紙に合わせて動かす
    setMarks('away');
    // 消えていくあいだも、紙に付いて動く（その場に置いていかれて見えないように）
    if (dom?.marks) {
      const k = v.s / at.s;
      dom.marks.style.transform = `translate(${v.tx - k * at.tx}px, ${v.ty - k * at.ty}px) scale(${k})`;
    }
    if (dom?.live && liveBox) {
      const b = liveBox;
      dom.live.style.transform = `translate(${v.tx + (b.cx - b.w / 2) * v.s}px, ${v.ty + (b.cy - b.h / 2) * v.s}px) rotate(${b.rot}deg)`;
      dom.live.style.width = `${b.w * v.s}px`;
      dom.live.style.height = `${b.h * v.s}px`;
    }
  }
  /** 印を v で描き直すとき（Overlay の描画の中・同じコマ）に呼ぶ: 層のずらしを元に戻す */
  function marksCaughtUp(v: View) {
    if (v !== view.peek() || (moving && !holdingObject())) return;
    if (dom?.marks) dom.marks.style.transform = '';
    setMarks('still');
  }

  // 入ってくる量をためて、コマの頭で 1 回だけ当てる（wheel は 1 コマに何回も来る）
  /** 指の動き（まだ当てていない残り） */
  let wheelZ = 0;
  let wheelX = 0;
  let wheelY = 0;
  /** マウスの 1 刻み（とびとびなので、少しずつ追いつく。のこりの量） */
  let chaseZ = 0;
  let chaseX = 0;
  let chaseY = 0;
  let zoomPt: Pt = { x: 0, y: 0 };
  /** ボタン・全体表示（決まった所まで、ease-out で動く） */
  let glide: { from: View; to: View; t0: number; ms: number; done?: () => void } | null = null;
  let viewRaf = 0;
  let lastStep = 0;
  const GLIDE_MS = 180;
  const CHASE_TAU = 50;
  /**
   * 指の動きをならす、ごく短い追従（時定数 ms）。信号は 1 秒に 60 回ほどしか、しかも不ぞろいに届くので、
   * そのまま当てると 3 コマに 1 コマは紙が止まって、かくついて見える（12/22 に測った）。長くすると指から遅れる。
   */
  const PINCH_TAU = 28;
  const PAN_TAU = 18;
  const glideBusy = () => !!glide || chaseZ !== 0 || chaseX !== 0 || chaseY !== 0 || wheelZ !== 0 || wheelX !== 0 || wheelY !== 0;
  function stopGlide() {
    glide = null;
    wheelZ = wheelX = wheelY = chaseZ = chaseX = chaseY = 0;
    lastStep = 0;
    if (viewRaf) cancelAnimationFrame(viewRaf);
    viewRaf = 0;
  }
  function kickView() {
    if (!viewRaf && !destroyed) viewRaf = requestAnimationFrame(stepView);
  }
  function stepView(now: number) {
    viewRaf = 0;
    if (destroyed) return;
    const dt = lastStep ? Math.min(50, Math.max(0, now - lastStep)) : 16;
    lastStep = now;
    if (glide) {
      const g = glide;
      const t = Math.min(1, Math.max(0, (now - g.t0) / g.ms));
      if (t >= 1) {
        glide = null;
        putLive(g.to);
        g.done?.();
      } else putLive(mixView(g.from, g.to, 1 - Math.pow(1 - t, 3)));
    } else {
      const take = (rest: number, tau: number, end: number) => (Math.abs(rest) < end ? rest : rest * (1 - Math.exp(-dt / tau)));
      const cz = take(chaseZ, CHASE_TAU, 0.002);
      const cx = take(chaseX, CHASE_TAU, 0.5);
      const cy = take(chaseY, CHASE_TAU, 0.5);
      const wz = take(wheelZ, PINCH_TAU, 0.0008);
      const wx = take(wheelX, PAN_TAU, 0.3);
      const wy = take(wheelY, PAN_TAU, 0.3);
      chaseZ -= cz;
      chaseX -= cx;
      chaseY -= cy;
      wheelZ -= wz;
      wheelX -= wx;
      wheelY -= wy;
      const z = wz + cz;
      const dx = wx + cx;
      const dy = wy + cy;
      let v = view.peek();
      if (z !== 0) v = zoomAt(v, Math.exp(z), zoomPt.x, zoomPt.y, scaleLimits(vp.peek(), sheet.peek()));
      if (dx !== 0 || dy !== 0) v = { s: v.s, tx: v.tx - dx, ty: v.ty - dy };
      const before = view.peek();
      putLive(v);
      const after = view.peek();
      // はしに当たった: のこりは捨てる
      if (after.s === before.s && after.tx === before.tx && after.ty === before.ty) chaseZ = chaseX = chaseY = wheelZ = wheelX = wheelY = 0;
      rebasePan();
      if (gesture.k !== 'none') schedule();
    }
    if (glideBusy()) kickView();
    else lastStep = 0;
  }
  /** to まで、なめらかに動かす（動きを減らす設定なら、すぐ切りかえる） */
  function glideTo(to: View, done?: () => void) {
    if (motionReduced(el) || gesture.k !== 'none') {
      putView(to);
      done?.();
      return;
    }
    stopGlide();
    glide = { from: view.peek(), to, t0: nowMs(), ms: GLIDE_MS, done };
    kickView();
  }
  function setView(v: View, opts: { user?: boolean } = {}) {
    if (opts.user) {
      putLive(v);
      return;
    }
    putView(constrain(v));
  }
  function fit(smooth = false) {
    const size = vp.peek();
    if (size.w <= 0 || size.h <= 0) return;
    userMoved = false;
    const dist = distanceScale(distanceSig.peek());
    if (dist !== null) {
      putView(clampPan(centeredView(size, sheet.peek(), dist), size, sheet.peek()));
      return;
    }
    const to = fitTarget(size);
    if (!smooth) {
      putView(to);
      return;
    }
    // 着いたら「自分で動かしていない」に戻す（はみ出しや窓の大きさが変われば、また自動で収まる）
    glideTo(to, () => {
      putView(to);
      userMoved = false;
    });
  }
  /** 収める先（紙ぜんたい + いまのはみ出し）。使ったはみ出しのぶんは autoFit に知らせる */
  function fitTarget(size: Size): View {
    // 向きが変わって、新しい向きの測りものがまだ来ていないときは、古いはみ出しを使わない
    const over = autoFit.stale ? 0 : (metrics.peek()?.overflowY ?? 0);
    // 〔使い方〕のあいだは、はみ出した先まで全部見せる（説明の線の先が、画面の外に出ないように）
    const extra = affordSig.peek() && over > 0 ? over + 160 : fitExtra(over, sheet.peek().h);
    autoFit.fitted(extra);
    return fitView(size, sheet.peek(), extra, { bottom: stageReserve(), top: stageReserve('top') });
  }
  /**
   * 舞台の大きさが続けて変わっているとき（下のシートの開け閉め・窓のふちを引く）の収め方。
   * 行き先は fit() と同じ。毎コマ描き直さず、つまみと同じく cam の層だけを動かし、止まってから 1 回描き直す。
   * 「自分で動かした」ことにはしない
   */
  function fitLive() {
    const size = vp.peek();
    if (size.w <= 0 || size.h <= 0) return;
    // 物を引いている途中は、印と指がずれないように、すぐ描き直す
    if (gesture.k !== 'none') {
      fit();
      return;
    }
    stopGlide();
    userMoved = false;
    following = true;
    moveLive(fitTarget(size), false);
    // 1 画素も動かなかった: 待つものは無い
    if (!moving) following = false;
  }
  /** 自分で動かしていないあいだ、はみ出しが変わったら収めなおす係（./autofit.ts） */
  const autoFit = createAutoFit({
    auto: () => !destroyed && !userMoved && distanceScale(distanceSig.peek()) === null,
    canOrient: () => !destroyed && distanceScale(distanceSig.peek()) === null,
    busy: () => gesture.k !== 'none',
    want: () => {
      const m = metrics.peek();
      return m ? fitExtra(m.overflowY, sheet.peek().h) : null;
    },
    fit: () => fit(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
  });
  /**
   * 舞台の下のふちに浮いている道具の高さ（台が CSS 変数 --ui-stage-reserve-bottom で知らせる。無ければ 0）。
   * 'top' は、上のふちの 1 行の知らせ（ホスト不在・接続切れ・ロック中など）の高さ（--ui-stage-reserve-top。紙にかぶせないため）
   */
  function stageReserve(side: 'top' | 'bottom' = 'bottom'): number {
    if (!el) return 0;
    try {
      const v = parseFloat(getComputedStyle(el).getPropertyValue(`--ui-stage-reserve-${side}`));
      return Number.isFinite(v) && v > 0 ? v : 0;
    } catch {
      return 0;
    }
  }
  function zoomBy(f: number, at?: Pt) {
    if (distanceScale(distanceSig.peek()) !== null) return;
    const size = vp.peek();
    if (at) {
      // つまみ: その点を中心に、次のコマで
      if (!(f > 0)) return;
      glide = null;
      wheelZ += Math.log(f);
      zoomPt = at;
      kickView();
      return;
    }
    // ボタン・キー: 見えているまんなかを中心に、なめらかに。続けて押したら、行き先を足していく
    const top = stageReserve('top');
    const mid = { x: size.w / 2, y: top + (size.h - top - stageReserve()) / 2 };
    const to = constrain(zoomAt(glide?.to ?? view.peek(), f, mid.x, mid.y, scaleLimits(size, sheet.peek())));
    userMoved = true;
    glideTo(to);
  }
  function applyDistance() {
    const size = vp.peek();
    if (size.w <= 0) return;
    const dist = distanceScale(distanceSig.peek());
    if (dist === null) {
      fit();
      return;
    }
    if (distanceSig.peek() === 'actual') {
      putView(clampPan(viewAtScale(view.peek(), size, sheet.peek(), dist), size, sheet.peek()));
      userMoved = true;
    } else {
      putView(clampPan(centeredView(size, sheet.peek(), dist), size, sheet.peek()));
      userMoved = false;
    }
  }

  // ───── お知らせ ─────
  let noticeSeq = 0;
  function say(n: Omit<Notice, 'key'>, ms = 2200) {
    noticeSeq += 1;
    notice.value = { ...n, key: noticeSeq };
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      noticeTimer = null;
      notice.value = null;
    }, ms);
  }
  function nameOf(uid: string): string {
    return memberOf(uid)?.name || 'ほかのメンバー';
  }
  /**
   * つかめなかったときの一言。持っているのが自分の uid なら、同じ人の別の窓（タブ）が持っている（store の lockOwner の約束）。
   * 自分の名前で「〇〇がうごかし中」と言うと、何が起きたか分からないので「ほかの窓で使っている」と言う
   */
  function busySay(owner: string | null, verb: string, at?: { x: number; y: number }): void {
    const mine = !!owner && owner === store().uid;
    say({
      text: !owner ? '今は動かせません' : mine ? '別のウィンドウで操作中です。そちらの操作を終えると動かせます' : `${memberOf(owner)?.name ? `${nameOf(owner)}さん` : 'ほかのメンバー'}が${verb}です。終わるまでお待ちください`,
      ...(at ?? {}),
      avatarUid: owner && !mine ? owner : undefined,
      tone: 'warn',
    });
  }

  // ───── ロック ─────
  function take(id: string): boolean {
    const st = store();
    if (st.lock(id)) {
      held.add(id);
      return true;
    }
    return false;
  }
  function give(id: string) {
    if (!held.has(id)) return;
    held.delete(id);
    store().unlock(id);
  }

  // ───── 当たり ─────
  const blockAt = (p: Pt): BlockId | null => {
    const m = metrics.peek();
    if (!m) return null;
    let best: BlockId | null = null;
    let area = Infinity;
    for (const [id, r] of Object.entries(m.blocks) as [BlockId, Rect][]) {
      if (r && inRect(p.x, p.y, r) && r.w * r.h < area) {
        best = id;
        area = r.w * r.h;
      }
    }
    return best;
  };

  /** 境目（row の子どうしのすき間）。画面 px で、指なら太めに */
  const dividerAt = (lx: number, ly: number, coarse: boolean): { split: string; gap: number } | null => {
    const m = metrics.peek();
    if (!m) return null;
    const v = view.peek();
    const half = coarse ? 16 : 9;
    let best: { split: string; gap: number; d: number } | null = null;
    for (const [id, sp] of Object.entries(m.splits)) {
      if (sp.dir !== 'row' || sp.children.length < 2) continue;
      for (let i = 0; i < sp.children.length - 1; i += 1) {
        const a = sp.children[i];
        const b = sp.children[i + 1];
        const cx = v.tx + ((a.x + a.w + b.x) / 2) * v.s;
        const y0 = v.ty + sp.rect.y * v.s;
        const y1 = y0 + sp.rect.h * v.s;
        const gapHalf = Math.max(half, ((b.x - (a.x + a.w)) * v.s) / 2);
        const d = Math.abs(lx - cx);
        if (d <= gapHalf && ly >= y0 && ly <= y1 && (!best || d < best.d)) best = { split: id, gap: i, d };
      }
    }
    return best ? { split: best.split, gap: best.gap } : null;
  };

  const aspectOf = (assetId: string): number => {
    const a = store().assets.peek().find((x) => x.id === assetId);
    return safeAspect(a && a.w > 0 && a.h > 0 ? a.w / a.h : 1);
  };
  const boxOf = (s: Sticker): Box => stickerToBox(s, metrics.peek()?.blocks ?? {}, aspectOf(s.assetId));

  /** 絵の当たり（手前から）。ハンドルは選んでいる絵だけ */
  const stickerHit = (lx: number, ly: number, coarse: boolean, only?: 'front' | 'back'): { sid: string; handle: Corner | 'rotate' | 'body' } | null => {
    const d = store().design.peek();
    const v = view.peek();
    const sel = selected.peek();
    const r = coarse ? 22 : 13;
    if (sel && d.stickers[sel] && only !== 'back') {
      const b = boxOf(d.stickers[sel]);
      const rot = rotateHandle(b, v);
      if (Math.hypot(lx - rot.x, ly - rot.y) <= r) return { sid: sel, handle: 'rotate' };
      for (const c of CORNERS) {
        const p = cornerPoint(b, c);
        if (Math.hypot(lx - (v.tx + p.x * v.s), ly - (v.ty + p.y * v.s)) <= r) return { sid: sel, handle: c };
      }
    }
    const p = toPosterPt(v, lx, ly);
    // only = 'front' のときは、文字の前の絵と、選んでいる絵（後ろにあっても、すぐつかめるように）
    const list = Object.values(d.stickers).filter((x) => !only || (only === 'front' ? x.layer === 'front' || x.id === sel : x.layer === 'back' && x.id !== sel)).sort((a, b) => (a.layer === b.layer ? b.z - a.z || (a.id < b.id ? 1 : -1) : a.layer === 'front' ? -1 : 1));
    for (const s of list) {
      if (hitBox(boxOf(s), p.x, p.y, 6 / v.s)) return { sid: s.id, handle: 'body' };
    }
    return null;
  };

  // ───── ブロックの札・角・ふち ─────
  /** ブロックの呼び名（内容包のラベル。読めなければ道具の呼び名） */
  function blockName(b: BlockId): string {
    if (b === 'title') return BLOCK_NAMES.title;
    try {
      const pk = shownPack.peek();
      const blk = pk ? (packFor(pk, renderDesign.peek().orientation).blocks as Record<string, { label?: unknown } | undefined>)[b] : undefined;
      const t = blk ? plainRich(blk.label, packWithSushi(pk!, renderDesign.peek()), 'sushi').replace(/\s+/g, '').trim() : '';
      if (t) return t.length > 8 ? `${t.slice(0, 7)}…` : t;
    } catch {
      /* 道具の呼び名にする */
    }
    return BLOCK_NAMES[b] ?? b;
  }
  /** 協力者のいまの呼び名（「まぐろさん」）。読めなければ空 */
  function whoName(k: 'A' | 'B' | 'C'): string {
    try {
      const pk = shownPack.peek();
      return pk ? whoText(packWithSushi(pk, renderDesign.peek()), k, true, 'sushi') : '';
    } catch {
      return '';
    }
  }
  /** 図の中の置き場の名前（「図の「◯◯」の横」。イラストのタブと同じ言い方）。無ければ空 */
  function placeName(slot: SlotId): string {
    try {
      return slotLabels(shownPack.peek(), renderDesign.peek())[slot]?.label ?? '';
    } catch {
      return '';
    }
  }
  /** いま出ている図が、場面の図か（部分の呼び名が変わる） */
  function sceneNow(): boolean {
    try {
      return isSceneFigure(packFor(shownPack.peek(), renderDesign.peek().orientation).blocks.kekka);
    } catch {
      return false;
    }
  }
  /** 左上の札の四角（画面 px）。上のふちにまたがって置く。描く側も同じ値を使う */
  function tagRect(b: BlockId, v?: View): SRect | null {
    const r = metrics.peek()?.blocks[b];
    if (!r) return null;
    const sr = sToScreen(r, v);
    const name = blockName(b);
    const w = 34 + name.length * 14;
    return { x: sr.x + 8, y: sr.y - 13, w, h: 26 };
  }
  /** 右下の角のつまみの中心（画面 px） */
  function cornerPt(b: BlockId, v?: View): Pt | null {
    const r = metrics.peek()?.blocks[b];
    if (!r) return null;
    const sr = sToScreen(r, v);
    return { x: sr.x + sr.w, y: sr.y + sr.h };
  }
  function tagAt(lx: number, ly: number, b: BlockId | null, coarse: boolean): boolean {
    if (!b) return false;
    const t = tagRect(b);
    const pad = coarse ? 8 : 2;
    return !!t && lx >= t.x - pad && lx <= t.x + t.w + pad && ly >= t.y - pad && ly <= t.y + t.h + pad;
  }
  /** 角のつまみに当たっているブロック。指は選んだブロックだけ（うっかり大きさを変えない） */
  function cornerAt(lx: number, ly: number, coarse: boolean): BlockId | null {
    const m = metrics.peek();
    if (!m) return null;
    const rad = coarse ? 24 : 13;
    const cands = coarse ? (touchBlock.peek() ? [touchBlock.peek()!] : []) : (Object.keys(m.blocks) as BlockId[]);
    let best: BlockId | null = null;
    let bd = Infinity;
    for (const b of cands) {
      const c = cornerPt(b);
      if (!c) continue;
      const d = Math.hypot(lx - c.x, ly - c.y);
      if (d <= rad && d < bd) {
        best = b;
        bd = d;
      }
    }
    return best;
  }
  /**
   * ブロックの左右のふち（同じ段に、となりがある側だけ）。その側の境目（row の枝のすき間）を返す。
   * いちばん内側の枝のものを選ぶ（入れ子の中のブロックは、入れ子の中のとなりとの境目）
   */
  function edgesOf(b: BlockId): { left: { split: string; gap: number } | null; right: { split: string; gap: number } | null } {
    const m = metrics.peek();
    const r = m?.blocks[b];
    const out: { left: { split: string; gap: number; a: number } | null; right: { split: string; gap: number; a: number } | null } = { left: null, right: null };
    if (!m || !r) return { left: null, right: null };
    const tol = 3;
    for (const [id, sp] of Object.entries(m.splits)) {
      if (sp.dir !== 'row' || sp.children.length < 2) continue;
      for (let i = 0; i < sp.children.length - 1; i += 1) {
        const a = sp.children[i];
        const c = sp.children[i + 1];
        const inY = (x: Rect) => r.y >= x.y - tol && r.y + r.h <= x.y + x.h + tol;
        if (Math.abs(r.x + r.w - (a.x + a.w)) < tol && inY(a)) {
          const area = a.w * a.h;
          if (!out.right || area < out.right.a) out.right = { split: id, gap: i, a: area };
        }
        if (Math.abs(r.x - c.x) < tol && inY(c)) {
          const area = c.w * c.h;
          if (!out.left || area < out.left.a) out.left = { split: id, gap: i, a: area };
        }
      }
    }
    return {
      left: out.left ? { split: out.left.split, gap: out.left.gap } : null,
      right: out.right ? { split: out.right.split, gap: out.right.gap } : null,
    };
  }
  /** そのブロックの文字の倍率（type.scale × blockScale を、読める下限と上限で切る）。図は 0 */
  function effScale(b: BlockId, bs?: number): number {
    if (b === 'kekka') return 0;
    const d = renderDesign.peek();
    const k = bs ?? d.blockScale?.[b] ?? 1;
    return Math.min(BLOCK_SCALE.max, Math.max(TYPE_SCALE.min, d.type.scale * k));
  }
  /** ブロックの倍率の下限（読める大きさを割らないところ。5% きざみに切り上げ） */
  function minBlockScale(): number {
    const ts = renderDesign.peek().type.scale || 1;
    const need = TYPE_SCALE.min / ts;
    return Math.max(BLOCK_SCALE.min, Math.ceil(need / BLOCK_SCALE.step - 1e-6) * BLOCK_SCALE.step);
  }
  const snapBs = (x: number) => Math.round(Math.round(x / BLOCK_SCALE.step) * BLOCK_SCALE.step * 100) / 100;
  /** 札に出す文字の大きさ（mm）。題は大きい題字、引用文献・謝辞はその小さい文字、ほかは本文 */
  function blockMm(b: BlockId, bs?: number): number {
    const k = effScale(b, bs);
    let px = TYPE.block.body[0] * k;
    if (b === 'refs') px = TYPE.block.refs[0] * k;
    else if (b === 'shaji') px = TYPE.block.shaji[0] * k;
    else if (b === 'title') {
      // 題字は内容包の倍率とせまさで変わるので、描かれた大きさから比で出す
      const h1 = posterEl()?.querySelector<HTMLElement>('[data-block="title"] .p-h1');
      const cur = h1 ? parseFloat(getComputedStyle(h1).fontSize) : NaN;
      const now = effScale(b);
      px = Number.isFinite(cur) && cur > 0 && now > 0 ? (cur * k) / now : TYPE.title.h1[0] * k;
    }
    return Math.round(px * PX_CM * 100) / 10;
  }
  /** 図の大きさ（もとの大きさを 100% として、いま見えている大きさ） */
  const figText = () => {
    const k = metrics.peek()?.figureScale ?? 0;
    return k > 0 ? `図${Math.round(k * 100)}%` : '図の大きさ';
  };
  /** いまの幅で、図をどこまで大きく見せられるか（倍率）。上限の倍率をこれより上げても、図は大きくならない */
  const figCap = (): number => {
    const fig = posterEl()?.querySelector<HTMLElement>('[data-block="kekka"] .p-fig');
    const wrap = fig?.parentElement;
    return fig && wrap && fig.offsetWidth > 0 ? wrap.offsetWidth / fig.offsetWidth : Infinity;
  };
  function sizeText(b: BlockId, bs?: number): string {
    if (b === 'kekka') return figText();
    return `文字${blockMm(b, bs).toFixed(1)}mm`;
  }

  // ───── 部分を指さす ─────
  function partElementAt(clientX: number, clientY: number): Element | null {
    const poster = posterEl();
    if (!poster || !slot) return null;
    let list: Element[] = [];
    slot.style.pointerEvents = 'auto';
    try {
      list = document.elementsFromPoint(clientX, clientY);
    } finally {
      slot.style.pointerEvents = 'none';
    }
    for (const e of list) {
      if (!poster.contains(e)) continue;
      if (e.closest('[data-sticker]')) continue;
      const p = e.closest('[data-part]');
      if (p && poster.contains(p)) return p;
    }
    // 紙の上なら紙
    const lp = local(clientX, clientY);
    const pp = toPoster(lp.x, lp.y);
    const sz = sheet.peek();
    if (pp.x >= 0 && pp.y >= 0 && pp.x <= sz.w && pp.y <= sz.h) return poster;
    return null;
  }

  function partOf(e: Element): PosterPart | null {
    const p = e.getAttribute('data-part');
    return p && (POSTER_PARTS as readonly string[]).includes(p) ? (p as PosterPart) : null;
  }

  function clientRectToPoster(r: DOMRect): Rect {
    const v = view.peek();
    return { x: (r.left - rect.left - v.tx) / v.s, y: (r.top - rect.top - v.ty) / v.s, w: r.width / v.s, h: r.height / v.s };
  }

  function pickedFrom(e: Element): PickedPart | null {
    const part = partOf(e);
    if (!part) return null;
    const poster = posterEl();
    const r = e.getBoundingClientRect();
    const blockEl = e.closest('[data-block]');
    const outer: PosterPart[] = [];
    let cur = e.parentElement?.closest('[data-part]') ?? null;
    while (cur && poster && poster.contains(cur)) {
      const p = partOf(cur);
      if (p) outer.push(p);
      cur = cur.parentElement?.closest('[data-part]') ?? null;
    }
    const block = blockEl && poster?.contains(blockEl) ? (blockEl.getAttribute('data-block') as BlockId) : null;
    return { part, block: part === 'paper' ? null : block, clientRect: { x: r.left, y: r.top, w: r.width, h: r.height }, outer };
  }

  function measurePartType(part: PosterPart | null) {
    const poster = posterEl();
    if (!part || !poster) {
      if (partTypeRects.peek() !== null) partTypeRects.value = null;
      return;
    }
    if (!el) return;
    refreshRect();
    const rects: Rect[] = [];
    if (part === 'paper') {
      const sz = sheet.peek();
      rects.push({ x: 0, y: 0, w: sz.w, h: sz.h });
    } else {
      poster.querySelectorAll(`[data-part="${part}"]`).forEach((n) => {
        if (n.closest('[data-sticker]')) return;
        const r = n.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) return;
        rects.push(clientRectToPoster(r));
      });
    }
    partTypeRects.value = { part, rects };
  }

  const partTypesPresent = (): PosterPart[] => {
    const poster = posterEl();
    if (!poster) return [];
    return POSTER_PARTS.filter((p) => p === 'paper' || poster.querySelector(`[data-part="${p}"]`) !== null);
  };

  // ───── フレーム ─────
  function schedule() {
    if (raf || destroyed) return;
    raf = requestAnimationFrame(frame);
  }

  function frame() {
    raf = 0;
    if (destroyed) return;
    const g = gesture;
    if (g.k !== 'none') markBusy();
    const p = g.k !== 'none' && 'pid' in g ? pointers.get(g.pid) : undefined;
    switch (g.k) {
      case 'press':
        if (p) pressMove(g, p);
        break;
      case 'pan':
        if (p) {
          // 始めたときからの量で動かす（丸めの誤差がたまらない）
          setView({ s: g.v0.s, tx: g.v0.tx + (p.x - g.x0), ty: g.v0.ty + (p.y - g.y0) }, { user: true });
        }
        break;
      case 'pinch':
        pinchMove(g);
        break;
      case 'block':
        if (p) blockMove(g, p);
        break;
      case 'divider':
        if (p) dividerMove(g, p);
        break;
      case 'sticker':
        if (p) stickerMove(g, p);
        break;
      case 'size':
        if (p) sizeMove(g, p);
        break;
      default:
        break;
    }
    // 紙が動いているあいだは、ポインタの下を調べない（止まったときに 1 回）
    if (gesture.k === 'none' && !moving) updateHover();
    // 自分のカーソルを知らせる（ポスター座標）
    const cur = p ?? (hoverPt && pointerInside ? hoverPt : null);
    if (cur && store().me.peek()) {
      const pp = toPoster(cur.x, cur.y);
      store().moveCursor(pp.x, pp.y);
      cursorShown = true;
    }
  }

  function updateHover() {
    const h = hoverPt;
    if (!h || !pointerInside || h.type === 'touch') {
      if (hover.peek()) hover.value = null;
      if (partHover.peek()) partHover.value = null;
      if (hoverBlock.peek() && gesture.k === 'none') hoverBlock.value = null;
      setCursor('');
      return;
    }
    const t = tool.peek();
    if (spaceHeld.peek()) {
      hover.value = null;
      setCursor('grab');
      return;
    }
    if (isFree(t) && editable.peek()) {
      freeHover(h.x, h.y, t);
      return;
    }
    if (hoverBlock.peek()) hoverBlock.value = null;
    if (t === 'layout' && editable.peek()) {
      partHover.value = null;
      if (layoutOwner.peek()) {
        hover.value = null;
        setCursor(blockAt(toPoster(h.x, h.y)) ? 'not-allowed' : '');
        return;
      }
      const dv = dividerAt(h.x, h.y, false);
      if (dv) {
        setHover({ kind: 'divider', split: dv.split, gap: dv.gap });
        setCursor('col-resize');
        return;
      }
      const b = blockAt(toPoster(h.x, h.y));
      setHover(b ? { kind: 'block', block: b } : null);
      setCursor(b ? 'grab' : '');
      return;
    }
    if (t === 'stickers' && editable.peek()) {
      partHover.value = null;
      const s = stickerHit(h.x, h.y, false);
      if (!s) {
        setHover(null);
        setCursor('');
        return;
      }
      const owner = store().lockOwner(s.sid);
      if (owner) {
        setHover({ kind: 'sticker', sid: s.sid });
        setCursor('not-allowed');
        return;
      }
      if (s.handle === 'body') {
        setHover({ kind: 'sticker', sid: s.sid });
        setCursor('move');
      } else {
        setHover({ kind: 'handle', sid: s.sid, handle: s.handle });
        setCursor(s.handle === 'rotate' ? 'grab' : cornerCursor(s.handle, boxOf(store().design.peek().stickers[s.sid]).rot));
      }
      return;
    }
    if (t === 'style') {
      hover.value = null;
      const e = partElementAt(h.x + rect.left, h.y + rect.top);
      const part = e ? partOf(e) : null;
      if (e && part) {
        const r = part === 'paper' ? { x: 0, y: 0, ...sheet.peek() } : clientRectToPoster(e.getBoundingClientRect());
        const cur = partHover.peek();
        if (!cur || cur.part !== part || !sameJson(cur.rect, r)) partHover.value = { part, rect: r };
        setCursor('pointer');
      } else {
        partHover.value = null;
        setCursor('');
      }
      return;
    }
    hover.value = null;
    partHover.value = null;
    setCursor(t === 'view' && !(overSheet(h.x, h.y) && wholeInView()) ? 'grab' : '');
  }

  function setHoverBlock(b: BlockId | null) {
    if (hoverBlock.peek() !== b) hoverBlock.value = b;
  }

  /** 'free' / 'style' の当たり（DESIGN 3 章の順）。押したときとポインタをのせたときの両方で使う */
  function freeHit(lx: number, ly: number, coarse: boolean, t: EditorTool): Press | { kind: 'sticker'; sid: string; handle: Corner | 'rotate' | 'body' } {
    // 1. 選んでいるイラストのつまみ・文字の前のイラスト
    const front = stickerHit(lx, ly, coarse, 'front');
    if (front) return { kind: 'sticker', ...front };
    // 2. ブロックのつまみ（角・左上の札・左右のふち）
    const corner = cornerAt(lx, ly, coarse);
    if (corner) return { kind: 'corner', block: corner };
    const tagB = coarse ? touchBlock.peek() : (hoverBlock.peek() ?? touchBlock.peek());
    if (tagB && tagAt(lx, ly, tagB, coarse)) return { kind: 'grip', block: tagB };
    const dv = dividerAt(lx, ly, coarse);
    if (dv) return { kind: 'divider', ...dv };
    // 3. ブロックの本体（スタイルのときは、クリックで部分を選ぶ。引いたら動かす）
    const b = blockAt(toPoster(lx, ly));
    if (b) return t === 'style' ? { kind: 'block', block: b, pick: true } : { kind: 'block', block: b };
    // 4. 文字の後ろのイラスト
    const back = stickerHit(lx, ly, coarse, 'back');
    if (back) return { kind: 'sticker', ...back };
    return t === 'style' ? { kind: 'pick' } : { kind: 'empty' };
  }

  function freeHover(lx: number, ly: number, t: EditorTool) {
    const hit = freeHit(lx, ly, false, t);
    const busyLayout = !!layoutOwner.peek();
    if (hit.kind !== 'block' || !hit.pick) partHover.value = null;
    switch (hit.kind) {
      case 'sticker': {
        setHoverBlock(null);
        const owner = store().lockOwner(hit.sid);
        if (owner) {
          setHover({ kind: 'sticker', sid: hit.sid });
          setCursor('not-allowed');
        } else if (hit.handle === 'body') {
          setHover({ kind: 'sticker', sid: hit.sid });
          setCursor('move');
        } else {
          setHover({ kind: 'handle', sid: hit.sid, handle: hit.handle });
          setCursor(hit.handle === 'rotate' ? 'grab' : cornerCursor(hit.handle, boxOf(store().design.peek().stickers[hit.sid]).rot));
        }
        return;
      }
      case 'corner':
        setHoverBlock(hit.block);
        setHover({ kind: 'corner', block: hit.block });
        setCursor(busyLayout ? 'not-allowed' : 'nwse-resize');
        return;
      case 'grip':
        setHoverBlock(hit.block);
        setHover({ kind: 'tag', block: hit.block });
        setCursor(busyLayout ? 'not-allowed' : 'grab');
        return;
      case 'divider':
        // ふちのつまみをつかみに来たとき、枠が消えないように、のっているブロックはそのまま
        setHover({ kind: 'divider', split: hit.split, gap: hit.gap });
        setCursor(busyLayout ? 'not-allowed' : 'col-resize');
        return;
      case 'block': {
        setHoverBlock(hit.block);
        setHover({ kind: 'block', block: hit.block });
        if (hit.pick) {
          const e = partElementAt(lx + rect.left, ly + rect.top);
          const part = e ? partOf(e) : null;
          if (e && part && part !== 'paper') {
            const r = clientRectToPoster(e.getBoundingClientRect());
            const cur = partHover.peek();
            if (!cur || cur.part !== part || !sameJson(cur.rect, r)) partHover.value = { part, rect: r };
          } else partHover.value = null;
          setCursor('pointer');
          return;
        }
        setCursor(busyLayout ? '' : 'grab');
        return;
      }
      default:
        setHoverBlock(null);
        setHover(null);
        partHover.value = null;
        setCursor('');
    }
  }

  function setHover(h: Hover) {
    if (!sameJson(h, hover.peek())) hover.value = h;
  }
  let lastCursor = '';
  function setCursor(c: string) {
    const v = panning.peek() ? 'grabbing' : c;
    if (el && v !== lastCursor) {
      el.style.cursor = v;
      lastCursor = v;
    }
  }

  // ───── 押した → 動かしはじめ ─────
  function pressTarget(lx: number, ly: number, type: string): Press {
    const t = tool.peek();
    const coarse = type === 'touch';
    if (isFree(t) && editable.peek()) return freeHit(lx, ly, coarse, t);
    if (t === 'layout' && editable.peek()) {
      // 指: 選んだブロックのつまみは、長おしなしで動かせる
      const tb = touchBlock.peek();
      if (coarse && tb && onGrip(lx, ly, tb)) return { kind: 'grip', block: tb };
      const dv = dividerAt(lx, ly, coarse);
      if (dv) return { kind: 'divider', ...dv };
      const b = blockAt(toPoster(lx, ly));
      if (b) return { kind: 'block', block: b };
      return { kind: 'empty' };
    }
    if (t === 'stickers' && editable.peek()) {
      const s = stickerHit(lx, ly, coarse);
      if (s) return { kind: 'sticker', sid: s.sid, handle: s.handle };
      return { kind: 'empty' };
    }
    // さわれないとき（ロック中・プレビュー中・離れて見るなど）: 用紙がぜんぶ見えていれば、引いても動かさない
    // （見えているものを画面の外へ出してしまうだけなので）。拡大していれば、引いて移動できる
    if (overSheet(lx, ly) && wholeInView()) {
      const locked = !canEdit.peek() && !!store().meta.peek()?.locked;
      const why = locked ? 'ホストが編集をロックしているため、動かせません' : previewOn.peek() && canEdit.peek() ? 'プレビュー中は動かせません' : undefined;
      if (t !== 'style') return { kind: 'blocked', why: blockAt(toPoster(lx, ly)) ? why : undefined };
    }
    if (t === 'style') return { kind: 'pick' };
    return { kind: 'empty' };
  }
  function overSheet(lx: number, ly: number): boolean {
    const pp = toPoster(lx, ly);
    const sz = sheet.peek();
    return pp.x >= 0 && pp.y >= 0 && pp.x <= sz.w && pp.y <= sz.h;
  }
  /** 用紙がぜんぶ画面に入っているか */
  function wholeInView(): boolean {
    const v = view.peek();
    const size = vp.peek();
    const sz = sheet.peek();
    return v.tx >= -1 && v.ty >= -1 && v.tx + sz.w * v.s <= size.w + 1 && v.ty + sz.h * v.s <= size.h + 1;
  }

  /** つまみの位置（ブロックの上のふちのまんなか。画面 px） */
  function gripCenter(b: BlockId, v?: View): Pt | null {
    const r = metrics.peek()?.blocks[b];
    if (!r) return null;
    const s = sToScreen(r, v);
    // 上のふちにまたがって置く（見出しの文字をかくさない）
    return { x: s.x + s.w / 2, y: s.y - 6 };
  }
  function onGrip(lx: number, ly: number, b: BlockId): boolean {
    const c = gripCenter(b);
    return !!c && Math.abs(lx - c.x) <= 34 && Math.abs(ly - c.y) <= 24;
  }

  function pressMove(g: Extract<Gesture, { k: 'press' }>, p: { x: number; y: number }) {
    const dist = Math.hypot(p.x - g.x0, p.y - g.y0);
    const touch = g.type === 'touch';
    const w = g.what;
    if (w.kind === 'block') {
      if (!touch) {
        if (dist > 4) startBlock(g, w.block);
      } else if (dist > 9) {
        toPan(g);
      }
      return;
    }
    if (w.kind === 'grip') {
      if (dist > 6) startBlock(g, w.block);
      return;
    }
    if (w.kind === 'corner') {
      if (dist > 2) startSize(g, w.block);
      return;
    }
    if (w.kind === 'divider') {
      if (dist > 2) startDivider(g, w.split, w.gap);
      return;
    }
    if (w.kind === 'sticker') {
      if (dist > 3) startSticker(g, w.sid, w.handle);
      return;
    }
    if (w.kind === 'blocked') {
      if (dist > 4 && w.why) {
        say({ text: w.why, x: g.x0, y: g.y0, tone: 'warn' });
        g.what = { kind: 'blocked' };
      }
      return;
    }
    // 部分を選ぶ押し（スタイルのプレビュー中など）も、用紙がぜんぶ見えていれば、引いて動かさない
    if (w.kind === 'pick' && overSheet(g.x0, g.y0) && wholeInView()) return;
    if (dist > (touch ? 8 : 4)) toPan(g);
  }

  function toPan(g: Extract<Gesture, { k: 'press' }>) {
    if (g.timer) clearTimeout(g.timer);
    gesture = { k: 'pan', pid: g.pid, x0: g.x0, y0: g.y0, v0: view.peek() };
    panning.value = true;
    setCursor('grabbing');
    schedule();
  }

  // ───── ブロック ─────
  function startBlock(g: Extract<Gesture, { k: 'press' }>, block: BlockId) {
    if (g.timer) clearTimeout(g.timer);
    const m = metrics.peek();
    const r = m?.blocks[block];
    if (!m || !r) {
      gesture = { k: 'none' };
      return;
    }
    if (!take('layout')) {
      const owner = store().lockOwner('layout');
      busySay(owner, '並べ替え中', { x: g.x0, y: g.y0 });
      gesture = { k: 'none' };
      return;
    }
    touchBlock.value = null;
    hover.value = null;
    const e = env();
    const drops = validDrops(store().design.peek().layout, block, Object.fromEntries(Object.entries(m.blocks).map(([k, v]) => [k, v!.w])), e);
    const { zones, bars } = buildZones(drops, m);
    // 入れ替えの相手（題字・図は、入れ替えると幅の下限を割りやすく、形も大きく変わるので的にしない）
    const swaps = new Map<BlockId, LayoutNode>();
    if (block !== 'title' && block !== 'kekka') {
      const base = store().design.peek().layout;
      for (const other of Object.keys(m.blocks) as BlockId[]) {
        if (other === block || other === 'title' || other === 'kekka') continue;
        const t = swapBlocks(base, block, other, e);
        if (t) swaps.set(other, t);
      }
    }
    const grab = toPoster(g.x0, g.y0);
    const v = view.peek();
    const kTarget = Math.max(0.28, Math.min(1, 300 / (r.w * v.s), 230 / (r.h * v.s)));
    let bg: string | null = null;
    const blockEl = posterEl()?.querySelector(`[data-block="${block}"]`) as HTMLElement | null;
    if (blockEl) {
      const cs = getComputedStyle(blockEl).backgroundColor;
      if (!cs || cs === 'transparent' || /rgba\(.*,\s*0\)$/.test(cs)) bg = renderDesign.peek().theme.palette.paper;
    }
    const gb: Extract<Gesture, { k: 'block' }> = {
      k: 'block',
      pid: g.pid,
      block,
      grab,
      rect: r,
      drops,
      zones,
      bars,
      zoneKey: null,
      anim: null,
      t0: performance.now(),
      kTarget,
      bg,
      layoutKey: layoutKey(),
      zv: view.peek(),
      swaps,
      swapWith: null,
    };
    gesture = gb;
    if (navigator.vibrate && g.type === 'touch') {
      try {
        navigator.vibrate(8);
      } catch {
        /* なくてよい */
      }
    }
    setCursor('grabbing');
    const pt = pointers.get(g.pid);
    if (pt) blockMove(gb, pt);
  }

  /** 落とし場所の当たり。ブロックの辺は、そのブロックの中ならどこからでも。枝と紙の辺は、近くだけ */
  function buildZones(drops: Drop[], m: PosterMetrics): { zones: Zone[]; bars: Map<string, Seg> } {
    const v = view.peek();
    const zones: Zone[] = [];
    const bars = new Map<string, Seg>();
    const depth = splitDepths(m);
    const sz = sheet.peek();
    const flowRect: Rect = rootRect(m) ?? { x: 110, y: 100, w: sz.w - 220, h: sz.h - 200 };
    for (const d of drops) {
      let r: Rect | undefined;
      let reach = 40;
      let inset = 0;
      let region: SRect | undefined;
      let barOut = 0;
      if (d.target === 'sheet') {
        r = flowRect;
        inset = -14;
        reach = 48;
        barOut = 30 * 0.5;
      } else if ('block' in d.target) {
        r = m.blocks[d.target.block];
        if (!r) continue;
        const s = sToScreen(r);
        region = s;
        inset = 10 + (depth.get(`b:${d.target.block}`) ?? 0) * 7;
        barOut = 30;
      } else {
        const sp = m.splits[d.target.split];
        if (!sp) continue;
        r = sp.rect;
        inset = 2 + (depth.get(`s:${d.target.split}`) ?? 0) * 7;
        reach = 30;
        barOut = 30;
      }
      const sr = sToScreen(r);
      // 当たりの線: ブロックは内側へ、浅い枝ほど外寄り、紙はいちばん外
      const hit = edgeSeg(sr, d.edge, -inset);
      zones.push({ key: d.key, hit, reach, region });
      // 見せる線: 落ちる場所（すき間のまんなか）
      const gapPx = barOut * v.s;
      bars.set(d.key, edgeSeg(sr, d.edge, d.target === 'sheet' ? 18 : gapPx));
    }
    return { zones, bars };
  }

  function rootRect(m: PosterMetrics): Rect | null {
    let best: Rect | null = null;
    for (const sp of Object.values(m.splits)) if (!best || sp.rect.w * sp.rect.h > best.w * best.h) best = sp.rect;
    return best;
  }

  /** 枝・ブロックの深さ（入れ子の数）。四角が包まれている数で数える */
  function splitDepths(m: PosterMetrics): Map<string, number> {
    const out = new Map<string, number>();
    const sp = Object.entries(m.splits);
    const contains = (a: Rect, b: Rect) => a.x <= b.x + 0.5 && a.y <= b.y + 0.5 && a.x + a.w >= b.x + b.w - 0.5 && a.y + a.h >= b.y + b.h - 0.5;
    for (const [id, s] of sp) out.set(`s:${id}`, sp.filter(([o, x]) => o !== id && contains(x.rect, s.rect) && !(contains(s.rect, x.rect) && o > id)).length);
    for (const [id, r] of Object.entries(m.blocks) as [BlockId, Rect][]) out.set(`b:${id}`, sp.filter(([, x]) => contains(x.rect, r)).length);
    return out;
  }

  function ghostRect(g: Extract<Gesture, { k: 'block' }>, p: Pt, k: number): Rect {
    const pp = toPoster(p.x, p.y);
    // つかんだ点がポインターの下に残るように、つかんだ点を中心に縮める
    const gx = g.grab.x - g.rect.x;
    const gy = g.grab.y - g.rect.y;
    return { x: pp.x - gx * k, y: pp.y - gy * k, w: g.rect.w * k, h: g.rect.h * k };
  }

  function liftK(g: Extract<Gesture, { k: 'block' }>): number {
    const t = Math.min(1, (performance.now() - g.t0) / 180);
    const e = 1 - Math.pow(1 - t, 3);
    return 1 + (g.kTarget - 1) * e;
  }

  function blockMove(g: Extract<Gesture, { k: 'block' }>, p: Pt) {
    if (layoutKey() !== g.layoutKey) {
      cancel();
      return;
    }
    if (g.zv !== view.peek()) {
      // ドラッグ中に拡大・移動した: 当たりを作りなおす
      const m0 = metrics.peek();
      if (m0) {
        const z0 = buildZones(g.drops, m0);
        g.zones = z0.zones;
        g.bars = z0.bars;
      }
      g.zv = view.peek();
    }
    const k = liftK(g);
    const gr = ghostRect(g, p, k);
    applyGhost(g, gr, k);
    const m = metrics.peek();
    // ほかのブロックのまんなか（ふちから 22% より内側）の上なら「入れ替え」。ふち・すき間は今までどおり「そこに入れる」
    let swapB: BlockId | null = null;
    if (m && g.swaps.size) {
      const pp = toPoster(p.x, p.y);
      for (const [id, r] of Object.entries(m.blocks) as [BlockId, Rect][]) {
        if (!r || id === g.block || !g.swaps.has(id)) continue;
        const ix = r.w * 0.22;
        const iy = Math.min(r.h * 0.22, 260);
        if (pp.x > r.x + ix && pp.x < r.x + r.w - ix && pp.y > r.y + iy && pp.y < r.y + r.h - iy) {
          swapB = id;
          break;
        }
      }
    }
    g.swapWith = swapB;
    const z = swapB ? null : pickZone(g.zones, p.x, p.y, g.zoneKey);
    g.zoneKey = z ? z.key : null;
    const drop = z ? g.drops.find((d) => d.key === z.key) ?? null : null;
    let preview: BlockDragView['preview'] = null;
    if (swapB && m) preview = previewRects(g.swaps.get(swapB)!, env(), m.blocks) as Partial<Record<BlockId, Rect>>;
    else if (drop && m) preview = previewRects(drop.tree, env(), m.blocks) as Partial<Record<BlockId, Rect>>;
    const bar = z ? g.bars.get(z.key) ?? null : null;
    // まわりの、ほかに置ける場所（うすく光らせる）
    const near: { d: number; seg: Seg; key: string }[] = [];
    const seen = new Set<string>();
    for (const zz of g.zones) {
      if (z && zz.key === z.key) continue;
      const d = distToSeg(p.x, p.y, zz.hit);
      if (d > 170) continue;
      const seg = g.bars.get(zz.key);
      if (!seg) continue;
      const k = `${Math.round(seg.x1 / 3)},${Math.round(seg.y1 / 3)},${Math.round(seg.x2 / 3)},${Math.round(seg.y2 / 3)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      near.push({ d, seg, key: zz.key });
    }
    near.sort((x, y) => x.d - y.d);
    const next: BlockDragView = {
      block: g.block,
      ghost: sToScreen(gr),
      zone: z && bar ? { key: z.key, bar } : null,
      near: near.slice(0, 10).map((n) => ({ key: n.key, bar: n.seg })),
      preview,
      refused: !z && !swapB,
      swap: swapB && m?.blocks[swapB] ? { block: swapB, rect: sToScreen(m.blocks[swapB]!) } : null,
    };
    blockDrag.value = next;
    if (k !== g.kTarget) schedule();
  }

  function applyGhost(g: Extract<Gesture, { k: 'block' }>, gr: Rect, k: number) {
    const blockEl = posterEl()?.querySelector(`[data-block="${g.block}"]`) as HTMLElement | null;
    if (!blockEl) return;
    const dx = gr.x - g.rect.x;
    const dy = gr.y - g.rect.y;
    const s = view.peek().s;
    const sh = (n: number) => `${(n / (s * k)).toFixed(1)}px`;
    const frame: Keyframe = {
      transformOrigin: '0 0',
      transform: `translate(${dx}px, ${dy}px) scale(${k})`,
      zIndex: '50',
      opacity: '0.97',
      boxShadow: `0 ${sh(2)} ${sh(3)} rgba(40,30,20,0.18), 0 ${sh(14)} ${sh(34)} ${sh(-6)} rgba(40,30,20,0.32)`,
    };
    if (g.bg) frame.backgroundColor = g.bg;
    try {
      if (!g.anim) {
        g.anim = blockEl.animate([frame, frame], { duration: 1, fill: 'forwards' });
        g.anim.pause();
        g.anim.currentTime = 1;
      } else {
        (g.anim.effect as KeyframeEffect).setKeyframes([frame, frame]);
      }
    } catch {
      /* WAAPI が無い: ゴーストは輪郭だけ */
    }
  }

  function endBlock(g: Extract<Gesture, { k: 'block' }>, commit: boolean) {
    gesture = { k: 'none' };
    const swapTree = commit && g.swapWith ? g.swaps.get(g.swapWith) ?? null : null;
    const drop = swapTree ? { tree: swapTree } : commit && g.zoneKey ? g.drops.find((d) => d.key === g.zoneKey) ?? null : null;
    const p = pointers.get(g.pid);
    const k = liftK(g);
    const last = blockDrag.peek()?.ghost;
    blockDrag.value = null;
    const v = view.peek();
    const gr: Rect | null = last ? { x: (last.x - v.tx) / v.s, y: (last.y - v.ty) / v.s, w: last.w / v.s, h: last.h / v.s } : p ? ghostRect(g, p, k) : null;
    if (drop && layoutKey() === g.layoutKey) {
      flipFrom = gr ? { block: g.block, rect: gr, k: gr.w / g.rect.w } : null;
      const anim = g.anim;
      // 新しい形が描かれた直後（FLIP）にゴーストを外す。描かれなかったときの保険に、少し後でも外す
      pendingGhost = anim;
      store().setLayout(drop.tree);
      setTimeout(() => {
        if (pendingGhost === anim) {
          pendingGhost = null;
          anim?.cancel();
        }
      }, 120);
    } else {
      // もとの場所へもどる
      const anim = g.anim;
      if (anim) {
        const blockEl = posterEl()?.querySelector(`[data-block="${g.block}"]`) as HTMLElement | null;
        anim.cancel();
        if (blockEl && gr && !motionReduced(el)) {
          const dx = gr.x - g.rect.x;
          const dy = gr.y - g.rect.y;
          const kk = gr.w / g.rect.w;
          try {
            blockEl.animate(
              [
                { transformOrigin: '0 0', transform: `translate(${dx}px, ${dy}px) scale(${kk})`, zIndex: '50' },
                { transformOrigin: '0 0', transform: 'none', zIndex: '50' },
              ],
              { duration: FLIP_MS, easing: springEasing() },
            );
          } catch {
            /* なくてよい */
          }
        }
      }
    }
    give('layout');
    setCursor('');
  }
  let pendingGhost: Animation | null = null;

  // ───── 境目 ─────
  function startDivider(g: Extract<Gesture, { k: 'press' }>, split: string, gap: number) {
    if (g.timer) clearTimeout(g.timer);
    if (!take('layout')) {
      const owner = store().lockOwner('layout');
      busySay(owner, '並べ替え中', { x: g.x0, y: g.y0 });
      gesture = { k: 'none' };
      return;
    }
    hover.value = null;
    ownDivider = true;
    const startTree = store().design.peek().layout;
    gesture = { k: 'divider', pid: g.pid, split, gap, startTree, x0: toPoster(g.x0, g.y0).x, last: null, layoutKey: JSON.stringify(startTree) };
    divider.value = { split, gap, atLimit: false };
    setCursor('col-resize');
    const pt = pointers.get(g.pid);
    if (pt) dividerMove(gesture as Extract<Gesture, { k: 'divider' }>, pt);
  }

  function dividerMove(g: Extract<Gesture, { k: 'divider' }>, p: Pt) {
    const cur = layoutKey();
    const expect = g.last ? JSON.stringify(g.last) : g.layoutKey;
    if (cur !== expect) {
      // ほかの人の書きこみが割りこんだ（ロックの取り合いに負けた など）
      cancel();
      return;
    }
    const dx = toPoster(p.x, p.y).x - g.x0;
    const r = moveDivider(g.startTree, g.split, g.gap, dx, env());
    if (!r) return;
    const dv = divider.peek();
    if (!dv || dv.atLimit !== r.atLimit) divider.value = { split: g.split, gap: g.gap, atLimit: r.atLimit };
    const key = JSON.stringify(r.tree);
    if (g.last && JSON.stringify(g.last) === key) return;
    if (!g.last && key === g.layoutKey) return;
    g.last = r.tree;
    store().setLayout(r.tree, { transient: true });
  }

  function endDivider(g: Extract<Gesture, { k: 'divider' }>, commit: boolean) {
    gesture = { k: 'none' };
    divider.value = null;
    if (commit && g.last) store().setLayout(g.last);
    else if (g.last) store().setLayout(g.startTree);
    give('layout');
    // 自分の境目の動きでは FLIP しない（描きなおしが終わるまで待つ）
    setTimeout(() => {
      ownDivider = false;
    }, 60);
    setCursor('');
  }

  // ───── ブロックの大きさ（角を引く） ─────
  function startSize(g: Extract<Gesture, { k: 'press' }>, block: BlockId) {
    if (g.timer) clearTimeout(g.timer);
    const m = metrics.peek();
    const r = m?.blocks[block];
    if (!m || !r) {
      gesture = { k: 'none' };
      return;
    }
    if (!take('layout')) {
      busySay(store().lockOwner('layout'), '並べ替え中', { x: g.x0, y: g.y0 });
      gesture = { k: 'none' };
      return;
    }
    const d = store().design.peek();
    hover.value = null;
    touchBlock.value = block;
    select(null);
    if (block === 'kekka') {
      // 図は幅で大きさが決まる: となりとの境目を動かす（右があれば右、無ければ左）。となりが無ければ図の上限の倍率
      const e = edgesOf(block);
      const side = e.right ? { ...e.right, sign: 1 as const } : e.left ? { ...e.left, sign: -1 as const } : null;
      const s0 = d.figure.maxScale;
      gesture = {
        k: 'size',
        pid: g.pid,
        block,
        rect: r,
        grab: toPoster(g.x0, g.y0),
        s0,
        last: s0,
        fig: side ? { split: side.split, gap: side.gap, sign: side.sign, startTree: d.layout, last: null, grew: 0, raised: false } : null,
      };
      if (side) ownDivider = true;
    } else {
      const s0 = d.blockScale?.[block] ?? 1;
      gesture = { k: 'size', pid: g.pid, block, rect: r, grab: toPoster(g.x0, g.y0), s0, last: s0, fig: null };
    }
    sizing.value = { block, text: sizeText(block), atLimit: null };
    setCursor('nwse-resize');
    const pt = pointers.get(g.pid);
    if (pt) sizeMove(gesture as Extract<Gesture, { k: 'size' }>, pt);
  }

  function sizeMove(g: Extract<Gesture, { k: 'size' }>, p: Pt) {
    const pp = toPoster(p.x, p.y);
    const dx = pp.x - g.grab.x;
    const dy = pp.y - g.grab.y;
    const r = g.rect;
    if (g.block === 'kekka') {
      // 図はたて横の比が決まっているので、下へ引いた分も「幅を広げる」に直す（大きいほうの動きを使う）
      const byY = r.h > 0 ? (dy * r.w) / r.h : 0;
      const grow = Math.abs(dx) >= Math.abs(byY) ? dx : byY;
      if (g.fig) {
        const f = g.fig;
        // 上限の倍率で止まっている図を広げはじめた: 先に上限を外す（外さないと、幅だけ広がって図が大きくならない）
        if (grow > 0 && !f.raised && g.s0 < FIGURE_SCALE.max && g.s0 <= (metrics.peek()?.figureScale ?? 0) + 0.005) {
          f.raised = true;
          store().setFigureMaxScale(FIGURE_SCALE.max);
        }
        const res = moveDivider(f.startTree, f.split, f.gap, f.sign * grow, env());
        if (!res) return;
        f.grew = grow;
        const key = JSON.stringify(res.tree);
        if (!(f.last && JSON.stringify(f.last) === key)) {
          f.last = res.tree;
          store().setLayout(res.tree, { transient: true });
        }
        sizing.value = { block: g.block, text: figText(), atLimit: res.atLimit ? (grow > 0 ? 'max' : 'min') : null };
        return;
      }
      // 横いっぱいの図: 上限の倍率だけを変える。見えている大きさから動かし、幅で止まる所を「これ以上大きくできません」にする
      const cap = Math.min(FIGURE_SCALE.max, figCap());
      const from = Math.min(g.s0, metrics.peek()?.figureScale || g.s0);
      if (g.from === undefined) g.from = from;
      const want = g.from * (1 + grow / Math.max(1, r.w));
      const ms = Math.max(FIGURE_SCALE.min, Math.round(want * 20) / 20);
      g.last = ms >= cap - 0.005 ? (g.s0 >= cap - 0.005 ? g.s0 : Math.min(FIGURE_SCALE.max, Math.ceil(cap * 20 - 0.1) / 20)) : ms;
      sizing.value = { block: g.block, text: `図${Math.round(Math.min(ms, cap) * 100)}%`, atLimit: want > cap + 0.01 ? 'max' : want < FIGURE_SCALE.min - 0.01 ? 'min' : null };
      return;
    }
    // 文字のブロック: 文字が大きくなると、ブロックはおよそ同じ比で下へのびる。下へ引いた量（高さの比）を主に使う
    const f = 1 + (r.h > 0 ? dy / r.h : 0) + 0.5 * (r.w > 0 ? dx / r.w : 0);
    const lo = minBlockScale();
    const want = g.s0 * f;
    const sc = Math.min(BLOCK_SCALE.max, Math.max(lo, snapBs(want)));
    const atLimit = want < lo - 0.02 ? 'min' : want > BLOCK_SCALE.max + 0.02 ? 'max' : null;
    if (sc !== g.last) {
      g.last = sc;
      store().setBlockScale(g.block, sc, { transient: true });
    }
    const cur = sizing.peek();
    const text = sizeText(g.block, sc);
    if (!cur || cur.text !== text || cur.atLimit !== atLimit) sizing.value = { block: g.block, text, atLimit };
  }

  function endSize(g: Extract<Gesture, { k: 'size' }>, commit: boolean) {
    gesture = { k: 'none' };
    sizing.value = null;
    const st = store();
    if (g.block === 'kekka') {
      const f = g.fig;
      if (f) {
        if (commit && f.last) {
          st.setLayout(f.last);
          // 広げても、図の上限の倍率で止まっていたら、上限を上げる（「角を引いたのに大きくならない」を避ける）
          if (f.grew > 0 && st.design.peek().figure.maxScale < FIGURE_SCALE.max) st.setFigureMaxScale(FIGURE_SCALE.max);
        } else {
          if (f.last) st.setLayout(f.startTree);
          if (f.raised) st.setFigureMaxScale(g.s0);
        }
        setTimeout(() => {
          ownDivider = false;
        }, 60);
      } else if (commit && Math.abs(g.last - g.s0) > 1e-6) {
        st.setFigureMaxScale(g.last);
      }
    } else {
      // 離したら transient なしで 1 回（取り消したときは、始めの値にもどす。同じ値なら履歴は増えない）
      st.setBlockScale(g.block, commit ? g.last : g.s0, { label: blockName(g.block) });
    }
    give('layout');
    setCursor('');
  }

  /**
   * 図を 1 段（5%）大きく・小さくする。図の大きさは「ブロックの幅」と「上限の倍率」の小さいほうで決まる。
   * 上限だけを動かすと、幅で止まっているときに、押しても何も変わらない。いま見えている大きさから動かす。
   */
  function stepFigure(dir: 1 | -1) {
    const st = store();
    const d = st.design.peek();
    const m = metrics.peek();
    const now = m?.figureScale ?? 0;
    const r = m?.blocks.kekka;
    if (!m || !r || !(now > 0)) return;
    const want = now + dir * 0.05;
    const cannot = dir > 0 ? '図はこれ以上大きくできません' : '図はこれ以上小さくできません';
    if (dir > 0 && now >= FIGURE_SCALE.max - 1e-3) {
      say({ text: cannot, tone: 'warn' });
      return;
    }
    // 上限で止まっている（幅にはまだ余りがある。自動調整のあとなど）: 上限を上げる
    if (dir > 0 && d.figure.maxScale <= now + 0.005 && figCap() > now + 0.012) {
      st.setFigureMaxScale(Math.min(FIGURE_SCALE.max, Math.round(want * 20) / 20));
      return;
    }
    // となりとの境目を動かして、図の幅を変える（角をドラッグするのと同じ）
    const e = edgesOf('kekka');
    const side = e.right ? { ...e.right, sign: 1 } : e.left ? { ...e.left, sign: -1 } : null;
    const res = side ? moveDivider(d.layout, side.split, side.gap, side.sign * r.w * (want / now - 1), env()) : null;
    if (!res || Math.abs(res.delta) < r.w * 0.003) {
      // 幅では変えられない（横いっぱいの図など）: 小さくするときは、上限を下げる
      const next = Math.round(want * 20) / 20;
      if (dir < 0 && next >= FIGURE_SCALE.min - 1e-6) st.setFigureMaxScale(next);
      else say({ text: cannot, tone: 'warn' });
      return;
    }
    if (!take('layout')) {
      busySay(store().lockOwner('layout'), '並べ替え中');
      return;
    }
    st.setLayout(res.tree);
    // 幅を広げても、上限の倍率で止まったままにならないように
    if (dir > 0 && d.figure.maxScale < want - 1e-3) st.setFigureMaxScale(Math.min(FIGURE_SCALE.max, Math.ceil(want * 20 - 1e-6) / 20));
    give('layout');
  }

  /** 選んだブロックの大きさを 1 段（5%）変える（道具の帯の −/＋ と、キーボードの + -） */
  function stepBlockScale(b: BlockId, dir: 1 | -1) {
    const st = store();
    if (!editable.peek()) return;
    const owner = layoutOwner.peek();
    if (owner) {
      busySay(owner, '並べ替え中');
      return;
    }
    if (b === 'kekka') {
      stepFigure(dir);
      return;
    }
    const cur = st.design.peek().blockScale?.[b] ?? 1;
    const lo = minBlockScale();
    const next = Math.min(BLOCK_SCALE.max, Math.max(lo, snapBs(cur + dir * BLOCK_SCALE.step)));
    if (Math.abs(next - cur) < 1e-6) {
      say({ text: dir > 0 ? 'これ以上大きくできません' : 'これ以上小さくすると読みにくくなります', tone: 'warn' });
      return;
    }
    st.setBlockScale(b, next, { label: blockName(b) });
  }

  // ───── 絵 ─────
  function startSticker(g: Extract<Gesture, { k: 'press' }>, sid: string, handle: Corner | 'rotate' | 'body') {
    if (g.timer) clearTimeout(g.timer);
    const s = store().design.peek().stickers[sid];
    if (!s) {
      gesture = { k: 'none' };
      return;
    }
    if (!take(sid)) {
      const owner = store().lockOwner(sid);
      busySay(owner, '移動中', { x: g.x0, y: g.y0 });
      gesture = { k: 'none' };
      return;
    }
    finishNudge();
    const mode = handle === 'body' ? 'move' : handle === 'rotate' ? 'rotate' : 'resize';
    if (mode === 'move') store().raiseSticker(sid);
    const box = boxOf(s);
    gesture = {
      k: 'sticker',
      pid: g.pid,
      sid,
      mode,
      corner: handle !== 'body' && handle !== 'rotate' ? handle : null,
      start: box,
      startSticker: { ...s },
      grab: toPoster(g.x0, g.y0),
      aspect: aspectOf(s.assetId),
    };
    lifted.value = { sid, box, mode };
    hover.value = null;
    const pt = pointers.get(g.pid);
    if (pt) stickerMove(gesture as Extract<Gesture, { k: 'sticker' }>, pt);
  }

  let shiftKey = false;
  let altKey = false;

  function stickerMove(g: Extract<Gesture, { k: 'sticker' }>, p: Pt) {
    const cur = store().design.peek().stickers[g.sid];
    if (!cur) {
      cancel();
      return;
    }
    const pp = toPoster(p.x, p.y);
    let box: Box;
    if (g.mode === 'move') box = { ...g.start, cx: g.start.cx + pp.x - g.grab.x, cy: g.start.cy + pp.y - g.grab.y };
    else if (g.mode === 'resize' && g.corner) box = resizeBox(g.start, g.corner, pp.x, pp.y, altKey);
    else box = rotateBox(g.start, g.start.rot, g.grab, pp, shiftKey);
    const sz = sheet.peek();
    box = keepOnSheet(box, sz.w, sz.h);
    lifted.value = { sid: g.sid, box, mode: g.mode };
    store().updateSticker(g.sid, boxToSticker(box, g.startSticker.anchor, metrics.peek()?.blocks ?? {}), { transient: true });
  }

  function endSticker(g: Extract<Gesture, { k: 'sticker' }>, commit: boolean) {
    gesture = { k: 'none' };
    const l = lifted.peek();
    const st = store();
    const blocks = metrics.peek()?.blocks ?? {};
    batch(() => {
      if (st.design.peek().stickers[g.sid]) {
        if (commit && l) {
          const anchor = g.mode === 'move' ? anchorFor(l.box.cx, l.box.cy, blocks) : g.startSticker.anchor;
          st.updateSticker(g.sid, boxToSticker(l.box, anchor, blocks));
        } else {
          const s0 = g.startSticker;
          st.updateSticker(g.sid, { anchor: s0.anchor, x: s0.x, y: s0.y, w: s0.w, rot: s0.rot });
        }
      }
      lifted.value = null;
    });
    give(g.sid);
    setCursor('');
  }

  function select(sid: string | null) {
    if (selected.peek() === sid) return;
    if (selected.peek() && nudging) finishNudge();
    selected.value = sid;
    lastSelectedProp = sid;
    props().onSelect?.(sid);
  }

  function nudge(dx: number, dy: number) {
    const sid = selected.peek();
    if (!sid) return;
    const s = store().design.peek().stickers[sid];
    if (!s) return;
    if (!nudging || nudging.sid !== sid) {
      if (!take(sid)) {
        const owner = store().lockOwner(sid);
        busySay(owner, '移動中');
        return;
      }
      nudging = { sid, anchor: s.anchor };
    }
    const sz = sheet.peek();
    const box = keepOnSheet({ ...boxOf(s), cx: boxOf(s).cx + dx, cy: boxOf(s).cy + dy }, sz.w, sz.h);
    store().updateSticker(sid, boxToSticker(box, s.anchor, metrics.peek()?.blocks ?? {}), { transient: true });
    if (nudgeTimer) clearTimeout(nudgeTimer);
    nudgeTimer = setTimeout(finishNudge, 450);
  }

  function finishNudge() {
    if (nudgeTimer) clearTimeout(nudgeTimer);
    nudgeTimer = null;
    const n = nudging;
    nudging = null;
    if (!n) return;
    const s = store().design.peek().stickers[n.sid];
    if (s) {
      const blocks = metrics.peek()?.blocks ?? {};
      const b = boxOf(s);
      store().updateSticker(n.sid, boxToSticker(b, anchorFor(b.cx, b.cy, blocks), blocks));
    }
    give(n.sid);
  }

  function removeSelected() {
    const sid = selected.peek();
    if (!sid) return;
    const st = store();
    const s = st.design.peek().stickers[sid];
    if (!s) return;
    const owner = st.lockOwner(sid);
    if (owner) {
      busySay(owner, '移動中');
      return;
    }
    if (nudging?.sid === sid) {
      if (nudgeTimer) clearTimeout(nudgeTimer);
      nudgeTimer = null;
      nudging = null;
    }
    const box = boxOf(s);
    const at = view.peek();
    held.delete(sid);
    st.removeSticker(sid);
    select(null);
    const back = { assetId: s.assetId, anchor: s.anchor, x: s.x, y: s.y, w: s.w, rot: s.rot, layer: s.layer };
    say(
      {
        // 外した所に出す（下のまんなかは、左下のお知らせとぶつかる）
        x: at.tx + box.cx * at.s,
        y: at.ty + box.cy * at.s,
        text: st.assets.peek().find((a) => a.id === s.assetId)?.reqId?.startsWith('stamp:') ? 'スタンプを外しました' : 'イラストを外しました',
        action: {
          label: '元に戻す',
          run: () => {
            notice.value = null;
            if (store().design.peek().stickers[sid]) return;
            // 履歴のいちばん上がこの「削除」なら、上の〔元に戻す〕と同じ 1 回にする（二重に戻して、消した絵がよみがえらないように）
            if (store().newestIsSticker(sid) && undoMine(store())) {
              select(sid);
              return;
            }
            const id = store().addSticker(back);
            notice.value = null;
            if (id) select(id);
          },
        },
      },
      6000,
    );
  }

  function toggleLayer() {
    const sid = selected.peek();
    if (!sid) return;
    const s = store().design.peek().stickers[sid];
    if (!s) return;
    if (!take(sid)) {
      const owner = store().lockOwner(sid);
      busySay(owner, '移動中');
      return;
    }
    store().updateSticker(sid, { layer: s.layer === 'front' ? 'back' : 'front' });
    give(sid);
  }

  // ───── つまむ（2 本指） ─────
  function startPinch() {
    const ids = [...pointers.keys()].slice(0, 2);
    const a = pointers.get(ids[0])!;
    const b = pointers.get(ids[1])!;
    gesture = { k: 'pinch', a: ids[0], b: ids[1], d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), v0: view.peek(), c0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    panning.value = true;
  }

  function pinchMove(g: Extract<Gesture, { k: 'pinch' }>) {
    const a = pointers.get(g.a);
    const b = pointers.get(g.b);
    if (!a || !b) return;
    const d = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
    const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const zoomable = distanceScale(distanceSig.peek()) === null;
    const lim = scaleLimits(vp.peek(), sheet.peek());
    const s = zoomable ? Math.min(lim.max, Math.max(lim.min, (g.v0.s * d) / g.d0)) : g.v0.s;
    // 始めたときに指のまんなかにあった点が、いまの指のまんなかに来る
    const px = (g.c0.x - g.v0.tx) / g.v0.s;
    const py = (g.c0.y - g.v0.ty) / g.v0.s;
    setView({ s, tx: c.x - px * s, ty: c.y - py * s }, { user: true });
  }

  // ───── 終わらせる ─────
  /** いまの操作を取り消す（もとにもどす） */
  function cancel() {
    const g = gesture;
    switch (g.k) {
      case 'press':
        if (g.timer) clearTimeout(g.timer);
        gesture = { k: 'none' };
        break;
      case 'block':
        endBlock(g, false);
        break;
      case 'divider':
        endDivider(g, false);
        break;
      case 'sticker':
        endSticker(g, false);
        break;
      case 'size':
        endSize(g, false);
        break;
      default:
        gesture = { k: 'none' };
    }
    panning.value = false;
    setCursor('');
  }

  function finish(pid: number, lx: number, ly: number, type: string) {
    const g = gesture;
    if (g.k === 'pinch') {
      if (g.a === pid || g.b === pid) {
        gesture = { k: 'none' };
        panning.value = false;
      }
      return;
    }
    if (!('pid' in g) || g.pid !== pid) return;
    switch (g.k) {
      case 'press': {
        if (g.timer) clearTimeout(g.timer);
        gesture = { k: 'none' };
        tap(g, lx, ly, type);
        break;
      }
      case 'pan':
        gesture = { k: 'none' };
        break;
      case 'block':
        endBlock(g, true);
        break;
      case 'divider':
        endDivider(g, true);
        break;
      case 'sticker':
        endSticker(g, true);
        break;
      case 'size':
        endSize(g, true);
        break;
      default:
        break;
    }
    panning.value = false;
    setCursor('');
  }

  /** 動かさずに離した */
  function tap(g: Extract<Gesture, { k: 'press' }>, lx: number, ly: number, type: string) {
    const w = g.what;
    const t = tool.peek();
    if (w.kind === 'pick') {
      touchBlock.value = null;
      select(null);
      pick(lx + rect.left, ly + rect.top);
      return;
    }
    if (isFree(t)) {
      if (w.kind === 'block' || w.kind === 'grip' || w.kind === 'corner') {
        // クリック（引かない）= ブロックを選ぶ。スタイルのときは、その部分も選ぶ
        touchBlock.value = w.block;
        picSlot.value = w.kind === 'block' ? picAt(w.block, lx, ly) : null;
        select(null);
        if (w.kind === 'block' && w.pick) pick(lx + rect.left, ly + rect.top);
        return;
      }
      if (w.kind === 'empty') {
        touchBlock.value = null;
        select(null);
      }
      if (w.kind === 'sticker') touchBlock.value = null;
      return;
    }
    if (t === 'layout') {
      touchBlock.value = type === 'touch' && (w.kind === 'block' || w.kind === 'grip') ? w.block : null;
      return;
    }
    if (t === 'stickers' && w.kind === 'empty') select(null);
  }

  /** 決まった場所に入っているイラストの四角（ポスター座標）。同じブロックの中だけ */
  function picRect(block: BlockId, slot: SlotId): Rect | null {
    if (!renderDesign.peek().slots[slot]) return null;
    const e = posterEl()?.querySelector(`[data-block="${block}"] [data-slot="${slot}"]`);
    const r = e ? clientRectToPoster(e.getBoundingClientRect()) : null;
    return r && r.w > 1 && r.h > 1 ? r : null;
  }
  /** その点（舞台の中の px）にある、決まった場所のイラスト。協力者のマークは文字の中の小さな印なので、対象にしない */
  function picAt(block: BlockId, lx: number, ly: number): { slot: SlotId; block: BlockId; rect: Rect } | null {
    refreshRect();
    const p = toPoster(lx, ly);
    for (const slot of ['hero', 'group', 'place:self', 'place:screen', 'place:beyond'] as const) {
      const r = picRect(block, slot);
      if (r && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return { slot, block, rect: r };
    }
    return null;
  }
  function clearSelection() {
    if (gesture.k !== 'none') return;
    select(null);
    touchBlock.value = null;
    picSlot.value = null;
  }

  function pick(clientX: number, clientY: number) {
    const e = partElementAt(clientX, clientY);
    const picked = e ? pickedFrom(e) : null;
    keyPart.value = null;
    props().onPickPart?.(picked);
  }

  function releaseAll() {
    for (const id of [...held]) give(id);
  }

  // ───── DOM の出来事 ─────
  function onPointerDown(e: PointerEvent) {
    if (destroyed || !el) return;
    if ((e.target as Element | null)?.closest?.('[data-ed-ui]')) return;
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
    refreshRect();
    // 動いている途中に押した: そこで止める（指で止めた所に止まる）
    stopGlide();
    if (moving) putView(view.peek());
    pointerInside = true;
    const l = local(e.clientX, e.clientY);
    pointers.set(e.pointerId, { x: l.x, y: l.y, type: e.pointerType });
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* なくてよい */
    }
    // ポインターで来たフォーカスには、舞台のまわりの輪を出さない（キーボードで来たときだけ）
    el.dataset.pf = '1';
    try {
      if (document.activeElement !== el) el.focus({ preventScroll: true });
    } catch {
      /* なくてよい */
    }
    e.preventDefault();
    if (pointers.size >= 2) {
      if (gesture.k !== 'pinch' && pointers.size === 2) {
        cancel();
        startPinch();
      }
      return;
    }
    if (gesture.k !== 'none') return;
    hoverPt = { x: l.x, y: l.y, type: e.pointerType };
    if (e.button === 1 || spaceHeld.peek()) {
      gesture = { k: 'pan', pid: e.pointerId, x0: l.x, y0: l.y, v0: view.peek() };
      panning.value = true;
      setCursor('grabbing');
      return;
    }
    const what = pressTarget(l.x, l.y, e.pointerType);
    if (what.kind === 'sticker') {
      const owner = store().lockOwner(what.sid);
      if (owner) {
        busySay(owner, '移動中', { x: l.x, y: l.y });
        gesture = { k: 'press', pid: e.pointerId, type: e.pointerType, x0: l.x, y0: l.y, what: { kind: 'blocked' }, timer: null, armed: false };
        return;
      }
      select(what.sid);
      touchBlock.value = null;
    }
    if ((what.kind === 'block' || what.kind === 'grip' || what.kind === 'divider' || what.kind === 'corner') && layoutOwner.peek()) {
      const owner = layoutOwner.peek()!;
      busySay(owner, '並べ替え中', { x: l.x, y: l.y });
      gesture = { k: 'press', pid: e.pointerId, type: e.pointerType, x0: l.x, y0: l.y, what: { kind: 'blocked' }, timer: null, armed: false };
      return;
    }
    const g: Extract<Gesture, { k: 'press' }> = { k: 'press', pid: e.pointerId, type: e.pointerType, x0: l.x, y0: l.y, what, timer: null, armed: false };
    if (what.kind === 'block' && e.pointerType === 'touch') {
      g.timer = setTimeout(() => {
        g.timer = null;
        if (gesture === g) startBlock(g, what.block);
      }, LONG_PRESS_MS);
    }
    gesture = g;
  }

  function onPointerMove(e: PointerEvent) {
    if (destroyed) return;
    const l = local(e.clientX, e.clientY);
    const p = pointers.get(e.pointerId);
    if (p) {
      p.x = l.x;
      p.y = l.y;
    }
    shiftKey = e.shiftKey;
    altKey = e.altKey;
    if (e.pointerType !== 'touch' || p) {
      hoverPt = { x: l.x, y: l.y, type: e.pointerType };
      pointerInside = true;
    }
    schedule();
  }

  function onPointerUp(e: PointerEvent) {
    if (destroyed) return;
    const l = local(e.clientX, e.clientY);
    const p = pointers.get(e.pointerId);
    if (p) {
      p.x = l.x;
      p.y = l.y;
    }
    shiftKey = e.shiftKey;
    altKey = e.altKey;
    // 最後の位置を反映してから終える
    if (gesture.k !== 'none' && 'pid' in gesture && gesture.pid === e.pointerId && gesture.k !== 'press') frame();
    finish(e.pointerId, l.x, l.y, e.pointerType);
    pointers.delete(e.pointerId);
    try {
      el?.releasePointerCapture(e.pointerId);
    } catch {
      /* なくてよい */
    }
    if (e.pointerType === 'touch' && pointers.size === 0) {
      hoverPt = null;
      hideCursor();
    }
    schedule();
  }

  function onPointerCancel(e: PointerEvent) {
    if (destroyed) return;
    const g = gesture;
    const mine = (g.k !== 'none' && 'pid' in g && g.pid === e.pointerId) || (g.k === 'pinch' && (g.a === e.pointerId || g.b === e.pointerId));
    pointers.delete(e.pointerId);
    if (mine) cancel();
    if (e.pointerType === 'touch' && pointers.size === 0) hideCursor();
  }

  function onLeave(e: PointerEvent) {
    if (e.pointerType === 'touch') return;
    if (pointers.has(e.pointerId)) return;
    pointerInside = false;
    hoverPt = null;
    hover.value = null;
    partHover.value = null;
    hideCursor();
  }

  function onEnter(e: PointerEvent) {
    refreshRect();
    if (e.pointerType !== 'touch') pointerInside = true;
  }

  function hideCursor() {
    if (cursorShown) {
      store().hideCursor();
      cursorShown = false;
    }
  }

  // ───── Safari のトラックパッドのつまみ（gesturestart / gesturechange / gestureend。ほかのブラウザは出さない）
  // 止めないと、Safari はページ全体を拡大する。舞台の拡大にして、ctrl + ホイールと同じくポインターの下を中心にする。
  // 同じつまみで ctrl + ホイールも来るブラウザがあっても二重に拡大しないよう、つまみの間と終わってすぐは
  // ctrl + ホイールの拡大を無視する。指でのつまみ（iPad: 指の pointer で拡大する）のときは、こちらでは拡大しない。
  type TrackpadGesture = Event & { scale?: number; clientX?: number; clientY?: number };
  const PINCH_QUIET_MS = 200;
  let pinching = false;
  let pinchScale = 1;
  let pinchEndedAt = -Infinity;
  function gestureAt(e: TrackpadGesture): Pt {
    if (typeof e.clientX === 'number' && typeof e.clientY === 'number' && Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
      return local(e.clientX, e.clientY);
    }
    const size = vp.peek();
    return { x: size.w / 2, y: size.h / 2 };
  }
  function onGestureStart(e: Event) {
    if (destroyed) return;
    e.preventDefault();
    refreshRect();
    pinching = true;
    const s = (e as TrackpadGesture).scale;
    pinchScale = typeof s === 'number' && Number.isFinite(s) && s > 0 ? s : 1;
  }
  function onGestureChange(e: Event) {
    if (destroyed) return;
    e.preventDefault();
    const s = (e as TrackpadGesture).scale;
    if (typeof s !== 'number' || !Number.isFinite(s) || s <= 0) return;
    if (!pinching) {
      pinching = true;
      pinchScale = 1;
    }
    const f = Math.min(2, Math.max(0.5, s / pinchScale));
    pinchScale = s;
    // 指でつまんでいる（pointer の拡大が動いている）ときは、そちらにまかせる
    for (const p of pointers.values()) if (p.type === 'touch') return;
    if (f === 1) return;
    zoomBy(f, gestureAt(e as TrackpadGesture));
  }
  function onGestureEnd(e: Event) {
    if (destroyed) return;
    e.preventDefault();
    pinching = false;
    pinchScale = 1;
    pinchEndedAt = nowMs();
  }

  function onWheel(e: WheelEvent) {
    if (destroyed) return;
    e.preventDefault();
    // 動いているあいだは、舞台の位置を読み直さない（読むたびに、ブラウザが配置を計算し直す）
    if (!moving) refreshRect();
    const l = local(e.clientX, e.clientY);
    const size = vp.peek();
    // マウスの 1 刻みか、トラックパッドか。続いているあいだは、始めの見分けのまま（速い指の動きをマウスと取りちがえない）
    const at = nowMs();
    if (at - wheelAt > 200) notch = isNotchWheel(e);
    wheelAt = at;
    if (e.ctrlKey || e.metaKey) {
      // つまみ（gesture*）で拡大している途中・直後: 同じつまみの ctrl + ホイールで二重に拡大しない
      if (pinching || nowMs() - pinchEndedAt < PINCH_QUIET_MS) return;
      if (distanceScale(distanceSig.peek()) !== null) return;
      const d = wheelPx(e.deltaY, e.deltaMode, size.h);
      if (notch) {
        glide = null;
        chaseZ += Math.log(wheelZoomFactor(d));
        zoomPt = l;
        kickView();
      } else zoomBy(pinchZoomFactor(d), l);
      return;
    }
    let dx = wheelPx(e.deltaX, e.deltaMode, size.w);
    let dy = wheelPx(e.deltaY, e.deltaMode, size.h);
    if (e.shiftKey && dx === 0) {
      dx = dy;
      dy = 0;
    }
    glide = null;
    if (notch) {
      chaseX += dx;
      chaseY += dy;
    } else {
      wheelX += dx;
      wheelY += dy;
    }
    kickView();
  }
  let notch = false;
  let wheelAt = -Infinity;

  /** 動かしている途中に見え方が変わったら、そこを新しい起点にする */
  function rebasePan() {
    const g = gesture;
    if (g.k !== 'pan') return;
    const p = pointers.get(g.pid);
    if (!p) return;
    g.v0 = view.peek();
    g.x0 = p.x;
    g.y0 = p.y;
  }

  function onDblClick(e: MouseEvent) {
    if ((e.target as Element | null)?.closest?.('[data-ed-ui]')) return;
    refreshRect();
    const l = local(e.clientX, e.clientY);
    const t = tool.peek();
    const pp = toPoster(l.x, l.y);
    const sz = sheet.peek();
    const onSheet = pp.x >= 0 && pp.y >= 0 && pp.x <= sz.w && pp.y <= sz.h;
    let empty = true;
    if (isFree(t) && editable.peek()) empty = !blockAt(pp) && !dividerAt(l.x, l.y, false) && !stickerHit(l.x, l.y, false);
    else if (t === 'layout' && editable.peek()) empty = !blockAt(pp) && !dividerAt(l.x, l.y, false);
    else if (t === 'stickers' && editable.peek()) empty = !stickerHit(l.x, l.y, false);
    else if (t === 'style') empty = !onSheet;
    if (empty) fit(true);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (destroyed || !el) return;
    if (e.defaultPrevented || isTextField(e.target)) return;
    const focused = document.activeElement === el;
    const active = focused || pointerInside || gesture.k !== 'none';
    if (e.key === 'Escape') {
      if (gesture.k !== 'none') {
        cancel();
        e.preventDefault();
        return;
      }
      if (!focused) return;
      if (selected.peek()) select(null);
      if (touchBlock.peek()) touchBlock.value = null;
      if (keyPart.peek()) {
        keyPart.value = null;
        measurePartType(pickedSig.peek());
      }
      return;
    }
    if (!active) return;
    if (e.key === ' ' && !e.repeat && pointerInside && !focused) {
      // ボタンにフォーカスがあるときの空白は、ボタンのもの
      const ae = document.activeElement as HTMLElement | null;
      if (ae && ae !== document.body && (ae.tagName === 'BUTTON' || ae.getAttribute('role') === 'button')) return;
    }
    if (e.key === ' ') {
      if (!spaceHeld.peek()) {
        spaceHeld.value = true;
        updateHover();
      }
      e.preventDefault();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // 選んだブロックがあるとき（舞台にフォーカス）: + - は、そのブロックの大きさ
    const sb = touchBlock.peek();
    if (focused && sb && isFree(tool.peek()) && (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_')) {
      stepBlockScale(sb, e.key === '+' || e.key === '=' ? 1 : -1);
      e.preventDefault();
      return;
    }
    if (e.key === '+' || e.key === '=') {
      zoomBy(1.25);
      e.preventDefault();
      return;
    }
    if (e.key === '-' || e.key === '_') {
      zoomBy(0.8);
      e.preventDefault();
      return;
    }
    if (e.key === '0') {
      fit(true);
      e.preventDefault();
      return;
    }
    if (!focused) return;
    const t = tool.peek();
    if (stickersOn(t) && editable.peek() && selected.peek()) {
      const step = Math.max(1, Math.round(1 / view.peek().s)) * (e.shiftKey ? 10 : 1);
      const dirs: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      const d = dirs[e.key];
      if (d) {
        nudge(d[0] * step, d[1] * step);
        e.preventDefault();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        removeSelected();
        e.preventDefault();
        return;
      }
    }
    if (t === 'style') {
      if (e.key === 'Tab') {
        const types = partTypesPresent();
        if (types.length === 0) return;
        const cur = keyPart.peek();
        const i = cur ? types.indexOf(cur) : -1;
        const ni = e.shiftKey ? i - 1 : i + 1;
        if (cur !== null && (ni < 0 || ni >= types.length)) {
          // 最後まで回ったら、ふつうの Tab にもどす（閉じこめない）
          keyPart.value = null;
          measurePartType(pickedSig.peek());
          return;
        }
        const next = types[ni < 0 ? types.length - 1 : ni];
        keyPart.value = next;
        measurePartType(next);
        e.preventDefault();
        return;
      }
      if (e.key === 'Enter' && keyPart.peek()) {
        const part = keyPart.peek()!;
        const poster = posterEl();
        const target = part === 'paper' ? poster : poster?.querySelector(`[data-part="${part}"]`);
        if (target) props().onPickPart?.(pickedFrom(target));
        e.preventDefault();
      }
    }
  }

  function onKeyUp(e: KeyboardEvent) {
    if (e.key === ' ' && spaceHeld.peek()) {
      spaceHeld.value = false;
      updateHover();
    }
    if (e.key === 'Shift' || e.key === 'Alt') {
      shiftKey = e.shiftKey;
      altKey = e.altKey;
      if (gesture.k === 'sticker') schedule();
    }
  }
  function onKeyMod(e: KeyboardEvent) {
    if (e.key === 'Shift' || e.key === 'Alt') {
      shiftKey = e.shiftKey;
      altKey = e.altKey;
      if (gesture.k === 'sticker') schedule();
    }
  }

  function onBlur() {
    spaceHeld.value = false;
    if (gesture.k !== 'none') cancel();
    for (const id of [...pointers.keys()]) pointers.delete(id);
  }
  function onVisibility() {
    if (document.visibilityState === 'hidden') onBlur();
  }

  // ───── 素材のドロップ ─────
  function dropAsset(assetId: string, clientX: number, clientY: number): string | null {
    if (destroyed || !el || !editable.peek()) return null;
    refreshRect();
    const l = local(clientX, clientY);
    const size = vp.peek();
    if (l.x < 0 || l.y < 0 || l.x > size.w || l.y > size.h) return null;
    const meta = store().assets.peek().find((a) => a.id === assetId);
    if (!meta) return null;
    const sz = sheet.peek();
    const aspect = safeAspect(meta.w > 0 && meta.h > 0 ? meta.w / meta.h : 1);
    const w = defaultStickerW(sz.w, sz.h, aspect);
    const p = toPoster(l.x, l.y);
    const box = keepOnSheet({ cx: p.x, cy: p.y, w, h: w / aspect, rot: 0 }, sz.w, sz.h);
    const blocks = metrics.peek()?.blocks ?? {};
    const anchor = anchorFor(box.cx, box.cy, blocks);
    const s = boxToSticker(box, anchor, blocks);
    const id = store().addSticker({ assetId, anchor: s.anchor, x: s.x, y: s.y, w: s.w, rot: 0 });
    if (id) {
      if (stickersOn(tool.peek())) {
        select(id);
        touchBlock.value = null;
      }
    } else if (Object.keys(store().design.peek().stickers).length >= 60) {
      say({ text: 'イラストは60個までです', tone: 'warn' });
    }
    return id;
  }

  function updateDropGhost(d: { assetId: string; clientX: number; clientY: number } | null) {
    {
      // 引いているあいだ: 空いている場所の上なら、その場所を光らせる
      const sl = d && el && editable.peek() ? slotAtLocal(d.clientX - rect.left, d.clientY - rect.top) : null;
      if (dragSlot.peek() !== sl) dragSlot.value = sl;
    }
    if (!d || !el || !editable.peek()) {
      if (dropGhost.peek()) dropGhost.value = null;
      return;
    }
    const l = local(d.clientX, d.clientY);
    const size = vp.peek();
    if (l.x < 0 || l.y < 0 || l.x > size.w || l.y > size.h) {
      if (dropGhost.peek()) dropGhost.value = null;
      return;
    }
    const meta = store().assets.peek().find((a) => a.id === d.assetId);
    const sz = sheet.peek();
    const aspect = safeAspect(meta && meta.w > 0 && meta.h > 0 ? meta.w / meta.h : 1);
    // スタンプは、置かれる大きさのまま見せる（離した瞬間に縮まないように）
    const w = (dropWidth(store(), d.assetId) ?? defaultStickerW(sz.w, sz.h, aspect)) * view.peek().s;
    // 絵の置き場の上: その場所に入る大きさで、場所のまんなかに見せる（見本が場所をかくさない・入った形が分かる）
    const over = dragSlot.peek();
    const at = over ? slotTargets.peek().find((t) => t.slot === over)?.rect : null;
    if (at) {
      const v = view.peek();
      const k = Math.min(Math.max(20, at.w * v.s) / aspect, Math.max(20, at.h * v.s));
      dropGhost.value = { x: v.tx + (at.x + at.w / 2) * v.s, y: v.ty + (at.y + at.h / 2) * v.s, w: k * aspect, h: k, src: meta ? store().assetSrc(meta.id).peek() ?? meta.thumb : null };
      return;
    }
    dropGhost.value = { x: l.x, y: l.y, w, h: w / aspect, src: meta ? store().assetSrc(meta.id).peek() ?? meta.thumb : null };
  }

  // ───── FLIP（ならび方が変わったら、ブロックがすべって動く） ─────
  let springCache = '';
  function springEasing(): string {
    if (springCache) return springCache;
    let v = '';
    try {
      if (el) v = getComputedStyle(el).getPropertyValue('--ui-spring').trim();
    } catch {
      v = '';
    }
    springCache = v || 'cubic-bezier(0.2, 0.8, 0.2, 1)';
    return springCache;
  }

  function offsetRect(node: HTMLElement, root: HTMLElement): Rect {
    let x = 0;
    let y = 0;
    let cur: HTMLElement | null = node;
    while (cur && cur !== root) {
      x += cur.offsetLeft;
      y += cur.offsetTop;
      const parent = cur.offsetParent as HTMLElement | null;
      if (!parent || !root.contains(parent)) break;
      cur = parent;
    }
    return { x, y, w: node.offsetWidth, h: node.offsetHeight };
  }

  /** PosterLayer が、新しい形を描いた直後（描く前のフレームの中）に呼ぶ */
  function flip(animate: boolean) {
    const root = posterEl();
    if (!root) return;
    const els = Array.from(root.querySelectorAll<HTMLElement>('[data-block]'));
    const next: Partial<Record<BlockId, Rect>> = {};
    for (const b of els) next[b.getAttribute('data-block') as BlockId] = offsetRect(b, root);
    const from = flipFrom;
    flipFrom = null;
    const ghost = pendingGhost;
    pendingGhost = null;
    const prev = lastRects;
    lastRects = next;
    const reduce = motionReduced(el);
    const go = animate && !reduce && !ownDivider;
    // 読む（走っている動きのいまの位置） → 止める → 動かす、の順
    const plans: { node: HTMLElement; dx: number; dy: number; k: number }[] = [];
    if (go) {
      for (const node of els) {
        const id = node.getAttribute('data-block') as BlockId;
        const n = next[id];
        const isFrom = from && from.block === id;
        const p = isFrom ? from!.rect : prev[id];
        if (!n || !p) continue;
        let dx = p.x - n.x;
        let dy = p.y - n.y;
        const old = flips.get(node);
        if (old && !isFrom && old.playState === 'running') {
          const m = new DOMMatrixReadOnly(getComputedStyle(node).transform === 'none' ? undefined : getComputedStyle(node).transform);
          dx += m.e;
          dy += m.f;
        }
        // ゴーストの見た目の幅から始める（落としたあと幅が変わっても、つながって見える）
        const k = isFrom && n.w > 0 ? from!.rect.w / n.w : 1;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && k === 1) continue;
        plans.push({ node, dx, dy, k });
      }
    }
    ghost?.cancel();
    for (const p of plans) {
      flips.get(p.node)?.cancel();
      try {
        const a = p.node.animate(
          [
            { transformOrigin: '0 0', transform: `translate(${p.dx}px, ${p.dy}px) scale(${p.k})`, zIndex: p.k !== 1 ? '50' : '1' },
            { transformOrigin: '0 0', transform: 'none', zIndex: p.k !== 1 ? '50' : '1' },
          ],
          { duration: FLIP_MS, easing: springEasing() },
        );
        flips.set(p.node, a);
        a.onfinish = () => {
          if (flips.get(p.node) === a) flips.delete(p.node);
        };
      } catch {
        /* なくてよい */
      }
    }
  }

  function onMetrics(m: PosterMetrics) {
    lastRects = { ...lastRects, ...m.blocks };
    const first = metrics.peek() === null;
    metrics.value = m;
    tick.value += 1;
    props().onMetrics?.(m);
    // 最初に測れたときは、すぐ収める（はみ出しの量を入れて）
    if (first && !userMoved && gesture.k === 'none' && distanceScale(distanceSig.peek()) === null) {
      fit();
      return;
    }
    // あとは、はみ出しのぶんが変わったときだけ、落ち着いてから収めなおす（自分で動かしていなければ）。
    // いまの向きで測ったものかは、描かれているポスターの向きで見る（向きを変えた直後に届いた古い測りものを使わない）
    const drawn = world?.querySelector('.poster')?.getAttribute('data-orientation');
    autoFit.metrics(!drawn || drawn === renderDesign.peek().orientation);
  }

  // ───── つける・はずす ─────
  function attach(stage: HTMLDivElement, w: HTMLDivElement, s: HTMLDivElement) {
    el = stage;
    world = w;
    slot = s;
    destroyed = false;
    refreshRect();
    const ro = new ResizeObserver(() => {
      if (!el) return;
      refreshRect();
      const r = { w: el.clientWidth, h: el.clientHeight };
      const old = vp.peek();
      if (r.w === old.w && r.h === old.h) return;
      vp.value = r;
      if (distanceScale(distanceSig.peek()) !== null) applyDistance();
      else if (old.w === 0) fit();
      else if (!userMoved) fitLive();
      else setView(view.peek());
    });
    ro.observe(stage);
    // 台の下の道具の高さが変わったら、自分で動かしていなければ収めなおす
    const stageRoot = stage.closest('[data-ui-stage]');
    const onReserve = () => {
      if (!el || userMoved || gesture.k !== 'none' || distanceScale(distanceSig.peek()) !== null) return;
      // 大きさについていっている途中なら、そのまま続ける
      if (following) fitLive();
      else fit();
    };
    stageRoot?.addEventListener('ui-stage-reserve', onReserve);
    const opts: AddEventListenerOptions = { passive: false };
    stage.addEventListener('pointerdown', onPointerDown, opts);
    stage.addEventListener('pointermove', onPointerMove);
    stage.addEventListener('pointerup', onPointerUp);
    stage.addEventListener('pointercancel', onPointerCancel);
    stage.addEventListener('lostpointercapture', onPointerCancel);
    stage.addEventListener('pointerleave', onLeave);
    stage.addEventListener('pointerenter', onEnter);
    stage.addEventListener('wheel', onWheel, opts);
    stage.addEventListener('gesturestart', onGestureStart, opts);
    stage.addEventListener('gesturechange', onGestureChange, opts);
    stage.addEventListener('gestureend', onGestureEnd, opts);
    stage.addEventListener('dblclick', onDblClick);
    const onStageBlur = () => {
      delete stage.dataset.pf;
    };
    stage.addEventListener('blur', onStageBlur);
    const noCtx = (e: Event) => {
      if (gesture.k !== 'none') e.preventDefault();
    };
    stage.addEventListener('contextmenu', noCtx);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keydown', onKeyMod, true);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('scroll', refreshRect, true);
    window.addEventListener('resize', refreshRect);
    document.addEventListener('visibilitychange', onVisibility);

    // 見え方を DOM に（再描画しないで書く）
    const stopView = effect(() => {
      void view.value;
      void sheet.value;
      untracked(paintView);
    });
    // 向きが変わったら収めなおす
    let lastOrient = renderDesign.peek().orientation;
    const stopOrient = effect(() => {
      const o = renderDesign.value.orientation;
      if (o !== lastOrient) {
        lastOrient = o;
        if (distanceScale(distanceSig.peek()) !== null) applyDistance();
        // 新しい向きの測りものが来てから収める（来なければ少し待って収める）
        else autoFit.orientationChanged();
      }
    });
    // 距離
    let lastDist = distanceSig.peek();
    const stopDist = effect(() => {
      const d = distanceSig.value;
      if (d !== lastDist) {
        lastDist = d;
        applyDistance();
      }
    });
    // ほかの人にロックを取られた・ためしが始まった・鍵がかかった → いまの操作をやめる
    const stopLock = effect(() => {
      const locks = store().locks.value;
      const ed = editable.value;
      const g = gesture;
      if (g.k === 'block' || g.k === 'divider' || g.k === 'size') {
        const l = locks.layout;
        if (!ed || (l && l.uid !== store().uid)) cancel();
      } else if (g.k === 'sticker') {
        const l = locks[g.sid];
        if (!ed || (l && l.uid !== store().uid)) cancel();
      }
    });
    // ほかの人がならび・幅・大きさを変えている: どのブロックを、何で（ロックは uid しか持たないので、変わった所と、その人のカーソルから読む）
    let prevDesign = store().design.peek();
    const stopOthers = effect(() => {
      const d = store().design.value;
      const owner = layoutOwner.value;
      const before = prevDesign;
      prevDesign = d;
      if (!owner) {
        if (others.peek()) others.value = null;
        return;
      }
      const cur = others.peek();
      const blockNearCursor = (): BlockId | null => {
        const c = store().cursors.peek()[owner];
        const m = metrics.peek();
        if (!c || !m) return null;
        const inside = blockAt({ x: c.x, y: c.y });
        if (inside) return inside;
        // 角やふちをつかんでいると、カーソルはブロックの少し外にある: いちばん近いブロック
        let best: BlockId | null = null;
        let bd = Infinity;
        for (const [id, r] of Object.entries(m.blocks) as [BlockId, Rect][]) {
          if (!r) continue;
          const dx = Math.max(r.x - c.x, 0, c.x - (r.x + r.w));
          const dy = Math.max(r.y - c.y, 0, c.y - (r.y + r.h));
          const dd = Math.hypot(dx, dy);
          if (dd < bd) {
            bd = dd;
            best = id;
          }
        }
        return bd < 200 ? best : null;
      };
      let next: OtherAct | null = cur && cur.uid === owner ? cur : null;
      const bs0 = before.blockScale ?? {};
      const bs1 = d.blockScale ?? {};
      const changedBs = (Object.keys({ ...bs0, ...bs1 }) as BlockId[]).find((k) => (bs0[k] ?? 1) !== (bs1[k] ?? 1));
      if (changedBs) next = { uid: owner, block: changedBs, kind: 'size' };
      else if (before.layout !== d.layout && JSON.stringify(before.layout) !== JSON.stringify(d.layout)) {
        const same = shapeKey(before.layout) === shapeKey(d.layout);
        const b = (same ? blockNearCursor() : null) ?? next?.block ?? blockNearCursor();
        if (b) next = { uid: owner, block: b, kind: same ? (next?.block === 'kekka' && next.kind === 'size' ? 'size' : 'width') : 'move' };
      } else if (!next) {
        const b = blockNearCursor();
        if (b) next = { uid: owner, block: b, kind: 'move' };
      }
      if (!sameJson(next, cur)) others.value = next;
    });
    // 選んでいる絵が消えたら外す
    const stopSel = effect(() => {
      const d = store().design.value;
      const sid = selected.peek();
      if (sid && !d.stickers[sid]) select(null);
    });
    // 道具が変わったら、選択と指さしを外す
    let lastTool = tool.peek();
    const stopTool = effect(() => {
      const t = tool.value;
      if (t === lastTool) return;
      lastTool = t;
      if (gesture.k !== 'none') cancel();
      if (!stickersOn(t)) select(null);
      if (!blocksOn(t)) touchBlock.value = null;
      hoverBlock.value = null;
      hover.value = null;
      partHover.value = null;
      keyPart.value = null;
      finishNudge();
    });
    // 同じ種類の部分（指さした部分）を光らせる
    let measureTimer: ReturnType<typeof setTimeout> | null = null;
    const stopPicked = effect(() => {
      const part = keyPart.value ?? (tool.value === 'style' ? pickedSig.value : null);
      void metrics.value;
      if (measureTimer) clearTimeout(measureTimer);
      // ブロックがすべっている途中は測らない（終わってから）
      const run = () => {
        measureTimer = null;
        if ([...flips.values()].some((a) => a.playState === 'running')) {
          measureTimer = setTimeout(run, 120);
          return;
        }
        measurePartType(part);
      };
      measureTimer = setTimeout(run, part ? 30 : 0);
    });
    // 「できること」・絵を置ける場所: 出しているあいだ、形が変わったら測りなおす
    // 〔使い方〕を開いた・閉じた: 見え方を合わせ直す（自分で動かしていなければ）
    let wasGuide = affordSig.peek();
    const stopGuide = effect(() => {
      const on = affordSig.value;
      if (on === wasGuide) return;
      wasGuide = on;
      if (!userMoved && distanceScale(distanceSig.peek()) === null) untracked(() => fit(true));
    });
    let targetTimer: ReturnType<typeof setTimeout> | null = null;
    const stopTargets = effect(() => {
      const on = affordSig.value || slotHintSig.value || !!dragRef.value?.value;
      void metrics.value;
      void renderDesign.value;
      if (targetTimer) clearTimeout(targetTimer);
      if (!on) return;
      targetTimer = setTimeout(() => {
        targetTimer = null;
        measureTargets();
      }, 60);
    });
    // イラストの帯: 別のブロックを選んだ・外したら消す。図の大きさやスタイルが変わったら、場所を測り直す
    let picTimer: ReturnType<typeof setTimeout> | null = null;
    const stopPic = effect(() => {
      const sel = touchBlock.value;
      void metrics.value;
      void renderDesign.value;
      const cur = picSlot.peek();
      if (picTimer) clearTimeout(picTimer);
      if (!cur) return;
      if (sel !== cur.block) {
        picSlot.value = null;
        return;
      }
      picTimer = setTimeout(() => {
        const now = picSlot.peek();
        if (destroyed || !now) return;
        refreshRect();
        const r = picRect(now.block, now.slot);
        if (!r) picSlot.value = null;
        else if (!sameJson(r, now.rect)) picSlot.value = { ...now, rect: r };
      }, 80);
    });
    const stopDrag = effect(() => {
      updateDropGhost(dragRef.value?.value ?? null);
    });

    return () => {
      destroyed = true;
      // いまの操作はもどし、ロックは全部放す
      try {
        if (gesture.k !== 'none') cancel();
        finishNudge();
      } catch {
        /* つづける */
      }
      releaseAll();
      hideCursor();
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      stopGlide();
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = null;
      moving = false;
      holdRoll(false);
      dom = null;
      if (noticeTimer) clearTimeout(noticeTimer);
      if (measureTimer) clearTimeout(measureTimer);
      for (const a of flips.values()) a.cancel();
      flips.clear();
      ro.disconnect();
      stage.removeEventListener('pointerdown', onPointerDown, opts);
      stage.removeEventListener('pointermove', onPointerMove);
      stage.removeEventListener('pointerup', onPointerUp);
      stage.removeEventListener('pointercancel', onPointerCancel);
      stage.removeEventListener('lostpointercapture', onPointerCancel);
      stage.removeEventListener('pointerleave', onLeave);
      stage.removeEventListener('pointerenter', onEnter);
      stage.removeEventListener('wheel', onWheel, opts);
      stage.removeEventListener('gesturestart', onGestureStart, opts);
      stage.removeEventListener('gesturechange', onGestureChange, opts);
      stage.removeEventListener('gestureend', onGestureEnd, opts);
      stageRoot?.removeEventListener('ui-stage-reserve', onReserve);
      autoFit.destroy();
      stage.removeEventListener('dblclick', onDblClick);
      stage.removeEventListener('contextmenu', noCtx);
      stage.removeEventListener('blur', onStageBlur);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keydown', onKeyMod, true);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('scroll', refreshRect, true);
      window.removeEventListener('resize', refreshRect);
      document.removeEventListener('visibilitychange', onVisibility);
      stopView();
      stopOrient();
      stopDist();
      stopLock();
      stopSel();
      stopOthers();
      stopTool();
      stopPicked();
      stopDrag();
      stopTargets();
      stopPic();
      if (picTimer) clearTimeout(picTimer);
      stopGuide();
      if (targetTimer) clearTimeout(targetTimer);
      if (demoTimer) clearTimeout(demoTimer);
      el = null;
      world = null;
      slot = null;
    };
  }

  const handle: PosterEditorHandleX = {
    fit: () => fit(true),
    zoomBy: (f: number) => zoomBy(f),
    toPoster(clientX: number, clientY: number) {
      refreshRect();
      const l = local(clientX, clientY);
      return toPoster(l.x, l.y);
    },
    dropAsset,
    demo: (kind: 'move' | 'width' | 'size') => demoRun(kind),
    slotAt(clientX: number, clientY: number) {
      refreshRect();
      const l = local(clientX, clientY);
      return slotAtLocal(l.x, l.y);
    },
    clearSelection,
    view: () => view.peek(),
    toClient(x: number, y: number) {
      refreshRect();
      const v = view.peek();
      return { x: rect.left + v.tx + x * v.s, y: rect.top + v.ty + y * v.s };
    },
    busy: () => gesture.k === 'block' || gesture.k === 'divider' || gesture.k === 'sticker' || gesture.k === 'size',
  };

  /**
   * 見本・「できること」の札を付ける代表のブロック。大きめの文字のブロックで、幅の見本なら横にとなりがあるもの。
   * 題・図・引用文献・謝辞は選ばない（つまみが小さく見えたり、図はつまみの意味がちがうため）
   */
  function repBlock(kind: 'move' | 'width' | 'size'): BlockId | null {
    const m = metrics.peek();
    if (!m) return null;
    const skip = new Set<BlockId>(['title', 'kekka', 'refs', 'shaji']);
    const list = (Object.entries(m.blocks) as [BlockId, Rect][]).filter(([id, r]) => r && !skip.has(id)).sort((a, b) => b[1].w * b[1].h - a[1].w * a[1].h);
    // 3 つの見本と〔使い方〕で、いつも同じブロックを使う（幅の見本ができるもの = 右にとなりがあるもの）
    void kind;
    const withEdge = list.find(([id]) => edgesOf(id).right);
    if (withEdge) return withEdge[0];
    return list[0]?.[0] ?? null;
  }
  let demoTimer: ReturnType<typeof setTimeout> | null = null;
  /** 見本の動き: 手の印がブロックを 1 回動かして見せる（データは変えない。自分の画面だけ） */
  function demoRun(kind: 'move' | 'width' | 'size') {
    if (destroyed) return;
    const b = repBlock(kind);
    if (!b) return;
    const still = motionReduced(el);
    if (demoTimer) clearTimeout(demoTimer);
    demoSig.value = null;
    // 同じ見本を続けて押したときも、もう一度はじめから動かす
    requestAnimationFrame(() => {
      demoSig.value = { kind, block: b, t0: performance.now(), still };
      demoTimer = setTimeout(() => {
        demoTimer = null;
        demoSig.value = null;
      }, still ? 3200 : 2600);
    });
  }

  /** 画面 px（舞台の中）の点にある、空いている場所。小さい印は、少し広めに当てる */
  function slotAtLocal(lx: number, ly: number): SlotId | null {
    const v = view.peek();
    // 小さい印どうしは、広めの当たりが重なる: いちばん近いものにする
    let best: SlotId | null = null;
    let near = Infinity;
    for (const t of slotTargets.peek()) {
      const r = t.rect;
      const x = v.tx + r.x * v.s;
      const y = v.ty + r.y * v.s;
      const w = r.w * v.s;
      const h = r.h * v.s;
      const pad = Math.max(0, (26 - Math.min(w, h)) / 2) + 4;
      if (lx >= x - pad && lx <= x + w + pad && ly >= y - pad && ly <= y + h + pad) {
        const dist = Math.hypot(lx - x - w / 2, ly - y - h / 2);
        if (dist < near) {
          near = dist;
          best = t.slot;
        }
      }
    }
    return best;
  }
  /** 絵を引いているあいだ、ポインタの下にある空いている場所（光らせる） */
  const dragSlot = signal<SlotId | null>(null);

  /** 空いている「絵を置ける場所」と、見出しの札の場所を測る（ポスター座標。描かれた DOM から） */
  function measureTargets() {
    const poster = posterEl();
    if (!poster || !el) return;
    refreshRect();
    const d = renderDesign.peek();
    const out: { slot: SlotId; rect: Rect; tight?: boolean; snug?: boolean; filled?: boolean }[] = [];
    const R = (e: Element) => clientRectToPoster(e.getBoundingClientRect());
    try {
      if (!d.slots.group) {
        const lines = poster.querySelector('[data-block="title"] .p-ident-lines');
        if (lines) {
          const r = R(lines);
          const h = Math.max(60, Math.min(r.h, 160));
          out.push({ slot: 'group', rect: { x: r.x - h * 1.15 - 16, y: r.y + (r.h - h) / 2, w: h * 1.15, h } });
        }
      }
      if (!d.slots.hero) {
        // タイトルの横の大きい絵: 題字の箱の右はしに、高さいっぱいの四角（置くと、題字はその左で折り返す）
        const head = poster.querySelector('[data-block="title"] .p-title-head');
        if (head) {
          const r = R(head);
          // 小見出しの文字にかぶらないように、題字の高さまで
          const h1 = head.querySelector('.p-h1');
          if (h1) r.h = Math.min(r.h, R(h1).y + R(h1).h - r.y);
          const side = Math.min(r.h, r.w * 0.3);
          // グループのマークの枠と重なるなら、その分だけ左へ
          const g = out.find((t) => t.slot === 'group')?.rect;
          const over = g && g.y < r.y + r.h ? Math.max(0, r.x + r.w + 24 - g.x) : 0;
          out.push({ slot: 'hero', rect: { x: r.x + r.w - side - (over < side ? over : 0), y: r.y + (r.h - side) / 2, w: side, h: side } });
        }
      }
      for (const id of ['self', 'screen', 'beyond'] as const) {
        const slot = `place:${id}` as SlotId;
        if (d.slots[slot]) continue;
        // 場面の図は、空いている絵の置き場をそのまま知らせている
        const spot = poster.querySelector(`[data-slot-empty="${slot}"]`);
        if (spot) {
          out.push({ slot, rect: R(spot) });
          continue;
        }
        const place = poster.querySelector(`.p-place[data-place="${id}"]`);
        if (!place) continue;
        const pr = R(place);
        let bottom = pr.y;
        for (const c of Array.from(place.children)) {
          const cr = R(c);
          if (cr.h > 0) bottom = Math.max(bottom, cr.y + cr.h);
        }
        const room = pr.y + pr.h - bottom - 12;
        const w = Math.min(pr.w * 0.8, Math.max(80, room));
        const h = room >= 70 ? Math.min(room, w) : Math.min(pr.h * 0.5, w);
        const y = room >= 70 ? bottom + 8 : pr.y + pr.h - h;
        out.push({ slot, rect: { x: pr.x + (pr.w - w) / 2, y, w, h }, tight: room < 50 });
      }
      for (const k of ['A', 'B', 'C'] as const) {
        const slot = `participant:${k}` as SlotId;
        if (d.slots[slot]) continue;
        // 図の中の印を先に（大きく見える）。無ければ文章の中の最初の印
        // 場面の図では、印は言葉のあとの小さい「（だれ）」の中にしか無いので、協力者の一覧（方法）の印を使う
        const row = poster.querySelector('.p-fig[data-form="scene"]') ? poster.querySelector(`.p-key[data-p="${k}"] .p-mk`) : null;
        const mk = row ?? poster.querySelector(`[data-block="kekka"] .p-mk[data-p="${k}"]`) ?? poster.querySelector(`.p-mk[data-p="${k}"]`);
        if (!mk) continue;
        const r = R(mk);
        if (r.w < 1) continue;
        const pad = row ? 4 : Math.max(10, r.w * 0.35);
        out.push({ ...(row ? { snug: true } : {}), slot, rect: { x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 }, tight: true });
      }
      // イラストが入っている場所: 引いてきたイラストを重ねると、入れ替わる（スタンプは、上に重ねて置くものなので入れ替えない）
      const drag = dragRef.peek()?.peek();
      if (drag && dropWidth(store(), drag.assetId) === null) {
        for (const slot of ['hero', 'group', 'place:self', 'place:screen', 'place:beyond'] as const) {
          const e = d.slots[slot] ? poster.querySelector(`[data-slot="${slot}"]`) : null;
          const r = e ? R(e) : null;
          if (r && r.w > 1 && r.h > 1) out.push({ slot, rect: r, filled: true });
        }
      }
    } catch {
      /* 測れないときは出さない */
    }
    if (!sameJson(out, slotTargets.peek())) slotTargets.value = out;
    // 見出しの札: 代表のブロックとは別のブロックの見出し
    const rep = repBlock('move');
    let hd: Rect | null = null;
    const heads = Array.from(poster.querySelectorAll('[data-block] [data-part="heading"]'));
    const pickHead = heads.find((h) => h.closest('[data-block]')?.getAttribute('data-block') !== rep && !h.closest('[data-block="title"]')) ?? heads[0];
    if (pickHead) hd = R(pickHead);
    if (!sameJson(hd, headingTarget.peek())) headingTarget.value = hd;
  }

  let lastSelectedProp: string | null | undefined = undefined;
  /** 描くたびに呼ぶ（props を signal に移す） */
  function sync(p: PosterEditorProps) {
    batch(() => {
      if (toolSig.peek() !== p.tool) toolSig.value = p.tool;
      const d = p.distance ?? 'fit';
      if (distanceSig.peek() !== d) distanceSig.value = d;
      const pk = p.pickedPart ?? null;
      if (pickedSig.peek() !== pk) pickedSig.value = pk;
      if (previewRef.peek() !== p.preview) previewRef.value = p.preview;
      if (packRef.peek() !== p.pack) packRef.value = p.pack;
      if (dragRef.peek() !== p.dragAsset) dragRef.value = p.dragAsset;
      if (affordSig.peek() !== !!p.affordances) affordSig.value = !!p.affordances;
      if (slotHintSig.peek() !== !!p.slotHints) slotHintSig.value = !!p.slotHints;
      // 外から選んだ絵（レーンの「ポスターに置く」など）。undefined なら舞台が自分で決める
      // 前に受けとった値から変わったときだけ従う（古い props で、舞台が自分で選んだ絵を外さないように）
      if (p.selected !== undefined && p.selected !== lastSelectedProp) {
        lastSelectedProp = p.selected;
        const want = p.selected && store().design.peek().stickers[p.selected] ? p.selected : null;
        if (selected.peek() !== want) {
          if (nudging) finishNudge();
          selected.value = want;
        }
      }
    });
  }

  return {
    // signals（描く側が読む）
    vp,
    view,
    /** 重ねている印を描く見え方（動いているあいだは view に遅れる。marksCaughtUp と組で使う） */
    shown,
    shownPack,
    marksCaughtUp,
    metrics,
    hover,
    blockDrag,
    divider,
    lifted,
    selected,
    touchBlock,
    picSlot,
    hoverBlock,
    sizing,
    others,
    demo: demoSig,
    affordances: affordSig,
    slotHints: slotHintSig,
    slotTargets,
    headingTarget,
    stageReserve,
    dragSlot,
    dragging: computed(() => !!dragRef.value?.value),
    repBlock,
    notice,
    partHover,
    partTypeRects,
    keyPart,
    dropGhost,
    spaceHeld,
    panning,
    renderDesign,
    sheet,
    tool,
    editable,
    canEdit,
    previewOn,
    layoutOwner,
    distance: distanceSig as ReadonlySignal<PosterEditorProps['distance']>,
    picked: pickedSig as ReadonlySignal<PosterPart | null>,
    // 操作
    attach,
    sync,
    handle,
    onMetrics,
    flip,
    boxOf,
    aspectOf,
    removeSelected,
    toggleLayer,
    memberOf,
    gripCenter,
    blockName,
    whoName,
    placeName,
    sceneNow,
    tagRect,
    cornerPt,
    edgesOf,
    sizeText,
    stepBlockScale,
    isFree,
    overflowCm: (m: PosterMetrics | null) => (m && m.overflowY > 0 ? Math.round(m.overflowY * PX_CM * 10) / 10 : 0),
  };
}

export type Controller = ReturnType<typeof createController>;

/** 回す取っ手の位置（上のふちのまんなかから、画面で 28px 外） */
export function rotateHandle(b: Box, v: View): { x: number; y: number } {
  const top = { x: b.cx + Math.sin((b.rot * Math.PI) / 180) * (b.h / 2), y: b.cy - Math.cos((b.rot * Math.PI) / 180) * (b.h / 2) };
  const off = 28;
  return {
    x: v.tx + top.x * v.s + Math.sin((b.rot * Math.PI) / 180) * off,
    y: v.ty + top.y * v.s - Math.cos((b.rot * Math.PI) / 180) * off,
  };
}

function cornerCursor(c: Corner, rot: number): string {
  // 角の向き（回転をふくめて）に近い矢印
  const base = c === 'nw' || c === 'se' ? 45 : 135;
  const a = (((base + rot) % 180) + 180) % 180;
  if (a < 22.5 || a >= 157.5) return 'ew-resize';
  if (a < 67.5) return 'nwse-resize';
  if (a < 112.5) return 'ns-resize';
  return 'nesw-resize';
}
