/**
 * 構図 basho（場所）: 内容包の四角（rect）どおりに置く。場所が左から右へならび、その下に帯・項目・ひとこと・注。
 * スキンが変えるのは、部品の形（base.css と shapes.tsx）だけ。
 */
import { cloneElement } from 'preact';
import type { VNode } from 'preact';
import { useContext } from 'preact/hooks';
import type { SceneCell, SceneKind, SceneNote, ScenePlace, SceneSay } from '../../../contracts/content.ts';
import { FitLine, R } from '../../Rich.tsx';
import { ArtSpot, Box, Lines, Look, No, SayLine, Tag, Voice, at, useZoneTagStyle } from '../parts.tsx';
import type { CompProps } from '../parts.tsx';
import { FlowBand, RoughBox, SayRule, StepArrow, Tail } from '../shapes.tsx';
import { tailX, tiltOf } from '../skin.ts';

/** 文を直す画面の欄のまとまりの名前（src/app/text/figure.ts）を、部品の根に付ける。包む要素を足さない（図の直下の子は position: absolute で置くため） */
const grouped = (g: string, v: VNode) => cloneElement(v as VNode<Record<string, unknown>>, { 'data-group': g });

function GBox({ g, ...props }: Parameters<typeof Box>[0] & { g: string }) {
  return grouped(g, Box(props));
}

function GTag({ g, ...props }: Parameters<typeof Tag>[0] & { g: string }) {
  return grouped(g, Tag(props));
}

function Place({ p }: { p: ScenePlace }) {
  return (
    <>
      <div class="p-sc-place" data-part="place" data-place={p.id} data-group="places" style={at(p.rect)}>
        <Lines cls="p-sc-pname" lines={p.name} />
        <Lines cls="p-sc-psub" lines={p.sub} />
      </div>
      {p.art ? <Art id={p.id} r={p.art} /> : null}
    </>
  );
}

function Art(props: Parameters<typeof ArtSpot>[0]) {
  return grouped('places', ArtSpot(props));
}

function Cell({ c, tip }: { c: SceneCell; tip: number }) {
  // 矢じりのすぐ先にある欄は、先から少し離して始める
  const near = c.rect.x < tip + 24 && c.rect.x + 200 > tip;
  return (
    <GBox g="flow" id={`cell-${c.place}`} r={c.rect} cls="p-sc-cell" part="relation" tone={c.headTone} style={near ? { paddingLeft: `${tip + 24 - c.rect.x}px`, paddingRight: '6px' } : undefined}>
      <Lines cls="p-sc-chead" lines={c.head} read />
      <Lines cls="p-sc-clines" lines={c.lines} read />
      <Voice v={c.voice} cls="p-sc-cvoice" />
    </GBox>
  );
}

function Kind({ k, tail }: { k: SceneKind; tail: number }) {
  const look = useContext(Look);
  const before = (
    <>
      {look.skin === 'fukidashi' ? <Tail x={tail} look={look} /> : null}
      {look.skin === 'fusen' ? (
        <>
          <i class="p-sc-pad" />
          {k.tone === 'accent' ? <RoughBox w={k.rect.w} h={k.rect.h} id={k.id} sw={5} /> : null}
          <i class="p-sc-tape" style={{ transform: `rotate(${tiltOf(`${k.id}-tape`, 1, 2.4)}deg)` }} />
        </>
      ) : null}
      <No n={k.no} />
    </>
  );
  return (
    <GBox g={`kinds/${k.id}`} id={k.id} r={k.rect} cls="p-sc-kind" part="card" tone={k.tone} before={before} style={look.skin === 'fusen' ? { transform: `rotate(${tiltOf(k.id, k.rect.w)}deg)` } : undefined}>
      <Lines cls="p-sc-kname" lines={k.name} read />
      <Voice v={k.voice} cls="p-sc-kvoice" />
      <Lines cls="p-sc-kthings" lines={k.things} read />
    </GBox>
  );
}

function Say({ s }: { s: SceneSay }) {
  const look = useContext(Look);
  return (
    <div class="p-sc-say" data-part="heading" data-group={`says/${s.id}`} data-form={s.form} data-tone={s.tone} style={at(s.rect)}>
      {s.form === 'bracket' ? <SayRule w={s.rect.w} look={look} id={s.id} /> : null}
      <div class="p-sc-slines" data-fg="" data-fit-set="p-sc-slines" data-minbody="small">
        {s.lines.map((l, i) => (
          <SayLine key={i} text={l} last={i === s.lines.length - 1} />
        ))}
      </div>
      <Voice v={s.voice} cls="p-sc-svoice" />
    </div>
  );
}

function Note({ n }: { n: SceneNote }) {
  const look = useContext(Look);
  return (
    <GBox g={`notes/${n.id}`} id={n.id} r={n.rect} cls="p-sc-note" part="card" before={look.skin === 'fusen' ? <RoughBox w={n.rect.w} h={n.rect.h} id={n.id} sw={3.5} dash="13 11" /> : undefined}>
      {n.tag ? <Tag text={n.tag} cls="p-sc-ntag" /> : null}
      <Lines cls="p-sc-nhead" lines={n.head} read />
      <Lines cls="p-sc-nlines" lines={n.lines} read />
      {n.voices.length ? (
        <div class="p-sc-nvoices">
          {n.voices.map((v, i) => (
            <Voice key={i} v={v} cls="p-sc-nvoice" />
          ))}
        </div>
      ) : null}
    </GBox>
  );
}

export function Basho({ block, look }: CompProps) {
  const { flow } = block;
  const bold = useZoneTagStyle();
  const tip = flow ? flow.rect.x + flow.rect.w : -Infinity;
  return (
    <>
      {block.zones.map((z) => (
        <div key={z.id} class="p-sc-zone" data-tone={z.tone} style={at(z.rect)}>
          {look.skin === 'fusen' ? <RoughBox w={z.rect.w} h={z.rect.h} id={z.id} sw={4.5} dash="22 15" radius={34} /> : null}
        </div>
      ))}
      {flow ? <FlowBand flow={flow} zones={block.zones} look={look} /> : null}
      {block.zones.map((z) => (z.label ? <GTag g="tags" key={z.id} text={z.label} cls="p-sc-ztag" style={{ left: `${z.rect.x}px`, top: `${z.rect.y}px`, ...bold }} /> : null))}
      {block.places.map((p) => (
        <Place key={p.id} p={p} />
      ))}
      {flow ? (
        <>
          {flow.label ? <GTag g="flow" text={flow.label} cls="p-sc-ftag" style={{ left: `${flow.rect.x}px`, top: `${flow.rect.y}px` }} /> : null}
          {flow.cells.map((c) => (
            <Cell key={c.place} c={c} tip={tip} />
          ))}
          {flow.steps.map((s, i) => (
            <div key={i} class="p-sc-step" data-part="relation" data-group="flow" style={{ left: `${s.at[0]}px`, top: `${s.at[1]}px` }}>
              <span class="p-sc-step-t">
                <R text={s.label} />
              </span>
              <StepArrow look={look} />
            </div>
          ))}
        </>
      ) : null}
      {block.labels.map((l) => (
        <GTag g="tags" key={l.id} text={l.text} cls="p-sc-label" style={{ left: `${l.at[0]}px`, top: `${l.at[1]}px` }} />
      ))}
      {block.kinds.map((k) => (
        <Kind key={k.id} k={k} tail={tailX(k.rect, block.labels)} />
      ))}
      {block.says.map((s) => (
        <Say key={s.id} s={s} />
      ))}
      {block.notes.map((n) => (
        <Note key={n.id} n={n} />
      ))}
      {block.caption ? (
        <div class="p-sc-caption" data-part="body" data-group="end">
          <FitLine text={block.caption} group />
        </div>
      ) : null}
    </>
  );
}
