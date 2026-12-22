/**
 * はじめて入ったとき（1 回だけ・その人の画面だけ）のカード（作り直し 2・DESIGN 6 章）。紙芝居にしない、1 枚だけ。
 */
import type { JSX } from 'preact';
import { Button } from '../primitives/Button.tsx';
import { Dialog } from '../primitives/overlay.tsx';
import s from './welcome.module.css';

export interface WelcomeCardProps {
  open: boolean;
  /** 〔はじめる〕・閉じる */
  onStart: () => void;
  /** 〔できることを見る〕 */
  onShow: () => void;
}

function Pic({ kind }: { kind: 'blocks' | 'shared' | 'tabs' }): JSX.Element {
  // 小さい線の絵（24 の升目）。色は文字の色に合わせる
  return (
    <svg class={s.pic} viewBox="0 0 48 40" width="48" height="40" aria-hidden="true">
      {kind === 'blocks' && (
        <g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round">
          <rect x="4" y="5" width="40" height="30" rx="3" />
          <rect x="9" y="10" width="13" height="9" rx="1.5" fill="var(--ui-mint-pale)" />
          <rect x="26" y="10" width="13" height="20" rx="1.5" />
          <rect x="9" y="23" width="13" height="7" rx="1.5" />
          <path d="M18 15l6 6m0-4v4h-4" />
        </g>
      )}
      {kind === 'shared' && (
        <g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round">
          <rect x="14" y="6" width="20" height="26" rx="2.5" fill="var(--ui-mint-pale)" />
          <circle cx="7" cy="12" r="3.5" />
          <circle cx="41" cy="12" r="3.5" />
          <circle cx="7" cy="30" r="3.5" />
          <circle cx="41" cy="30" r="3.5" />
          <path d="M10 13l4 2m24-2l-4 2m-24 14l4-2m24 2l-4-2" />
        </g>
      )}
      {kind === 'tabs' && (
        <g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round">
          <rect x="4" y="8" width="11" height="7" rx="3.5" fill="var(--ui-mint-pale)" />
          <rect x="18" y="8" width="11" height="7" rx="3.5" />
          <rect x="32" y="8" width="11" height="7" rx="3.5" />
          <path d="M9.5 21v6m14-6v6m14-6v6" stroke-dasharray="1 3.2" />
          <rect x="4" y="29" width="39" height="6" rx="2" />
        </g>
      )}
    </svg>
  );
}

export function WelcomeCard({ open, onStart, onShow }: WelcomeCardProps) {
  return (
    <Dialog
      open={open}
      onClose={onStart}
      title="みんなで1枚のポスターをデザインします"
      actions={
        <>
          <Button variant="plain" onClick={onShow} data-testid="welcome-show">
            できることを見る
          </Button>
          <Button variant="primary" onClick={onStart} data-testid="welcome-start">
            はじめる
          </Button>
        </>
      }
    >
      <ul class={s.list} data-testid="welcome">
        <li class={s.row}>
          <Pic kind="blocks" />
          <span>
            <b>文章は変わりません。</b>
            変えられるのは、並べ方と大きさ・色とフォント・絵です
          </span>
        </li>
        <li class={s.row}>
          <Pic kind="shared" />
          <span>
            <b>だれかが変えると、全員のポスターが変わります。</b>
            〔元に戻す〕でいつでも戻せます
          </span>
        </li>
        <li class={s.row}>
          <Pic kind="tabs" />
          <span>
            <b>上のタブは、どれからでも、いつでも開けます。</b>
          </span>
        </li>
      </ul>
    </Dialog>
  );
}
