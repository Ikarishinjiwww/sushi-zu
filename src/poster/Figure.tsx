/**
 * 結果の図（KJ図解）。図の内側の座標系（block.size）で描き、ひとまとまりで拡大・縮小する。
 */
import { useContext } from 'preact/hooks';
import type { FigureBlock, FigureCard, FigureRelation, ParticipantKey, Rich } from '../contracts/content.ts';
import { PARTICIPANT_KEYS } from '../contracts/content.ts';
import { BASELINE } from '../contracts/poster.ts';
import type { ThemeTokens } from '../contracts/design.ts';
import { Ctx } from './ctx.ts';
import { Art } from './Art.tsx';
import { Frame } from './Frame.tsx';
import { arrowGeom } from './geometry.ts';
import { figureScale } from './layout.ts';
import { FitLine, Marker, R } from './Rich.tsx';
import { parseRich, whoText } from './rich.ts';
import type { P } from './rough.ts';
import { polylinePath, roughPolyline } from './rough.ts';
import { blockBox, Heading, Label, panelFrame } from './TextBlock.tsx';
import { cardBleed, panelInset } from './theme.ts';
import { hasGround } from '../contracts/design.ts';
import type { Sides } from './layout.ts';

const arr = <T,>(v: T[] | undefined | null): T[] => (Array.isArray(v) ? v : []);
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** 線の太さ（図の座標）。しろくろの素案（line 3 / strong 9）で BASELINE と一致する */
export function strokes(theme: ThemeTokens) {
  const line = theme.shape.line;
  return {
    card: line,
    cardStrong: theme.shape.strong,
    group: line + (BASELINE.group.border - BASELINE.card.border),
    rel: line + (BASELINE.relation.w - BASELINE.card.border),
    relStrong: theme.shape.strong,
  };
}

/** カードの内側の余白。枠が太くなっても中身の位置がほぼ変わらない（素案: 3px→18×22、9px→14×18） */
export function cardPad(bw: number): { y: number; x: number } {
  const k = (bw - BASELINE.card.border) * (2 / 3);
  return { y: Math.max(4, BASELINE.card.padY - k), x: Math.max(6, BASELINE.card.padX - k) };
}

/** 図の倍率（ブロックの中の幅から、計算で決める。測らない） */
export function figureScaleFor(fig: Pick<FigureBlock, 'size'>, blockW: number, theme: ThemeTokens, maxScale: number, sides?: Sides): { scale: number; contentW: number } {
  const inset = panelInset(theme, false);
  // 台紙ありでは、張り出しが辺ごとにちがう（となりのカードの側は少ない）
  const bleed = hasGround(theme) ? (() => {
    const b = cardBleed(theme, sides);
    return b.l + b.r;
  })() : 2 * inset.bleedX;
  const contentW = Math.max(0, blockW + bleed - 2 * (inset.x + inset.border));
  return { scale: figureScale(contentW, num(fig.size?.w, 0), maxScale), contentW };
}

function Card({ c }: { c: FigureCard }) {
  const ctx = useContext(Ctx)!;
  const st = strokes(ctx.theme);
  const rough = ctx.theme.shape.stroke === 'rough';
  const emph = c.emphasis === 'strong' || c.emphasis === 'dashed' ? c.emphasis : 'normal';
  const bw = emph === 'strong' ? st.cardStrong : st.card;
  const pad = cardPad(bw);
  const r = c.rect ?? { x: 0, y: 0, w: 0, h: 0 };
  const counts = PARTICIPANT_KEYS.filter((k) => num(c.counts?.[k], -1) >= 0);
  const by: ParticipantKey = c.voice?.by === 'A' || c.voice?.by === 'B' || c.voice?.by === 'C' ? c.voice.by : 'A';
  const voice = arr(c.voice?.lines);
  const radius = ctx.theme.shape.radius;
  return (
    <div
      class="p-card"
      data-card={c.id}
      data-emph={emph}
      data-part="card"
      style={{
        left: `${num(r.x)}px`,
        top: `${num(r.y)}px`,
        width: `${num(r.w)}px`,
        height: `${num(r.h)}px`,
        borderWidth: `${bw}px`,
        '--bw': `${bw}px`,
        padding: `${pad.y}px ${pad.x}px`,
      }}
    >
      {rough ? (
        <Frame
          w={num(r.w)}
          h={num(r.h)}
          radius={radius}
          id={`card-${c.id}`}
          sw={bw}
          rough
          dash={emph === 'dashed' ? [bw * 4, bw * 3.4] : null}
          cls="p-card-frame"
          fill={ctx.theme.card.fill === 'soft' ? 'var(--soft)' : ctx.theme.card.fill === 'paper' ? 'var(--paper)' : undefined}
          shadow={
            ctx.theme.card.shadow === 'hard'
              ? { dx: emph === 'strong' ? 12 : 10, dy: emph === 'strong' ? 12 : 10, color: 'var(--ink)' }
              : ctx.theme.card.shadow === 'soft'
                ? { dx: 8, dy: 10, color: 'var(--shadow-soft)' }
                : null
          }
        />
      ) : null}
      <div class="p-card-in">
        {c.tag || counts.length ? (
          <FitLine cls="p-tagline" group>
            {c.tag ? (
              <b class="p-b p-tag">
                <R text={c.tag} />
              </b>
            ) : null}
            {c.tag && counts.length ? <span class="p-tag-sp">{'\u3000'}</span> : null}
            {counts.map((k, i) => (
              <span class="p-count" key={k} data-p={k}>
                {i > 0 ? <span class="p-count-sep" /> : null}
                <Marker k={k} />
                <span class="p-count-n">{num(c.counts?.[k])}</span>
              </span>
            ))}
          </FitLine>
        ) : null}
        {arr(c.name).length ? (
          <div class="p-cname" data-fg="">
            {arr(c.name).map((l, i) => (
              <FitLine key={i} text={l} />
            ))}
          </div>
        ) : c.pre ? (
          <FitLine cls="p-pre" text={c.pre} group />
        ) : null}
        {arr(c.things).length ? (
          <div class="p-things" data-fg="" data-minbody="small">
            {arr(c.things).map((l, i) => (
              <FitLine key={i} text={l} />
            ))}
          </div>
        ) : null}
        {voice.length ? (
          <div class="p-voice" data-part="voice" data-by={by}>
            <div class="p-voice-in" data-fg="" data-minbody="small">
              {voice.map((l, i) => (
                <FitLine key={i}>
                  <R text={l} />
                  {i === voice.length - 1 ? (
                    <span class="p-attr" data-p={by}>
                      （{ctx.names === 'sushi' ? <Marker k={by} inline /> : <span class="p-attr-name">{whoText(ctx.pack, by, false, 'letter')}</span>}）
                    </span>
                  ) : null}
                </FitLine>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Relation({ rel }: { rel: FigureRelation }) {
  const ctx = useContext(Ctx)!;
  const st = strokes(ctx.theme);
  const w = rel.strong ? st.relStrong : st.rel;
  const pts = arr(rel.points).filter((p) => Array.isArray(p) && p.length >= 2) as P[];
  if (pts.length < 2) return null;
  const g = arrowGeom(pts, w, !!rel.arrow);
  const rough = ctx.theme.shape.stroke === 'rough';
  const d = rough ? roughPolyline(g.line, `rel-${rel.id}`, w) : polylinePath(g.line);
  const dashed = rel.line === 'dashed';
  const k = w / BASELINE.relation.w;
  return (
    <g class="p-rel" data-rel={rel.id} data-strong={rel.strong ? '1' : '0'} data-part="relation" role={rel.alt ? 'img' : undefined}>
      {rel.alt ? <title>{rel.alt}</title> : null}
      <path
        class="p-rel-line"
        d={d}
        stroke-width={w}
        stroke-dasharray={dashed ? `${BASELINE.relation.dash[0] * k} ${BASELINE.relation.dash[1] * k}` : undefined}
        stroke-linecap={dashed ? 'butt' : 'round'}
      />
      {g.head ? <path class="p-rel-head" d={`${polylinePath(g.head)}Z`} stroke-width={rough ? Math.max(1, w * 0.35) : 0} /> : null}
    </g>
  );
}

function RelLabel({ rel }: { rel: FigureRelation }) {
  const lr = rel.labelRect;
  if (!lr || (!rel.label && !rel.detail)) return null;
  return (
    <div
      class="p-rel-label"
      data-part="relation"
      data-align={lr.align === 'center' ? 'center' : 'left'}
      data-detail={rel.detail ? '1' : '0'}
      style={{ left: `${num(lr.x)}px`, top: `${num(lr.y)}px`, width: `${num(lr.w)}px` }}
    >
      <FitLine group>
        {rel.label ? (
          <b class="p-b p-rel-l">
            <R text={rel.label} />
          </b>
        ) : null}
        {rel.detail ? (
          <>
            {'\u3000'}
            <span class="p-rel-detail">
              <R text={rel.detail} />
            </span>
          </>
        ) : null}
      </FitLine>
    </div>
  );
}

function Place({ p }: { p: FigureBlock['places'][number] }) {
  const ctx = useContext(Ctx)!;
  const r = p.rect ?? { x: 0, y: 0, w: 0, h: 0 };
  const slotId = `place:${p.id}` as const;
  // sushi モード: この行の協力者の印は、行の札の中に大きめに出す（細い札の中で、名前の行が 1 行に収まるように）
  const sushi = ctx.names === 'sushi';
  const whoKeys = [
    ...new Set(
      arr(p.who)
        .flatMap((l) => parseRich(l))
        .filter((sp) => sp.kind === 'who' && sp.honor)
        .map((sp) => (sp as { key: ParticipantKey }).key),
    ),
  ];
  const asset = ctx.design.slots?.[slotId];
  const src = asset ? ctx.assets.src(asset) : null;
  return (
    <div class="p-place" data-part="place" data-place={p.id} style={{ left: `${num(r.x)}px`, top: `${num(r.y)}px`, width: `${num(r.w)}px`, height: `${num(r.h)}px` }}>
      <div class="p-place-name" data-fg="">
        {arr(p.name).map((l, i) => (
          <FitLine key={i} text={l} />
        ))}
      </div>
      {arr(p.sub).length ? (
        <div class="p-place-sub" data-fg="">
          {arr(p.sub).map((l, i) => (
            <FitLine key={i} text={l} />
          ))}
        </div>
      ) : null}
      {arr(p.who).length ? (
        <div class="p-place-who" data-fg="">
          {sushi && whoKeys.length ? (
            <span class="p-place-mk" aria-hidden="true">
              {whoKeys.map((k) => (
                <Marker key={k} k={k} />
              ))}
            </span>
          ) : null}
          <Ctx.Provider value={sushi ? { ...ctx, markersApart: true } : ctx}>
            {arr(p.who).map((l, i) => (
              <FitLine key={i} text={l} />
            ))}
          </Ctx.Provider>
        </div>
      ) : null}
      {asset ? (
        <div class="p-place-art" data-slot={slotId}>
          {src ? <Art assetId={asset} /> : null}
        </div>
      ) : null}
    </div>
  );
}

export function Figure({ block, grow }: { block: FigureBlock; grow?: number }) {
  const ctx = useContext(Ctx)!;
  const fw = num(block.size?.w, 0);
  const fh = num(block.size?.h, 0);
  const { scale, contentW } = figureScaleFor(block, ctx.widths.kekka ?? 0, ctx.theme, ctx.design.figure.maxScale, ctx.sides?.kekka);
  const off = Math.max(0, (contentW - fw * scale) / 2);
  const st = strokes(ctx.theme);
  const rough = ctx.theme.shape.stroke === 'rough';
  const box = blockBox(ctx, 'kekka', false, true);
  const pf = panelFrame(ctx, 'panel-kekka', true, false);
  const legend = block.legend;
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
      <Heading lines={arr(block.heading)} level={2} />
      <div class="p-fig-wrap" style={{ height: `${fh * scale}px` }}>
        <div
          class="p-fig"
          data-figscale={String(scale)}
          style={{ width: `${fw}px`, height: `${fh}px`, transform: `translate(${off}px, 0) scale(${scale})` }}
        >
          <svg class="p-fig-svg" width={fw} height={fh} viewBox={`0 0 ${fw} ${fh}`} aria-hidden={arr(block.relations).some((r) => r.alt) ? undefined : 'true'}>
            {arr(block.groups).map((g) => {
              const r = g.rect ?? { x: 0, y: 0, w: 0, h: 0 };
              return (
                <g key={g.id} class="p-group" data-part="card" transform={`translate(${num(r.x)} ${num(r.y)})`}>
                  <GroupFrame w={num(r.w)} h={num(r.h)} id={`group-${g.id}`} sw={st.group} rough={rough} />
                </g>
              );
            })}
            {arr(block.relations).map((rel) => (
              <Relation key={rel.id} rel={rel} />
            ))}
          </svg>
          {arr(block.heads).map((h, i) => (
            <div
              key={i}
              class="p-head"
              data-part="heading"
              style={{ left: `${num(h.rect?.x)}px`, top: `${num(h.rect?.y)}px`, width: `${num(h.rect?.w)}px`, height: `${num(h.rect?.h)}px` }}
            >
              <FitLine text={h.text} group />
            </div>
          ))}
          {arr(block.places).map((p) => (
            <Place key={p.id} p={p} />
          ))}
          {arr(block.cards).map((c) => (
            <Card key={c.id} c={c} />
          ))}
          {arr(block.groups).map((g) =>
            g.note ? (
              <div
                key={g.id}
                class="p-group-note"
                data-part="body"
                style={{ left: `${num(g.note.at?.[0])}px`, top: `${num(g.note.at?.[1])}px`, width: `${num(g.note.w)}px` }}
              >
                <FitLine text={g.note.text} group />
              </div>
            ) : null,
          )}
          {arr(block.relations).map((rel) => (
            <RelLabel key={rel.id} rel={rel} />
          ))}
          {legend ? (
            <div
              class="p-legend"
              data-part="body"
              style={{ left: `${num(legend.rect?.x)}px`, top: `${num(legend.rect?.y)}px`, width: `${num(legend.rect?.w)}px` }}
            >
              <div class="p-legend-in" data-fg="">
                {legend.title ? (
                  <FitLine cls="p-legend-title">
                    <b class="p-b">
                      <R text={legend.title} />
                    </b>
                  </FitLine>
                ) : null}
                {arr(legend.lines).map((l: Rich, i) => (
                  <FitLine key={i} text={l} />
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
      {block.caption ? (
        <p class="p-caption" data-part="body">
          <R text={block.caption} />
        </p>
      ) : null}
    </section>
  );
}

function GroupFrame({ w, h, id, sw, rough }: { w: number; h: number; id: string; sw: number; rough: boolean }) {
  const ctx = useContext(Ctx)!;
  const radius = Math.min(90, Math.round(ctx.theme.shape.radius * (BASELINE.group.radius / BASELINE.card.radius)));
  // Frame は <svg> を返すので、図の svg の中では入れ子の svg になる（座標はそのまま）
  return <Frame w={w} h={h} radius={radius} id={id} sw={sw} rough={rough} cls="p-group-frame" />;
}
