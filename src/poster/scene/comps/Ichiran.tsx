/**
 * 構図 ichiran（番号つきの一覧）: 場所が行で、上から下へ流れる。枠を描かず、大きさ・位置・罫・余白で分ける。
 *
 * 横向きのポスター（ほぼ四角のカンバス）        縦向きのポスター（横に長いカンバス）
 *   場所 + 流れ │ 番号 言葉 │ ひとこと      場所 │ 流れ │ 番号 名前 言葉
 *   （ひとことは縦書き。①②③ の横に 1 本の線）     （ひとことは ①②③ の下・④ の下に 1 行ずつ）
 *
 * 内容包の四角（rect・art の位置）は使わない。行は「場所の順 × その場所の項目」から決まり、
 * 高さは grid が配る（あまれば項目の行がのび、足りなければ --cf で中身が縮む）。
 * data-group は、文を直す画面の欄のまとまりの名前（src/app/text/figure.ts の groupAt が返すものと同じ形）。
 */
import type { ComponentChildren } from 'preact';
import { useContext } from 'preact/hooks';
import type { PlaceId, SceneCell, SceneKind, SceneNote, ScenePlace, SceneSay, SceneVoice } from '../../../contracts/content.ts';
import type { FontId } from '../../../contracts/design.ts';
import { Ctx } from '../../ctx.ts';
import { FitLine, R } from '../../Rich.tsx';
import { ArtSpot, Lines, SayLine, Tag, Voice } from '../parts.tsx';
import type { CompProps } from '../parts.tsx';

/** 項目 1 つ = 1 行。場所の行のはじめと終わり（grid の線の番号）つき */
interface Row {
  place: ScenePlace;
  kinds: SceneKind[];
  from: number;
  to: number;
  accent: boolean;
}

/** grid の 1 行目は段の名前。場所ごとに、項目の数だけ行を取る（項目の無い場所は 1 行） */
function rowsOf(places: readonly ScenePlace[], kinds: readonly SceneKind[], extra: (accent: boolean, last: boolean) => number): Row[] {
  const parts = places.map((place) => {
    const own = kinds.filter((k) => k.place === place.id);
    return { place, kinds: own, accent: own.some((k) => k.tone === 'accent') };
  });
  let at = 2;
  return parts.map((p, i) => {
    const from = at;
    const to = from + Math.max(1, p.kinds.length);
    // 同じ側（3 つ・1 つ）の最後の場所のあとに、ひとことや注の行をあける
    at = to + extra(p.accent, parts[i + 1]?.accent !== p.accent);
    return { ...p, from, to };
  });
}

/** 縦書きのひとことの大きさの割合: 用意した長さ（④ は 8 字、①②③ は 13 字ほど）をこえる行があれば、そのぶん小さく。2 つは同じ大きさ */
function sayFit(says: readonly SceneSay[]): number {
  const room = (s: SceneSay) => (s.tone === 'accent' ? 8.2 : 13) / Math.max(1, ...s.lines.map((l) => [...l.replaceAll('**', '')].length));
  return Math.max(0.55, Math.min(1, ...says.map(room)));
}

/**
 * 数字 1〜9 の、墨の高さ（字の大きさを 1 としたとき、ベースラインから上・下。どの太さでも足りる値）。
 * 書体によって 0.72〜0.89 とちがうので、字の大きさでそろえると、番号の足が下の文字にかかる。墨の高さでそろえる。
 */
const DIGIT: Record<FontId, readonly [number, number]> = {
  'noto-sans': [0.75, 0.02], 'zen-kaku': [0.72, 0.02], 'zen-maru': [0.72, 0.02], 'biz-udp': [0.83, 0.07], 'mplus-rounded': [0.75, 0.02],
  shippori: [0.77, 0.02], 'zen-old-mincho': [0.75, 0.02], klee: [0.72, 0.04], yusei: [0.79, 0.02], dela: [0.75, 0.02],
  'kaisei-decol': [0.8, 0.08], mochiy: [0.83, 0.08], 'line-seed': [0.8, 0.07], 'ibm-plex': [0.75, 0.02], 'noto-serif': [0.74, 0.04],
  'kaisei-tokumin': [0.8, 0.08], 'zen-antique': [0.75, 0.02], 'shippori-antique': [0.75, 0.02], 'yuji-syuku': [0.69, 0.04], 'kiwi-maru': [0.77, 0.03],
  'hachi-maru': [0.75, 0.13], potta: [0.8, 0.07], rocknroll: [0.82, 0.04], reggae: [0.82, 0.04], wdxl: [0.72, 0.02],
  dotgothic: [0.83, 0.02], rampart: [0.8, 0.08],
};
/** 番号の墨の高さ（px）と、番号が行の中で取る高さ（上のあき 8・下の文字とのあき 12 を足したもの） */
const inkOf = (portrait: boolean, tall: number) => (portrait ? 172 + Math.round(40 * tall) : 196);
const NO_ROOM = 20;

/** 行の数から見つもる高さ（px。ichiran.css の行の高さと同じ値）。見つもりは、行の上下の余白（--i-row）と、縦向きの注の行を決めるためだけに使う */
const LH = { name: 54, things: 47, tag: 36, head: 48, line: 47, cellHead: 54, cellHeadAccent: 66, cellVoice: 52 };
const kindH = (k: SceneKind, portrait: boolean, ink: number) => {
  const text = k.name.length * LH.name + k.things.length * LH.things;
  return portrait ? Math.max(ink + NO_ROOM, text + 6, k.voice.lines.length * 72) : Math.max(ink + NO_ROOM, text + 14 + k.voice.lines.length * 81);
};
/** 場所の名前と説明の高さ（横向きの、流れの始まる所） */
const ptextH = (p: ScenePlace) => p.name.length * 60 + p.sub.length * 40;
const widest = (lines: readonly string[], px: number) => Math.max(0, ...lines.map((l) => [...l].length)) * px;
const cellH = (c: SceneCell | undefined) =>
  c ? (c.head?.length ?? 0) * (c.headTone === 'accent' ? LH.cellHeadAccent : LH.cellHead) + (c.lines?.length ?? 0) * LH.line + (c.voice?.lines.length ?? 0) * LH.cellVoice : 0;
const noteH = (n: SceneNote, tagApart: boolean) =>
  (n.tag && tagApart ? LH.tag : 0) + (n.head?.length ?? 1) * LH.head + (n.lines.length + n.voices.reduce((a, v) => a + v.lines.length, 0)) * LH.line;

const span = (from: number, to: number) => ({ gridRow: `${from} / ${to}` });

/** 中身が行の高さに入らないときは --cf で縮める（data-card と .p-card-in の約束） */
function Fit({ id, cls, part, tone, group, band, first, below, top, style, before, children }: { id: string; cls: string; part: string; tone?: string; group?: string; band?: boolean; first?: boolean; below?: boolean; top?: boolean; style?: Record<string, string>; before?: ComponentChildren; children: ComponentChildren }) {
  return (
    <div class={`p-sc-i-fit ${cls}`} data-card={id} data-fit-set={cls} data-part={part} data-tone={tone} data-group={group} data-band={band ? '' : undefined} data-first={first ? '' : undefined} data-below={below ? '' : undefined} data-top={top ? '' : undefined} style={style}>
      {before}
      <div class="p-card-in">{children}</div>
    </div>
  );
}

function Place({ row, art, to, below }: { row: Row; art: number; to: number; below: boolean }) {
  const { place: p } = row;
  return (
    <div class="p-sc-i-place" data-part="place" data-place={p.id} data-group="places" data-band={row.accent ? '' : undefined} data-top={row.from === 2 ? '' : undefined} data-below={below ? '' : undefined} style={span(row.from, to)}>
      <div class="p-sc-i-ptext">
        <Lines cls="p-sc-i-pname" lines={p.name} />
        <Lines cls="p-sc-i-psub" lines={p.sub} />
      </div>
      {p.art ? <ArtSpot id={p.id} r={{ x: 0, y: 0, w: art, h: art }} /> : null}
    </div>
  );
}

function Cell({ c, row, label, below }: { c: SceneCell; row: Row; label?: string; below: boolean }) {
  return (
    <Fit id={`cell-${c.place}`} cls="p-sc-i-cell" part="relation" tone={c.headTone} group="flow" band={row.accent} first={!!label} below={below} style={{ ...span(row.from, row.to), '--i-ptext': `${ptextH(row.place)}px` }}>
      {label ? <Tag text={label} cls="p-sc-i-ftag" /> : null}
      <Lines cls="p-sc-i-chead" lines={c.head} read />
      <Lines cls="p-sc-i-clines" lines={c.lines} read />
      <Voice v={c.voice} cls="p-sc-i-cvoice" />
    </Fit>
  );
}

function Kind({ k, at }: { k: SceneKind; at: number }) {
  return (
    <Fit
      id={k.id}
      cls="p-sc-i-kind"
      part="card"
      tone={k.tone}
      group={`kinds/${k.id}`}
      band={k.tone === 'accent'}
      top={at === 2}
      style={span(at, at + 1)}
      before={
        <div class="p-sc-i-no" data-fg="" data-fit-set="p-sc-i-no" data-fit-min={0.5}>
          <FitLine>{k.no}</FitLine>
        </div>
      }
    >
      <Lines cls="p-sc-i-kname" lines={k.name} read />
      <Voice v={k.voice} cls="p-sc-i-kvoice" />
      <Lines cls="p-sc-i-kthings" lines={k.things} read />
    </Fit>
  );
}

function Say({ s, from, to, label }: { s: SceneSay; from: number; to: number; label?: string }) {
  return (
    <Fit id={s.id} cls="p-sc-i-say" part="heading" tone={s.tone} group={`says/${s.id}`} style={span(from, to)}>
      {label ? (
        <div class="p-sc-i-stag" data-group="tags">
          <Tag text={label} cls="p-sc-i-label" />
        </div>
      ) : null}
      <div class="p-sc-i-slines" data-fg="" data-fit-set="p-sc-i-slines" data-minbody="small">
        {s.lines.map((l, i) => (
          <SayLine key={i} text={l} last={i === s.lines.length - 1} />
        ))}
      </div>
      <Voice v={s.voice} cls="p-sc-i-svoice" />
    </Fit>
  );
}

function Voices({ list }: { list: readonly SceneVoice[] }) {
  return list.length ? (
    <div class="p-sc-i-nvoices">
      {list.map((v, i) => (
        <Voice key={i} v={v} cls="p-sc-i-nvoice" />
      ))}
    </div>
  ) : null;
}

function Note({ n, inBand, style }: { n: SceneNote; inBand: boolean; style: Record<string, string> }) {
  return (
    <Fit id={n.id} cls={inBand ? 'p-sc-i-note p-sc-i-note-in' : 'p-sc-i-note'} part="card" group={`notes/${n.id}`} style={style}>
      <div class="p-sc-i-ntop">
        {n.tag ? <Tag text={n.tag} cls="p-sc-i-ntag" /> : null}
        <Lines cls="p-sc-i-nhead" lines={n.head} read />
      </div>
      <Lines cls="p-sc-i-nlines" lines={n.lines} read />
      <Voices list={n.voices} />
    </Fit>
  );
}

/** 場所の境目: 動きの名前と、次の場所へ下りる細い矢印（罫の手前で止める。罫と区画の線に重ねると、矢の先が見えない） */
function Step({ label, at, len }: { label: string; at: number; len: number }) {
  return (
    <div class="p-sc-i-step" data-part="relation" data-group="flow" style={span(at - 1, at)}>
      <span>
        <R text={label} />
      </span>
      <svg class="p-sc-i-down" width="30" height={len} viewBox={`0 0 30 ${len}`} aria-hidden="true">
        <path d={`M15 0V${len - 4}M3 ${len - 18}L15 ${len - 3}L27 ${len - 18}`} />
      </svg>
    </div>
  );
}

export function Ichiran({ block, h, portrait }: CompProps) {
  const { flow, places, kinds, says, notes, zones, labels } = block;
  const inBand = (id: PlaceId | undefined) => !!id && kinds.some((k) => k.place === id && k.tone === 'accent');
  const accentSay = says.filter((s) => s.tone === 'accent');
  const plainSay = says.filter((s) => s.tone !== 'accent');
  const bandNotes = notes.filter((n) => inBand(n.place));
  const footNotes = notes.filter((n) => !inBand(n.place));
  // 縦向き: ①②③ の下に、ひとことの行を 1 つ。④ の下に、注とひとことの行を 1 つ。横向き: ④ の下に、注の行を 1 つ
  const rows = rowsOf(places, kinds, (accent, last) => (last && (accent ? bandNotes.length + (portrait ? accentSay.length : 0) : portrait ? plainSay.length : 0) ? 1 : 0));
  const band = rows.filter((r) => r.accent);
  const plain = rows.filter((r) => !r.accent);
  const start = (rs: Row[]) => Math.min(...rs.map((r) => r.from));
  const end = (rs: Row[]) => Math.max(...rs.map((r) => r.to));
  const tail = end(rows) + (band.length && (bandNotes.length || (portrait && accentSay.length)) ? 1 : 0);
  const bandEnd = band.length ? (end(band) === end(rows) ? tail : end(band)) : 0;
  const plainEnd = plain.length ? end(plain) : 0;
  const cellOf = (r: Row) => flow?.cells.find((c) => c.place === r.place.id);
  // 区画の最後の場所は、注とひとことの行までを使う
  const toOf = (r: Row) => (r.accent && r.to === end(band) ? bandEnd : r.to);
  const zone = zones.find((z) => z.tone === 'accent') ?? zones[0];
  // カンバスが高いときは、番号と言葉と絵も大きくする（0 = 低い、1 = 高い）
  const tall = portrait ? Math.min(1, Math.max(0, (h - 1560) / 440)) : 0;
  const ink = inkOf(portrait, tall);
  const [up, down] = DIGIT[useContext(Ctx)!.theme.fonts.title] ?? [0.83, 0.13];
  // 絵: 高さのある行では名前の下に、項目 1 つぶんの低い行では名前の右に（縦向きでは、どれも列の右はしにそろえ、同じ大きさにする）
  const isBelow = (r: Row) => r.accent || r.kinds.length > 1;
  const artTate = 188 + Math.round(Math.min(36, Math.max(0, h - 1540) * 0.225));
  // 名前の右に置くときは、名前と説明の幅をあけた残り
  const besideTate = (p: ScenePlace) => Math.min(artTate, Math.max(90, 380 - Math.max(widest(p.name, 50), widest(p.sub, 30))));
  const artOf = (r: Row) => (portrait ? (isBelow(r) ? artTate : besideTate(r.place)) : isBelow(r) ? (r.accent ? 248 : 350) : 200);
  // 縦向き: 区画の注は、流れの下に続けて足もとにそろえる。ひとことの行は、注が流れに重ならない高さまで
  const bandCell = band.length ? cellOf(band[band.length - 1]!) : undefined;
  const bandKindH = Math.max(0, ...(band[band.length - 1]?.kinds ?? []).map((k) => kindH(k, true, ink)));
  const noteTop = (pad: number) => pad + cellH(bandCell) + 18 + Math.max(0, ...bandNotes.map((n) => noteH(n, true))) + 18 - (bandKindH + pad * 2 + 3);
  const plainLines = Math.max(1, ...plainSay.map((s) => s.lines.length));
  // ①②③ のひとことは 72px。行がふえたら（1 行に並べて入らないので）、行の数で小さく
  const plainSize = portrait ? (plainLines > 1 ? 54 : 72) : 0;
  const sayRow = (n: number, size: number, voice: number) => n * size * 1.22 + voice * LH.line;
  const says1 = portrait ? Math.max(0, ...plainSay.map((s) => 34 + sayRow(s.lines.length, plainSize, s.voice?.lines.length ?? 0) + 20)) : 0;
  const says2 = portrait ? Math.max(0, ...accentSay.map((s) => sayRow(s.lines.length, 98, s.voice?.lines.length ?? 0) + 28)) : 0;
  // 行の上下の余白: 文が 1 行ふえても、文字を縮める前に、まず余白がゆずる
  const pad = (() => {
    const max = portrait ? 18 : 20;
    for (let v = max; v > 7; v -= 1) {
      const kindsH = rows.reduce((a, r, i) => {
        const own = r.kinds.reduce((b, k) => b + Math.max(kindH(k, portrait, ink), portrait && !isBelow(r) && r.place.art ? artOf(r) : 0) + v * 2 + 3, 0);
        const side = portrait ? 0 : i === 0 && !isBelow(r) ? 166 + LH.tag + cellH(cellOf(r)) + v * 2 : 0;
        return a + Math.max(own, side);
      }, 0);
      const bandRow = portrait ? Math.max(says2, noteTop(v)) : Math.max(0, ...bandNotes.map((n) => noteH(n, false) + 28));
      const foot = footNotes.length ? 16 + Math.max(...footNotes.map((n) => Math.max(1, n.head?.length ?? 1) * LH.head + (n.lines.length - 1 + Math.max(0, ...n.voices.map((q) => q.lines.length))) * LH.line)) : 0;
      if (48 + kindsH + says1 + bandRow + foot + 46 + 8 <= h) return v;
    }
    return 7;
  })();
  // 項目の行は、あまった高さを分けあう（auto）。ほかの行は、中身の高さのまま
  const flexible = new Set(rows.flatMap((r) => Array.from({ length: r.to - r.from }, (_, i) => r.from + i)));
  const tracks = Array.from({ length: tail - 1 }, (_, i) => (flexible.has(i + 1) ? 'minmax(0, auto)' : portrait && band.length && i + 1 === bandEnd - 1 ? `minmax(${Math.max(0, Math.round(noteTop(pad)))}px, max-content)` : 'max-content')).join(' ');
  return (
    <div class="p-sc-i" data-o={portrait ? 'tate' : 'yoko'} style={{ gridTemplateRows: `${tracks} max-content max-content`, '--i-tall': String(tall), '--i-ink': `${ink}px`, '--i-ink-em': String(Math.round((up + down) * 1000) / 1000), '--i-ink-up': String(Math.round((up / (up + down)) * 1000) / 1000), '--i-row': `${pad}px`, ...(portrait ? { '--i-say1': `${plainSize}px` } : { '--i-sayfit': String(Math.round(sayFit(says) * 1000) / 1000) }) }}>
      {band.length ? (
        <div class="p-sc-i-band" style={span(start(band), bandEnd)} />
      ) : null}
      {labels.map((l, i) => (i !== 1 || !portrait || !plainSay.length ? (
        <div key={l.id} class={i ? 'p-sc-i-head p-sc-i-head-s' : 'p-sc-i-head'} data-group="tags">
          <Tag text={l.text} cls="p-sc-i-label" />
        </div>
      ) : null))}
      {rows.map((r) => (
        <Place key={r.place.id} row={r} art={artOf(r)} to={toOf(r)} below={isBelow(r)} />
      ))}
      {rows.map((r, i) => {
        const c = cellOf(r);
        return c ? <Cell key={`c-${r.place.id}`} c={c} row={r} below={isBelow(r)} label={i === 0 ? flow?.label : undefined} /> : null;
      })}
      {/* 札は、場所の文字より手前に（押したとき、札が選ばれるように） */}
      {band.length && zone?.label ? (
        <div class="p-sc-i-zone" data-group="tags" style={span(start(band), start(band) + 1)}>
          <Tag text={zone.label} cls="p-sc-i-ztag" />
        </div>
      ) : null}
      {flow?.steps.map((s, i) => (rows[i + 1] ? <Step key={`s-${i}`} label={s.label} at={rows[i + 1].from} len={portrait ? 68 : 118} /> : null))}
      {rows.flatMap((r) => r.kinds.map((k, i) => <Kind key={k.id} k={k} at={r.from + i} />))}
      {plain.length ? <i class="p-sc-i-brace" style={span(start(plain), portrait && plainSay.length ? plainEnd + 1 : plainEnd)} /> : null}
      {plainSay.map((s, i) => (
        <Say key={s.id} s={s} label={portrait && i === 0 ? labels[1]?.text : undefined} from={portrait ? plainEnd : start(plain)} to={portrait ? plainEnd + 1 : plainEnd} />
      ))}
      {accentSay.map((s) => (
        <Say key={s.id} s={s} from={portrait ? bandEnd - 1 : start(band)} to={bandEnd} />
      ))}
      {bandNotes.map((n) => (
        <Note key={n.id} n={n} inBand style={span(portrait ? end(band) - 1 : bandEnd - 1, bandEnd)} />
      ))}
      <div class="p-sc-i-foot" style={span(tail, tail + 1)}>
        {footNotes.map((n) => (
          <Note key={n.id} n={n} inBand={false} style={{}} />
        ))}
      </div>
      {block.caption ? (
        <div class="p-sc-i-caption" data-part="body" data-group="end" style={span(tail + 1, tail + 2)}>
          <FitLine text={block.caption} group />
        </div>
      ) : null}
    </div>
  );
}
