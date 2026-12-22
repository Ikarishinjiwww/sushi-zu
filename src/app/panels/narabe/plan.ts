/**
 * 「紙におさめる」を画面から使う口。ならべるのパネルと、はみ出しのお知らせが、同じものを使う
 * （同じ形なら同じ答え・同じ計算をいっしょに待つ。ちがう形が来たら古い計算はやめる）。
 *
 * 測るのは、この端末の内容包で（どこにも送らない）。絵は高さに効かないので描かない。
 */
import type { ContentPack } from '../../../contracts/content.ts';
import type { DesignState, LayoutPreset } from '../../../contracts/design.ts';
import type { PosterMetrics } from '../../../contracts/poster.ts';
import type { RoomStore } from '../../../contracts/store.ts';
import { presetByIdFor, presetsFor } from '../../../presets/layouts.ts';
import { createFitPlanner, planKey, type FitApply, type FitPlan } from '../../../poster/fitplan.ts';
import type { PosterProbeEx } from '../../../poster/probe.ts';
import type { AppContextX } from '../../context.ts';

type Planner = ReturnType<typeof createFitPlanner>;
const planners = new WeakMap<object, WeakMap<ContentPack, Planner>>();

function plannerFor(probe: PosterProbeEx, pack: ContentPack): Planner {
  let byPack = planners.get(probe);
  if (!byPack) planners.set(probe, (byPack = new WeakMap()));
  let p = byPack.get(pack);
  if (!p) {
    p = createFitPlanner(
      async (d: DesignState): Promise<PosterMetrics | null> => {
        try {
          const r = await probe.render({ ...d, stickers: {}, slots: {} }, { pack, purpose: 'fitplan' });
          return r.cancelled ? null : r.metrics;
        } catch {
          return null;
        }
      },
      { presets: presetsFor(pack) },
    );
    byPack.set(pack, p);
  }
  return p;
}

/** そのデザインのおさめ方。測る係が無い・打ち切られた・測れなかったら null */
export function planFor(ctx: AppContextX, design: DesignState): Promise<FitPlan | null> {
  const probe = ctx.probe.peek() as PosterProbeEx | null;
  if (!probe) return Promise.resolve(null);
  return plannerFor(probe, ctx.packs.pack.peek()).plan(design);
}

/** もう答えが出ていれば、それ（待たない） */
export function plannedFor(ctx: AppContextX, design: DesignState): FitPlan | null {
  const probe = ctx.probe.peek() as PosterProbeEx | null;
  if (!probe) return null;
  return plannerFor(probe, ctx.packs.pack.peek()).peek(design);
}

export { planKey };

const packNo = new WeakMap<object, number>();
let packSeq = 0;
/** 収まりの答えの鍵: デザインと、文（道具の中で文を直すと、デザインが同じでも収まりが変わる） */
export function fitStateKey(ctx: AppContextX, d: DesignState, pack: ContentPack = ctx.packs.pack.peek()): string {
  let n = packNo.get(pack);
  if (!n) packNo.set(pack, (n = packSeq += 1));
  return `${n}|${planKey(d)}`;
}

/**
 * 〔紙におさめる〕: 見つけた目もりを 1 回で当てる（履歴 1 件・「紙におさめた」）。
 * applyLook ではなく applyFit を使う（ふんいきを変えたことにしない。ほかの人には「〇〇が 紙におさめた」と出る）。
 */
export function applyPlanKnobs(store: RoomStore, knobs: { typeScale: number; density: number; figureMaxScale: number }): void {
  store.applyFit({ typeScale: knobs.typeScale, density: knobs.density, figureMaxScale: knobs.figureMaxScale });
}

/** えらぶ道を当てる（どれも履歴 1 件。「もどす」1 回で前の形に返る） */
export function applyOption(store: RoomStore, a: FitApply, pack?: ContentPack | null): void {
  if (a.kind === 'knobs') applyPlanKnobs(store, a.knobs);
  else if (a.kind === 'anata') store.setFlag('anata', false);
  else {
    const p = presetByIdFor(pack, a.presetId);
    if (p) store.applyPreset({ ...p, type: { scale: a.typeScale }, figure: { maxScale: a.figureMaxScale } });
  }
}

/**
 * 向きのレイアウトを、見こみの答え（文字・余白・図）ごと 1 回の書きこみで当てる（履歴 1 件。「元に戻す」1 回で全部戻る）。
 * 余白は、店の applyPreset の 2 つ目の引数 { density } で同じ書きこみに入れる。
 * density を渡さないときは、今までと同じ applyPreset(preset)。
 */
export function applyPresetWith(store: RoomStore, preset: LayoutPreset, density?: number): void {
  if (density === undefined || !Number.isFinite(density)) {
    store.applyPreset(preset);
    return;
  }
  store.applyPreset(preset, { density });
}
