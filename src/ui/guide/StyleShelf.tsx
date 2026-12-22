/**
 * イラストの「画風を選ぶ」棚（案内の設計 12 章）。
 * 同じまぐろの握りを 18 の画風で描いた見本を、4 つの組に分けてならべる。見て、指して選ぶ。
 * 選んだものはミントの輪とチェック。「おすすめ」は小さな札。絵の URL は引数で受ける（部品は置き場所を知らない）。
 */
import { Icon } from '../art/icons.tsx';
import { cx } from '../util.ts';
import type { ArtStyleView } from './types.ts';
import s from './guide.module.css';

/** 組の呼び名と順（統括の決定: 立体／手描き／版画・紙／デジタル。画面の側は src/ai/styles.ts の ART_GROUPS を渡す） */
export const ART_GROUPS: readonly { id: string; label: string }[] = [
  { id: 'solid', label: '立体' },
  { id: 'paint', label: '手描き' },
  { id: 'print', label: '版画・紙' },
  { id: 'graphic', label: 'デジタル' },
];

export const STYLE_SHELF_NOTE = '同じ題材を、画風だけ変えて描いた見本です。選ぶと、これから描くイラストがその画風でそろいます';

export interface StyleShelfProps {
  items: readonly ArtStyleView[];
  /** いまのルームの画風（見本の id）。無ければ null */
  value: string | null;
  onPick: (id: string) => void;
  /** 「おすすめ」の印を付ける id */
  recommended?: readonly string[];
  /** 組（無ければ ART_GROUPS） */
  groups?: readonly { id: string; label: string }[];
  /** 棚の一言（無ければ STYLE_SHELF_NOTE。空文字で出さない） */
  note?: string;
  /** 選べない（ロック中など） */
  disabled?: boolean;
  /** 見出し（既定「画風を選ぶ」） */
  title?: string;
  /** 1 段の列の数（無ければ、幅に合わせて約 70px ずつ）。近い画風の差を見せたいときは 3 など */
  columns?: number;
  class?: string;
  'data-testid'?: string;
}

export function StyleShelf({ items, value, onPick, recommended = [], groups = ART_GROUPS, note = STYLE_SHELF_NOTE, disabled, title = 'イラストの画風を選ぶ', columns, class: cls, ...rest }: StyleShelfProps) {
  const known = new Set(groups.map((g) => g.id));
  const rest_ = items.filter((x) => !known.has(x.group));
  const sections = [...groups.map((g) => ({ ...g, list: items.filter((x) => x.group === g.id) })), ...(rest_.length ? [{ id: 'other', label: 'その他', list: rest_ }] : [])].filter((g) => g.list.length > 0);
  return (
    <section class={cx(s.shelf, cls)} aria-label={title || 'イラストの画風'} data-testid={rest['data-testid'] ?? 'style-shelf'}>
      {title && <h3 class={s.shelfTitle}>{title}</h3>}
      {note && <p class={s.shelfNote}>{note}</p>}
      {sections.map((g) => (
        <div key={g.id} class={s.shelfGroup} role="radiogroup" aria-label={g.label}>
          <span class={s.shelfGroupName}>{g.label}</span>
          <ul class={s.shelfGrid} style={columns && columns > 0 ? { gridTemplateColumns: `repeat(${Math.round(columns)}, minmax(0, 1fr))` } : undefined}>
            {g.list.map((x) => {
              const on = value === x.id;
              return (
                <li key={x.id}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={on ? 'true' : 'false'}
                    class={cx(s.shelfItem, on && s.shelfOn)}
                    disabled={disabled}
                    onClick={() => onPick(x.id)}
                    data-style-id={x.id}
                  >
                    <span class={s.shelfImg}>
                      <img src={x.url} alt="" loading="lazy" decoding="async" draggable={false} />
                      {on && (
                        <span class={s.shelfCheck} aria-hidden="true">
                          <Icon name="check" size={13} stroke={3.4} />
                        </span>
                      )}
                      {recommended.includes(x.id) && <span class={s.shelfRec}>おすすめ</span>}
                    </span>
                    <span class={s.shelfLabel}>{x.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
