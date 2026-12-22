/**
 * 向きのカードに、選ぶ前に出す正直な見こみ（案内の設計 3 章「レイアウト」）。
 * 文は src/app/guide の orientationOutlook が決める。ここは色と形だけ:
 *   標準 = ミント / 1 段階小さく = 灰 / かなり小さく = レモン / 入りきらない = 赤みの霧
 */
import { Icon, type IconName } from '../art/icons.tsx';
import { cx } from '../util.ts';
import type { OutlookView } from './types.ts';
import s from './guide.module.css';

export interface OutlookBadgeProps {
  /** 見こみ（null なら何も描かない: 測れていないときは何も言わない） */
  outlook: OutlookView | null;
  class?: string;
  'data-testid'?: string;
}

/** 見こみの強さ（色の決まり）。カードの側で、主ボタンの色にするかどうかにも使える */
export function outlookTone(o: OutlookView): 'ok' | 'small' | 'tiny' | 'over' {
  if (!o.ok) return 'over';
  const n = o.steps ?? 0;
  return n <= 0 ? 'ok' : n === 1 ? 'small' : 'tiny';
}

const ICON: Record<ReturnType<typeof outlookTone>, IconName> = { ok: 'check', small: 'minus', tiny: 'alert', over: 'alert' };

export function OutlookBadge({ outlook, class: cls, ...rest }: OutlookBadgeProps) {
  if (!outlook) return null;
  const tone = outlookTone(outlook);
  return (
    <span class={cx(s.outlook, s[`o_${tone}`], cls)} data-tone={tone} data-testid={rest['data-testid'] ?? 'outlook-badge'}>
      <Icon name={ICON[tone]} size={14} stroke={2.8} />
      <span>{outlook.text}</span>
    </span>
  );
}
