/**
 * 絵の操作（置く・場所に使う・しあげる・ことばで直す・けす）。レーン・場所のタイル・選んだ絵・出てきた案が、同じものを使う。
 */
import type { AppContext } from '../../contracts/app.ts';
import type { SlotId } from '../../contracts/design.ts';
import { POSTER_SIZE } from '../../contracts/design.ts';
import { DROP_SELECTOR } from './gesture.ts';
import { aspectOf, centreCrowd, centreSticker, findStyleCard, slotLabels } from './model.ts';

export const ABOUT_LABEL = 'この絵 について';

function cannotEdit(ctx: AppContext): boolean {
  if (ctx.store.canEdit.peek()) return false;
  ctx.toast({ text: ctx.store.meta.peek()?.locked ? '鍵がかかっているので、いまは置けない' : 'まだ部屋に入っていないので、置けない', tone: 'warn', ttl: 4000 });
  return true;
}

/** 少しのあいだ、同じ部屋で 2 回「ふんいきを決める」をしない */
let lookGuard = { room: '', until: 0 };

/**
 * 絵を使ったあと（置いた・場所に使った）。
 * まだ絵のふんいきが決まっていなくて、その絵がふんいきつきの案から来たものなら、それを部屋のふんいきにする。
 */
export function afterUse(ctx: AppContext, assetId: string): void {
  const { store } = ctx;
  if (store.artStyle.peek()) return;
  const now = Date.now();
  if (lookGuard.room === store.roomId && now < lookGuard.until) return;
  const card = findStyleCard(store.options.peek(), assetId);
  if (!card?.style) return;
  lookGuard = { room: store.roomId, until: now + 4000 };
  store.setArtStyle({ label: card.style.label, promptEn: card.style.promptEn, anchorAssetId: assetId });
  ctx.toast({
    text: `絵のふんいきを『${card.style.label}』にそろえる`,
    tone: 'info',
    action: {
      label: 'やめる',
      run: () => {
        lookGuard = { room: '', until: 0 };
        store.setArtStyle(null);
      },
    },
  });
}

/** 引っぱらずに、紙のまんなかに置く */
export function placeOnSheet(ctx: AppContext, assetId: string): string | null {
  if (cannotEdit(ctx)) return null;
  const { store } = ctx;
  const meta = store.assets.peek().find((a) => a.id === assetId);
  if (!meta) return null;
  const d = store.design.peek();
  const id = store.addSticker(centreSticker(d.orientation, meta, centreCrowd(d)));
  if (!id) {
    ctx.toast({ text: Object.keys(d.stickers).length >= 60 ? '絵はこれ以上置けない（60 まで）' : 'いまは置けなかった。もう一度ためして', tone: 'warn' });
    return null;
  }
  ctx.selectedSticker.value = id;
  afterUse(ctx, assetId);
  return id;
}

/**
 * 舞台の操作口（ctx.editor）が無いときの代わり: 舞台に見えている紙から、手を離したところを紙の座標にして置く。
 * （操作口があれば、そちらが置く。ブロックについていく置き方などは、操作口がする）
 */
function dropByPage(ctx: AppContext, assetId: string, clientX: number, clientY: number): string | null {
  const stage = document.querySelector<HTMLElement>(DROP_SELECTOR.stage);
  const el = stage?.querySelector<HTMLElement>('.poster');
  if (!stage || !el) return null;
  const sr = stage.getBoundingClientRect();
  if (clientX < sr.left || clientX > sr.right || clientY < sr.top || clientY > sr.bottom) return null;
  const orientation = el.getAttribute('data-orientation') === 'portrait' ? 'portrait' : 'landscape';
  const paper = POSTER_SIZE[orientation];
  const r = el.getBoundingClientRect();
  const k = r.width / paper.w;
  if (!(k > 0)) return null;
  const meta = ctx.store.assets.peek().find((a) => a.id === assetId);
  if (!meta) return null;
  const w = centreSticker(orientation, meta).w;
  const h = w * aspectOf(meta);
  const px = (clientX - r.left) / k;
  const py = (clientY - r.top) / k;
  return ctx.store.addSticker({ assetId, anchor: 'page', x: Math.round(px - w / 2), y: Math.round(py - h / 2), w });
}

/** 舞台の上で手を離した */
export function placeDropped(ctx: AppContext, assetId: string, clientX: number, clientY: number): boolean {
  if (cannotEdit(ctx)) return false;
  const ed = ctx.editor.peek();
  const id = ed ? ed.dropAsset(assetId, clientX, clientY) : dropByPage(ctx, assetId, clientX, clientY);
  if (!id) return false;
  if (ctx.selectedSticker.peek() !== id && ctx.tool.peek() === 'stickers') ctx.selectedSticker.value = id;
  afterUse(ctx, assetId);
  return true;
}

/** 場所（協力者の印・図の行・グループの印）に使う */
export function assignSlot(ctx: AppContext, slot: SlotId, assetId: string | null): boolean {
  if (cannotEdit(ctx)) return false;
  const { store } = ctx;
  store.setSlot(slot, assetId);
  const now = store.design.peek().slots[slot] ?? null;
  if (now !== assetId) return false;
  if (assetId) {
    afterUse(ctx, assetId);
    const l = slotLabels(ctx.packs.pack.peek())[slot];
    ctx.toast({ text: `「${l.label}」の${l.group === 'rows' ? '札' : '印'}にした`, tone: 'good', ttl: 2600 });
  }
  return true;
}

/** ことばでたのむ欄を探して、そこに入れる */
export function focusAsk(): boolean {
  const box = document.querySelector<HTMLElement>(DROP_SELECTOR.ask);
  if (!box) return false;
  const input = box.querySelector<HTMLElement>('input:not([disabled]), textarea:not([disabled])');
  try {
    box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  } catch {
    /* 古いブラウザ */
  }
  if (input) {
    input.focus({ preventScroll: true });
    return true;
  }
  return false;
}

/** 「ことばで直す」: 欄にこの絵を添えて、入れられるようにする */
export function askAboutAsset(ctx: AppContext, assetId: string, _label?: string): void {
  ctx.askAbout.value = { assetId, label: ABOUT_LABEL };
  // 欄が描き直されてからフォーカスする
  setTimeout(() => focusAsk(), 30);
}

/** 「しあげる」: もとの形と持ち味を残して、きれいに描き直してもらう */
export function finishAsset(ctx: AppContext, assetId: string): string {
  ctx.askAbout.value = { assetId, label: ABOUT_LABEL };
  const id = ctx.ask('', 'sticker');
  ctx.toast({
    text: ctx.store.helperAlive.peek() ? 'しあげた絵が、下の「ことばでたのむ」のところに出てくる' : 'しあげを たのんだ。進行役のパソコンが受けつけると、下に出てくる',
    tone: 'info',
    ttl: 6000,
  });
  return id;
}

/** 置いた絵をけす（〔もどす〕で、同じところにもどせる） */
export function removeStickerUndoable(ctx: AppContext, stickerId: string): void {
  const { store } = ctx;
  if (cannotEdit(ctx)) return;
  const st = store.design.peek().stickers[stickerId];
  if (!st) return;
  store.removeSticker(stickerId);
  if (ctx.selectedSticker.peek() === stickerId) ctx.selectedSticker.value = null;
  ctx.toast({
    text: '絵をはずした',
    tone: 'info',
    action: {
      label: 'もどす',
      run: () => {
        if (!store.assets.peek().some((a) => a.id === st.assetId)) return;
        store.addSticker({ assetId: st.assetId, anchor: st.anchor, x: st.x, y: st.y, w: st.w, rot: st.rot, layer: st.layer });
      },
    },
  });
}

/** レーンから絵をけす（使っているところからも外れる） */
export function removeAsset(ctx: AppContext, assetId: string): boolean {
  if (cannotEdit(ctx)) return false;
  const { store } = ctx;
  const sel = ctx.selectedSticker.peek();
  if (sel && store.design.peek().stickers[sel]?.assetId === assetId) ctx.selectedSticker.value = null;
  if (ctx.askAbout.peek()?.assetId === assetId) ctx.askAbout.value = null;
  store.removeAsset(assetId);
  return true;
}
