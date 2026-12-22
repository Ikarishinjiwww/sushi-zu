/**
 * 配置の案（AiCard kind 'arrange'）の、のぞき見と反映。
 * 案の値は、読みとり役が本物の文章で組んで「用紙に収まる」と確かめたもの。ここでは測り直さない。
 *   のぞき見 = ctx.tryOut（peek）に layout・blockScale・type・figure をのせる（自分の画面だけ）
 *   クリック = store.applyArrangement（履歴 1 件「配置を「◯◯」に変更」。元に戻す 1 回でぜんぶ戻る）
 */
import type { AiCard } from '../../contracts/ai.ts';
import type { PreviewPatch } from '../../contracts/app.ts';
import type { BlockId } from '../../contracts/content.ts';
import { FIGURE_SCALE, TYPE_SCALE, normalizeBlockScale, normalizeLayout } from '../../contracts/design.ts';
import type { DesignState, LayoutNode } from '../../contracts/design.ts';
import type { AppContextX } from '../context.ts';
import { stable } from '../parts/draft.ts';
import { endPeek, toastMine } from './look.ts';

export interface ArrangeLook {
  layout?: LayoutNode;
  blockScale?: Partial<Record<BlockId, number>>;
  typeScale?: number;
  figureMaxScale?: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** カードから、当てる値を読む（読めない欄は「変えない」。何も読めなければ null） */
export function arrangeFromCard(card: AiCard | undefined, d: DesignState): ArrangeLook | null {
  if (!card || card.kind !== 'arrange') return null;
  const out: ArrangeLook = {};
  if (typeof card.layout === 'string' && card.layout) {
    try {
      out.layout = normalizeLayout(JSON.parse(card.layout), d.layout);
    } catch {
      return null; // こわれた配置の案は出さない
    }
  }
  // blockScale は当てたあとの全部（入れかえ）。欄が無いときは {}（データベースで空の {} が消えるため。R のたのみ）
  out.blockScale = card.blockScale && typeof card.blockScale === 'object' ? normalizeBlockScale(card.blockScale) ?? {} : {};
  if (typeof card.typeScale === 'number' && Number.isFinite(card.typeScale) && card.typeScale > 0) out.typeScale = clamp(card.typeScale, TYPE_SCALE.min, TYPE_SCALE.max);
  if (typeof card.figureMaxScale === 'number' && Number.isFinite(card.figureMaxScale) && card.figureMaxScale > 0)
    out.figureMaxScale = clamp(card.figureMaxScale, FIGURE_SCALE.min, FIGURE_SCALE.max);
  return out;
}

/** いまのデザインに、その配置を重ねたもの（小さなポスターの絵・のぞき見に使う） */
export function arrangePatch(d: DesignState, a: ArrangeLook): PreviewPatch {
  return {
    ...(a.layout ? { layout: a.layout } : {}),
    ...(a.blockScale ? { blockScale: a.blockScale } : {}),
    type: { scale: a.typeScale ?? d.type.scale },
    figure: { maxScale: a.figureMaxScale ?? d.figure.maxScale },
  };
}

/** この配置が、いまのポスターにそのまま当たっているか（「適用中」の印。だれかが動かしたら外れる） */
export function isArrangeApplied(d: DesignState, a: ArrangeLook): boolean {
  const near = (x: number | undefined, y: number) => x === undefined || Math.abs(x - y) < 1e-6;
  const scales = (v: Partial<Record<BlockId, number>> | undefined) => stable(Object.fromEntries(Object.entries(v ?? {}).filter(([, n]) => n !== 1)));
  return (
    (!a.layout || stable(a.layout) === stable(normalizeLayout(d.layout, d.layout))) &&
    scales(a.blockScale) === scales(d.blockScale) &&
    near(a.typeScale, d.type.scale) &&
    near(a.figureMaxScale, d.figure.maxScale)
  );
}

/** のぞき見（自分の画面だけ） */
export function peekArrange(ctx: AppContextX, label: string, a: ArrangeLook): void {
  const d = ctx.store.design.peek();
  ctx.tryOut({ label, patch: arrangePatch(d, a), apply: () => applyArrange(ctx, label, a), peek: true });
}

/** みんなのポスターに当てる */
export function applyArrange(ctx: AppContextX, label: string, a: ArrangeLook): void {
  const { store } = ctx;
  if (!store.canEdit.peek()) {
    ctx.toast({ text: '今は変更できません（閲覧のみ）', tone: 'info', ttl: 3000 });
    return;
  }
  try {
    store.applyArrangement(a, label);
  } catch (e) {
    console.warn('[ask] 配置を当てられなかった', e);
    ctx.toast({ text: '変更できませんでした。もう一度お試しください', tone: 'warn' });
    return;
  }
  endPeek(ctx);
  toastMine(ctx);
}
