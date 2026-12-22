/**
 * 題目。幅が広いとき（3600px 以上）は、左に題目と副題、右に結論の一句と所属（素案の組み方）。
 * 狭いときは、題目・副題を上に、その下に一句と所属を左右にならべる。
 */
import { useContext } from 'preact/hooks';
import type { TitleBlock as TB } from '../contracts/content.ts';
import { TYPE, BASELINE } from '../contracts/poster.ts';
import { GAP, hasGround } from '../contracts/design.ts';
import { gapFor } from './layout.ts';
import { blockBox, blockVars } from './TextBlock.tsx';
import { Art } from './Art.tsx';
import { Ctx } from './ctx.ts';
import { FitLine, R } from './Rich.tsx';
import { startsWithOpenBracket } from './rich.ts';

export const TITLE_WIDE_MIN = 3600;
/**
 * せまい題（たて向きなど、幅が TITLE_WIDE_MIN より狭いとき）の、題の文字の倍率。
 * 紙の幅が 7 割になるので、題も少しだけ小さくして、上の帯の高さを抑える（よこ向きの広い題は 1 のまま）。
 */
export const TITLE_NARROW_H1 = 0.92;
/** 題の文字の下限（px）。A0 を遠くから読む題は 35mm を割らない（35mm = 132.3px）。せまくするときだけ効く */
export const TITLE_H1_FLOOR_PX = 133;

export function Title({ block, edgeTop, grow }: { block: TB; edgeTop: boolean; grow?: number }) {
  const ctx = useContext(Ctx)!;
  const variants = Array.isArray(block.variants) ? block.variants : [];
  const v = variants.find((x) => x && x.id === ctx.design.titleVariant) ?? variants[0];
  const width = ctx.widths.title ?? 0;
  const wide = width >= TITLE_WIDE_MIN;
  const s = ctx.scale;
  const h1 = (Array.isArray(v?.h1) ? v!.h1 : []).filter((l) => typeof l === 'string' && l.trim());
  const lead = (Array.isArray(v?.lead) ? v!.lead : []).filter((l) => typeof l === 'string' && l.trim());
  // 自分たちの案の始まりの大きさは、重ねるとき（content/edits.ts の ownTitleScale）に字数から決まっている。
  // 直して長くなった題も、入りきらない分は「1 行に収める」（data-fit-min 0.6 = 行の縮み 0.86 × 倍率 0.7）が下げる
  const h1Scale = v && typeof v.h1Scale === 'number' && Number.isFinite(v.h1Scale) ? Math.min(2, Math.max(0.5, v.h1Scale)) : 1;
  const identity = Array.isArray(block.identity) ? block.identity : [];
  const groupAsset = ctx.design.slots?.group;
  const groupSrc = groupAsset ? ctx.assets.src(groupAsset) : null;
  // タイトルの横の大きい絵（slots.hero）。題字の右に、題字のブロックの高さいっぱい（幅は高さと同じくらいまで）
  const heroAsset = ctx.design.slots?.hero;
  const base = TYPE.title.h1[0] * h1Scale * s;
  // せまい題は少し小さく。ただし 35mm を割るところまでは下げない（もとから小さいときは、大きくもしない）
  const k = wide ? 1 : Math.min(1, Math.max(TITLE_NARROW_H1, TITLE_H1_FLOOR_PX / base));
  const fs = base * k;
  const lh = TYPE.title.h1[1] * h1Scale * s * k;
  // 台紙ありの「枠」は、題目も紙の色のカードにのせる（ほかのブロックと同じ張り出し・余白）
  const ground = hasGround(ctx.theme);
  const card: { padding?: string; margin?: string } = ground && ctx.theme.titleBand === 'boxed' ? blockBox(ctx, 'title', false, false) : {};
  // 台紙ありの題目（カードにのせないとき）: 根のすき間は、カードどうしのすき間に合わせて広い。
  // 題目の下だけは、台紙なしの「すき間 + 横線 + すき間」と同じ長さにもどす（高さを食わない）
  let marginBottom: string | undefined;
  if (ground && !card.margin && ctx.tree.children.some((c) => c.kind === 'leaf' && c.block === 'title')) {
    const d = ctx.theme.density;
    const over = gapFor(ctx.tree, true, false, d, true) - (GAP.rootY * 2 * d + BASELINE.rule);
    const last = ctx.tree.children[ctx.tree.children.length - 1];
    if (over > 0 && !(last.kind === 'leaf' && last.block === 'title')) marginBottom = `${-Math.round(over)}px`;
  }
  return (
    <section
      data-block="title"
      class="p-title"
      data-part="title"
      data-wide={wide ? '1' : '0'}
      data-edge-top={edgeTop ? '1' : '0'}
      data-short={h1.length <= 1 ? '1' : '0'}
      data-title-card={card.padding ? '1' : undefined}
      style={{ ...blockVars(ctx), '--title-min': `${BASELINE.titleH * s}px`, flexGrow: grow != null ? String(grow) : undefined, padding: card.padding, margin: card.margin, marginBottom }}
    >
      <div class="p-title-head" data-hero={heroAsset ? '1' : undefined}>
      <div class="p-title-main">
        <h1 class="p-h1" data-fg="" data-fit-min="0.6" data-fit-wrap={String(Math.max(0.6, Math.min(1, TITLE_H1_FLOOR_PX / fs)))} style={{ fontSize: `${fs}px`, lineHeight: `calc(${lh}px * var(--fit, 1))` }}>
          {h1.map((line, i) => (
            <FitLine key={i} text={line} hang={startsWithOpenBracket(line)} />
          ))}
        </h1>
        {v?.sub ? (
          <p class="p-sub">
            <R text={v.sub} />
          </p>
        ) : null}
      </div>
      {heroAsset ? (
        <div class="p-hero" data-slot="hero" style={{ width: `${Math.round(BASELINE.titleH * s * 1.05)}px` }}>
          <Art assetId={heroAsset} />
        </div>
      ) : null}
      </div>
      <div class="p-title-side" style={{ width: wide ? `${1480 * s}px` : undefined }}>
        {lead.length ? (
          <p class="p-lead" data-fg="">
            {lead.map((line, i) => (
              <FitLine key={i} text={line} />
            ))}
          </p>
        ) : null}
        {identity.length || groupAsset ? (
          <div class="p-ident">
            {groupAsset ? (
              <span class="p-group-mark" data-slot="group">
                {groupSrc && groupAsset ? <Art assetId={groupAsset} /> : null}
              </span>
            ) : null}
            <div class="p-ident-lines" data-fg="">
              {identity.map((line, i) => (
                <FitLine key={i} text={line} />
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
