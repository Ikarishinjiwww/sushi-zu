import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import type { MissionId } from '../../contracts/room.ts';
import { cx } from '../util.ts';
import { Icon } from '../art/icons.tsx';
import s from './panel.module.css';

/** タブの名前の下の 1 行（〔使い方〕の「詳しい説明」も、同じ文を使う） */
export const TAB_LINES: Partial<Record<MissionId, string>> = {
  daimoku: '投票で決めます。文は、だれでも直せます',
  narabe: '用紙の向きと、ブロックの並べ方を決めます',
  funiki: '色・フォント・形を決めます',
  sushi: 'イラストやスタンプを追加します',
  shiage: '印刷の前に確認して、PDFを作ります',
};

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
  // 作り直し 2: タブはどれからでも開けるので、「ステップ4/6」の番号は出さない（kicker を渡されたときだけ出す）
  const label = kicker;
  // タブの説明は、この 1 行だけ（AI-FIRST 8-4）。5 つのタブの文は、ここに 1 か所
  // パネルが goal を渡したとき（仕上げは、ホストとメンバーで文が違う）は、そちらを出す
  const line = goal || (mission && TAB_LINES[mission]);
  return (
    <aside class={cx(s.panel, cls)} aria-label={title} {...rest}>
      <div class={s.head} data-guide="panel-head">
        <div class={s.headRow}>
          {label && <Kicker text={label} />}
          <h2 class={s.title}>{title}</h2>
        </div>
        {line && <p class={s.goal}>{line}</p>}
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

/** 縦長のせまい画面（タブレットの縦など）で、パネルの高さ（画面の高さに対する割合）の範囲 */
const PANEL_SHARE = { min: 0.25, max: 0.7, start: 0.45 };

/**
 * 部屋の画面の骨組み: 上のバー / 舞台 / 右のパネル。親の大きさいっぱいに広がる。
 * 幅 900px より狭い縦長の画面（タブレットの縦）だけは、パネルを下に置く（高さは画面の 45%。上のふちを引いて上げ下げ）。
 * パソコンの横長の画面の形は変えない（つまみは display: none のまま、位置も取らない）。
 */
export function RoomFrame({ bar, stage, panel, class: cls }: RoomFrameProps) {
  const [share, setShare] = useState(PANEL_SHARE.start);
  const drag = useRef<{ y: number; h: number; total: number } | null>(null);
  const room = useRef<HTMLDivElement>(null);
  const onDown = (e: PointerEvent) => {
    const el = room.current;
    if (!el) return;
    const total = el.getBoundingClientRect().height || window.innerHeight;
    drag.current = { y: e.clientY, h: share * total, total };
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* なくてもよい */
    }
    e.preventDefault();
  };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const h = d.h + (d.y - e.clientY);
    setShare(Math.min(PANEL_SHARE.max, Math.max(PANEL_SHARE.min, h / d.total)));
  };
  const onUp = () => {
    drag.current = null;
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowUp') setShare((v) => Math.min(PANEL_SHARE.max, v + 0.05));
    else if (e.key === 'ArrowDown') setShare((v) => Math.max(PANEL_SHARE.min, v - 0.05));
    else return;
    e.preventDefault();
  };
  return (
    <div ref={room} class={cx(s.room, cls)} data-testid="room-frame" style={{ '--ui-panel-share': String(share) }}>
      <div class={s.roomBar}>{bar}</div>
      <div class={s.roomStage}>{stage}</div>
      <div class={s.roomPanel}>
        <div
          class={s.roomGrip}
          role="separator"
          aria-orientation="horizontal"
          aria-label="パネルの高さ（上下の矢印キーで変えられます）"
          aria-valuemin={Math.round(PANEL_SHARE.min * 100)}
          aria-valuemax={Math.round(PANEL_SHARE.max * 100)}
          aria-valuenow={Math.round(share * 100)}
          tabIndex={0}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onKeyDown={onKey}
          data-testid="room-grip"
        >
          <span class={s.roomGripBar} aria-hidden="true" />
        </div>
        {panel}
      </div>
    </div>
  );
}
