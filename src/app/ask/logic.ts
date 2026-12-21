/**
 * 「ことばでたのむ」の画面側の純粋な処理（DOM にも store にもさわらない）。
 * Ask / AskResults と、そのテスト（logic.test.ts）が使う。
 */
import type { AiCard, AiOptions, AiRequest, AiTarget } from '../../contracts/ai.ts';
import type { AskAbout } from '../../contracts/app.ts';
import { FIGURE_SCALE, TYPE_SCALE, sanitizeTheme } from '../../contracts/design.ts';
import type { ThemeTokens } from '../../contracts/design.ts';
import { PART_NAMES } from '../../contracts/poster.ts';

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
  queued: '受けつけた。順番を待っている',
  working: '考えている',
  paused: '進行役の画面が開くと、続きから進む',
  error: 'うまくいかなかった。もう一度たのめる',
  arriving: '案がとどくのを待っている',
  refusedLead: 'それはここではできない。かわりに、こうできる',
  omakase: 'おまかせ',
} as const;

export function viewOf(req: AiRequest, options: AiOptions | undefined, helperAlive: boolean): RequestView {
  if (req.status === 'error') return { state: 'error', message: friendlyError(req.error) };
  if (req.status === 'done') {
    if (!options || !Array.isArray(options.cards)) return { state: 'arriving' };
    return options.refused ? { state: 'refused', options } : { state: 'done', options };
  }
  // 案が先に届いていたら、それを出す（状態の書きこみが遅れることがある）
  if (options && Array.isArray(options.cards) && options.cards.length > 0) return options.refused ? { state: 'refused', options } : { state: 'done', options };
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
  if (!card) return 'この案 について';
  // 欄の中の札は せまいので、短く（どの案かは、欄の上の一覧で光る）
  if (card.kind === 'image') return 'この絵 について';
  return 'この案 について';
}

export const ASSET_ABOUT_LABEL = 'この絵 について';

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
  title: '題目',
  heading: '見出し',
  label: 'ラベル',
  body: '本文',
  voice: '語り',
  panel: '囲み',
  card: 'カード',
  relation: '線と矢印',
  place: '行の札',
  paper: '紙と色',
};

/** 部分を指さしたときの札 */
export function partAbout(part: keyof typeof PART_NAMES): AskAbout {
  return { part, label: `${PART_SHORT[part] ?? PART_NAMES[part]} について` };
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
 * ためし中の帯に出すことば。帯は舞台の右下の道具とならぶので、20 字くらいまでにする
 * （くわしいこと — どれだけはみ出すか — は、パネルの目もりが言う）。
 */
export const TRIAL_LABEL_MAX = 21;
export function lookTrialLabel(name: string, lowered: number, fits: boolean | null, checking = false): string {
  const n = `「${short(name || '案', 8)}」`;
  if (checking) return `${n}大きさをはかっている`;
  if (fits === false) return `${n}小さくしてもはみ出す`;
  if (lowered > 0) return `${n}文字を${lowered}段小さく`;
  return `ふんいき${n}`;
}

export function presetTrialLabel(name: string, lowered: number, fits: boolean | null, checking = false): string {
  const n = short(name || 'ならべ方', 10);
  if (checking) return `${n}・はかっている`;
  if (fits === false) return `${n}・小さくしてもはみ出す`;
  if (lowered > 0) return `${n}・文字を${lowered}段小さく`;
  return `ならべ方「${n}」`;
}

/** 下げた段の数（0.05 きざみ） */
export function stepsDown(from: number, to: number): number {
  return Math.max(0, Math.round((from - to) / TYPE_SCALE.step));
}

/** 案のカードを数える（ひとことに使う） */
export function cardCount(o: AiOptions | undefined): number {
  return o && Array.isArray(o.cards) ? o.cards.length : 0;
}
