/**
 * 「このタブでできること」（作り直し 2・DESIGN 6 章）。各タブのパネルのいちばん上に置く。1〜4 行。
 * 進みぐあい・✓・「いま」の色は持たない。行を押すと、相手（data-guide="<target>"）までスクロールして 1 回強く光らせる。
 * 行に demo があれば〔見本を見る〕（舞台の見本の動き。データは変えない）。
 *
 *   <TabAbilities items={[{ id: 'move', text: 'ブロックをつかんで動かせます', target: 'blocks', demo: () => ctx.demo('move') }]} />
 */
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { Icon, type IconName } from '../art/icons.tsx';
import { cx } from '../util.ts';
import s from './abilities.module.css';

export interface TabAbility {
  id: string;
  text: ComponentChildren;
  /** 小さい添え書き（1 行） */
  sub?: ComponentChildren;
  /** 行の左の絵 */
  icon?: IconName;
  /** 押したとき光らせる相手（data-guide の値）。舞台の外・パネルの中のどちらでもよい */
  target?: string;
  /** 押したときにすること（target のかわり・または一緒に） */
  onClick?: () => void;
  /** 〔見本を見る〕 */
  demo?: () => void;
}

export interface TabAbilitiesProps {
  items: TabAbility[];
  /** 見出し（既定「このタブでできること」） */
  title?: string;
  /** 見出しの下の 1 行（タブの説明） */
  lead?: ComponentChildren;
  /**
   * 覚える名前（ふつうはタブの id）。あれば、そのタブを はじめて開いたときだけ大きく出し、
   * 2 回目からは説明の 1 行と〔できること ▾〕にたたむ（このブラウザが覚える）
   */
  memory?: string;
  class?: string;
}

function seenBefore(memory: string | undefined): boolean {
  if (!memory) return false;
  try {
    const k = `sushi:abilities-seen:${memory}`;
    const v = localStorage.getItem(k) === '1';
    if (!v) localStorage.setItem(k, '1');
    return v;
  } catch {
    return false;
  }
}

/** data-guide="<target>" の相手まで動いて、1 回強く光らせる（ほかの役も使える） */
export function flashGuide(target: string): boolean {
  try {
    const els = Array.from(document.querySelectorAll<HTMLElement>(`[data-guide="${CSS.escape(target)}"]`)).filter((el) => el.getClientRects().length > 0);
    const el = els[0];
    if (!el) return false;
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    el.removeAttribute('data-guide-flash');
    // 付けなおしでアニメーションをやり直す
    void el.offsetWidth;
    el.setAttribute('data-guide-flash', 'on');
    setTimeout(() => el.removeAttribute('data-guide-flash'), 1600);
    return true;
  } catch {
    return false;
  }
}

export function TabAbilities({ items, title = 'このタブでできること', lead, memory, class: cls }: TabAbilitiesProps) {
  // 2 回目からは、たたんだ形で始める（開いたあとは、このパネルを開いているあいだ開いたまま）
  const [open, setOpen] = useState(() => !seenBefore(memory));
  if (items.length === 0 && !lead) return null;
  if (!open) {
    return (
      <section class={cx(s.box, s.boxFolded, cls)} data-testid="tab-abilities" data-folded="true" aria-label={title}>
        {lead && <p class={s.leadFolded}>{lead}</p>}
        {items.length > 0 && (
          <button type="button" class={s.more} aria-expanded="false" onClick={() => setOpen(true)} data-testid="tab-abilities-open">
            できること
            <Icon name="chevronDown" size={13} stroke={2.6} />
          </button>
        )}
      </section>
    );
  }
  return (
    <section class={cx(s.box, cls)} data-testid="tab-abilities" aria-label={title}>
      <h3 class={s.title}>{title}</h3>
      {lead && <p class={s.lead}>{lead}</p>}
      {items.length > 0 && (
        <ul class={s.list}>
          {items.map((it) => {
            const press = it.target || it.onClick ? () => {
              it.onClick?.();
              if (it.target) flashGuide(it.target);
            } : undefined;
            return (
              <li class={s.row} key={it.id} data-ability={it.id}>
                {press ? (
                  <button type="button" class={s.main} onClick={press}>
                    <Icon name={it.icon ?? 'chevronRight'} size={15} stroke={2.4} class={s.icon} />
                    <span class={s.text}>
                      {it.text}
                      {it.sub && <small class={s.sub}>{it.sub}</small>}
                    </span>
                  </button>
                ) : (
                  <span class={s.main}>
                    <Icon name={it.icon ?? 'chevronRight'} size={15} stroke={2.4} class={s.icon} />
                    <span class={s.text}>
                      {it.text}
                      {it.sub && <small class={s.sub}>{it.sub}</small>}
                    </span>
                  </span>
                )}
                {it.demo && (
                  <button type="button" class={s.demo} onClick={it.demo} data-testid={`demo-${it.id}`}>
                    見本を見る
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
