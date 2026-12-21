/**
 * 写真の画面（切り抜き）を、使うときに読みこむ（別の小さなファイルに分ける。はじめの読みこみを軽く）。
 */
import type { ComponentType } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { loadCutoutSheet, type CutoutSheetProps } from '../seams.ts';

/** 写真の画面の部品。want が true になってから読む。読めるまでは null */
export function useCutoutSheet(want: boolean): ComponentType<CutoutSheetProps> | null {
  const [C, setC] = useState<ComponentType<CutoutSheetProps> | null>(null);
  useEffect(() => {
    if (!want || C) return;
    let alive = true;
    void loadCutoutSheet().then((c) => alive && c && setC(() => c));
    return () => {
      alive = false;
    };
  }, [want]);
  return C;
}
