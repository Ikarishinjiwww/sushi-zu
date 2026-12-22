import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { MISSIONS, SUSHI_LABEL, type MissionId, type SushiAvatar } from '../../contracts/room.ts';
import { Icon } from '../art/icons.tsx';
import { Sushi } from '../art/sushi.tsx';
import { Avatar } from '../primitives/avatar.tsx';
import { Button, IconButton } from '../primitives/Button.tsx';
import { Badge } from '../primitives/choices.tsx';
import { Tooltip } from '../primitives/overlay.tsx';
import { cx, formatClock } from '../util.ts';
import type { PlateState } from './plates.tsx';
import s from './bar.module.css';

// ───────── Timer ─────────

export interface TimerProps {
  /** 終わりの時刻（ms）。0 なら計っていない */
  endsAt: number;
  /** そのステップの目安（分） */
  minutes: number;
  /** いまの時刻を外から渡す（見本や試験用）。無ければ自分で 1 秒ごとに進む */
  now?: number;
  /** 明るい地の上で使う（いまは、どの地でも同じ見た目） */
  light?: boolean;
  class?: string;
}

/**
 * 残り時間「残り9:57」。へこんだ溝のカプセル。
 * 過ぎても止めず「目安を2分超過」と静かに出す（赤くしない・点滅させない）。
 */
export function Timer({ endsAt, minutes, now, class: cls }: TimerProps) {
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    if (now !== undefined || !endsAt) return;
    const iv = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(iv);
  }, [now, endsAt]);
  if (!endsAt) return null;
  const t = now ?? tick;
  const leftMs = endsAt - t;
  const over = leftMs <= 0;
  const leftSec = Math.ceil(leftMs / 1000);
  const overMin = Math.max(1, Math.ceil(-leftMs / 60_000));
  const total = Math.max(1, minutes * 60);
  const frac = over ? 0 : Math.min(1, leftSec / total);
  const C = 2 * Math.PI * 7;
  return (
    <span class={cx(s.timer, over && s.timerOver, cls)} role="timer" aria-label={over ? `目安の時間を${overMin}分超過` : `残り${formatClock(leftSec)}`}>
      <svg class={s.ring} width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
        <circle class={s.ringTrack} cx="10" cy="10" r="7" fill="none" stroke-width="3" />
        <circle class={s.ringFill} cx="10" cy="10" r="7" fill="none" stroke-width="3" stroke-linecap="round" stroke-dasharray={C} stroke-dashoffset={C * (1 - frac)} />
      </svg>
      {over ? (
        <span class={s.timerText}>{`目安を${overMin}分超過`}</span>
      ) : (
        <span class={s.timerText}>
          <span class={s.timerWord}>残り</span>
          <b class={s.timerNum}>{formatClock(leftSec)}</b>
        </span>
      )}
    </span>
  );
}

// ───────── MissionBar（ステップの並び） ─────────

export interface MissionBarProps {
  /** ルームのいまのステップ */
  current: MissionId;
  /** 自分が開いているステップ（いまとちがうとき下に印） */
  viewing?: MissionId;
  /** できたステップ（無ければ current より前をすべて done とする） */
  done?: MissionId[];
  /** ステップを押したとき。ホストなら「全員をこのステップへ」、メンバーなら「自分だけ開く」として使う */
  onStep?: (id: MissionId) => void;
  isHost?: boolean;
  /** いまのステップのビーズに乗るすし（ふつうは自分のアイコン）。既定 たまご */
  sushi?: SushiAvatar;
  class?: string;
}

/**
 * 6 つのステップを、溝の上のビーズでならべる。
 * できた = ミントのチェック / いま = はずむすしと「いまここ」 / まだ = 薄い丸。
 */
export function MissionBar({ current, viewing, done, onStep, isHost, sushi = 'tamago', class: cls }: MissionBarProps) {
  const ci = MISSIONS.findIndex((m) => m.id === current);
  return (
    <nav class={cx(s.missions, cls)} aria-label="ステップ">
      <ol class={s.stepList}>
        {MISSIONS.map((m, i) => {
          const state: PlateState = m.id === current ? 'current' : (done ? done.includes(m.id) : i < ci) ? 'done' : 'upcoming';
          const tip = m.id === current ? `いま: ${m.goal}` : isHost ? `全員を「${m.name}」へ` : `「${m.name}」を自分だけ開く`;
          return (
            <li class={s.stepItem} data-state={state} key={m.id}>
              <Tooltip text={tip}>
                <button
                  type="button"
                  class={s.step}
                  data-state={state}
                  data-viewing={viewing && viewing !== current && viewing === m.id ? 'true' : 'false'}
                  aria-current={m.id === current ? 'step' : undefined}
                  aria-label={`${i + 1}. ${m.name}${state === 'done' ? '（完了）' : state === 'current' ? '（いまここ）' : ''}`}
                  onClick={() => onStep?.(m.id)}
                >
                  <span class={s.bead} aria-hidden="true">
                    {state === 'done' ? (
                      <svg viewBox="0 0 24 24" width="14" height="14">
                        <path d="M5.5 12.6l4.1 4 8.9-9.2" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" />
                      </svg>
                    ) : state === 'current' ? (
                      <Sushi kind={sushi} size={40} class={s.beadSushi} />
                    ) : null}
                  </span>
                  <span class={s.stepName}>
                    {m.name}
                    {state === 'current' && <small class={s.here}>いまここ</small>}
                  </span>
                </button>
              </Tooltip>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

// ───────── TabBar（5 つのタブ。作り直し 2） ─────────

/** 上のバーのタブ（集合は無い）。だれでも・いつでも・どれからでも開ける */
export const TAB_IDS: MissionId[] = ['lobby', 'daimoku', 'narabe', 'funiki', 'sushi', 'shiage'];
/** タブの名前（'lobby' は「やること」。ほかは MISSIONS の名前） */
export function tabName(id: MissionId): string {
  return id === 'lobby' ? 'やること' : MISSIONS.find((x) => x.id === id)?.name ?? '';
}

export interface TabPerson {
  uid: string;
  name: string;
  avatar: SushiAvatar;
}

export interface TabBarProps {
  /** 自分が開いているタブ */
  viewing: MissionId;
  onTab?: (id: MissionId) => void;
  /** タブの下に出す、そのタブを開いているほかの人 */
  people?: Partial<Record<MissionId, TabPerson[]>>;
  /** 小さい「決定」の印を付けるタブ（タイトルが決まっているとき） */
  decided?: MissionId[];
  /** タブの名前の横の小さい数（「やること」の「3/7」） */
  counts?: Partial<Record<MissionId, string>>;
  /** 開いているタブのすし（ふつうは自分のアイコン） */
  sushi?: SushiAvatar;
  class?: string;
}

/**
 * 6 つのタブ（〔やること〕+ 5 つ）。押すと、自分の画面だけ右のパネルがそのタブになる。
 * ✓・「いまここ」・番号は出さない。開いているタブは、すしの絵 + 太字。タブの下に、そこにいるほかの人の小さいアイコン。
 */
export function TabBar({ viewing, onTab, people, decided, counts, sushi = 'tamago', class: cls }: TabBarProps) {
  return (
    <nav class={cx(s.tabs, cls)} aria-label="タブ">
      <ul class={s.tabList} role="tablist">
        {TAB_IDS.map((id) => {
          const m = { name: tabName(id) };
          const on = id === viewing;
          const ps = people?.[id] ?? [];
          const shown = ps.slice(0, 3);
          const more = ps.length - shown.length;
          return (
            <li class={s.tabItem} key={id}>
              <button
                type="button"
                role="tab"
                class={s.tab}
                data-on={on ? 'true' : 'false'}
                aria-selected={on}
                data-testid={`tab-${id}`}
                data-tab={id}
                onClick={() => onTab?.(id)}
              >
                {on && <Sushi kind={sushi} size={30} class={s.tabSushi} />}
                <span class={s.tabName}>{m.name}</span>
                {counts?.[id] && <span class={s.tabCount}>{counts[id]}</span>}
                {decided?.includes(id) && <span class={s.tabDecided}>決定</span>}
              </button>
              {shown.length > 0 && (
                <span class={s.tabPeople} aria-label={`${m.name}を開いている人: ${ps.map((p) => p.name).join('、')}`} data-testid={`tab-people-${id}`}>
                  {shown.map((p) => (
                    <span class={s.tabPerson} key={p.uid} title={p.name}>
                      <Sushi kind={p.avatar} size={16} />
                    </span>
                  ))}
                  {more > 0 && <span class={s.tabMore}>+{more}</span>}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

// ───────── ConnectionDot ─────────

export type ConnectionState = 'online' | 'syncing' | 'offline' | 'solo';

const CONN: Record<ConnectionState, { color: string; text: string }> = {
  online: { color: '#19b394', text: '接続済み' },
  syncing: { color: '#ebc03a', text: '同期中' },
  offline: { color: '#e8557a', text: '再接続中' },
  solo: { color: '#9aa0b2', text: 'このパソコンのみ' },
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
  /** いましていること（「スタイルを見ています」など） */
  doing?: string;
  /** 入ってきたばかり（ぽんと出る） */
  fresh?: boolean;
  /** その人のスマホが、カメラとしてつながっている（アイコンの右下に小さいスマホの印） */
  camera?: boolean;
}

export interface MemberListProps {
  members: MemberView[];
  /** まだ来ていない席の数（点線の丸で出す） */
  waitingSlots?: number;
  class?: string;
}

export function MemberList({ members, waitingSlots = 0, class: cls }: MemberListProps) {
  return (
    <ul class={cx(s.list, cls)} aria-label="ルームのメンバー">
      {members.map((m) => (
        <li class={cx(s.member, m.fresh && s.memberNew, m.me && s.memberMe)} key={m.uid}>
          <Avatar kind={m.avatar} name={m.name} host={m.host} away={m.away} size={40} appear={m.fresh} />
          <span class={s.memberText}>
            <span class={s.memberName}>{m.name}</span>
            <span class={s.memberSub}>{m.away ? '再接続中' : m.doing ?? SUSHI_LABEL[m.avatar]}</span>
          </span>
          <span class={s.memberIcons}>
            {m.me && <Badge tone="info">あなた</Badge>}
            {m.host && <Badge tone="neutral">ホスト</Badge>}
            {m.device === 'phone' && <Icon name="phone" size={18} label="スマホ" />}
          </span>
        </li>
      ))}
      {Array.from({ length: Math.max(0, waitingSlots) }, (_, i) => (
        <li class={s.waitingSlot} key={`w${i}`}>
          <span class={s.waitingPlate} aria-hidden="true" />
          参加待ち
        </li>
      ))}
    </ul>
  );
}

// ───────── RoomBar（上のバー全体） ─────────

export interface RoomBarProps {
  mission: MissionId;
  /** タブ（作り直し 2）。あれば、ステップの並びのかわりにタブを出す */
  tabs?: TabBarProps;
  /** 〔できること〕を押した。無ければ出さない */
  onAbilities?: () => void;
  /** 〔できること〕の札が出ている */
  abilitiesOn?: boolean;
  /** 〔できること〕を軽く光らせる（入って最初の 3 分、まだ押していないとき） */
  abilitiesGlow?: boolean;
  viewing?: MissionId;
  isHost?: boolean;
  onStep?: (id: MissionId) => void;
  /** ホストだけ: 次のステップへ */
  onNext?: () => void;
  endsAt: number;
  now?: number;
  members: MemberView[];
  onMembers?: () => void;
  connection: ConnectionState;
  /** 元に戻せる操作があるか */
  canUndo?: boolean;
  /** 元に戻すの説明。だれの、なにを戻すか（「みつさんの『レイアウトを変更』を元に戻す」）。ボタンの名前と、上に出る説明になる */
  undoHint?: string;
  /** 戻せない理由（「接続が切れているあいだは、元に戻せません」）。canUndo が false のときの説明になる */
  undoBlocked?: string;
  onUndo?: () => void;
  /** ホストメニューを開く（ホストのときだけ出る） */
  onHost?: () => void;
  /** つながりや、送れなかったことの短い 1 行（メンバーの並びの左に、静かに出る）。無ければ出さない */
  status?: ComponentChildren;
  /** 「？」（使い方）を押した。無ければ「？」を出さない */
  onHelp?: () => void;
  /** ホストだけ: 必須の行が全部できた（「次のステップへ」を主ボタンの色にする） */
  nextReady?: boolean;
  /**
   * 戻せないときに「元に戻す」を押した（「元に戻せる操作がありません」を出すため）。
   * あれば、戻せないときもボタンは押せる（薄い見た目のまま）。無ければ押せない
   */
  onUndoBlocked?: () => void;
  class?: string;
}

export function RoomBar({
  mission,
  tabs,
  onAbilities,
  abilitiesOn,
  abilitiesGlow,
  viewing,
  isHost,
  onStep,
  onNext,
  endsAt,
  now,
  members,
  onMembers,
  connection,
  canUndo,
  undoHint,
  undoBlocked,
  onUndo,
  onHost,
  status,
  onHelp,
  nextReady,
  onUndoBlocked,
  class: cls,
}: RoomBarProps) {
  const m = MISSIONS.find((x) => x.id === mission) ?? MISSIONS[0]!;
  const last = mission === MISSIONS[MISSIONS.length - 1]!.id;
  const me = members.find((p) => p.me);
  const coins = members.filter((p) => p.device !== 'phone' || p.me);
  const shown = coins.slice(0, 6);
  const rest = members.length - shown.length;
  const undoText = canUndo ? undoHint ?? '1つ前の状態に戻す' : undoBlocked ?? '元に戻せる操作がありません';
  const undoSoft = !canUndo && !!onUndoBlocked;
  return (
    <header class={cx(s.bar, isHost && s.barHost, cls)} data-testid="room-bar">
      <div class={s.brand}>
        <Sushi kind="maguro" size={36} class={s.brandMark} />
        <span class={s.brandName}>
          すしーず<span class={s.brandSub}>ポスター工房</span>
        </span>
      </div>
      {tabs ? (
        <TabBar {...tabs} sushi={tabs.sushi ?? me?.avatar} />
      ) : (
        <MissionBar current={mission} viewing={viewing} onStep={onStep} isHost={isHost} sushi={me?.avatar} />
      )}
      {!tabs && isHost && onNext && !last && (
        <Button variant={nextReady ? 'primary' : 'plain'} size="sm" iconEnd="chevronRight" onClick={onNext} class={s.next} data-guide="next-step">
          次のステップへ
        </Button>
      )}
      {/* 空きは、ステップの並びとタイマーのあいだに置く（見本 B2: タイマーはメンバーの区切りのすぐ左。
          タイマーとメンバーのあいだが間のびして空かないように） */}
      <span class={s.spacer} />
      {status ? (
        <span class={s.status} role="status" data-testid="bar-status">
          {status}
        </span>
      ) : null}
      <Timer endsAt={endsAt} minutes={m.minutes} now={now} class={s.barTimer} />
      <button type="button" class={s.membersBtn} onClick={onMembers} aria-label={`ルームのメンバー（${members.length}人）`}>
        <ul class={s.coins} aria-hidden="true">
          {shown.map((p) => (
            <li class={cx(s.coin, p.me && s.coinMe, p.away && s.coinAway)} key={p.uid} title={p.name}>
              <Sushi kind={p.avatar} size={p.me ? 32 : 34} />
              {p.me && <span class={s.meTag}>あなた</span>}
              {p.camera && (
                <span class={s.cameraMark} title="スマホとつながっています">
                  <Icon name="phone" size={10} stroke={2.6} />
                </span>
              )}
            </li>
          ))}
          {rest > 0 && <li class={cx(s.coin, s.coinMore)}>+{rest}</li>}
          {/* せまいホストのバーだけ: 自分以外をまとめて「+N」（CSS で出し分け） */}
          {me && members.length > 1 && <li class={cx(s.coin, s.coinMore, s.coinAll)}>+{members.length - 1}</li>}
        </ul>
        {/* つながっているときは印を出さない（いつもあるものは、見えなくなる） */}
        {connection !== 'online' && <ConnectionDot state={connection} class={s.barConn} />}
      </button>
      <Tooltip text={undoText}>
        <button
          type="button"
          class={cx(s.undo, !canUndo && s.undoOff)}
          aria-label={canUndo && undoHint ? undoHint : !canUndo && undoBlocked ? undoBlocked : '元に戻す'}
          disabled={!canUndo && !undoSoft}
          aria-disabled={undoSoft ? 'true' : undefined}
          onClick={() => (canUndo ? onUndo?.() : onUndoBlocked?.())}
          data-testid="undo"
          data-guide="undo"
        >
          <Icon name="undo" size={18} stroke={2.6} />
          <span class={s.undoLabel}>元に戻す</span>
        </button>
      </Tooltip>
      {onAbilities && (
        <Tooltip text="ポスターでさわれる所を見せます">
          <button
            type="button"
            class={cx(s.abilities, abilitiesOn && s.abilitiesOn, abilitiesGlow && !abilitiesOn && s.abilitiesGlow)}
            aria-pressed={abilitiesOn ? 'true' : 'false'}
            onClick={onAbilities}
            data-testid="abilities"
          >
            <Icon name="fit" size={17} stroke={2.4} />
            <span class={s.abilitiesLabel}>できること</span>
          </button>
        </Tooltip>
      )}
      {onHelp && (
        <Tooltip text="使い方">
          <IconButton icon="help" label="使い方" tone="solid" onClick={onHelp} nativeTitle={false} class={s.help} data-testid="help" />
        </Tooltip>
      )}
      {isHost && (
        <Tooltip text="ホストメニュー">
          <button type="button" class={s.hostBtn} aria-label="ホストメニュー" onClick={onHost} data-testid="host-entry">
            <Icon name="flag" size={18} stroke={2.4} />
            <span class={s.hostLabel}>ホストメニュー</span>
          </button>
        </Tooltip>
      )}
    </header>
  );
}
