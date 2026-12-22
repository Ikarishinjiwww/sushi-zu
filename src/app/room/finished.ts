/** 「完成」しているか（ただのロックとは別）。判定は仕上げのタブと同じ 1 つ（役 P2 の finishedFrom）。signal を読むので、描く側で呼べる */
import type { RoomStore } from '../../contracts/store.ts';
import { finishedFrom } from '../panels/shiage/finished.ts';

export function isFinished(store: Pick<RoomStore, 'meta' | 'snapshots' | 'design'>): boolean {
  return finishedFrom(store.meta.value?.locked === true, store.snapshots.value, store.design.value);
}
