/**
 * 「さわって変える」の下書き（この端末だけ）。下書きは「ためし中」として舞台に出る。
 * - 最初に何か選ぶと、ためし中（「ふんいきを少し変える」）が始まる。もとは、いま見えているふんいき
 *   （ほかの案をためしているなら、その案。文字と図の大きさもそのまま引きつぐ）
 * - 選ぶたびに下書きを applyChoice（sanitizeTheme）で直して、ためし中を新しくする
 * - 「みんなに当てる」で applyTheme（大きさも変えていれば applyLook）。名前は もとの名前＋「＋」
 * - ためし中がほかのものに替わる・やめると、下書きも消える
 */
import { batch, signal } from '@preact/signals';
import type { Signal } from '@preact/signals';
import type { ThemeTokens } from '../../contracts/design.ts';
import type { AppContextX } from '../context.ts';
import { applyChoice, plusName, type DraftResult, type ThemePatch } from './draft.ts';

export const DRAFT_LABEL = 'ふんいきを少し変える';

interface Draft {
  theme: ThemeTokens;
  /** 文字の倍率（変えていなければ null） */
  typeScale: number | null;
  figureMaxScale: number | null;
  /** もとの名前 */
  name: string;
}

const drafts = new WeakMap<AppContextX, Signal<Draft | null>>();
function slot(ctx: AppContextX): Signal<Draft | null> {
  let s = drafts.get(ctx);
  if (!s) drafts.set(ctx, (s = signal<Draft | null>(null)));
  return s;
}

/** いま生きている下書き（ためし中が下書きのとき）。signal を読むので、描くときに呼べば変わると描き直る */
export function liveDraft(ctx: AppContextX): Draft | null {
  const d = slot(ctx).value;
  const t = ctx.trying.value;
  return d && t && t.patch.theme === d.theme ? d : null;
}

/** いま舞台に見えているふんいきと文字の倍率（下書き → ためし中 → 部屋） */
export function shownLook(ctx: AppContextX): { theme: ThemeTokens; typeScale: number } {
  const d = liveDraft(ctx);
  const t = ctx.trying.value;
  const design = ctx.store.design.value;
  if (d) return { theme: d.theme, typeScale: d.typeScale ?? t?.patch.type?.scale ?? design.type.scale };
  return { theme: t?.patch.theme ?? design.theme, typeScale: t?.patch.type?.scale ?? design.type.scale };
}

function begin(ctx: AppContextX): Draft {
  const live = liveDraft(ctx);
  if (live) return live;
  const t = ctx.trying.peek();
  const design = ctx.store.design.peek();
  const theme = t?.patch.theme ?? design.theme;
  return {
    theme,
    typeScale: t?.patch.theme && t.patch.type ? t.patch.type.scale : null,
    figureMaxScale: t?.patch.theme && t.patch.figure ? t.patch.figure.maxScale : null,
    name: theme.name,
  };
}

function show(ctx: AppContextX, d: Draft): void {
  // 下書きと ためし中 を同時に替える（途中の、どちらも合っていない形を描かない）
  batch(() => showNow(ctx, d));
}

function showNow(ctx: AppContextX, d: Draft): void {
  const s = slot(ctx);
  s.value = d;
  const { store } = ctx;
  ctx.tryOut({
    label: DRAFT_LABEL,
    patch: {
      theme: d.theme,
      ...(d.typeScale !== null ? { type: { scale: d.typeScale } } : {}),
      ...(d.figureMaxScale !== null ? { figure: { maxScale: d.figureMaxScale } } : {}),
    },
    apply: () => {
      const cur = store.design.peek();
      const name = plusName(d.name);
      const theme: ThemeTokens = { ...d.theme, id: 'custom', name };
      const typeScale = d.typeScale !== null && Math.abs(d.typeScale - cur.type.scale) > 1e-6 ? d.typeScale : undefined;
      const figureMaxScale = d.figureMaxScale !== null && Math.abs(d.figureMaxScale - cur.figure.maxScale) > 1e-6 ? d.figureMaxScale : undefined;
      if (typeScale !== undefined || figureMaxScale !== undefined) store.applyLook({ theme, typeScale, figureMaxScale }, name);
      else store.applyTheme(theme, name);
      if (s.peek() === d) s.value = null;
    },
  });
}

/** 選んだもの（テーマの一部）を下書きに足す */
export function choose(ctx: AppContextX, patch: ThemePatch): DraftResult {
  const d = begin(ctx);
  const r = applyChoice(d.theme, patch);
  show(ctx, { ...d, theme: r.theme });
  return r;
}

/** 本文の大きさ（文字の倍率）を下書きに */
export function chooseTypeScale(ctx: AppContextX, scale: number): void {
  const d = begin(ctx);
  // 同じテーマの object のままだと、ためし中が下書きと見なされないので、写しを作る
  show(ctx, { ...d, theme: { ...d.theme }, typeScale: scale });
}
