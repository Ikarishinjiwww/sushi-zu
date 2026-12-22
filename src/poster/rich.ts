/**
 * Rich 文字列の読み取り（純粋な処理）。
 *   **太字**  _斜体_  {A} {B} {C}  {Aさん}
 * HTML としては一切解釈しない。描く側は、ここで得た断片をテキストノードとして置く。
 */
import { SUSHI_LABEL } from '../contracts/room.ts';
import { participantSushi } from '../contracts/design.ts';
import type { DesignState } from '../contracts/design.ts';
import type { ContentPack, ParticipantKey } from '../contracts/content.ts';

export type NameMode = 'letter' | 'sushi';

export type RichSpan =
  | { kind: 'text'; text: string; b: boolean; i: boolean }
  | { kind: 'who'; key: ParticipantKey; honor: boolean; b: boolean; i: boolean };

const WHO = /^\{([ABC])(さん)?\}/;

/** `_` が斜体の始まりとして閉じているか（同じ行の先に `_` があり、間が空でない） */
function closesItalic(s: string, from: number): boolean {
  const end = s.indexOf('_', from + 1);
  return end > from + 1;
}

export function parseRich(input: unknown): RichSpan[] {
  const s = typeof input === 'string' ? input : input == null ? '' : String(input);
  const out: RichSpan[] = [];
  let b = false;
  let i = false;
  let buf = '';
  const flush = () => {
    if (!buf) return;
    const last = out[out.length - 1];
    if (last && last.kind === 'text' && last.b === b && last.i === i) last.text += buf;
    else out.push({ kind: 'text', text: buf, b, i });
    buf = '';
  };
  let k = 0;
  while (k < s.length) {
    const ch = s[k];
    if (ch === '*' && s[k + 1] === '*') {
      // 閉じない ** はそのまま文字として扱う
      if (b || s.indexOf('**', k + 2) !== -1) {
        flush();
        b = !b;
        k += 2;
        continue;
      }
    }
    if (ch === '_') {
      if (i || closesItalic(s, k)) {
        flush();
        i = !i;
        k += 1;
        continue;
      }
    }
    if (ch === '{') {
      const m = WHO.exec(s.slice(k, k + 6));
      if (m) {
        flush();
        out.push({ kind: 'who', key: m[1] as ParticipantKey, honor: m[2] === 'さん', b, i });
        k += m[0].length;
        continue;
      }
    }
    buf += ch;
    k += 1;
  }
  flush();
  return out;
}

/**
 * 協力者の呼び名を、この部屋で選んだすしに替えた内容包（デザインの sushiNames。無い人は、内容包の初めの値のまま）。
 * 描く・測る・場所の名前を出すところは、どこもこれを通した内容包を見る。
 */
export function packWithSushi(pack: ContentPack, design: Pick<DesignState, 'sushiNames'> | null | undefined): ContentPack {
  // 選び直していなければ、内容包のまま（決まった 8 種類でない名前の内容包も、そのまま描ける）
  if (!design?.sushiNames || !pack.participants) return pack;
  const kinds = participantSushi(design, pack);
  const participants = { ...pack.participants };
  let changed = false;
  for (const k of ['A', 'B', 'C'] as const) {
    const label = SUSHI_LABEL[kinds[k]];
    if (!participants[k] || participants[k].sushi === label) continue;
    participants[k] = { ...participants[k], sushi: label };
    changed = true;
  }
  return changed ? { ...pack, participants } : pack;
}

/** 協力者の呼び名（{A} → "A" / "まぐろ"、{Aさん} → "A" / "まぐろさん"） */
export function whoText(pack: ContentPack, key: ParticipantKey, honor: boolean, mode: NameMode): string {
  const p = pack.participants?.[key];
  const letter = typeof p?.letter === 'string' && p.letter ? p.letter : key;
  if (mode === 'letter') return letter;
  const sushi = typeof p?.sushi === 'string' && p.sushi ? p.sushi : letter;
  return honor ? `${sushi}さん` : sushi;
}

/** 飾りを外した素の文字列（読み上げ・測る前の見積もり・テスト用） */
export function plainRich(input: unknown, pack: ContentPack, mode: NameMode): string {
  return parseRich(input)
    .map((sp) => (sp.kind === 'text' ? sp.text : whoText(pack, sp.key, sp.honor, mode)))
    .join('');
}

/** 行の頭が開きかっこか（題目の行頭をぶら下げるため） */
export function startsWithOpenBracket(s: string): boolean {
  return /^[「『（〈《【〔［“‘(]/.test(s);
}
