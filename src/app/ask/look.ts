/**
 * 見た目をためすときの「おさまる文字の大きさ」さがしと、ためし中の始め方（ふんいき・ことばの案・ならべ方が使う）。
 *
 * 決まり:
 * - 測る係（probe）があれば、ためす前に、紙におさまるいちばん大きい文字の倍率をさがす（この端末の内容包で。どこにも送らない）
 * - 900ms で終わらなければ、先に今の大きさでためしを見せ、わかったら差しかえる（そのあいだ、ためし中が自分のままなら）
 * - 測る係が無ければ、今の大きさのまま（おさまりの目もりが、はみ出しを正しく出す）
 * - 何度も押されたら、最後に押したものだけを使う
 */
import { signal } from '@preact/signals';
import type { ReadonlySignal, Signal } from '@preact/signals';
import type { ContentPack } from '../../contracts/content.ts';
import type { DesignState, LayoutPreset } from '../../contracts/design.ts';
import { normalizeLayout } from '../../contracts/design.ts';
import type { PreviewPatch, TryState } from '../../contracts/app.ts';
import type { AppContextX } from '../context.ts';
import type { PosterProbeEx } from '../../poster/index.ts';
import { lookTrialLabel, presetTrialLabel, stepsDown, type Look } from './logic.ts';

export interface FitAnswer {
  typeScale: number;
  fits: boolean;
  overflowY: number;
}

const cache = new WeakMap<ContentPack, Map<string, FitAnswer>>();
const FIT_TIMEOUT_MS = 12000;

function fitKey(d: DesignState): string {
  // 絵は高さに効かない
  const { stickers: _s, slots: _sl, ...rest } = d;
  return JSON.stringify(rest);
}

/** おさまる文字の倍率。測る係が無い・時間切れなら null、新しい呼び出しに打ち切られたら 'cancelled' */
export async function fitFor(ctx: AppContextX, design: DesignState, purpose = 'trial'): Promise<FitAnswer | null | 'cancelled'> {
  const probe = ctx.probe.peek();
  if (!probe) return null;
  const pack = ctx.packs.pack.peek();
  let memo = cache.get(pack);
  if (!memo) cache.set(pack, (memo = new Map()));
  const key = fitKey(design);
  const hit = memo.get(key);
  if (hit) return hit;
  try {
    const r = (await Promise.race([
      (probe as PosterProbeEx).fitTypeScale(design, pack, { purpose }),
      new Promise<null>((res) => setTimeout(() => res(null), FIT_TIMEOUT_MS)),
    ])) as (FitAnswer & { cancelled?: boolean }) | null;
    if (!r) return null;
    if (r.cancelled) return 'cancelled';
    if (!Number.isFinite(r.typeScale) || !Number.isFinite(r.overflowY)) return null;
    const ans = { typeScale: r.typeScale, fits: !!r.fits, overflowY: r.overflowY };
    memo.set(key, ans);
    if (memo.size > 60) memo.delete(memo.keys().next().value as string);
    return ans;
  } catch {
    return null;
  }
}

/** 測る係で、そのデザインのはみ出し（px）を測る。測れなければ null */
export async function overflowOf(ctx: AppContextX, design: DesignState, purpose: string): Promise<number | null> {
  const probe = ctx.probe.peek();
  if (!probe) return null;
  try {
    const r = (await probe.render(design, { pack: ctx.packs.pack.peek(), purpose } as Parameters<typeof probe.render>[1])) as { metrics: { overflowY: number } | null; cancelled?: boolean };
    if (r.cancelled || !r.metrics || !Number.isFinite(r.metrics.overflowY)) return null;
    return r.metrics.overflowY;
  } catch {
    return null;
  }
}

// ───── いま「あわせている」もの（カードにくるくるを出す） ─────

const pendingMap = new WeakMap<AppContextX, Signal<string | null>>();
function pendingOf(ctx: AppContextX): Signal<string | null> {
  let s = pendingMap.get(ctx);
  if (!s) pendingMap.set(ctx, (s = signal<string | null>(null)));
  return s;
}
export function fittingKey(ctx: AppContextX): ReadonlySignal<string | null> {
  return pendingOf(ctx);
}

let seq = 0;

interface TrialPlan {
  /** 押したもの（くるくるを出す場所の印） */
  key: string;
  /** 文字の大きさのほかの変更 */
  patch: PreviewPatch;
  /** 文字の倍率をここから下げてさがす */
  startScale: number;
  label: (lowered: number, fits: boolean | null, checking: boolean) => string;
  apply: (scale: number, lowered: number, fits: boolean | null) => void;
  /** ならびの前・次（ためしの帯の〔‹〕〔›〕と ← →） */
  step?: TryState['step'];
}

/**
 * ならびの i 番目をためすための「前・次」。端ではその側を省く。
 * go(j) は j 番目をためす（呼ばれた側が tryOut で差しかえる）。
 */
export function stepAt(i: number, n: number, go: (j: number) => void): TryState['step'] | undefined {
  if (!(n > 1) || i < 0 || i >= n) return undefined;
  return {
    prev: i > 0 ? () => go(i - 1) : undefined,
    next: i < n - 1 ? () => go(i + 1) : undefined,
    at: `${i + 1} / ${n}`,
  };
}

/** 文字の大きさをあわせてから、ためし中にする */
async function startFittedTrial(ctx: AppContextX, plan: TrialPlan): Promise<void> {
  const my = (seq += 1);
  const pending = pendingOf(ctx);
  const before = ctx.trying.peek();
  const d = ctx.store.design.peek();
  const design: DesignState = {
    ...d,
    ...(plan.patch as Partial<DesignState>),
    layout: plan.patch.layout ? normalizeLayout(plan.patch.layout, d.layout) : d.layout,
    type: { scale: plan.startScale },
  };

  let shown: (() => void) | null = null;
  const show = (scale: number, fits: boolean | null, checking: boolean) => {
    const lowered = stepsDown(plan.startScale, scale);
    const apply = () => plan.apply(scale, lowered, fits);
    shown = apply;
    ctx.tryOut({ label: plan.label(lowered, fits, checking), patch: { ...plan.patch, type: { scale } }, apply, ...(plan.step ? { step: plan.step } : {}) });
  };
  // パネルを替えたら（ミッションが進んだら）、あとから届いた答えでためしを始めない
  const panelAtStart = ctx.panel.peek();
  const stillMine = () => my === seq && ctx.panel.peek() === panelAtStart;

  if (!ctx.probe.peek()) {
    show(plan.startScale, null, false);
    return;
  }
  pending.value = plan.key;
  let early = false;
  const timer = setTimeout(() => {
    // 待たせすぎない: 先に見せて、あとで差しかえる
    if (!stillMine()) return;
    const now = ctx.trying.peek();
    if (now !== before && now !== null && !isOurs(now)) return;
    early = true;
    show(plan.startScale, null, true);
  }, 900);
  const isOurs = (t: { apply: () => void } | null) => !!t && t.apply === shown;
  try {
    const ans = await fitFor(ctx, design);
    clearTimeout(timer);
    if (!stillMine() || ans === 'cancelled') return;
    // ほかのものをためしはじめていたら、じゃましない
    const now = ctx.trying.peek();
    if (early ? !isOurs(now) : now !== before) return;
    if (!ans) show(plan.startScale, null, false);
    else show(ans.typeScale, ans.fits, false);
  } finally {
    if (my === seq) pending.value = null;
  }
}

/** 見た目（テーマと大きさ）をためす。当てるときは applyLook（履歴 1 件） */
export function tryLook(ctx: AppContextX, opts: { key: string; name: string; look: Look; step?: TryState['step'] }): Promise<void> {
  const { store } = ctx;
  const d = store.design.peek();
  const start = opts.look.typeScale ?? d.type.scale;
  const fig = opts.look.figureMaxScale ?? d.figure.maxScale;
  return startFittedTrial(ctx, {
    key: opts.key,
    startScale: start,
    patch: { theme: opts.look.theme, figure: { maxScale: fig } },
    step: opts.step,
    label: (lowered, fits, checking) => lookTrialLabel(opts.name, lowered, fits, checking),
    apply: (scale, lowered, fits) => {
      const cur = store.design.peek();
      const look: { theme: typeof opts.look.theme; typeScale?: number; figureMaxScale?: number } = { theme: opts.look.theme };
      if (Math.abs(scale - cur.type.scale) > 1e-6) look.typeScale = scale;
      if (Math.abs(fig - cur.figure.maxScale) > 1e-6) look.figureMaxScale = fig;
      store.applyLook(look, opts.name);
      if (lowered > 0) ctx.toast({ text: lowered === 1 ? 'おさまるように、文字を1段小さくした' : `おさまるように、文字を${lowered}段小さくした`, tone: 'info', ttl: 6000 });
      if (fits === false) ctx.toast({ text: 'まだ紙からはみ出している。「ならべる」で直せる', tone: 'warn', ttl: 7000 });
    },
  });
}

/** ならべ方をためす。当てるときは applyPreset（文字の大きさはおさまるものに） */
export function tryPreset(ctx: AppContextX, preset: LayoutPreset, step?: TryState['step']): Promise<void> {
  const { store } = ctx;
  const d = store.design.peek();
  const start = preset.type?.scale ?? d.type.scale;
  const figure = preset.figure ?? d.figure;
  const layout = normalizeLayout(preset.layout, d.layout);
  return startFittedTrial(ctx, {
    key: `preset:${preset.id}`,
    startScale: start,
    patch: { orientation: preset.orientation, layout, figure: { maxScale: figure.maxScale } },
    step,
    label: (lowered, fits, checking) => presetTrialLabel(preset.name, lowered, fits, checking),
    apply: (scale) => {
      store.applyPreset({ ...preset, type: { scale }, figure: { maxScale: figure.maxScale } });
    },
  });
}
