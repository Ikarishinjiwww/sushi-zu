/**
 * スタンプを押す: 色をつけた SVG を PNG にして素材にし（同じものがルームにあれば使い回す）、ポスターに置く。
 *
 * - 色は 3 つ: 強調の色（いまのスタイルの accent）・文字の色・白。
 *   「文字の色」は線の絵（lineArt）として入れるので、あとでスタイルを替えても、文字の色についていく。
 * - 置く所は、いま舞台に見えているポスターのまんなか（同じ所に重ならないよう、少しずつずらす）。
 * - 升目 1 つを同じ長さで置くので、どのスタンプも線の太さがそろう。
 */
import type { AppContext } from '../../../contracts/app.ts';
import type { CutoutResult } from '../../../contracts/assets.ts';
import { STICKER_LIMITS } from '../../../contracts/design.ts';
import { dropShape, freeSpot, visibleCentre } from '../../lane/index.ts';
import { stampAspect, stampById, stampSvg, stampTag, parseStampTag, type StampColor, type StampDef } from './stamps.ts';

/**
 * 押したとき・引いて置いたときの色。
 * 「文字の色」（線の絵。スタイルについていく）と見比べた（12/22 夜・色のあるスタイルで）: 文字の色は、こい色の太い線が
 * 本文の上で重く・にごって見えた。強調の色は、ポスターの見出しの色とそろって、飾りとして落ちつく。だから強調の色にする。
 * あとでスタイルを替えると、置いたときの色のまま残る（舞台が強調の色についていけるようにするのは、役 E にたのんだ）。
 * 文字の色・白は、帯で選べる
 */
export const STAMP_DEFAULT_COLOR: StampColor = 'accent';

/** ポスターの上で、升目 1 つの長さ（px）。アイコン（24）が短い辺の 1 割ほどになる */
const UNIT = 12.5;

export function stampHex(ctx: AppContext, color: StampColor): string {
  const p = ctx.store.design.peek().theme.palette;
  if (color === 'white') return '#ffffff';
  if (color === 'ink') return p.ink;
  return p.accent;
}

function svgToPng(svg: string, maxSide: number, aspect: number): Promise<{ data: string; w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const w = aspect <= 1 ? maxSide : Math.round(maxSide / aspect);
    const h = Math.max(1, Math.round(w * aspect));
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const g = c.getContext('2d');
        if (!g) throw new Error('canvas');
        g.drawImage(img, 0, 0, w, h);
        resolve({ data: c.toDataURL('image/png'), w, h });
      } catch (e) {
        reject(e);
      }
    };
    img.onerror = () => reject(new Error('svg'));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

async function makeImages(def: StampDef, hex: string): Promise<CutoutResult> {
  const aspect = stampAspect(def);
  // 大きいほうの辺で px を決める（SVG は幅で描くので、幅に直して渡す）
  const draw = async (side: number) => {
    const wpx = aspect <= 1 ? side : side / aspect;
    return svgToPng(stampSvg(def, hex, wpx), side, aspect);
  };
  const [thumb, screen, orig] = await Promise.all([draw(200), draw(900), draw(1800)]);
  return {
    thumb: thumb.data,
    screen: { mime: 'image/png', data: screen.data, w: screen.w, h: screen.h },
    orig: { mime: 'image/png', data: orig.data, w: orig.w, h: orig.h },
  };
}

/** 同じスタンプ・同じ色の素材を探す。無ければ作る */
export async function stampAsset(ctx: AppContext, def: StampDef, color: StampColor): Promise<string> {
  const hex = stampHex(ctx, color);
  // 文字の色は lineArt でスタイルについていくので、色の数字では分けない
  const tag = stampTag(def.id, color, color === 'ink' ? 'ink' : hex);
  const have = ctx.store.assets.peek().find((a) => a.reqId === tag);
  if (have) return have.id;
  // 押す（クリック）と引く（押した瞬間）が同時に来ても、素材は 1 つだけ作る
  const key = `${ctx.store.roomId}/${tag}`;
  const going = pending.get(key);
  if (going) return going;
  const job = (async () => {
    const images = await makeImages(def, color === 'ink' ? '#000000' : hex);
    return ctx.store.addAsset({ kind: 'upload', label: def.label, mock: false, reqId: tag, ...(color === 'ink' ? { lineArt: true } : {}) }, images);
  })();
  pending.set(key, job);
  try {
    return await job;
  } finally {
    // 店の一覧に入るまで少し待ってから外す（そのあいだに来た 2 回目も、同じ素材を使う）
    setTimeout(() => pending.delete(key), 3000);
  }
}
const pending = new Map<string, Promise<string>>();

/** 押して置くときの大きさ（升目 1 つ = UNIT） */
export function stampShape(def: StampDef): { w: number; h: number; layer?: 'back' } {
  const w = Math.round((def.w + 3) * UNIT);
  return { w, h: w * stampAspect(def), ...(def.back ? { layer: 'back' as const } : {}) };
}

// 舞台へ引いて落としたスタンプも、押したときと同じ大きさ・重なりで置く
dropShape.fn = (ctx, assetId) => {
  const meta = ctx.store.assets.peek().find((a) => a.id === assetId);
  const tag = parseStampTag(meta?.reqId);
  const def = tag ? stampById(tag.id) : null;
  return def ? stampShape(def) : null;
};

/** 押す。置けたら sticker の id（置けなければ null。理由はお知らせで出す） */
export async function placeStamp(ctx: AppContext, id: string, color: StampColor = STAMP_DEFAULT_COLOR): Promise<string | null> {
  const { store } = ctx;
  if (!store.canEdit.peek()) {
    ctx.toast({ text: store.meta.peek()?.locked ? '編集がロックされているため、配置できません' : 'ルームに参加すると配置できます', tone: 'warn', ttl: 4000 });
    return null;
  }
  const def = stampById(id);
  if (!def) return null;
  const d = store.design.peek();
  if (Object.keys(d.stickers).length >= STICKER_LIMITS.max) {
    ctx.toast({ text: `イラストとスタンプは、合わせて${STICKER_LIMITS.max}個までです`, tone: 'warn' });
    return null;
  }
  let assetId: string;
  try {
    assetId = await stampAsset(ctx, def, color);
  } catch (e) {
    ctx.toast({ text: e instanceof Error && /個まで/.test(e.message) ? e.message : 'スタンプを置けませんでした。もう一度お試しください', tone: 'warn' });
    return null;
  }
  const { w, h } = stampShape(def);
  // いま見えている所のまんなかから、置いてあるものと重ならない所へ（押すたびに同じ所に重ならない）
  const at = freeSpot(ctx, visibleCentre(ctx), w, h);
  const sid = store.addSticker({ assetId, anchor: 'page', x: at.x, y: at.y, w, ...(def.back ? { layer: 'back' as const } : {}) });
  if (!sid) {
    ctx.toast({ text: '配置できませんでした。もう一度お試しください', tone: 'warn' });
    return null;
  }
  ctx.selectedSticker.value = sid;
  return sid;
}

/** 置いたスタンプの色を替える（同じ形・別の色の素材に差しかえる。場所・大きさ・回転はそのまま） */
export async function recolorStamp(ctx: AppContext, stickerId: string, color: StampColor): Promise<void> {
  const { store } = ctx;
  const st = store.design.peek().stickers[stickerId];
  if (!st) return;
  const meta = store.assets.peek().find((a) => a.id === st.assetId);
  const tag = parseStampTag(meta?.reqId);
  const def = tag ? stampById(tag.id) : null;
  if (!def) return;
  try {
    const assetId = await stampAsset(ctx, def, color);
    if (assetId === st.assetId) return;
    // 素材だけ差しかえる（場所・大きさ・回転・重なりの順はそのまま。履歴は 1 件）
    store.updateSticker(stickerId, { assetId });
  } catch {
    ctx.toast({ text: '色を変更できませんでした。もう一度お試しください', tone: 'warn' });
  }
}
