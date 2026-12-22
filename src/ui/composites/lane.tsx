import { useEffect, useRef, useState } from 'preact/hooks';
import type { SushiAvatar } from '../../contracts/room.ts';
import { Icon } from '../art/icons.tsx';
import { SUSHI_COLORS } from '../art/sushi.tsx';
import { Avatar } from '../primitives/avatar.tsx';
import { cx } from '../util.ts';
import s from './lane.module.css';

/** イラスト一覧からポスターや「言葉でリクエスト」へドラッグするときの dataTransfer の型 */
export const DRAG_ASSET = 'application/x-sushi-asset';
/** 出てきた案（カード）をドラッグで戻すときの型。値は "reqId:番号" */
export const DRAG_OPTION = 'application/x-sushi-option';

export interface LaneItem {
  id: string;
  /** 小さい見本（data URL） */
  thumb: string | null;
  label: string;
  by?: SushiAvatar;
  byName?: string;
  /** もうポスターに置いてある */
  placed?: boolean;
  /** だれかがつかんでいる */
  lockedBy?: SushiAvatar;
}

export interface LaneProps {
  items: LaneItem[];
  /** 押したとき（選ぶ → ポスターに置く） */
  onPick?: (id: string) => void;
  /** ドラッグを始めたとき（ポスターの上で受ける側が使う） */
  onDragStart?: (id: string, e: DragEvent) => void;
  onAdd?: () => void;
  /** 追加ボタンの文字 */
  addLabel?: string;
  /** 新しく来たもの（すべって入ってくる） */
  freshIds?: string[];
  class?: string;
}

function DishPlate() {
  return (
    <svg class={s.dishPlate} viewBox="0 0 80 24" preserveAspectRatio="none" aria-hidden="true">
      <ellipse cx="40" cy="14" rx="37" ry="9" fill="#dce4eb" />
      <ellipse cx="40" cy="11.5" rx="37" ry="9" fill="#fff" />
      <ellipse cx="40" cy="11.5" rx="24" ry="5" fill="#edf2f6" />
    </svg>
  );
}

/** イラスト一覧: 撮った絵・描いた絵が、白いお皿に乗って並ぶ。ドラッグしてポスターへ */
export function Lane({ items, onPick, onDragStart, onAdd, addLabel = 'イラストを追加', freshIds, class: cls }: LaneProps) {
  const [moving, setMoving] = useState(0);
  const prevCount = useRef(items.length);
  useEffect(() => {
    if (items.length > prevCount.current) setMoving((n) => n + 1);
    prevCount.current = items.length;
  }, [items.length]);
  return (
    <div class={cx(s.lane, cls)} role="group" aria-label="イラスト一覧" data-testid="lane" data-guide="lane">
      <div class={cx(s.belt, moving > 0 && s.beltMove)} key={moving} aria-hidden="true" />
      <div class={s.track}>
        {onAdd && (
          <button type="button" class={cx(s.item, s.add)} onClick={onAdd}>
            <span class={s.addDish}>
              <Icon name="plus" size={24} stroke={2.6} />
            </span>
            <span class={s.label}>{addLabel}</span>
          </button>
        )}
        {items.length === 0 && <span class={s.emptyNote}>まだイラストがありません。スマホで撮るか、言葉でリクエストしてみましょう</span>}
        {items.map((it) => (
          <button
            type="button"
            key={it.id}
            class={cx(s.item, freshIds?.includes(it.id) && s.fresh, it.lockedBy && s.locked)}
            style={it.lockedBy ? { '--lock': SUSHI_COLORS[it.lockedBy].bg } : undefined}
            draggable={!it.lockedBy}
            data-asset-id={it.id}
            aria-label={`${it.label}${it.placed ? '（配置済み）' : ''}`}
            onClick={() => onPick?.(it.id)}
            onDragStart={(e) => {
              const dt = e.dataTransfer;
              if (dt) {
                dt.setData(DRAG_ASSET, it.id);
                dt.setData('text/plain', it.label);
                dt.effectAllowed = 'copyMove';
              }
              onDragStart?.(it.id, e as unknown as DragEvent);
            }}
          >
            <span class={s.dish}>
              <DishPlate />
              {it.thumb ? <img class={s.art} src={it.thumb} alt="" draggable={false} /> : <span class={cx(s.art, s.artEmpty)} />}
            </span>
            <span class={s.label}>{it.label}</span>
            {it.by && (
              <span class={s.by}>
                <Avatar kind={it.by} name={it.byName} size={22} />
              </span>
            )}
            {it.placed && (
              <span class={s.placed} aria-hidden="true">
                <Icon name="check" size={13} stroke={3} />
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
