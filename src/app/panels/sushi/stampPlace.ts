/**
 * スタンプを押す: 色をつけた SVG を PNG にして素材にし（同じものがルームにあれば使い回す）、ポスターに置く。
 *
 * - 色は 3 つ: 強調の色（いまのスタイルの accent）・文字の色・白。
 *   「文字の色」は線の絵（lineArt）として入れるので、あとでスタイルを替えても、文字の色についていく。
 * - 置く所は、いま舞台に見えているポスターのまんなか（同じ所に重ならないよう、少しずつずらす）。
 * - 升目 1 つを同じ長さで置くので、どのスタンプも線の太さがそろう。
 */
import type { AppContext } from '../../../contracts/app.ts';
import { madeStampTag, parseMadeStamp } from '../../../contracts/ai.ts';
import type { AssetMeta, CutoutResult } from '../../../contracts/assets.ts';
import { STICKER_LIMITS } from '../../../contracts/design.ts';
import { aspectOf, dropShape, freeSpot, visibleCentre } from '../../lane/index.ts';
import { stampAspect, stampById, stampSvg, stampTag, parseStampTag, type StampColor, type StampDef } from './stamps.ts';

/**
 * 押したとき・引いて置いたときの色。
 * 「文字の色」（線の絵。スタイルについていく）と見比べた（12/22 夜・色のあるスタイルで）: 文字の色は、こい色の太い線が
 * 本文の上で重く・にごって見えた。強調の色は、ポスターの見出しの色とそろって、飾りとして落ちつく。だから強調の色にする。
 * 強調の色の素材は、舞台が「いまのスタイルの強調の色」で描く（src/poster/Art.tsx）ので、スタイルを替えると色もついていく。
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
  // 強調の色も舞台が塗り直すので、置いたときの色の数字がちがっても、同じ素材でよい
  const have = ctx.store.assets.peek().find((a) => a.reqId === tag || (color === 'accent' && !!a.reqId?.startsWith(`stamp:${def.id}:accent:`)));
  if (have) return have.id;
  return once(`${ctx.store.roomId}/${tag}`, async () => {
    const images = await makeImages(def, color === 'ink' ? '#000000' : hex);
    return ctx.store.addAsset({ kind: 'upload', label: def.label, mock: false, reqId: tag, ...(color === 'ink' ? { lineArt: true } : {}) }, images);
  });
}

/** 押す（クリック）と引く（押した瞬間）が同時に来ても、素材は 1 つだけ作る */
async function once(key: string, make: () => Promise<string>): Promise<string> {
  const going = pending.get(key);
  if (going) return going;
  const job = make();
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

// ───── 作ったスタンプ（「ここにないスタンプ」の欄から。印は contracts/ai.ts の madeStampTag） ─────

export interface MadeStamp {
  /** 色ちがいをまとめる名前（parseMadeStamp の key） */
  key: string;
  reqId: string;
  n: number;
  /** 棚に出す 1 枚（強調の色が先） */
  asset: AssetMeta;
  /** 色ちがいも入れた、全部の素材の id */
  ids: string[];
}

/** ルームにある「作ったスタンプ」。色ちがいは 1 つにまとめる。新しく頼んだものが先、同じリクエストの中は 1・2・3 の順 */
export function madeStamps(assets: readonly AssetMeta[]): MadeStamp[] {
  const by = new Map<string, MadeStamp & { at: number }>();
  for (const a of assets) {
    const m = parseMadeStamp(a.reqId);
    if (!m) continue;
    const have = by.get(m.key);
    if (!have) by.set(m.key, { key: m.key, reqId: m.reqId, n: m.n, asset: a, ids: [a.id], at: a.at });
    else {
      have.ids.push(a.id);
      have.at = Math.min(have.at, a.at);
      if (m.color === 'accent') have.asset = a;
    }
  }
  // リクエストの新しさは、id の順（push id は時刻順）で見る
  return [...by.values()].sort((x, y) => (x.reqId === y.reqId ? x.n - y.n : x.reqId < y.reqId ? 1 : -1));
}

/** できあいのアイコンの、線のはしからはしまで（升目 24 のうち）。作った絵は余白が切りつめてあるので、これにそろえる */
const MADE_UNITS = 20;
function madeShape(meta: Pick<AssetMeta, 'w' | 'h'>): { w: number; h: number } {
  const a = aspectOf(meta);
  const side = MADE_UNITS * UNIT;
  const w = Math.round(a > 1 ? side / a : side);
  return { w, h: w * a };
}

function sizeOf(url: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => reject(new Error('image'));
    img.src = url;
  });
}

/** 画面用の画像が届くまで待つ（まだ読んでいない素材のことがある） */
function screenOf(ctx: AppContext, id: string, ms = 8000): Promise<string> {
  const sig = ctx.store.assetSrc(id);
  const now = sig.peek();
  if (now) return Promise.resolve(now);
  return new Promise((resolve, reject) => {
    let stop: (() => void) | null = null;
    const t = setTimeout(() => {
      stop?.();
      reject(new Error('timeout'));
    }, ms);
    stop = sig.subscribe((v) => {
      if (!v) return;
      clearTimeout(t);
      setTimeout(() => stop?.(), 0);
      resolve(v);
    });
  });
}

/** 作ったスタンプの、その色の素材。無ければ、同じ画素で印だけちがう素材を足す（色は舞台が塗る） */
export async function madeAsset(ctx: AppContext, key: string, color: StampColor): Promise<string> {
  const all = ctx.store.assets.peek().filter((a) => parseMadeStamp(a.reqId)?.key === key);
  const have = all.find((a) => parseMadeStamp(a.reqId)?.color === color);
  if (have) return have.id;
  const from = all[0];
  const m = parseMadeStamp(from?.reqId);
  if (!from || !m) throw new Error('missing');
  return once(`${ctx.store.roomId}/${key}/${color}`, async () => {
    const screen = await screenOf(ctx, from.id);
    const orig = (await ctx.store.loadOrig(from.id)) ?? screen;
    const [ss, os] = await Promise.all([sizeOf(screen), sizeOf(orig)]);
    const mime = (u: string) => (u.startsWith('data:image/webp') ? ('image/webp' as const) : ('image/png' as const));
    return ctx.store.addAsset(
      { kind: 'request', label: from.label, mock: true, reqId: madeStampTag(m.reqId, m.n, color), ...(color === 'ink' ? { lineArt: true } : {}) },
      { thumb: from.thumb, screen: { mime: mime(screen), data: screen, ...ss }, orig: { mime: mime(orig), data: orig, ...os } },
    );
  });
}

// 舞台へ引いて落としたスタンプも、押したときと同じ大きさ・重なりで置く
dropShape.fn = (ctx, assetId) => {
  const meta = ctx.store.assets.peek().find((a) => a.id === assetId);
  if (meta && parseMadeStamp(meta.reqId)) return madeShape(meta);
  const tag = parseStampTag(meta?.reqId);
  const def = tag ? stampById(tag.id) : null;
  return def ? stampShape(def) : null;
};

/** 素材を用意して、ポスターに置く。置けたら sticker の id（置けなければ null。理由はお知らせで出す） */
async function placeWith(ctx: AppContext, asset: () => Promise<string>, shapeOf: (assetId: string) => { w: number; h: number; layer?: 'back' }): Promise<string | null> {
  const { store } = ctx;
  if (!store.canEdit.peek()) {
    ctx.toast({ text: store.meta.peek()?.locked ? '編集がロックされているため、配置できません' : 'ルームに参加すると配置できます', tone: 'warn', ttl: 4000 });
    return null;
  }
  if (Object.keys(store.design.peek().stickers).length >= STICKER_LIMITS.max) {
    ctx.toast({ text: `イラストとスタンプは、合わせて${STICKER_LIMITS.max}個までです`, tone: 'warn' });
    return null;
  }
  let assetId: string;
  try {
    assetId = await asset();
  } catch (e) {
    ctx.toast({ text: e instanceof Error && /個まで/.test(e.message) ? e.message : 'スタンプを置けませんでした。もう一度お試しください', tone: 'warn' });
    return null;
  }
  const { w, h, layer } = shapeOf(assetId);
  // いま見えている所のまんなかから、置いてあるものと重ならない所へ（押すたびに同じ所に重ならない）
  const at = freeSpot(ctx, visibleCentre(ctx), w, h);
  const sid = store.addSticker({ assetId, anchor: 'page', x: at.x, y: at.y, w, ...(layer ? { layer } : {}) });
  if (!sid) {
    ctx.toast({ text: '配置できませんでした。もう一度お試しください', tone: 'warn' });
    return null;
  }
  ctx.selectedSticker.value = sid;
  return sid;
}

export function placeStamp(ctx: AppContext, id: string, color: StampColor = STAMP_DEFAULT_COLOR): Promise<string | null> {
  const def = stampById(id);
  if (!def) return Promise.resolve(null);
  return placeWith(ctx, () => stampAsset(ctx, def, color), () => stampShape(def));
}

export function placeMade(ctx: AppContext, stamp: MadeStamp): Promise<string | null> {
  return placeWith(ctx, () => madeAsset(ctx, stamp.key, STAMP_DEFAULT_COLOR), () => madeShape(stamp.asset));
}

/** 置いたスタンプの色を替える（同じ形・別の色の素材に差しかえる。場所・大きさ・回転・重なりはそのまま。履歴は 1 件） */
export async function recolorStamp(ctx: AppContext, stickerId: string, color: StampColor): Promise<void> {
  const { store } = ctx;
  const st = store.design.peek().stickers[stickerId];
  if (!st) return;
  const meta = store.assets.peek().find((a) => a.id === st.assetId);
  const made = parseMadeStamp(meta?.reqId);
  const tag = parseStampTag(meta?.reqId);
  const def = tag ? stampById(tag.id) : null;
  if (!made && !def) return;
  try {
    const assetId = made ? await madeAsset(ctx, made.key, color) : await stampAsset(ctx, def!, color);
    if (assetId !== st.assetId) store.updateSticker(stickerId, { assetId });
  } catch (e) {
    ctx.toast({ text: e instanceof Error && /個まで/.test(e.message) ? e.message : '色を変更できませんでした。もう一度お試しください', tone: 'warn' });
  }
}
