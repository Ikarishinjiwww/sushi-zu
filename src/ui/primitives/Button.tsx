import type { ComponentChildren, TargetedMouseEvent } from 'preact';
import { Icon, type IconName } from '../art/icons.tsx';
import { cx } from '../util.ts';
import { Spinner } from './feedback.tsx';
import s from './Button.module.css';

export interface ButtonProps {
  children: ComponentChildren;
  /** primary = いちばん大事な 1 つ / plain = 白い札 / quiet = 文字だけ / danger = 消す / onDark = のれんの上 */
  variant?: 'primary' | 'plain' | 'quiet' | 'danger' | 'onDark';
  size?: 'sm' | 'md' | 'lg';
  icon?: IconName;
  /** 右に付ける記号 */
  iconEnd?: IconName;
  /** 待っている間。押せなくなり、くるくるが出る（幅は変わらない） */
  busy?: boolean;
  disabled?: boolean;
  block?: boolean;
  type?: 'button' | 'submit';
  onClick?: (e: TargetedMouseEvent<HTMLButtonElement>) => void;
  title?: string;
  class?: string;
  'aria-label'?: string;
  'data-testid'?: string;
  /** 案内の「いま」の行と結ぶ名前（tokens.css の光の輪が付く） */
  'data-guide'?: string;
  /** 押せる行の印（e2e が選ぶため。HostChecklist の行のボタンなど） */
  'data-action'?: string;
  'aria-describedby'?: string;
}

export function Button({
  children,
  variant = 'plain',
  size = 'md',
  icon,
  iconEnd,
  busy = false,
  disabled = false,
  block = false,
  type = 'button',
  onClick,
  title,
  class: cls,
  ...rest
}: ButtonProps) {
  const iconSize = size === 'lg' ? 22 : size === 'sm' ? 18 : 20;
  return (
    <button
      type={type}
      class={cx(s.btn, s[variant], size !== 'md' && s[size], block && s.block, cls)}
      disabled={disabled}
      aria-busy={busy ? 'true' : undefined}
      aria-disabled={busy ? 'true' : undefined}
      title={title}
      onClick={(e) => {
        if (busy || disabled) {
          e.preventDefault();
          return;
        }
        onClick?.(e);
      }}
      {...rest}
    >
      <span class={cx(s.label, busy && s.busyLabel)}>
        {busy ? <Spinner size={iconSize - 2} /> : icon ? <Icon name={icon} size={iconSize} /> : null}
        <span>{children}</span>
        {iconEnd && <Icon name={iconEnd} size={iconSize - 2} />}
      </span>
    </button>
  );
}

export interface IconButtonProps {
  icon: IconName;
  /** 読み上げとヒントに使う名前（必須） */
  label: string;
  onClick?: (e: TargetedMouseEvent<HTMLButtonElement>) => void;
  /** solid = 白い丸い札 / dark = のれんの上 */
  tone?: 'ghost' | 'solid' | 'dark';
  round?: boolean;
  size?: 'md' | 'lg';
  pressed?: boolean;
  disabled?: boolean;
  /** title 属性でヒントを出すか（Tooltip で包むときは false） */
  nativeTitle?: boolean;
  class?: string;
  children?: ComponentChildren;
  'data-testid'?: string;
  /** 案内の「いま」の行と結ぶ名前 */
  'data-guide'?: string;
}

export function IconButton({ icon, label, onClick, tone = 'ghost', round, size = 'md', pressed, disabled, nativeTitle = true, class: cls, children, ...rest }: IconButtonProps) {
  return (
    <button
      type="button"
      class={cx(s.icon, tone === 'solid' && s.iconSolid, tone === 'dark' && s.iconDark, round && s.iconRound, size === 'lg' && s.iconLg, cls)}
      aria-label={label}
      title={nativeTitle ? label : undefined}
      aria-pressed={pressed === undefined ? undefined : pressed ? 'true' : 'false'}
      disabled={disabled}
      onClick={onClick}
      {...rest}
    >
      <Icon name={icon} size={size === 'lg' ? 24 : 20} />
      {children}
    </button>
  );
}
