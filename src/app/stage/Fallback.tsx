/**
 * 編集の舞台（src/editor）が来るまでの、小さな代わり。同じ props と同じ操作口（ref）を持つ。
 * ポスターを台の上に「収まる大きさ」で置き、拡大・はなれて見る・引っぱって動かす、だけができる。
 * 手でならべかえる・部分を指さすなどは、本物の舞台がする。
 */
import { useComputed } from '@preact/signals';
import type { Ref } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { AssetMeta } from '../../contracts/assets.ts';
import { POSTER_SIZE, normalizeDesign } from '../../contracts/design.ts';
import type { DesignState } from '../../contracts/design.ts';
import type { PosterAssets, PosterEditorHandle, PosterEditorProps, ViewDistance } from '../../contracts/poster.ts';
import { Poster } from '../../poster/index.ts';
import s from '../app.module.css';

/** 画面の 1px を 0.6m 先の紙とみなしたときの、はなれた距離の見え方（実寸に対する倍率） */
export const DISTANCE_SCALE: Record<Exclude<ViewDistance, 'fit'>, number> = { actual: 1, '1.5m': 0.4, '3m': 0.2 };

const MARGIN = { x: 28, top: 28, bottom: 84 };

export type FallbackProps = PosterEditorProps & { ref?: Ref<PosterEditorHandle> };

export function posterAssets(store: PosterEditorProps['store']): PosterAssets {
  return {
    src: (id) => {
      try {
        return store.assetSrc(id).value;
      } catch {
        return null;
      }
    },
    meta: (id): AssetMeta | null => store.assets.value.find((a) => a.id === id) ?? null,
  };
}

/** 手元のためしを重ねたデザイン（同期しない） */
export function withPreview(base: DesignState, patch: Partial<DesignState> | null | undefined): DesignState {
  if (!patch || Object.keys(patch).length === 0) return base;
  try {
    return normalizeDesign({ ...base, ...patch }, base);
  } catch {
    return base;
  }
}

export function PosterFallback(props: FallbackProps) {
  const { store, pack, distance = 'fit', preview, onMetrics, ref } = props;
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const design = useComputed(() => withPreview(store.design.value, preview?.value ?? null));
  const d = design.value;
  const paper = POSTER_SIZE[d.orientation] ?? POSTER_SIZE.landscape;
  const assets = useMemo(() => posterAssets(store), [store]);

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

  const fit = size.w > 0 ? Math.max(0.02, Math.min((size.w - MARGIN.x * 2) / paper.w, (size.h - MARGIN.top - MARGIN.bottom) / paper.h)) : 0.1;
  const scale = distance === 'fit' ? fit * zoom : DISTANCE_SCALE[distance];
  // 紙のまんなかを、台の見えているところのまんなかに置く
  const cx = size.w / 2 + pan.x;
  const cy = MARGIN.top + (size.h - MARGIN.top - MARGIN.bottom) / 2 + pan.y;
  const left = cx - (paper.w * scale) / 2;
  const top = cy - (paper.h * scale) / 2;

  // 距離を変えたら、まんなかにもどす
  useEffect(() => setPan({ x: 0, y: 0 }), [distance, d.orientation]);

  const live = useRef({ left, top, scale, fit });
  live.current = { left, top, scale, fit };

  const handle = useMemo<PosterEditorHandle>(() => {
    const toPoster = (clientX: number, clientY: number) => {
      const r = box.current?.getBoundingClientRect();
      const { left: l, top: t, scale: k } = live.current;
      if (!r || k <= 0) return { x: 0, y: 0 };
      return { x: (clientX - r.left - l) / k, y: (clientY - r.top - t) / k };
    };
    return {
      fit() {
        setZoom(1);
        setPan({ x: 0, y: 0 });
      },
      zoomBy(f: number) {
        if (!Number.isFinite(f) || f <= 0) return;
        const maxZoom = Math.max(1.5, 1.2 / Math.max(0.01, live.current.fit));
        setZoom((z) => Math.min(maxZoom, Math.max(0.5, z * f)));
      },
      toPoster,
      // 代わりの表示では、見本の動きは出さない
      demo() {},
      dropAsset(assetId: string, clientX: number, clientY: number) {
        const p = toPoster(clientX, clientY);
        const meta = store.assets.peek().find((a) => a.id === assetId);
        if (!meta) return null;
        const w = 600;
        const h = meta.w > 0 ? (w * meta.h) / meta.w : w;
        return store.addSticker({ assetId, anchor: 'page', x: Math.round(p.x - w / 2), y: Math.round(p.y - h / 2), w });
      },
    };
  }, [store]);

  useEffect(() => {
    if (typeof ref === 'function') ref(handle);
    else if (ref && typeof ref === 'object') (ref as { current: PosterEditorHandle | null }).current = handle;
    return () => {
      if (typeof ref === 'function') ref(null);
      else if (ref && typeof ref === 'object') (ref as { current: PosterEditorHandle | null }).current = null;
    };
  }, [handle, ref]);

  // 引っぱって動かす（拡大しているとき・はなれて見ているとき）
  const drag = useRef<{ id: number; x: number; y: number; px: number; py: number } | null>(null);
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* なくてもよい */
    }
  };
  const onMove = (e: PointerEvent) => {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return;
    setPan({ x: g.px + (e.clientX - g.x), y: g.py + (e.clientY - g.y) });
  };
  const onUp = (e: PointerEvent) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };
  const onWheel = (e: WheelEvent) => {
    if (!(e.ctrlKey || e.metaKey) || distance !== 'fit') return;
    e.preventDefault();
    handle.zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
  };

  const trying = !!preview?.value && Object.keys(preview.value).length > 0;
  return (
    <div
      ref={box}
      class={s.fbBox}
      data-testid="poster-fallback"
      data-trying={trying ? 'true' : undefined}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onWheel={onWheel}
    >
      {size.w > 0 && (
        <div class={s.fbSheet} data-trying={trying ? 'true' : undefined} style={{ left: `${left}px`, top: `${top}px`, width: `${paper.w * scale}px`, height: `${paper.h * scale}px` }}>
          <div class="ui-poster-slot" style={{ width: `${paper.w}px`, height: `${paper.h}px`, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
            <Poster pack={pack.value} design={d} assets={assets} mode="screen" onMetrics={onMetrics} />
          </div>
        </div>
      )}
    </div>
  );
}
