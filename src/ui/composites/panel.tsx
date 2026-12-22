import type { ComponentChildren } from 'preact';
import { MISSIONS, type MissionId } from '../../contracts/room.ts';
import { cx } from '../util.ts';
import { Icon } from '../art/icons.tsx';
import s from './panel.module.css';

export interface PanelShellProps {
  /** どのミッションの道具か（お皿と番号が付く）。無ければ title だけ */
  mission?: MissionId;
  title: string;
  /** ひとことの目当て */
  goal?: string;
  /** 見出しのすぐ下に、いつも見えていてほしいもの（FitMeter など） */
  peek?: ComponentChildren;
  children: ComponentChildren;
  /** 下に固定する大事なボタン */
  primary?: ComponentChildren;
  /** primary の上の小さな添え書き */
  primaryNote?: string;
  /** だれが決めるか（見出しの下に小さく 1 行。「投票で選び、ホストが決定します」） */
  who?: string;
  /** 見出しの上の小さい札（無ければ「ステップ4/6」を mission から作る） */
  kicker?: string;
  /** 「いまやること」（TaskCard）。見出しのすぐ下に置き、パネルをスクロールしても上に残る */
  guide?: ComponentChildren;
  /** パネルの下に固定する、もう 1 段（言葉でリクエストの欄など）。primary の下 */
  ask?: ComponentChildren;
  class?: string;
  'data-testid'?: string;
}

/** 「ステップ4/6」: 数字だけを数字の書体で（文の中の数字ではないので） */
function Kicker({ text }: { text: string }) {
  const m = /^(.*?)(\d+\/\d+)$/.exec(text);
  return (
    <span class={s.kicker}>
      {m ? (
        <>
          {m[1]}
          <b class={s.kickerNum}>{m[2]}</b>
        </>
      ) : (
        text
      )}
    </span>
  );
}

/**
 * 右のパネル（白い面。左に 1px の細い線）。
 *   見出し（「ステップ4/6」＋「スタイルを決める」、一言、だれが決めるか）
 *   → いまやること（guide。スクロールしても見えたまま）
 *   → 中身（スクロール）
 *   → 下に固定のボタン（primary）と、言葉でリクエストの欄（ask）
 */
export function PanelShell({ mission, title, goal, peek, children, primary, primaryNote, who, kicker, guide, ask, class: cls, ...rest }: PanelShellProps) {
  const idx = mission ? MISSIONS.findIndex((m) => m.id === mission) : -1;
  const label = kicker ?? (idx >= 0 ? `ステップ${idx + 1}/${MISSIONS.length}` : undefined);
  return (
    <aside class={cx(s.panel, cls)} aria-label={title} {...rest}>
      <div class={s.head} data-guide="panel-head">
        <div class={s.headRow}>
          {label && <Kicker text={label} />}
          <h2 class={s.title}>{title}</h2>
        </div>
        {goal && <p class={s.goal}>{goal}</p>}
        {who && (
          <p class={s.who}>
            <Icon name="people" size={14} stroke={2.4} />
            <span>{who}</span>
          </p>
        )}
        {peek && <div class={s.peek}>{peek}</div>}
      </div>
      {guide && <div class={s.guide}>{guide}</div>}
      <div class={s.scroll} tabIndex={-1}>
        {/* 中身を上にスクロールしているあいだだけ、「いまやること」の下の境目に 1px の線と短い白へのフェード
            （もぐった物がぶつ切りに見えないように。スクロールしていないときは出さない） */}
        <div class={s.fadeTop} aria-hidden="true" />
        {children}
      </div>
      {primary && (
        <div class={s.foot}>
          {primaryNote && <p class={s.footNote}>{primaryNote}</p>}
          {primary}
        </div>
      )}
      {ask && <div class={cx(s.foot, s.askFoot)}>{ask}</div>}
    </aside>
  );
}

/** パネルの中のまとまり（見出しつき） */
export function PanelSection({ title, note, children, class: cls }: { title?: string; note?: string; children: ComponentChildren; class?: string }) {
  return (
    <section class={cx(s.section, cls)}>
      {(title || note) && (
        <div class={s.sectionHead}>
          {title && <h3 class={s.sectionTitle}>{title}</h3>}
          {note && <span class={s.sectionNote}>{note}</span>}
        </div>
      )}
      {children}
    </section>
  );
}

export interface RoomFrameProps {
  bar: ComponentChildren;
  stage: ComponentChildren;
  panel: ComponentChildren;
  class?: string;
}

/** 部屋の画面の骨組み: 上のバー / 舞台 / 右のパネル。親の大きさいっぱいに広がる */
export function RoomFrame({ bar, stage, panel, class: cls }: RoomFrameProps) {
  return (
    <div class={cx(s.room, cls)} data-testid="room-frame">
      <div class={s.roomBar}>{bar}</div>
      <div class={s.roomStage}>{stage}</div>
      <div class={s.roomPanel}>{panel}</div>
    </div>
  );
}
