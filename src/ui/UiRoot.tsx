import type { ComponentChildren, CSSProperties } from 'preact';
import { useEffect } from 'preact/hooks';
import { ensureUiFonts } from './fonts.ts';
import { syncLayerMotion } from './layer.ts';
import { cx } from './util.ts';

export interface UiRootProps {
  children: ComponentChildren;
  /** 動き: 'reduce' = 減らす / 'full' = OS の設定にかかわらず動かす / 無し = OS にしたがう */
  motion?: 'reduce' | 'full' | null;
  class?: string;
  style?: CSSProperties;
  /** 案内の「いま」の行の名前（data-guide-now）。押す場所 [data-guide] に静かな光の輪が付く */
  guideNow?: string | null;
}

/**
 * 部品の根。トークン（CSS 変数）と書体をここで効かせる。画面の外側に 1 つだけ置く。
 * 書体の <link> は、描かれたときに 1 回だけ足す（import しただけでは何もしない）。
 */
export function UiRoot({ children, motion, class: cls, style, guideNow }: UiRootProps) {
  useEffect(() => {
    ensureUiFonts();
  }, []);
  useEffect(() => {
    syncLayerMotion(motion ?? null);
  }, [motion]);
  return (
    <div class={cx('ui-root', cls)} data-motion={motion ?? undefined} data-guide-now={guideNow ?? undefined} style={style}>
      {children}
    </div>
  );
}
