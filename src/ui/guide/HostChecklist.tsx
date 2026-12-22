/**
 * ホストメニューのいちばん上の「授業前の準備」（案内の設計 8 章）。
 * 4 行（本番の文章／言葉でリクエストの設定／招待リンク／ホスト用リンク）を、できた・まだ、で見せる。
 * 行は画面の側が渡す（ここは描くだけ）。
 */
import { Icon } from '../art/icons.tsx';
import { Button } from '../primitives/Button.tsx';
import { cx } from '../util.ts';
import type { HostCheckView } from './types.ts';
import s from './guide.module.css';

export interface HostChecklistProps {
  items: readonly HostCheckView[];
  onAction?: (actionId: string, itemId: string) => void;
  /** いま待っているボタン（actionId） */
  busyAction?: string | null;
  /** 見出し（既定「授業前の準備」） */
  title?: string;
  class?: string;
  'data-testid'?: string;
}

export function HostChecklist({ items, onAction, busyAction, title = '授業前の準備', class: cls, ...rest }: HostChecklistProps) {
  const left = items.filter((x) => !x.done).length;
  return (
    <section class={cx(s.prep, cls)} aria-label={title} data-testid={rest['data-testid'] ?? 'host-checklist'}>
      <div class={s.prepHead}>
        <h3 class={s.prepTitle}>{title}</h3>
        <span class={cx(s.prepCount, left === 0 && s.prepCountDone)}>{left === 0 ? '準備完了' : `あと${left}件`}</span>
      </div>
      <ul class={s.prepList}>
        {items.map((x) => (
          <li key={x.id} class={cx(s.prepRow, x.done && s.prepDone)} data-done={x.done ? 'true' : 'false'} data-item={x.id}>
            <span class={cx(s.mark, x.done ? s.markDone : s.markTodo)} aria-hidden="true">
              {x.done && <Icon name="check" size={14} stroke={3.2} />}
            </span>
            <span class={s.prepBody}>
              <span class={s.prepLabel}>
                {x.label}
                <span class="ui-visually-hidden">{x.done ? '（完了）' : '（まだ）'}</span>
              </span>
              {x.sub && <span class={s.prepSub}>{x.sub}</span>}
            </span>
            {x.action && (
              <Button size="sm" variant="plain" busy={busyAction === x.action.id} data-action={x.action.id} onClick={() => onAction?.(x.action!.id, x.id)}>
                {x.action.label}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
