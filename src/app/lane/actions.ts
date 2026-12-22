/**
 * 絵の操作（置く・場所に使う・しあげる・ことばで直す・けす）。レーン・場所のタイル・選んだ絵・出てきた案が、同じものを使う。
 */
import { HELPER_NAME } from '../../ui/helperName.ts';
import type { AppContext } from '../../contracts/app.ts';
import type { SlotId } from '../../contracts/design.ts';
import { POSTER_SIZE } from '../../contracts/design.ts';
import { undoMine } from '../room/undoMark.ts';
import { DROP_SELECTOR } from './gesture.ts';
import { aspectOf, centreSticker, findStyleCard, slotLabels, swapShape, usesOf } from './model.ts';

export const ABOUT_LABEL = 'このイラストについて';

function cannotEdit(ctx: AppContext): boolean {
  if (ctx.store.canEdit.peek()) return false;
  ctx.toast({ text: ctx.store.meta.peek()?.locked ? '編集がロックされているため、配置できません' : 'ルームに参加すると配置できます', tone: 'warn', ttl: 4000 });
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
    text: `このあとのイラストは「${card.style.label}」の画風にそろえます`,
    tone: 'info',
    ttl: 7000,
    action: {
      label: '変更',
      run: () => {
        ctx.openStyleShelf();
      },
    },
  });
}

/** いま舞台に見えている、ポスターの部分のまんなか（ポスターの座標）。分からなければ紙のまんなか */
export function visibleCentre(ctx: AppContext): { x: number; y: number } {
  const d = ctx.store.design.peek();
  const paper = POSTER_SIZE[d.orientation] ?? POSTER_SIZE.landscape;
  const fallback = { x: paper.w / 2, y: paper.h / 2 };
  try {
    const ed = ctx.editor.peek();
    const stage = document.querySelector<HTMLElement>(DROP_SELECTOR.stage);
    if (!ed || !stage) return fallback;
    const r = stage.getBoundingClientRect();
    const a = ed.toPoster(r.left, r.top);
    const b = ed.toPoster(r.right, r.bottom);
    const x0 = Math.max(0, Math.min(a.x, b.x));
    const x1 = Math.min(paper.w, Math.max(a.x, b.x));
    const y0 = Math.max(0, Math.min(a.y, b.y));
    const y1 = Math.min(paper.h, Math.max(a.y, b.y));
    if (!(x1 > x0 && y1 > y0)) return fallback;
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  } catch {
    return fallback;
  }
}

/**
 * c のまわりで、置いてあるイラスト・スタンプと重ならない所（左上の座標）を探す。
 * まんなかから外へ、うずまきの順に試す。見つからなければ、まんなか。
 * （ブロックについていくイラストは、その位置が分からないので数えない）
 */
export function freeSpot(ctx: AppContext, c: { x: number; y: number }, w: number, h: number): { x: number; y: number } {
  const d = ctx.store.design.peek();
  const paper = POSTER_SIZE[d.orientation] ?? POSTER_SIZE.landscape;
  const assets = ctx.store.assets.peek();
  const boxes = Object.values(d.stickers ?? {})
    .filter((s) => s && s.anchor === 'page')
    .map((s) => {
      const m = assets.find((a) => a.id === s.assetId);
      return { x: s.x, y: s.y, w: s.w, h: s.w * aspectOf(m) };
    });
  const hits = (x: number, y: number) =>
    boxes.some((b) => {
      const ox = Math.min(x + w, b.x + b.w) - Math.max(x, b.x);
      const oy = Math.min(y + h, b.y + b.h) - Math.max(y, b.y);
      // 少しの重なり（1 割まで）は気にしない
      return ox > w * 0.1 && oy > h * 0.1;
    });
  const step = Math.max(w, h) * 1.1;
  const clampX = (x: number) => Math.round(Math.min(paper.w - w, Math.max(0, x)));
  const clampY = (y: number) => Math.round(Math.min(paper.h - h, Math.max(0, y)));
  const x0 = c.x - w / 2;
  const y0 = c.y - h / 2;
  for (let ring = 0; ring <= 4; ring++) {
    for (let i = -ring; i <= ring; i++) {
      for (let j = -ring; j <= ring; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
        const x = clampX(x0 + i * step);
        const y = clampY(y0 + j * step * 0.9);
        if (!hits(x, y)) return { x, y };
      }
    }
  }
  return { x: clampX(x0), y: clampY(y0) };
}

/** 引っぱらずに置く（いま舞台に見えている所のまんなか）。置いたら、それを選んだ状態にする */
export function placeOnSheet(ctx: AppContext, assetId: string): string | null {
  if (cannotEdit(ctx)) return null;
  const { store } = ctx;
  const meta = store.assets.peek().find((a) => a.id === assetId);
  if (!meta) return null;
  const d = store.design.peek();
  const base = centreSticker(d.orientation, meta);
  // スタンプは、スタンプの大きさで（案の一覧から押したときも）
  const own = dropShape.fn?.(ctx, assetId) ?? null;
  const w = own?.w ?? base.w;
  const at = freeSpot(ctx, visibleCentre(ctx), w, own?.h ?? w * aspectOf(meta));
  const id = store.addSticker({ ...base, w, ...at, ...(own?.layer ? { layer: own.layer } : {}) });
  if (!id) {
    ctx.toast({ text: Object.keys(d.stickers).length >= 60 ? 'イラストは60個までです' : '配置できませんでした。もう一度お試しください', tone: 'warn' });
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
/**
 * 落としたときの大きさを、素材ごとに決める口（スタンプは、押して置くときと同じ大きさ・重なりにする）。
 * イラストのタブ（stampPlace.ts）が入れる。null を返せば、ふつうの置き方
 */
export const dropShape: { fn: ((ctx: AppContext, assetId: string) => { w: number; h: number; layer?: 'front' | 'back' } | null) | null } = { fn: null };

/** 引いているあいだの見本の幅（ポスターの px）。スタンプのように、決まった大きさで置くものだけ返す（ほかは null = ふつうの大きさ） */
export function dropWidth(store: AppContext['store'], assetId: string): number | null {
  try {
    return dropShape.fn?.({ store } as AppContext, assetId)?.w ?? null;
  } catch {
    return null;
  }
}

function dropWithShape(ctx: AppContext, assetId: string, clientX: number, clientY: number): string | null | undefined {
  let shape: { w: number; h: number; layer?: 'front' | 'back' } | null = null;
  try {
    shape = dropShape.fn?.(ctx, assetId) ?? null;
  } catch {
    shape = null;
  }
  if (!shape) return undefined;
  const ed = ctx.editor.peek();
  let pt: { x: number; y: number } | null = null;
  if (ed) pt = ed.toPoster(clientX, clientY);
  else {
    const el = document.querySelector<HTMLElement>(DROP_SELECTOR.stage)?.querySelector<HTMLElement>('.poster');
    const orientation = ctx.store.design.peek().orientation;
    const r = el?.getBoundingClientRect();
    const k = r ? r.width / (POSTER_SIZE[orientation] ?? POSTER_SIZE.landscape).w : 0;
    if (r && k > 0) pt = { x: (clientX - r.left) / k, y: (clientY - r.top) / k };
  }
  if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return null;
  return ctx.store.addSticker({ assetId, anchor: 'page', x: Math.round(pt.x - shape.w / 2), y: Math.round(pt.y - shape.h / 2), w: Math.round(shape.w), ...(shape.layer ? { layer: shape.layer } : {}) });
}

export function placeDropped(ctx: AppContext, assetId: string, clientX: number, clientY: number): boolean {
  if (cannotEdit(ctx)) return false;
  const ed = ctx.editor.peek();
  const shaped = dropWithShape(ctx, assetId, clientX, clientY);
  const id = shaped !== undefined ? shaped : ed ? ed.dropAsset(assetId, clientX, clientY) : dropByPage(ctx, assetId, clientX, clientY);
  if (!id) return false;
  if (ctx.selectedSticker.peek() !== id) ctx.selectedSticker.value = id;
  afterUse(ctx, assetId);
  return true;
}

/**
 * ポスターで使っている絵 from を、その場で to に入れ替える（置いたもの・決まった場所のどちらも）。
 * まんなか・おおよその大きさ・回転・重なりはそのまま。入れ替えたら true。使っていなければ何もしないで false
 */
export function swapAsset(ctx: AppContext, from: string, to: string): boolean {
  const { store } = ctx;
  if (from === to || cannotEdit(ctx)) return false;
  const assets = store.assets.peek();
  const next = assets.find((a) => a.id === to);
  if (!next) return false;
  const d = store.design.peek();
  const uses = usesOf(d, from);
  if (uses.stickers.length + uses.slots.length === 0) return false;
  const before = aspectOf(assets.find((a) => a.id === from));
  for (const id of uses.stickers) {
    const st = d.stickers[id];
    if (st) store.updateSticker(id, { assetId: to, ...swapShape(st, before, aspectOf(next)) });
  }
  const labels = slotLabels(ctx.packs.pack.peek(), d);
  for (const slot of uses.slots) store.setSlot(slot, to, { place: labels[slot].label });
  if (uses.stickers[0]) ctx.selectedSticker.value = uses.stickers[0];
  afterUse(ctx, to);
  return true;
}

/** 場所（協力者の印・図の行・グループの印）に使う */
export function assignSlot(ctx: AppContext, slot: SlotId, assetId: string | null): boolean {
  if (cannotEdit(ctx)) return false;
  const { store } = ctx;
  const label = slotLabels(ctx.packs.pack.peek(), store.design.peek())[slot].label;
  const prev = store.design.peek().slots[slot] ?? null;
  if (prev === assetId) return true;
  store.setSlot(slot, assetId, { place: label });
  const now = store.design.peek().slots[slot] ?? null;
  if (now !== assetId) return false;
  // この配置の履歴（自分のいちばん新しい変更）。お知らせの〔元に戻す〕で、これだけを戻す
  const entry = store.undoTarget.peek()?.id;
  if (assetId) {
    afterUse(ctx, assetId);
    ctx.toast({
      text: `${label}に置きました`,
      tone: 'good',
      ttl: 6000,
      action: {
        label: '元に戻す',
        run: () => {
          if ((store.design.peek().slots[slot] ?? null) !== assetId) return;
          if (!entry || !undoMine(store, entry)) store.setSlot(slot, prev, { place: label });
        },
      },
    });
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

/** 「言葉で修正」: カウンターの欄に「このイラストについて」の札を付けて、カーソルを入れる */
export function askAboutAsset(ctx: AppContext, assetId: string, _label?: string): void {
  const withFn = (ctx as AppContext & { askWith?: (about?: { assetId?: string; label: string } | null) => void }).askWith;
  if (withFn) {
    withFn({ assetId, label: ABOUT_LABEL });
    return;
  }
  ctx.askAbout.value = { assetId, label: ABOUT_LABEL };
  // 欄が描き直されてからフォーカスする
  setTimeout(() => focusAsk(), 30);
}

/** 「しあげる」: もとの形と持ち味を残して、きれいに描き直してもらう */
export function finishAsset(ctx: AppContext, assetId: string): string {
  ctx.askAbout.value = { assetId, label: ABOUT_LABEL };
  const id = ctx.ask('', 'sticker');
  // 進みぐあいと、届いた案が見えるように、案の一覧を開く
  if (id) ctx.board.value = { reqId: id };
  ctx.toast({
    text: ctx.store.helperAlive.peek() ? `リクエストしました。描き直した絵は、ポスターの下の${HELPER_NAME}とのやりとりに出ます` : 'リクエストしました。ホストのパソコンが受け付けると、案が届きます',
    tone: 'info',
    ttl: 6000,
  });
  return id;
}

/**
 * 置いた直後のお知らせの〔元に戻す〕。上の帯の〔元に戻す〕と同じ 1 回にする
 * （自分で外すと、外したことが別の履歴になり、そのあと上の〔元に戻す〕で、消した絵がまた出てくる）。
 * あとから別の変更が入っていたら（戻すとそちらが戻ってしまうので）、置いたものだけを外す
 */
export function undoPlaced(ctx: AppContext, stickerId: string): void {
  const { store } = ctx;
  if (!store.design.peek().stickers[stickerId]) return;
  if (!store.newestIsSticker(stickerId) || !undoMine(store)) store.removeSticker(stickerId);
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
