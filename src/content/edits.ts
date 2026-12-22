/**
 * 文の直しを、もとの内容包に重ねる純粋な処理（形と path の決まりは src/contracts/edits.ts）。
 * もとの内容包は書きかえない。例外を投げない。エラーや console に文字を出さない。
 */
import { isSceneFigure } from '../contracts/content.ts';
import type { Block, BlockId, ContentPack, FigureBlock, SceneVoice, TextBlock, TitleBlock, TitleVariant } from '../contracts/content.ts';
import type { Orientation } from '../contracts/design.ts';
import { OWN_TITLE_LABEL, OWN_TITLE_PATH, TEXT_LINES_MAX, TEXT_MAX } from '../contracts/edits.ts';
import type { EditOrientation, MergedTexts, OwnTitle, TextEdits, TextField, TextValue } from '../contracts/edits.ts';
import { packFor } from './orientation.ts';
import { validatePack } from './validate.ts';

const ORIENTATIONS: Orientation[] = ['landscape', 'portrait'];

// ───── 小さな道具 ─────

/** もとの文の短いハッシュ（FNV-1a 32bit を 2 本）。当てる相手が変わっていないかを見るだけ */
export function textHash(v: TextValue): string {
  const s = JSON.stringify(v);
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ (c + i), 0x85ebca6b);
  }
  return `${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
}

export function sameText(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** 協力者の言葉だけでできている行か（「…」（{A}））。段落の中にまじっているものは見分けない */
export function isVoiceLine(s: string): boolean {
  return /^\s*「[^」]*(?:」[^「」]*「[^」]*)*」\s*[（(]\s*\{[ABC](?:さん)?\}\s*[）)]\s*$/.test(s);
}

/** 直しの鍵。向きが片方だけのものは、向きごとに 1 件 */
export function editKey(path: string, o: EditOrientation): string {
  return o === 'both' ? path : `${path}@${o}`;
}

const segment = (id: string, i: number): string => (/^[A-Za-z0-9_-]{1,40}$/.test(id) ? id : `@${i}`);
export const blockOfPath = (path: string): BlockId => path.split('/')[0] as BlockId;

// ───── 欄の一覧 ─────

interface Ref {
  path: string;
  label: string;
  get(): TextValue;
  set(v: TextValue): void;
  voice: boolean;
  /** 内容包の検査（validate.ts）が、直しの上限より小さい上限を持つ欄だけ */
  cap?: { chars?: number; lines?: number };
}

const LABEL = { chars: 80 };
const SHORT = { chars: 200 };
const SIX = { lines: 6 };

function refsOf(block: Block): Ref[] {
  const out: Ref[] = [];
  /** o の欄 k。無い欄は出さない */
  const add = (path: string, label: string, o: object, k: string, voice = false, cap?: Ref['cap']): void => {
    const t = o as Record<string, unknown>;
    const v = t[k];
    if (typeof v !== 'string' && !Array.isArray(v)) return;
    const all = typeof v === 'string' ? [v] : (v as string[]);
    out.push({
      path: `${block.id}/${path}`,
      label,
      get: () => t[k] as TextValue,
      set: (x) => (t[k] = x),
      voice: voice || (all.length > 0 && all.every(isVoiceLine)),
      ...(cap ? { cap } : {}),
    });
  };
  if (block.kind === 'title') {
    for (const v of (block as TitleBlock).variants) {
      if (v.id === 'jibun') continue; // まるごと 1 件（title/jibun）で直す
      add(`${v.id}/h1`, 'タイトル', v, 'h1');
      add(`${v.id}/sub`, 'サブタイトル', v, 'sub');
      add(`${v.id}/lead`, 'タイトルの横の文', v, 'lead');
    }
    add('identity', '所属など', block, 'identity');
    return out;
  }
  if (isSceneFigure(block)) {
    // 場面の図（form: 'scene'）。読む順は、場所 → 帯 → 項目 → ひとこと → 注
    const f = block;
    const voice = (at: string, n: string, v: SceneVoice | undefined) => {
      if (v) add(`${at}/lines`, `${n}協力者の言葉`, v, 'lines', true);
    };
    add('label', '小見出し', f, 'label', false, LABEL);
    add('heading', '見出し', f, 'heading');
    f.places.forEach((p, i) => {
      add(`places/${p.id}/name`, `図の場所 ${i + 1} の名前`, p, 'name');
      add(`places/${p.id}/sub`, `図の場所 ${i + 1} の説明`, p, 'sub');
    });
    if (f.flow) {
      add('flow/label', '帯の名前', f.flow, 'label');
      f.flow.cells.forEach((c, i) => {
        const at = `flow/cells/${c.place}`;
        add(`${at}/head`, `帯 ${i + 1} の見出し`, c, 'head');
        add(`${at}/lines`, `帯 ${i + 1} の文`, c, 'lines');
        voice(`${at}/voice`, `帯 ${i + 1} の`, c.voice);
      });
      f.flow.steps.forEach((s, i) => add(`flow/steps/${i}/label`, `帯の境目 ${i + 1}`, s, 'label'));
    }
    f.zones.forEach((z, i) => add(`zones/${segment(z.id, i)}/label`, `囲み ${i + 1} の名前`, z, 'label'));
    f.labels.forEach((l, i) => add(`labels/${segment(l.id, i)}/text`, `段の名前 ${i + 1}`, l, 'text'));
    f.kinds.forEach((k, i) => {
      const at = `kinds/${segment(k.id, i)}`;
      add(`${at}/name`, `項目 ${i + 1} の名前`, k, 'name');
      voice(`${at}/voice`, `項目 ${i + 1} の`, k.voice);
      add(`${at}/things`, `項目 ${i + 1} の具体例`, k, 'things');
    });
    f.says.forEach((s, i) => {
      const at = `says/${segment(s.id, i)}`;
      add(`${at}/lines`, `まとめ ${i + 1} の文`, s, 'lines');
      voice(`${at}/voice`, `まとめ ${i + 1} の`, s.voice);
    });
    f.notes.forEach((n, i) => {
      const at = `notes/${segment(n.id, i)}`;
      add(`${at}/tag`, `注 ${i + 1} の札`, n, 'tag');
      add(`${at}/head`, `注 ${i + 1} の見出し`, n, 'head');
      add(`${at}/lines`, `注 ${i + 1} の文`, n, 'lines');
      n.voices.forEach((v, j) => voice(`${at}/voices/${j}`, `注 ${i + 1} の${n.voices.length > 1 ? `${j + 1}つ目の` : ''}`, v));
    });
    add('caption', '図の説明', f, 'caption');
    return out;
  }
  if (block.kind === 'figure') {
    const f = block as FigureBlock;
    add('label', '小見出し', f, 'label', false, LABEL);
    add('heading', '見出し', f, 'heading');
    f.heads.forEach((h, i) => add(`heads/${i}/text`, `図の上の見出し ${i + 1}`, h, 'text'));
    f.places.forEach((p, i) => {
      add(`places/${p.id}/name`, `図の行 ${i + 1} の名前`, p, 'name', false, SIX);
      add(`places/${p.id}/sub`, `図の行 ${i + 1} の説明`, p, 'sub', false, SIX);
      add(`places/${p.id}/who`, `図の行 ${i + 1} の協力者`, p, 'who', false, SIX);
    });
    f.cards.forEach((c, i) => {
      const id = `cards/${segment(c.id, i)}`;
      const n = `カード ${i + 1} の`;
      add(`${id}/tag`, `${n}札`, c, 'tag', false, SHORT);
      add(`${id}/pre`, `${n}前置き`, c, 'pre', false, SHORT);
      add(`${id}/name`, `${n}名前`, c, 'name', false, SIX);
      add(`${id}/things`, `${n}具体例`, c, 'things');
      add(`${id}/voice/lines`, `${n}協力者の言葉`, c.voice, 'lines', true);
    });
    f.relations.forEach((r, i) => {
      add(`relations/${segment(r.id, i)}/label`, `矢印 ${i + 1} の言葉`, r, 'label');
      add(`relations/${segment(r.id, i)}/detail`, `矢印 ${i + 1} の補足`, r, 'detail');
    });
    f.groups.forEach((g, i) => {
      if (g.note) add(`groups/${segment(g.id, i)}/note/text`, `囲み ${i + 1} の文`, g.note, 'text');
    });
    add('legend/title', '図の見方の見出し', f.legend, 'title');
    add('legend/lines', '図の見方', f.legend, 'lines');
    add('caption', '図の説明', f, 'caption');
    return out;
  }
  const b = block as TextBlock;
  add('label', '小見出し', b, 'label', false, LABEL);
  add('heading', '見出し', b, 'heading');
  const count: Record<string, number> = {};
  const nth = (t: string): number => (count[t] = (count[t] ?? 0) + 1);
  b.items.forEach((it, i) => {
    const at = `items/${i}`;
    const n = nth(it.t);
    switch (it.t) {
      case 'p':
        add(`${at}/text`, `段落 ${n}`, it, 'text');
        break;
      case 'small':
        add(`${at}/text`, `注 ${n}`, it, 'text');
        break;
      case 'lines':
        add(`${at}/lines`, `短い文 ${n}`, it, 'lines');
        break;
      case 'rows':
        add(`${at}/caption`, `表 ${n} の見出し`, it, 'caption');
        it.rows.forEach((r, j) => {
          add(`${at}/rows/${j}/key`, `表 ${n} の行 ${j + 1}（左）`, r, 'key');
          add(`${at}/rows/${j}/text`, `表 ${n} の行 ${j + 1}（右）`, r, 'text');
        });
        break;
      case 'pair':
        add(`${at}/a/label`, `組 ${n} の前半（見出し）`, it.a, 'label');
        add(`${at}/a/text`, `組 ${n} の前半`, it.a, 'text');
        add(`${at}/b/label`, `組 ${n} の後半（見出し）`, it.b, 'label');
        add(`${at}/b/text`, `組 ${n} の後半`, it.b, 'text');
        break;
      case 'cols':
        it.cols.forEach((c, j) => {
          add(`${at}/cols/${j}/label`, `列 ${j + 1} の見出し`, c, 'label');
          add(`${at}/cols/${j}/lines`, `列 ${j + 1}`, c, 'lines');
        });
        break;
      case 'boxes':
        add(`${at}/labels`, 'シールの枠', it, 'labels');
        add(`${at}/note`, 'シールの枠の注', it, 'note');
        break;
      case 'refs':
        it.cols.forEach((_c, j) => add(`${at}/cols/${j}`, `文献 ${j + 1}`, it.cols, String(j)));
        break;
    }
  });
  return out;
}

const refIn = (block: Block | null | undefined, path: string): Ref | undefined => (block ? refsOf(block).find((r) => r.path === path) : undefined);

/** 欄の上限（もとの文がそれより長いときは、もとの長さまで。文献の列のように、もとから行の多い欄があるため） */
function limits(original: TextValue, cap?: Ref['cap']): { maxChars: number; maxLines: number } {
  const lines = typeof original === 'string' ? [original] : original;
  return {
    maxChars: Math.max(cap?.chars ?? TEXT_MAX, ...lines.map((s) => Array.from(s).length)),
    maxLines: typeof original === 'string' ? 1 : Math.max(cap?.lines ?? TEXT_LINES_MAX, original.length),
  };
}

// ───── 入れる値を整える（店と、重ねるときの両方で使う） ─────

/** 改行・制御文字を取る（文字列の中に改行は入れない約束） */
function clean(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u001f\u007f\u0085\u2028\u2029]+/g, '');
}

export type FieldCheck = { ok: true; value: TextValue; original: TextValue } | { ok: false; reason: 'unknown' | 'voice' | 'too-long' | 'empty' };

/** その欄に入れてよい値か。pack はもとの内容包 */
export function checkText(pack: ContentPack, orientation: Orientation, path: string, value: unknown): FieldCheck {
  const ref = refIn(packFor(pack, orientation).blocks[blockOfPath(path)], path);
  if (!ref) return { ok: false, reason: 'unknown' };
  if (ref.voice) return { ok: false, reason: 'voice' };
  const original = ref.get();
  const { maxChars, maxLines } = limits(original, ref.cap);
  let next: TextValue;
  if (typeof original === 'string') {
    if (typeof value !== 'string') return { ok: false, reason: 'unknown' };
    next = clean(value);
  } else {
    if (!Array.isArray(value) || value.some((x) => typeof x !== 'string')) return { ok: false, reason: 'unknown' };
    const list = (value as string[]).map(clean);
    // うしろの空の行は落とす。題目と見出しは、途中の空の行も落とす
    while (list.length > 0 && list[list.length - 1].trim() === '') list.pop();
    next = /\/(h1|lead|heading|head)$/.test(path) ? list.filter((s) => s.trim() !== '') : list;
    // 協力者の言葉の行は、同じ文・同じ順で残っていること
    if (!sameText(original.filter(isVoiceLine), next.filter(isVoiceLine))) return { ok: false, reason: 'voice' };
  }
  const lines = typeof next === 'string' ? [next] : next;
  if (lines.length > maxLines || lines.some((s) => Array.from(s).length > maxChars)) return { ok: false, reason: 'too-long' };
  if (/\/h1$/.test(path) && next.length === 0) return { ok: false, reason: 'empty' };
  // 最後に、直したあとの内容包が検査に通るかを見る（保存できたのに当たらない、を作らない）
  if (!sameText(next, original) && !validatePack(put(pack, [{ key: path, path, value: next, base: null, o: editOrientation(pack, path, orientation) }]).pack).ok) {
    return { ok: false, reason: lines.length === 0 ? 'empty' : 'too-long' };
  }
  return { ok: true, value: next, original };
}

/** 自分たちの案の形を整える。題目が空・長すぎるときは理由 */
export function checkOwnTitle(v: unknown): { ok: true; value: OwnTitle } | { ok: false; reason: 'unknown' | 'too-long' | 'empty' } {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const lines = (x: unknown): string[] | null => (Array.isArray(x) && x.every((s) => typeof s === 'string') ? (x as string[]).map(clean).filter((s) => s.trim() !== '') : null);
  const h1 = lines(o.h1);
  const lead = lines(o.lead ?? []);
  if (!h1 || !lead || typeof o.sub !== 'string') return { ok: false, reason: 'unknown' };
  const sub = clean(o.sub);
  if (h1.length === 0) return { ok: false, reason: 'empty' };
  if (h1.length > TEXT_LINES_MAX || lead.length > TEXT_LINES_MAX || [...h1, ...lead, sub].some((s) => Array.from(s).length > TEXT_MAX)) return { ok: false, reason: 'too-long' };
  return { ok: true, value: { h1, sub, lead } };
}

/** 自分たちの案の、題目の大きさの始まり（行のいちばん長い字数から。描く側は、入らなければここから縮める） */
export function ownTitleScale(h1: string[]): number {
  const n = Math.max(0, ...h1.map((s) => Array.from(s).length));
  return n <= 10 ? 1.4375 : n <= 16 ? 1.2 : 1;
}

/** その文の直しを、どの向きに当てるか。両方の向きで同じ文なら both、ちがうなら、いま見えている向きだけ */
export function editOrientation(pack: ContentPack, path: string, now: Orientation): EditOrientation {
  const [a, b] = ORIENTATIONS.map((o) => refIn(packFor(pack, o).blocks[blockOfPath(path)], path)?.get());
  return a !== undefined && b !== undefined && sameText(a, b) ? 'both' : now;
}

// ───── 重ねる ─────

interface Item {
  key: string;
  path: string;
  value: unknown;
  o: EditOrientation;
  /** null = 見ない（のぞき見） */
  base: string | null;
}

/** 重ねる本体。使うブロックだけを写して書きかえる */
function put(pack: ContentPack, items: Item[]): MergedTexts {
  const copies = new Map<Block, Block>();
  const copy = (b: Block): Block => {
    let c = copies.get(b);
    if (!c) copies.set(b, (c = JSON.parse(JSON.stringify(b)) as Block));
    return c;
  };
  const stale: string[] = [];
  let applied = 0;
  /** その向きで描くブロック（差しかえがあればそれ） */
  const seen = (id: BlockId, o: Orientation): Block | null => {
    const over = pack.byOrientation?.[o]?.blocks?.[id];
    return over === undefined ? (pack.blocks[id] ?? null) : over;
  };
  for (const it of items) {
    const id = blockOfPath(it.path);
    const targets = new Set((it.o === 'both' ? ORIENTATIONS : [it.o]).map((o) => seen(id, o)).filter((b): b is Block => b !== null));
    let hit = false;
    for (const b of targets) {
      if (it.path === OWN_TITLE_PATH) {
        const r = checkOwnTitle(it.value);
        if (!r.ok || b.kind !== 'title') continue;
        const t = copy(b) as TitleBlock;
        const v: TitleVariant = { id: 'jibun', label: OWN_TITLE_LABEL, ...r.value, h1Scale: ownTitleScale(r.value.h1) };
        t.variants = [...t.variants.filter((x) => x.id !== 'jibun'), v];
        hit = true;
        continue;
      }
      const from = refIn(b, it.path);
      if (!from || from.voice || (it.base !== null && textHash(from.get()) !== it.base)) continue;
      if (typeof from.get() !== (Array.isArray(it.value) ? 'object' : typeof it.value)) continue;
      refIn(copy(b), it.path)?.set(it.value as TextValue);
      hit = true;
    }
    if (hit) applied += 1;
    else stale.push(it.key);
  }
  if (copies.size === 0) return { pack, applied, stale };
  const swap = <T extends object>(blocks: T): T => {
    const out = { ...blocks } as Record<string, unknown>;
    for (const [k, b] of Object.entries(out)) if (b && copies.has(b as Block)) out[k] = copies.get(b as Block);
    return out as T;
  };
  const next: ContentPack = { ...pack, blocks: swap(pack.blocks) };
  if (pack.byOrientation) {
    const by = { ...pack.byOrientation };
    for (const o of ORIENTATIONS) if (by[o]?.blocks) by[o] = { ...by[o], blocks: swap(by[o]!.blocks!) };
    next.byOrientation = by;
  }
  return { pack: next, applied, stale };
}

/** 検査に通るものだけを重ねる。通らない 1 件・こわれた 1 件が、ほかの直しを道づれにしない */
function putGood(pack: ContentPack, items: Item[]): MergedTexts {
  const attempt = (list: Item[]): MergedTexts | null => {
    try {
      const out = put(pack, list);
      return out.applied === 0 || validatePack(out.pack).ok ? out : null;
    } catch {
      return null;
    }
  };
  const all = attempt(items);
  if (all) return all;
  const good: Item[] = [];
  const bad: string[] = [];
  for (const it of items) (attempt([...good, it]) ? good.push(it) : bad.push(it.key));
  const out = attempt(good) ?? { pack, applied: 0, stale: good.map((x) => x.key) };
  return { ...out, stale: [...out.stale, ...bad] };
}

/** 同じ内容包・同じ直しには、同じもの（同じ参照）を返す（描く側・測る係・小さい絵が参照で覚えているため） */
const memo = new WeakMap<ContentPack, { edits: TextEdits; out: MergedTexts }>();

export function mergeTexts(pack: ContentPack, edits: TextEdits | null | undefined): MergedTexts {
  const none: MergedTexts = { pack, applied: 0, stale: [] };
  try {
    // 片方の向きだけの直しを、あとに当てる
    const items: Item[] = Object.entries(edits ?? {})
      .map(([key, e]) => ({ key, path: e.path, value: e.value, o: e.o, base: e.path === OWN_TITLE_PATH ? null : e.base }))
      .sort((a, b) => Number(a.o !== 'both') - Number(b.o !== 'both') || (a.key < b.key ? -1 : 1));
    if (items.length === 0 || !edits) return none;
    const hit = memo.get(pack);
    if (hit && hit.edits === edits) return hit.out;
    const out = putGood(pack, items);
    memo.set(pack, { edits, out });
    return out;
  } catch {
    return none;
  }
}

/** 直しを重ねた内容包（向きごとの差しかえを持ったまま）。当たる直しが無ければ同じ参照 */
export function mergeTextEdits(pack: ContentPack, edits: TextEdits | null | undefined): ContentPack {
  return mergeTexts(pack, edits).pack;
}

/** 直しを重ねて、その向きで実際に描く内容包にする */
export function applyTextEdits(pack: ContentPack, edits: TextEdits | null | undefined, orientation: Orientation): ContentPack {
  return packFor(mergeTextEdits(pack, edits), orientation);
}

/** のぞき見（入力中の文。自分の画面だけ）。base は見ない。重ねたあとの pack に、さらに当ててよい */
export function mergeTextPreview(pack: ContentPack, texts: Readonly<Record<string, TextValue | OwnTitle>> | null | undefined, orientation: Orientation): ContentPack {
  try {
    const items: Item[] = Object.entries(texts ?? {}).map(([path, value]) => ({ key: path, path, value, base: null, o: path === OWN_TITLE_PATH ? 'both' : editOrientation(pack, path, orientation) }));
    if (items.length === 0) return pack;
    return putGood(pack, items).pack;
  } catch {
    return pack;
  }
}

/** 編集の画面にならべる欄（読む順）。pack はもとの内容包 */
export function textFields(pack: ContentPack, edits: TextEdits | null | undefined, orientation: Orientation, block: BlockId): TextField[] {
  try {
    const base = packFor(pack, orientation).blocks[block] as Block | undefined;
    if (!base) return [];
    const now = applyTextEdits(pack, edits, orientation).blocks[block] as Block;
    const cur = new Map(refsOf(now).map((r) => [r.path, r.get()]));
    return refsOf(base).map((r) => {
      const original = r.get();
      const value = cur.get(r.path) ?? original;
      const edited = !sameText(value, original);
      const e = edited ? (edits?.[editKey(r.path, orientation)] ?? edits?.[r.path]) : undefined;
      return {
        path: r.path,
        label: r.label,
        value,
        original,
        edited,
        ...(e ? { by: e.by, at: e.at } : {}),
        ...limits(original, r.cap),
        voice: r.voice,
        voiceLines: Array.isArray(original) ? original.flatMap((s, i) => (isVoiceLine(s) ? [i] : [])) : [],
      };
    });
  } catch {
    return [];
  }
}
