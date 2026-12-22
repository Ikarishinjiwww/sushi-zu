/**
 * 「みんなの♡」（案内の設計 6 章）。スタイルの一覧の上に、♡の多い順に 3 つまで。
 * 数が変わって並びが入れかわったら、300ms ですべって見せる（FLIP）。♡が 1 つも無ければ何も描かない。
 * 下の一覧の順番は動かさない（ここだけが並びかわる）。
 */
import { useLayoutEffect, useRef } from 'preact/hooks';
import { Icon } from '../art/icons.tsx';
import { cx, motionReduced } from '../util.ts';
import type { LikedView } from './types.ts';
import s from './guide.module.css';

export interface LikesRowProps {
  /** ♡の多い順（src/app/guide の topLiked の答えに、小さい絵を足したもの） */
  items: readonly LikedView[];
  /** 押したら、そのスタイルをプレビュー */
  onPick?: (id: string) => void;
  /** プレビュー中の id（印を付ける） */
  previewing?: string | null;
  /** 適用中（みんなのポスター）の id */
  applied?: string | null;
  /** 見出し（既定「みんなの♡」） */
  title?: string;
  class?: string;
  'data-testid'?: string;
}

export function LikesRow({ items, onPick, previewing, applied, title = 'みんなの♡', class: cls, ...rest }: LikesRowProps) {
  const list = items.filter((x) => x.count > 0).slice(0, 3);
  const root = useRef<HTMLDivElement>(null);
  const last = useRef<Map<string, DOMRect>>(new Map());

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const now = new Map<string, DOMRect>();
    const kids = Array.from(el.querySelectorAll<HTMLElement>('[data-like-id]'));
    for (const k of kids) now.set(k.dataset.likeId!, k.getBoundingClientRect());
    if (!motionReduced(el)) {
      for (const k of kids) {
        const before = last.current.get(k.dataset.likeId!);
        const after = now.get(k.dataset.likeId!)!;
        if (!before) continue;
        const dx = before.left - after.left;
        const dy = before.top - after.top;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
        k.animate?.([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
      }
    }
    last.current = now;
  });

  if (list.length === 0) return null;
  const heading = title.replace('♡', '');
  return (
    <div ref={root} class={cx(s.likes, cls)} role="group" aria-label={title} data-testid={rest['data-testid'] ?? 'likes-row'}>
      <span class={s.likesTitle} aria-hidden="true">
        {heading}
        <Icon name="heartFill" size={14} class={s.likesHeart} />
      </span>
      <ol class={s.likesList}>
        {list.map((x, i) => (
          <li key={x.id} data-like-id={x.id} class={s.likeItem}>
            <button
              type="button"
              class={cx(s.likeBtn, previewing === x.id && s.likePreviewing)}
              onClick={() => onPick?.(x.id)}
              aria-label={`${i + 1}位 ${x.label}（♡${x.count}${applied === x.id ? '・適用中' : ''}）をプレビュー`}
              title={x.label}
              aria-pressed={previewing === x.id ? 'true' : 'false'}
            >
              <span class={s.likeThumb}>{typeof x.thumb === 'string' ? <img src={x.thumb} alt="" loading="lazy" /> : x.thumb}</span>
              <span class={s.likeCount}>{x.count}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
