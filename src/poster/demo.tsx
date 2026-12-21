/**
 * ポスターの確認ページ（demo/poster.html）。公開しない。
 * テスト用に window.__poster を出す。
 */
import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { AssetMeta } from '../contracts/assets.ts';
import type { ContentPack } from '../contracts/content.ts';
import { POSTER_SIZE, makeDesign, normalizeDesign } from '../contracts/design.ts';
import type { DesignState, Sticker } from '../contracts/design.ts';
import type { PosterAssets, PosterMetrics, PosterMode } from '../contracts/poster.ts';
import { LAYOUT_PRESETS, presetById } from '../presets/layouts.ts';
import { THEMES, themeById } from '../presets/themes.ts';
import { Poster } from './Poster.tsx';
import { preparePrint, printPoster } from './print.ts';
import { createPosterProbe, thumbUrl } from './probe.ts';
import type { PosterProbeEx } from './probe.ts';

// ── 見本の絵（このページだけ。ベクターで描いたもの）
const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const DEMO_ART: Record<string, { svg: string; meta: Omit<AssetMeta, 'thumb'> }> = {
  'demo-nigiri': {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260"><path d="M60 170c0-34 30-52 70-52h150c40 0 66 18 66 52v14c0 36-30 56-66 56H130c-40 0-70-20-70-56z" fill="#fffaf0" stroke="#2a2420" stroke-width="9" stroke-linejoin="round"/><path d="M30 126c18-58 86-96 196-96 104 0 160 34 170 78 3 14-8 24-24 24H56c-18 0-30-2-26-6z" fill="#e85a4f" stroke="#2a2420" stroke-width="9" stroke-linejoin="round"/><path d="M110 74c40-16 90-22 150-18M150 100c40-12 80-14 140-8" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" opacity=".8"/></svg>`,
    meta: { id: 'demo-nigiri', kind: 'drawing', label: 'まぐろ', by: 'demo', at: 0, w: 400, h: 260, mock: false },
  },
  'demo-wave': {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 300"><g fill="none" stroke="#2f5fd0" stroke-width="12" stroke-linecap="round"><path d="M20 220c60-90 140-90 190 0 50-90 130-90 190 0 50-90 130-90 180 0"/><path d="M70 150c40-60 100-60 140 0M260 150c40-60 100-60 140 0" opacity=".6"/></g></svg>`,
    meta: { id: 'demo-wave', kind: 'request', label: 'なみ', by: 'demo', at: 0, w: 600, h: 300, mock: true },
  },
  'demo-lantern': {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 320"><rect x="96" y="8" width="48" height="26" rx="6" fill="#2a2420"/><ellipse cx="120" cy="168" rx="104" ry="132" fill="#d7263d" stroke="#2a2420" stroke-width="9"/><path d="M30 120h180M22 168h196M30 216h180" stroke="#2a2420" stroke-width="6" opacity=".55"/><rect x="96" y="290" width="48" height="24" rx="6" fill="#2a2420"/></svg>`,
    meta: { id: 'demo-lantern', kind: 'drawing', label: 'ちょうちん', by: 'demo', at: 0, w: 240, h: 320, mock: false },
  },
};

/** 線の絵の見本（鉛筆で描いた線を切り抜いたもの、のつもり）: 透明の地に黒い線の PNG */
function pencilPng(): string {
  try {
    const c = document.createElement('canvas');
    c.width = 600;
    c.height = 400;
    const g = c.getContext('2d');
    if (!g) return '';
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(20,20,20,0.92)';
    g.lineWidth = 9;
    // ちょうちんを持つ手（ざっくりした線）
    g.beginPath();
    g.ellipse(300, 210, 120, 150, 0, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 5;
    for (const y of [130, 210, 290]) {
      g.beginPath();
      g.moveTo(190, y);
      g.quadraticCurveTo(300, y + 18, 410, y);
      g.stroke();
    }
    g.lineWidth = 11;
    g.beginPath();
    g.moveTo(270, 50);
    g.lineTo(330, 50);
    g.moveTo(270, 370);
    g.lineTo(330, 370);
    g.stroke();
    g.lineWidth = 4;
    g.strokeStyle = 'rgba(20,20,20,0.5)';
    g.beginPath();
    g.moveTo(300, 50);
    g.lineTo(300, 10);
    g.stroke();
    return c.toDataURL('image/png');
  } catch {
    return '';
  }
}
const PENCIL = pencilPng();

const assets: PosterAssets = {
  src: (id) => (id === 'demo-pencil' ? PENCIL || null : DEMO_ART[id] ? svgUrl(DEMO_ART[id].svg) : null),
  meta: (id) =>
    id === 'demo-pencil'
      ? { id, kind: 'drawing', label: 'ちょうちん（線）', by: 'demo', at: 0, w: 600, h: 400, mock: false, lineArt: true, thumb: '' }
      : DEMO_ART[id]
        ? { ...DEMO_ART[id].meta, thumb: '' }
        : null,
};

const CORNER: Record<string, Sticker> = {
  s1: { id: 's1', assetId: 'demo-nigiri', anchor: 'page', x: 3960, y: 2830, w: 420, rot: -8, layer: 'front', z: 2, by: 'demo' },
  s2: { id: 's2', assetId: 'demo-wave', anchor: 'page', x: 40, y: 3000, w: 520, rot: 0, layer: 'back', z: 1, by: 'demo' },
  s3: { id: 's3', assetId: 'demo-lantern', anchor: 'houhou', x: 640, y: -40, w: 150, rot: 6, layer: 'front', z: 3, by: 'demo' },
  s4: { id: 's4', assetId: 'demo-pencil', anchor: 'anata', x: 380, y: -150, w: 240, rot: -4, layer: 'front', z: 4, by: 'demo' },
};

interface Opts {
  theme: string;
  preset: string;
  variant: DesignState['titleVariant'];
  names: 'letter' | 'sushi';
  scale?: number;
  maxScale?: number;
  stickers?: boolean;
  slots?: boolean;
  anata?: boolean;
}

function build(o: Opts, base?: DesignState): DesignState {
  const preset = presetById(o.preset) ?? LAYOUT_PRESETS[0];
  const theme = themeById(o.theme) ?? THEMES[0];
  const d = makeDesign(preset, theme);
  d.titleVariant = o.variant;
  d.flags.participantNames = o.names;
  if (o.anata === false) d.flags.anata = false;
  if (typeof o.scale === 'number') d.type.scale = o.scale;
  if (typeof o.maxScale === 'number') d.figure.maxScale = o.maxScale;
  if (o.stickers) {
    const sz = POSTER_SIZE[d.orientation];
    d.stickers = Object.fromEntries(
      Object.values(CORNER).map((s) => [s.id, s.anchor === 'page' ? { ...s, x: Math.min(s.x, sz.w - s.w - 30), y: Math.min(s.y, sz.h - 330) } : s]),
    );
  }
  if (o.slots) d.slots = { 'participant:A': 'demo-nigiri', 'participant:B': 'demo-pencil', 'place:screen': 'demo-lantern', 'place:beyond': 'demo-pencil', group: 'demo-nigiri' };
  return base ? normalizeDesign(d, base) : d;
}

let currentMetrics: PosterMetrics | null = null;
let apiSetDesign: (d: DesignState) => void = () => undefined;
let apiSetPack: (p: ContentPack) => void = () => undefined;
let apiSetMode: (m: PosterMode) => void = () => undefined;

declare global {
  interface Window {
    __poster?: {
      setDesign: (d: DesignState | Opts) => void;
      setPack: (p: ContentPack) => void;
      setMode: (m: PosterMode) => void;
      getMetrics: () => PosterMetrics | null;
      build: (o: Opts) => DesignState;
      themes: string[];
      presets: string[];
      preparePrint: () => Promise<void>;
      cleanupPrint: () => void;
      probe: PosterProbeEx;
      thumbUrl: typeof thumbUrl;
      getPack: () => ContentPack | null;
      assets: PosterAssets;
    };
  }
}

let printCleanup: (() => void) | null = null;

window.__poster = {
  setDesign: (d) => apiSetDesign((d as DesignState).v === 1 ? (d as DesignState) : build(d as Opts)),
  setPack: (p) => apiSetPack(p),
  setMode: (m) => apiSetMode(m),
  getMetrics: () => currentMetrics,
  build,
  themes: THEMES.map((t) => t.id),
  presets: LAYOUT_PRESETS.map((p) => p.id),
  preparePrint: async () => {
    const el = document.querySelector<HTMLElement>('#stage .poster');
    if (!el) throw new Error('no poster');
    printCleanup = await preparePrint(el, (el.getAttribute('data-orientation') as 'landscape' | 'portrait') ?? 'landscape');
  },
  cleanupPrint: () => {
    printCleanup?.();
    printCleanup = null;
  },
  probe: createPosterProbe(),
  thumbUrl,
  getPack: () => currentPack,
  assets,
};
let currentPack: ContentPack | null = null;

const ctl = 'font: 13px/1.4 system-ui, sans-serif; padding: 3px 6px;';

function App() {
  const [opts, setOpts] = useState<Opts>({ theme: 'shirokuro', preset: 'yoko-3dan', variant: 'toi', names: 'letter', stickers: false });
  const [design, setDesign] = useState<DesignState>(() => build(opts));
  const [pack, setPack] = useState<ContentPack | null>(null);
  const [mode, setMode] = useState<PosterMode>('screen');
  const [metrics, setMetrics] = useState<PosterMetrics | null>(null);
  const [err, setErr] = useState('');
  const [view, setView] = useState({ w: window.innerWidth, h: window.innerHeight });
  const stage = useRef<HTMLDivElement>(null);

  apiSetDesign = setDesign;
  apiSetPack = setPack;
  currentPack = pack;
  apiSetMode = setMode;

  useEffect(() => {
    fetch('/packs/dummy.json')
      .then((r) => r.json())
      .then((p: ContentPack) => setPack((cur) => cur ?? p))
      .catch(() => setErr('ダミーの内容包が読めなかった'));
    const onResize = () => setView({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const update = (patch: Partial<Opts>) => {
    const next = { ...opts, ...patch };
    setOpts(next);
    setDesign(build(next));
  };

  const size = POSTER_SIZE[design.orientation];
  const barH = 44;
  const forced = Number(new URLSearchParams(location.search).get('k'));
  const k = forced > 0 ? forced : Math.min((view.w - 24) / size.w, (view.h - barH - 24) / (size.h * 1.08));
  const onMetrics = useMemo(
    () => (m: PosterMetrics) => {
      currentMetrics = m;
      setMetrics(m);
    },
    [],
  );

  const loadFile = async (e: Event) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      const p = JSON.parse(await f.text()) as ContentPack;
      if (!p || p.v !== 1 || !p.blocks || !p.blocks.title) throw new Error('bad');
      setPack(p);
      setErr('');
    } catch {
      setErr('内容包として読めないファイルだった');
    }
  };

  return (
    <div style="display:flex; flex-direction:column; height:100%">
      <div style={`height:${barH}px; display:flex; gap:8px; align-items:center; padding:0 12px; background:#fff; border-bottom:1px solid #ccc; flex-wrap:nowrap; overflow-x:auto`}>
        <select style={ctl} value={opts.theme} onChange={(e) => update({ theme: (e.target as HTMLSelectElement).value })} aria-label="ふんいき">
          {THEMES.map((t) => (
            <option value={t.id}>{t.name}</option>
          ))}
        </select>
        <select style={ctl} value={opts.preset} onChange={(e) => update({ preset: (e.target as HTMLSelectElement).value })} aria-label="ならべ方">
          {LAYOUT_PRESETS.map((p) => (
            <option value={p.id}>{p.name}</option>
          ))}
        </select>
        <select style={ctl} value={opts.variant} onChange={(e) => update({ variant: (e.target as HTMLSelectElement).value as Opts['variant'] })} aria-label="題目">
          <option value="toi">問いかけ</option>
          <option value="ketsuron">結論</option>
          <option value="katari">語り</option>
        </select>
        <select style={ctl} value={opts.names} onChange={(e) => update({ names: (e.target as HTMLSelectElement).value as Opts['names'] })} aria-label="呼び名">
          <option value="letter">A・B・C</option>
          <option value="sushi">すしの名前</option>
        </select>
        <label style={ctl}>
          文字 {design.type.scale.toFixed(2)}
          <input type="range" min="0.85" max="1.15" step="0.05" value={design.type.scale} onInput={(e) => update({ scale: Number((e.target as HTMLInputElement).value) })} />
        </label>
        <label style={ctl}>
          図 {design.figure.maxScale.toFixed(2)}
          <input type="range" min="0.95" max="1.3" step="0.05" value={design.figure.maxScale} onInput={(e) => update({ maxScale: Number((e.target as HTMLInputElement).value) })} />
        </label>
        <label style={ctl}>
          <input type="checkbox" checked={!!opts.stickers} onChange={(e) => update({ stickers: (e.target as HTMLInputElement).checked, slots: (e.target as HTMLInputElement).checked })} /> 絵
        </label>
        <select style={ctl} value={mode} onChange={(e) => setMode((e.target as HTMLSelectElement).value as PosterMode)} aria-label="モード">
          <option value="screen">screen</option>
          <option value="print">print</option>
          <option value="thumb">thumb</option>
        </select>
        <input style={ctl} type="file" accept="application/json,.json" onChange={loadFile} aria-label="内容包を読む" />
        <button
          style={ctl}
          onClick={() => {
            const el = document.querySelector<HTMLElement>('#stage .poster');
            if (el) void printPoster(el, design.orientation);
          }}
        >
          印刷
        </button>
        <span style="font: 12px system-ui; color:#555; white-space:nowrap" data-testid="status">
          {err ||
            (metrics
              ? `はみ出し ${metrics.overflowY}px・縮めた ${metrics.fit.shrunk}・収まらない ${metrics.fit.broken}・図 ${metrics.figureScale.toFixed(3)}・本文 ${metrics.minBodyMm}mm・小さい字 ${metrics.minTextMm}mm`
              : '…')}
        </span>
      </div>
      <div id="stage" ref={stage} style="flex:1; overflow:auto; padding:12px">
        {pack ? (
          <div style={`width:${size.w * k}px; height:${size.h * k}px; position:relative; margin:0 auto`}>
            <div style={`position:absolute; left:0; top:0; transform:scale(${k}); transform-origin:0 0`}>
              <Poster pack={pack} design={design} assets={assets} mode={mode} onMetrics={onMetrics} />
            </div>
          </div>
        ) : (
          <p>読みこみ中…</p>
        )}
      </div>
    </div>
  );
}

render(<App />, document.getElementById('app')!);
