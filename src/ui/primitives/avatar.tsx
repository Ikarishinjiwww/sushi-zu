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
  const label = name ? `${name}（${SUSHI_LABEL[kind]}${host ? '・ホスト' : ''}）` : SUSHI_LABEL[kind];
  return (
    <span
      class={cx(s.avatar, away && s.away, appear && s.appear, !ring && s.noRing, cls)}
      style={{ width: `${size}px`, height: `${size}px` }}
      role="img"
      aria-label={label}
      title={label}
    >
      <Sushi kind={kind} size={Math.round(size * 0.84)} class={s.avatarSushi} />
      {host && (
        <span class={s.hostMark} aria-hidden="true">
          <svg width="62%" height="62%" viewBox="0 0 12 12">
            <path d="M3.2 10.6V1.8" stroke="#fff" stroke-width="1.7" stroke-linecap="round" />
            <path d="M3.6 2 9.8 4.5 3.6 7z" fill="#fff" />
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
        <span class={s.more} style={{ width: `${size}px`, height: `${size}px` }} aria-label={`ほか${rest}人`}>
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

/** カーソルの矢印の色（名札の色より一段濃く。白いポスターの上でも見える） */
const ARROW: Record<SushiAvatar, string> = {
  maguro: '#f0607e',
  ebi: '#f78a55',
  tamago: '#ebc03a',
  ikura: '#f27744',
  kappa: '#3fbf86',
  salmon: '#f59a72',
  ika: '#5fafF6',
  anago: '#b98a5c',
  shari: '#8b93a7',
};

/** みんなのカーソル。矢印の先に、すしの乗った丸い台と名札。先っぽが (x, y) */
export function SushiCursor({ kind, name, note, x = 0, y = 0, class: cls }: SushiCursorProps) {
  const c = SUSHI_COLORS[kind] ?? SUSHI_COLORS.maguro;
  return (
    <div class={cx(s.cursor, cls)} style={{ transform: `translate3d(${x}px, ${y}px, 0)`, '--cur': c.bg }} aria-hidden="true">
      <svg class={s.cursorArrow} width="18" height="20" viewBox="0 0 20 22">
        <path d="M3 2.6c0-.9 1-1.4 1.7-.8l12.6 10.1c.8.6.3 1.8-.7 1.8h-5.4l-3 5.6c-.4.8-1.6.7-1.9-.1L3 2.6z" fill={ARROW[kind] ?? c.bg} stroke="#fff" stroke-width="2" stroke-linejoin="round" />
      </svg>
      <div class={s.cursorRider}>
        <span class={s.puck}>
          <Sushi kind={kind} size={26} class={s.cursorSushi} />
        </span>
        <span class={s.tag} style={{ background: c.bg, color: c.fg }}>
          {name}
          {note && <span class={s.tagNote}>{note}</span>}
        </span>
      </div>
    </div>
  );
}
