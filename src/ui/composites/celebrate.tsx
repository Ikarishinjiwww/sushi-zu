import { useEffect, useMemo, useRef } from 'preact/hooks';
import { cx } from '../util.ts';
import s from './celebrate.module.css';

function rand(seed: number) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 10000) / 10000;
  };
}

const BITS = [
  { c: '#fffdf7', w: 7, h: 11, r: '50%', o: '0 0 0 1.2px #2a2420' }, // しゃり
  { c: '#f4a7b9', w: 8, h: 8, r: '2px' }, // でんぶ
  { c: '#24302b', w: 10, h: 6, r: '1px' }, // のり
  { c: '#f6c843', w: 9, h: 9, r: '2px' }, // たまご
  { c: '#c8344a', w: 7, h: 10, r: '3px' }, // まぐろ
];

/** 紙ふぶき。transform と opacity だけで動く */
export function Confetti({ count = 28, seed = 7 }: { count?: number; seed?: number }) {
  const bits = useMemo(() => {
    const r = rand(seed);
    return Array.from({ length: count }, (_, i) => {
      const b = BITS[i % BITS.length]!;
      const ang = r() * Math.PI * 2;
      const dist = 120 + r() * 240;
      return {
        ...b,
        x: Math.cos(ang) * dist * 1.3,
        y: Math.sin(ang) * dist * 0.75 - 80,
        t: (r() * 2 - 1) * 540,
        d: Math.round(r() * 160),
      };
    });
  }, [count, seed]);
  return (
    <>
      {bits.map((b) => (
        <span
          class={s.bit}
          style={{ '--c': b.c, '--w': `${b.w}px`, '--h': `${b.h}px`, '--r': b.r, '--o': b.o ?? 'none', '--x': `${b.x}px`, '--y': `${b.y}px`, '--t': `${b.t}deg`, '--d': `${b.d}ms` }}
        />
      ))}
    </>
  );
}

export interface CelebrationProps {
  /** decided = 決まった（題目など） / saved = のこした */
  kind: 'decided' | 'saved';
  /** 大きく出すことば（決まった題目など） */
  text?: string;
  /** 大きく出すことばを、この行で分けて出す（題目の改行をそのまま見せる）。あれば text より先に使う */
  lines?: string[];
  /** 上の小さなことば */
  kicker?: string;
  /** 下の小さなことば */
  note?: string;
  /** 終わったら呼ぶ（2.7 秒後） */
  onDone?: () => void;
  /** 画面全体に出す（既定は親の中） */
  fixed?: boolean;
  /** 止めておく（見本帳で見るため） */
  hold?: boolean;
  class?: string;
}

/** うれしい瞬間。入力はじゃましない（押したものは下へ通る） */
export function Celebration({ kind, text, lines, kicker, note, onDone, fixed, hold, class: cls }: CelebrationProps) {
  const shown = lines && lines.some((l) => l.trim()) ? lines.filter((l) => l.trim()) : null;
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (hold) return;
    const t = setTimeout(() => done.current?.(), 2700);
    return () => clearTimeout(t);
  }, [kind, text, shown?.join('\n'), hold]);
  const holdStyle = hold ? { animationPlayState: 'running', animationDelay: '0s, 999s' } : undefined;
  return (
    <div class={cx(s.layer, fixed && s.fixed, cls)} role="status" aria-live="polite" data-testid="celebration">
      {kind === 'decided' ? (
        <div class={s.card} style={holdStyle}>
          <span class={s.kicker}>{kicker ?? '決まった'}</span>
          <p class={s.big}>
            {shown
              ? shown.map((l, i) => (
                  <span key={i} class={s.bigLine}>
                    {l}
                  </span>
                ))
              : text}
            <svg class={s.hanamaru} viewBox="0 0 200 100" preserveAspectRatio="none" aria-hidden="true">
              <path
                pathLength={1}
                d="M30 70C10 50 30 12 100 10c62-2 90 22 86 46-4 26-50 38-96 36C40 90 8 74 18 46c6-16 26-26 48-30"
                fill="none"
                stroke="#b4303f"
                stroke-width="3"
                stroke-linecap="round"
                vector-effect="non-scaling-stroke"
              />
            </svg>
          </p>
          {note && <span class={s.sub}>{note}</span>}
        </div>
      ) : (
        <div class={s.stampWrap}>
          <div class={s.stamp} style={holdStyle}>
            {text ?? 'のこした'}
          </div>
          {note && (
            <span class={s.stampNote} style={holdStyle}>
              {note}
            </span>
          )}
        </div>
      )}
      <Confetti seed={kind === 'decided' ? 11 : 23} count={kind === 'decided' ? 30 : 18} />
    </div>
  );
}
