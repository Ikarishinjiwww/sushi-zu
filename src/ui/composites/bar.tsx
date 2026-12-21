import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { MISSIONS, SUSHI_LABEL, type MissionId, type SushiAvatar } from '../../contracts/room.ts';
import { Icon } from '../art/icons.tsx';
import { Sushi } from '../art/sushi.tsx';
import { Avatar, AvatarStack } from '../primitives/avatar.tsx';
import { Button, IconButton } from '../primitives/Button.tsx';
import { Badge } from '../primitives/choices.tsx';
import { Tooltip } from '../primitives/overlay.tsx';
import { cx, formatClock } from '../util.ts';
import { Plate, type PlateState } from './plates.tsx';
import s from './bar.module.css';

// ───────── Timer ─────────

export interface TimerProps {
  /** 終わりの時刻（ms）。0 なら計っていない */
  endsAt: number;
  /** そのミッションの目安（分）。輪の長さに使う */
  minutes: number;
  /** いまの時刻を外から渡す（見本や試験用）。無ければ自分で 1 秒ごとに進む */
  now?: number;
  /** 明るい地の上で使う */
  light?: boolean;
  class?: string;
}

/** のこり時間。過ぎても止まらず「+1:05」と出す（せかさない色で） */
export function Timer({ endsAt, minutes, now, light, class: cls }: TimerProps) {
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    if (now !== undefined || !endsAt) return;
    const iv = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(iv);
  }, [now, endsAt]);
  if (!endsAt) return null;
  const t = now ?? tick;
  const leftSec = (endsAt - t) / 1000;
  const over = leftSec < 0;
  const total = Math.max(1, minutes * 60);
  const frac = over ? 0 : Math.min(1, leftSec / total);
  const C = 2 * Math.PI * 7;
  return (
    <span class={cx(s.timer, light && s.timerLight, over && s.timerOver, cls)} role="timer" aria-label={over ? `目安を ${formatClock(-leftSec)} 過ぎた` : `のこり ${formatClock(leftSec)}`}>
      <svg class={s.ring} width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
        <circle class={s.ringTrack} cx="10" cy="10" r="7" fill="none" stroke-width="3" />
        <circle class={s.ringFill} cx="10" cy="10" r="7" fill="none" stroke-width="3" stroke-linecap="round" stroke-dasharray={C} stroke-dashoffset={C * (1 - frac)} />
      </svg>
      {over ? (
        <>
          <span class={s.timerWord}>目安から</span>+{formatClock(-leftSec)}
        </>
      ) : (
        <>
          <span class={s.timerWord}>のこり</span>
          {formatClock(leftSec)}
        </>
      )}
    </span>
  );
}

// ───────── MissionBar ─────────

export interface MissionBarProps {
  /** 部屋のいまのミッション */
  current: MissionId;
  /** 自分が開いているミッションの道具（いまとちがうとき下線） */
  viewing?: MissionId;
  /** できたミッション（無ければ current より前をすべて done とする） */
  done?: MissionId[];
  /** お皿を押したとき。進行役なら「みんなをそこへ進める」、組員なら「その道具を見る」として使う */
  onStep?: (id: MissionId) => void;
  isHost?: boolean;
  class?: string;
}

/** 6 つのミッションを、回転ずしのお皿でならべる */
export function MissionBar({ current, viewing, done, onStep, isHost, class: cls }: MissionBarProps) {
  const ci = MISSIONS.findIndex((m) => m.id === current);
  return (
    <nav class={cx(s.missions, cls)} aria-label="ミッション">
      {MISSIONS.map((m, i) => {
        const state: PlateState = m.id === current ? 'current' : (done ? done.includes(m.id) : i < ci) ? 'done' : 'upcoming';
        const tip = isHost && m.id !== current ? `みんなを「${m.name}」へ進める` : m.id === current ? `いま: ${m.goal}` : `「${m.name}」の道具を見る`;
        return (
          <>
            {i > 0 && <span class={cx(s.link, i <= ci && s.linkDone)} aria-hidden="true" />}
            <Tooltip text={tip}>
              <button
                type="button"
                class={s.step}
                data-state={state}
                data-viewing={viewing && viewing !== current && viewing === m.id ? 'true' : 'false'}
                aria-current={m.id === current ? 'step' : undefined}
                aria-label={`${i + 1}. ${m.name}${state === 'done' ? '（できた）' : state === 'current' ? '（いま）' : ''}`}
                onClick={() => onStep?.(m.id)}
              >
                <span class={s.plateWrap}>
                  <Plate mission={m.id} state={state} />
                </span>
                <span class={s.stepName}>{m.name}</span>
              </button>
            </Tooltip>
          </>
        );
      })}
    </nav>
  );
}

// ───────── ConnectionDot ─────────

export type ConnectionState = 'online' | 'syncing' | 'offline' | 'solo';

const CONN: Record<ConnectionState, { color: string; text: string }> = {
  online: { color: '#6cc57d', text: 'つながっている' },
  syncing: { color: '#f2c14e', text: 'そろえている' },
  offline: { color: '#e0565a', text: 'つなぎ直している' },
  solo: { color: '#b9c3d9', text: 'このパソコンだけ' },
};

export function ConnectionDot({ state, showText, class: cls }: { state: ConnectionState; showText?: boolean; class?: string }) {
  const c = CONN[state];
  return (
    <span class={cx(s.conn, cls)} role="status" aria-label={c.text} title={c.text}>
      <span class={s.connDot} data-state={state} style={{ '--dot': c.color }} />
      {showText && <span>{c.text}</span>}
    </span>
  );
}

// ───────── MemberList ─────────

export interface MemberView {
  uid: string;
  name: string;
  avatar: SushiAvatar;
  device?: 'pc' | 'phone';
  host?: boolean;
  me?: boolean;
  away?: boolean;
  /** いましていること（「ふんいきを見ている」など） */
  doing?: string;
  /** 入ってきたばかり（ぽんと出る） */
  fresh?: boolean;
}

export interface MemberListProps {
  members: MemberView[];
  /** まだ来ていない席の数（点線のお皿で出す） */
  waitingSlots?: number;
  class?: string;
}

export function MemberList({ members, waitingSlots = 0, class: cls }: MemberListProps) {
  return (
    <ul class={cx(s.list, cls)} aria-label="部屋にいる人">
      {members.map((m) => (
        <li class={cx(s.member, m.fresh && s.memberNew)} key={m.uid}>
          <Avatar kind={m.avatar} name={m.name} host={m.host} away={m.away} size={40} appear={m.fresh} />
          <span class={s.memberText}>
            <span class={s.memberName}>{m.name}</span>
            <span class={s.memberSub}>{m.away ? 'つなぎ直している' : m.doing ?? SUSHI_LABEL[m.avatar]}</span>
          </span>
          <span class={s.memberIcons}>
            {m.me && <Badge tone="info">あなた</Badge>}
            {m.host && <Badge tone="neutral">進行役</Badge>}
            {m.device === 'phone' && <Icon name="phone" size={18} label="スマホ" />}
          </span>
        </li>
      ))}
      {Array.from({ length: Math.max(0, waitingSlots) }, () => (
        <li class={s.waitingSlot}>
          <span class={s.waitingPlate} aria-hidden="true" />
          まだ来ていない
        </li>
      ))}
    </ul>
  );
}

// ───────── RoomBar（上のバー全体） ─────────

export interface RoomBarProps {
  mission: MissionId;
  viewing?: MissionId;
  isHost?: boolean;
  onStep?: (id: MissionId) => void;
  /** 進行役だけ: つぎのミッションへ */
  onNext?: () => void;
  endsAt: number;
  now?: number;
  members: MemberView[];
  onMembers?: () => void;
  connection: ConnectionState;
  /** もどせる操作があるか */
  canUndo?: boolean;
  /** もどすの説明。だれの、なにをもどすか（「みつ の『ならべかえた』をもどす」）。ボタンの名前と、上に出る説明になる */
  undoHint?: string;
  /** もどせない理由（「つながっていないあいだは、もどせない」）。canUndo が false のときの説明になる */
  undoBlocked?: string;
  onUndo?: () => void;
  /** 進行役の引き出しを開く（進行役のときだけ出る） */
  onHost?: () => void;
  /** つながりや、送れなかったことの短い 1 行（右の人の並びの左に、しずかに出る）。無ければ出さない */
  status?: ComponentChildren;
  class?: string;
}

export function RoomBar({ mission, viewing, isHost, onStep, onNext, endsAt, now, members, onMembers, connection, canUndo, undoHint, undoBlocked, onUndo, onHost, status, class: cls }: RoomBarProps) {
  const m = MISSIONS.find((x) => x.id === mission) ?? MISSIONS[0]!;
  const last = mission === MISSIONS[MISSIONS.length - 1]!.id;
  return (
    <header class={cx(s.bar, cls)} data-testid="room-bar">
      <div class={s.brand}>
        <Sushi kind="maguro" size={30} />
        <span class={s.brandName}>すしーず</span>
      </div>
      <span class={s.sep} aria-hidden="true" />
      <MissionBar current={mission} viewing={viewing} onStep={onStep} isHost={isHost} />
      <Timer endsAt={endsAt} minutes={m.minutes} now={now} />
      {isHost && onNext && !last && (
        <Button variant="onDark" size="sm" iconEnd="chevronRight" onClick={onNext}>
          つぎへ
        </Button>
      )}
      <span class={s.spacer} />
      <div class={s.right}>
        {status ? (
          <span class={s.status} role="status" data-testid="bar-status">
            {status}
          </span>
        ) : null}
        <button type="button" class={s.membersBtn} onClick={onMembers} aria-label={`部屋にいる人（${members.length} 人）`}>
          <AvatarStack people={members.map((p) => ({ kind: p.avatar, name: p.name, away: p.away }))} size={30} max={5} bg="var(--ui-ai-900)" />
          <ConnectionDot state={connection} />
        </button>
        <Tooltip text={canUndo ? undoHint ?? 'ひとつ前にもどす' : undoBlocked ?? 'もどせるものはまだない'}>
          <IconButton
            icon="undo"
            label={canUndo && undoHint ? undoHint : !canUndo && undoBlocked ? undoBlocked : 'もどす'}
            tone="dark"
            disabled={!canUndo}
            onClick={onUndo}
            nativeTitle={false}
            data-testid="undo"
          />
        </Tooltip>
        {isHost && (
          <Tooltip text="進行役の道具">
            <IconButton icon="flag" label="進行役の道具" tone="dark" onClick={onHost} nativeTitle={false} data-testid="host-entry" />
          </Tooltip>
        )}
      </div>
    </header>
  );
}
