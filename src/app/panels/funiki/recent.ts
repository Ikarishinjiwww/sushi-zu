/**
 * 「さっきまでのスタイル」: この画面を開いてから、全員のポスターに当たった見た目（新しい順）。
 * 見比べは、ここと〔元に戻す〕でする（「反映前と比べる」のかわり）。
 * この端末だけが覚える（読みこみ直したら空から）。だれが当てたかは、そのときのいちばん新しい履歴から読む。
 */
import { effect, signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { ThemeTokens } from '../../../contracts/design.ts';
import type { AppContextX } from '../../context.ts';
import { sameTokens } from '../../parts/draft.ts';

export interface RecentLook {
  theme: ThemeTokens;
  typeScale: number;
  /** 当てた人（分からなければ null） */
  by: string | null;
  at: number;
}

const KEEP = 12;
const lists = new WeakMap<AppContextX, ReadonlySignal<RecentLook[]>>();

/** 記録を始める（2 回目からは同じものを返す）。ctx が生きているあいだ見はる（軽い） */
export function recentLooks(ctx: AppContextX): ReadonlySignal<RecentLook[]> {
  const hit = lists.get(ctx);
  if (hit) return hit;
  const list = signal<RecentLook[]>([]);
  lists.set(ctx, list);
  effect(() => {
    const d = ctx.store.design.value;
    const cur = list.peek();
    const top = cur[0];
    if (top && sameTokens(top.theme, d.theme, ['density'])) return;
    let by: string | null = null;
    try {
      const h = ctx.store.history.peek()[0];
      if (h && h.kind === 'theme') by = h.by;
    } catch {
      by = null;
    }
    // 最初の 1 件（開いたときの見た目）は、だれが当てたか言わない
    list.value = [{ theme: d.theme, typeScale: d.type.scale, by: top ? by : null, at: Date.now() }, ...cur].slice(0, KEEP);
  });
  return list;
}

/** 出すもの: いま当たっているものを除き、同じ見た目は新しいほうだけ、4 つまで */
export function recentToShow(list: readonly RecentLook[], current: ThemeTokens, max = 4): RecentLook[] {
  const out: RecentLook[] = [];
  for (const r of list) {
    if (sameTokens(r.theme, current, ['density'])) continue;
    if (out.some((o) => sameTokens(o.theme, r.theme, ['density']))) continue;
    out.push(r);
    if (out.length >= max) break;
  }
  return out;
}
