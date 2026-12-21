/**
 * 写真と、紙の 4 すみのつまみ。指でつまむと、指のそばに虫めがねが出る。
 * 座標はいつも「読みこんだ画像の px」。画面の大きさが変わっても（スマホを横にしても）、すみは同じところにある。
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Pt } from '../../contracts/assets.ts';
import { clampPt, fitInBox, fullFrame, type Corners } from './logic.ts';
import s from './cutout.module.css';

const NAMES = ['左上', '右上', '右下', '左下'];
const PAD = 22;
const LOUPE = 116;
const LOUPE_ZOOM = 3;

export interface CornerEditorProps {
  imgW: number;
  imgH: number;
  /** 縮めた写真（画面に出す・虫めがね用） */
  display: HTMLCanvasElement | null;
  corners: Corners | null;
  /** つまみを動かしている間（何度も呼ぶ） */
  onChange: (c: Corners) => void;
  /** 合わせてほしい（光らせる） */
  attention?: boolean;
}

export function CornerEditor({ imgW, imgH, display, corners, onChange, attention }: CornerEditorProps) {
  const box = useRef<HTMLDivElement>(null);
  const photo = useRef<HTMLCanvasElement>(null);
  const loupe = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [drag, setDrag] = useState<{ i: number; p: Pt } | null>(null);
  const [local, setLocal] = useState<Corners | null>(null);
  const cur: Corners = local ?? corners ?? fullFrame(imgW, imgH);
  const raf = useRef(0);
  const pendingC = useRef<Corners | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setSize((p) => (p.w === el.clientWidth && p.h === el.clientHeight ? p : { w: el.clientWidth, h: el.clientHeight }));
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  // 外から変わったら（向きを回した・もどした）、手元の値を捨てる
  useEffect(() => {
    if (!drag) setLocal(null);
  }, [corners]);

  const fit = fitInBox(size.w - PAD * 2, size.h - PAD * 2, imgW, imgH);
  const ox = PAD + fit.x;
  const oy = PAD + fit.y;
  const k = fit.k;

  // 写真を描く
  useLayoutEffect(() => {
    const c = photo.current;
    if (!c || !display) return;
    if (c.width !== display.width || c.height !== display.height) {
      c.width = display.width;
      c.height = display.height;
    }
    c.getContext('2d')?.drawImage(display, 0, 0);
  }, [display, k > 0]);

  // 虫めがね
  useLayoutEffect(() => {
    const c = loupe.current;
    if (!c || !drag || !display || k <= 0) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const px = Math.round(LOUPE * dpr);
    if (c.width !== px) {
      c.width = px;
      c.height = px;
    }
    const g = c.getContext('2d');
    if (!g) return;
    const kd = display.width / imgW;
    const srcW = (LOUPE / (k * LOUPE_ZOOM)) * kd;
    const cx = drag.p.x * kd;
    const cy = drag.p.y * kd;
    g.fillStyle = '#3a3a3a';
    g.fillRect(0, 0, px, px);
    g.imageSmoothingQuality = 'high';
    g.drawImage(display, cx - srcW / 2, cy - srcW / 2, srcW, srcW, 0, 0, px, px);
    // 四角のふち（虫めがねの中）
    const toL = (p: Pt) => ({ x: ((p.x * kd - (cx - srcW / 2)) / srcW) * px, y: ((p.y * kd - (cy - srcW / 2)) / srcW) * px });
    g.lineWidth = 2 * dpr;
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.beginPath();
    cur.forEach((p, i) => {
      const q = toL(p);
      if (i === 0) g.moveTo(q.x, q.y);
      else g.lineTo(q.x, q.y);
    });
    g.closePath();
    g.stroke();
    // 十字
    g.strokeStyle = '#2f6fe0';
    g.lineWidth = 1.5 * dpr;
    g.beginPath();
    g.moveTo(px / 2, px / 2 - 14 * dpr);
    g.lineTo(px / 2, px / 2 + 14 * dpr);
    g.moveTo(px / 2 - 14 * dpr, px / 2);
    g.lineTo(px / 2 + 14 * dpr, px / 2);
    g.stroke();
  }, [drag, display, k, imgW, cur]);

  const toImage = (clientX: number, clientY: number): Pt => {
    const r = box.current!.getBoundingClientRect();
    return clampPt({ x: (clientX - r.left - ox) / k, y: (clientY - r.top - oy) / k }, imgW, imgH);
  };

  const push = (c: Corners) => {
    setLocal(c);
    pendingC.current = c;
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      const p = pendingC.current;
      pendingC.current = null;
      if (p) onChange(p);
    });
  };

  const grab = useRef<{ id: number; i: number; dx: number; dy: number } | null>(null);
  const onDown = (i: number) => (e: PointerEvent) => {
    if (k <= 0) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* なくてもよい */
    }
    const p = toImage(e.clientX, e.clientY);
    // つまんだところと、すみのずれを保つ（指の下にすみが隠れて動かない）
    grab.current = { id: e.pointerId, i, dx: cur[i]!.x - p.x, dy: cur[i]!.y - p.y };
    setDrag({ i, p: cur[i]! });
  };
  const onMove = (e: PointerEvent) => {
    const g = grab.current;
    if (!g || g.id !== e.pointerId) return;
    e.preventDefault();
    const p = toImage(e.clientX, e.clientY);
    const q = clampPt({ x: p.x + g.dx, y: p.y + g.dy }, imgW, imgH);
    const next = cur.map((c, j) => (j === g.i ? q : c)) as Corners;
    setDrag({ i: g.i, p: q });
    push(next);
  };
  const onUp = (e: PointerEvent) => {
    const g = grab.current;
    if (!g || g.id !== e.pointerId) return;
    grab.current = null;
    setDrag(null);
    const p = pendingC.current ?? local;
    if (p) onChange(p);
  };
  const onKey = (i: number) => (e: KeyboardEvent) => {
    const step = (e.shiftKey ? 20 : 4) / Math.max(0.05, k);
    const d = e.key === 'ArrowLeft' ? [-step, 0] : e.key === 'ArrowRight' ? [step, 0] : e.key === 'ArrowUp' ? [0, -step] : e.key === 'ArrowDown' ? [0, step] : null;
    if (!d) return;
    e.preventDefault();
    const q = clampPt({ x: cur[i]!.x + d[0]!, y: cur[i]!.y + d[1]! }, imgW, imgH);
    const next = cur.map((c, j) => (j === i ? q : c)) as Corners;
    setLocal(next);
    onChange(next);
  };

  const sp = cur.map((p) => ({ x: ox + p.x * k, y: oy + p.y * k }));
  const poly = sp.map((p) => `${p.x},${p.y}`).join(' ');
  const shade = `M0 0H${size.w}V${size.h}H0Z M${sp.map((p) => `${p.x} ${p.y}`).join(' L')} Z`;
  let loupePos: { left: number; top: number } | null = null;
  if (drag) {
    const p = { x: ox + drag.p.x * k, y: oy + drag.p.y * k };
    const above = p.y - LOUPE - 44 >= 0;
    let left = p.x - LOUPE / 2;
    left = Math.max(4, Math.min(size.w - LOUPE - 4, left));
    loupePos = { left, top: above ? p.y - LOUPE - 44 : Math.min(size.h - LOUPE - 4, p.y + 44) };
  }

  return (
    <div ref={box} class={s.corners} data-attention={attention ? 'true' : undefined} data-testid="corner-editor" onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      {k > 0 && (
        <>
          <canvas ref={photo} class={s.photo} style={{ left: `${ox}px`, top: `${oy}px`, width: `${fit.w}px`, height: `${fit.h}px` }} aria-label="撮った写真" role="img" />
          <svg class={s.quad} width={size.w} height={size.h} aria-hidden="true">
            <path d={shade} fill-rule="evenodd" class={s.shade} />
            <polygon points={poly} class={s.quadLine} />
            <polygon points={poly} class={s.quadDash} />
          </svg>
          {sp.map((p, i) => (
            <button
              type="button"
              class={s.handle}
              data-active={drag?.i === i ? 'true' : undefined}
              style={{ transform: `translate(${p.x}px, ${p.y}px)` }}
              aria-label={`紙の${NAMES[i]}のすみ（矢印キーで動く）`}
              onPointerDown={onDown(i)}
              onKeyDown={onKey(i)}
              data-testid={`corner-${i}`}
            >
              <span class={s.handleDot} />
            </button>
          ))}
          {loupePos && (
            <canvas ref={loupe} class={s.loupe} style={{ left: `${loupePos.left}px`, top: `${loupePos.top}px`, width: `${LOUPE}px`, height: `${LOUPE}px` }} aria-hidden="true" data-testid="loupe" />
          )}
        </>
      )}
    </div>
  );
}
