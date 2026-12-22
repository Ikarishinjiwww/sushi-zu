/**
 * 「完成」かどうか。ロック（今は編集できない）とは別のこと:
 *   ホストが〔完成にする〕を押すと、「完成」という名前で保存 + ロックする。
 *   だから「完成」= ロック中で、いまのデザインが、いちばん新しい「完成」の保存と同じ。
 * ホストメニューの「編集をロック」だけでは完成にならない。完成のあとでホストがデザインを変えたら、もう一度〔完成にする〕。
 */
import { normalizeDesign, type DesignState } from '../../../contracts/design.ts';
import type { Snapshot } from '../../../contracts/room.ts';
import type { AppContextX } from '../../context.ts';
import { FINISH_NAME } from '../../room/events.ts';

/** キーの並びによらない文字にする（データベースを通ると並びが変わることがある）。jobs は見た目に関わらないので除く */
export function designKey(d: DesignState): string {
  const sort = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(sort)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.entries(v as Record<string, unknown>)
              .filter(([, x]) => x !== undefined)
              .sort(([a], [b]) => (a < b ? -1 : 1))
              .map(([k, x]) => [k, sort(x)]),
          )
        : v;
  const { jobs: _jobs, ...rest } = normalizeDesign(d, d) as DesignState & { jobs?: unknown };
  return JSON.stringify(sort(rest));
}

export function finishedFrom(locked: boolean, snaps: readonly Snapshot[], design: DesignState): boolean {
  if (!locked) return false;
  const last = snaps.filter((x) => !x.auto && x.name === FINISH_NAME).reduce<Snapshot | null>((a, b) => (!a || b.at > a.at ? b : a), null);
  if (!last) return false;
  try {
    return designKey(JSON.parse(last.design) as DesignState) === designKey(design);
  } catch {
    return false;
  }
}

export function isFinished(ctx: Pick<AppContextX, 'store'>): boolean {
  const { store } = ctx;
  return finishedFrom(store.meta.value?.locked === true, store.snapshots.value, store.design.value);
}
