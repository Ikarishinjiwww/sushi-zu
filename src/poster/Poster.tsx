/**
 * ポスター（内容包 + デザイン → DOM）。
 * ポインターの操作は持たない。画面の大きさに頼らない。親が transform: scale() で合わせる。
 * DOM の約束は contracts/poster.ts。
 */
import { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { isSceneFigure } from '../contracts/content.ts';
import type { BlockId, ContentPack, FigureBlock, Rect, TextBlock as TBlock, TitleBlock } from '../contracts/content.ts';
import { POSTER_PAD, POSTER_SIZE, blockMinWidth, hasGround } from '../contracts/design.ts';
import { packFor } from '../content/orientation.ts';
import type { FontId } from '../contracts/design.ts';
import { POSTER_DOM } from '../contracts/poster.ts';
import type { PosterMetrics, PosterProps } from '../contracts/poster.ts';
import { Ctx } from './ctx.ts';
import type { RenderCtx } from './ctx.ts';
import { Figure, figureScaleFor } from './Figure.tsx';
import { fitPass, fitVerify } from './fit.ts';
import type { FitStats } from './fit.ts';
import { ensureFonts, FONTS } from './fonts.ts';
import { blockSides, blockWidths, gapFor, presentBlocks, pruneLayout, rLeaves } from './layout.ts';
import type { RNode } from './layout.ts';
import { measure } from './measure.ts';
import { Paper } from './Paper.tsx';
import { roughPolyline } from './rough.ts';
import { SceneFigure } from './scene/SceneFigure.tsx';
import { Stickers } from './Stickers.tsx';
import { packWithSushi } from './rich.ts';
import { TextBlock } from './TextBlock.tsx';
import { blockTypeScale, themeAttrs, themeVars } from './theme.ts';
import { Title } from './Title.tsx';
import './poster.css';

/** 開発のときだけ: fit が何フレームで止まったか（e2e が見る） */
export interface FitCounter {
  passes: number;
  verifies: number;
  /** 最後の実行で、止まるまでにかかったフレーム数（1 回目 = 1） */
  lastFrames: number;
  maxFrames: number;
  last: FitStats | null;
  /** 終わった実行の数（passes と同じなら、いま止まっている） */
  finished: number;
  /** 境目を引いている途中で、fit をやり直さずに測るだけにした回数 */
  skipped?: number;
}

/** ならべ方の形（はば = weights をのぞいたもの） */
export function layoutShape(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(layoutShape);
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) if (k !== 'weights') out[k] = layoutShape(v);
  return out;
}

declare global {
  interface Window {
    __posterFit?: FitCounter;
  }
}

function counter(): FitCounter | null {
  if (typeof window === 'undefined' || !import.meta.env.DEV) return null;
  if (!window.__posterFit) window.__posterFit = { passes: 0, verifies: 0, lastFrames: 0, maxFrames: 0, last: null, finished: 0 };
  return window.__posterFit;
}

function Block({ id, grow, edgeTop }: { id: BlockId; grow?: number; edgeTop: boolean }) {
  const ctx = useContext(Ctx)!;
  const b = ctx.pack.blocks[id as keyof ContentPack['blocks']];
  if (!b) return null;
  // 横ならびの子の幅（flex-grow）は、ブロックの根の要素に付ける（間に要素を増やさない）
  if (isSceneFigure(b)) return <SceneFigure block={b} grow={grow} />;
  if ((b as FigureBlock).kind === 'figure') return <Figure block={b as FigureBlock} grow={grow} />;
  // ブロックごとの大きさ: そのブロックの中だけ ctx.scale を差しかえる（根の要素は CSS 変数を付けなおす: blockVars）
  const own = blockTypeScale(ctx.design, id);
  const el = id === 'title' ? <Title block={b as TitleBlock} edgeTop={edgeTop} grow={grow} /> : <TextBlock block={b as TBlock} grow={grow} />;
  if (own === ctx.scale) return el;
  return <Ctx.Provider value={{ ...ctx, scale: own }}>{el}</Ctx.Provider>;
}

function contains(n: RNode, id: BlockId): boolean {
  return rLeaves(n).includes(id);
}

function Rule({ id, w }: { id: string; w: number }) {
  const ctx = useContext(Ctx)!;
  const rough = ctx.theme.shape.stroke === 'rough';
  const t = 4;
  return (
    <div class="p-rule" aria-hidden="true" data-rule={id}>
      {rough ? (
        <svg class="p-rule-svg" width={w} height={t + 8} viewBox={`0 ${-4} ${w} ${t + 8}`}>
          <path d={roughPolyline([[2, t / 2], [w - 2, t / 2]], `rule-${id}`, t)} stroke-width={t} />
        </svg>
      ) : null}
    </div>
  );
}

function Node({ node, isRoot, parentIsRoot, grow }: { node: RNode; isRoot: boolean; parentIsRoot: boolean; grow?: number }) {
  const ctx = useContext(Ctx)!;
  if (node.kind === 'leaf') {
    const edgeTop = parentIsRoot && ctx.tree.children[0] === node;
    return <Block id={node.block} grow={grow} edgeTop={edgeTop} />;
  }
  const ground = hasGround(ctx.theme);
  const gap = gapFor(node, isRoot, parentIsRoot, ctx.design.theme.density, ground);
  const kids = node.children;
  const out: preact.ComponentChildren[] = [];
  const band = ctx.theme.titleBand;
  const innerW = POSTER_SIZE[ctx.design.orientation].w - POSTER_PAD.x * 2;
  kids.forEach((c, i) => {
    // 台紙ありでは、横線を引かない（カードと台紙の色のちがいが区切りになる。線を足すと、すき間も 2 倍になる）
    if (isRoot && i > 0 && !ground) {
      const prev = kids[i - 1];
      const afterTitle = prev.kind === 'leaf' && prev.block === 'title' && band === 'plain';
      const beforeRefs = contains(c, 'refs') && !(c.kind === 'leaf' && c.block === 'title');
      if (afterTitle || beforeRefs) out.push(<Rule key={`rule-${i}`} id={`${node.id}-${i}`} w={innerW} />);
    }
    out.push(
      <Node
        key={c.kind === 'leaf' ? c.block : c.id}
        node={c}
        isRoot={false}
        parentIsRoot={isRoot}
        grow={node.dir === 'row' ? node.weights[i] : isRoot && c.kind === 'split' && !contains(c, 'refs') ? 1 : undefined}
      />,
    );
  });
  return (
    <div
      class="p-split"
      data-split={node.id}
      data-dir={node.dir}
      data-root={isRoot ? '1' : undefined}
      style={{ gap: `${gap}px`, flexGrow: grow != null ? String(grow) : undefined }}
    >
      {out}
    </div>
  );
}

function fontIds(design: PosterProps['design']): FontId[] {
  const f = design.theme.fonts;
  return [f.title, f.heading, f.body, f.voice];
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** src/poster の中だけで使う追加の口（probe が使う）。PosterProps はそのまま */
export interface PosterInternalProps extends PosterProps {
  /** 開発用の数え（window.__posterFit）に数えない */
  uncounted?: boolean;
  /** 書体が読めたあと、fit と測りが終わるたびに必ず呼ぶ（同じ値でも呼ぶ）。token は渡されたものを返す */
  onSettled?: (m: PosterMetrics, token: number) => void;
  settleToken?: number;
  /**
   * いま、手で境目を引いている途中（編集の舞台が渡す）。true のあいだは、ならべ方の「はばだけ」の変化では
   * 1 行に収める処理（fit）をやり直さず、測るだけにする（引いているあいだのコマ落ちを減らす）。
   * false にもどったときに 1 回だけ fit をやり直す。形（ならびの順や入れ子）が変わったときは、いつもどおり fit する。
   */
  transientLayout?: boolean;
}

/** 次のフレーム。タブが隠れていて requestAnimationFrame が止まっていても、少し待てば進む */
function nextFrame(cb: () => void): () => void {
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    cb();
  };
  const a = requestAnimationFrame(run);
  const t = setTimeout(run, 150);
  return () => {
    done = true;
    cancelAnimationFrame(a);
    clearTimeout(t);
  };
}

export function Poster(props: PosterProps) {
  const { pack: packIn, design, assets, mode, onMetrics, uncounted, onSettled, settleToken = 0, transientLayout = false } = props as PosterInternalProps;
  // 向きごとの差しかえ（内容包の byOrientation）を当てた、その向きで描く内容。差しかえが無ければ同じ参照のまま
  // 協力者のすしの呼び名は、この部屋で選んだもの（無ければ内容包の初めの値）
  const sushi = design.sushiNames;
  const oriented = packFor(packIn, design.orientation);
  const pack = useMemo(() => packWithSushi(oriented, { sushiNames: sushi }), [oriented, sushi?.A, sushi?.B, sushi?.C]);
  const minW = useMemo(() => ({ kekka: blockMinWidth('kekka', pack) }), [pack]);
  const uid = useId().replace(/[^A-Za-z0-9_-]/g, '');
  const rootRef = useRef<HTMLDivElement>(null);
  const size = POSTER_SIZE[design.orientation] ?? POSTER_SIZE.landscape;
  const theme = design.theme;
  const scale = design.type.scale;
  const names = design.flags.participantNames === 'sushi' ? 'sushi' : 'letter';

  const tree = useMemo(() => pruneLayout(design.layout, presentBlocks(pack, design.flags)), [design.layout, pack, design.flags]);
  const widths = useMemo(() => blockWidths(tree, design.orientation, theme.density), [tree, design.orientation, theme.density]);
  const fig = pack.blocks.kekka;
  const ground = hasGround(theme);
  const sides = useMemo(() => blockSides(tree, theme.density, ground), [tree, theme.density, ground]);
  const figScale = fig && widths.kekka ? figureScaleFor(fig, widths.kekka, theme, design.figure.maxScale, sides.kekka).scale : 0;

  // ── 書体（読めた組み合わせを覚える。テーマが変わった瞬間に「読めた」とは言わない）
  const fontKey = fontIds(design).join(',');
  const [fontsEpoch, setFontsEpoch] = useState(0);
  const [readyKey, setReadyKey] = useState('');
  const fontsReady = readyKey === fontKey;
  useEffect(() => {
    let alive = true;
    ensureFonts(fontKey.split(',') as FontId[]).then(() => {
      if (!alive) return;
      setReadyKey(fontKey);
      setFontsEpoch((e) => e + 1);
    });
    return () => {
      alive = false;
    };
  }, [fontKey]);
  // 遅れて届いた書体の断片で測り直す。ほかのポスター（画面の外の probe など）の書体では測り直さない
  const familiesRef = useRef<string[]>([]);
  familiesRef.current = (fontKey.split(',') as FontId[]).map((id) => (FONTS[id] ?? FONTS['noto-sans']).family);
  useEffect(() => {
    if (typeof document === 'undefined' || !document.fonts) return;
    let cancel = () => undefined as void;
    const bump = (e: Event) => {
      const faces = (e as FontFaceSetLoadEvent).fontfaces;
      if (faces && faces.length && !faces.some((f) => familiesRef.current.includes(f.family.replace(/^["']|["']$/g, '')))) return;
      cancel();
      cancel = nextFrame(() => setFontsEpoch((n) => n + 1));
    };
    document.fonts.addEventListener('loadingdone', bump);
    return () => {
      cancel();
      document.fonts.removeEventListener('loadingdone', bump);
    };
  }, []);
  // 書体の約束が終わったあとも、まだ読みこみ中なら（8 秒の時間切れのあとに届く・Safari は loadingdone を出さない）、
  // document.fonts.ready を待って合わせ直す。合わせ直すたびに見直し、読みこみ中なら、また待つ。
  useEffect(() => {
    if (!fontsReady || typeof document === 'undefined' || !document.fonts) return;
    let alive = true;
    let fonts: FontFaceSet;
    try {
      fonts = document.fonts;
      if (fonts.status !== 'loading') return;
    } catch {
      return;
    }
    // このポスターの書体の面が、あいだに読めたときだけ合わせ直す（ほかのポスターの書体の読みこみでは合わせ直さない）
    const ownLoaded = (): number => {
      let n = 0;
      try {
        fonts.forEach((f) => {
          if (f.status === 'loaded' && familiesRef.current.includes(f.family.replace(/^["']|["']$/g, ''))) n += 1;
        });
      } catch {
        /* 数えられなければ 0 */
      }
      return n;
    };
    // このポスターの書体が、まだ読めていないときだけ待つ（もう読めていれば、ほかのポスターの読みこみで合わせ直さない）
    const missing = (): boolean => {
      try {
        return familiesRef.current.some((fam) => !fonts.check(`16px "${fam}"`, 'あ漢Aa1'));
      } catch {
        return false;
      }
    };
    if (!missing()) return;
    const before = ownLoaded();
    const arm = () => {
      void fonts.ready.then(
        () => {
          if (!alive) return;
          if (ownLoaded() !== before) setFontsEpoch((n) => n + 1);
          // まだ（また）読みこみ中なら、もう一度待つ
          else if (fonts.status === 'loading') arm();
        },
        () => undefined,
      );
    };
    arm();
    return () => {
      alive = false;
    };
  }, [fontsReady, fontsEpoch]);

  // ── 測った結果（手がきの枠・ステッカーの位置・はみ出しの表示に使う。レイアウトには効かない）
  const [blocksRect, setBlocksRect] = useState<Partial<Record<BlockId, Rect>>>({});
  const [frames, setFrames] = useState<Record<string, { w: number; h: number }>>({});
  const [spill, setSpill] = useState(0);
  const lastMetrics = useRef<string>('');
  const onMetricsRef = useRef(onMetrics);
  onMetricsRef.current = onMetrics;
  const lastFit = useRef<PosterMetrics['fit']>({ shrunk: 0, broken: 0 });
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;
  const run = useRef(0);
  /** さいごに fit をしたときの、はば以外のすべて（これが同じなら、はばだけの変化） */
  const fittedKey = useRef('');
  const shapeKey = useMemo(() => JSON.stringify({ d: { ...design, layout: layoutShape(design.layout) }, m: mode, p: pack.name, k: pack.kind, f: fontsEpoch, r: fontsReady }), [design, mode, pack, fontsEpoch, fontsReady]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const id = (run.current += 1);
    const c = uncounted ? null : counter();
    // 境目を引いている途中で、はばだけが変わった: fit はやり直さず、測って知らせるだけ（離したときに fit する）
    if (transientLayout && fittedKey.current === shapeKey) {
      const m = measure(root, size.h, minW);
      setBlocksRect((prev) => (sameJson(prev, m.metrics.blocks) ? prev : m.metrics.blocks));
      setFrames((prev) => (sameJson(prev, m.frames) ? prev : m.frames));
      setSpill(Math.max(0, m.metrics.overflowY));
      if (c) c.skipped = (c.skipped ?? 0) + 1;
      if (mode !== 'thumb' && onMetricsRef.current) {
        const metrics: PosterMetrics = { ...m.metrics, figureScale: figScale, fit: lastFit.current, fontsReady };
        const key = JSON.stringify(metrics);
        if (key !== lastMetrics.current) {
          lastMetrics.current = key;
          onMetricsRef.current(metrics);
        }
      }
      return;
    }
    fittedKey.current = shapeKey;
    // 1 フレーム目: 測る → 縮める
    const first = fitPass(root);
    if (c) c.passes += 1;
    let cancel2 = () => undefined as void;
    const finish = (stats: FitStats, frameCount: number) => {
      if (c) {
        c.lastFrames = frameCount;
        c.maxFrames = Math.max(c.maxFrames, frameCount);
        c.last = stats;
        c.finished = c.passes;
      }
      const m = measure(root, size.h, minW);
      setBlocksRect((prev) => (sameJson(prev, m.metrics.blocks) ? prev : m.metrics.blocks));
      setFrames((prev) => (sameJson(prev, m.frames) ? prev : m.frames));
      setSpill(Math.max(0, m.metrics.overflowY));
      const metrics: PosterMetrics = {
        ...m.metrics,
        figureScale: figScale,
        fit: { shrunk: stats.shrunk + stats.cardsShrunk, broken: stats.broken + stats.cardsOver.length, titleBroken: !!root.querySelector('.p-h1 [data-fit="broken"]') },
        fontsReady,
      };
      lastFit.current = metrics.fit;
      if (fontsReady && onSettledRef.current) onSettledRef.current(metrics, settleToken);
      if (mode === 'thumb' || !onMetricsRef.current) return;
      const key = JSON.stringify(metrics);
      if (key === lastMetrics.current) return;
      lastMetrics.current = key;
      onMetricsRef.current(metrics);
    };
    // 2 フレーム目: 確かめる（ふつうは何も変わらない）
    const cancel1 = nextFrame(() => {
      if (id !== run.current) return;
      const v = fitVerify(root, first);
      if (c) c.verifies += 1;
      if (v.changed === 0) {
        finish(v.stats, 2);
        return;
      }
      cancel2 = nextFrame(() => {
        if (id !== run.current) return;
        const v2 = fitVerify(root, v.stats);
        if (c) c.verifies += 1;
        finish(v2.stats, v2.changed === 0 ? 3 : 4);
      });
    });
    return () => {
      cancel1();
      cancel2();
    };
  }, [pack, design, mode, fontsEpoch, fontsReady, tree, widths, figScale, size.h, settleToken, transientLayout]);

  const vars = useMemo(() => themeVars(theme, scale), [theme, scale]);
  const attrs = themeAttrs(theme);
  const ctx = useMemo(
    (): RenderCtx => ({ pack, design, theme, names, assets, mode, scale, widths, frames, tree, sides }),
    [pack, design, theme, names, assets, mode, scale, widths, frames, tree, sides],
  );

  return (
    <div
      ref={rootRef}
      class={POSTER_DOM.root}
      data-orientation={design.orientation}
      data-mode={mode}
      data-names={names}
      data-part="paper"
      data-overflow={spill > 0 ? '1' : '0'}
      {...attrs}
      style={{ ...vars, width: `${size.w}px`, height: `${size.h}px` }}
    >
      <Ctx.Provider value={ctx}>
        <Paper theme={theme} w={size.w} h={size.h} uid={`p${uid}`} />
        <Stickers layer="back" stickers={design.stickers} blocks={blocksRect} assets={assets} mode={mode} />
        <div class={POSTER_DOM.flow} style={{ left: `${POSTER_PAD.x}px`, top: `${POSTER_PAD.y}px`, width: `${size.w - POSTER_PAD.x * 2}px`, minHeight: `${size.h - POSTER_PAD.y * 2}px` }}>
          <Node node={tree} isRoot parentIsRoot={false} />
        </div>
        <Stickers layer="front" stickers={design.stickers} blocks={blocksRect} assets={assets} mode={mode} />
        {mode === 'screen' && spill > 0 ? <div class="p-spill" aria-hidden="true" style={{ top: `${size.h}px`, height: `${spill + POSTER_PAD.y}px` }} /> : null}
      </Ctx.Provider>
    </div>
  );
}
