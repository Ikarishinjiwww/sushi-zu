import type { ComponentChildren } from 'preact';
import { cx } from '../util.ts';
import s from './feedback.module.css';

/** くるくる（待っている印）。色は currentColor */
export function Spinner({ size = 18, label }: { size?: number; label?: string }) {
  return (
    <svg
      class={s.spinner}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      role={label ? 'status' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : 'true'}
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-opacity="0.22" stroke-width="3" />
      <path d="M12 3a9 9 0 0 1 9 9" stroke="currentColor" stroke-width="3" stroke-linecap="round" />
    </svg>
  );
}

/** 何番目まで進んだか（「かいている 2/3」など）。done 個がおわり、その次が今 */
export function ProgressDots({ total, done, label }: { total: number; done: number; label?: string }) {
  const n = Math.max(0, Math.floor(total));
  return (
    <span class={s.dots} role="progressbar" aria-valuemin={0} aria-valuemax={n} aria-valuenow={done} aria-label={label}>
      {Array.from({ length: n }, (_, i) => (
        <span class={cx(s.dot, i < done && s.dotDone, i === done && s.dotNow)} />
      ))}
    </span>
  );
}

/** 空っぽのお皿（まだ何もない） */
export function EmptyPlate({ size = 88 }: { size?: number }) {
  return (
    <svg width={size} height={size * 0.62} viewBox="0 0 100 62" aria-hidden="true">
      <ellipse cx="50" cy="40" rx="44" ry="17" fill="#fff" stroke="#2a2420" stroke-width="2.2" />
      <ellipse cx="50" cy="38" rx="31" ry="10.5" fill="none" stroke="#c5cde0" stroke-width="2.2" />
      <ellipse cx="50" cy="40" rx="44" ry="17" fill="none" stroke="#2c3d63" stroke-width="4" stroke-dasharray="2 9" stroke-linecap="round" opacity=".5" />
      <path d="M36 18c1.4-3 3.4-4.6 6-5M60 14c2 .6 3.6 2 4.6 4.4M50 9v4" stroke="#a98352" stroke-width="2" stroke-linecap="round" />
    </svg>
  );
}

export interface EmptyStateProps {
  title: string;
  text?: string;
  /** 絵（無ければ空のお皿） */
  art?: ComponentChildren;
  action?: ComponentChildren;
  class?: string;
}

export function EmptyState({ title, text, art, action, class: cls }: EmptyStateProps) {
  return (
    <div class={cx(s.empty, cls)}>
      <div class={s.emptyArt}>{art ?? <EmptyPlate />}</div>
      <p class={s.emptyTitle}>{title}</p>
      {text && <p class={s.emptyText}>{text}</p>}
      {action && <div class={s.emptyAction}>{action}</div>}
    </div>
  );
}
