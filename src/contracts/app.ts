/**
 * 画面どうしが分け合うもの（AppContext）。src/app の入口が 1 つ作り、パネルはこれだけを受け取る。
 * パネルは、store を直接さわってよい（読む・操作を呼ぶ）。画面をまたぐ状態は、ここに置く。
 */
import type { ReadonlySignal, Signal } from '@preact/signals';
import type { AiTarget, HelperHost } from './ai.ts';
import type { CutoutApi } from './assets.ts';
import type { BlockId } from './content.ts';
import type { DesignState, SlotId } from './design.ts';
import type { EditorTool, PickedPart, PosterEditorHandle, PosterMetrics, PosterPart, TextPreview, ViewDistance } from './poster.ts';
import type { MissionId } from './room.ts';
import type { PackStore, RoomLink, RoomStore } from './store.ts';

/** 手元だけで試す変更（同期しない） */
export type PreviewPatch = Partial<Pick<DesignState, 'theme' | 'titleVariant' | 'layout' | 'orientation' | 'type' | 'figure' | 'blockScale'>> & {
  /** 入力中の文（「文を直す」。自分の画面だけ） */
  texts?: readonly TextPreview[];
};

/** 「ためし中」の状態。バナーに label を出し、「みんなに当てる」で apply を呼ぶ */
export interface TryState {
  /** 何をためしているか（「ふんいき『のれん』」「題目『問いかけ』」など） */
  label: string;
  patch: PreviewPatch;
  /** みんなのポスターに当てる（store の操作を呼ぶ）。呼んだあと、ためし中は自動で終わる */
  apply: () => void;
  /**
   * ならびの前・次をためす（ふんいきの一覧・ならべ方の一覧・案の 3 つ）。あれば、ためしの帯に〔‹〕〔›〕を出す。
   * 端では、その側を省く。at は位置（「3 / 11」）。押すと、呼ばれた側が tryOut で次のものに差しかえる。
   */
  step?: { prev?: () => void; next?: () => void; at?: string };
  /** のぞき見（カードにのせているあいだだけ）。true なら帯を出さず、舞台の左上に「のぞき見中（自分だけ）：◯◯」の札だけ */
  peek?: boolean;
}

export interface Toast {
  id: string;
  text: string;
  /** 押せる一手（「もどす」など） */
  action?: { label: string; run: () => void };
  tone?: 'info' | 'good' | 'warn';
  /** 消えるまでの ms（標準 5000。0 なら自分で消すまで残る） */
  ttl?: number;
}

/** 「ことばでたのむ」が、何について言っているか（欄の中に札として出る） */
export interface AskAbout {
  part?: PosterPart;
  assetId?: string;
  card?: { reqId: string; index: number };
  /** 選んだブロック（「このブロックについて」。配置のたのみごとになる） */
  block?: BlockId;
  /** 絵を入れる場所（「Aさんのマーク」を言葉でたのむ） */
  slot?: SlotId;
  /** 札の文字（「見出し について」「この絵 について」） */
  label: string;
}

export interface AppContext {
  store: RoomStore;
  packs: PackStore;
  link: RoomLink;
  /** 招待リンク（QR に入れるもの） */
  inviteUrl: string;
  cutout: CutoutApi;
  /** 「ことばでたのむ」の処理役。進行役のブラウザでだけ動く（それ以外は null） */
  helper: HelperHost | null;

  // ── 舞台 ──
  /** 編集の舞台の操作口（画面に出るまで null） */
  editor: Signal<PosterEditorHandle | null>;
  /** いまのポスターの測りもの（まだなら null）。ためし中は、ためしているものの値 */
  metrics: ReadonlySignal<PosterMetrics | null>;
  /** いま舞台が受けている操作（パネルが決める） */
  tool: Signal<EditorTool>;
  distance: Signal<ViewDistance>;
  selectedSticker: Signal<string | null>;
  /** 指さしている部分（さわって変える） */
  pickedPart: Signal<PickedPart | null>;
  /** レーンから引っぱっている絵 */
  dragAsset: Signal<{ assetId: string; clientX: number; clientY: number } | null>;

  // ── ためす ──
  trying: ReadonlySignal<TryState | null>;
  tryOut(state: TryState): void;
  /** やめる */
  stopTrying(): void;
  /** みんなに当てる */
  applyTrying(): void;

  // ── ことばでたのむ ──
  askAbout: Signal<AskAbout | null>;
  /** たのみごとを出す（askAbout があれば添えて、消す）。出したたのみごとの id */
  ask(text: string, target: AiTarget): string;

  // ── パネルとお知らせ ──
  /** 開いているパネル。ミッションが変わると、そのパネルに切りかわる */
  panel: Signal<MissionId>;
  hostDrawer: Signal<boolean>;
  toasts: ReadonlySignal<Toast[]>;
  toast(t: Omit<Toast, 'id'>): void;
  dismissToast(id: string): void;

  // ── できること・舞台とパネルの受けわたし ──
  /** 「できること」の札を舞台に出しているか */
  abilities: Signal<boolean>;
  /** イラストのタブが開いているあいだ true（役 A が立てる・舞台へ渡す） */
  slotHints: Signal<boolean>;
  /** 舞台で「絵を置ける場所」が押された（役 A が受けて窓を開き、null に戻す） */
  slotPicked: Signal<SlotId | null>;
  /** 舞台でブロックの〔スタイル〕が押された（スタイルのタブを開く。役 S が受けて null に戻す） */
  styleBlock: Signal<BlockId | null>;
  /** 舞台の見本の動き（データは変えない。舞台がまだ無ければ何もしない） */
  demo(kind: 'move' | 'width' | 'size'): void;

  // ── 言葉でたのむ（カウンター）──
  /** カウンターの欄にカーソルを入れる（数が変わるたびに。S の AskDock が見る） */
  askFocus: Signal<number>;
  /** 札を付けて、カウンターの欄にカーソルを入れる（about が無ければ、カーソルだけ） */
  askWith(about?: AskAbout | null): void;
  /** 〔手がきを清書〕: イラストのタブを開いて、写真で入れる窓を開く（A のパネルが sketchOpen を見て開く） */
  sketchOpen: Signal<number>;
  openSketch(): void;
  /** 画風の棚を開いてほしい（数が変わるたびに、S のカウンターが見て棚を開く） */
  styleShelfOpen: Signal<number>;
  openStyleShelf(): void;
  /** 右のパネルに出すボード。null = タブの中身。'list' = これまでのリクエストだけ。{ reqId } = そのリクエスト。タブを切りかえたら null */
  board: Signal<{ reqId: string } | 'list' | null>;
}

/** ミッションのパネルの形。src/app/panels/<名前>/index.tsx が default export する */
export type PanelComponent = (props: { ctx: AppContext }) => preact.JSX.Element | null;
