import { useEffect, useMemo, useRef } from 'preact/hooks';
import type { SushiAvatar } from '../../contracts/room.ts';
import { Icon } from '../art/icons.tsx';
import { Sushi } from '../art/sushi.tsx';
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

/** 紙ふぶき: 色はパレットの宝石（ミント・いちご・レモン・そら）。どれも丸い粒とカプセル */
const BITS: { c: string; w: number; h: number; r: string; o?: string }[] = [
  { c: '#19b394', w: 9, h: 9, r: '50%' },
  { c: '#ff6f91', w: 7, h: 14, r: '99px' },
  { c: '#ffd95a', w: 10, h: 10, r: '50%' },
  { c: '#8ec9ff', w: 7, h: 13, r: '99px' },
  { c: '#ffffff', w: 9, h: 9, r: '50%', o: '0 0 0 1.5px #dce4eb' },
  { c: '#7edfc3', w: 6, h: 12, r: '99px' },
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
  /** decided = 決まった（タイトルなど） / saved = 保存した */
  kind: 'decided' | 'saved';
  /** 大きく出す文字（決まったタイトルなど） */
  text?: string;
  /** 大きく出す文字を、この行で分けて出す（タイトルの改行をそのまま見せる）。あれば text より先に使う */
  lines?: string[];
  /** 上の小さな文字 */
  kicker?: string;
  /** 下の小さな文字 */
  note?: string;
  /** 終わったら呼ぶ（2.7 秒後） */
  onDone?: () => void;
  /** 画面全体に出す（既定は親の中） */
  fixed?: boolean;
  /** 止めておく（見本帳で見るため） */
  hold?: boolean;
  /** 一緒によろこぶすし（既定 まぐろ・たまご・えび） */
  sushi?: SushiAvatar[];
  class?: string;
}

/** うれしい瞬間。入力はじゃましない（押したものは下へ通る） */
export function Celebration({ kind, text, lines, kicker, note, onDone, fixed, hold, sushi = ['maguro', 'tamago', 'ebi'], class: cls }: CelebrationProps) {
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
          <span class={s.friends} aria-hidden="true">
            {sushi.slice(0, 3).map((k, i) => (
              <Sushi key={i} kind={k} size={i === 1 ? 64 : 52} class={s.friend} />
            ))}
          </span>
          <span class={s.kicker}>{kicker ?? '決まりました！'}</span>
          <p class={s.big}>
            {shown
              ? shown.map((l, i) => (
                  <span key={i} class={s.bigLine}>
                    {l}
                  </span>
                ))
              : text}
            {/* 手描きの線は、文字に重ねず、文字の下に引く（丸で囲むと、文字の角にかかって読みにくい） */}
            <svg class={s.hanamaru} viewBox="0 0 200 16" preserveAspectRatio="none" aria-hidden="true">
              <path
                pathLength={1}
                d="M4 10C30 4 62 13 100 8s70-6 96 1"
                fill="none"
                stroke="#19b394"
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
            <span class={s.stampCheck} aria-hidden="true">
              <Icon name="check" size={30} stroke={3.4} />
            </span>
            <span class={s.stampText}>{text ?? '保存しました'}</span>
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
