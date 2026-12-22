/**
 * 小さな見本: 測る係（probe）があれば、このポスターを本当に描いた小さな絵。
 * 無いとき・作れないときは、そのふんいきの色で塗った見取り図（ThemeSketch）。
 *
 * 絵を作るのは重いので、
 *   - 見えているカードだけ（IntersectionObserver）
 *   - 1 枚ずつ、間をあけて（舞台を動かしている・ドラッグしているあいだは休む。舞台がかくつかないように）
 *   - 見た目に効かない変化では作り直さない。一度できた絵は覚えておき、タブを開き直したらすぐ出す
 *   - デザインが続けて変わるあいだ（ブロックを引っぱっている途中など）は待ってから作り直す。前の絵は出したまま
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ContentPack } from '../../contracts/content.ts';
import { hasGround, luminance, onGround } from '../../contracts/design.ts';
import { gradientEnd } from '../../poster/theme.ts';
import type { DesignState, LayoutNode, Orientation, ThemeTokens } from '../../contracts/design.ts';
import * as posterModule from '../../poster/index.ts';
import type { AppContextX } from '../context.ts';
import { boxesFromMetrics, estimateBoxes, type SketchBox } from './sketch.ts';
import { cx } from '../../ui/index.ts';
import s from './ask.module.css';

type ThumbFn = (design: DesignState, pack: ContentPack, width?: number) => Promise<string | null>;
const thumbFn: ThumbFn | null = (() => {
  const f = (posterModule as unknown as Record<string, unknown>).thumbUrl;
  return typeof f === 'function' ? (f as ThumbFn) : null;
})();

// ───── 1 枚ずつ、間をあけて ─────

/** 1 枚できてから、次を始めるまで（ms） */
const THUMB_GAP_MS = 60;
/** 手を止めてから、また作り始めるまで（ms） */
const THUMB_QUIET_MS = 450;
let running = 0;
let pumpTimer: ReturnType<typeof setTimeout> | null = null;
const waiting: { run: () => Promise<void>; alive: () => boolean }[] = [];

// 舞台を動かしている・ドラッグしているあいだは、重い仕事を始めない
let pressed = false;
let busyUntil = 0;
if (typeof window !== 'undefined') {
  const o = { capture: true, passive: true } as const;
  window.addEventListener('pointerdown', () => (pressed = true), o);
  const up = () => {
    pressed = false;
    busyUntil = Date.now() + THUMB_QUIET_MS;
  };
  window.addEventListener('pointerup', up, o);
  window.addEventListener('pointercancel', up, o);
  window.addEventListener('dragend', up, o);
  window.addEventListener('blur', up);
  window.addEventListener('wheel', () => (busyUntil = Date.now() + THUMB_QUIET_MS), o);
}

function pumpLater(ms: number): void {
  if (pumpTimer) return;
  pumpTimer = setTimeout(() => {
    pumpTimer = null;
    pump();
  }, ms);
}

function pump(): void {
  if (running > 0 || waiting.length === 0) return;
  if (pressed || Date.now() < busyUntil) {
    pumpLater(150);
    return;
  }
  let job = waiting.shift();
  while (job && !job.alive()) job = waiting.shift();
  if (!job) return;
  running += 1;
  void job
    .run()
    .catch(() => undefined)
    .finally(() => {
      running -= 1;
      pumpLater(THUMB_GAP_MS);
    });
}

function enqueue(run: () => Promise<void>, alive: () => boolean): void {
  waiting.push({ run, alive });
  pump();
}

/** できた絵（同じ内容包・同じデザイン・同じ幅）。タブを開き直したとき、待たずに出す */
const made = new WeakMap<ContentPack, Map<string, string>>();
function madeOf(pack: ContentPack): Map<string, string> {
  let m = made.get(pack);
  if (!m) made.set(pack, (m = new Map()));
  return m;
}

/** いくつ描いているか（テスト・確かめ用） */
export function thumbsInFlight(): number {
  return running;
}

/** 見本に使うデザイン（絵と場所は外す。測る係は絵を読まないので、空いた枠だけが出てしまう） */
export function thumbDesign(d: DesignState, patch?: Partial<DesignState>): DesignState {
  // jobs（だれが何をしたかの印）は見た目に効かない。残すと、だれかが何かするたびに全部の絵を作り直す
  return { ...d, ...(patch ?? {}), stickers: {}, slots: {}, jobs: undefined };
}

/** 画面に入っているか（少し手前から true） */
export function useVisible(ref: { current: Element | null }, margin = '160px'): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setOn(true);
      return;
    }
    const io = new IntersectionObserver((list) => {
      for (const e of list) setOn(e.isIntersecting);
    }, { rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [ref.current]);
  return on;
}

/**
 * デザインの小さな絵の URL（まだなら null）。visible のときだけ作る。
 * 変わったら、前の絵を出したまま待ってから作り直す。
 */
export function useThumb(ctx: AppContextX, design: DesignState | null, visible: boolean, width = 480): { url: string | null; broken: () => void } {
  const probeOn = !!ctx.probe.value && !!thumbFn;
  const pack = ctx.packs.pack.value;
  const key = design ? `${width}|${safeKey(design)}` : '';
  const [url, setUrl] = useState<string | null>(() => madeOf(pack).get(key) ?? null);
  const [retry, setRetry] = useState(0);
  const shown = useRef<string | null>(null);
  shown.current = url;

  useEffect(() => {
    if (!design || !visible || !probeOn || !thumbFn) return;
    const hit = madeOf(pack).get(key);
    if (hit) {
      setUrl(hit);
      return;
    }
    let alive = true;
    const go = () =>
      enqueue(
        async () => {
          const u = await thumbFn(design, pack, width);
          if (!u) return;
          madeOf(pack).set(key, u);
          if (alive) setUrl(u);
        },
        () => alive,
      );
    // はじめは すぐ。作り直しは、続けて変わるあいだ待つ
    const t = setTimeout(go, shown.current ? 900 : 60);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [key, visible, probeOn, pack, width, retry]);

  // 古くなって捨てられた絵（URL が無効になった）は、もう一度作る
  const broken = () => {
    madeOf(pack).delete(key);
    setUrl(null);
    setRetry((r) => (r < 3 ? r + 1 : r));
  };
  return { url: probeOn ? url : null, broken };
}

/**
 * 手が空いているあいだに、先に作っておく（スタイルのタブを開いた瞬間から、本物の小さな姿が見えるように）。
 * 見えているカードの分がいつも先（列に 1 つずつしか入れない）。返す関数でやめる。
 */
export function prewarmThumbs(ctx: AppContextX, designs: () => DesignState[], width = 480): () => void {
  let on = true;
  let i = 0;
  const step = () => {
    if (!on || !thumbFn) return;
    if (!ctx.probe.peek() || running > 0 || waiting.length > 0) {
      setTimeout(step, 600);
      return;
    }
    const pack = ctx.packs.pack.peek();
    const d = designs()[i];
    i += 1;
    if (!d) return;
    const key = `${width}|${safeKey(d)}`;
    if (madeOf(pack).has(key)) {
      step();
      return;
    }
    enqueue(
      async () => {
        const u = await thumbFn(d, pack, width);
        if (u) madeOf(pack).set(key, u);
        if (on) setTimeout(step, 300);
      },
      () => on,
    );
  };
  const t = setTimeout(step, 4000);
  return () => {
    on = false;
    clearTimeout(t);
  };
}

function safeKey(d: DesignState): string {
  try {
    return JSON.stringify(d);
  } catch {
    return String(Math.random());
  }
}

/** 絵（あれば）か、見取り図。読めなかった絵は見取り図にもどる */
export function ThumbOrSketch({ src, sketch, onBroken, alt = '' }: { src: string | null; sketch: ComponentChildren; onBroken?: () => void; alt?: string }) {
  const [bad, setBad] = useState<string | null>(null);
  if (src && bad !== src) {
    return (
      <img
        class={s.thumbImg}
        src={src}
        alt={alt}
        draggable={false}
        onError={() => {
          setBad(src);
          onBroken?.();
        }}
      />
    );
  }
  // 絵ができるまでは、見取り図をやわらかく明滅させて「読みこみ中」と分かるように（線だけの骨組みが完成形に見えないように）。
  // 絵が読めなかったときは、止まった見取り図のまま
  return (
    <span class={src && bad === src ? s.sketchWrap : cx(s.sketchWrap, s.sketchLoading)} data-loading={src && bad === src ? undefined : 'true'}>
      {sketch}
    </span>
  );
}

// ───── 見取り図 ─────

/** そのふんいきの色で描いた、小さなポスターの見取り図 */
export function ThemeSketch({ theme, orientation, boxes, layout }: { theme: ThemeTokens; orientation: Orientation; boxes?: SketchBox[] | null; layout?: LayoutNode }) {
  const W = orientation === 'landscape' ? 141 : 100;
  const H = orientation === 'landscape' ? 100 : 141;
  const list = boxes && boxes.length > 0 ? boxes : layout ? estimateBoxes(layout, orientation) : [];
  const p = theme.palette;
  const darkPaper = luminance(p.paper) < 0.2;
  const pattern = theme.background.kind;
  const patId = `pat-${theme.id}-${orientation}`.replace(/[^A-Za-z0-9_-]/g, '');
  const op = 0.18 + theme.background.strength * 0.35;
  const r = Math.min(2.4, theme.shape.radius / 12);
  // 台紙あり: 紙ぜんたいを台紙の色で塗り、題目のほかのブロックを紙の色のカードにのせる
  const ground = hasGround(theme);
  const cardFill = theme.panel === 'fill' ? p.soft : p.paper;
  const gradId = `${patId}-g`;
  const groundInk = onGround(theme);
  return (
    <svg class={s.sketch} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        {pattern === 'dots' && (
          <pattern id={patId} width="4" height="4" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="0.45" fill={p.line} opacity={op} />
          </pattern>
        )}
        {pattern === 'grid' && (
          <pattern id={patId} width="5" height="5" patternUnits="userSpaceOnUse">
            <path d="M5 0H0V5" fill="none" stroke={p.line} stroke-width="0.25" opacity={op} />
          </pattern>
        )}
        {pattern === 'stripe' && (
          <pattern id={patId} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <path d="M0 0V4" stroke={p.line} stroke-width="0.6" opacity={op * 0.7} />
          </pattern>
        )}
        {pattern === 'washi' && (
          <pattern id={patId} width="9" height="7" patternUnits="userSpaceOnUse">
            <path d="M0 2.5q3 -0.8 6 0.3t3 0M1 5.6q2.5 0.6 5 -0.2" fill="none" stroke={p.line} stroke-width="0.22" opacity={op * 0.8} />
          </pattern>
        )}
        {pattern === 'gradient' && (
          <linearGradient id={gradId} x1="0" y1="0" x2="0.35" y2="1">
            <stop offset="0" stop-color={ground ? p.ground : p.paper} />
            <stop offset="1" stop-color={gradientEnd(theme)} />
          </linearGradient>
        )}
      </defs>
      <rect width={W} height={H} fill={pattern === 'gradient' ? `url(#${gradId})` : ground ? p.ground : p.paper} />
      {pattern !== 'plain' && pattern !== 'gradient' && <rect width={W} height={H} fill={`url(#${patId})`} />}
      {list.map((b) => {
        const x = b.x * W;
        const y = b.y * H;
        const w = Math.max(1, b.w * W);
        const h = Math.max(1, b.h * H);
        if (b.block === 'title') {
          const band = theme.titleBand;
          const cx = theme.titleAlign === 'center';
          const tw = w * 0.62;
          const tx = cx ? x + (w - tw) / 2 : x + (band === 'plain' ? 0 : 3);
          const ink = band === 'filled' ? (luminance(p.accent) < 0.4 ? p.paper : p.ink) : ground && band === 'plain' ? groundInk : p.ink;
          return (
            <g>
              {band === 'filled' && <rect x={x} y={y} width={w} height={h} rx={r} fill={p.accent} />}
              {band === 'boxed' && <rect x={x + 0.4} y={y + 0.4} width={w - 0.8} height={h - 0.8} rx={r} fill={ground ? p.paper : 'none'} stroke={ground ? p.line : p.accent} stroke-width={ground ? 0.45 : 0.9} />}
              <rect x={tx} y={y + h * 0.22} width={tw} height={Math.max(2.2, h * 0.3)} rx="0.6" fill={ink} opacity={0.9} />
              <rect x={cx ? x + (w - tw * 0.6) / 2 : tx} y={y + h * 0.64} width={tw * 0.6} height={Math.max(1, h * 0.12)} rx="0.4" fill={ink} opacity={0.5} />
            </g>
          );
        }
        const isFig = b.block === 'kekka';
        const panel = theme.panel;
        const lines = Math.max(1, Math.min(6, Math.floor((h - 6) / 3.2)));
        return (
          <g>
            {ground && <rect x={x - 0.5} y={y - 0.5} width={w + 1} height={h + 1} rx={Math.max(r, 0.8)} fill={cardFill} />}
            {!ground && panel === 'fill' && <rect x={x} y={y} width={w} height={h} rx={r} fill={p.soft} />}
            {panel === 'box' && <rect x={x + 0.3} y={y + 0.3} width={w - 0.6} height={h - 0.6} rx={r} fill="none" stroke={p.line} stroke-width="0.45" />}
            {panel === 'line' && <rect x={x} y={y} width={w} height="0.6" fill={p.line} />}
            <rect x={x + 1.5} y={y + 2} width={Math.min(w * 0.45, 22)} height="2" rx={theme.heading === 'band' || theme.heading === 'tab' ? 0.4 : 1} fill={p.accent} opacity={theme.heading === 'plain' ? 0.55 : 0.95} />
            {isFig ? (
              <g>
                {[0, 1, 2].map((i) => (
                  <rect
                    x={x + 2 + (i * (w - 4)) / 3}
                    y={y + 6}
                    width={(w - 4) / 3 - 2}
                    height={Math.max(3, h - 9)}
                    rx={r}
                    fill={theme.card.fill === 'soft' ? p.soft : theme.card.fill === 'paper' ? p.paper : 'none'}
                    stroke={i === 1 ? p.accent : p.line}
                    stroke-width={i === 1 ? 0.8 : 0.4}
                  />
                ))}
              </g>
            ) : (
              Array.from({ length: lines }, (_, i) => (
                <rect x={x + 1.5} y={y + 6 + i * 3.2} width={(w - 3) * (i === lines - 1 ? 0.6 : 0.95)} height="1.1" rx="0.5" fill={p.ink} opacity={darkPaper ? 0.6 : 0.4} />
              ))
            )}
            {theme.voice !== 'plain' && !isFig && lines > 2 && <rect x={x + 1.5} y={y + 6 + 3.2 - 0.6} width={(w - 3) * 0.5} height="2.2" rx="0.4" fill={p.mark} opacity="0.9" />}
          </g>
        );
      })}
    </svg>
  );
}

/** いまのデザインの四角（測りものがあればそれ、無ければ見当） */
export function sketchBoxes(ctx: AppContextX, layout: LayoutNode, orientation: Orientation): SketchBox[] {
  const m = ctx.metrics.value;
  const d = ctx.store.design.value;
  if (m && d.orientation === orientation && JSON.stringify(d.layout) === JSON.stringify(layout) && !ctx.trying.value) {
    const b = boxesFromMetrics(m.blocks, orientation);
    if (b.length > 0) return b;
  }
  return estimateBoxes(layout, orientation);
}
