import type { ComponentChildren } from 'preact';
import type { Orientation } from '../../contracts/design.ts';
import type { SushiAvatar } from '../../contracts/room.ts';
import { AvatarStack } from '../primitives/avatar.tsx';
import { Button } from '../primitives/Button.tsx';
import { Card, LikeButton } from '../primitives/card.tsx';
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
  /** なぜこの案か（言葉でリクエストした案のひとこと） */
  hint?: string;
  /** ポスターの小さな見本（mode = 'thumb' のポスター） */
  preview?: ComponentChildren;
  orientation?: Orientation;
  /** 自分の画面でプレビューしている */
  trying?: boolean;
  /** いま全員のポスターに反映されている */
  applied?: boolean;
  /** リクエストして出てきた案 */
  fromAsk?: boolean;
  likedBy?: Person[];
  liked?: boolean;
  onLike?: () => void;
  onTry: () => void;
  /** 文字の大きさを合わせている途中（くるくるを出す。押せるまま） */
  busy?: boolean;
  /**
   * 小さな形（低い画面・細い列の中）。いまは、ふつうの形も絵・名前・♡だけなので、余白を少しつめるだけ。
   * ひとこと（hint）は読み上げだけに残す
   */
  compact?: boolean;
  /** ♡ボタンに付ける data-guide（「いまやること」と結ぶとき。ふつうは 'like'） */
  likeGuide?: string;
  /** 絵のボタンに付ける data-guide（ふつうは 'theme-cards'） */
  tryGuide?: string;
  /** 名前の前に出す小さい飾り（色の組の 2 色の丸など）。読み上げには入れない */
  lead?: ComponentChildren;
  class?: string;
}

/**
 * スタイルのカード。カードの面は作らず、小さなポスターの絵と、その下に名前と♡を 1 行で。
 * 押すと自分だけにプレビュー（ミントの輪・ミントの名前・絵の下の端に「プレビュー中」。ポスターのタイトルを隠さない）。
 * いま全員に反映中なら「適用中」。
 */
export function ThemeCard({ name, hint, preview, orientation = 'landscape', trying, applied, fromAsk, likedBy, liked, onLike, onTry, busy, compact, likeGuide, tryGuide, lead, class: cls }: ThemeCardProps) {
  const count = likedBy?.length ?? 0;
  return (
    <div class={cx(s.theme, trying && s.themeTrying, compact && s.themeCompact, cls)} data-testid="theme-card">
      <div class={s.themeBox}>
        <button type="button" class={s.themeThumb} aria-pressed={trying ? 'true' : 'false'} aria-label={applied ? `${name}（いまのスタイル）` : `${name}に変更`} onClick={onTry} data-guide={tryGuide}>
          <MiniSheet orientation={orientation}>{preview}</MiniSheet>
          {busy && (
            <span class={s.themeBusy} aria-hidden="true" data-testid="theme-busy">
              <Spinner size={20} />
            </span>
          )}
        </button>
        {trying ? (
          <span class={s.pvTag} aria-hidden="true">
            プレビュー中
          </span>
        ) : applied ? (
          <span class={cx(s.pvTag, s.appliedTag)}>適用中</span>
        ) : null}
      </div>
      <div class={s.themeFoot}>
        <span class={s.themeName}>
          {lead != null && lead !== false && (
            <span class={s.themeLead} aria-hidden="true" data-testid="theme-lead">
              {lead}
            </span>
          )}
          <span class={s.themeNameText}>{name}</span>
          {fromAsk && <span class={s.askTag}>リクエスト</span>}
        </span>
        {onLike && (
          <span class={s.heartSpot} data-guide={likeGuide}>
            <LikeButton liked={!!liked} count={count} onToggle={onLike} of={name} />
          </span>
        )}
      </div>
      {hint && <span class={compact ? 'ui-visually-hidden' : s.themeHint}>{hint}</span>}
    </div>
  );
}

// ───────── PresetCard ─────────

export interface PresetCardProps {
  name: string;
  hint?: string;
  /** レイアウトの見取り図（LayoutSketch など） */
  preview: ComponentChildren;
  orientation?: Orientation;
  selected?: boolean;
  onSelect: () => void;
  class?: string;
}

export function PresetCard({ name, hint, preview, orientation = 'landscape', selected, onSelect, class: cls }: PresetCardProps) {
  return <Card class={cls} media={<MiniSheet orientation={orientation}>{preview}</MiniSheet>} title={name} sub={hint} selected={selected} onSelect={onSelect} selectLabel={`${name}をプレビュー`} />;
}

/** レイアウトの見取り図（四角の割合 0..1）。タイトルは濃く */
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
          rx="3"
          fill={b.strong ? '#2a2f45' : b.figure ? '#e2f5ee' : '#edf2f6'}
          stroke={b.figure ? '#19b394' : 'none'}
          stroke-width="1"
          stroke-dasharray={b.figure ? '3 2' : undefined}
        />
      ))}
    </svg>
  );
}

// ───────── VoteCard ─────────

export interface VoteCardProps {
  /** タイトルの型の名前（「問いの形」など） */
  kind: string;
  /** タイトルの見本（ポスターのタイトルの部分を小さく） */
  preview: ComponentChildren;
  voters: Person[];
  /** ルームの人数（棒の長さに使う） */
  total: number;
  voted: boolean;
  onVote: () => void;
  /** ポスターの上で見比べる（自分だけ） */
  onTry?: () => void;
  trying?: boolean;
  /** ホストだけ: これに決定 */
  onDecide?: () => void;
  decided?: boolean;
  /** 「これに決定」に付ける data-guide（既定 'decide-title'） */
  decideGuide?: string;
  /** 「投票する」に付ける data-guide（既定 'vote'） */
  voteGuide?: string;
  /** 小さな形（低い画面で 3 枚が見えるように）: 票の数とボタンを 1 段にまとめる */
  compact?: boolean;
  /** 投票を閉じる（決まっているあいだ）。投票のボタンを出さない（票の数は残す） */
  voteClosed?: boolean;
  class?: string;
}

export function VoteCard({ kind, preview, voters, total, voted, onVote, onTry, trying, onDecide, decided, compact, voteClosed, decideGuide = 'decide-title', voteGuide = 'vote', class: cls }: VoteCardProps) {
  const count = voters.length > 0 ? `${voters.length}票（${total}人中）` : 'まだ投票がありません';
  return (
    <Card
      class={cx(s.vote, compact && s.voteCompact, decided && s.decided, cls)}
      media={
        <div class={s.votePreview}>
          {preview}
        </div>
      }
      corner={<Badge tone={decided ? 'ok' : 'neutral'}>{decided ? '決定' : kind}</Badge>}
      selected={trying}
      onSelect={onTry}
      selectLabel={`${kind}をポスターでプレビュー`}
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
            // ホスト（これに決定 がある）は、票を 1 段目に、2 つのボタンを 2 段目に（札の幅からはみ出さない）
            <span class={cx(s.voters, s.votersInline, onDecide && !decided && s.votersRow)} data-testid="vote-count">
              {voters.length > 0 ? <AvatarStack people={voters} size={22} max={3} /> : null}
              <span class={s.voteCount}>{`${voters.length}票`}</span>
            </span>
          )}
          {onDecide && !decided && (
            <Button size="sm" variant="quiet" onClick={onDecide} data-guide={decideGuide}>
              これに決定
            </Button>
          )}
          {!voteClosed && <Button
            size="sm"
            variant="plain"
            icon={voted ? 'check' : 'vote'}
            onClick={onVote}
            disabled={decided}
            data-guide={voted ? undefined : voteGuide}
            class={voted ? s.votedBtn : undefined}
            title={voted && !decided ? '押すと取り消します' : undefined}
            aria-label={voted && !decided ? '投票済み（押すと取り消します）' : undefined}
          >
            {voted ? '投票済み' : '投票する'}
          </Button>}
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
