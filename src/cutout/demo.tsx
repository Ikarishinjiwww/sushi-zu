/**
 * 切り抜きの確認ページ（demo/cutout.html）。見た目は最小限。
 */
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { CutoutMode, Pt } from '../contracts/assets.ts';
import { ASSET_LIMITS } from '../contracts/assets.ts';
import { cutout, cutoutDetail } from './index.ts';
import { type Corners, createCutoutSession, fullFrame } from './session.ts';

const session = createCutoutSession();
(window as unknown as Record<string, unknown>).__cutoutDemo = { session, cutout, cutoutDetail };

function ImageCanvas({ image }: { image: ImageData | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !image) return;
    c.width = image.width;
    c.height = image.height;
    c.getContext('2d')?.putImageData(image, 0, 0);
  }, [image]);
  return <canvas ref={ref} />;
}

function PhotoWithHandles() {
  const img = session.image.value;
  const corners = session.corners.value ?? (img ? fullFrame(img) : null);
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  if (!img || !corners) return null;
  const toImg = (e: PointerEvent): Pt => {
    const r = box.current!.getBoundingClientRect();
    return {
      x: Math.min(img.w, Math.max(0, ((e.clientX - r.left) / r.width) * img.w)),
      y: Math.min(img.h, Math.max(0, ((e.clientY - r.top) / r.height) * img.h)),
    };
  };
  const onMove = (e: PointerEvent) => {
    if (drag === null) return;
    const next = corners.map((p, i) => (i === drag ? toImg(e) : p)) as Corners;
    session.setCorners(next);
  };
  const scale = img.w / 560;
  return (
    <div
      class="photo"
      ref={box}
      onPointerMove={onMove}
      onPointerUp={() => setDrag(null)}
      onPointerCancel={() => setDrag(null)}
    >
      <ImageCanvas image={img.data} />
      <svg viewBox={`0 0 ${img.w} ${img.h}`} preserveAspectRatio="none">
        <polygon
          points={corners.map((p) => `${p.x},${p.y}`).join(' ')}
          fill="rgba(226,85,45,0.08)"
          stroke="#e2552d"
          stroke-width={2 * scale}
        />
        {corners.map((p, i) => (
          <circle
            key={i}
            class="handle"
            data-corner={i}
            cx={p.x}
            cy={p.y}
            r={11 * scale}
            stroke-width={2 * scale}
            onPointerDown={(e) => {
              box.current?.setPointerCapture(e.pointerId);
              setDrag(i);
            }}
          />
        ))}
      </svg>
    </div>
  );
}

const MODES: { id: CutoutMode; label: string }[] = [
  { id: 'line', label: '線の絵' },
  { id: 'color', label: '色つきの絵' },
  { id: 'none', label: 'そのまま' },
];

function kb(n: number) {
  return `${(n / 1000).toFixed(1)} KB`;
}

function App() {
  const [loadMs, setLoadMs] = useState<number | null>(null);
  const s = session;
  const result = s.applied.value;
  const info = s.previewInfo.value;
  const img = s.image.value;
  const onFile = async (e: Event) => {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!f) return;
    const t0 = performance.now();
    await s.loadFile(f);
    setLoadMs(Math.round(performance.now() - t0));
  };
  const onApply = () => {
    void s.apply();
  };
  return (
    <div>
      <h1>切り抜き 確認ページ</h1>
      <div class="row">
        <div class="panel">
          <input type="file" accept="image/*" capture="environment" onChange={onFile} data-test="file" />
          <div class="muted">写真をえらぶか、撮る。{s.loading.value ? '読みこみ中…' : ''}</div>
          {s.error.value && <p class="err" data-test="error">{s.error.value}</p>}
          {img && (
            <>
              <h2>紙の4すみ（ドラッグで直せる）</h2>
              <PhotoWithHandles />
              <div class="row" style={{ marginTop: '8px' }}>
                <button onClick={() => s.resetCorners()} disabled={!s.detected.value}>
                  見つけた4すみにもどす
                </button>
                <button onClick={() => s.setCorners(null)}>写真全体</button>
                {s.needsCorners.value && (
                  <button onClick={() => s.confirmCorners()} data-test="confirm-corners">
                    このままでいい
                  </button>
                )}
                <span class="muted" data-test="corner-status">
                  {s.needsCorners.value ? '紙のすみが見つからなかった。白い丸を紙の4すみに合わせて' : s.detected.value ? '紙が見つかった' : '4すみを合わせた'} ・ {img.w}×{img.h}
                  {loadMs !== null ? ` ・ 読みこみ ${loadMs} ms` : ''}
                </span>
              </div>
            </>
          )}
        </div>
        {img && (
          <div class="panel">
            <h2>方法 <span class="muted" data-test="lineart">{s.isLineArt.value ? '（線の絵: ポスターのインクの色で塗られる）' : ''}</span></h2>
            <div class="row">
              {MODES.map((m) => (
                <button key={m.id} aria-pressed={s.mode.value === m.id} onClick={() => s.setMode(m.id)} data-mode={m.id}>
                  {m.label}
                  {s.suggested.value === m.id ? '（おすすめ）' : ''}
                </button>
              ))}
            </div>
            <h2>濃さ {Math.round(s.strength.value * 100)}</h2>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={s.strength.value}
              onInput={(e) => s.setStrength(Number((e.currentTarget as HTMLInputElement).value))}
              data-test="strength"
            />
            {s.mode.value === 'line' && (
              <div class="row" style={{ marginTop: '6px' }}>
                {(
                  [
                    [null, 'もとの色'],
                    ['#1a1a1a', '黒'],
                    ['#1d3f8f', '紺'],
                    ['#b3261e', '赤'],
                  ] as const
                ).map(([c, label]) => (
                  <button key={label} aria-pressed={s.inkColor.value === c} onClick={() => s.setInkColor(c)}>
                    {c && <span style={{ display: 'inline-block', width: '10px', height: '10px', background: c, marginRight: '4px', borderRadius: '2px' }} />}
                    {label}
                  </button>
                ))}
              </div>
            )}
            <h2>たしかめ {s.previewing.value ? '（作りなおし中）' : ''}</h2>
            <div class="bgs" data-test="preview">
              {(['white', 'paper', 'navy'] as const).map((bg) => (
                <div class={`bg ${bg}`} key={bg}>
                  <ImageCanvas image={s.preview.value} />
                </div>
              ))}
            </div>
            {info && (
              <p class="muted" data-test="preview-info">
                たしかめ {info.image.width}×{info.image.height} ・ 往復 {info.ms} ms ・ 計算 {info.workMs} ms
                {info.stats ? ` ・ ${Object.entries(info.stats.ms).map(([k, v]) => `${k} ${v}`).join(' / ')}` : ''}
                {info.stats ? ` ・ 雑音 σ ${info.stats.noise.toFixed(3)}` : ''}
                {cutoutDetail.usingWorker ? ' ・ Worker' : ' ・ 画面のスレッド'}
                {info.empty ? ' ・ 何も残っていない' : ''}
              </p>
            )}
            <div class="row" style={{ marginTop: '8px' }}>
              <button onClick={onApply} disabled={!s.canApply.value} data-test="apply">
                {s.applying.value ? '作っています…' : 'この切り抜きで作る'}
              </button>
            </div>
            {result && (
              <div data-test="result">
                <h2>できあがり（screen）</h2>
                <div class="bgs">
                  {(['white', 'paper', 'navy'] as const).map((bg) => (
                    <div class={`bg ${bg}`} key={bg}>
                      <img src={result.screen.data} alt="" />
                    </div>
                  ))}
                </div>
                <table>
                  <thead>
                    <tr>
                      <th>大きさ</th>
                      <th>形式</th>
                      <th>px</th>
                      <th>バイト</th>
                      <th>上限</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>thumb</td>
                      <td>{result.thumb.slice(5, result.thumb.indexOf(';'))}</td>
                      <td>≤ {ASSET_LIMITS.thumb.maxSide}</td>
                      <td>{kb(result.bytes.thumb)}</td>
                      <td>{kb(ASSET_LIMITS.thumb.maxBytes)}</td>
                    </tr>
                    <tr>
                      <td>screen</td>
                      <td>{result.screen.mime}</td>
                      <td>
                        {result.screen.w}×{result.screen.h}
                      </td>
                      <td>{kb(result.bytes.screen)}</td>
                      <td>{kb(ASSET_LIMITS.screen.maxBytes)}</td>
                    </tr>
                    <tr>
                      <td>orig</td>
                      <td>{result.orig.mime}</td>
                      <td>
                        {result.orig.w}×{result.orig.h}
                      </td>
                      <td>{kb(result.bytes.orig)}</td>
                      <td>{kb(ASSET_LIMITS.orig.maxBytes)}</td>
                    </tr>
                  </tbody>
                </table>
                <p class="muted">
                  計算 {result.ms.work} ms ・ 書き出し {result.ms.encode} ms ・ 合計 {result.ms.total} ms
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

render(<App />, document.getElementById('app')!);
