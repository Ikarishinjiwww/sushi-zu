/**
 * 場面の図（form: 'scene'）。内容包の「何を言うか」を、スタイルのスキン（ThemeTokens.figure.skin）の形で描く。
 * ここは、ブロックの枠・見出し・図の根（大きさ・倍率・CSS 変数）だけ。中の組み立ては、スキンから決まる構図（comps/）が受け持つ。
 * 座標は図の内側の px。今までの図（Figure.tsx）と同じく、ひとまとまりで拡大・縮小する。
 */
import type { ComponentType } from 'preact';
import { useContext } from 'preact/hooks';
import type { SceneFigureBlock } from '../../contracts/content.ts';
import { figureSkinOf } from '../../contracts/design.ts';
import { TYPE } from '../../contracts/poster.ts';
import { Ctx } from '../ctx.ts';
import { FONTS, nearestWeight } from '../fonts.ts';
import { figureScaleFor } from '../Figure.tsx';
import { blockBox, Heading, Label, panelFrame } from '../TextBlock.tsx';
import { Basho } from './comps/Basho.tsx';
import { Ichiran } from './comps/Ichiran.tsx';
import { Koma } from './comps/Koma.tsx';
import { Look } from './parts.tsx';
import type { CompProps } from './parts.tsx';
import { compositionOf, sceneLook } from './skin.ts';
import type { Composition } from './skin.ts';
import './scene.css';

/** 構図を出し分ける、ただ 1 か所 */
const COMPS: Record<Composition, ComponentType<CompProps>> = { basho: Basho, ichiran: Ichiran, koma: Koma };

/** 文字の大きさ（TYPE.scene）を、図の根の CSS 変数にする（--sc-名前 = 大きさ、--sl-名前 = 行の高さ） */
const TYPE_VARS: Record<string, string> = Object.fromEntries(
  Object.entries(TYPE.scene).flatMap(([k, [fs, lh]]) => [
    [`--sc-${k}`, `${fs}px`],
    [`--sl-${k}`, `${lh}px`],
  ]),
);

export function SceneFigure({ block, grow }: { block: SceneFigureBlock; grow?: number }) {
  const ctx = useContext(Ctx)!;
  const { w, h } = block.size;
  const { scale, contentW } = figureScaleFor(block, ctx.widths.kekka ?? 0, ctx.theme, ctx.design.figure.maxScale, ctx.sides?.kekka);
  const off = Math.max(0, (contentW - w * scale) / 2);
  const box = blockBox(ctx, 'kekka', false, true);
  const pf = panelFrame(ctx, 'panel-kekka', true, false);
  const look = sceneLook(ctx.theme, figureSkinOf(ctx.theme));
  // 太い字の無い語りの書体（Klee One・Yusei Magic など）では、主役の言葉が名前より弱く見えないように、少し大きくする
  const heavy = Math.max(...(FONTS[ctx.theme.fonts.voice] ?? FONTS['noto-sans']).weights);
  const portrait = ctx.design.orientation === 'portrait';
  const comp = compositionOf(look.skin, portrait);
  const Comp = COMPS[comp];
  return (
    <section
      data-block="kekka"
      class="p-block p-figblock"
      data-part="panel"
      data-level="2"
      data-frame={pf.frameAttr}
      style={{
        '--pb': pf.border ? `${pf.border}px` : undefined,
        padding: box.padding,
        margin: box.margin,
        flexGrow: grow != null ? String(grow) : undefined,
      }}
    >
      {pf.node}
      <Label no={block.no} label={block.label} />
      <Heading lines={block.heading} level={2} />
      <div class="p-fig-wrap" style={{ height: `${h * scale}px` }}>
        <div
          class="p-fig p-sc"
          data-form="scene"
          data-skin={look.skin}
          data-comp={comp}
          data-variant={look.variant}
          data-mono={look.mono ? '1' : undefined}
          data-brush={look.brush ? '1' : undefined}
          data-thin={heavy < 700 ? '1' : undefined}
          data-figscale={String(scale)}
          style={{ ...TYPE_VARS, ...look.vars, '--sc-w-voice': String(nearestWeight(ctx.theme.fonts.voice, 500)), ...(heavy < 700 ? { '--sc-kindVoice': `${heavy < 500 ? 49 : 48}px` } : {}), width: `${w}px`, height: `${h}px`, transform: `translate(${off}px, 0) scale(${scale})` }}
        >
          <Look.Provider value={look}>
            <Comp block={block} look={look} w={w} h={h} portrait={portrait} />
          </Look.Provider>
        </div>
      </div>
    </section>
  );
}
