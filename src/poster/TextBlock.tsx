/**
 * 文字のブロック（問い・方法・まとめ・考察・限界・シールの欄・引用文献・謝辞）。
 */
import { useContext } from 'preact/hooks';
import type { BlockId, ParticipantKey, Rich, TextBlock as TBlock, TextItem } from '../contracts/content.ts';
import { hasGround } from '../contracts/design.ts';
import { Ctx } from './ctx.ts';
import type { RenderCtx } from './ctx.ts';
import { Frame } from './Frame.tsx';
import { FitLine, Marker, R } from './Rich.tsx';
import { pairRuns, pairsGap, pairsSideBySide } from './layout.ts';
import { parseRich, plainRich, whoText } from './rich.ts';
import { cardBleed, panelInset, scaleVars } from './theme.ts';

/** ブロックごとの大きさがあるときだけ、根に付ける文字まわりの CSS 変数（無ければ空。紙の変数をそのまま使う） */
export function blockVars(ctx: RenderCtx): Record<string, string> {
  return ctx.scale !== ctx.design.type.scale ? scaleVars(ctx.scale) : {};
}

/**
 * 横にならべた列（cols）の 1 列の幅の下限（px、文字の倍率 1 のとき）。これより狭くなる幅では、はじめから縦に積む
 * （図のとなりの細い列など。行が 1 行に入るかどうかにかかわらず、細い列を 2 つ並べると読みにくいので）。
 * よこ向きの今のならべ方（まとめの欄の列は 600px 以上）では効かない。
 */
export const COLS_MIN_W = 480;

const arr = <T,>(v: T[] | undefined | null): T[] => (Array.isArray(v) ? v : []);

/** "{A}" だけのキーなら、その協力者 */
function soleWho(key: Rich): ParticipantKey | null {
  const sp = parseRich(key);
  return sp.length === 1 && sp[0].kind === 'who' ? sp[0].key : null;
}

export function Label({ no, label }: { no?: string; label: Rich }) {
  return (
    <div class="p-label" data-part="label" data-has-no={no ? '1' : '0'}>
      {no ? <span class="p-no">{no}</span> : null}
      {no ? <span class="p-label-sep">{'\u3000'}</span> : null}
      <span class="p-label-text">
        <R text={label} />
      </span>
    </div>
  );
}

export function Heading({ lines, level }: { lines: string[]; level: 2 | 3 | 4 }) {
  if (!lines.length) return null;
  const Tag = (level === 2 ? 'h2' : level === 3 ? 'h3' : 'h4') as 'h2';
  return (
    <Tag class={`p-h p-h${level}`} data-part="heading">
      <span class="p-h-in" data-fg="">
        {lines.map((l, i) => (
          <FitLine key={i} text={l} />
        ))}
      </span>
    </Tag>
  );
}

function Item({ it, idx }: { it: TextItem; idx: number }) {
  const ctx = useContext(Ctx)!;
  switch (it?.t) {
    case 'p':
      return (
        <p class="p-p" data-part="body" data-minbody="body">
          <R text={it.text} />
        </p>
      );
    case 'small':
      return (
        <p class="p-small" data-part="body">
          <R text={it.text} />
        </p>
      );
    case 'lines':
      return (
        <div class="p-lines" data-part="body" data-fg="" data-minbody="small">
          {arr(it.lines).map((l, i) => (
            <FitLine key={i} text={l} />
          ))}
        </div>
      );
    case 'rows':
      return (
        <div class="p-rows-wrap" data-part="body">
          {it.caption ? (
            <div class="p-rows-cap">
              <R text={it.caption} />
            </div>
          ) : null}
          <div class="p-rows" data-fg="" data-minbody="body">
            {arr(it.rows).map((r, i) => {
              const who = soleWho(r?.key ?? '');
              return (
                <div class="p-row" key={i}>
                  <span class="p-key" data-p={who ?? undefined}>
                    {who && ctx.names === 'sushi' ? (
                      <>
                        <Marker k={who} />
                        <span class="p-key-name">{whoText(ctx.pack, who, false, 'sushi')}</span>
                      </>
                    ) : (
                      <R text={r?.key ?? ''} />
                    )}
                  </span>
                  <FitLine text={r?.text ?? ''} />
                </div>
              );
            })}
          </div>
        </div>
      );
    case 'pair':
      return (
        <div class="p-pair" data-part="body">
          {/* a は、わざと小さくした脇の声。読む文字の下限（minBodyMm・minTextMm）には数えない */}
          <p class="p-pair-a">
            {it.a?.label ? (
              <b class="p-b p-pair-label">
                <R text={it.a.label} />
              </b>
            ) : null}
            {it.a?.label ? '\u3000' : null}
            <R text={it.a?.text ?? ''} />
          </p>
          <p class="p-pair-b" data-minbody="body">
            {it.b?.label ? (
              <b class="p-b p-pair-label">
                <R text={it.b.label} />
              </b>
            ) : null}
            {it.b?.label ? '\u3000' : null}
            <R text={it.b?.text ?? ''} />
          </p>
        </div>
      );
    case 'cols':
      return (
        <div class="p-cols" data-part="body" data-minbody="small" data-stack="" data-stack-min={String(Math.round(COLS_MIN_W * ctx.scale))}>
          {arr(it.cols).map((c, i) => (
            <div class="p-col" key={i} data-fg="">
              {c?.label ? (
                <FitLine cls="p-col-label">
                  <b class="p-b">
                    <R text={c.label} />
                  </b>
                </FitLine>
              ) : null}
              {arr(c?.lines).map((l, j) => (
                <FitLine key={j} text={l} />
              ))}
            </div>
          ))}
        </div>
      );
    case 'boxes':
      return <Boxes labels={arr(it.labels)} note={it.note} idx={idx} />;
    case 'refs':
      return (
        <div class="p-refs" data-part="body">
          {arr(it.cols)
            .flatMap((c) => arr(c))
            .map((e, i) => (
              <p class="p-ref" key={i}>
                <R text={e} />
              </p>
            ))}
        </div>
      );
    default:
      return null;
  }
}

function Boxes({ labels, note, idx }: { labels: Rich[]; note?: Rich; idx: number }) {
  const ctx = useContext(Ctx)!;
  const rough = ctx.theme.shape.stroke === 'rough';
  // いちばん長い言葉が 1 行に入る幅（字数。半角は 0.6 字）。横 1 列で足りない幅では、2 段に切りかえる（poster.css の .p-box）
  const em = Math.max(0, ...labels.map((l) => [...plainRich(l, ctx.pack, ctx.names)].reduce((a, ch) => a + (/[ -~]/.test(ch) ? 0.6 : 1), 0)));
  const n = Math.max(1, labels.length);
  return (
    <div class="p-boxes-wrap" data-part="body">
      <div class="p-boxes" style={{ '--bx-em': String(Math.round(em * 10) / 10 + 0.3), '--bx-n': String(n), '--bx-m': String(Math.ceil(n / 2)) }}>
        {labels.map((l, i) => {
          const fid = `box-${idx}-${i}`;
          const fr = ctx.frames[fid];
          return (
            <div class="p-box" key={i} data-frame={rough ? fid : undefined}>
              {rough && fr ? <Frame w={fr.w} h={fr.h} radius={Math.min(ctx.theme.shape.radius, 16)} id={fid} sw={ctx.theme.shape.line} rough /> : null}
              <span class="p-box-label">
                <R text={l} />
              </span>
            </div>
          );
        })}
      </div>
      {note ? (
        <p class="p-boxes-note">
          <R text={note} />
        </p>
      ) : null}
    </div>
  );
}

/**
 * 手がき風のふんいきでは、ブロックの囲み（枠・面）も SVG のゆれる線と面で描く（CSS の枠と面は消す）。
 * 大きさは測った値（ctx.frames）を使う。測る前は何も描かない（レイアウトには効かない）。
 */
export function panelFrame(ctx: RenderCtx, frameId: string, main: boolean, optional: boolean) {
  const t = ctx.theme;
  const rough = t.shape.stroke === 'rough';
  const panel = t.panel;
  // 台紙あり: 引用文献・謝辞もふくめ、どのブロックもカード（面は var(--card)）
  const ground = hasGround(t);
  const strokeOn = panel === 'box' || optional;
  const fill = ground ? 'var(--card)' : panel === 'fill' ? 'var(--soft)' : panel === 'box' ? 'var(--paper)' : undefined;
  const border = panel === 'box' ? t.shape.line : optional ? 3 : 0;
  if (!rough || !(main || ground) || (!strokeOn && !fill)) return { frameAttr: undefined, node: null, border };
  const fr = ctx.frames[frameId];
  const radius = ground || panel === 'box' || panel === 'fill' ? Math.round(t.shape.radius * 1.35) : Math.min(Math.round(t.shape.radius * 1.35), 24);
  const shadow = fill ? panelShadowSpec(t.panelShadow) : null;
  return {
    frameAttr: frameId,
    border,
    node: fr ? (
      <Frame
        w={fr.w}
        h={fr.h}
        radius={radius}
        id={frameId}
        sw={border || 2}
        rough
        fill={fill}
        stroke={strokeOn}
        dash={optional ? [16, 14] : null}
        cls="p-panel-frame"
        shadow={shadow}
      />
    ) : null,
  };
}

/** 面の影（ずらす量と色）。CSS の box-shadow と、手がき風の SVG の影で同じ値を使う */
export function panelShadowSpec(kind: 'none' | 'hard' | 'soft'): { dx: number; dy: number; color: string } | null {
  if (kind === 'hard') return { dx: 12, dy: 12, color: 'var(--shadow-hard)' };
  if (kind === 'soft') return { dx: 10, dy: 12, color: 'var(--panel-shadow-soft)' };
  return null;
}

/**
 * ブロックの内側の余白と、外へ張り出す量（style の padding・margin）。
 * 台紙なし: 今までどおり（面のある囲みだけ、上下左右に同じだけ張り出す）。
 * 台紙あり: どのブロックもカード。となりのカードとのすき間がそろうように、辺ごとに張り出しを決める。
 */
export function blockBox(ctx: RenderCtx, id: BlockId, optional: boolean, card: boolean): { padding?: string; margin?: string } {
  const inset = panelInset(ctx.theme, optional);
  if (hasGround(ctx.theme)) {
    const b = cardBleed(ctx.theme, ctx.sides?.[id]);
    return { padding: `${inset.y}px ${inset.x}px`, margin: `${-b.t}px ${-b.r}px ${-b.b}px ${-b.l}px` };
  }
  if (!card) return {};
  return {
    padding: inset.x || inset.y ? `${inset.y}px ${inset.x}px` : undefined,
    margin: inset.bleedX || inset.bleedY ? `${-inset.bleedY}px ${-inset.bleedX}px` : undefined,
  };
}

/** ブロックの内側の幅（ポスターの px）。計算で出す（測らない）ので、測る係・小さい絵・印刷でも同じになる */
function contentWidth(ctx: RenderCtx, id: BlockId, optional: boolean): number {
  const inset = panelInset(ctx.theme, optional);
  let bleed = 2 * inset.bleedX;
  if (hasGround(ctx.theme)) {
    const b = cardBleed(ctx.theme, ctx.sides?.[id]);
    bleed = b.l + b.r;
  }
  return Math.max(0, (ctx.widths[id] ?? 0) + bleed - 2 * (inset.x + inset.border));
}

export function TextBlock({ block, grow }: { block: TBlock; grow?: number }) {
  const ctx = useContext(Ctx)!;
  const id = block.id;
  const level = block.headingLevel === 3 || block.headingLevel === 4 ? block.headingLevel : 2;
  const optional = !!block.optional;
  const kind = id === 'refs' || id === 'shaji' ? 'foot' : 'main';
  const pf = panelFrame(ctx, `panel-${id}`, kind === 'main', optional);
  const box = blockBox(ctx, id, optional, kind === 'main');
  const items = arr(block.items);
  // 広いブロックでは、つづいて 2 つの pair を左右にならべる（1 行が長くなりすぎない）
  const density = ctx.theme.density;
  const runs = kind === 'main' && pairsSideBySide(contentWidth(ctx, id, optional), ctx.scale, density) ? pairRuns(items.map((it) => it?.t)) : [];
  return (
    <section
      data-block={id}
      class={`p-block p-text p-${kind}`}
      data-level={String(level)}
      data-optional={optional ? '1' : '0'}
      data-part="panel"
      data-frame={pf.frameAttr}
      style={{
        padding: box.padding,
        margin: box.margin,
        flexGrow: grow != null ? String(grow) : undefined,
        '--pb': pf.border ? `${pf.border}px` : undefined,
        ...blockVars(ctx),
      }}
    >
      {pf.node}
      {kind === 'foot' ? (
        <div class="p-foot-head" data-part="label">
          <R text={block.label} />
        </div>
      ) : (
        <Label no={block.no} label={block.label} />
      )}
      <Heading lines={arr(block.heading)} level={level} />
      {items.map((it, i) =>
        runs.includes(i) ? (
          <div class="p-pairs" key={i} style={{ gap: `${pairsGap(density)}px` }}>
            <Item it={it} idx={i} />
            <Item it={items[i + 1]} idx={i + 1} />
          </div>
        ) : runs.includes(i - 1) ? null : (
          <Item key={i} it={it} idx={i} />
        ),
      )}
    </section>
  );
}
