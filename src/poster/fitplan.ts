/**
 * 「紙におさめる」の計算（DOM を持たない純粋な処理。測る関数は外からもらう）。
 *
 * はみ出しているデザインについて、いちばんおだやかな直し方を、測りながら探す。
 *   段 1: 文字（いまの倍率 → TYPE_SCALE.min、きざみごと）
 *   段 2: すき間（いまの値 → 0.9、0.02 きざみ。文字は段 1 のいちばん下）
 *   段 3: 図（いま見えている倍率 → FIGURE_SCALE.min、0.05 きざみ。文字・すき間はいちばん下）
 * 3 段を 1 本の列（おだやかな順）にならべ、はみ出しはこの列にそって減っていく（ふえない）ので、
 * 「おさまる、いちばん手前の形」を二分探索で探す。各段の中では「おさまる中で、いちばん変えない値」になる。
 *
 * 決まり:
 * - 「読める」= 本文が READABLE_MM.body 以上、かつ読む文字ぜんぶが READABLE_MM.small 以上（0.05mm の幅を許す）。
 *   読めない形は、勝手に選ばない（fits: true は、おさまって読める形だけ）。読めないがおさまる形は、えらぶ道として返す。
 * - 書体が読めきる前の測りもの（fontsReady = false）は使わない・覚えない（ちがう書体の幅で測った値なので）。
 * - 測る回数は多くても MAX_MEASURES。同じ形は 1 回だけ測る。
 * - 新しい呼び出しが来たら、古い計算はやめる（createFitPlanner）。
 */
import { FIGURE_SCALE, TYPE_SCALE, normalizeLayout } from '../contracts/design.ts';
import type { DesignState, LayoutPreset } from '../contracts/design.ts';
import { READABLE_MM } from '../contracts/poster.ts';
import type { PosterMetrics } from '../contracts/poster.ts';

export const DENSITY_RANGE = { min: 0.9, step: 0.02 } as const;
export const FIGURE_STEP = 0.05;
/** 1 回の計算で測る回数の上限（1 回 0.1〜0.2 秒） */
export const MAX_MEASURES = 28;
/** 読めるかの幅（mm）。px からの換算で 9.0 ちょうどが 8.996 と出るため */
export const READABLE_TOLERANCE_MM = 0.05;

const PX_CM = 0.02646;
const PX_MM = 25.4 / 96;
const r2 = (v: number) => Math.round(v * 100) / 100;

export type MeasureFn = (design: DesignState) => Promise<PosterMetrics | null>;

export interface FitKnobs {
  typeScale: number;
  density: number;
  figureMaxScale: number;
}

export interface FitChange {
  kind: 'type' | 'density' | 'figure';
  from: number;
  to: number;
  /** 「文字 12.2 → 10.6mm」「すき間 ふつう → 96%」「図 130% → 110%」 */
  text: string;
}

/** えらぶ道を当てるときの中身（どれも履歴 1 件で当たる） */
export type FitApply =
  /** store.applyFit（文字・すき間・図） */
  | { kind: 'knobs'; knobs: FitKnobs }
  /** store.setFlag('anata', false) */
  | { kind: 'anata' }
  /** store.applyPreset（ならべ方と、文字・図の大きさ） */
  | { kind: 'preset'; presetId: string; typeScale: number; figureMaxScale: number };

export interface FitOption {
  id: 'small' | 'anata' | 'preset' | 'landscape';
  label: string;
  fits: boolean;
  readable: boolean;
  /** はみ出し（cm、1 けた）。おさまるなら 0 以下 */
  overflowCm: number;
  minBodyMm: number;
  minTextMm: number;
  /**
   * これだけではおさまらないが、当てたあと〔紙におさめる〕（目もり）でおさまる。
   * シールの欄は、目もりといっしょに 1 回（履歴 1 件）では当てられないので、2 回に分ける。
   */
  thenFits?: boolean;
  apply: FitApply;
}

export type FitPlan =
  | { fits: true; readable: true; knobs: FitKnobs; changes: FitChange[]; overflowY: number }
  | {
      fits: false;
      /** 3 段を全部使った形と、そのはみ出し（px） */
      best: { knobs: FitKnobs; overflowY: number; overflowCm: number; readable: boolean };
      options: FitOption[];
    };

export interface PlanOptions {
  /** ならべ方の一覧（さいしょのならべ方・よこにもどす、の道に使う） */
  presets?: LayoutPreset[];
  /** true を返したら、そこでやめる（null を返す） */
  cancelled?: () => boolean;
  maxMeasures?: number;
}

export function readable(m: Pick<PosterMetrics, 'minBodyMm' | 'minTextMm'>): boolean {
  const ok = (v: number, min: number) => !Number.isFinite(v) || v <= 0 || v >= min - READABLE_TOLERANCE_MM;
  return ok(m.minBodyMm, READABLE_MM.body) && ok(m.minTextMm, READABLE_MM.small);
}

export function overflowCmOf(px: number): number {
  return Math.round(px * PX_CM * 10) / 10;
}

/** 文字の倍率 → 本文の大きさ（mm、1 けた。本文 40px が倍率 1） */
export function bodyMmText(scale: number): string {
  return (Math.round(40 * PX_MM * scale * 10) / 10).toFixed(1);
}

export function densityLabel(v: number): string {
  return Math.abs(v - 1) < 0.005 ? 'ふつう' : `${Math.round(v * 100)}%`;
}

export function changeList(from: FitKnobs, to: FitKnobs): FitChange[] {
  const out: FitChange[] = [];
  if (Math.abs(from.typeScale - to.typeScale) > 1e-6)
    out.push({ kind: 'type', from: from.typeScale, to: to.typeScale, text: `文字 ${bodyMmText(from.typeScale)} → ${bodyMmText(to.typeScale)}mm` });
  if (Math.abs(from.density - to.density) > 1e-6)
    out.push({ kind: 'density', from: from.density, to: to.density, text: `すき間 ${densityLabel(from.density)} → ${densityLabel(to.density)}` });
  if (Math.abs(from.figureMaxScale - to.figureMaxScale) > 1e-6)
    out.push({ kind: 'figure', from: from.figureMaxScale, to: to.figureMaxScale, text: `図 ${Math.round(from.figureMaxScale * 100)}% → ${Math.round(to.figureMaxScale * 100)}%` });
  return out;
}

/** 高さに効かないもの（絵）を除いた、形の鍵 */
export function planKey(d: DesignState): string {
  const { stickers: _s, slots: _sl, ...rest } = d;
  return JSON.stringify(rest);
}

function withKnobs(d: DesignState, k: FitKnobs): DesignState {
  return { ...d, type: { scale: k.typeScale }, theme: { ...d.theme, density: k.density }, figure: { maxScale: k.figureMaxScale } };
}

/** 見えている図の倍率（図が紙の幅で決まっていて上限より小さいときは、上限を下げても変わらない） */
function visibleFigure(d: DesignState, m: PosterMetrics | null): number {
  if (!m || !(m.figureScale > 0)) return 0;
  return Math.min(d.figure.maxScale, m.figureScale);
}

/**
 * おだやかな順の列。each = 段 1 → 段 2 → 段 3。
 * withDensity = false なら段 2 を飛ばす（ならべ方の道: applyPreset はすき間を変えられない）。
 */
export function knobLadder(start: FitKnobs, figVisible: number, withDensity = true): FitKnobs[] {
  const out: FitKnobs[] = [];
  let t = r2(start.typeScale);
  const tMin = TYPE_SCALE.min;
  for (let s = r2(t - TYPE_SCALE.step); s > tMin + 1e-6; s = r2(s - TYPE_SCALE.step)) out.push({ ...start, typeScale: s });
  if (t > tMin + 1e-6) out.push({ ...start, typeScale: tMin });
  // 段 2・段 3 では、文字は段 1 のいちばん下
  if (t > tMin) t = tMin;
  let dens = r2(start.density);
  if (withDensity) {
    for (let v = r2(dens - DENSITY_RANGE.step); v > DENSITY_RANGE.min + 1e-6; v = r2(v - DENSITY_RANGE.step)) out.push({ typeScale: t, density: v, figureMaxScale: start.figureMaxScale });
    if (dens > DENSITY_RANGE.min + 1e-6) out.push({ typeScale: t, density: DENSITY_RANGE.min, figureMaxScale: start.figureMaxScale });
    if (dens > DENSITY_RANGE.min) dens = DENSITY_RANGE.min;
  }
  if (figVisible > 0) {
    const fMin = FIGURE_SCALE.min;
    const f0 = r2(Math.min(start.figureMaxScale, figVisible));
    for (let f = r2(f0 - FIGURE_STEP); f > fMin + 1e-6; f = r2(f - FIGURE_STEP)) out.push({ typeScale: t, density: dens, figureMaxScale: f });
    if (f0 > fMin + 1e-6) out.push({ typeScale: t, density: dens, figureMaxScale: fMin });
  }
  return out;
}

class Stop extends Error {}

/** 測る係をつつむ（同じ形は 1 回だけ・回数の上限・打ち切り・書体が読めていない値は捨てる） */
function meter(measure: MeasureFn, opts: PlanOptions) {
  const memo = new Map<string, PosterMetrics>();
  const max = opts.maxMeasures ?? MAX_MEASURES;
  let count = 0;
  const run = async (d: DesignState): Promise<PosterMetrics | null> => {
    const key = planKey(d);
    const hit = memo.get(key);
    if (hit) return hit;
    if (opts.cancelled?.()) throw new Stop();
    if (count >= max) return null;
    count += 1;
    let m: PosterMetrics | null = null;
    try {
      m = await measure(d);
    } catch {
      m = null;
    }
    if (opts.cancelled?.()) throw new Stop();
    // 測れなかった・書体が読めていない値は、ないものとする（覚えない）
    if (!m || !m.fontsReady || !Number.isFinite(m.overflowY)) throw new Stop();
    memo.set(key, m);
    return m;
  };
  return { run, count: () => count };
}

/** 列の中で、おさまるいちばん手前を探す（二分探索）。見つからなければ -1。上限に当たれば null */
async function firstFit(base: DesignState, ladder: FitKnobs[], run: (d: DesignState) => Promise<PosterMetrics | null>): Promise<{ i: number; m: PosterMetrics | null; lastM: PosterMetrics | null } | null> {
  if (!ladder.length) return { i: -1, m: null, lastM: null };
  const last = ladder.length - 1;
  const mLast = await run(withKnobs(base, ladder[last]!));
  if (!mLast) return null;
  if (mLast.overflowY > 0) return { i: -1, m: null, lastM: mLast };
  let lo = -1; // おさまらない（-1 = いまの形）
  let hi = last; // おさまる
  let mHi = mLast;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    const m = await run(withKnobs(base, ladder[mid]!));
    if (!m) break;
    if (m.overflowY <= 0) {
      hi = mid;
      mHi = m;
    } else lo = mid;
  }
  return { i: hi, m: mHi, lastM: mLast };
}

function option(id: FitOption['id'], label: string, m: PosterMetrics, apply: FitApply): FitOption {
  return { id, label, fits: m.overflowY <= 0, readable: readable(m), overflowCm: overflowCmOf(m.overflowY), minBodyMm: m.minBodyMm, minTextMm: m.minTextMm, apply };
}

const sameLayout = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * いちばんおだやかな直し方を探す。打ち切られた・測れなかったら null。
 * design は、いまのデザイン（はみ出しているもの）。
 */
export async function planFit(design: DesignState, measure: MeasureFn, opts: PlanOptions = {}): Promise<FitPlan | null> {
  const { run } = meter(measure, opts);
  try {
    const m0 = await run(design);
    if (!m0) return null;
    const start: FitKnobs = { typeScale: design.type.scale, density: design.theme.density, figureMaxScale: design.figure.maxScale };
    if (m0.overflowY <= 0 && readable(m0)) return { fits: true, readable: true, knobs: start, changes: [], overflowY: m0.overflowY };
    const ladder = knobLadder(start, visibleFigure(design, m0));
    const found = await firstFit(design, ladder, run);
    if (!found) return null;
    const bestKnobs = ladder.length ? ladder[ladder.length - 1]! : start;
    const mBest = found.lastM ?? m0;
    if (found.i >= 0 && found.m && readable(found.m)) {
      const knobs = ladder[found.i]!;
      return { fits: true, readable: true, knobs, changes: changeList(start, knobs), overflowY: found.m.overflowY };
    }

    // ── 目もりだけでは、おさまって読める形が無い。えらぶ道を、それぞれ測って返す
    const options: FitOption[] = [];
    if (found.i >= 0 && found.m) {
      // おさまるが、読める大きさを割る（組員がわかって選ぶときだけ）
      options.push(option('small', 'このまま小さくしておさめる', found.m, { kind: 'knobs', knobs: ladder[found.i]! }));
    }
    if (design.flags.anata) {
      // シールの欄をしまう（いまの目もりのまま。履歴 1 件で当たるように、ほかは変えない）
      const nd: DesignState = { ...design, flags: { ...design.flags, anata: false } };
      const m = await run(nd);
      if (m) {
        const o = option('anata', 'シールの欄をしまう', m, { kind: 'anata' });
        if (!o.fits && ladder.length) {
          // しまったうえで目もりを端まで使えば、おさまって読めるか
          const mb = await run(withKnobs(nd, bestKnobs));
          if (mb && mb.overflowY <= 0 && readable(mb)) o.thenFits = true;
        }
        options.push(o);
      }
    }
    const presets = opts.presets ?? [];
    const presetOption = async (id: 'preset' | 'landscape', label: string, p: LayoutPreset) => {
      // applyPreset は文字・図の大きさもいっしょに当てられる（すき間は変えられない）。おさまる、いちばん大きい文字を探す
      const pd: DesignState = {
        ...design,
        orientation: p.orientation,
        layout: normalizeLayout(p.layout, design.layout),
        type: { scale: p.type?.scale ?? design.type.scale },
        figure: { maxScale: p.figure?.maxScale ?? design.figure.maxScale },
      };
      const mp = await run(pd);
      if (!mp) return;
      const k0: FitKnobs = { typeScale: pd.type.scale, density: design.theme.density, figureMaxScale: pd.figure.maxScale };
      let pick: { knobs: FitKnobs; m: PosterMetrics } = { knobs: k0, m: mp };
      if (mp.overflowY > 0) {
        const lad = knobLadder(k0, visibleFigure(pd, mp), false);
        const f = await firstFit(pd, lad, run);
        if (f && f.i >= 0 && f.m) pick = { knobs: lad[f.i]!, m: f.m };
        else if (f?.lastM && lad.length) pick = { knobs: lad[lad.length - 1]!, m: f.lastM };
      }
      options.push(option(id, label, pick.m, { kind: 'preset', presetId: p.id, typeScale: pick.knobs.typeScale, figureMaxScale: pick.knobs.figureMaxScale }));
    };
    const own = presets.find((p) => p.orientation === design.orientation);
    if (own && !sameLayout(normalizeLayout(own.layout, design.layout), design.layout)) await presetOption('preset', 'さいしょのならべ方にもどす', own);
    if (design.orientation === 'portrait') {
      const yoko = presets.find((p) => p.orientation === 'landscape');
      if (yoko) await presetOption('landscape', 'よこにもどす', yoko);
    }
    return {
      fits: false,
      best: { knobs: bestKnobs, overflowY: mBest.overflowY, overflowCm: overflowCmOf(mBest.overflowY), readable: readable(mBest) },
      options,
    };
  } catch (e) {
    if (e instanceof Stop) return null;
    return null;
  }
}

/**
 * 呼ぶ側が持つ「おさめ方さがし」。同じ形の答えは覚えておき、同じ形をいま探していれば同じ約束を返す。
 * ちがう形の新しい呼び出しが来たら、古い計算はやめる（null を返す）。
 */
export function createFitPlanner(measure: MeasureFn, opts: Omit<PlanOptions, 'cancelled'> = {}) {
  const memo = new Map<string, FitPlan>();
  let token = 0;
  let inflight: { key: string; p: Promise<FitPlan | null> } | null = null;
  return {
    peek(design: DesignState): FitPlan | null {
      return memo.get(planKey(design)) ?? null;
    },
    plan(design: DesignState): Promise<FitPlan | null> {
      const key = planKey(design);
      const hit = memo.get(key);
      if (hit) return Promise.resolve(hit);
      if (inflight && inflight.key === key) return inflight.p;
      const my = (token += 1);
      const p = planFit(design, measure, { ...opts, cancelled: () => my !== token }).then((r) => {
        if (r && my === token) {
          memo.set(key, r);
          if (memo.size > 30) memo.delete(memo.keys().next().value as string);
        }
        if (inflight?.p === p) inflight = null;
        return my === token ? r : null;
      });
      inflight = { key, p };
      return p;
    },
  };
}
