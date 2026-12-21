import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Icon, type IconName } from '../art/icons.tsx';
import { clamp, cx, nextId } from '../util.ts';
import s from './inputs.module.css';

// ───────── Segmented ─────────

export interface SegmentedOption<V extends string> {
  value: V;
  label: string;
  icon?: IconName;
  disabled?: boolean;
}

export interface SegmentedProps<V extends string> {
  options: SegmentedOption<V>[];
  value: V;
  onChange: (v: V) => void;
  /** 読み上げる名前 */
  label: string;
  block?: boolean;
  class?: string;
}

/** 2〜4 個から 1 つ（たて・よこ など）。矢印キーでも動く */
export function Segmented<V extends string>({ options, value, onChange, label, block, class: cls }: SegmentedProps<V>) {
  const ref = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null);
  const idx = options.findIndex((o) => o.value === value);

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const measure = () => {
      const btn = root.querySelectorAll<HTMLElement>('[role="radio"]')[idx];
      if (!btn) return setThumb(null);
      setThumb({ x: btn.offsetLeft, w: btn.offsetWidth });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    return () => ro.disconnect();
  }, [idx, options.length]);

  const move = (dir: number) => {
    const n = options.length;
    for (let k = 1; k <= n; k += 1) {
      const o = options[(idx + dir * k + n * 4) % n];
      if (o && !o.disabled) {
        onChange(o.value);
        const btn = ref.current?.querySelectorAll<HTMLElement>('[role="radio"]')[options.indexOf(o)];
        btn?.focus();
        return;
      }
    }
  };

  return (
    <div
      ref={ref}
      role="radiogroup"
      aria-label={label}
      class={cx(s.seg, block && s.segBlock, cls)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          e.preventDefault();
          move(1);
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          e.preventDefault();
          move(-1);
        }
      }}
    >
      {thumb && <span class={s.segThumb} style={{ width: `${thumb.w}px`, transform: `translateX(${thumb.x}px)` }} />}
      {options.map((o, i) => (
        <button
          type="button"
          role="radio"
          aria-checked={i === idx ? 'true' : 'false'}
          tabIndex={i === idx || (idx < 0 && i === 0) ? 0 : -1}
          class={s.segBtn}
          disabled={o.disabled}
          onClick={() => o.value !== value && onChange(o.value)}
        >
          {o.icon && <Icon name={o.icon} size={18} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ───────── Stepper ─────────

export interface StepperProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  /** 値の見せ方（「100%」「ふつう」など） */
  format?: (v: number) => string;
  disabled?: boolean;
  class?: string;
}

/** − 値 ＋。端に来たら、その側を押せなくする */
export function Stepper({ label, value, min, max, step, onChange, format, disabled, class: cls }: StepperProps) {
  const id = useMemo(() => nextId('step'), []);
  const fix = (v: number) => snapStep(v, min, max, step);
  const shown = format ? format(value) : String(value);
  return (
    <div class={cx(s.stepper, cls)} role="group" aria-labelledby={id}>
      <span id={id} class={s.stepLabel}>
        {label}
      </span>
      <span class={s.stepBox}>
        <button type="button" class={s.stepBtn} aria-label={`${label}を小さく`} disabled={disabled || value <= min + 1e-9} onClick={() => onChange(fix(value - step))}>
          <Icon name="minus" size={18} />
        </button>
        <output class={s.stepValue} aria-live="polite">
          {shown}
        </output>
        <button type="button" class={s.stepBtn} aria-label={`${label}を大きく`} disabled={disabled || value >= max - 1e-9} onClick={() => onChange(fix(value + step))}>
          <Icon name="plus" size={18} />
        </button>
      </span>
    </div>
  );
}

/**
 * きざみにそろえて範囲に収める。min を起点にそろえ、0.1 + 0.2 のような小数のずれを残さない
 * （min = 0.85, step = 0.05 なら 0.85, 0.9, 0.95 …）。
 */
export function snapStep(v: number, min: number, max: number, step: number): number {
  if (!Number.isFinite(v)) return min;
  if (!(step > 0)) return clamp(v, min, max);
  const decimals = (x: number) => {
    const t = String(x);
    const i = t.indexOf('.');
    return i < 0 ? 0 : t.length - i - 1;
  };
  const d = Math.min(10, Math.max(decimals(step), decimals(min)));
  const n = Math.round((clamp(v, min, max) - min) / step);
  const r = Number((min + n * step).toFixed(d));
  return clamp(r, min, max);
}

// ───────── Slider ─────────

export interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  /** 指を離したとき（同期に書くのはこちら） */
  onCommit?: (v: number) => void;
  format?: (v: number) => string;
  /** 両はしのことば（「うすい」「こい」など） */
  ends?: [string, string];
  disabled?: boolean;
  class?: string;
}

export function Slider({ label, value, min, max, step = 1, onChange, onCommit, format, ends, disabled, class: cls }: SliderProps) {
  const id = useMemo(() => nextId('sl'), []);
  const p = max > min ? ((clamp(value, min, max) - min) / (max - min)) * 100 : 0;
  return (
    <div class={cx(s.slider, cls)}>
      <label class={s.sliderLabel} for={id}>
        {label}
      </label>
      <span class={s.sliderValue}>{format ? format(value) : value}</span>
      <input
        id={id}
        class={s.range}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        style={{ '--p': `${p}%` }}
        aria-valuetext={format ? format(value) : undefined}
        onInput={(e) => onChange(Number((e.currentTarget as HTMLInputElement).value))}
        onChange={(e) => onCommit?.(Number((e.currentTarget as HTMLInputElement).value))}
      />
      {ends && (
        <span class={s.sliderEnds} aria-hidden="true">
          <span>{ends[0]}</span>
          <span>{ends[1]}</span>
        </span>
      )}
    </div>
  );
}

// ───────── Switch ─────────

export interface SwitchProps {
  'data-testid'?: string;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  class?: string;
}

/** 行全体が押せるスイッチ */
export function Switch({ label, hint, checked, onChange, disabled, class: cls, ...rest }: SwitchProps) {
  return (
    <button {...rest} type="button" role="switch" aria-checked={checked ? 'true' : 'false'} class={cx(s.switchRow, cls)} disabled={disabled} onClick={() => onChange(!checked)}>
      <span class={s.switchText}>
        <span class={s.switchLabel}>{label}</span>
        {hint && <span class={s.switchHint}>{hint}</span>}
      </span>
      <span class={s.track} aria-hidden="true">
        <span class={s.knob} />
      </span>
    </button>
  );
}

// ───────── TextField ─────────

/** 文字の数（絵文字や結合文字も 1 字と数える） */
export function countChars(v: string): number {
  try {
    const Seg = (Intl as unknown as { Segmenter?: new (l: string, o: { granularity: string }) => { segment(s: string): Iterable<unknown> } }).Segmenter;
    if (Seg) {
      let n = 0;
      for (const _ of new Seg('ja', { granularity: 'grapheme' }).segment(v)) n += 1;
      return n;
    }
  } catch {
    /* 下へ */
  }
  return Array.from(v).length;
}

export interface TextFieldProps {
  label: string;
  value: string;
  onInput: (v: string) => void;
  /** 何字まで（数えて出す。こえたら赤くなる。打っている途中で切らない） */
  max?: number;
  placeholder?: string;
  hint?: string;
  error?: string;
  size?: 'md' | 'lg';
  /** 見出しを隠す（読み上げには残る） */
  hideLabel?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  onEnter?: () => void;
  enterKeyHint?: 'done' | 'go' | 'send' | 'next';
  /** password = 見えない文字（鍵など）。reveal があれば「見る／かくす」のボタンを付ける */
  type?: 'text' | 'password';
  reveal?: boolean;
  class?: string;
  children?: ComponentChildren;
  'data-testid'?: string;
}

export function TextField({ label, value, onInput, max, placeholder, hint, error, size = 'md', hideLabel, disabled, autoFocus, onEnter, enterKeyHint, type = 'text', reveal, class: cls, children, ...rest }: TextFieldProps) {
  const id = useMemo(() => nextId('tf'), []);
  const [shown, setShown] = useState(false);
  const inputType = type === 'password' && !shown ? 'password' : 'text';
  const composing = useRef(false);
  const n = countChars(value);
  const over = max !== undefined && n > max;
  const describedBy = [hint && `${id}-h`, error && `${id}-e`, max !== undefined && `${id}-c`].filter(Boolean).join(' ') || undefined;
  return (
    <div class={cx(s.field, cls)}>
      <div class={s.fieldTop}>
        <label for={id} class={cx(s.fieldLabel, hideLabel && 'ui-visually-hidden')}>
          {label}
        </label>
        {max !== undefined && (
          <span id={`${id}-c`} class={cx(s.counter, over && s.counterOver)} aria-live="polite">
            {n} / {max}
          </span>
        )}
      </div>
      <div class={s.inputWrap}>
        <input
          id={id}
          class={cx(s.input, size === 'lg' && s.inputLg, type === 'password' && reveal && s.inputWithBtn)}
          type={inputType as 'text'}
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          autoFocus={autoFocus}
          autoComplete={type === 'password' ? 'new-password' : 'off'}
          spellcheck={false}
          enterKeyHint={enterKeyHint}
          aria-invalid={over || error ? 'true' : undefined}
          aria-describedby={describedBy}
          onCompositionStart={() => (composing.current = true)}
          onCompositionEnd={() => (composing.current = false)}
          onInput={(e) => onInput((e.currentTarget as HTMLInputElement).value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !composing.current && !e.isComposing && onEnter) {
              e.preventDefault();
              onEnter();
            }
          }}
          {...rest}
        />
        {type === 'password' && reveal && (
          <button type="button" class={s.revealBtn} onClick={() => setShown(!shown)} aria-pressed={shown ? 'true' : 'false'} disabled={disabled}>
            {shown ? 'かくす' : '見る'}
          </button>
        )}
        {children}
      </div>
      {error ? (
        <span id={`${id}-e`} class={s.fieldError}>
          {error}
        </span>
      ) : hint ? (
        <span id={`${id}-h`} class={s.fieldHint}>
          {hint}
        </span>
      ) : null}
    </div>
  );
}

// ───────── TextArea ─────────

export interface TextAreaProps {
  label: string;
  value: string;
  onInput: (v: string) => void;
  /** 何字まで（数えて出す。打っている途中で切らない） */
  max?: number;
  placeholder?: string;
  hint?: string;
  error?: string;
  /** 見える行の数（既定 3） */
  rows?: number;
  hideLabel?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  /** Ctrl（Mac は ⌘）+ Enter で呼ぶ。Enter だけなら改行 */
  onEnter?: () => void;
  class?: string;
  'data-testid'?: string;
}

/** 何行かの文（貼りつけた設定など）。TextField と同じ見た目 */
export function TextArea({ label, value, onInput, max, placeholder, hint, error, rows = 3, hideLabel, disabled, autoFocus, onEnter, class: cls, ...rest }: TextAreaProps) {
  const id = useMemo(() => nextId('ta'), []);
  const composing = useRef(false);
  const n = countChars(value);
  const over = max !== undefined && n > max;
  const describedBy = [hint && `${id}-h`, error && `${id}-e`, max !== undefined && `${id}-c`].filter(Boolean).join(' ') || undefined;
  return (
    <div class={cx(s.field, cls)}>
      <div class={s.fieldTop}>
        <label for={id} class={cx(s.fieldLabel, hideLabel && 'ui-visually-hidden')}>
          {label}
        </label>
        {max !== undefined && (
          <span id={`${id}-c`} class={cx(s.counter, over && s.counterOver)} aria-live="polite">
            {n} / {max}
          </span>
        )}
      </div>
      <textarea
        id={id}
        class={cx(s.input, s.textarea)}
        rows={rows}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        autoFocus={autoFocus}
        autoComplete="off"
        spellcheck={false}
        aria-invalid={over || error ? 'true' : undefined}
        aria-describedby={describedBy}
        onCompositionStart={() => (composing.current = true)}
        onCompositionEnd={() => (composing.current = false)}
        onInput={(e) => onInput((e.currentTarget as HTMLTextAreaElement).value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !composing.current && !e.isComposing && onEnter) {
            e.preventDefault();
            onEnter();
          }
        }}
        {...rest}
      />
      {error ? (
        <span id={`${id}-e`} class={s.fieldError}>
          {error}
        </span>
      ) : hint ? (
        <span id={`${id}-h`} class={s.fieldHint}>
          {hint}
        </span>
      ) : null}
    </div>
  );
}
