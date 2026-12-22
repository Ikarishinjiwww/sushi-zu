/**
 * 内容包（ContentPack）の検査。描く側（src/poster）がさわる場所は、ぜんぶ型と範囲を確かめる。
 * 通ったら、知っている欄だけを写した新しいもの（pack）を返す。知らない欄は落とす。
 * 通らなければ、やさしい日本語の 1 文（どこがおかしいかの場所つき）を返す。例外は投げない。
 */
import { BLOCK_IDS } from '../contracts/content.ts';
import { FIGURE_SCALE, TYPE_SCALE } from '../contracts/design.ts';
import type { LayoutNode, Orientation } from '../contracts/design.ts';
import type {
  Block,
  BlockId,
  ContentPack,
  FigureBlock,
  FigureCard,
  FigureGroup,
  FigureHead,
  FigurePlace,
  FigureRelation,
  OrientationOverride,
  ParticipantKey,
  PlaceId,
  Pt2,
  Rect,
  SceneCell,
  SceneFigureBlock,
  SceneFlow,
  SceneKind,
  SceneNote,
  ScenePlace,
  SceneSay,
  SceneVoice,
  SceneZone,
  TextBlock,
  TextBlockId,
  TextItem,
  TitleBlock,
  TitleVariant,
  TitleVariantId,
} from '../contracts/content.ts';

export type ValidateResult = { ok: true; pack: ContentPack } | { ok: false; reason: string };

/** 文字列 1 つの長さの上限 */
export const PACK_STRING_MAX = 2000;
/**
 * 内容包ぜんたいの大きさの上限（UTF-8 のバイト）。
 * 向きごとの差しかえ（byOrientation）で、図や文章が 2 つぶん入るので 1.5MB（ふつうの内容包は 25KB、2 つぶんでも 60KB ほど）。
 * 配るときの封（src/store/seal.ts）は、開いたあと 2MB までを受けるので、その内側。
 */
export const PACK_BYTES_MAX = 1_500_000;
const ARRAY_MAX = 400;

class Bad extends Error {}

function bad(path: string, what: string): never {
  throw new Bad(`文章ファイルの形式が正しくありません（${path || '全体'}${what}）`);
}

type Obj = Record<string, unknown>;

function obj(v: unknown, path: string): Obj {
  if (!v || typeof v !== 'object' || Array.isArray(v)) bad(path, 'がオブジェクト（{ }）になっていません');
  return v as Obj;
}

function arr(v: unknown, path: string, min = 0, max = ARRAY_MAX): unknown[] {
  if (!Array.isArray(v)) bad(path, 'が配列（[ ]）になっていません');
  if (v.length < min) bad(path, `に${min}個以上必要です`);
  if (v.length > max) bad(path, `が多すぎます（${max}個まで）`);
  return v;
}

function str(v: unknown, path: string, opts: { min?: number; max?: number } = {}): string {
  if (typeof v !== 'string') bad(path, 'が文字列になっていません');
  const max = opts.max ?? PACK_STRING_MAX;
  if (v.length > max) bad(path, `が長すぎます（${max}文字まで）`);
  if (v.length < (opts.min ?? 0)) bad(path, 'が空です');
  return v;
}

function optStr(o: Obj, key: string, path: string, max?: number): string | undefined {
  return o[key] === undefined ? undefined : str(o[key], `${path}.${key}`, { max });
}

function strs(v: unknown, path: string, min = 0, max = ARRAY_MAX): string[] {
  return arr(v, path, min, max).map((x, i) => str(x, `${path}[${i}]`));
}

function num(v: unknown, path: string, lo = -Infinity, hi = Infinity): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) bad(path, 'が数値になっていません');
  if (v < lo || v > hi) bad(path, `が範囲（${lo}〜${hi}）の外です`);
  return v;
}

function bool(v: unknown, path: string): boolean {
  if (typeof v !== 'boolean') bad(path, 'が true / false になっていません');
  return v;
}

function oneOf<T extends string | number>(v: unknown, list: readonly T[], path: string): T {
  if (!(list as readonly unknown[]).includes(v)) bad(path, `が ${list.join(' / ')} のどれでもありません`);
  return v as T;
}

const COORD_MAX = 100_000;

function rect(v: unknown, path: string): Rect {
  const o = obj(v, path);
  return {
    x: num(o.x, `${path}.x`, 0, COORD_MAX),
    y: num(o.y, `${path}.y`, 0, COORD_MAX),
    w: num(o.w, `${path}.w`, 0, COORD_MAX),
    h: num(o.h, `${path}.h`, 0, COORD_MAX),
  };
}

function pt(v: unknown, path: string): Pt2 {
  const a = arr(v, path, 2, 2);
  return [num(a[0], `${path}[0]`, -COORD_MAX, COORD_MAX), num(a[1], `${path}[1]`, -COORD_MAX, COORD_MAX)];
}

const PKEYS: ParticipantKey[] = ['A', 'B', 'C'];
const TITLE_IDS: TitleVariantId[] = ['toi', 'ketsuron', 'katari', 'jibun'];
const PLACE_IDS: PlaceId[] = ['self', 'screen', 'beyond'];

function titleVariant(v: unknown, path: string): TitleVariant {
  const o = obj(v, path);
  return {
    id: oneOf(o.id, TITLE_IDS, `${path}.id`),
    label: str(o.label, `${path}.label`, { min: 1, max: 40 }),
    h1: strs(o.h1, `${path}.h1`, 1, 8),
    h1Scale: num(o.h1Scale, `${path}.h1Scale`, 0.3, 3),
    sub: str(o.sub, `${path}.sub`),
    lead: strs(o.lead, `${path}.lead`, 0, 12),
  };
}

function titleBlock(v: unknown, path: string): TitleBlock {
  const o = obj(v, path);
  if (o.kind !== 'title') bad(`${path}.kind`, 'が title になっていません');
  if (o.id !== 'title') bad(`${path}.id`, 'が title になっていません');
  const variants = arr(o.variants, `${path}.variants`, 1, TITLE_IDS.length).map((x, i) => titleVariant(x, `${path}.variants[${i}]`));
  const ids = new Set(variants.map((x) => x.id));
  if (ids.size !== variants.length) bad(`${path}.variants`, 'の id が重複しています');
  return { kind: 'title', id: 'title', variants, identity: strs(o.identity, `${path}.identity`, 0, 12) };
}

function labelText(v: unknown, path: string): { label: string; text: string } {
  const o = obj(v, path);
  return { label: str(o.label, `${path}.label`), text: str(o.text, `${path}.text`) };
}

function textItem(v: unknown, path: string): TextItem {
  const o = obj(v, path);
  switch (o.t) {
    case 'p':
      return { t: 'p', text: str(o.text, `${path}.text`) };
    case 'small':
      return { t: 'small', text: str(o.text, `${path}.text`) };
    case 'lines':
      return { t: 'lines', lines: strs(o.lines, `${path}.lines`) };
    case 'rows': {
      const rows = arr(o.rows, `${path}.rows`).map((r, i) => {
        const ro = obj(r, `${path}.rows[${i}]`);
        return { key: str(ro.key, `${path}.rows[${i}].key`), text: str(ro.text, `${path}.rows[${i}].text`) };
      });
      const caption = optStr(o, 'caption', path);
      return caption === undefined ? { t: 'rows', rows } : { t: 'rows', caption, rows };
    }
    case 'pair':
      return { t: 'pair', a: labelText(o.a, `${path}.a`), b: labelText(o.b, `${path}.b`) };
    case 'cols':
      return {
        t: 'cols',
        cols: arr(o.cols, `${path}.cols`, 1, 12).map((c, i) => {
          const co = obj(c, `${path}.cols[${i}]`);
          return { label: str(co.label, `${path}.cols[${i}].label`), lines: strs(co.lines, `${path}.cols[${i}].lines`) };
        }),
      };
    case 'boxes': {
      const labels = strs(o.labels, `${path}.labels`, 1, 12);
      const note = optStr(o, 'note', path);
      return note === undefined ? { t: 'boxes', labels } : { t: 'boxes', labels, note };
    }
    case 'refs':
      return { t: 'refs', cols: arr(o.cols, `${path}.cols`, 0, 12).map((c, i) => strs(c, `${path}.cols[${i}]`)) };
    default:
      return bad(`${path}.t`, `の種類「${String(o.t).slice(0, 20)}」は使えません`);
  }
}

function textBlock(v: unknown, id: TextBlockId, path: string): TextBlock {
  const o = obj(v, path);
  if (o.kind !== 'text') bad(`${path}.kind`, 'が text になっていません');
  if (o.id !== id) bad(`${path}.id`, `が ${id} になっていません`);
  const b: TextBlock = {
    kind: 'text',
    id,
    label: str(o.label, `${path}.label`, { max: 80 }),
    heading: strs(o.heading, `${path}.heading`, 0, 8),
    headingLevel: oneOf(o.headingLevel, [2, 3, 4] as const, `${path}.headingLevel`),
    items: arr(o.items, `${path}.items`, 0, 60).map((x, i) => textItem(x, `${path}.items[${i}]`)),
  };
  const no = optStr(o, 'no', path, 8);
  if (no !== undefined) b.no = no;
  if (o.optional !== undefined) b.optional = bool(o.optional, `${path}.optional`);
  return b;
}

/** 場面の図の 1 行の長さの上限（直しの 1 行の上限 TEXT_MAX と同じ） */
const SCENE_LINE_MAX = 400;
/** 場面の図の 1 つの欄の行の上限（直しの行の上限 TEXT_LINES_MAX と同じ） */
const SCENE_LINES_MAX = 8;

/** 場面の図（form: 'scene'）。四角と点は、どれも size の内側にあること */
function sceneBlock(o: Obj, path: string): SceneFigureBlock {
  const so = obj(o.size, `${path}.size`);
  const size = { w: num(so.w, `${path}.size.w`, 1, COORD_MAX), h: num(so.h, `${path}.size.h`, 1, COORD_MAX) };
  const line = (x: unknown, p: string) => str(x, p, { max: SCENE_LINE_MAX });
  const lines = (x: unknown, p: string, min = 0) => arr(x, p, min, SCENE_LINES_MAX).map((s, i) => line(s, `${p}[${i}]`));
  const inRect = (x: unknown, p: string): Rect => {
    const r = rect(x, p);
    if (r.w <= 0 || r.h <= 0) bad(p, 'の幅か高さが 0 です');
    if (r.x + r.w > size.w || r.y + r.h > size.h) bad(p, 'が図の大きさ（size）からはみ出しています');
    return r;
  };
  const inPt = (x: unknown, p: string): Pt2 => {
    const q = pt(x, p);
    if (q[0] < 0 || q[1] < 0 || q[0] > size.w || q[1] > size.h) bad(p, 'が図の大きさ（size）からはみ出しています');
    return q;
  };
  const voice = (x: unknown, p: string): SceneVoice => {
    const vo = obj(x, p);
    return { lines: lines(vo.lines, `${p}.lines`, 1), by: oneOf(vo.by, PKEYS, `${p}.by`) };
  };
  const TONES = ['plain', 'accent'] as const;

  const placeSeen = new Set<string>();
  const places: ScenePlace[] = arr(o.places, `${path}.places`, 0, 3).map((x, i) => {
    const p = `${path}.places[${i}]`;
    const po = obj(x, p);
    const id = oneOf(po.id, PLACE_IDS, `${p}.id`);
    if (placeSeen.has(id)) bad(`${p}.id`, 'が重複しています');
    placeSeen.add(id);
    const out: ScenePlace = { id, name: lines(po.name, `${p}.name`), sub: lines(po.sub, `${p}.sub`), rect: inRect(po.rect, `${p}.rect`) };
    if (po.art !== undefined) out.art = inRect(po.art, `${p}.art`);
    return out;
  });

  let flow: SceneFlow | undefined;
  if (o.flow !== undefined) {
    const p = `${path}.flow`;
    const fo = obj(o.flow, p);
    const cellSeen = new Set<string>();
    flow = {
      rect: inRect(fo.rect, `${p}.rect`),
      dir: oneOf(fo.dir, ['right'] as const, `${p}.dir`),
      cells: arr(fo.cells, `${p}.cells`, 0, 3).map((x, i) => {
        const q = `${p}.cells[${i}]`;
        const co = obj(x, q);
        const place = oneOf(co.place, PLACE_IDS, `${q}.place`);
        if (cellSeen.has(place)) bad(`${q}.place`, 'が重複しています');
        cellSeen.add(place);
        const c: SceneCell = { place, rect: inRect(co.rect, `${q}.rect`) };
        if (co.head !== undefined) c.head = lines(co.head, `${q}.head`);
        if (co.headTone !== undefined) c.headTone = oneOf(co.headTone, TONES, `${q}.headTone`);
        if (co.lines !== undefined) c.lines = lines(co.lines, `${q}.lines`);
        if (co.voice !== undefined) c.voice = voice(co.voice, `${q}.voice`);
        return c;
      }),
      steps: arr(fo.steps, `${p}.steps`, 0, 4).map((x, i) => {
        const q = `${p}.steps[${i}]`;
        const to = obj(x, q);
        return { at: inPt(to.at, `${q}.at`), label: line(to.label, `${q}.label`) };
      }),
    };
    if (fo.label !== undefined) flow.label = line(fo.label, `${p}.label`);
  }

  /** id つきの部品の配列（id は配列の中で重ならない） */
  const list = <T,>(key: string, max: number, make: (po: Obj, p: string, id: string) => T): T[] => {
    const seen = new Set<string>();
    return arr(o[key], `${path}.${key}`, 0, max).map((x, i) => {
      const p = `${path}.${key}[${i}]`;
      const po = obj(x, p);
      const id = str(po.id, `${p}.id`, { min: 1, max: 40 });
      if (seen.has(id)) bad(`${p}.id`, 'が重複しています');
      seen.add(id);
      return make(po, p, id);
    });
  };

  const fig: SceneFigureBlock = {
    kind: 'figure',
    id: 'kekka',
    form: 'scene',
    label: str(o.label, `${path}.label`, { max: 80 }),
    heading: strs(o.heading, `${path}.heading`, 0, 8),
    size,
    places,
    zones: list<SceneZone>('zones', 4, (po, p, id) => {
      const z: SceneZone = { id, rect: inRect(po.rect, `${p}.rect`), tone: oneOf(po.tone, ['accent', 'soft'] as const, `${p}.tone`) };
      if (po.label !== undefined) z.label = line(po.label, `${p}.label`);
      return z;
    }),
    labels: list('labels', 8, (po, p, id) => ({ id, at: inPt(po.at, `${p}.at`), text: line(po.text, `${p}.text`) })),
    kinds: list<SceneKind>('kinds', 9, (po, p, id) => ({
      id,
      no: str(po.no, `${p}.no`, { min: 1, max: 3 }),
      place: oneOf(po.place, PLACE_IDS, `${p}.place`),
      rect: inRect(po.rect, `${p}.rect`),
      name: lines(po.name, `${p}.name`),
      voice: voice(po.voice, `${p}.voice`),
      things: lines(po.things, `${p}.things`),
      tone: oneOf(po.tone, TONES, `${p}.tone`),
    })),
    says: list<SceneSay>('says', 6, (po, p, id) => {
      const s: SceneSay = {
        id,
        rect: inRect(po.rect, `${p}.rect`),
        lines: lines(po.lines, `${p}.lines`),
        tone: oneOf(po.tone, TONES, `${p}.tone`),
        form: oneOf(po.form, ['block', 'bracket'] as const, `${p}.form`),
      };
      if (po.voice !== undefined) s.voice = voice(po.voice, `${p}.voice`);
      return s;
    }),
    notes: list<SceneNote>('notes', 8, (po, p, id) => {
      const n: SceneNote = {
        id,
        rect: inRect(po.rect, `${p}.rect`),
        lines: lines(po.lines, `${p}.lines`),
        voices: arr(po.voices, `${p}.voices`, 0, 2).map((v, i) => voice(v, `${p}.voices[${i}]`)),
      };
      if (po.place !== undefined) n.place = oneOf(po.place, PLACE_IDS, `${p}.place`);
      if (po.tag !== undefined) n.tag = line(po.tag, `${p}.tag`);
      if (po.head !== undefined) n.head = lines(po.head, `${p}.head`);
      return n;
    }),
    caption: line(o.caption, `${path}.caption`),
  };
  if (flow) fig.flow = flow;
  const no = optStr(o, 'no', path, 8);
  if (no !== undefined) fig.no = no;
  return fig;
}

function figureBlock(v: unknown, path: string): FigureBlock | SceneFigureBlock {
  const o = obj(v, path);
  if (o.kind !== 'figure') bad(`${path}.kind`, 'が figure になっていません');
  if (o.id !== 'kekka') bad(`${path}.id`, 'が kekka になっていません');
  // 形（form）で見分ける。無ければ今までの図
  if (o.form !== undefined) {
    oneOf(o.form, ['scene'] as const, `${path}.form`);
    return sceneBlock(o, path);
  }
  const so = obj(o.size, `${path}.size`);
  const size = { w: num(so.w, `${path}.size.w`, 1, COORD_MAX), h: num(so.h, `${path}.size.h`, 1, COORD_MAX) };

  const heads: FigureHead[] = arr(o.heads, `${path}.heads`, 0, 20).map((x, i) => {
    const p = `${path}.heads[${i}]`;
    const ho = obj(x, p);
    return { text: str(ho.text, `${p}.text`), rect: rect(ho.rect, `${p}.rect`) };
  });

  const placeSeen = new Set<string>();
  const places: FigurePlace[] = arr(o.places, `${path}.places`, 0, 3).map((x, i) => {
    const p = `${path}.places[${i}]`;
    const po = obj(x, p);
    const id = oneOf(po.id, PLACE_IDS, `${p}.id`);
    if (placeSeen.has(id)) bad(`${p}.id`, 'が重複しています');
    placeSeen.add(id);
    return { id, name: strs(po.name, `${p}.name`, 0, 6), sub: strs(po.sub, `${p}.sub`, 0, 6), who: strs(po.who, `${p}.who`, 0, 6), rect: rect(po.rect, `${p}.rect`) };
  });

  const cardSeen = new Set<string>();
  const cards: FigureCard[] = arr(o.cards, `${path}.cards`, 0, 60).map((x, i) => {
    const p = `${path}.cards[${i}]`;
    const co = obj(x, p);
    const id = str(co.id, `${p}.id`, { min: 1, max: 40 });
    if (cardSeen.has(id)) bad(`${p}.id`, `「${id}」が重複しています`);
    cardSeen.add(id);
    const vo = obj(co.voice, `${p}.voice`);
    const card: FigureCard = {
      id,
      place: oneOf(co.place, PLACE_IDS, `${p}.place`),
      rect: rect(co.rect, `${p}.rect`),
      name: strs(co.name, `${p}.name`, 0, 6),
      things: strs(co.things, `${p}.things`, 0, 20),
      voice: { lines: strs(vo.lines, `${p}.voice.lines`, 0, 12), by: oneOf(vo.by, PKEYS, `${p}.voice.by`) },
      emphasis: oneOf(co.emphasis, ['normal', 'strong', 'dashed'] as const, `${p}.emphasis`),
    };
    const tag = optStr(co, 'tag', p, 200);
    if (tag !== undefined) card.tag = tag;
    const pre = optStr(co, 'pre', p, 200);
    if (pre !== undefined) card.pre = pre;
    if (co.counts !== undefined) {
      const cn = obj(co.counts, `${p}.counts`);
      const counts: Partial<Record<ParticipantKey, number>> = {};
      for (const k of Object.keys(cn)) {
        const key = oneOf(k, PKEYS, `${p}.counts のキー`);
        const n = num(cn[k], `${p}.counts.${k}`, 0, 9999);
        if (!Number.isInteger(n)) bad(`${p}.counts.${k}`, 'が整数になっていません');
        counts[key] = n;
      }
      card.counts = counts;
    }
    return card;
  });

  const relSeen = new Set<string>();
  const relations: FigureRelation[] = arr(o.relations, `${path}.relations`, 0, 80).map((x, i) => {
    const p = `${path}.relations[${i}]`;
    const ro = obj(x, p);
    const id = str(ro.id, `${p}.id`, { min: 1, max: 40 });
    if (relSeen.has(id)) bad(`${p}.id`, `「${id}」が重複しています`);
    relSeen.add(id);
    const from = str(ro.from, `${p}.from`, { min: 1, max: 40 });
    const to = str(ro.to, `${p}.to`, { min: 1, max: 40 });
    if (!cardSeen.has(from)) bad(`${p}.from`, `のカード「${from}」がありません`);
    if (!cardSeen.has(to)) bad(`${p}.to`, `のカード「${to}」がありません`);
    const lo = obj(ro.labelRect, `${p}.labelRect`);
    const rel: FigureRelation = {
      id,
      from,
      to,
      points: arr(ro.points, `${p}.points`, 1, 40).map((q, j) => pt(q, `${p}.points[${j}]`)),
      label: str(ro.label, `${p}.label`),
      labelRect: {
        x: num(lo.x, `${p}.labelRect.x`, -COORD_MAX, COORD_MAX),
        y: num(lo.y, `${p}.labelRect.y`, -COORD_MAX, COORD_MAX),
        w: num(lo.w, `${p}.labelRect.w`, 0, COORD_MAX),
        align: oneOf(lo.align, ['left', 'center'] as const, `${p}.labelRect.align`),
      },
      line: oneOf(ro.line, ['solid', 'dashed'] as const, `${p}.line`),
      arrow: bool(ro.arrow, `${p}.arrow`),
    };
    const detail = optStr(ro, 'detail', p);
    if (detail !== undefined) rel.detail = detail;
    if (ro.strong !== undefined) rel.strong = bool(ro.strong, `${p}.strong`);
    const alt = optStr(ro, 'alt', p);
    if (alt !== undefined) rel.alt = alt;
    return rel;
  });

  const groups: FigureGroup[] = arr(o.groups, `${path}.groups`, 0, 20).map((x, i) => {
    const p = `${path}.groups[${i}]`;
    const go = obj(x, p);
    const g: FigureGroup = { id: str(go.id, `${p}.id`, { min: 1, max: 40 }), rect: rect(go.rect, `${p}.rect`) };
    if (go.note !== undefined) {
      const no = obj(go.note, `${p}.note`);
      g.note = { text: str(no.text, `${p}.note.text`), at: pt(no.at, `${p}.note.at`), w: num(no.w, `${p}.note.w`, 0, COORD_MAX) };
    }
    return g;
  });

  const lg = obj(o.legend, `${path}.legend`);
  const fig: FigureBlock = {
    kind: 'figure',
    id: 'kekka',
    label: str(o.label, `${path}.label`, { max: 80 }),
    heading: strs(o.heading, `${path}.heading`, 0, 8),
    size,
    heads,
    places,
    cards,
    relations,
    groups,
    legend: { title: str(lg.title, `${path}.legend.title`), lines: strs(lg.lines, `${path}.legend.lines`, 0, 30), rect: rect(lg.rect, `${path}.legend.rect`) },
    caption: str(o.caption, `${path}.caption`),
  };
  const no = optStr(o, 'no', path, 8);
  if (no !== undefined) fig.no = no;
  return fig;
}

/** ブロックの集まり（blocks、または向きごとの差しかえの blocks）。allowNull = 差しかえ（null は「その向きでは描かない」） */
function blockSet(bo: Obj, base: string, allowNull: boolean): Partial<Record<BlockId, Block | null>> {
  for (const k of Object.keys(bo)) {
    if (!(BLOCK_IDS as string[]).includes(k)) bad(`${base}.${k.slice(0, 20)}`, 'は使えないブロックです');
  }
  const out: Partial<Record<BlockId, Block | null>> = {};
  for (const id of BLOCK_IDS as BlockId[]) {
    const v = bo[id];
    if (v === undefined) continue;
    const path = `${base}.${id}`;
    if (v === null && allowNull) {
      if (id === 'title') bad(path, 'は null にできません（タイトルはどの向きでも必要です）');
      out[id] = null;
      continue;
    }
    if (id === 'title') out[id] = titleBlock(v, path);
    else if (id === 'kekka') out[id] = figureBlock(v, path);
    else out[id] = textBlock(v, id, path);
  }
  return out;
}

const ORIENTATIONS: Orientation[] = ['landscape', 'portrait'];
const SPLIT_ID = /^[A-Za-z0-9_-]{1,24}$/;

/** ならべ方の木（タイルの木）。ゆるく直さず、おかしければ理由を言って止める */
function layoutNode(v: unknown, path: string, seen: Set<string>, ids: Set<string>, depth: number): LayoutNode {
  if (depth > 12) bad(path, 'の入れ子が深すぎます（12段まで）');
  const o = obj(v, path);
  if (o.block !== undefined) {
    const b = oneOf(o.block, BLOCK_IDS, `${path}.block`);
    if (seen.has(b)) bad(`${path}.block`, `「${b}」が2回使われています`);
    seen.add(b);
    return { block: b };
  }
  const id = str(o.id, `${path}.id`, { min: 1, max: 24 });
  if (!SPLIT_ID.test(id)) bad(`${path}.id`, 'は英数字・-・_ で書いてください');
  if (ids.has(id)) bad(`${path}.id`, `「${id}」が重複しています`);
  ids.add(id);
  const dir = oneOf(o.dir, ['row', 'col'] as const, `${path}.dir`);
  const kids = arr(o.children, `${path}.children`, 1, 20);
  const weights = arr(o.weights, `${path}.weights`, kids.length, kids.length).map((w, i) => num(w, `${path}.weights[${i}]`, 0.01, 100_000));
  return { id, dir, weights, children: kids.map((c, i) => layoutNode(c, `${path}.children[${i}]`, seen, ids, depth + 1)) };
}

function override(v: unknown, base: ContentPack['blocks'], path: string): OrientationOverride {
  const o = obj(v, path);
  for (const k of Object.keys(o)) if (k !== 'blocks' && k !== 'layout') bad(`${path}.${k.slice(0, 20)}`, 'は使えない項目です（使えるのは blocks と layout だけ）');
  const out: OrientationOverride = {};
  if (o.blocks !== undefined) out.blocks = blockSet(obj(o.blocks, `${path}.blocks`), `${path}.blocks`, true) as OrientationOverride['blocks'];
  if (o.layout !== undefined) {
    const lo = obj(o.layout, `${path}.layout`);
    const seen = new Set<string>();
    const layout = layoutNode(lo.layout, `${path}.layout.layout`, seen, new Set(), 0);
    if ('block' in layout || layout.dir !== 'col') bad(`${path}.layout.layout`, 'の一番外側は dir: "col" の枝にしてください');
    // その向きで描くブロックは、どれも木の中に要る（木に無いブロックは描かれない）
    const eff: Record<string, unknown> = { ...base };
    for (const [id, b] of Object.entries(out.blocks ?? {})) {
      if (b === null) delete eff[id];
      else eff[id] = b;
    }
    for (const id of Object.keys(eff)) if (!seen.has(id)) bad(`${path}.layout.layout`, `に「${id}」がありません（その向きで使うブロックは、すべて入れてください）`);
    const l: NonNullable<OrientationOverride['layout']> = { layout };
    if (lo.type !== undefined) l.type = { scale: num(obj(lo.type, `${path}.layout.type`).scale, `${path}.layout.type.scale`, TYPE_SCALE.min, TYPE_SCALE.max) };
    if (lo.figure !== undefined) l.figure = { maxScale: num(obj(lo.figure, `${path}.layout.figure`).maxScale, `${path}.layout.figure.maxScale`, FIGURE_SCALE.min, FIGURE_SCALE.max) };
    out.layout = l;
  }
  return out;
}

function utf8Length(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      n += 4;
      i += 1;
    } else n += 3;
  }
  return n;
}

export function validatePack(json: unknown): ValidateResult {
  try {
    let text: string;
    try {
      text = JSON.stringify(json) ?? '';
    } catch {
      return { ok: false, reason: '文章ファイルを読み込めませんでした' };
    }
    if (utf8Length(text) > PACK_BYTES_MAX) return { ok: false, reason: '文章ファイルが大きすぎます（1.5MBまで）' };
    const o = obj(json, '');
    if (o.v !== 1) bad('v', 'が 1 になっていません');
    const kind = oneOf(o.kind, ['dummy', 'real'] as const, 'kind');
    const name = str(o.name, 'name', { min: 1, max: 60 });
    const po = obj(o.participants, 'participants');
    const participants = {} as ContentPack['participants'];
    for (const k of PKEYS) {
      const p = obj(po[k], `participants.${k}`);
      participants[k] = { letter: str(p.letter, `participants.${k}.letter`, { min: 1, max: 12 }), sushi: str(p.sushi, `participants.${k}.sushi`, { min: 1, max: 12 }) };
    }
    const bo = obj(o.blocks, 'blocks');
    if (bo.title === undefined) bad('blocks.title', 'がありません');
    const blocks = blockSet(bo, 'blocks', false) as ContentPack['blocks'];
    const pack: ContentPack = { v: 1, kind, name, participants, blocks };
    if (o.byOrientation !== undefined) {
      const bz = obj(o.byOrientation, 'byOrientation');
      const out: Partial<Record<Orientation, OrientationOverride>> = {};
      for (const k of Object.keys(bz)) {
        const ori = oneOf(k, ORIENTATIONS, `byOrientation のキー「${k.slice(0, 20)}」`);
        out[ori] = override(bz[k], blocks, `byOrientation.${ori}`);
      }
      if (Object.keys(out).length) pack.byOrientation = out;
    }
    if (o.art !== undefined) {
      const ao = obj(o.art, 'art');
      if (ao.examples !== undefined) {
        const ex = arr(ao.examples, 'art.examples', 0, 8).map((x, i) => str(x, `art.examples[${i}]`, { min: 1, max: 12 }));
        pack.art = { examples: ex };
      } else pack.art = {};
    }
    return { ok: true, pack };
  } catch (e) {
    if (e instanceof Bad) return { ok: false, reason: e.message };
    return { ok: false, reason: '文章ファイルを読み込めませんでした' };
  }
}
