/**
 * 練習用の二人の役（鍵に `mock` と入れたとき）。
 *
 * 本物と同じ URL・同じ形の返事を返す「にせの fetch」として作る。だから、たのみごとの受けつけ・
 * 確かめ・手直し・カードを出すところまで、本物とまったく同じ処理が動く（ちがうのは外へ出ないことだけ）。
 * 返事までの時間も、本物らしく少し待たせる（速さは speed で変えられる。テスト用）。
 */
import { hasGround } from '../contracts/design.ts';
import type { FigureSkin, ThemeTokens } from '../contracts/design.ts';
import { PART_TOKENS } from '../contracts/poster.ts';
import type { PosterPart } from '../contracts/poster.ts';
import { THEMES } from '../presets/themes.ts';
import { Raster, bytesToBase64, encodePng } from './png.ts';
import type { ArrangeProposal, ArtJob, DirectorPlan, LookProposal } from './prompts.ts';
import { ART_REPERTOIRE, PAINTER, READER, fullPlan, skinName } from './prompts.ts';
import { hexToOklch, oklchToHex } from './repair.ts';
import { smallTalk } from './smalltalk.ts';
import { ANTHROPIC_MODELS_URL, ANTHROPIC_URL, OPENAI_MODELS_URL, OPENAI_URL } from './services.ts';

type Tokens = Omit<ThemeTokens, 'v' | 'id' | 'name'>;

export interface MockOptions {
  /** 待ち時間の倍率（1 = 本物らしく。テストでは小さく） */
  speed?: number;
}

const abortError = () => {
  try {
    return new DOMException('aborted', 'AbortError');
  } catch {
    const e = new Error('aborted');
    e.name = 'AbortError';
    return e;
  }
};

function wait(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(abortError());
      },
      { once: true },
    );
  });
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const strip = (t: ThemeTokens): Tokens => {
  const { v: _v, id: _id, name: _n, ...rest } = t;
  return JSON.parse(JSON.stringify(rest)) as Tokens;
};

// ───── 読みとり役のにせもの ─────

interface Geometry {
  layout?: string;
  blocks?: { id: string; area: number; scale?: number }[];
  figure?: { maxScale: number } | null;
  overflowY?: number | null;
  minBodyMm?: number | null;
  stickers?: number;
  presets?: { name: string; layout: string }[];
}

interface Situation {
  request?: { text?: string; target?: string; about?: { part?: string; assetId?: string; card?: unknown; block?: string } | null };
  geometry?: Geometry;
  stampStyle?: string;
  partTokens?: { tokens: string[]; palette: string[] } | null;
  design?: { orientation?: string; theme?: Tokens; themeName?: string; artStyle?: { label: string; promptEn: string } | null; assetLabels?: string[] };
}

const STUDIO = THEMES.filter((t) => t.id !== 'shirokuro');

function warmth(t: ThemeTokens): number {
  const p = hexToOklch(t.palette.paper);
  const a = hexToOklch(t.palette.accent);
  const warmHue = (h: number) => Math.cos(((h - 60) * Math.PI) / 180);
  return warmHue(p.h) * p.C * 4 + warmHue(a.h) * a.C + (p.L > 0.5 ? 0.1 : -0.3);
}

function pickThemes(text: string, current: Tokens): ThemeTokens[] {
  const same = (t: ThemeTokens) => t.palette.paper === current.palette?.paper && t.palette.ink === current.palette?.ink;
  let pool = STUDIO.filter((t) => !same(t));
  if (/あった|あたた|温|やさし|ほっこり|やわらか/.test(text)) pool = [...pool].sort((a, b) => warmth(b) - warmth(a));
  else if (/かっこ|クール|夜|くら|暗|しまっ/.test(text)) pool = [...pool].sort((a, b) => hexToOklch(a.palette.paper).L - hexToOklch(b.palette.paper).L);
  else if (/落ち着|しず|静|おとな/.test(text)) pool = [...pool].sort((a, b) => hexToOklch(a.palette.accent).C - hexToOklch(b.palette.accent).C);
  else {
    const h = hash(text);
    pool = [...pool].sort((a, b) => (hash(a.id + h) % 997) - (hash(b.id + h) % 997));
  }
  return pool.slice(0, 3);
}

function getPath(o: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined), o);
}
function setPath(o: Record<string, unknown>, path: string, value: unknown) {
  const keys = path.split('.');
  let cur = o;
  for (const k of keys.slice(0, -1)) {
    if (!cur[k] || typeof cur[k] !== 'object') cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  }
  cur[keys[keys.length - 1]] = JSON.parse(JSON.stringify(value));
}

/** 少しだけ強調色をうすくする（本物の読みとり役もよくやる。手直しの処理が働くところを通す） */
function slightlyOff(hex: string): string {
  const c = hexToOklch(hex);
  return oklchToHex({ ...c, L: Math.min(0.97, c.L + 0.18) });
}

const HINTS = ['紙と文字に色味を加えて、やわらかく', '見出しに目がいくように、ほかを控えめに', '協力者の言葉が目立つように、背景を落ち着かせて'];

/** 図の描き方だけのたのみなら、言葉が指している形（練習用。本物は読みとり役が読む）。無ければ null */
function pointedSkin(s: Situation): FigureSkin | null {
  const text = s.request?.text ?? '';
  if (!/図/.test(text) && s.request?.about?.block !== 'kekka') return null;
  // 絵や写真がほしい（「図の横にイラスト」「マンガみたいな絵を描いて」）は、図の描き方ではない。「ドット絵みたいに」の絵は、描き方の名前
  if (/イラスト|写真|絵|描いて|画風/.test(text.replace(/(ドット|切り|ちぎり)絵/g, ''))) return null;
  const words: [RegExp, FigureSkin][] = [
    [/ふせん|付箋|手書き|手がき|手描き|手づくり|手作り|メモ/, 'fusen'],
    [/ふきだし|吹き出し|コマ|まんが|マンガ|漫画|やわらか|かわい|ポップ/, 'fukidashi'],
    [/数字|番号|一覧|リスト|活字|新聞|しんぶん/, 'kappan'],
    [/ウィンドウ|ウインドウ|窓|ゲーム|ドット/, 'mado'],
    [/ひかり|ひかる|ネオン|光/, 'akari'],
  ];
  const hit = words.find(([re]) => re.test(text))?.[1];
  if (hit) return hit;
  // 大きさ・場所のことを言っていれば配置（「枠いっぱいに大きく」など）
  if (/大き|小さ|上に|下に|左|右|となり|隣|並べ|収ま|目立/.test(text)) return null;
  if (/わく|枠/.test(text)) return 'waku';
  return /静か|しずか|落ち着|かたい|四角/.test(text) ? 'kappan' : null;
}

const nowSkin = (s: Situation): FigureSkin | undefined => s.design?.theme?.figure?.skin;

/**
 * 当てる形 3 つ: 言葉が指した形が先頭。あとは、構図のちがうもの（横は列・一覧・コマ、縦は一覧・コマ）が、いまの形と合わせてそろう順。
 * いまと同じ形は、押しても変わらないので出さない。
 */
function skinWish(s: Situation): FigureSkin[] | null {
  const hit = pointedSkin(s);
  if (!hit) return null;
  return [...new Set<FigureSkin>([hit, 'kappan', 'fukidashi', 'waku', 'fusen'])].filter((k) => k !== nowSkin(s)).slice(0, 3);
}

/** 形ごとの、見て分かるちがい（練習用の説明の文）。縦向きは、ふきだしだけがコマで、ほかは一覧（線と飾りだけが変わる） */
const SKIN_HINTS: Record<FigureSkin, { yoko: string; tate: string }> = {
  waku: { yoko: '3つの列に、細い枠の項目', tate: 'まっすぐな線の一覧' },
  fukidashi: { yoko: 'まんがのコマに、ふきだし', tate: 'まんがのコマに、ふきだし' },
  kappan: { yoko: '上から下へ読む一覧。大きな数字', tate: '大きな数字の一覧' },
  fusen: { yoko: '3つの列に、テープでとめたふせん', tate: '協力者の言葉にマーカー' },
  mado: { yoko: '3つの列に、影のついたウィンドウ', tate: '太い線の一覧。数字に影' },
  akari: { yoko: '3つの列に、ひかる細い枠', tate: '色のついた部分がひかる一覧' },
};

function lookPlan(s: Situation): DirectorPlan {
  const skins = skinWish(s);
  if (skins) {
    const now = (s.design?.theme ?? strip(THEMES[0])) as Tokens;
    const tate = s.design?.orientation === 'portrait';
    const themes = skins.map((skin) => ({
      label: skinName(skin, tate),
      hint: SKIN_HINTS[skin][tate ? 'tate' : 'yoko'],
      tokens: { ...(JSON.parse(JSON.stringify(now)) as Tokens), figure: { skin } },
      typeScale: 0,
      figureMaxScale: 0,
    }));
    return fullPlan({ kind: 'themes', say: pointedSkin(s) === nowSkin(s) ? `今の図が「${skinName(nowSkin(s)!, tate)}」です` : '図の描き方を3通りに変えました', themes, art: [], choices: [] });
  }
  const text = s.request?.text ?? '';
  const current = (s.design?.theme ?? strip(THEMES[0])) as Tokens;
  const part = s.request?.about?.part as PosterPart | undefined;
  const themes: LookProposal[] = [];
  if (!text && !part) {
    // おまかせ: いまの見た目を 1 つずつ直す
    const fixes: [string, string, (t: Tokens) => void][] = [
      ['見出し', '見出しに線を引いて、区切りを分かりやすく', (t) => (t.heading = t.heading === 'underline' ? 'tab' : 'underline')],
      ['協力者の言葉', '協力者の言葉にマーカーを引いて目立たせて', (t) => (t.voice = t.voice === 'marker' ? 'tape' : 'marker')],
      ['和紙', '背景に和紙の模様を入れて、手ざわりを出して', (t) => (t.background = { kind: 'washi', strength: 0.3 })],
    ];
    for (const [label, hint, fix] of fixes) {
      const t = JSON.parse(JSON.stringify(current)) as Tokens;
      fix(t);
      themes.push({ label, hint, tokens: t, typeScale: 0, figureMaxScale: 0 });
    }
    return fullPlan({ kind: 'themes', say: '今のデザインを3通りに直しました', themes, art: [], choices: [] });
  }
  const picks = pickThemes(text, current);
  picks.forEach((src, i) => {
    let t: Tokens;
    if (part && PART_TOKENS[part]) {
      // 指さした部分だけ変える
      t = JSON.parse(JSON.stringify(current)) as Tokens;
      const spec = PART_TOKENS[part];
      for (const p of spec.tokens) setPath(t as unknown as Record<string, unknown>, p, getPath(src, p));
      for (const role of spec.palette) {
        if (role === 'paper' || role === 'ink') continue;
        // 台紙: 手本のスタイルに台紙が無ければ、いまの紙と同じ（＝台紙なし）にする（手本の紙の色を台紙にしない）
        if ((role === 'ground' || role === 'ground2') && !hasGround(src)) {
          setPath(t as unknown as Record<string, unknown>, `palette.${role}`, t.palette.paper);
          continue;
        }
        setPath(t as unknown as Record<string, unknown>, `palette.${role}`, src.palette[role as keyof ThemeTokens['palette']]);
      }
    } else {
      t = strip(src);
      // 3 つ目の案には、12/22 に足した値（題目のマーカー・面の影）も入れる（手直しと描画の道を通すため）
      if (i === 2) {
        t.titleStyle = 'marker';
        t.panelShadow = 'soft';
      }
    }
    if (i === 1) t.palette.accent = slightlyOff(t.palette.accent);
    themes.push({ label: src.name.slice(0, 8), hint: HINTS[i % HINTS.length], tokens: t, typeScale: /大き/.test(text) ? 1.1 : 0, figureMaxScale: 0 });
  });
  return fullPlan({ kind: 'themes', say: part ? 'この部分を3通りに変えました' : '3つの案を用意しました', themes, art: [], choices: [] });
}

const SUBJECTS: [RegExp, string, string][] = [
  [/まぐろ|マグロ|鮪/, 'まぐろ', 'one piece of tuna nigiri sushi seen from a low three-quarter angle'],
  [/えび|エビ|海老/, 'えび', 'one piece of shrimp nigiri sushi with the tail fanned out'],
  [/たまご|玉子|卵/, 'たまご', 'one piece of tamago nigiri sushi tied with a thin band of nori'],
  [/いくら/, 'いくら', 'one gunkan maki of salmon roe'],
  [/サーモン|さけ|鮭/, 'サーモン', 'one piece of salmon nigiri sushi'],
  [/のれん|暖簾/, 'のれん', 'a short shop curtain (noren) in three panels'],
  [/お茶|湯のみ|湯呑/, '湯のみ', 'a tall Japanese tea cup with steam'],
  [/はし|箸/, 'はし', 'a pair of chopsticks resting on a small rest'],
];

function subjectsOf(text: string): { label: string; subject: string }[] {
  const found = SUBJECTS.filter(([re]) => re.test(text)).map(([, label, subject]) => ({ label, subject }));
  if (found.length > 0) return found.slice(0, 4);
  // すしのことばが無ければ、すしにしない（たのんだ言葉を名前に、丸や四角の見本を返す）
  const words = text.replace(/(の)?(イラスト|絵)(がほしい|を描いて|を|が)?$/, '').replace(/[「」『』。、！？]/g, '').trim();
  return [{ label: Array.from(words || 'イラスト').slice(0, 8).join(''), subject: `a simple placeholder object (practice mode): ${words || 'object'}` }];
}

/**
 * 画風が無いときの 3 つ: 台本の決まりどおり、ちがう 3 つの group から 1 つずつ（ひとつは solid）。
 * 題材の文字で選び方を変える（同じ 3 つばかりにならないように）
 */
export function threeApart(text: string): typeof ART_REPERTOIRE {
  const h = hash(text);
  const groups = ['solid', 'paint', 'print', 'graphic'] as const;
  const others = groups.slice(1);
  const skip = others[h % others.length];
  return groups
    .filter((g) => g !== skip)
    .map((g, i) => {
      const pool = ART_REPERTOIRE.filter((r) => r.group === g);
      return pool[(h >>> (i * 3)) % pool.length];
    });
}

/** 言葉で名指しされた画風（練習用。持ち札の名前と、よくある言い方だけ。本物は読みとり役が読む） */
export function namedStyle(text: string): (typeof ART_REPERTOIRE)[number] | null {
  const alias: [RegExp, string][] = [
    [/ドット/, 'pixel'],
    [/マンガ|漫画/, 'manga'],
    [/ゆる/, 'yuru'],
    [/粘土|ねんど/, 'clay'],
    [/ちぎり/, 'chigiri'],
    [/浮世絵/, 'ukiyoe'],
  ];
  const id = alias.find(([re]) => re.test(text))?.[1];
  return ART_REPERTOIRE.find((r) => (id ? r.id === id : text.includes(r.label))) ?? null;
}

function artPlan(s: Situation): DirectorPlan {
  const text = s.request?.text ?? '';
  const style = s.design?.artStyle ?? null;
  const theme = s.design?.theme;
  const colors = theme
    ? `${theme.participants.A} for the main colour, ${theme.palette.ink} for lines, ${theme.palette.mark} for highlights`
    : '#c0392b for the main colour, #222222 for lines';
  const assetId = s.request?.about?.assetId;
  const job = (label: string, kind: ArtJob['job'], subject: string, st: { label: string; style: string }, notes = ''): ArtJob => ({
    label,
    job: kind,
    subject,
    styleLabel: st.label,
    style: st.style,
    colors,
    notes,
  });
  const roomStyle = style ? { label: style.label, style: style.promptEn } : null;
  const named = namedStyle(text);
  if (named && !assetId) {
    // 名指しが先（部屋の画風があっても）
    const sub = subjectsOf(text)[0];
    return fullPlan({
      kind: 'art',
      say: `${named.label}で3つ描きました`,
      themes: [],
      choices: [],
      art: ['front view', 'three-quarter view', 'slightly from above'].map((v) => job(sub.label, 'NEW', `${sub.subject}, ${v}`, named)),
    });
  }
  if (assetId && (!text || /きれい|しあげ|仕上|清書/.test(text))) {
    const looks = named ? [named] : roomStyle ? [roomStyle] : ART_REPERTOIRE.slice(0, 3);
    return fullPlan({
      kind: 'art',
      say: text ? '清書しました' : '描き直しました',
      themes: [],
      choices: [],
      art: looks.map((l) => job('清書', 'FINISH', 'the drawing in the first reference, redrawn cleanly', l)),
    });
  }
  if (assetId) {
    const st = named ?? roomStyle ?? ART_REPERTOIRE[0];
    return fullPlan({
      kind: 'art',
      say: `「${text.slice(0, 8)}」を3通り`,
      themes: [],
      choices: [],
      art: ['lightly', 'as asked', 'boldly'].map((how, i) => job(['控えめ', '標準', 'しっかり'][i], 'EDIT', `apply this change ${how}: ${text}`, st)),
    });
  }
  const subs = subjectsOf(text);
  if (roomStyle && !/(ほかの|他の|ちがう|違う)画風/.test(text)) {
    const jobs =
      subs.length > 1
        ? subs.map((x) => job(x.label, 'COMPANION', x.subject, roomStyle))
        : ['front view', 'three-quarter view', 'slightly from above'].map((v) => job(subs[0].label, 'COMPANION', `${subs[0].subject}, ${v}`, roomStyle));
    return fullPlan({ kind: 'art', say: '今のイラストにそろえました', themes: [], choices: [], art: jobs });
  }
  // 「ほかの画風で」のときは、部屋の画風と同じものを外す
  const looks = threeApart(text).map((l) => (l.label === roomStyle?.label ? (ART_REPERTOIRE.find((r) => r.group === l.group && r.id !== l.id) ?? l) : l));
  return fullPlan({
    kind: 'art',
    say: '3つの画風で描きました',
    themes: [],
    choices: [],
    art: looks.map((l) => job(subs[0].label, 'NEW', subs[0].subject, l)),
  });
}

/** 練習用のスタンプの形（mockPicture が読む） */
const STAMP_SHAPES = ['circle', 'star', 'arrow'] as const;

/** 「何も作らないで」と言われたときの返事（練習用） */
function noMaking(text: string): { say: string; choices: [] } | null {
  if (/何も(作ら|つくら|し)ない|作らないで|つくらないで|作らなくて/.test(text)) return { say: 'わかりました。何も作りません。ポスターの見た目のことなら、いつでも言葉でどうぞ。', choices: [] };
  if (/(不要|不用|别)(生成|做|画)/.test(text)) return { say: '好的，什么都不做。想改海报的外观时，直接说就行。', choices: [] };
  if (/(don't|do not) (make|create|generate) (anything|any)/i.test(text)) return { say: 'All right, I will not make anything. Tell me any time how the poster should look.', choices: [] };
  return null;
}

export function mockPlan(s: Situation): DirectorPlan {
  const text = s.request?.text ?? '';
  const target = s.request?.target ?? 'theme';
  if (target === 'auto') {
    const t = smallTalk(text) ?? noMaking(text);
    if (t) return fullPlan({ kind: 'talk', say: t.say, themes: [], art: [], choices: t.choices.map((c) => ({ ...c, hint: '', why: '' })) });
  }
  if (target === 'stamp') {
    const label = Array.from(text.trim() || 'スタンプ').slice(0, 8).join('');
    return fullPlan({
      kind: 'art',
      say: 'スタンプを3つ作りました',
      themes: [],
      choices: [],
      art: STAMP_SHAPES.map((shape) => ({ label, job: 'NEW' as const, subject: `practice stamp shape: ${shape}`, styleLabel: 'スタンプ', style: s.stampStyle ?? '', colors: 'black only', notes: '' })),
    });
  }
  if (/文字を|文章を|書きかえ|書き換え|消して|題目を変え|タイトルを変え/.test(text)) {
    return fullPlan({
      kind: 'refuse',
      say: '文章はここでは変更できません',
      themes: [],
      art: [],
      choices: [
        { label: '見出しを目立たせる', hint: '飾りで目を引くように', followText: '見出しを目立たせて' },
        { label: '文字を大きく', hint: '遠くから読めるように', followText: '文字を大きくして' },
      ],
    });
  }
  if (/どれか|まよう|わからない/.test(text)) {
    return fullPlan({
      kind: 'choices',
      say: 'どれのことですか？',
      themes: [],
      art: [],
      choices: [
        { label: '色を変える', hint: '紙と文字の色', followText: '色をあたたかく' },
        { label: 'フォントを変える', hint: 'タイトルと見出しの文字', followText: 'フォントをやわらかく' },
        { label: 'イラストを追加', hint: 'すしのイラスト', followText: 'まぐろのイラストがほしい' },
      ],
    });
  }
  if (target === 'auto') {
    // 鍵が無くても画面を動かせるように、言葉で振り分ける（本物は読みとり役が決める）
    // 図の描き方の願いは、「マンガ」「ドット」が画風の名前でもあるので、絵より先に見る
    if (skinWish(s)) return lookPlan(s);
    if (/イラスト|写真|絵|描|画風/.test(text) || namedStyle(text) || s.request?.about?.assetId) return artPlan(s);
    if (/アドバイス/.test(text)) return advicePlan(s);
    if (/大き|小さ|目立|並|となり|配置|余|はみ|収ま/.test(text) || s.request?.about?.block) return arrangePlan(s);
    if (!text.trim() || /アドバイス|どう|足りない/.test(text)) return advicePlan(s);
    return lookPlan(s);
  }
  if (target !== 'theme') return artPlan(s);
  return lookPlan(s);
}

// ───── 配置とアドバイスのにせもの ─────

const BLOCK_JA: Record<string, string> = {
  title: 'タイトル',
  toi: '問い',
  houhou: '方法',
  kekka: '図',
  dokomade: 'まとめ1',
  chuumoku: 'まとめ2',
  kousatsu: '考察',
  genkai: '限界',
  anata: 'シール欄',
  refs: '文献',
  shaji: '謝辞',
};

/** 測って入りそうな 3 つを手で作る（流れは本物と同じ道で測られる） */
function arranges(s: Situation): ArrangeProposal[] {
  const g = s.geometry ?? {};
  const block = s.request?.about?.block;
  const cur = g.layout ?? '';
  const other = (g.presets ?? []).find((p) => p.layout.replace(/\s/g, '') !== cur.replace(/\s/g, ''));
  const small = [
    { block: 'refs' as const, scale: 0.8 },
    { block: 'shaji' as const, scale: 0.8 },
  ];
  const out: ArrangeProposal[] = [
    { label: '図を主役に', hint: '図を大きく。文献を小さく', why: '', layout: '', blockScale: small, typeScale: 0, figureMaxScale: 1.3 },
  ];
  if (block && block !== 'kekka') {
    out.push({
      label: `${BLOCK_JA[block] ?? 'ここ'}を大きく`.slice(0, 8),
      hint: `${BLOCK_JA[block] ?? 'ここ'}の文字を1.2倍に。文献を小さく`,
      why: '',
      layout: '',
      blockScale: [{ block: block as ArrangeProposal['blockScale'][number]['block'], scale: 1.2 }, { block: 'refs', scale: 0.75 }, { block: 'shaji', scale: 0.75 }],
      typeScale: 0,
      figureMaxScale: 0,
    });
  }
  if (other) out.push({ label: other.name.slice(0, 8), hint: 'レイアウトの型を変更', why: '', layout: other.layout, blockScale: [], typeScale: 0, figureMaxScale: 0 });
  out.push({ label: '文献を小さく', hint: '文献と謝辞を小さく。問いを大きく', why: '', layout: '', blockScale: [{ block: 'toi', scale: 1.1 }, { block: 'refs', scale: 0.7 }, { block: 'shaji', scale: 0.7 }], typeScale: 0, figureMaxScale: 0 });
  out.push({ label: 'すっきり', hint: '文字を1段小さく。図はそのまま', why: '', layout: '', blockScale: [], typeScale: 0.9, figureMaxScale: 0 });
  // 「全部大きく」: わざと入らない案を 1 つ先頭に（測って直させる道を、練習用でも通すため）
  if (/全部大きく/.test(s.request?.text ?? '')) {
    out.unshift({ label: '全部大きく', hint: '文字をすべて大きく', why: '', layout: '', blockScale: (['toi', 'houhou', 'kousatsu', 'genkai', 'dokomade', 'chuumoku'] as const).map((block) => ({ block, scale: 1.6 })), typeScale: 1.15, figureMaxScale: 1.3 });
  }
  return out.slice(0, 3);
}

/** 直しの一言への返事: 入らなかった配置を、控えめなものに入れかえる */
function revisedPlan(prev: DirectorPlan, report: string): DirectorPlan {
  const bad = new Set<number>();
  for (const m of report.matchAll(/^(\d+): (does not fit|fits only after|the layout|\w+ would be)/gm)) bad.add(Number(m[1]) - 1);
  const arranges = (prev.arranges ?? []).map((a, i) =>
    bad.has(i) ? { ...a, label: '少し大きく', hint: '問いと考察を少し大きく。文献を小さく', layout: '', blockScale: [{ block: 'toi' as const, scale: 1.1 }, { block: 'kousatsu' as const, scale: 1.05 }, { block: 'refs' as const, scale: 0.75 }], typeScale: 0, figureMaxScale: 0 } : a,
  );
  return { ...prev, arranges, say: bad.size ? '入る範囲で大きくしました' : prev.say };
}

function arrangePlan(s: Situation): DirectorPlan {
  return fullPlan({ kind: 'arrange', say: '配置を3通り考えました', themes: [], art: [], choices: [], arranges: arranges(s) });
}

function advicePlan(s: Situation): DirectorPlan {
  const g = s.geometry ?? {};
  const fig = g.blocks?.find((b) => b.id === 'kekka');
  const arr = arranges(s)[0];
  arr.why = g.overflowY != null && g.overflowY > 0 ? `下が${Math.round(g.overflowY)}pxはみ出しています` : fig ? `図が用紙の${Math.round(fig.area)}%です` : '図をもう少し大きくできます';
  const look = lookPlan({ ...s, request: { ...s.request, text: '' } }).themes[0];
  look.why = '見出しと本文の区切りが弱く見えます';
  const choice =
    (g.stickers ?? 0) === 0
      ? { label: 'イラストを置く', hint: 'タイトルの横に1つ', why: 'イラストがまだ1つもありません', followText: 'タイトルの横に置く、まぐろの握りのイラスト' }
      : { label: '色を落ち着かせる', hint: '全体を大人っぽく', why: '色の数が多く、目が散ります', followText: '落ち着いた大人っぽい感じ' };
  return fullPlan({
    kind: 'advice',
    say: '気になった点が3つあります',
    themes: [look],
    art: [],
    choices: [choice],
    arranges: [arr],
    order: ['arrange:0', 'theme:0', 'choice:0'],
  });
}

// ───── 描き役のにせもの ─────

function hexes(s: string): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (const m of s.matchAll(/#([0-9a-fA-F]{6})/g)) {
    const n = parseInt(m[1], 16);
    out.push([(n >> 16) & 255, (n >> 8) & 255, n & 255]);
  }
  return out;
}

/** すしらしい形を、透明の上に描く。題材の文字で形と色が決まる（ちがう注文は、ちがう絵になる） */
export async function mockPicture(brief: string, size = 512): Promise<string> {
  const stamp = /practice stamp shape: (circle|star|arrow)/.exec(brief)?.[1];
  if (stamp) return mockStamp(stamp, size);
  const r = new Raster(size, size);
  const h = hash(brief);
  const cols = hexes(brief);
  const main = cols[0] ?? [[192, 57, 43], [214, 120, 60], [222, 170, 40]][h % 3] as [number, number, number];
  const lineCol = cols[1] ?? [40, 34, 30];
  const thick = /boldly|thick|太/.test(brief) ? 14 : /lightly/.test(brief) ? 6 : 9;
  const cx = size / 2;
  const cy = size / 2;
  // 練習用: すし・湯のみ以外をたのまれたら、すしにせず、丸か四角の見本にする
  const sushiLike = /sushi|nigiri|maki|tea cup|noren|chopstick|clean/i.test(brief);
  const kind = sushiLike ? h % 4 : 4 + (h % 2);
  const rice: [number, number, number] = [246, 240, 226];
  const ell = (x: number, y: number, ex: number, ey: number, rx: number, ry: number) => ((x - ex) / rx) ** 2 + ((y - ey) / ry) ** 2 <= 1;
  const rrect = (x: number, y: number, x0: number, y0: number, x1: number, y1: number, rad: number) => {
    const qx = Math.max(x0 + rad - x, 0, x - (x1 - rad));
    const qy = Math.max(y0 + rad - y, 0, y - (y1 - rad));
    return x >= x0 && x <= x1 && y >= y0 && y <= y1 && qx * qx + qy * qy <= rad * rad;
  };
  const s = size / 512;
  if (kind === 0 || kind === 1) {
    // にぎり: しゃり + ねた
    const t = thick * s;
    r.fill((x, y) => rrect(x, y, cx - 170 * s - t, cy - 10 * s - t, cx + 170 * s + t, cy + 110 * s + t, 60 * s + t), lineCol);
    r.fill((x, y) => rrect(x, y, cx - 170 * s, cy - 10 * s, cx + 170 * s, cy + 110 * s, 60 * s), rice);
    const tilt = kind === 0 ? 0.12 : -0.18;
    const top = (x: number, y: number, grow: number) => ell(x, y + (x - cx) * tilt, cx, cy - 40 * s, 200 * s + grow, 70 * s + grow);
    r.fill((x, y) => top(x, y, t), lineCol, { x0: cx - 260 * s, y0: cy - 180 * s, x1: cx + 260 * s, y1: cy + 100 * s });
    r.fill((x, y) => top(x, y, 0), main, { x0: cx - 260 * s, y0: cy - 180 * s, x1: cx + 260 * s, y1: cy + 100 * s });
    const topBox = { x0: cx - 240 * s, y0: cy - 160 * s, x1: cx + 240 * s, y1: cy + 80 * s };
    for (let k = -2; k <= 2; k += 1) {
      r.fill((x, y) => Math.abs(x - (cx + k * 60 * s) - (y - cy) * 0.6) < 5 * s && top(x, y, -16 * s), [255, 255, 255], topBox);
    }
  } else if (kind === 2) {
    // 巻き: のり + しゃり + 具
    r.fill((x, y) => ell(x, y, cx, cy, 175 * s, 175 * s), lineCol);
    r.fill((x, y) => ell(x, y, cx, cy, 150 * s, 150 * s), rice);
    r.fill((x, y) => ell(x, y, cx, cy, 72 * s, 72 * s), main);
  } else if (kind === 4 || kind === 5) {
    // 見本の形（丸 / 角の丸い四角）。たのんだものの代わり
    const t = thick * s;
    const inShape = (x: number, y: number, g: number) =>
      kind === 4 ? ell(x, y, cx, cy, 170 * s + g, 170 * s + g) : rrect(x, y, cx - 160 * s - g, cy - 160 * s - g, cx + 160 * s + g, cy + 160 * s + g, 48 * s + g);
    r.fill((x, y) => inShape(x, y, t), lineCol);
    r.fill((x, y) => inShape(x, y, 0), main);
    r.fill((x, y) => ell(x, y, cx - 60 * s, cy - 60 * s, 40 * s, 28 * s), [255, 255, 255]);
  } else {
    // 湯のみ
    const t = thick * s;
    const cup = (x: number, y: number, g: number) => {
      const yy = (y - (cy - 150 * s)) / (300 * s);
      const half = (120 - 25 * yy) * s + g;
      return yy >= -g / (300 * s) && yy <= 1 + g / (300 * s) && Math.abs(x - cx) <= half;
    };
    r.fill((x, y) => cup(x, y, t), lineCol);
    r.fill((x, y) => cup(x, y, 0), main);
    r.fill((x, y) => Math.abs(y - (cy - 40 * s)) < 16 * s && cup(x, y, -t), rice);
  }
  return bytesToBase64(await encodePng(r));
}

/** スタンプの見本: 透明の上に、黒い線だけの形（星は中を白く塗って返す。本物でもあるので、線だけ残る道を通す） */
async function mockStamp(shape: string, size: number): Promise<string> {
  const r = new Raster(size, size);
  const at = (x: number, y: number): [number, number] => [x * size, y * size];
  const star = Array.from({ length: 10 }, (_, i) => {
    const a = (Math.PI * i) / 5 - Math.PI / 2;
    const q = i % 2 ? 0.16 : 0.35;
    return at(0.5 + Math.cos(a) * q, 0.52 + Math.sin(a) * q);
  });
  const lines: [number, number][][] =
    shape === 'star' ? [[...star, star[0]!]] : shape === 'arrow' ? [[at(0.17, 0.5), at(0.82, 0.5)], [at(0.6, 0.28), at(0.82, 0.5), at(0.6, 0.72)]] : [];
  const half = 0.025 * size;
  const near = (x: number, y: number) =>
    lines.some((l) =>
      l.slice(1).some((b, i) => {
        const a = l[i]!;
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
        return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy) <= half;
      }),
    );
  if (shape === 'star') {
    const inside = (x: number, y: number) =>
      star.reduce((c, a, i) => {
        const b = star[(i + 9) % 10]!;
        return a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0] ? !c : c;
      }, false);
    r.fill(inside, [255, 255, 255]);
  }
  r.fill((x, y) => (shape === 'circle' ? Math.abs(Math.hypot(x - size / 2, y - size / 2) - 0.33 * size) <= half : near(x, y)), [0, 0, 0]);
  return bytesToBase64(await encodePng(r));
}

// ───── にせの fetch ─────

export function createMockFetch(opts: MockOptions = {}): typeof fetch {
  const speed = opts.speed ?? 1;
  const f = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const signal = init?.signal ?? null;
    if (url.startsWith(ANTHROPIC_MODELS_URL)) {
      await wait(150 * speed, signal);
      return json({ data: [{ id: READER.model, type: 'model' }], has_more: false });
    }
    if (url.startsWith(OPENAI_MODELS_URL)) {
      await wait(150 * speed, signal);
      return json({ object: 'list', data: [{ id: PAINTER.model, object: 'model' }] });
    }
    const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<string, unknown>;
    if (url === ANTHROPIC_URL) {
      const messages = (body.messages ?? []) as { role: string; content: unknown }[];
      let plan: DirectorPlan;
      if (messages.length >= 3 && typeof messages[1].content === 'string') {
        // 見直し: 前の答えをそのまま返す（「もう十分よい」）
        await wait((700 + (hash(messages[1].content) % 600)) * speed, signal);
        plan = JSON.parse(messages[1].content) as DirectorPlan;
        const last = messages[messages.length - 1]?.content as { type: string; text?: string }[];
        const report = Array.isArray(last) ? (last.find((b) => b.type === 'text')?.text ?? '') : '';
        if (report.startsWith('Here is what happened')) plan = revisedPlan(plan, report);
      } else {
        const first = messages[0]?.content as { type: string; text?: string }[];
        const raw = first?.find((b) => b.type === 'text')?.text ?? '{}';
        const s = JSON.parse(raw.replace(/\n\nReminder:[\s\S]*$/, '')) as Situation;
        await wait((1100 + (hash(raw) % 900)) * speed, signal);
        plan = mockPlan(s);
      }
      return json({
        id: 'msg_mock',
        type: 'message',
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: '', signature: '' },
          { type: 'text', text: JSON.stringify(plan) },
        ],
        stop_reason: 'end_turn',
      });
    }
    if (url === OPENAI_URL) {
      const input0 = ((body.input ?? []) as { content: { type: string; text?: string }[] }[])[0];
      const brief = input0?.content.find((c) => c.type === 'input_text')?.text ?? '';
      await wait((1500 + (hash(brief) % 1500)) * speed, signal);
      const result = await mockPicture(brief);
      return json({ id: 'resp_mock', status: 'completed', output: [{ type: 'image_generation_call', status: 'completed', result }] });
    }
    return json({ error: { type: 'not_found_error' } }, 404);
  };
  return f as typeof fetch;
}
