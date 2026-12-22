/**
 * 編集の舞台の確認ページ（demo/editor.html）。公開しない。
 *   #r=… が無ければ単機モードの部屋を作り、# を書きかえる。
 *   ?as=<uid>   この uid で入る（同じブラウザで「もう 1 人」になる）
 *   ?tool=layout|stickers|style|view   ?motion=reduce
 * テスト用に window.__editor（舞台の口と store など）を置く。
 */
import { render } from 'preact';
import type { CSSProperties } from 'preact';
import { signal } from '@preact/signals';
import { useEffect, useState } from 'preact/hooks';
import type { CutoutResult } from '../contracts/assets.ts';
import type { EditorTool, PickedPart, PosterMetrics, ViewDistance } from '../contracts/poster.ts';
import { SUSHI_AVATARS } from '../contracts/room.ts';
import type { RoomLink } from '../contracts/store.ts';
import type { PreviewPatch } from '../contracts/app.ts';
import { createPackStore } from '../content/index.ts';
import { LAYOUT_PRESETS } from '../presets/layouts.ts';
import { THEMES } from '../presets/themes.ts';
import { createAdapter, defaultDesign, formatLink, getUid, openRoom, parseLink } from '../store/index.ts';
import type { RoomStoreX } from '../store/index.ts';
import { Stage, UiRoot } from '../ui/index.ts';
import { PosterEditor } from './index.ts';
import type { PosterEditorHandleX } from './index.ts';

const q = new URLSearchParams(location.search);
let link: RoomLink | null = parseLink(location.hash);
let create = false;
if (!link) {
  link = { roomId: newRoom(), firebase: null, key: null, mode: null };
  history.replaceState(null, '', `${location.pathname}${location.search}#${formatLink(link)}`);
  create = true;
}
function newRoom(): string {
  const c = 'abcdefghijkmnpqrstuvwxyz23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => c[b % c.length]).join('');
}
const asUid = q.get('as');
const uid = asUid && /^[a-z][a-z0-9]{15}$/.test(asUid) ? asUid : getUid();
const store: RoomStoreX = openRoom({ adapter: createAdapter(link), roomId: link.roomId, uid, create: create ? { design: defaultDesign() } : undefined });
const packs = createPackStore({ dummyUrl: new URL('../packs/dummy.json', location.href).href });
void packs.init();

const tool = signal<EditorTool>((['free', 'layout', 'stickers', 'style', 'view'] as const).find((t) => t === q.get('tool')) ?? 'free');
const distance = signal<ViewDistance>('fit');
const preview = signal<PreviewPatch | null>(null);
const dragAsset = signal<{ assetId: string; clientX: number; clientY: number } | null>(null);
const metrics = signal<PosterMetrics | null>(null);
const picked = signal<PickedPart | null>(null);
const selected = signal<string | null>(null);
const handle = signal<PosterEditorHandleX | null>(null);
const mounted = signal(true);
const afford = signal(q.get('afford') === '1');
const slotHints = signal(q.get('slots') === '1');

// ── 見本の絵（コードで描いた PNG）
function drawPng(w: number, h: number, paint: (c: CanvasRenderingContext2D) => void): string {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const c = cv.getContext('2d')!;
  paint(c);
  return cv.toDataURL('image/png');
}
const SAMPLES: { label: string; w: number; h: number; paint: (c: CanvasRenderingContext2D) => void }[] = [
  {
    label: 'まぐろ',
    w: 320,
    h: 200,
    paint: (c) => {
      c.lineWidth = 9;
      c.strokeStyle = '#2a2420';
      c.fillStyle = '#fffaf0';
      c.beginPath();
      c.roundRect(40, 100, 240, 80, 36);
      c.fill();
      c.stroke();
      c.fillStyle = '#d8433b';
      c.beginPath();
      c.ellipse(160, 92, 140, 52, 0, Math.PI, 0);
      c.closePath();
      c.fill();
      c.stroke();
      c.strokeStyle = 'rgba(255,255,255,.8)';
      c.lineWidth = 7;
      c.beginPath();
      c.moveTo(90, 70);
      c.quadraticCurveTo(160, 52, 240, 62);
      c.stroke();
    },
  },
  {
    label: 'なみ',
    w: 360,
    h: 160,
    paint: (c) => {
      c.lineWidth = 12;
      c.lineCap = 'round';
      c.strokeStyle = '#2f5fd0';
      c.beginPath();
      c.moveTo(16, 120);
      for (let i = 0; i < 3; i += 1) c.bezierCurveTo(46 + i * 110, 30, 96 + i * 110, 30, 126 + i * 110, 120);
      c.stroke();
    },
  },
  {
    label: 'はっぱ',
    w: 200,
    h: 280,
    paint: (c) => {
      c.fillStyle = '#4a7a2a';
      c.strokeStyle = '#24401a';
      c.lineWidth = 8;
      c.beginPath();
      c.moveTo(100, 20);
      c.bezierCurveTo(190, 90, 180, 210, 100, 260);
      c.bezierCurveTo(20, 210, 10, 90, 100, 20);
      c.fill();
      c.stroke();
      c.beginPath();
      c.moveTo(100, 40);
      c.lineTo(100, 250);
      c.stroke();
    },
  },
];

async function seedAssets() {
  if (store.assets.peek().length > 0) return;
  for (const s of SAMPLES) {
    const data = drawPng(s.w, s.h, s.paint);
    const img: CutoutResult = { thumb: data, screen: { mime: 'image/png', data, w: s.w, h: s.h }, orig: { mime: 'image/png', data, w: s.w, h: s.h } };
    try {
      await store.addAsset({ kind: 'upload', label: s.label, mock: false }, img);
    } catch {
      /* 確認ページ: 入らなくても進む */
    }
  }
}

async function boot() {
  for (let i = 0; i < 100 && store.phase.peek() === 'loading'; i += 1) await new Promise((r) => setTimeout(r, 30));
  const ix = Math.abs([...uid].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7)) % SUSHI_AVATARS.length;
  await store.join({ name: q.get('name') ?? (asUid ? `もう1人` : 'わたし'), avatar: SUSHI_AVATARS[ix], device: 'pc' });
  if (store.isHost.peek()) await seedAssets();
}
void boot();

declare global {
  interface Window {
    __editor: {
      afford: typeof afford;
      slotHints: typeof slotHints;
      handle: () => PosterEditorHandleX | null;
      store: RoomStoreX;
      tool: typeof tool;
      distance: typeof distance;
      preview: typeof preview;
      dragAsset: typeof dragAsset;
      metrics: typeof metrics;
      picked: typeof picked;
      selected: typeof selected;
      mounted: typeof mounted;
      uid: string;
    };
  }
}
window.__editor = { afford, slotHints, handle: () => handle.peek(), store, tool, distance, preview, dragAsset, metrics, picked, selected, mounted, uid };

const bar: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '6px 10px',
  padding: '6px 10px',
  boxSizing: 'border-box',
  height: '74px',
  overflow: 'hidden',
  flex: 'none',
  background: '#1e2a44',
  color: '#fff',
  fontSize: '12.5px',
};
const btn = (on: boolean): CSSProperties => ({
  font: 'inherit',
  padding: '3px 9px',
  borderRadius: '999px',
  border: '1px solid rgba(255,255,255,.3)',
  background: on ? '#fff' : 'transparent',
  color: on ? '#1e2a44' : '#fff',
  cursor: 'pointer',
});

function Lane() {
  const assets = store.assets.value;
  const start = (e: PointerEvent, id: string) => {
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    dragAsset.value = { assetId: id, clientX: e.clientX, clientY: e.clientY };
    const move = (ev: PointerEvent) => {
      dragAsset.value = { assetId: id, clientX: ev.clientX, clientY: ev.clientY };
    };
    const up = (ev: PointerEvent) => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', cancel);
      dragAsset.value = null;
      handle.peek()?.dropAsset(id, ev.clientX, ev.clientY);
    };
    const cancel = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', cancel);
      dragAsset.value = null;
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', cancel);
  };
  return (
    <span style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}>
      絵:
      {assets.map((a) => (
        <img
          key={a.id}
          src={a.thumb}
          alt={a.label}
          title={`${a.label}（ポスターへ引っぱる）`}
          data-asset={a.id}
          draggable={false}
          onPointerDown={(e) => start(e as unknown as PointerEvent, a.id)}
          style={{ height: '28px', background: '#fff', borderRadius: '6px', padding: '2px', cursor: 'grab', touchAction: 'none' }}
        />
      ))}
    </span>
  );
}

function Controls() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, []);
  const m = metrics.value;
  const d = store.design.value;
  const other = (() => {
    const u = new URL(location.href);
    u.searchParams.set('as', asUid === 'bbbbbbbbbbbbbbbb' ? 'aaaaaaaaaaaaaaaa' : 'bbbbbbbbbbbbbbbb');
    return u.href;
  })();
  return (
    <div style={bar} data-demo-bar="">
      <b>道具</b>
      {(['view', 'free', 'style', 'layout', 'stickers'] as const).map((t) => (
        <button key={t} style={btn(tool.value === t)} data-tool-btn={t} onClick={() => (tool.value = t)}>
          {t}
        </button>
      ))}
      <b>距離</b>
      {(['fit', '3m', '1.5m', 'actual'] as const).map((t) => (
        <button key={t} style={btn(distance.value === t)} data-dist-btn={t} onClick={() => (distance.value = t)}>
          {t}
        </button>
      ))}
      <b>ならべ方</b>
      {LAYOUT_PRESETS.map((p) => (
        <button key={p.id} style={btn(false)} data-preset-btn={p.id} onClick={() => store.applyPreset(p)}>
          {p.name}
        </button>
      ))}
      <b>ふんいき</b>
      <select data-theme-select="" value={d.theme.id} onChange={(e) => store.applyTheme(THEMES.find((t) => t.id === (e.currentTarget as HTMLSelectElement).value) ?? THEMES[0])}>
        {THEMES.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
      <button style={btn(!!preview.value)} data-preview-btn="" onClick={() => (preview.value = preview.value ? null : { theme: THEMES[(THEMES.findIndex((t) => t.id === d.theme.id) + 3) % THEMES.length] })}>
        ためす
      </button>
      <Lane />
      <button style={btn(false)} onClick={() => (mounted.value = !mounted.value)} data-mount-btn="">
        {mounted.value ? 'はずす' : 'つける'}
      </button>
      <a href={other} target="_blank" rel="noopener" style={{ color: '#f2c14e' }}>
        もう1人で開く
      </a>
      <span data-readout="" style={{ opacity: 0.85, fontVariantNumeric: 'tabular-nums' }}>
        {m ? `はみ出し ${(m.overflowY * 0.02646).toFixed(1)}cm · 図 ${m.figureScale.toFixed(2)} · 最小 ${m.minBodyMm}mm · せまい ${m.tooNarrow.join(',') || 'なし'}` : '…'}
        {picked.value ? ` · 指さし ${picked.value.part}/${picked.value.block ?? '-'}` : ''}
        {selected.value ? ` · 選択 ${selected.value}` : ''}
        {` · ${store.uid.slice(0, 4)}${store.isHost.value ? '(進行役)' : ''}`}
      </span>
    </div>
  );
}

function App() {
  return (
    <UiRoot motion={q.get('motion') === 'reduce' ? 'reduce' : null} style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <Controls />
      <div style={{ position: 'relative', flex: '1 1 auto', minHeight: 0 }}>
        <Stage>
          {mounted.value ? (
            <PosterEditor
              ref={(h) => {
                handle.value = h as PosterEditorHandleX | null;
              }}
              store={store}
              pack={packs.pack}
              tool={tool.value}
              distance={distance.value}
              preview={preview}
              dragAsset={dragAsset}
              onMetrics={(m) => (metrics.value = m)}
              onSelect={(id) => (selected.value = id)}
              onPickPart={(p) => (picked.value = p)}
              pickedPart={picked.value?.part ?? null}
              affordances={afford.value}
              slotHints={slotHints.value}
              onSlotPick={(slot) => console.log('slot', slot)}
              onBlockStyle={(b) => console.log('blockStyle', b)}
              onAsk={(a) => console.log('ask', JSON.stringify(a))}
              onEditText={(b) => console.log('editText', b)}
            />
          ) : null}
        </Stage>
      </div>
    </UiRoot>
  );
}

render(<App />, document.getElementById('app')!);
