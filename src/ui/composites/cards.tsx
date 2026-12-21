import type { ComponentChildren } from 'preact';
import type { Orientation } from '../../contracts/design.ts';
import type { SushiAvatar } from '../../contracts/room.ts';
import { AvatarStack } from '../primitives/avatar.tsx';
import { Button } from '../primitives/Button.tsx';
import { Card } from '../primitives/card.tsx';
import { Spinner } from '../primitives/feedback.tsx';
import { Badge } from '../primitives/choices.tsx';
import { cx } from '../util.ts';
import s from './cards.module.css';

type Person = { kind: SushiAvatar; name?: string };

/** 小さな見本の台と紙（中にポスターの thumb を入れる） */
export function MiniSheet({ orientation = 'landscape', children }: { orientation?: Orientation; children?: ComponentChildren }) {
  return (
    <div class={s.thumb}>
      <div class={cx(s.thumbSheet, 'ui-poster-slot')} data-orientation={orientation}>
        {children}
      </div>
    </div>
  );
}

// ───────── ThemeCard ─────────

export interface ThemeCardProps {
  name: string;
  /** なぜこの案か（ことばでたのんだ案のひとこと） */
  hint?: string;
  /** ポスターの小さな見本（mode = 'thumb' のポスター） */
  preview?: ComponentChildren;
  orientation?: Orientation;
  /** 自分の画面でためしている */
  trying?: boolean;
  /** いまみんなに当たっている */
  applied?: boolean;
  /** たのんで出てきた案 */
  fromAsk?: boolean;
  likedBy?: Person[];
  liked?: boolean;
  onLike?: () => void;
  onTry: () => void;
  /** 文字の大きさを合わせている途中（くるくるを出す。押せるまま） */
  busy?: boolean;
  /**
   * 小さな形（低い画面・細い列の中）: 名前は絵の下に 1 行、いいね（♡）は絵の右下に重ねる。
   * ひとこと（hint）は読み上げだけに残す（見た目は名前の 1 行だけ）
   */
  compact?: boolean;
  class?: string;
}

/** ふんいきのカード。押すとためせる（自分だけ）。いいねで、みんなの好みが見える */
export function ThemeCard({ name, hint, preview, orientation = 'landscape', trying, applied, fromAsk, likedBy, liked, onLike, onTry, busy, compact, class: cls }: ThemeCardProps) {
  return (
    <Card
      class={cx(compact && s.themeCompact, cls)}
      media={
        <>
          <MiniSheet orientation={orientation}>{preview}</MiniSheet>
          {busy && (
            <span class={s.themeBusy} aria-hidden="true" data-testid="theme-busy">
              <Spinner size={20} />
            </span>
          )}
        </>
      }
      corner={applied ? <Badge tone="ok">いまの</Badge> : fromAsk ? <Badge tone="info">たのんだ案</Badge> : undefined}
      title={name}
      sub={compact && hint ? <span class="ui-visually-hidden">{hint}</span> : hint}
      selected={trying}
      onSelect={onTry}
      selectLabel={`${name}をためす`}
      likedBy={likedBy}
      liked={liked}
      onLike={onLike}
      data-testid="theme-card"
    />
  );
}

// ───────── PresetCard ─────────

export interface PresetCardProps {
  name: string;
  hint?: string;
  /** ならべ方の見取り図（LayoutSketch など） */
  preview: ComponentChildren;
  orientation?: Orientation;
  selected?: boolean;
  onSelect: () => void;
  class?: string;
}

export function PresetCard({ name, hint, preview, orientation = 'landscape', selected, onSelect, class: cls }: PresetCardProps) {
  return <Card class={cls} media={<MiniSheet orientation={orientation}>{preview}</MiniSheet>} title={name} sub={hint} selected={selected} onSelect={onSelect} selectLabel={`${name}をためす`} />;
}

/** ならべ方の見取り図（四角の割合 0..1）。題目は濃く */
export function LayoutSketch({ boxes, orientation = 'landscape' }: { boxes: { x: number; y: number; w: number; h: number; strong?: boolean; figure?: boolean }[]; orientation?: Orientation }) {
  const W = orientation === 'landscape' ? 141 : 100;
  const H = orientation === 'landscape' ? 100 : 141;
  return (
    <svg class={s.sketch} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      {boxes.map((b) => (
        <rect
          x={b.x * W + 1.5}
          y={b.y * H + 1.5}
          width={Math.max(0, b.w * W - 3)}
          height={Math.max(0, b.h * H - 3)}
          rx="2"
          fill={b.strong ? '#2c3d63' : b.figure ? '#e7ebf4' : '#f1ece3'}
          stroke={b.figure ? '#8b98b8' : 'none'}
          stroke-width="1"
          stroke-dasharray={b.figure ? '3 2' : undefined}
        />
      ))}
    </svg>
  );
}

// ───────── VoteCard ─────────

export interface VoteCardProps {
  /** 題目の型の名前（「問いの形」など） */
  kind: string;
  /** 題目の見本（ポスターの題目の部分を小さく） */
  preview: ComponentChildren;
  voters: Person[];
  /** 部屋の人数（棒の長さに使う） */
  total: number;
  voted: boolean;
  onVote: () => void;
  /** ポスターの上で見くらべる（自分だけ） */
  onTry?: () => void;
  trying?: boolean;
  /** 進行役だけ: これに決める */
  onDecide?: () => void;
  decided?: boolean;
  /** 小さな形（低い画面で 3 枚が見えるように）: 票の数とボタンを 1 段にまとめる */
  compact?: boolean;
  class?: string;
}

export function VoteCard({ kind, preview, voters, total, voted, onVote, onTry, trying, onDecide, decided, compact, class: cls }: VoteCardProps) {
  const count = voters.length > 0 ? `${voters.length} 票（${total} 人中）` : 'まだ票がない';
  return (
    <Card
      class={cx(s.vote, compact && s.voteCompact, decided && s.decided, cls)}
      media={
        <div class={s.votePreview}>
          {preview}
        </div>
      }
      corner={<Badge tone={decided ? 'ok' : 'neutral'}>{decided ? '決まった' : kind}</Badge>}
      selected={trying}
      onSelect={onTry}
      selectLabel={`${kind}をポスターで見る`}
      title={
        compact ? undefined : (
          <span class={s.voters}>
            {voters.length > 0 ? <AvatarStack people={voters} size={26} max={5} /> : null}
            <span class={s.voteCount}>{count}</span>
          </span>
        )
      }
      actions={
        <>
          {compact && (
            // 進行役（これに決める がある）は、票を 1 段目に、2 つのボタンを 2 段目に（札の幅からはみ出さない）
            <span class={cx(s.voters, s.votersInline, onDecide && !decided && s.votersRow)} data-testid="vote-count">
              {voters.length > 0 ? <AvatarStack people={voters} size={22} max={3} /> : null}
              <span class={s.voteCount}>{`${voters.length} 票`}</span>
            </span>
          )}
          {onDecide && !decided && (
            <Button size="sm" variant="quiet" onClick={onDecide}>
              これに決める
            </Button>
          )}
          <Button size="sm" variant={voted ? 'primary' : 'plain'} icon={voted ? 'check' : 'vote'} onClick={onVote} disabled={decided}>
            {voted ? '入れた' : '1 票入れる'}
          </Button>
        </>
      }
      data-testid="vote-card"
    />
  );
}

export function VoteBar({ frac }: { frac: number }) {
  return (
    <div class={s.voteBar} aria-hidden="true">
      <div class={s.voteBarFill} style={{ transform: `scaleX(${Math.max(0, Math.min(1, frac))})` }} />
    </div>
  );
}

export const cardGrid = { two: s.grid2, one: s.grid1, hint: s.hint };
