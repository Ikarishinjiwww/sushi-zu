/**
 * 絵（レーン・場所・置いた絵）についての純粋な処理。
 */
import type { AiCard, AiOptions } from '../../contracts/ai.ts';
import type { AssetMeta } from '../../contracts/assets.ts';
import type { ContentPack, ParticipantKey } from '../../contracts/content.ts';
import type { DesignState, Orientation, SlotId, Sticker } from '../../contracts/design.ts';
import { POSTER_SIZE, SLOT_IDS, STICKER_LIMITS } from '../../contracts/design.ts';
import type { StickerInput } from '../../contracts/store.ts';

// ───── 場所の名前 ─────

export interface SlotLabel {
  /** タイルに出す名前 */
  label: string;
  /** その下の小さなことば */
  sub: string;
  group: 'people' | 'rows' | 'group';
}

const PLACE_OF: Record<string, 'self' | 'screen' | 'beyond'> = { 'place:self': 'self', 'place:screen': 'screen', 'place:beyond': 'beyond' };

function cleanLine(v: unknown): string {
  if (Array.isArray(v)) return v.filter((x) => typeof x === 'string').join('').trim();
  return typeof v === 'string' ? v.trim() : '';
}

/**
 * 7 つの「絵を置ける場所」の名前（ポスターに決まった枠がある所）。
 * 協力者は「Aさんのマーク」、図の行はその行の名前（無ければ「図の行 1〜3」）、グループは「グループのマーク」。
 * すしの名前は使わない（すしのポスターでなくても通じるように）
 */
export function slotLabels(pack: ContentPack | null | undefined): Record<SlotId, SlotLabel> {
  const out = {} as Record<SlotId, SlotLabel>;
  const parts = pack?.participants;
  (['A', 'B', 'C'] as ParticipantKey[]).forEach((k) => {
    const p = parts?.[k];
    const letter = typeof p?.letter === 'string' && p.letter.trim() ? p.letter.trim() : k;
    out[`participant:${k}`] = { label: `${letter}さんのマーク`, sub: '協力者', group: 'people' };
  });
  const places = Array.isArray(pack?.blocks?.kekka?.places) ? pack!.blocks.kekka!.places : [];
  (['place:self', 'place:screen', 'place:beyond'] as SlotId[]).forEach((id, i) => {
    const pl = places.find((x) => x && x.id === PLACE_OF[id]);
    const name = cleanLine(pl?.name);
    out[id] = { label: name ? `図の「${name}」` : `図の行${i + 1}`, sub: `図の行${i + 1}のマーク`, group: 'rows' };
  });
  out.group = { label: 'グループのマーク', sub: 'タイトルの横', group: 'group' };
  out.hero = { label: 'タイトルの横の大きい絵', sub: '一番目立つ場所', group: 'group' };
  return out;
}

// ───── スタンプの素材 ─────

/** スタンプの素材（reqId が「stamp:」で始まる）。イラスト一覧・場所の窓には出さない */
export function isStampAsset(a: { reqId?: string } | null | undefined): boolean {
  return !!a && typeof a.reqId === 'string' && a.reqId.startsWith('stamp:');
}

/** 自分たちで足したイラストだけ（スタンプの素材を除く） */
export function ownArt<T extends { reqId?: string }>(list: readonly T[]): T[] {
  return list.filter((a) => !isStampAsset(a));
}

// ───── どこで使っているか ─────

export interface Uses {
  stickers: string[];
  slots: SlotId[];
}

export function usesOf(design: DesignState, assetId: string): Uses {
  const stickers = Object.values(design.stickers ?? {})
    .filter((s) => s && s.assetId === assetId)
    .map((s) => s.id);
  const slots = SLOT_IDS.filter((k) => design.slots?.[k] === assetId);
  return { stickers, slots };
}

export function inUse(design: DesignState, assetId: string): boolean {
  const u = usesOf(design, assetId);
  return u.stickers.length > 0 || u.slots.length > 0;
}

/** けす前の確かめの文（使っているところを名ざす）。使っていなければ null */
export function describeUses(uses: Uses, labels: Record<SlotId, SlotLabel>): string | null {
  const parts: string[] = [];
  if (uses.stickers.length === 1) parts.push('ポスター上の1か所');
  else if (uses.stickers.length > 1) parts.push(`ポスター上の${uses.stickers.length}か所`);
  for (const s of uses.slots) {
    // 「グループのアイコン」のように名前がすでに「アイコン」で終わるものは、「〜のアイコン」を重ねない
    parts.push(labels[s]?.label ?? s);
  }
  if (parts.length === 0) return null;
  return `${parts.join('、')}で使用中です。削除すると、そこからも消えます`;
}

// ───── 置いた絵の操作 ─────

export function aspectOf(meta: Pick<AssetMeta, 'w' | 'h'> | null | undefined): number {
  const a = meta && meta.w > 0 && meta.h > 0 ? meta.h / meta.w : 1;
  return Number.isFinite(a) && a > 0.05 && a < 20 ? a : 1;
}

/** まんなかを動かさずに大きさを変える（上限・下限の中で）。変わらなければ null */
export function scaleAboutCentre(st: Pick<Sticker, 'x' | 'y' | 'w'>, aspect: number, factor: number): { x: number; y: number; w: number } | null {
  const w = Math.round(Math.min(STICKER_LIMITS.maxW, Math.max(STICKER_LIMITS.minW, st.w * factor)));
  if (w === st.w) return null;
  const h0 = st.w * aspect;
  const h1 = w * aspect;
  return { x: Math.round(st.x - (w - st.w) / 2), y: Math.round(st.y - (h1 - h0) / 2), w };
}

/** 回す（-180..180 にそろえる） */
export function rotateBy(rot: number, deg: number): number {
  let r = (Number.isFinite(rot) ? rot : 0) + deg;
  r = ((((r + 180) % 360) + 360) % 360) - 180;
  if (r === -180) r = 180;
  return Math.round(r * 100) / 100;
}

/** 紙のまんなかに置くときの形（引っぱらずに「ポスターに置く」） */
export function centreSticker(orientation: Orientation, meta: Pick<AssetMeta, 'id' | 'w' | 'h'>, nudge = 0): StickerInput {
  const paper = POSTER_SIZE[orientation] ?? POSTER_SIZE.landscape;
  const aspect = aspectOf(meta);
  // 短い辺の 16%（横長の絵はもう少し広く、縦長の絵は狭く）
  let w = Math.min(paper.w, paper.h) * 0.16 * (aspect < 1 ? Math.min(1.6, 1 / Math.sqrt(aspect)) : 1 / Math.sqrt(aspect));
  w = Math.round(Math.min(STICKER_LIMITS.maxW, Math.max(STICKER_LIMITS.minW * 3, w)));
  const h = w * aspect;
  // 同じ場所に重ねて置かないよう、少しずつずらす
  const off = (nudge % 6) * 60;
  return { assetId: meta.id, anchor: 'page', x: Math.round(paper.w / 2 - w / 2 + off), y: Math.round(paper.h / 2 - h / 2 + off), w };
}

/** いま紙のまんなかあたりに置いてある絵の数（ずらす量に使う） */
export function centreCrowd(design: DesignState): number {
  const paper = POSTER_SIZE[design.orientation] ?? POSTER_SIZE.landscape;
  return Object.values(design.stickers ?? {}).filter((s) => s.anchor === 'page' && Math.abs(s.x + s.w / 2 - paper.w / 2) < 420 && Math.abs(s.y - paper.h / 2) < 700).length;
}

// ───── 絵のふんいき ─────

type ImageCard = Extract<AiCard, { kind: 'image' }>;

/** その絵が出てきたカード（ふんいきつき）を探す */
export function findStyleCard(options: Record<string, AiOptions> | null | undefined, assetId: string): ImageCard | null {
  if (!options || !assetId) return null;
  for (const o of Object.values(options)) {
    const cards = Array.isArray(o?.cards) ? o.cards : [];
    for (const c of cards) {
      if (c && c.kind === 'image' && c.assetId === assetId && c.style && typeof c.style.label === 'string' && typeof c.style.promptEn === 'string') return c;
    }
  }
  return null;
}

/**
 * ポスターで使っていて、いまの画風とちがう画風で描かれた絵（リクエストで届いた絵だけ。写真や画像には画風の記録が無いので数えない）。
 * 画風が決まっていなければ空
 */
export function otherStyleArt(
  design: DesignState,
  assets: readonly AssetMeta[],
  options: Record<string, AiOptions> | null | undefined,
  now: string | null | undefined,
): { asset: AssetMeta; style: string }[] {
  if (!now) return [];
  const out: { asset: AssetMeta; style: string }[] = [];
  for (const a of assets) {
    const style = findStyleCard(options, a.id)?.style?.label;
    if (style && style !== now && inUse(design, a.id)) out.push({ asset: a, style });
  }
  return out;
}

/** 絵を入れ替えるときの形: まんなかと、おおよその大きさ（面積）を保つ（縦横の比がちがう絵に替えても、ずれたり小さくなったりしない） */
export function swapShape(st: Pick<Sticker, 'x' | 'y' | 'w'>, before: number, after: number): { x: number; y: number; w: number } {
  const w = Math.round(Math.min(STICKER_LIMITS.maxW, Math.max(STICKER_LIMITS.minW, st.w * Math.sqrt(before / after))));
  return { w, x: Math.round(st.x + st.w / 2 - w / 2), y: Math.round(st.y + (st.w * before) / 2 - (w * after) / 2) };
}

// ───── だれが入れたか ─────

export function sortNewestFirst(list: AssetMeta[]): AssetMeta[] {
  return [...list].sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
}
