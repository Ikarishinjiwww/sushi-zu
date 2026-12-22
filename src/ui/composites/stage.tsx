import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import type { Orientation } from '../../contracts/design.ts';
import { Icon } from '../art/icons.tsx';
import { Button } from '../primitives/Button.tsx';
import { Tooltip } from '../primitives/overlay.tsx';
import type { Side } from '../primitives/placement.ts';
import { cx } from '../util.ts';
import s from './stage.module.css';

// ───────── Stage ─────────

export interface StageProps {
  /** ポスター（または編集の舞台） */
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

/** お知らせを帯と同じ行に置くのに要る、右のあきの幅（px）。これより せまければ、帯のすぐ上に出す */
const NOTICE_MIN_W = 220;
const NOTICE_MAX_W = 520;
/** 左下の小さい札（文章・収まり）だけのときに、下を空ける高さ（px） */
const CHROME_RESERVE = 40;

/** 舞台の下の列のぶん空ける高さ（px）。列が無ければ 0 */
export const STAGE_RESERVE_VAR = '--ui-stage-reserve-bottom';
export const STAGE_RESERVE_EVENT = 'ui-stage-reserve';
/** 舞台の上の 1 行の知らせのぶん空ける高さ（px）。知らせが無ければ 0 */
export const STAGE_RESERVE_TOP_VAR = '--ui-stage-reserve-top';

/**
 * ポスターが置かれる台。色を持たない灰（ポスターの色を正しく見るため）。影があるのはポスターと、浮いているものだけ。
 * - 見え方の道具（StageControls）は、dock に入れても、舞台の右のふちの細い縦の帯になる。その幅だけ、ポスターの場所は右を空ける。
 * - プレビューの帯（TryBar）は左下。下の列の高さは、帯があってもなくても同じ（帯が出てもポスターが動かない）。
 * - お知らせ（notices）は、帯の右にあきがあれば同じ行、無ければ帯のすぐ上。帯が無ければ左下。
 */
export function Stage({ children, chrome, top, dock, notices, class: cls, ...rest }: StageProps) {
  const root = useRef<HTMLElement>(null);
  const dockEl = useRef<HTMLDivElement>(null);
  const topEl = useRef<HTMLDivElement>(null);
  const hasTop = !!top;
  // 上のふちの 1 行（知らせ）は、ポスターにかぶせない: 出ているあいだは、その高さぶんを上に空ける
  // （--ui-stage-reserve-top。編集の舞台は「全体表示」のとき、この分だけ上を空ける。消えたら 0 に戻す）
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    let last = -1;
    const put = () => {
      const t = topEl.current;
      const h = t && t.offsetHeight > 0 ? Math.ceil(t.offsetTop + t.offsetHeight + 10) : 0;
      if (h === last) return;
      last = h;
      el.style.setProperty(STAGE_RESERVE_TOP_VAR, `${h}px`);
      el.dispatchEvent(new CustomEvent(STAGE_RESERVE_EVENT, { detail: { top: h } }));
    };
    put();
    const t = topEl.current;
    if (!t || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(put);
    ro.observe(t);
    return () => {
      ro.disconnect();
      put();
    };
  }, [hasTop]);
  const hasDock = !!dock || !!notices;
  const chromeOn = useRef(false);
  chromeOn.current = !!chrome;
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
      // 右のふちの縦の帯の下には置かない
      const W = Math.max(0, d.clientWidth - (ctl ? ctl.offsetWidth : 0));
      let bottom = 0;
      let left = 0;
      let w = W;
      if (tryEl) {
        const free = Math.floor(W - tryEl.offsetWidth - 12);
        if (free >= NOTICE_MIN_W) {
          left = tryEl.offsetWidth + 12;
          w = free;
          bottom = Math.max(0, Math.round((tryEl.offsetHeight - 44) / 2));
        } else bottom = Math.max(0, Math.round(tryEl.offsetHeight + 8));
      }
      const key = `${bottom}|${left}|${Math.min(NOTICE_MAX_W, w)}`;
      if (key === lastNotice) return;
      lastNotice = key;
      d.style.setProperty('--ui-notice-bottom', `${bottom}px`);
      d.style.setProperty('--ui-notice-left', `${left}px`);
      d.style.setProperty('--ui-notice-w', `${Math.min(NOTICE_MAX_W, w)}px`);
    };
    const put = () => {
      placeNotices();
      // 下の列の高さ（帯の高さ＋ふちの余白）。帯がまだ無くても同じだけ空ける（帯が出ても紙を動かさない）。
      // お知らせだけのとき（帯も道具も無い）は空けない
      // 右のふちの縦の帯（見え方の道具）は横を空けるだけで、下の高さには数えない。
      // 下を空けるのは、プレビューの帯があるときだけ。無いときは、左下の小さい札（chrome）のぶんだけ少し
      const kids = d
        ? [...d.children].filter((c) => !(c as HTMLElement).hasAttribute('data-ui-notices') && (c as HTMLElement).getAttribute('data-testid') !== 'stage-controls')
        : [];
      let h = 0;
      if (d && kids.length > 0) {
        const cs = getComputedStyle(d);
        const band = parseFloat(cs.getPropertyValue('--ui-dock-h')) || 58;
        const pad = parseFloat(cs.bottom) || 16;
        h = Math.ceil(band + pad + 8);
      } else if (chromeOn.current) h = CHROME_RESERVE;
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
  }, [hasDock, !!chrome]);
  return (
    <section ref={root} class={cx(s.stage, cls)} aria-label="ポスター" data-ui-stage="" data-guide="poster" {...rest}>
      <div class={s.layer}>{children}</div>
      {chrome && <div class={s.chrome}>{chrome}</div>}
      {top && (
        <div ref={topEl} class={s.top}>
          {top}
        </div>
      )}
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
  /** プレビュー中（紙のまわりにミントの輪） */
  trying?: boolean;
  /** 値が変わるたびに、紙がやわらかくうつり変わる（全員に反映したとき） */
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
  /** 離れて見ている距離（null = ふつう） */
  distance: Distance | null;
  onDistance: (d: Distance | null) => void;
  canZoomIn?: boolean;
  canZoomOut?: boolean;
  class?: string;
}

const DIST: { id: Distance; label: string; tip: string }[] = [
  { id: '3', label: '3m', tip: '会場の通路から見たときの大きさ' },
  { id: '1.5', label: '1.5m', tip: 'ポスターの前に立ったときの大きさ' },
  { id: 'real', label: '実寸', tip: '印刷したときと同じ大きさ' },
];

/** 舞台の右のふちの細い縦の帯: ＋・倍率・−・全体表示・離れて見る */
export function StageControls({ zoom, onZoomIn, onZoomOut, onFit, distance, onDistance, canZoomIn = true, canZoomOut = true, class: cls }: StageControlsProps) {
  const pct = Math.round(zoom * 100);
  const left: Side[] = ['left'];
  return (
    <div class={cx(s.controls, cls)} data-testid="stage-controls" data-guide="zoom">
      <div class={s.rail} role="group" aria-label="表示の切り替え">
        {distance === null ? (
          <>
            <Tooltip text="拡大" prefer={left}>
              <button type="button" class={s.railBtn} aria-label="拡大" onClick={onZoomIn} disabled={!canZoomIn}>
                <Icon name="plus" size={20} stroke={2.6} />
              </button>
            </Tooltip>
            <Tooltip text="用紙全体を表示" prefer={left}>
              <button type="button" class={s.zoomText} onClick={onFit} aria-label={`現在${pct}%。用紙全体を表示`}>
                {pct}%
              </button>
            </Tooltip>
            <Tooltip text="縮小" prefer={left}>
              <button type="button" class={s.railBtn} aria-label="縮小" onClick={onZoomOut} disabled={!canZoomOut}>
                <Icon name="minus" size={20} stroke={2.6} />
              </button>
            </Tooltip>
            <span class={s.hline} aria-hidden="true" />
            <button type="button" class={s.railTool} onClick={onFit} aria-label="用紙全体を表示">
              <Icon name="fit" size={20} stroke={2.4} />
              <span class={s.railLabel}>全体表示</span>
            </button>
          </>
        ) : (
          <div class={s.dist} role="radiogroup" aria-label="見る距離">
            {DIST.map((d) => (
              <Tooltip text={d.tip} prefer={left} key={d.id}>
                <button type="button" role="radio" aria-checked={distance === d.id ? 'true' : 'false'} class={s.distBtn} onClick={() => onDistance(d.id)}>
                  {d.label}
                </button>
              </Tooltip>
            ))}
          </div>
        )}
        <span class={s.hline} aria-hidden="true" />
        <button
          type="button"
          class={cx(s.railTool, distance !== null && s.farOn)}
          aria-pressed={distance !== null ? 'true' : 'false'}
          aria-label={distance === null ? '離れて見る' : '離れて見るのを終了'}
          title={distance === null ? '離れて見る' : '戻る'}
          onClick={() => onDistance(distance === null ? '3' : null)}
          data-guide="distance"
        >
          <Icon name={distance === null ? 'eye' : 'close'} size={20} stroke={2.4} />
          <span class={s.railLabel}>{distance === null ? '離れて見る' : '戻る'}</span>
        </button>
      </div>
    </div>
  );
}

// ───────── TryBar ─────────

export interface TryBarProps {
  /** 何をプレビューしているか（「スタイル『ミント』」） */
  what?: string;
  onApply: () => void;
  onCancel: () => void;
  /** 反映している途中 */
  busy?: boolean;
  /** 反映できない理由があるとき（ロック中 など） */
  applyDisabled?: boolean;
  /**
   * 並びの前・次をプレビュー（あれば〔‹〕〔›〕）。無い側は押せない見た目。at は位置（「3/11」。せまいと消える）
   */
  step?: { prev?: () => void; next?: () => void; at?: string };
  /**
   * 「反映前と比べる」。押しているあいだ true、離したら false（キーボードは Space を押しているあいだ）。
   * 無ければボタンを出さない
   */
  onCompare?: (down: boolean) => void;
  /** いま比べている（ボタンを押した見た目にする） */
  comparing?: boolean;
  /**
   * 主ボタンの名前（既定「全員に反映」）。投票で決まるもの（タイトル案・向き）のプレビューでは「この案に投票」「この案に決定」。
   * 名前を替えたときは data-guide="apply-all" を付けない（「全員に反映」のヒントの相手にしない）
   */
  applyLabel?: string;
  /** 主ボタンを、済んだ見た目（白いカプセル + ✓）にする（「投票済み」） */
  applyDone?: boolean;
  /** 主ボタンの説明（マウスを乗せたとき・読み上げ。「押すと取り消します」） */
  applyHint?: string;
  class?: string;
}

/**
 * プレビュー中（自分だけに表示）のあいだ、舞台の左下に浮かぶカプセル（すりガラスの白）。
 * 「プレビュー中（自分だけに表示）」「スタイル『ミント』」‹ 3/12 › 反映前と比べる・やめる・全員に反映
 */
export function TryBar({ what, onApply, onCancel, busy, applyDisabled, step, onCompare, comparing, applyLabel, applyDone, applyHint, class: cls }: TryBarProps) {
  const holding = useRef(false);
  const cmp = (down: boolean) => {
    if (!onCompare || holding.current === down) return;
    holding.current = down;
    onCompare(down);
  };
  return (
    <div class={cx(s.try, step && s.tryStepped, cls)} role="region" aria-label="プレビュー中" data-testid="try-bar">
      <span class={s.tryState}>
        <span class={s.tryDot} aria-hidden="true" />
        <span class={s.tryText}>
          {/* 折り返すときは 2 つのかたまりの間だけ（3 行に崩れない） */}
          <span class={s.tryMain}>
            <span class={s.nw}>プレビュー中：</span>
            <span class={s.nw}>自分にだけ見えています</span>
          </span>
          {what && <span class={s.trySub}>{what}</span>}
        </span>
      </span>
      {step && (
        <span class={s.trySteps} role="group" aria-label="ほかの案をプレビュー">
          <button type="button" class={s.stepBtn} onClick={() => step.prev?.()} disabled={!step.prev} aria-label="前の案をプレビュー" data-testid="try-prev">
            <Icon name="chevronLeft" size={18} stroke={2.8} />
          </button>
          {step.at && (
            <span class={s.stepAt} data-testid="try-at">
              {step.at}
            </span>
          )}
          <button type="button" class={s.stepBtn} onClick={() => step.next?.()} disabled={!step.next} aria-label="次の案をプレビュー" data-testid="try-next">
            <Icon name="chevronRight" size={18} stroke={2.8} />
          </button>
        </span>
      )}
      <span class={s.tryActions}>
        {onCompare && (
          <Tooltip text="押しているあいだ、反映前のポスターを表示します">
            <button
              type="button"
              class={cx(s.compare, comparing && s.compareOn)}
              aria-pressed={comparing ? 'true' : 'false'}
              aria-label="反映前と比べる"
              data-testid="try-compare"
              onPointerDown={(e) => {
                (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                cmp(true);
              }}
              onPointerUp={() => cmp(false)}
              onPointerCancel={() => cmp(false)}
              onLostPointerCapture={() => cmp(false)}
              onBlur={() => cmp(false)}
              onKeyDown={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  if (!e.repeat) cmp(true);
                }
              }}
              onKeyUp={(e) => {
                if (e.key === ' ' || e.key === 'Enter') cmp(false);
              }}
            >
              <Icon name="compare" size={18} stroke={2.4} />
              <span class={s.compareLabel}>反映前と比べる</span>
            </button>
          </Tooltip>
        )}
        <Button variant="plain" size="sm" onClick={onCancel} disabled={busy} class={s.tryStop}>
          やめる
        </Button>
        <Button
          variant={applyDone ? 'plain' : 'primary'}
          size="sm"
          icon={applyDone ? 'check' : undefined}
          onClick={onApply}
          busy={busy}
          disabled={applyDisabled}
          class={s.tryApply}
          title={applyHint}
          aria-label={applyHint ? `${applyLabel ?? '全員に反映'}（${applyHint}）` : undefined}
          data-guide={applyLabel ? undefined : 'apply-all'}
          data-testid="try-apply"
        >
          {applyLabel ?? '全員に反映'}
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

/** 用紙に収まっているか。はみ出していたら、どれだけかと、次のボタン */
export function FitMeter({ overflowCm, tolerance = 0.5, orientation = 'landscape', fix, sub, class: cls }: FitMeterProps) {
  const state = overflowCm > tolerance ? 'over' : overflowCm < -tolerance ? 'room' : 'exact';
  // 小さな紙の中に、中身の高さを描く
  const W = orientation === 'landscape' ? 44 : 32;
  const H = orientation === 'landscape' ? 32 : 44;
  const inner = H - 8;
  const level = state === 'over' ? 1.18 : state === 'exact' ? 1 : Math.max(0.45, 1 - Math.min(1, -overflowCm / 40) * 0.55);
  const color = state === 'over' ? '#e8557a' : '#19b394';
  return (
    <div class={cx(s.fit, cls)} data-state={state} role="status" aria-live="polite" data-testid="fit-meter">
      <svg class={s.gauge} width={W + 8} height={H + 10} viewBox={`-4 -8 ${W + 8} ${H + 10}`} aria-hidden="true">
        <rect x="0" y="0" width={W} height={H} rx="3.5" fill="#fff" stroke="#2a2f45" stroke-opacity=".22" stroke-width="1.6" />
        <rect class={s.gaugeFill} x="4" y={4} width={W - 8} height={inner} rx="1.5" fill={color} opacity="0.85" style={{ transform: `scaleY(${level})` }} />
        <path d={`M4 ${H * 0.36}h${W - 8}M4 ${H * 0.58}h${W - 14}`} stroke="#fff" stroke-width="1.6" opacity=".7" />
      </svg>
      <span class={s.fitMain}>
        {state === 'over' ? (
          <>
            <span class={s.nw}>
              <span class={s.num}>{fmtCm(overflowCm)}</span>cm
            </span>
            <span class={s.nw}>はみ出しています</span>
          </>
        ) : state === 'exact' ? (
          <span class={s.nw}>ぴったり収まっています</span>
        ) : (
          <span class={s.nw}>収まっています</span>
        )}
      </span>
      {(() => {
        const text = sub ?? (state === 'over' ? '下のボタンで用紙に収められます' : state === 'exact' ? 'このまま印刷できます' : `あと${fmtCm(overflowCm)}cm余裕があります。文字を大きくできます`);
        return text ? <span class={s.fitSub}>{text}</span> : null;
      })()}
      {fix && (
        <Button class={s.fitFix} data-guide="autofit" variant={state === 'over' ? 'primary' : 'plain'} block busy={fix.busy} onClick={fix.onClick}>
          {fix.label}
        </Button>
      )}
    </div>
  );
}
