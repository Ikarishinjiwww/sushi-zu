/**
 * ステップが変わった瞬間のカード（案内の設計 2 章）。全員の画面のまん中に 2.5 秒。
 * クリック・キーですぐ消える。そのあと右のパネルの見出しへ吸いこまれるように消える。
 * お知らせ（トースト）とは別。入力のじゃまはしない（どこを押しても、消えるだけ）。
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { SushiAvatar } from '../../contracts/room.ts';
import { Icon } from '../art/icons.tsx';
import { Sushi } from '../art/sushi.tsx';
import { Portal } from '../primitives/overlay.tsx';
import { getLayer } from '../layer.ts';
import { cx, motionReduced } from '../util.ts';
import type { StepCardView } from './types.ts';
import s from './guide.module.css';

export interface StepCardProps {
  /** 出すカード（null なら出さない）。中身が変われば、出し直す */
  card: StepCardView | null;
  /** 閉じ終わったとき（時間・クリック・Esc） */
  onClose: () => void;
  /** 出しておく時間（ms）。既定 2500 */
  ms?: number;
  /** カードにのせるすし（無ければ たまご） */
  sushi?: SushiAvatar;
  /** 吸いこまれる先（CSS セレクタ）。既定 '[data-guide="panel-head"]'。見つからなければ右上へ */
  toward?: string;
  'data-testid'?: string;
}

export function StepCard({ card, onClose, ms = 2500, sushi = 'tamago', toward = '[data-guide="panel-head"]', ...rest }: StepCardProps) {
  const [phase, setPhase] = useState<'in' | 'out' | null>(null);
  const [to, setTo] = useState<{ x: number; y: number } | null>(null);
  const el = useRef<HTMLDivElement>(null);
  const done = useRef(onClose);
  done.current = onClose;
  const key = card ? `${card.kicker}|${card.name}` : '';

  useEffect(() => {
    if (!card) {
      setPhase(null);
      return;
    }
    setPhase('in');
    const t = setTimeout(() => leave(), Math.max(300, ms));
    return () => clearTimeout(t);
  }, [key]);

  const leave = () => {
    if (!el.current) return done.current();
    const reduced = motionReduced(getLayer());
    // 吸いこまれる先の中心までの移動
    const me = el.current.getBoundingClientRect();
    let tx = window.innerWidth - 180;
    let ty = 110;
    try {
      const target = document.querySelector(toward);
      if (target) {
        const r = target.getBoundingClientRect();
        if (r.width > 0) {
          tx = r.left + r.width / 2;
          ty = r.top + r.height / 2;
        }
      }
    } catch {
      /* セレクタがおかしいときは右上へ */
    }
    setTo({ x: tx - (me.left + me.width / 2), y: ty - (me.top + me.height / 2) });
    setPhase('out');
    setTimeout(() => done.current(), reduced ? 0 : 460);
  };

  useEffect(() => {
    if (phase !== 'in') return;
    const onKey = () => leave();
    const onDown = () => leave();
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [phase]);

  if (!card || !phase) return null;
  return (
    <Portal>
      <div class={cx(s.stepPlace, phase === 'out' && s.stepPlaceOut)} aria-hidden={phase === 'out' ? 'true' : undefined}>
        <div
          ref={el}
          class={cx(s.stepCard, phase === 'out' && s.stepOut)}
          role="status"
          aria-live="polite"
          style={phase === 'out' && to ? { transform: `translate(${to.x}px, ${to.y}px) scale(0.18)` } : undefined}
          data-testid={rest['data-testid'] ?? 'step-card'}
        >
          <Sushi kind={sushi} size={84} class={s.stepSushi} />
          <span class={s.stepKicker}>{card.kicker}</span>
          <span class={s.stepName}>{card.name}</span>
          <span class={s.stepLine}>{card.line}</span>
          <span class={s.stepMin}>
            <Icon name="clock" size={16} stroke={2.4} />
            {card.minutes}
          </span>
        </div>
      </div>
    </Portal>
  );
}
