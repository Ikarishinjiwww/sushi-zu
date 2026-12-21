import type { ComponentChildren } from 'preact';
import { MISSIONS, type MissionId } from '../../contracts/room.ts';
import { cx } from '../util.ts';
import { Plate } from './plates.tsx';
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
  class?: string;
  'data-testid'?: string;
}

/** 右のパネル。見出し・目当て・中身（スクロール）・下に固定のボタン */
export function PanelShell({ mission, title, goal, peek, children, primary, primaryNote, class: cls, ...rest }: PanelShellProps) {
  const idx = mission ? MISSIONS.findIndex((m) => m.id === mission) : -1;
  return (
    <aside class={cx(s.panel, cls)} aria-label={title} {...rest}>
      <div class={s.head}>
        {mission && idx >= 0 && (
          <div class={s.kicker}>
            <Plate mission={mission} state="plain" size={22} />
            <span class={s.kickerNum}>
              ミッション {idx + 1} / {MISSIONS.length}
            </span>
          </div>
        )}
        <h2 class={s.title}>{title}</h2>
        {goal && <p class={s.goal}>{goal}</p>}
        {peek && <div class={s.peek}>{peek}</div>}
      </div>
      <div class={s.scroll} tabIndex={-1}>
        {children}
      </div>
      {primary && (
        <div class={s.foot}>
          {primaryNote && <p class={s.footNote}>{primaryNote}</p>}
          {primary}
        </div>
      )}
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
