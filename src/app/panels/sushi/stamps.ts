/**
 * スタンプ — 押したらすぐポスターに出る、できあいの飾り（自分で描いた SVG）。
 *
 * 描き方の決まり（そろえるため）:
 * - 升目は 24（アイコンは 24×24。下線・波線のような横長のものは、高さを低く・幅を広く。単位はそろえる）。
 * - 線は 2 種類だけ: ふつう 2、細い 1.5（ほとんど使わない）。角とはしは丸く。
 * - 色は 1 色（currentColor）。マーカーの帯だけ、同じ色をうすく（不透明度）塗る。
 * - 手描きの丸・下線・矢印のじくは、少しゆれた線にする（定規で引いた感じにしない）。
 * - ポスターに置くときは「升目 1 つ = 同じ長さ」で置くので、線の太さは、どのスタンプでもそろう。
 */

export type StampGroup = 'mark' | 'frame' | 'icon';
export type StampColor = 'accent' | 'ink' | 'white';

export interface StampDef {
  id: string;
  /** 画面に出す名前（スタンプの名前は、置いた絵の名前にもなる。12 字まで） */
  label: string;
  group: StampGroup;
  /** 升目での幅・高さ */
  w: number;
  h: number;
  /** SVG の中身（currentColor で描く。fill="none" と線の太さ 2 が既定） */
  body: string;
  /** 文字の下に置く（マーカーの帯） */
  back?: boolean;
  /**
   * うすい塗り（同じ色・不透明度 0.2）を、少しずらして重ねる形（path の d）。
   * 版がずれた印刷のような手ざわりにして、アプリのアイコンに見えないようにする
   */
  tint?: string;
}

export const STAMP_GROUPS: { id: StampGroup; label: string }[] = [
  { id: 'mark', label: '記号' },
  { id: 'frame', label: '囲み・下線' },
  { id: 'icon', label: 'アイコン' },
];

const dot = (x: number, y: number, r = 1.45) => `<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor" stroke="none"/>`;

/** 星（丸めた角の 5 つの点） */
function starPath(cx: number, cy: number, R: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (-90 + i * 36) * (Math.PI / 180);
    const rad = i % 2 === 0 ? R : r;
    pts.push(`${(cx + rad * Math.cos(a)).toFixed(2)} ${(cy + rad * Math.sin(a)).toFixed(2)}`);
  }
  return `M${pts.join(' L')}Z`;
}

export const STAMPS: StampDef[] = [
  // ───── しるし ─────
  {
    id: 'arrow',
    label: '矢印',
    group: 'mark',
    w: 32,
    h: 16,
    body: '<path d="M3 8.9C10.5 7.6 18.5 7.4 28 8"/><path d="M22.2 2.8L28.4 8L22.4 13.4"/>',
  },
  {
    id: 'arrow-curve',
    label: '曲がる矢印',
    group: 'mark',
    w: 28,
    h: 24,
    body: '<path d="M3.5 20.5C5.2 12.2 12.4 6.6 23.6 6.6"/><path d="M18.6 1.9L23.8 6.6L18.9 11.6"/>',
  },
  {
    id: 'arrow-loop',
    label: '回転矢印',
    group: 'mark',
    w: 32,
    h: 24,
    body: '<path d="M3 18.6C8.6 18.4 12.8 15.6 13.4 11.2C13.9 7.4 10.4 5.9 9.1 8.6C7.4 12.2 12.6 17.6 19.8 16.9C23.4 16.6 26.2 14.6 28.4 12.2"/><path d="M23.4 11.3L28.6 12L28 17.2"/>',
  },
  { id: 'star', label: '星', group: 'mark', w: 24, h: 24, body: `<path d="${starPath(12, 12.9, 10, 4.6)}"/>`, tint: starPath(12, 12.9, 10, 4.6) },
  {
    id: 'heart',
    label: 'ハート',
    group: 'mark',
    w: 24,
    h: 24,
    body: '<path d="M12 20.2C6 16.2 2.6 12.6 2.6 8.6C2.6 5.7 4.8 3.6 7.5 3.6C9.4 3.6 11 4.7 12 6.4C13 4.7 14.6 3.6 16.5 3.6C19.2 3.6 21.4 5.7 21.4 8.6C21.4 12.6 18 16.2 12 20.2Z"/>',
    tint: 'M12 20.2C6 16.2 2.6 12.6 2.6 8.6C2.6 5.7 4.8 3.6 7.5 3.6C9.4 3.6 11 4.7 12 6.4C13 4.7 14.6 3.6 16.5 3.6C19.2 3.6 21.4 5.7 21.4 8.6C21.4 12.6 18 16.2 12 20.2Z',
  },
  { id: 'check', label: 'チェック', group: 'mark', w: 24, h: 24, body: '<path d="M3.8 12.9C5.9 14.6 7.7 16.4 9.4 18.6C12.4 13.4 15.9 9.1 20.6 5"/>' },
  {
    id: 'bang',
    label: 'びっくりマーク',
    group: 'mark',
    w: 24,
    h: 24,
    body: `<path d="M12 4.4L11.8 13.6"/>${dot(11.8, 18.6, 1.7)}`,
    tint: 'M4.6 13a8.6 8.6 0 1 0 17.2 0a8.6 8.6 0 1 0 -17.2 0Z',
  },
  {
    id: 'question',
    label: 'はてなマーク',
    group: 'mark',
    w: 24,
    h: 24,
    body: `<path d="M8.2 8.6C8.4 6 10 4.4 12.2 4.4C14.5 4.4 16 6 16 8C16 10.8 12.3 11.2 12.2 14"/>${dot(12.2, 18.6, 1.7)}`,
    tint: 'M4.6 13a8.6 8.6 0 1 0 17.2 0a8.6 8.6 0 1 0 -17.2 0Z',
  },
  // ───── かこむ・ひく ─────
  {
    id: 'circle',
    label: '手描きの丸',
    group: 'frame',
    w: 40,
    h: 24,
    body: '<path d="M30.4 5.2C20.6 1.8 4.6 4.4 3 11.6C1.6 18.4 11.4 21.4 20.6 21C30.6 20.6 37.6 16.6 37 11.2C36.4 5.8 28.6 3.4 19.6 3.6C15.6 3.7 12.2 2.9 9.6 1.6"/>',
  },
  {
    id: 'oval',
    label: '楕円',
    group: 'frame',
    w: 56,
    h: 16,
    body: '<ellipse cx="28" cy="8" rx="25.6" ry="6" transform="rotate(-2 28 8)"/>',
  },
  { id: 'underline', label: '下線', group: 'frame', w: 48, h: 8, body: '<path d="M2.6 5.2C12.5 3.6 28 3.3 45.4 4.3"/>' },
  {
    id: 'wave',
    label: '波線',
    group: 'frame',
    w: 48,
    h: 8,
    body: '<path d="M2.6 4.6Q5.5 1.6 8.4 4.6T14.2 4.6T20 4.6T25.8 4.6T31.6 4.6T37.4 4.6T43.2 4.6Q44.6 6.1 45.6 5.6"/>',
  },
  {
    id: 'marker',
    label: 'マーカー',
    group: 'frame',
    w: 48,
    h: 12,
    back: true,
    body: '<path d="M4.2 3.4C16 2.4 31 2.2 45.6 2.9L44.6 6.2L45 9.1C31 8.6 16.4 9 2.4 10.2L3.4 6.8Z" fill="currentColor" fill-opacity="0.38" stroke="none"/>',
  },
  { id: 'brackets', label: 'かっこ', group: 'frame', w: 32, h: 24, body: '<path d="M9.5 3H3.5V10"/><path d="M22.5 21H28.5V14"/>' },
  {
    id: 'bubble',
    label: '吹き出し',
    group: 'frame',
    w: 24,
    h: 24,
    body: '<path d="M5.4 3.8H18.6C20.6 3.8 21.6 4.9 21.6 6.8V13.6C21.6 15.5 20.6 16.6 18.6 16.6H11.2L6.4 20.6V16.6H5.4C3.4 16.6 2.4 15.5 2.4 13.6V6.8C2.4 4.9 3.4 3.8 5.4 3.8Z"/>',
    tint: 'M5.4 3.8H18.6C20.6 3.8 21.6 4.9 21.6 6.8V13.6C21.6 15.5 20.6 16.6 18.6 16.6H5.4C3.4 16.6 2.4 15.5 2.4 13.6V6.8C2.4 4.9 3.4 3.8 5.4 3.8Z',
  },
  {
    id: 'bubble-round',
    label: '丸い吹き出し',
    group: 'frame',
    w: 24,
    h: 24,
    body: '<path d="M12 3.4C17.7 3.4 21.8 6.8 21.8 10.9C21.8 15 17.7 18.4 12 18.4C10.9 18.4 9.9 18.3 8.9 18L4.2 20.6L5.5 16.3C3.5 14.9 2.2 13 2.2 10.9C2.2 6.8 6.3 3.4 12 3.4Z"/>',
    tint: 'M12 3.4C17.7 3.4 21.8 6.8 21.8 10.9C21.8 15 17.7 18.4 12 18.4C10.9 18.4 9.9 18.3 8.9 18L4.2 20.6L5.5 16.3C3.5 14.9 2.2 13 2.2 10.9C2.2 6.8 6.3 3.4 12 3.4Z',
  },
  // ───── アイコン ─────
  { id: 'phone', label: 'スマホ', group: 'icon', w: 24, h: 24, body: '<rect x="6.4" y="2.6" width="11.2" height="18.8" rx="2.6"/><path d="M10.6 18.2H13.4"/>', tint: 'M9 2.6H15C16.4 2.6 17.6 3.8 17.6 5.2V18.8C17.6 20.2 16.4 21.4 15 21.4H9C7.6 21.4 6.4 20.2 6.4 18.8V5.2C6.4 3.8 7.6 2.6 9 2.6Z' },
  {
    id: 'camera',
    label: 'カメラ',
    group: 'icon',
    w: 24,
    h: 24,
    body: '<path d="M4.6 7.4H7.6L9.2 4.8H14.8L16.4 7.4H19.4C20.6 7.4 21.5 8.3 21.5 9.5V17.4C21.5 18.6 20.6 19.5 19.4 19.5H4.6C3.4 19.5 2.5 18.6 2.5 17.4V9.5C2.5 8.3 3.4 7.4 4.6 7.4Z"/><circle cx="12" cy="13.3" r="3.5"/>',
    tint: 'M4.6 7.4H7.6L9.2 4.8H14.8L16.4 7.4H19.4C20.6 7.4 21.5 8.3 21.5 9.5V17.4C21.5 18.6 20.6 19.5 19.4 19.5H4.6C3.4 19.5 2.5 18.6 2.5 17.4V9.5C2.5 8.3 3.4 7.4 4.6 7.4Z',
  },
  {
    id: 'key',
    label: '鍵',
    group: 'icon',
    w: 24,
    h: 24,
    body: '<circle cx="7.6" cy="16.4" r="4.2"/><path d="M10.6 13.4L20.2 3.8"/><path d="M16.6 7.4L19.2 10"/><path d="M14 10L16 12"/>',
    tint: 'M3.3999999999999995 16.4a4.2 4.2 0 1 0 8.4 0a4.2 4.2 0 1 0 -8.4 0Z',
  },
  {
    id: 'eye',
    label: '目',
    group: 'icon',
    w: 24,
    h: 24,
    body: '<path d="M2.2 12C4.6 7.6 8 5.4 12 5.4C16 5.4 19.4 7.6 21.8 12C19.4 16.4 16 18.6 12 18.6C8 18.6 4.6 16.4 2.2 12Z"/><circle cx="12" cy="12" r="3"/>',
    tint: 'M2.2 12C4.6 7.6 8 5.4 12 5.4C16 5.4 19.4 7.6 21.8 12C19.4 16.4 16 18.6 12 18.6C8 18.6 4.6 16.4 2.2 12Z',
  },
  { id: 'person', label: '人', group: 'icon', w: 24, h: 24, body: '<circle cx="12" cy="7.6" r="3.8"/><path d="M4.8 20.8C4.8 16.6 8 13.6 12 13.6C16 13.6 19.2 16.6 19.2 20.8"/>', tint: 'M8.2 7.6a3.8 3.8 0 1 0 7.6 0a3.8 3.8 0 1 0 -7.6 0ZM4.8 20.8C4.8 16.6 8 13.6 12 13.6C16 13.6 19.2 16.6 19.2 20.8Z' },
  {
    id: 'people',
    label: 'グループ',
    group: 'icon',
    w: 24,
    h: 24,
    body: '<circle cx="9" cy="8.2" r="3.4"/><path d="M2.6 20.4C2.6 16.6 5.4 14 9 14C12.6 14 15.4 16.6 15.4 20.4"/><path d="M15.6 4.9C17.3 5.1 18.6 6.5 18.6 8.2C18.6 9.9 17.3 11.3 15.6 11.5"/><path d="M17.6 14.3C19.9 15 21.4 17.2 21.4 20.4"/>',
    tint: 'M5.6 8.2a3.4 3.4 0 1 0 6.8 0a3.4 3.4 0 1 0 -6.8 0ZM2.6 20.4C2.6 16.6 5.4 14 9 14C12.6 14 15.4 16.6 15.4 20.4Z',
  },
  { id: 'clock', label: '時計', group: 'icon', w: 24, h: 24, body: '<circle cx="12" cy="12" r="9.4"/><path d="M12 6.8V12L15.4 14.2"/>', tint: 'M2.5999999999999996 12a9.4 9.4 0 1 0 18.8 0a9.4 9.4 0 1 0 -18.8 0Z' },
  { id: 'search', label: '虫めがね', group: 'icon', w: 24, h: 24, body: '<circle cx="10.4" cy="10.4" r="6.6"/><path d="M15.3 15.3L20.9 20.9"/>', tint: 'M3.8000000000000007 10.4a6.6 6.6 0 1 0 13.2 0a6.6 6.6 0 1 0 -13.2 0Z' },
];

/** 線の太さ（升目の単位） */
export const STAMP_STROKE = 2;
/** まわりの余白（線のはしが切れないように） */
const PAD = 1.5;

export function stampById(id: string): StampDef | null {
  return STAMPS.find((s) => s.id === id) ?? null;
}

/** 色をつけた SVG の文字列。px を渡すと、その幅で描く（無ければ升目のまま） */
export function stampSvg(def: StampDef, color: string, px?: number): string {
  const vw = def.w + PAD * 2;
  const vh = def.h + PAD * 2;
  const size = px ? ` width="${Math.round(px)}" height="${Math.round((px * vh) / vw)}"` : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-PAD} ${-PAD} ${vw} ${vh}"${size} ` +
    `fill="none" stroke="currentColor" stroke-width="${STAMP_STROKE}" stroke-linecap="round" stroke-linejoin="round" style="color:${color}">` +
    (def.tint ? `<path d="${def.tint}" fill="currentColor" fill-opacity="0.2" stroke="none" transform="translate(1.3 1.3)"/>` : '') +
    def.body +
    '</svg>'
  );
}

/** 升目で測った、余白こみの縦横比（高さ / 幅） */
export function stampAspect(def: StampDef): number {
  return (def.h + PAD * 2) / (def.w + PAD * 2);
}

/** 置いた絵の素材に付ける印（reqId に入れる）。これで「スタンプの素材」を見分け、一覧には出さない */
export const STAMP_TAG = 'stamp';
export function stampTag(id: string, color: StampColor, hex: string): string {
  return `${STAMP_TAG}:${id}:${color}:${hex.replace(/[^0-9a-fA-F]/g, '').toLowerCase()}`;
}
export function parseStampTag(reqId: string | undefined | null): { id: string; color: StampColor; hex: string } | null {
  if (!reqId || !reqId.startsWith(`${STAMP_TAG}:`)) return null;
  const [, id, color, hex] = reqId.split(':');
  if (!id || (color !== 'accent' && color !== 'ink' && color !== 'white')) return null;
  return { id, color, hex: hex ?? '' };
}
