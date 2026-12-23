/**
 * 「ことばでたのむ」の画面側の純粋な処理（DOM にも store にもさわらない）。
 * Ask / AskResults と、そのテスト（logic.test.ts）が使う。
 */
import type { AiCard, AiOptions, AiRequest, AiTarget } from '../../contracts/ai.ts';
import type { AskAbout } from '../../contracts/app.ts';
import { FIGURE_SCALE, TYPE_SCALE, sanitizeTheme } from '../../contracts/design.ts';
import type { ThemeTokens } from '../../contracts/design.ts';
import { PART_NAMES, partNameOf } from '../../contracts/poster.ts';
import { bodyMmText } from '../../poster/fitplan.ts';

/** たのみごとの種類: ふんいき（見た目）か、絵か */
export type TargetKind = 'theme' | 'picture';

export function kindOf(t: AiTarget | string | undefined): TargetKind {
  return t === 'theme' ? 'theme' : 'picture';
}

/** いいねの id（store.toggleLike に渡す） */
export function optionLikeId(reqId: string, index: number): string {
  return `opt:${reqId}:${index}`;
}

/**
 * その欄に出すたのみごと（新しい順）。filter があれば、種類で分けるかわりにそれを使う。
 * 同じ時刻は id の大きいほうを新しいとみなす（push id は時刻順）。
 */
export function requestsFor(list: readonly AiRequest[], target: AiTarget, filter?: (r: AiRequest) => boolean): AiRequest[] {
  const want = kindOf(target);
  const keep = filter ?? ((r: AiRequest) => kindOf(r.target) === want);
  return list
    .filter((r) => !!r && typeof r.id === 'string' && keep(r))
    .slice()
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
}

/** 言葉だけの返事（あいさつ・質問への答えなど）か。cards は空のことがある */
export const isTalk = (o: AiOptions): boolean => o.talk === true;

/** 1 件のたのみごとが、いまどう見えるか */
export type RequestView =
  | { state: 'working'; note: string }
  /** 受けつけたが、進行役の画面が受けとれていない */
  | { state: 'paused' }
  | { state: 'error'; message: string }
  /** 終わったが、案がまだ届いていない */
  | { state: 'arriving' }
  | { state: 'done'; options: AiOptions }
  /** できないことだった（ほかのやり方をカードで出す） */
  | { state: 'refused'; options: AiOptions };

export const WORDS = {
  queued: '受け付けました。順番を待っています',
  working: '案を考えています…',
  paused: 'ホストがルームを開くと、続きから再開します',
  error: 'うまくいきませんでした',
  arriving: '案を受け取っています…',
  refusedLead: 'その操作はここではできません。代わりに、次のことができます',
  omakase: 'おまかせ',
} as const;

export function viewOf(req: AiRequest, options: AiOptions | undefined, helperAlive: boolean): RequestView {
  if (req.status === 'error') return { state: 'error', message: friendlyError(req.error) };
  if (req.status === 'done') {
    if (!options || !Array.isArray(options.cards)) return { state: 'arriving' };
    return options.refused ? { state: 'refused', options } : { state: 'done', options };
  }
  // 案が先に届いていたら、それを出す（状態の書きこみが遅れることがある）。言葉だけの返事は、カードが無くても返事
  if (options && Array.isArray(options.cards) && (options.cards.length > 0 || isTalk(options))) return options.refused ? { state: 'refused', options } : { state: 'done', options };
  if (!helperAlive) return { state: 'paused' };
  const note = typeof req.note === 'string' && req.note.trim() ? req.note.trim().slice(0, 40) : req.status === 'queued' ? WORDS.queued : WORDS.working;
  return { state: 'working', note };
}

/** こわい言い方・英語・長すぎる説明を、やさしい 1 文にする */
export function friendlyError(e: unknown): string {
  if (typeof e !== 'string') return WORDS.error;
  const t = e.trim();
  if (!t || t.length > 60 || /[A-Za-z]{4,}|error|failed|exception|undefined|null/i.test(t)) return WORDS.error;
  return t;
}

/**
 * 開いて見せるたのみごと（最大 5 件）。
 * 決まり: 自分で開いたもの（新しく開いた順）→ 新しい 2 件（自分で閉じたものは除く）。重ならないように 5 件まで。
 */
export const EXPANDED_MAX = 5;
export const EXPANDED_DEFAULT = 2;
export function expandedIds(newestFirst: readonly string[], opened: readonly string[], closed: ReadonlySet<string>): Set<string> {
  const exists = new Set(newestFirst);
  const order: string[] = [];
  for (const id of opened) if (exists.has(id) && !closed.has(id)) order.push(id);
  for (const id of newestFirst.slice(0, EXPANDED_DEFAULT)) if (!closed.has(id)) order.push(id);
  const out = new Set<string>();
  for (const id of order) {
    if (out.size >= EXPANDED_MAX) break;
    out.add(id);
  }
  return out;
}

// ───── 引きもどし ─────

const KEY_RE = /^[A-Za-z0-9_-]{1,64}$/;

function short(label: string, n = 10): string {
  const a = Array.from(label.trim());
  return a.length > n ? `${a.slice(0, n - 1).join('')}…` : a.join('');
}

export function cardAboutLabel(card: AiCard | undefined): string {
  if (!card) return 'この案について';
  // 欄の中の札は せまいので、短く（どの案かは、欄の上の一覧で光る）
  if (card.kind === 'image') return 'このイラストについて';
  return 'この案について';
}

export const ASSET_ABOUT_LABEL = 'このイラストについて';

/**
 * 引きもどされたもの → 何について言っているか。読めなければ null。
 * option = "reqId:番号"（DRAG_OPTION）、asset = 絵の id（DRAG_ASSET）。
 */
export function aboutFromDrop(kind: 'option' | 'asset', value: string, options: Readonly<Record<string, AiOptions>>): AskAbout | null {
  if (typeof value !== 'string') return null;
  if (kind === 'asset') return KEY_RE.test(value) ? { assetId: value, label: ASSET_ABOUT_LABEL } : null;
  const m = /^([A-Za-z0-9_-]{1,64}):(\d{1,2})$/.exec(value);
  if (!m) return null;
  const reqId = m[1]!;
  const index = Number(m[2]);
  const card = options[reqId]?.cards?.[index];
  if (!card) return null;
  if (card.kind === 'image') {
    return KEY_RE.test(card.assetId) ? { assetId: card.assetId, card: { reqId, index }, label: ASSET_ABOUT_LABEL } : null;
  }
  return { card: { reqId, index }, label: cardAboutLabel(card) };
}

/** 札に出す短い呼び名（欄の中で切れないように） */
export const PART_SHORT: Record<keyof typeof PART_NAMES, string> = {
  title: 'タイトル',
  heading: '見出し',
  label: '番号ラベル',
  body: '本文',
  voice: '協力者の言葉',
  // 「ブロックの枠について」では欄の札に入りきらない
  panel: 'ブロック',
  card: 'カード',
  relation: '線と矢印',
  place: '行ラベル',
  paper: '配色',
};

/** 部分を指さしたときの札 */
export function partAbout(part: keyof typeof PART_NAMES, scene = false): AskAbout {
  // 場面の図（scene）には、カードも線も行も無いので、見えているものの名前で言う
  const own = partNameOf(part, scene);
  const name = scene && (part === 'place' || own !== PART_NAMES[part]) ? own : PART_SHORT[part] ?? own;
  return { part, label: `${name}について` };
}

/**
 * その欄に、いまの「何について」を添えてよいか。
 * ふんいきの欄に絵、絵の欄に部分 などの、ほかの欄で付けたものは添えない。
 */
export function aboutFits(about: AskAbout | null | undefined, target: AiTarget, requests: readonly AiRequest[]): boolean {
  if (!about) return false;
  const kind = kindOf(target);
  if (about.card) {
    const req = requests.find((r) => r.id === about.card!.reqId);
    if (req) return kindOf(req.target) === kind;
  }
  if (about.assetId) return kind === 'picture';
  if (about.part) return kind === 'theme';
  return false;
}

// ───── 案 → ためす ─────

export interface Look {
  theme: ThemeTokens;
  typeScale?: number;
  figureMaxScale?: number;
}

const snap = (v: number, lo: number, hi: number, step: number) => Math.round(Math.min(hi, Math.max(lo, Math.round(v / step) * step)) * 100) / 100;

/** 見た目の案のカードを、当てられる形にする（どんな値が来ても読める範囲に収める）。theme でなければ null */
export function lookFromCard(card: AiCard | undefined, base: ThemeTokens): Look | null {
  if (!card || card.kind !== 'theme' || !card.tokens || typeof card.tokens !== 'object') return null;
  const look: Look = { theme: sanitizeTheme(card.tokens, base) };
  if (typeof card.typeScale === 'number' && Number.isFinite(card.typeScale) && card.typeScale > 0) look.typeScale = snap(card.typeScale, TYPE_SCALE.min, TYPE_SCALE.max, TYPE_SCALE.step);
  if (typeof card.figureMaxScale === 'number' && Number.isFinite(card.figureMaxScale) && card.figureMaxScale > 0)
    look.figureMaxScale = snap(card.figureMaxScale, FIGURE_SCALE.min, FIGURE_SCALE.max, 0.01);
  return look;
}

/**
 * プレビューの帯に出す言葉。帯の文字の欄は 16 字ぶん（半角は半分）なので、それに収める
 * （くわしいこと — どれだけはみ出すか — は、パネルの目もりが言う）。
 *
 * 文字サイズは「いま反映されている大きさ（from）」とくらべて、本文の mm で言う（仕上げのチェックと同じ物差し）。
 * 「◯段階」とは言わない（メンバーには段階が何か分からない）。
 */
export const TRIAL_LABEL_MAX = 16;

/** 同じ大きさとみなす差（0.05 きざみの値どうしをくらべる） */
const SAME = 1e-6;

/** 「文字10.6→10.1mm」。同じなら null */
function sizeDelta(from: number, to: number): string | null {
  if (!Number.isFinite(from) || !Number.isFinite(to) || Math.abs(from - to) < SAME) return null;
  const a = bodyMmText(from);
  const b = bodyMmText(to);
  return a === b ? null : `文字${a}→${b}mm`;
}

/** 何を替えるプレビューか（帯の言葉と、反映したときの履歴が言い分ける） */
export type LookWhat = 'style' | 'color' | 'font';
const WHAT_WORD: Record<LookWhat, string> = { style: 'スタイル', color: '色', font: 'フォント' };

export function lookTrialLabel(name: string, from: number, to: number, fits: boolean | null, checking = false, what: LookWhat = 'style'): string {
  // 名前のあとに何か添えるときは、名前を 5 字までにして場所をあける
  const brief = `「${short(name || '案', 5)}」`;
  if (checking) return `${brief}・サイズを確認中`;
  // 文字をいちばん小さくしても入りきらない（「はみ出します」だけでは、何をすればよいか分からない）
  if (fits === false) return `${brief}は収まりません`;
  const d = sizeDelta(from, to);
  if (d) return `${brief}・${d}`;
  return `${WHAT_WORD[what] ?? WHAT_WORD.style}「${short(name || '案', 8)}」`;
}

export function presetTrialLabel(name: string, from: number, to: number, fits: boolean | null, checking = false): string {
  const brief = short(name || 'レイアウト', 6);
  if (checking) return `${brief}・サイズを確認中`;
  if (fits === false) return `${brief}は収まりません`;
  const d = sizeDelta(from, to);
  // 記号の並びに見えないよう、文字の大きさはかっこに入れて添える（「縦・図が中央（文字10.6→9.0mm）」）
  if (d) return `${brief}（${d}）`;
  return `レイアウト「${short(name || 'レイアウト', 8)}」`;
}

/** 反映したときのお知らせ（いま反映されている大きさ from → 反映する大きさ to）。同じなら null */
export function sizeChangeText(from: number, to: number): string | null {
  if (!Number.isFinite(from) || !Number.isFinite(to) || Math.abs(from - to) < SAME) return null;
  const a = bodyMmText(from);
  const b = bodyMmText(to);
  if (a === b) return null;
  return to < from ? `用紙に収まるように、文字サイズを小さくしました（${a}→${b}mm）` : `用紙に余裕があるので、文字サイズを大きくしました（${a}→${b}mm）`;
}

/** 下げた段の数（0.05 きざみ） */
export function stepsDown(from: number, to: number): number {
  return Math.max(0, Math.round((from - to) / TYPE_SCALE.step));
}

/** 案のカードを数える（ひとことに使う） */
export function cardCount(o: AiOptions | undefined): number {
  return o && Array.isArray(o.cards) ? o.cards.length : 0;
}
