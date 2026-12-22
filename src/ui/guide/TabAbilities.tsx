/**
 * flashGuide: data-guide の相手まで動いて、1 回強く光らせる。
 * 「このタブでできること」の箱（TabAbilities）は、やめた。
 */
import type { ComponentChildren } from 'preact';
import type { IconName } from '../art/icons.tsx';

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

/** やめた（AI-FIRST 8-4: 説明は、はじめての札と〔使い方〕だけ）。まだ置いているパネルがあっても、何も出さない */
export function TabAbilities(_props: TabAbilitiesProps) {
  return null;
}
