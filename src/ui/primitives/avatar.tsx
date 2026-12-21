import { SUSHI_LABEL, type SushiAvatar } from '../../contracts/room.ts';
import { SUSHI_COLORS, Sushi } from '../art/sushi.tsx';
import { cx } from '../util.ts';
import s from './avatar.module.css';

export interface AvatarProps {
  kind: SushiAvatar;
  /** 呼び名（読み上げとヒントに使う） */
  name?: string;
  size?: number;
  /** 進行役の印 */
  host?: boolean;
  /** つながっていない（うすく） */
  away?: boolean;
  /** 出てきたときに、ぽんと跳ねる */
  appear?: boolean;
  /** 自分の色の輪を付ける（既定 true） */
  ring?: boolean;
  class?: string;
}

/** お皿に乗ったすし（その人の印） */
export function Avatar({ kind, name, size = 36, host, away, appear, ring = true, class: cls }: AvatarProps) {
  const label = name ? `${name}（${SUSHI_LABEL[kind]}${host ? '・進行役' : ''}）` : SUSHI_LABEL[kind];
  return (
    <span
      class={cx(s.avatar, away && s.away, appear && s.appear, cls)}
      style={{ width: `${size}px`, height: `${size}px`, '--av-ring': ring ? SUSHI_COLORS[kind].bg : 'var(--ui-line)' }}
      role="img"
      aria-label={label}
      title={label}
    >
      <Sushi kind={kind} size={Math.round(size * 0.8)} />
      {host && (
        <span class={s.hostMark} aria-hidden="true">
          <svg width="62%" height="62%" viewBox="0 0 12 12">
            <path d="M3 11V1.6" stroke="#fff" stroke-width="1.6" stroke-linecap="round" />
            <path d="M3.4 1.8 10 4.4 3.4 7z" fill="#f2c14e" />
          </svg>
        </span>
      )}
    </span>
  );
}

export interface AvatarStackProps {
  people: { kind: SushiAvatar; name?: string; host?: boolean; away?: boolean }[];
  size?: number;
  /** これより多いと「+n」 */
  max?: number;
  /** うしろの地の色（重なりのふちに使う） */
  bg?: string;
  class?: string;
}

export function AvatarStack({ people, size = 28, max = 5, bg, class: cls }: AvatarStackProps) {
  const shown = people.slice(0, max);
  const rest = people.length - shown.length;
  return (
    <span class={cx(s.stack, cls)} style={{ '--stack-size': `${size}px`, '--stack-bg': bg ?? '#fff' }}>
      {shown.map((p) => (
        <span class={s.stackItem}>
          <Avatar kind={p.kind} name={p.name} size={size} host={p.host} away={p.away} />
        </span>
      ))}
      {rest > 0 && (
        <span class={s.more} style={{ width: `${size}px`, height: `${size}px` }} aria-label={`ほか ${rest} 人`}>
          +{rest}
        </span>
      )}
    </span>
  );
}

export interface SushiCursorProps {
  kind: SushiAvatar;
  name: string;
  /** 名札の後ろに小さく（「うごかし中」など） */
  note?: string;
  /** 位置（画面の px）。transform で動かす */
  x?: number;
  y?: number;
  class?: string;
}

/** みんなのカーソル。矢印の上にすしが乗り、名札が付く。先っぽが (x, y) */
export function SushiCursor({ kind, name, note, x = 0, y = 0, class: cls }: SushiCursorProps) {
  const c = SUSHI_COLORS[kind];
  return (
    <div class={cx(s.cursor, cls)} style={{ transform: `translate3d(${x}px, ${y}px, 0)` }} aria-hidden="true">
      <svg class={s.cursorArrow} width="22" height="24" viewBox="0 0 22 24">
        <path d="M2.5 2.2 19 11.6l-7 1.7-3.6 7.2z" fill={c.bg} stroke="#fff" stroke-width="2.2" stroke-linejoin="round" />
      </svg>
      <div class={s.cursorRider}>
        <Sushi kind={kind} size={26} class={s.cursorSushi} />
        <span class={s.tag} style={{ background: c.bg, color: c.fg }}>
          {name}
          {note && <span class={s.tagNote}>{note}</span>}
        </span>
      </div>
    </div>
  );
}
