/**
 * 素材（絵・写真・見本の絵）。
 *
 * 1つの素材を3つの大きさで持つ:
 *   thumb  … 一覧用。長辺 240px まで。assets/{id}.thumb に入れる（40KB まで）
 *   screen … 画面のポスター用。長辺 1000px まで。assetData/{id}（350KB まで）
 *   orig   … 印刷用。長辺 2400px まで。assetOrig/{id}（3MB まで）。書き出すときだけ読む
 *
 * 透明の背景が要るので PNG か WebP（アルファつき）。JPEG は使わない。
 * maxBytes は data URL の文字数で数える（データベースに入るのは、その文字列だから）。
 */

export type AssetKind = 'drawing' | 'request' | 'upload';

export const ASSET_LIMITS = {
  thumb: { maxSide: 240, maxBytes: 40_000 },
  screen: { maxSide: 1000, maxBytes: 350_000 },
  orig: { maxSide: 2400, maxBytes: 3_000_000 },
  /** 部屋に置ける素材の数 */
  maxAssets: 80,
} as const;

export interface AssetMeta {
  id: string;
  /** drawing = 紙にかいた絵を撮ったもの、request = ことばでたのんで出てきた絵、upload = 画像ファイル */
  kind: AssetKind;
  /** 名前（12字以内）。「まぐろ」「のれん」など */
  label: string;
  /** 入れた人の uid（たのんだ絵は、たのんだ人） */
  by: string;
  at: number;
  /** screen の大きさ（px） */
  w: number;
  h: number;
  /** data:image/...;base64,... */
  thumb: string;
  /** ことばでたのんで出てきた絵は true（画面には出さない。内部の区別だけ） */
  mock: boolean;
  /**
   * 線だけの絵（切り抜きの「線の絵」で作ったもの）は true。
   * ポスターの上では、線の色をテーマの文字の色に合わせて描く（こい色の紙でも線が見える）。
   */
  lineArt?: boolean;
  /** どのたのみごとから来たか */
  reqId?: string;
}

export interface AssetData {
  mime: 'image/png' | 'image/webp';
  /** data:image/...;base64,... */
  data: string;
  w: number;
  h: number;
}

/** 写真から切り抜くときの方法 */
export type CutoutMode =
  /** 線の絵: 紙の白を透明にし、線の濃さをそのまま不透明度にする（鉛筆・ペン） */
  | 'line'
  /** 色つきの絵: ふちからつながる紙の色だけを透明にする（色えんぴつ・マーカー。中の白は残る） */
  | 'color'
  /** そのまま: 透明にしない */
  | 'none';

export interface Pt {
  x: number;
  y: number;
}

export interface CutoutOptions {
  mode: CutoutMode;
  /** 紙の4すみ（左上・右上・右下・左下、読みこんだ画像の px）。あれば、まっすぐに直す */
  corners?: [Pt, Pt, Pt, Pt];
  /** 切り取る範囲（まっすぐに直したあとの px）。なければ全体 */
  crop?: { x: number; y: number; w: number; h: number };
  /** 線の濃さ・紙のとばし方の調整 0..1（0.5 が標準） */
  strength?: number;
  /** 線の色を1色にそろえる（#rrggbb）。line のときだけ。なければ元の色のまま */
  inkColor?: string;
  /** 余白を自動で切りつめる（標準は true） */
  trim?: boolean;
}

export interface CutoutResult {
  thumb: string;
  screen: AssetData;
  orig: AssetData;
}

/** 読みこんだ画像（向きを直し、長辺 4000px までに縮めたもの。印刷で絵がぼけないよう、できるだけ大きく持つ） */
export interface LoadedImage {
  w: number;
  h: number;
  /** 画素（RGBA） */
  data: ImageData;
}

/** 切り抜きの道具（src/cutout が実装する。DOM を持たない純粋な処理 + canvas） */
export interface CutoutApi {
  /** 写真・画像ファイルを読みこむ。読めなければ例外（message は日本語のやさしいことば） */
  load(file: Blob): Promise<LoadedImage>;
  /** 紙の4すみを探す。見つからなければ null */
  detectPaper(img: LoadedImage): [Pt, Pt, Pt, Pt] | null;
  /** 線の絵か、色つきの絵かを見分ける */
  suggestMode(img: LoadedImage): CutoutMode;
  /** たしかめ用に、長辺 maxSide（標準 640）で切り抜いた結果を返す。速いこと */
  preview(img: LoadedImage, options: CutoutOptions, maxSide?: number): Promise<ImageData>;
  /** 3つの大きさを作る。何も残らなかった（全部が透明）ときは例外 */
  process(img: LoadedImage, options: CutoutOptions): Promise<CutoutResult>;
  /** 透明つきの画像（たのんで出てきた絵など）から、3つの大きさを作る */
  fromImage(file: Blob): Promise<CutoutResult>;
}
