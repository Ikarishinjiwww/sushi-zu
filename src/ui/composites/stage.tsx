import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import type { Orientation } from '../../contracts/design.ts';
import { Icon } from '../art/icons.tsx';
import { Button, IconButton } from '../primitives/Button.tsx';
import { Tooltip } from '../primitives/overlay.tsx';
import { cx } from '../util.ts';
import s from './stage.module.css';

// ───────── Stage ─────────

export interface StageProps {
  /** ポスター（または編集の舞台）。灯りと紙目の上に置かれる */
  children?: ComponentChildren;
  /** 上に重ねる道具（自分で場所を決めるもの）。ポインターはこれらだけが受ける */
  chrome?: ComponentChildren;
  /**
   * 上のふちに、まんなかにそろえて縦に積むもの（お知らせ・ひとことの札）。
   * ToastStack は placement="top" で入れる。重ならずに下へ積まれる。
   */
  top?: ComponentChildren;
  /**
   * 下のふちの列（TryBar と StageControls）。左に TryBar、右に StageControls。
   * 横に入りきらないときは、StageControls が右下に残り、TryBar はその上の段に上がる（重ならない）。
   * 列の高さ（＋ふちの余白）を CSS 変数 --ui-stage-reserve-bottom に入れ、変わったら 'ui-stage-reserve' を出す。
   * 編集の舞台は、紙を「ぜんぶ見る」とき、この分だけ下を空ける。
   */
  dock?: ComponentChildren;
  /**
   * お知らせ（ToastStack placement="dock"）。舞台の左下、道具の列と同じ行に出る。
   * ためし中の帯があるときは、そのすぐ上。左があいていないほど せまいときは、道具の列の上。
   * 列の高さ（紙を空ける分）には数えない（知らせが出ても、紙は動かない）。
   */
  notices?: ComponentChildren;
  class?: string;
  'data-testid'?: string;
}

/** お知らせを道具と同じ行に置くのに要る、左のあきの幅（px）。これより せまければ、道具の列の上に出す */
const NOTICE_MIN_W = 300;
const NOTICE_MAX_W = 560;

/** 舞台の下の列のぶん空ける高さ（px）。列が無ければ 0 */
export const STAGE_RESERVE_VAR = '--ui-stage-reserve-bottom';
export const STAGE_RESERVE_EVENT = 'ui-stage-reserve';

/** ポスターが置かれる台。ほぼ無彩色で、上からあたたかい灯り。紙の色を正しく見られるように、まわりは静か */
export function Stage({ children, chrome, top, dock, notices, class: cls, ...rest }: StageProps) {
  const root = useRef<HTMLElement>(null);
  const dockEl = useRef<HTMLDivElement>(null);
  const hasDock = !!dock || !!notices;
  useLayoutEffect(() => {
    const el = root.current;
    const d = dockEl.current;
    if (!el) return;
    let last = -1;
    let lastNotice = '';
    const placeNotices = () => {
      if (!d) return;
      // 位置は、出てくる動き（transform）に左右されない値（offset*）で測る
      const tryEl = d.querySelector<HTMLElement>(':scope > [data-testid=try-bar]');
      const ctl = d.querySelector<HTMLElement>(':scope > [data-testid=stage-controls]');
      const W = Math.max(0, d.clientWidth);
      const H = d.clientHeight;
      let bottom = 0;
      let w = W;
      if (tryEl) {
        // ためし中の帯のすぐ上
        bottom = Math.max(0, Math.round(H - tryEl.offsetTop + 8));
      } else if (ctl) {
        const free = Math.floor(W - ctl.offsetWidth - 8);
        if (free >= NOTICE_MIN_W) w = free;
        else bottom = Math.round(H - ctl.offsetTop + 8);
      }
      const key = `${bottom}|${Math.min(NOTICE_MAX_W, w)}`;
      if (key === lastNotice) return;
      lastNotice = key;
      d.style.setProperty('--ui-notice-bottom', `${bottom}px`);
      d.style.setProperty('--ui-notice-w', `${Math.min(NOTICE_MAX_W, w)}px`);
    };
    const put = () => {
      placeNotices();
      // 列の上のふちから、舞台の下のふちまで（＋すき間 8px）。お知らせは数えない（出ても紙を動かさない）
      const kids = d ? [...d.children].filter((c) => !(c as HTMLElement).hasAttribute('data-ui-notices')) : [];
      const h = d && kids.length > 0 ? Math.ceil(el.getBoundingClientRect().bottom - d.getBoundingClientRect().top) + 8 : 0;
      if (h === last) return;
      last = h;
      el.style.setProperty(STAGE_RESERVE_VAR, `${h}px`);
      el.dispatchEvent(new CustomEvent(STAGE_RESERVE_EVENT, { detail: { bottom: h } }));
    };
    put();
    if (!d || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(put);
    ro.observe(d);
    ro.observe(el);
    const mo = typeof MutationObserver !== 'undefined' ? new MutationObserver(put) : null;
    mo?.observe(d, { childList: true });
    return () => {
      ro.disconnect();
      mo?.disconnect();
    };
  }, [hasDock]);
  return (
    <section ref={root} class={cx(s.stage, cls)} aria-label="ポスター" data-ui-stage="" {...rest}>
      <div class={s.grain} aria-hidden="true" />
      <div class={s.layer}>{children}</div>
      {chrome && <div class={s.chrome}>{chrome}</div>}
      {top && <div class={s.top}>{top}</div>}
      {hasDock && (
        <div ref={dockEl} class={s.dock} data-ui-dock="">
          {dock}
          {notices && (
            <div class={s.notices} data-ui-notices="">
              {notices}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export interface StageSheetProps {
  orientation: Orientation;
  /** ためし中（紙のまわりに点線） */
  trying?: boolean;
  /** 値が変わるたびに、紙の上をひと筋の光が通る（みんなに当てたとき） */
  sweepKey?: string | number;
  /** ポスターの中身。.ui-poster-slot に入る（部品の CSS は届かない） */
  children?: ComponentChildren;
  /** 紙の上に重ねるもの（カーソル・部分の当たりなど）。紙と同じ大きさ */
  overlay?: ComponentChildren;
  class?: string;
}

/** 台の上に、紙を「収まる大きさ」で置く（見本や小さな画面用。本番の拡大・移動は編集の舞台が持つ） */
export function StageSheet({ orientation, trying, sweepKey, children, overlay, class: cls }: StageSheetProps) {
  return (
    <div class={s.sheetArea}>
      <div class={cx(s.sheet, trying && s.sheetTrying, cls)} data-orientation={orientation}>
        <div class={cx('ui-poster-slot', s.sheetInner)}>{children}</div>
        {sweepKey !== undefined && sweepKey !== '' && <div class={s.sweep} key={String(sweepKey)} aria-hidden="true" />}
        {overlay && <div class={s.sheetOverlay}>{overlay}</div>}
      </div>
    </div>
  );
}

// ───────── StageControls ─────────

export type Distance = 'real' | '1.5' | '3';

export interface StageControlsProps {
  /** いまの倍率（1 = 実寸） */
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  /** はなれて見ている距離（null = ふつう） */
  distance: Distance | null;
  onDistance: (d: Distance | null) => void;
  canZoomIn?: boolean;
  canZoomOut?: boolean;
  class?: string;
}

const DIST: { id: Distance; label: string; tip: string }[] = [
  { id: '3', label: '3 m', tip: '会場の通路から見たくらい' },
  { id: '1.5', label: '1.5 m', tip: 'ポスターの前に立ったくらい' },
  { id: 'real', label: '実寸', tip: '印刷したときと同じ大きさ' },
];

/** 右下の小さな道具: 小さく・大きく・ぜんぶ見る・はなれて見る */
export function StageControls({ zoom, onZoomIn, onZoomOut, onFit, distance, onDistance, canZoomIn = true, canZoomOut = true, class: cls }: StageControlsProps) {
  const pct = Math.round(zoom * 100);
  return (
    <div class={cx(s.controls, cls)} data-testid="stage-controls">
      <div class={s.pill} role="group" aria-label="見え方">
        {distance === null ? (
          <>
            <IconButton icon="minus" label="小さく" onClick={onZoomOut} disabled={!canZoomOut} />
            <Tooltip text="紙ぜんぶが見える大きさにする">
              <button type="button" class={s.zoomText} onClick={onFit} aria-label={`いま ${pct}%。紙ぜんぶを見る`}>
                {pct}%
              </button>
            </Tooltip>
            <IconButton icon="plus" label="大きく" onClick={onZoomIn} disabled={!canZoomIn} />
            <span class={s.vline} aria-hidden="true" />
            <IconButton icon="fit" label="紙ぜんぶを見る" onClick={onFit} />
          </>
        ) : (
          <div class={s.dist} role="radiogroup" aria-label="どこから見るか">
            {DIST.map((d) => (
              <Tooltip text={d.tip}>
                <button type="button" role="radio" aria-checked={distance === d.id ? 'true' : 'false'} class={s.distBtn} onClick={() => onDistance(d.id)}>
                  {d.label}
                </button>
              </Tooltip>
            ))}
          </div>
        )}
        <span class={s.vline} aria-hidden="true" />
        <button
          type="button"
          class={cx(s.farBtn, distance !== null && s.farOn)}
          aria-pressed={distance !== null ? 'true' : 'false'}
          aria-label={distance === null ? 'はなれて見る' : 'はなれて見るのをやめる'}
          title={distance === null ? 'はなれて見る' : 'もどる'}
          onClick={() => onDistance(distance === null ? '3' : null)}
        >
          <Icon name={distance === null ? 'far' : 'close'} size={20} />
          <span class={s.farLabel}>{distance === null ? 'はなれて見る' : 'もどる'}</span>
        </button>
      </div>
    </div>
  );
}

// ───────── TryBar ─────────

export interface TryBarProps {
  /** 何をためしているか（「ふんいき: のれん」） */
  what?: string;
  onApply: () => void;
  onCancel: () => void;
  /** 当てている途中 */
  busy?: boolean;
  /** 当てられない理由があるとき（しあげで鍵がかかっている など） */
  applyDisabled?: boolean;
  /**
   * ならびの前・次をためす（あれば左に〔‹〕〔›〕）。無い側は押せない見た目。at は位置（「3 / 11」。せまいと消える）
   */
  step?: { prev?: () => void; next?: () => void; at?: string };
  class?: string;
}

/** 自分だけに見えているあいだ、舞台の上に出る帯 */
export function TryBar({ what, onApply, onCancel, busy, applyDisabled, step, class: cls }: TryBarProps) {
  return (
    <div class={cx(s.try, step && s.tryStepped, cls)} role="region" aria-label="ためし中" data-testid="try-bar">
      {step ? (
        <span class={s.trySteps} role="group" aria-label="ほかのものをためす">
          <button type="button" class={s.stepBtn} onClick={() => step.prev?.()} disabled={!step.prev} aria-label="前のものをためす" data-testid="try-prev">
            <Icon name="chevronLeft" size={20} />
          </button>
          {step.at && (
            <span class={s.stepAt} data-testid="try-at">
              {step.at}
            </span>
          )}
          <button type="button" class={s.stepBtn} onClick={() => step.next?.()} disabled={!step.next} aria-label="次のものをためす" data-testid="try-next">
            <Icon name="chevronRight" size={20} />
          </button>
        </span>
      ) : (
        <span class={s.tryIcon} aria-hidden="true">
          <Icon name="eye" size={18} />
        </span>
      )}
      <span class={s.tryText}>
        {/* 折り返すときは「。」のあとだけ（3 行に崩れない） */}
        <span class={s.tryMain}>
          <span class={s.nw}>ためし中。</span>
          <span class={s.nw}>自分だけに見えている</span>
        </span>
        {what && <span class={s.trySub}>{what}</span>}
      </span>
      <span class={s.tryActions}>
        <Button variant="quiet" size="sm" onClick={onCancel} disabled={busy}>
          やめる
        </Button>
        <Button variant="primary" size="sm" icon="people" onClick={onApply} busy={busy} disabled={applyDisabled}>
          みんなに当てる
        </Button>
      </span>
    </div>
  );
}

// ───────── FitMeter ─────────

export interface FitMeterProps {
  /** はみ出し（cm）。正 = はみ出している、負 = 余っている */
  overflowCm: number;
  /** これより小さいずれは「ぴったり」（cm、既定 0.5） */
  tolerance?: number;
  orientation?: Orientation;
  /** つぎにやるとよい直し方（1 つ） */
  fix?: { label: string; onClick: () => void; busy?: boolean };
  /**
   * 2 行目の小さい文。省くと、状態ごとの決まった文（「下の一手で、紙の中にもどせる」など）。
   * 空の文字なら 2 行目を出さない（使う側が、下で正直に言いなおすとき）
   */
  sub?: string;
  class?: string;
}

function fmtCm(v: number): string {
  return (Math.round(Math.abs(v) * 10) / 10).toFixed(1);
}

/** 紙におさまっているか。はみ出していたら、どれだけかと、つぎの一手 */
export function FitMeter({ overflowCm, tolerance = 0.5, orientation = 'landscape', fix, sub, class: cls }: FitMeterProps) {
  const state = overflowCm > tolerance ? 'over' : overflowCm < -tolerance ? 'room' : 'exact';
  // 小さな紙の中に、中身の高さを描く
  const W = orientation === 'landscape' ? 44 : 32;
  const H = orientation === 'landscape' ? 32 : 44;
  const inner = H - 8;
  const level = state === 'over' ? 1.18 : state === 'exact' ? 1 : Math.max(0.45, 1 - Math.min(1, -overflowCm / 40) * 0.55);
  const color = state === 'over' ? '#b4303f' : '#4a7a2a';
  return (
    <div class={cx(s.fit, cls)} data-state={state} role="status" aria-live="polite" data-testid="fit-meter">
      <svg class={s.gauge} width={W + 8} height={H + 10} viewBox={`-4 -8 ${W + 8} ${H + 10}`} aria-hidden="true">
        <rect x="0" y="0" width={W} height={H} rx="2.5" fill="#fff" stroke="#2a2420" stroke-width="1.6" />
        <rect class={s.gaugeFill} x="4" y={4} width={W - 8} height={inner} rx="1.5" fill={color} opacity="0.85" style={{ transform: `scaleY(${level})` }} />
        <path d={`M4 ${H * 0.36}h${W - 8}M4 ${H * 0.58}h${W - 14}`} stroke="#fff" stroke-width="1.6" opacity=".7" />
      </svg>
      <span class={s.fitMain}>
        {state === 'over' ? (
          <>
            <span class={s.nw}>
              あと<span class={s.num}>{fmtCm(overflowCm)}</span>cm&nbsp;
            </span>
            <span class={s.nw}>はみ出している</span>
          </>
        ) : state === 'exact' ? (
          <span class={s.nw}>ぴったりおさまっている</span>
        ) : (
          <span class={s.nw}>おさまっている</span>
        )}
      </span>
      {(() => {
        const text = sub ?? (state === 'over' ? '下の一手で、紙の中にもどせる' : state === 'exact' ? 'このまま印刷できる' : `あと ${fmtCm(overflowCm)} cm 余っている。文字を大きくできる`);
        return text ? <span class={s.fitSub}>{text}</span> : null;
      })()}
      {fix && (
        <Button class={s.fitFix} variant={state === 'over' ? 'primary' : 'plain'} block busy={fix.busy} onClick={fix.onClick}>
          {fix.label}
        </Button>
      )}
    </div>
  );
}
