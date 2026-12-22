/**
 * 読みとり役に見せるポスターの絵のための、マスクした内容包（maskPack）。
 *
 * tools/make-dummy.mjs と同じ考え（public/packs/dummy.json もこの考えで作った）:
 * - 人が読む文字は、同じ長さ・同じ字の種類のすしのことばに入れかえる（漢字→漢字、ひらがな→ひらがな、
 *   カタカナ→カタカナ、英字→英字、数字→数字）。行の折れ方・ブロックの大きさは本物とほぼ同じになる。
 * - 句読点・かっこ・記号・空白・太字の印（**）・斜体の印（_）・呼び名の印（{A} {Aさん}）はそのまま。
 * - どのポスターにもある見出し（問い・方法 など）だけは残す。
 * - 「基本は入れかえる」。値を残すのは、形を決めるキー（STRUCT_KEYS）で、値が短い記号の名前のものだけ。
 *   id・from・to でその形でないものは、同じ値がいつも同じ置きかえになる（カードと線のつながりを保つ）。
 * - 入れかえた字は、もとの字と必ずちがう（同じ位置に、もとの文字がつづいて残らない）。
 * - 同じ入力からは、いつも同じ出力（乱数の種は呼ぶたびに同じところから）。
 * 外に出してよいのは、これを validatePack に通したものだけ（通らなければ、呼ぶ側がダミーにもどる）。
 */
import type { ContentPack } from '../contracts/content.ts';
import { validatePack } from '../content/validate.ts';

/** そのまま残すことば（どのポスターにもある一般的な見出しだけ） */
export const MASK_KEEP = new Set(['問い', '方法', '結果', '考察', '引用文献', '謝辞', '図の見方', '問いかけ', '結論', '語り']);
/** 値を残してよいキー（構造を表すもの）。値が SAFE_VALUE の形のときだけ残す */
const STRUCT_KEYS = new Set(['kind', 'id', 't', 'place', 'by', 'from', 'to', 'line', 'emphasis', 'align', 'dir', 'v', 'no', 'block', 'form', 'tone', 'headTone']);
const SAFE_VALUE = /^[A-Za-z0-9_:#.-]{1,40}$/;
/** マスクしても、そのまま残る値か（形を決めるキーで、短い記号の名前のものだけ。日本語は残らない） */
export const isStructValue = (key: string, value: string): boolean => STRUCT_KEYS.has(key) && SAFE_VALUE.test(value);
/** 同じ値は同じ置きかえにするキー（つながりを表すもの） */
const LINK_KEYS = new Set(['id', 'from', 'to']);
/** 呼び名のうち、道具が決めているもの（内容ではない） */
const TOOL_NAMES = new Set(['A', 'B', 'C', 'まぐろ', 'えび', 'たまご', 'マグロ', 'エビ', 'タマゴ']);

const HIRA = ['すし', 'のり', 'わさび', 'がり', 'しゃり', 'あがり', 'むらさき', 'おあいそ', 'にぎり', 'ちらし', 'いなり', 'まきす', 'てっか', 'かっぱ', 'つめ', 'なみだ', 'ぎょく', 'げそ', 'えんがわ', 'ひかりもの', 'あなご', 'うに', 'いくら', 'たまご', 'まぐろ', 'えび', 'いか', 'たこ', 'ほたて', 'あじ', 'さば', 'ぶり', 'たい', 'ひらめ', 'かんぴょう', 'ゆのみ', 'おてしょ', 'とろ', 'こはだ', 'さより'];
const KATA = ['サーモン', 'ネギトロ', 'マグロ', 'エビ', 'イクラ', 'ウニ', 'アナゴ', 'タマゴ', 'ガリ', 'ワサビ', 'シャリ', 'ノリ', 'カッパ', 'テッカ', 'トロ', 'ホタテ', 'イカ', 'タコ', 'アジ', 'サバ', 'カウンター', 'レーン'];
const KANJI = [...'寿司鮪鯛鰤鯵鯖鮭鰹鮃鰻穴子海老烏賊蛸帆立雲丹玉海苔山葵生姜醤油酢飯握巻軍艦茶碗蒸湯呑板前暖簾皿箸卓席旬魚貝炙漬'];
const LATIN = ['maguro', 'ebi', 'tamago', 'ikura', 'uni', 'anago', 'nori', 'wasabi', 'gari', 'shari', 'toro', 'hotate', 'saba', 'aji', 'tai', 'buri', 'kappa', 'tekka', 'inari', 'chirashi', 'nigiri', 'gunkan', 'agari', 'sake', 'ika', 'tako'];
const HIRA_CHARS = [...new Set(HIRA.join(''))];
const KATA_CHARS = [...new Set(KATA.join(''))].filter((c) => c !== 'ー');
const LATIN_CHARS = [...new Set(LATIN.join(''))];

type Cls = 'h' | 'k' | 'j' | 'l' | 'd' | 'D' | 'L' | 'n' | 'x';

function classOf(c: string): Cls {
  if (/[\u3041-\u3096\u309d\u309e]/.test(c)) return 'h';
  if (/[\u30a1-\u30fa\u30fc-\u30fe\uff66-\uff9f]/.test(c)) return 'k';
  if (/[\u3400-\u9fff\uf900-\ufaff\u3005\u3007]|[\u{20000}-\u{2ffff}]/u.test(c)) return 'j';
  if (/[A-Za-z]/.test(c)) return 'l';
  if (/[0-9]/.test(c)) return 'd';
  if (/[\uff10-\uff19]/.test(c)) return 'D';
  if (/[\uff21-\uff3a\uff41-\uff5a]/.test(c)) return 'L';
  // ほかの国の字（アクセントつきの英字・ハングルなど）も、読める文字なので入れかえる
  if (/\p{L}/u.test(c)) return 'l';
  // 丸つき・ローマ数字など
  if (/\p{N}/u.test(c)) return 'n';
  return 'x';
}

/** 字ごとに入れかえる道具（種は呼ぶたびに同じ） */
function makeMasker() {
  let seed = 0x5e51;
  const rnd = () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)];

  /** 単語をつないで n 字（もとの字と同じ位置に同じ字を置かない） */
  const fill = (orig: string[], pool: string[], chars: string[]): string[] => {
    let s: string[] = [];
    while (s.length < orig.length) s = s.concat([...pick(pool)]);
    s = s.slice(0, orig.length);
    return s.map((c, i) => {
      let x = c;
      for (let k = 0; x === orig[i] && k < 8; k += 1) x = pick(chars);
      return x === orig[i] ? (chars.find((y) => y !== orig[i]) ?? x) : x;
    });
  };

  const digit = (orig: string, first: boolean, full: boolean): string => {
    const o = full ? orig.charCodeAt(0) - 0xff10 : Number(orig);
    let d = first ? 1 + Math.floor(rnd() * 9) : Math.floor(rnd() * 10);
    if (d === o) d = first ? (d % 9) + 1 : (d + 1) % 10;
    return full ? String.fromCharCode(0xff10 + d) : String(d);
  };

  const run = (chars: string[], cls: Cls): string => {
    switch (cls) {
      case 'h':
        return fill(chars, HIRA, HIRA_CHARS).join('');
      case 'k': {
        const s = fill(chars, KATA, KATA_CHARS);
        if (s[0] === 'ー') s[0] = chars[0] === 'ト' ? 'サ' : 'ト'; // 長音で始めない
        return s.join('');
      }
      case 'j':
        return fill(chars, KANJI, KANJI).join('');
      case 'l': {
        const lower = chars.map((c) => c.toLowerCase());
        return fill(lower, LATIN, LATIN_CHARS)
          .map((c, i) => (chars[i] !== chars[i].toLowerCase() ? c.toUpperCase() : c))
          .join('');
      }
      case 'L': {
        // 全角の英字 → 全角の英字
        const half = chars.map((c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0).toLowerCase());
        return fill(half, LATIN, LATIN_CHARS)
          .map((c, i) => {
            const up = /[\uff21-\uff3a]/.test(chars[i]);
            return String.fromCharCode((up ? c.toUpperCase() : c).charCodeAt(0) + 0xfee0);
          })
          .join('');
      }
      case 'd':
        return chars.map((c, i) => digit(c, i === 0 && chars.length > 1, false)).join('');
      case 'D':
        return chars.map((c) => digit(c, false, true)).join('');
      case 'n':
        return chars.map((c) => (c === '①' ? '②' : '①')).join('');
      default:
        return chars.join('');
    }
  };

  /** 印（{A} {Aさん} ** _）を残して、文字だけ入れかえる */
  const text = (s: string): string => {
    if (MASK_KEEP.has(s)) return s;
    return s
      .split(/(\{[ABC](?:さん)?\}|\*\*|_)/)
      .map((part) => {
        if (/^(\{[ABC](?:さん)?\}|\*\*|_)$/.test(part)) return part;
        if (MASK_KEEP.has(part)) return part;
        let out = '';
        let buf: string[] = [];
        let cls: Cls = 'x';
        for (const c of part) {
          const k = classOf(c);
          if (k !== cls) {
            out += run(buf, cls);
            buf = [];
            cls = k;
          }
          buf.push(c);
        }
        return out + run(buf, cls);
      })
      .join('');
  };
  return { text };
}

/**
 * 内容包の人が読む文字を、同じ長さの置き文字に入れかえたもの。
 * 形（id・種類・座標・数）は同じ。validatePack に通らなければ null（呼ぶ側はダミーの内容包にもどる）。
 */
export function maskPack(pack: ContentPack): ContentPack | null {
  try {
    const m = makeMasker();
    const links = new Map<string, string>();
    const walk = (value: unknown, key: string, path: string): unknown => {
      if (typeof value === 'string') {
        if (isStructValue(key, value)) return value;
        if (LINK_KEYS.has(key)) {
          let v = links.get(value);
          if (v === undefined) {
            v = m.text(value);
            links.set(value, v);
          }
          return v;
        }
        if (path === '/participants' && TOOL_NAMES.has(value)) return value;
        return m.text(value);
      }
      if (Array.isArray(value)) return value.map((v) => walk(v, key, path));
      if (value && typeof value === 'object') {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
          // participants.A.letter のように、呼び名の欄は /participants として見る
          const p = path === '' && k === 'participants' ? '/participants' : path === '/participants' ? '/participants' : `${path}/${k}`;
          out[k] = walk(v, k, p);
        }
        return out;
      }
      return value; // 数字（座標・倍率・枚数）と真偽はそのまま（形を決めるもの）
    };
    const masked = walk(pack, '', '') as ContentPack;
    masked.name = 'マスク';
    const r = validatePack(masked);
    return r.ok ? r.pack : null;
  } catch {
    return null;
  }
}

// ───── 送る直前の確かめ ─────

/** この長さ以上つづく本文が、そのまま入っていたら「漏れ」とみなす（短い言葉は、道具の決まった言葉と重なる） */
const LEAK_MIN = 8;
const segmentsCache = new WeakMap<ContentPack, string[]>();

function segmentsOf(pack: ContentPack): string[] {
  const hit = segmentsCache.get(pack);
  if (hit) return hit;
  const out = new Set<string>();
  const walk = (v: unknown, key: string): void => {
    if (typeof v === 'string') {
      if (isStructValue(key, v)) return;
      for (const s of v.split(/\{[ABC](?:さん)?\}|\*\*|_|[、。「」（）]/)) {
        const t = s.trim();
        if (Array.from(t).length >= LEAK_MIN && !SAFE_VALUE.test(t)) out.add(t);
      }
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk(pack.blocks, '');
  walk(pack.byOrientation, '');
  const list = [...out];
  segmentsCache.set(pack, list);
  return list;
}

/** 送る文字の中に、内容包の本文が入っているか（どの文かは返さない・どこにも書かない） */
export function carriesPackText(text: string, pack: ContentPack): boolean {
  return segmentsOf(pack).some((s) => text.includes(s));
}
