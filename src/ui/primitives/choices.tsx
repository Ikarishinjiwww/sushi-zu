import type { ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';
import { luminance } from '../../contracts/design.ts';
import { Icon } from '../art/icons.tsx';
import { cx } from '../util.ts';
import s from './choices.module.css';

// ───────── Chip ─────────

export interface ChipProps {
  label: string;
  /** 押してある（選んでいる）。undefined なら、ただのボタン */
  selected?: boolean;
  onClick?: () => void;
  /** 左に付ける小さな絵（色・すしなど） */
  lead?: ComponentChildren;
  size?: 'sm' | 'md';
  disabled?: boolean;
  title?: string;
  class?: string;
}

export function Chip({ label, selected, onClick, lead, size = 'md', disabled, title, class: cls }: ChipProps) {
  return (
    <button
      type="button"
      class={cx(s.chip, size === 'sm' && s.chipSm, cls)}
      aria-pressed={selected === undefined ? undefined : selected ? 'true' : 'false'}
      disabled={disabled}
      title={title}
      onClick={onClick}
    >
      {lead && <span class={s.chipLead}>{lead}</span>}
      <span class={s.chipText}>{label}</span>
    </button>
  );
}

// ───────── ChoiceTile ─────────

export interface ChoiceTileProps {
  /** 絵（ここに見本の小さな絵を入れる） */
  art: ComponentChildren;
  caption: string;
  selected?: boolean;
  onClick?: () => void;
  disabled?: boolean;
  class?: string;
}

/** 絵で見て選ぶ札（さわって変える のポップオーバーの中で使う） */
export function ChoiceTile({ art, caption, selected, onClick, disabled, class: cls }: ChoiceTileProps) {
  return (
    <button type="button" class={cx(s.tile, cls)} aria-pressed={selected ? 'true' : 'false'} disabled={disabled} onClick={onClick} title={caption}>
      <span class={s.tileArt}>{art}</span>
      <span class={s.tileCaption}>{caption}</span>
    </button>
  );
}

// ───────── Badge ─────────

export interface BadgeProps {
  children: ComponentChildren;
  tone?: 'neutral' | 'info' | 'ok' | 'warn';
  class?: string;
}

export function Badge({ children, tone = 'neutral', class: cls }: BadgeProps) {
  return <span class={cx(s.badge, s[tone], cls)}>{children}</span>;
}

// ───────── Swatch ─────────

export interface SwatchProps {
  /** 1 色、または 2〜4 色（ふんいきの見本のように割って見せる） */
  color: string | string[];
  /** 読み上げる名前（「こい藍」など） */
  name: string;
  selected?: boolean;
  onClick?: () => void;
  disabled?: boolean;
  /** radio として使うとき（SwatchRow の中） */
  role?: 'radio' | 'button';
  tabIndex?: number;
}

function discBackground(color: string | string[]): string {
  const list = Array.isArray(color) ? color.filter(Boolean) : [color];
  if (list.length <= 1) return list[0] ?? '#fff';
  const step = 360 / list.length;
  return `conic-gradient(from -90deg, ${list.map((c, i) => `${c} ${i * step}deg ${(i + 1) * step}deg`).join(', ')})`;
}

export function Swatch({ color, name, selected, onClick, disabled, role = 'button', tabIndex }: SwatchProps) {
  const base = Array.isArray(color) ? color[0] ?? '#fff' : color;
  let dark = false;
  try {
    dark = luminance(base) < 0.35;
  } catch {
    dark = false;
  }
  return (
    <button
      type="button"
      class={s.swatch}
      role={role === 'radio' ? 'radio' : undefined}
      aria-checked={role === 'radio' ? (selected ? 'true' : 'false') : undefined}
      aria-pressed={role === 'button' && selected !== undefined ? (selected ? 'true' : 'false') : undefined}
      aria-label={name}
      title={name}
      disabled={disabled}
      tabIndex={tabIndex}
      onClick={onClick}
    >
      <span class={s.swatchDisc} style={{ background: discBackground(color) }} />
      {selected && (
        <span class={s.swatchCheck} style={{ color: dark ? '#fff' : '#2a2420' }}>
          <Icon name="check" size={16} stroke={2.6} />
        </span>
      )}
    </button>
  );
}

export interface SwatchRowProps {
  label: string;
  options: { id: string; color: string | string[]; name: string }[];
  value: string | null;
  onChange: (id: string) => void;
  class?: string;
}

/** 色を 1 つ選ぶ列（矢印キーで動く） */
export function SwatchRow({ label, options, value, onChange, class: cls }: SwatchRowProps) {
  const ref = useRef<HTMLDivElement>(null);
  const idx = options.findIndex((o) => o.id === value);
  return (
    <div
      ref={ref}
      class={cx(s.swatchRow, cls)}
      role="radiogroup"
      aria-label={label}
      onKeyDown={(e) => {
        const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (!d || !options.length) return;
        e.preventDefault();
        const next = (Math.max(0, idx) + d + options.length) % options.length;
        const o = options[next];
        if (!o) return;
        onChange(o.id);
        ref.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
      }}
    >
      {options.map((o, i) => (
        <Swatch
          role="radio"
          color={o.color}
          name={o.name}
          selected={o.id === value}
          tabIndex={i === idx || (idx < 0 && i === 0) ? 0 : -1}
          onClick={() => onChange(o.id)}
        />
      ))}
    </div>
  );
}

// ───────── FontSampleCard ─────────

export interface FontSampleCardProps {
  /** CSS の font-family（書体はポスターの側が読みこむ） */
  family: string;
  /** 画面に出す名前（「まるい」「ふでの明朝」など、やさしいことばで） */
  name: string;
  /** 見本の文字（既定「すしーず」） */
  sample?: string;
  weight?: number;
  selected?: boolean;
  onClick?: () => void;
  class?: string;
}

export function FontSampleCard({ family, name, sample = 'すしーず', weight = 700, selected, onClick, class: cls }: FontSampleCardProps) {
  return (
    <button type="button" class={cx(s.font, cls)} aria-pressed={selected ? 'true' : 'false'} onClick={onClick}>
      <span class={s.fontSample} style={{ fontFamily: family, fontWeight: weight }} aria-hidden="true">
        {sample}
      </span>
      <span class={s.fontName}>{name}</span>
    </button>
  );
}
