/**
 * 結果の図の欄を、ポスターの上で見えるまとまりに分ける・ポスターの上のどこを押したかを、まとまりに結びつける（純粋な処理）。
 * 図は 2 つの形がある: 場面の図（場所・帯・①〜④・まとめ・注）と、もとの図（カード・矢印・図の見方）。
 * 呼び名は、番号と種類だけで付ける（中身の文字を入れない）。
 */
import { isSceneFigure, type Block, type FigureBlock, type Rect, type SceneFigureBlock } from '../../contracts/content.ts';
import type { TextField } from '../../contracts/edits.ts';

export interface FieldGroup {
  key: string;
  /** null = 見出しなしで、いつも開いている */
  title: string | null;
  fields: TextField[];
}

const circled = (no: string): string => (/^(?:[1-9]|1\d|20)$/.test(no) ? String.fromCodePoint(0x245f + Number(no)) : no);

/** 店の path と同じ決まり: id に使えない文字があれば @番号 */
const segment = (id: string, i: number): string => (/^[A-Za-z0-9_-]{1,40}$/.test(id) ? id : `@${i}`);

/**
 * 場面の図は、スタイルと用紙の向きで置き場所が変わる（横にならぶ・上から下へならぶ・こま割り）。
 * どの形でも合うように、左右や形ではなく「何の文か」で呼ぶ。場所の番号は、場所の順（どの形でも、この順に読む）。
 */
function sceneGroups(b: SceneFigureBlock, fields: readonly TextField[]): FieldGroup[] {
  /** 同じ側（強調の 1 つ・ほか）の項目の番号。「①②③」「④」 */
  const nos = (tone: 'plain' | 'accent') =>
    b.kinds
      .filter((k) => k.tone === tone)
      .map((k) => circled(k.no))
      .join('');
  const accentNos = nos('accent');
  /** 番号で呼べて、ほかと同じ名前にならなければ番号で。だめなら通し番号 */
  const naming = (marks: string[], title: (m: string) => string, plain: string): string[] => {
    const ok = marks.every(Boolean) && new Set(marks).size === marks.length;
    return marks.map((m, i) => (ok ? title(m) : marks.length > 1 ? `${plain} ${i + 1}` : plain));
  };
  const says = naming(b.says.map((s) => nos(s.tone)), (m) => `${m} のまとめ`, 'まとめ');
  // 注は、強調の項目と同じ場所のものと、そうでないもの
  const accentPlaces = new Set(b.kinds.filter((k) => k.tone === 'accent').map((k) => k.place));
  const notes = naming(b.notes.map((n) => nos(n.place && accentPlaces.has(n.place) ? 'accent' : 'plain')), (m) => `${m} の補足`, '補足');
  const placeNo = (id: string) => {
    const i = b.places.findIndex((p) => p.id === id);
    return i < 0 ? '場所' : `場所 ${i + 1}`;
  };
  const groups: FieldGroup[] = [
    { key: '', title: null, fields: [] },
    { key: 'places', title: '場所の名前と説明', fields: [] },
    { key: 'flow', title: '場所ごとの短い文', fields: [] },
    { key: 'tags', title: '図の中の小さい見出し', fields: [] },
    ...b.kinds.map((k, i) => ({ key: `kinds/${segment(k.id, i)}`, title: `項目 ${circled(k.no)}`, fields: [] })),
    ...b.says.map((s, i) => ({ key: `says/${segment(s.id, i)}`, title: says[i]!, fields: [] })),
    ...b.notes.map((n, i) => ({ key: `notes/${segment(n.id, i)}`, title: notes[i]!, fields: [] })),
    { key: 'end', title: null, fields: [] },
  ];
  const put = (key: string, f: TextField, label: string) => (groups.find((g) => g.key === key) ?? groups[0]!).fields.push({ ...f, label });
  for (const f of fields) {
    const [, kind = '', id = '', x = '', y = ''] = f.path.split('/');
    if (kind === 'places') put('places', f, `${placeNo(id)} の${x === 'name' ? '名前' : '説明'}`);
    else if (kind === 'flow') {
      if (id === 'label') put('flow', f, '見出し');
      else if (id === 'steps') put('flow', f, `場所 ${Number(x) + 1} から ${Number(x) + 2} へ`);
      else put('flow', f, `${placeNo(x)} の${y === 'head' ? '見出し' : y === 'voice' ? '協力者の言葉' : '文'}`);
    } else if (kind === 'zones') {
      const i = b.zones.findIndex((z, n) => segment(z.id, n) === id);
      put('tags', f, b.zones.length > 1 ? `囲みの見出し ${i + 1}` : accentNos ? `${accentNos} の側の見出し` : '囲みの見出し');
    } else if (kind === 'labels') put('tags', f, `見出し${b.labels.length > 1 ? ` ${b.labels.findIndex((l, i) => segment(l.id, i) === id) + 1}` : ''}`);
    else if (kind === 'kinds') put(`kinds/${id}`, f, x === 'name' ? '名前' : x === 'things' ? '具体例' : '協力者の言葉');
    else if (kind === 'says') put(`says/${id}`, f, x === 'lines' ? 'まとめの文' : '協力者の言葉');
    else if (kind === 'notes') {
      const many = (b.notes.find((n, i) => segment(n.id, i) === id)?.voices.length ?? 0) > 1;
      put(`notes/${id}`, f, x === 'tag' ? '小さい見出し' : x === 'head' ? '見出し' : x === 'lines' ? '本文' : `協力者の言葉${many ? ` ${Number(y) + 1}` : ''}`);
    } else if (kind === 'caption') put('end', f, f.label);
    else put('', f, f.label);
  }
  return groups.filter((g) => g.fields.length > 0);
}

/** もとの図: カード 1 枚ずつ・線の言葉・図の見方。まとまりの無い欄は、開いたまま先頭に。文字のブロックは、まとまり 1 つ */
function plainGroups(fields: readonly TextField[]): FieldGroup[] {
  const out: FieldGroup[] = [];
  let cards = 0;
  for (const f of fields) {
    const m = /^kekka\/(heads|places|cards|relations|groups|legend)(?:\/([^/]+))?/.exec(f.path);
    const kind = m?.[1];
    const key = !kind ? '' : kind === 'cards' ? `cards/${m![2]}` : kind === 'heads' || kind === 'places' ? 'heads' : kind === 'relations' || kind === 'groups' ? 'lines' : 'legend';
    let g = out.find((x) => x.key === key);
    if (!g) {
      const title = !key ? null : key === 'heads' ? '列と行の名前' : key === 'lines' ? '線と囲みの言葉' : key === 'legend' ? '図の見方' : `カード ${(cards += 1)}`;
      g = { key, title, fields: [] };
      out.push(g);
    }
    // まとまりの名前と同じ言葉は、欄の名前からはぶく（「カード 2 の名前」→「名前」）
    g.fields.push(g.title && f.label.startsWith(`${g.title} の`) ? { ...f, label: f.label.slice(g.title.length + 2) } : f);
  }
  return out.sort((a, b) => (a.key === '' ? -1 : b.key === '' ? 1 : 0));
}

export function groupFields(fields: readonly TextField[], block?: Block | null): FieldGroup[] {
  return isSceneFigure(block) ? sceneGroups(block, fields) : plainGroups(fields);
}

const inside = (r: Rect | undefined, x: number, y: number): boolean => !!r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

/** 図の内側の座標 (x, y) にあるまとまり（無ければ null） */
export function groupAt(block: FigureBlock | SceneFigureBlock, x: number, y: number): string | null {
  const hit = <T extends { id: string; rect: Rect }>(list: readonly T[], kind: string): string | null => {
    const i = list.findIndex((o) => inside(o.rect, x, y));
    return i < 0 ? null : `${kind}/${segment(list[i]!.id, i)}`;
  };
  if (isSceneFigure(block)) {
    const main = hit(block.kinds, 'kinds') ?? hit(block.says, 'says') ?? hit(block.notes, 'notes');
    if (main) return main;
    if (block.places.some((p) => inside(p.rect, x, y) || inside(p.art, x, y))) return 'places';
    if (inside(block.flow?.rect, x, y) || block.flow?.cells.some((c) => inside(c.rect, x, y))) return 'flow';
    // 札は 1 行ぶんの高さ。幅は内容包に無いので、広めに見る
    const tag = (tx: number, ty: number) => x >= tx && x <= tx + 460 && y >= ty - 26 && y <= ty + 50;
    if (block.labels.some((l) => tag(l.at[0], l.at[1])) || block.zones.some((z) => z.label && tag(z.rect.x, z.rect.y))) return 'tags';
    return null;
  }
  if (inside(block.legend.rect, x, y)) return 'legend';
  return hit(block.cards, 'cards') ?? (block.places.some((p) => inside(p.rect, x, y)) || block.heads.some((h) => inside(h.rect, x, y)) ? 'heads' : null);
}
