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

/** 空っぽのお皿（まだ何もない）。粘土の白いお皿を、少し上から */
export function EmptyPlate({ size = 88 }: { size?: number }) {
  return (
    <svg width={size} height={size * 0.56} viewBox="0 0 100 56" aria-hidden="true">
      <ellipse cx="50" cy="40" rx="45" ry="13" fill="rgba(42,47,69,0.12)" />
      <ellipse cx="50" cy="34" rx="46" ry="16" fill="#dce4eb" />
      <ellipse cx="50" cy="31" rx="46" ry="16" fill="#ffffff" />
      <ellipse cx="50" cy="31" rx="30" ry="9.5" fill="#edf2f6" />
      <path d="M22 30c4-5 14-8 28-8" stroke="#ffffff" stroke-width="2.4" fill="none" stroke-linecap="round" opacity=".9" />
      <path d="M38 12c1.2-2.6 3-4 5.4-4.6M58 9.6c1.8.6 3.2 1.8 4 3.8M50 4.5v3.6" stroke="#7edfc3" stroke-width="2.4" stroke-linecap="round" />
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
