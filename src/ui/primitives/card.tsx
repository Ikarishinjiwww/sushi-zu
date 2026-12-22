import type { ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';
import type { SushiAvatar } from '../../contracts/room.ts';
import { Icon } from '../art/icons.tsx';
import { cx } from '../util.ts';
import { AvatarStack } from './avatar.tsx';
import s from './card.module.css';

export interface LikeButtonProps {
  liked: boolean;
  count: number;
  onToggle: () => void;
  /** 何への「いいね」か（読み上げ） */
  of?: string;
  class?: string;
}

/** ハートの「いいね」。押すと小さくはじける */
export function LikeButton({ liked, count, onToggle, of, class: cls }: LikeButtonProps) {
  // はじけるのは、押して「いいね」になった瞬間だけ（最初から liked のときは出さない）
  const burstKey = useRef(0);
  const prev = useRef(liked);
  if (liked && !prev.current) burstKey.current += 1;
  prev.current = liked;
  return (
    <button
      type="button"
      class={cx(s.like, cls)}
      aria-pressed={liked ? 'true' : 'false'}
      aria-label={`${of ? `${of}に` : ''}♡をつける（${count}）`}
      onClick={onToggle}
    >
      <span class={s.heart} key={liked ? `on${burstKey.current}` : 'off'}>
        <Icon name={liked ? 'heartFill' : 'heart'} size={16} stroke={2.6} />
        {liked && burstKey.current > 0 &&
          [0, 60, 120, 180, 240, 300].map((a) => <span class={s.burst} style={{ '--a': `${a}deg` }} aria-hidden="true" />)}
      </span>
      {count > 0 && <span class={s.count}>{count}</span>}
    </button>
  );
}

export interface CardProps {
  /** 上の絵（見本・写真など） */
  media?: ComponentChildren;
  title?: ComponentChildren;
  sub?: ComponentChildren;
  selected?: boolean;
  /** 押したとき（ためす・選ぶ）。無ければ押せないカード */
  onSelect?: () => void;
  /** 押したときに読み上げる名前 */
  selectLabel?: string;
  disabled?: boolean;
  /** 左上に付ける印（見本など） */
  corner?: ComponentChildren;
  /** いいねした人 */
  likedBy?: { kind: SushiAvatar; name?: string }[];
  liked?: boolean;
  onLike?: () => void;
  /** 下の段の右に足すもの（ボタンなど） */
  actions?: ComponentChildren;
  class?: string;
  'data-testid'?: string;
}

/** 選べるカード。下に「いいね」した人のすしと、ハート */
export function Card({ media, title, sub, selected, onSelect, selectLabel, disabled, corner, likedBy, liked, onLike, actions, class: cls, ...rest }: CardProps) {
  const inner = (
    <>
      {media !== undefined && (
        <div class={s.media}>
          {media}
          {corner && <div class={s.corner}>{corner}</div>}
          {selected && (
            <span class={s.check} aria-hidden="true">
              <Icon name="check" size={16} stroke={2.8} />
            </span>
          )}
        </div>
      )}
      {(title || sub) && (
        <div class={s.body}>
          {title && <span class={s.title}>{title}</span>}
          {sub && <span class={s.sub}>{sub}</span>}
        </div>
      )}
    </>
  );
  const showFoot = onLike || (likedBy && likedBy.length > 0) || actions;
  return (
    <div class={cx(s.card, selected && s.selected, disabled && s.disabled, cls)} {...rest}>
      {onSelect ? (
        <button type="button" class={s.hit} aria-pressed={selected ? 'true' : 'false'} aria-label={selectLabel} disabled={disabled} onClick={onSelect}>
          {inner}
        </button>
      ) : (
        <div class={s.hit} style={{ cursor: 'default' }}>
          {inner}
        </div>
      )}
      {showFoot && (
        <div class={s.foot}>
          {likedBy && likedBy.length > 0 && <AvatarStack people={likedBy} size={24} max={4} />}
          <span class={s.footSpacer} />
          {actions}
          {onLike && <LikeButton liked={!!liked} count={likedBy?.length ?? 0} onToggle={onLike} of={typeof title === 'string' ? title : undefined} />}
        </div>
      )}
    </div>
  );
}
