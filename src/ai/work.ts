/**
 * 1 つのたのみごとを、カード（AiOptions）にするまで。
 *
 *   よみとる（読みとり役）→ 見た目の案なら: 色の手直し → 安全弁 → 大きさ → 紙におさまるか → 見直し
 *                          → 絵なら: 描き役に描かせる → 切り抜きの道具で 3 つの大きさ → 素材だな
 *                          → 読みとりの案・ことわりなら: そのままカード
 *
 * 内容包には触れない（このファイルからは読めない）。外へ出す絵は、部屋の絵と、ダミーで描いたポスターだけ。
 */
import { TALK_MAX, madeStampTag } from '../contracts/ai.ts';
import type { AiCard, AiOptions, AiRequest } from '../contracts/ai.ts';
import type { CutoutApi, CutoutResult, LoadedImage } from '../contracts/assets.ts';
import type { BlockId, ContentPack } from '../contracts/content.ts';
import type { DesignState, ThemeTokens } from '../contracts/design.ts';
import {
  FIGURE_SCALE,
  GAP,
  POSTER_PAD,
  POSTER_SIZE,
  SLOT_IDS,
  TYPE_SCALE,
  blockMinWidth,
  figureSkinOf,
  clampNum,
  layoutLeaves,
  normalizeBlockScale,
  normalizeLayout,
  participantSushi,
  sanitizeTheme,
} from '../contracts/design.ts';
import { packFor } from '../content/orientation.ts';
import { presetsFor } from '../presets/layouts.ts';
import type { PosterAssets, PosterMetrics, PosterProbe } from '../contracts/poster.ts';
import { PART_TOKENS } from '../contracts/poster.ts';
import { SUSHI_LABEL } from '../contracts/room.ts';
import type { RoomStore } from '../contracts/store.ts';
import { AiFailure, codeOf } from './errors.ts';
import type { FailureCode } from './errors.ts';
import { flattenRef } from './flatten.ts';
import { inspectPng } from './gate.ts';
import type { GateMeasure, GateVerdict } from './gate.ts';
import type { CallTuning } from './http.ts';
import { formatLayout, leafProblems, parseLayout } from './layoutText.ts';
import { carriesPackText, maskPack } from './mask.ts';
import { cut, checkPlan, parseOrder } from './plan.ts';
import type { CheckedPlan } from './plan.ts';
import { base64ToBytes, blobToBase64 } from './png.ts';
import { AUTO_POSTER_LABEL } from './prompts.auto.ts';
import type { ArrangeProposal, ArtJob, DirectorPlan, LookProposal } from './prompts.ts';
import { ART_REPERTOIRE, IMAGE_LABELS, STAMP_PAINT, STAMP_READER, STAMP_STYLE, TEXT_LIMITS } from './prompts.ts';
import { compositionOf } from '../poster/scene/skin.ts';
import { repairColors } from './repair.ts';
import { smallTalk } from './smalltalk.ts';
import type { SmallTalk } from './smalltalk.ts';
import type { ImageBlock, LabelledImage, ReaderMessage } from './services.ts';
import { arrangeMessages, callPainter, callReader, dataUrlBlock, firstMessage, painterBody, pngBlock, readerBody, reviewMessages } from './services.ts';

/**
 * 進みぐあい（ホストが書き、全員の画面に出る）。
 * 画面は、この文から数字を読み取らないこと（描いている数は drawingProgress で文から取り出せるが、
 * 値として渡す口は AiRequest に無い。報告に書いた）。
 */
export const NOTE = {
  waiting: '順番を待っています…',
  reading: 'ポスターを見ています…',
  thinking: '3つの案を考えています…',
  checking: '実際に適用して確認しています…',
  fitting: '用紙に収まるか確認しています…',
  /** スタンプ（ポスターは見ないので、reading・thinking は出さない） */
  shaping: '形を考えています…',
  drawing: (done: number, all: number) => `描いています（${done}/${all}）`,
} as const;

/** その場で返せる言葉（あいさつ・テストなど）なら、返事。どこにも送らない */
export const localTalk = (req: Pick<AiRequest, 'target' | 'text'>): SmallTalk | null => (req.target === 'auto' ? smallTalk(req.text) : null);

/** 受けたときに最初に出す文（その場で返すものには出さない） */
export const firstNote = (req: Pick<AiRequest, 'target' | 'text'>): string => (localTalk(req) ? '' : req.target === 'stamp' ? NOTE.shaping : NOTE.reading);

/** NOTE.drawing の文から、描き終えた数と全体の数を取り出す（画面の側が文の形に頼らずに済むように） */
export function drawingProgress(note: string | null | undefined): { done: number; all: number } | null {
  const m = /^描いています（(\d+)\/(\d+)）$/.exec(note ?? '');
  return m ? { done: Number(m[1]), all: Number(m[2]) } : null;
}

export const SAY_DEFAULT = {
  themes: '3つの案',
  art: 'イラストの案',
  arrange: '配置の案',
  advice: '気になった点をまとめました',
  choices: 'どれのことですか？',
  refuse: '文章はここでは変更できません',
  talk: 'ポスターの見た目のことなら、言葉でどうぞ。',
} as const;

/** アドバイスの数が分かっているとき */
export const sayAdvice = (n: number) => `気になった点が${n}つあります`;

/** 一部のイラストだけ描けたとき */
export const sayPartial = (n: number) => `${n}つだけ描けました`;

export interface WorkContext {
  store: RoomStore;
  cutout: CutoutApi;
  probe: PosterProbe | null;
  themes: ThemeTokens[];
  readerFetch: typeof fetch;
  painterFetch: typeof fetch;
  anthropicKey: string;
  openaiKey: string;
  reader: CallTuning;
  painter: CallTuning;
  /** 描き役を同時に呼ぶ数の上限（部屋全体で共有） */
  painterSlot: <T>(fn: () => Promise<T>, signal: AbortSignal) => Promise<T>;
  /** 進んでいることを書く */
  note: (text: string) => void;
  signal: AbortSignal;
  /** ポスターを描いて測る 1 回の上限（ms） */
  probeTimeoutMs: number;
  /** 絵を素材だなに入れた（カードにする前）。止まったあとに届いたものは、呼ぶ側が片づける */
  onSaved: (card: Extract<AiCard, { kind: 'image' }>) => void;
  /** 指さした絵の画面用の画像が届くまで待つ上限（ms） */
  pointedWaitMs: number;
  /** 画風の見本の参照（白地の絵）を読む。読めなければ null */
  loadSample: (id: string, signal: AbortSignal) => Promise<string | null>;
  /** 門番が測った値を知らせる（確かめ用。無くてよい） */
  onGate?: (info: GateInfo) => void;
  /** いま部屋で見せている内容包（本物かもしれない。外へは出さない。測るだけに使う）。無ければダミーで測る */
  pack?: () => ContentPack | null;
}

/**
 * 1 つのたのみごとで使う内容包。
 *   real … 数字を測る（外へ出さない）。無ければ undefined = ダミー
 *   out  … 外へ出す絵を描く（real をマスクしたもの）。マスクできなければ undefined = ダミー
 */
export interface Packs {
  real: ContentPack | undefined;
  out: ContentPack | undefined;
  /** out がマスクした内容包か（絵の札を選ぶ） */
  masked: boolean;
}

function packNow(ctx: Pick<WorkContext, 'pack'>): ContentPack | null {
  try {
    return ctx.pack?.() ?? null;
  } catch {
    return null;
  }
}

/** 部屋で見せている、マスクしていない内容包（render が、これで絵を作らないため。見本も、直した文が重なっていることがあるので同じ） */
const realPacks = new WeakSet<ContentPack>();

/**
 * 送る直前の確かめ: 道具が組んだ文字の中に、内容包の本文が入っていたら、送らずに止める。
 * メンバーが自分で入力した文字（リクエストの言葉・イラストの名前）は見ない。
 * 公開の見本（kind: 'dummy'）には掛けない: 守るものが無く、置き文字も同じすしの言葉なので、たまたまの一致で止まるため。
 */
function assertClean(built: unknown, pack: ContentPack | null | undefined): void {
  if (pack && pack.kind !== 'dummy' && carriesPackText(typeof built === 'string' ? built : JSON.stringify(built), pack)) throw new AiFailure('bad-request');
}

export function packsOf(ctx: Pick<WorkContext, 'pack'>): Packs {
  const real = packNow(ctx);
  if (!real) return { real: undefined, out: undefined, masked: false };
  realPacks.add(real);
  const out = maskPack(real);
  return { real, out: out ?? undefined, masked: !!out };
}

/** 門番が 1 枚ごとに測った値 */
export interface GateInfo {
  reqId: string;
  label: string;
  job: ArtJob['job'];
  attempt: 1 | 2;
  /** 測れなかった（PNG が読めない）ときは null */
  measure: GateMeasure | null;
  /** 膜を取ったとき: 取ったあとの値と、しきい値 */
  after?: GateMeasure;
  lo?: number;
  hi?: number;
  verdict: GateVerdict | 'unreadable';
  /** この 1 枚を使ったか（false なら描き直し、2 回目なら失敗） */
  used: boolean;
}

const alive = (ctx: WorkContext) => {
  if (ctx.signal.aborted) throw new AiFailure('stopped');
};

// ───── デザインの要約（内容包の文字は入れない） ─────

type Tokens = Omit<ThemeTokens, 'v' | 'id' | 'name'>;
const tokensOf = (t: ThemeTokens): Tokens => {
  const { v: _v, id: _id, name: _name, ...rest } = t;
  // 図の形は、書いていないテーマでも「いま実際に描かれている形」を渡す
  return { ...rest, figure: { skin: figureSkinOf(t) } };
};

export interface Basis {
  /** 続きの元になる見た目（部屋の今の見た目か、引きもどした案） */
  theme: ThemeTokens;
  typeScale: number;
  figureMaxScale: number;
  /** 引きもどした絵（あれば） */
  assetId: string | null;
}

export function basisOf(store: RoomStore, req: AiRequest): Basis {
  const d = store.design.peek();
  const basis: Basis = { theme: d.theme, typeScale: d.type.scale, figureMaxScale: d.figure.maxScale, assetId: req.about?.assetId ?? null };
  const ref = req.about?.card;
  if (ref) {
    const card = store.options.peek()[ref.reqId]?.cards?.[ref.index];
    if (card?.kind === 'theme') {
      basis.theme = sanitizeTheme(card.tokens, d.theme);
      if (typeof card.typeScale === 'number') basis.typeScale = card.typeScale;
      if (typeof card.figureMaxScale === 'number') basis.figureMaxScale = card.figureMaxScale;
    } else if (card?.kind === 'image' && !basis.assetId) {
      basis.assetId = card.assetId;
    }
  }
  return basis;
}

function posterAssets(store: RoomStore): PosterAssets {
  return {
    src: (id) => {
      try {
        return store.assetSrc(id).peek();
      } catch {
        return null;
      }
    },
    meta: (id) => store.assets.peek().find((a) => a.id === id) ?? null,
  };
}

export function withLook(d: DesignState, theme: ThemeTokens, typeScale: number, figureMaxScale: number): DesignState {
  return { ...d, theme, type: { scale: typeScale }, figure: { maxScale: figureMaxScale } };
}

/** 描いて測る。こけても・止まっても、null を返す（測れなかったものとして進む） */
/**
 * 描いて測る。pack を省くとダミーの内容包。
 * 外へ出す絵（png: true）は、必ず Packs.out（マスクしたもの）かダミーで描くこと。本物（Packs.real）では png を作らない。
 */
async function render(ctx: WorkContext, design: DesignState, png: boolean, pack?: ContentPack): Promise<{ metrics: PosterMetrics | null; png: Blob | null }> {
  if (!ctx.probe) return { metrics: null, png: null };
  alive(ctx);
  // 外へ出す絵を、本物の文章では作らない（呼び方をまちがえても、絵なしになるだけ）
  if (png && pack && realPacks.has(pack)) png = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const out = await Promise.race([
      ctx.probe.render(design, pack ? { pack, assets: posterAssets(ctx.store), png } : { assets: posterAssets(ctx.store), png }),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ctx.probeTimeoutMs);
      }),
    ]);
    alive(ctx);
    if (!out) return { metrics: null, png: null };
    return { metrics: out.metrics ?? null, png: out.png instanceof Blob ? out.png : null };
  } catch (e) {
    if (e instanceof AiFailure) throw e;
    return { metrics: null, png: null };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function pngImage(b: Blob | null): Promise<ImageBlock | null> {
  if (!b) return null;
  try {
    const data = await blobToBase64(b);
    return data.length > 100 ? pngBlock(data) : null;
  } catch {
    return null;
  }
}

/** 部屋に保存した画風の文は 600 字で切れる。持ち札の文の途中までなら、元の全文に戻す（末尾の決まりを落とさない） */
export function fullStyleText(style: { label: string; promptEn: string }): string {
  const r = ART_REPERTOIRE.find((x) => x.label === style.label);
  return r && style.promptEn.length >= 100 && r.style.startsWith(style.promptEn) ? r.style : style.promptEn;
}

/** 協力者 3 人の、いまの呼び名。決まったすしの名前（SUSHI_LABEL）だけで、内容包の文字そのものは入らない */
export function sushiNamesOf(d: DesignState, pack: ContentPack | null): Record<'A' | 'B' | 'C', string> {
  const k = participantSushi(d, pack);
  return { A: SUSHI_LABEL[k.A], B: SUSHI_LABEL[k.B], C: SUSHI_LABEL[k.C] };
}

/** 構図の名前（描く側の basho・ichiran・koma を、読みとり役の言葉で） */
const LAYOUT_WORD = { basho: 'columns', ichiran: 'list', koma: 'manga panels' } as const;

/**
 * 図についての言い方（読みとり役が、ほかの形の図の言葉を使わないように）。渡すのは、形の種類・いまの構図・決まった言葉だけ。
 * scene = 場面の図（場所・項目・ひとこと・注。帯があるのは 3 列の構図だけで、ほかは場所のあいだの矢印）、
 * cards = もとの図（カード・線・行）。図が無い・分からないときは null。
 */
export function diagramOf(d: Pick<DesignState, 'orientation'>, pack: ContentPack | null | undefined, theme: ThemeTokens) {
  const fig = pack ? packFor(pack, d.orientation).blocks.kekka : null;
  if (!fig) return null;
  if ('form' in fig && fig.form === 'scene') {
    const comp = compositionOf(figureSkinOf(theme), d.orientation === 'portrait');
    return {
      form: 'scene' as const,
      layoutNow: LAYOUT_WORD[comp],
      words: { place: '場所', relation: comp === 'basho' ? '帯' : '場所のあいだの矢印', card: '項目・注', heading: 'ひとこと', label: '札', voice: '協力者の言葉' },
      skinWorks: true,
    };
  }
  return { form: 'cards' as const, words: { place: '行', relation: '線・矢印', card: 'カード', voice: '協力者の言葉' }, skinWorks: false };
}

/** 指さした部分で変えてよい値。場面の図の部品なら、図の形も */
function partTokensOf(part: NonNullable<NonNullable<AiRequest['about']>['part']>, scene: boolean) {
  const base = PART_TOKENS[part];
  if (!base) return null;
  return scene && (part === 'card' || part === 'relation' || part === 'place') ? { ...base, tokens: ['figure.skin', ...base.tokens] } : base;
}

export function situationOf(store: RoomStore, req: AiRequest, basis: Basis, metrics: PosterMetrics | null, pack: ContentPack | null = null) {
  const d = store.design.peek();
  const assets = store.assets.peek();
  const labelOf = (id: string) => assets.find((a) => a.id === id)?.label ?? 'イラスト';
  const slots: Record<string, string> = {};
  for (const [slot, id] of Object.entries(d.slots)) if (id) slots[slot] = labelOf(id);
  const style = store.artStyle.peek();
  const about = req.about ? { ...req.about } : null;
  if (about && basis.assetId && !about.assetId) about.assetId = basis.assetId;
  const diagram = diagramOf(d, pack, basis.theme);
  return {
    request: { text: req.text, target: req.target, about },
    partTokens: req.about?.part ? partTokensOf(req.about.part, diagram?.form === 'scene') : null,
    design: {
      orientation: d.orientation,
      themeName: basis.theme.name,
      theme: tokensOf(basis.theme),
      diagram,
      artStyle: style ? { label: style.label, promptEn: fullStyleText(style) } : null,
      participantSushi: sushiNamesOf(d, pack),
      slots,
      assetLabels: assets.slice(0, 40).map((a) => a.label),
      typeScale: basis.typeScale,
      figureMaxScale: basis.figureMaxScale,
      metrics: metrics
        ? { overflowY: Math.round(metrics.overflowY), minBodyMm: Math.round(metrics.minBodyMm * 10) / 10, fitShrunk: metrics.fit?.shrunk ?? 0 }
        : null,
    },
  };
}

/** 指さした絵の、画面用の画像（届くまで少し待つ。届かなければ小さい見本） */
async function pointedImage(ctx: WorkContext, assetId: string | null): Promise<ImageBlock | null> {
  if (!assetId) return null;
  const meta = ctx.store.assets.peek().find((a) => a.id === assetId);
  if (!meta) return null;
  let url: string | null = null;
  try {
    const sig = ctx.store.assetSrc(assetId);
    const t0 = Date.now();
    for (;;) {
      alive(ctx);
      url = sig.peek();
      if ((url && url !== meta.thumb) || Date.now() - t0 > ctx.pointedWaitMs) break;
      await new Promise((r) => setTimeout(r, 50));
    }
  } catch (e) {
    if (e instanceof AiFailure) throw e;
    url = null;
  }
  return dataUrlBlock(url || meta.thumb);
}

// ───── 読みとり ─────

async function ask(ctx: WorkContext, messages: ReaderMessage[], effort?: string): Promise<{ text: string; checked: CheckedPlan | null } | null> {
  alive(ctx);
  try {
    const text = await callReader(ctx.readerFetch, ctx.anthropicKey, readerBody(ctx.themes, messages, effort), ctx.reader, ctx.signal);
    return { text, checked: checkPlan(text) };
  } catch (e) {
    // 形のおかしい返事（途中で切れた等）は、もう一度たのむ側で扱う
    if (e instanceof AiFailure && e.code === 'bad-answer') return null;
    throw e;
  }
}

// ───── 見た目の案 ─────

const snapType = (v: number) => clampNum(Math.round(v / TYPE_SCALE.step) * TYPE_SCALE.step, TYPE_SCALE.min, TYPE_SCALE.max, 1);
const round2 = (v: number) => Math.round(v * 100) / 100;

interface Look {
  label: string;
  hint: string;
  why: string;
  theme: ThemeTokens;
  typeScale: number;
  figureMaxScale: number;
  png: Blob | null;
}

/**
 * 案の図の形。書いてあればそれ。書いていないとき、書体と形の骨組みがいまと同じ（= 少しの調整の案）なら、いまの形のまま。
 * それ以外（新しいスタイル）は空で返し、sanitizeTheme がスタイルから決める。知らない値も sanitizeTheme が落とす。
 */
function skinFor(t: LookProposal['tokens'], base: ThemeTokens): string {
  const own = (t.figure as { skin?: unknown } | undefined)?.skin;
  if (typeof own === 'string' && own) return own;
  const bones = (x: Partial<ThemeTokens>) => JSON.stringify([x.fonts?.title, x.fonts?.body, x.shape?.radius, x.shape?.line, x.shape?.strong, x.shape?.stroke, x.panel]);
  return bones(t) === bones(base) ? figureSkinOf(base) : '';
}

/**
 * 案を形にする。紙からのはみ出しは、ダミーの内容包で測る。本物の文字とは長さがちがうので、
 * 「いまの見た目よりはみ出しが増えた分」だけを直す（いまの見た目のはみ出しは allowance として見のがす）。
 */
async function shapeLook(
  ctx: WorkContext,
  req: AiRequest,
  basis: Basis,
  p: LookProposal,
  index: number,
  wantPng: boolean,
  allowance: number,
  /** 描く内容包（外へ出す絵になるので Packs.out。undefined = ダミー） */
  pack: ContentPack | undefined,
): Promise<Look> {
  const label = cut(p.label, TEXT_LIMITS.label);
  const raw = { ...p.tokens, figure: { skin: skinFor(p.tokens, basis.theme) }, v: 1, id: `x-${req.id}-${index}`, name: cut(p.label, 12) };
  const theme = sanitizeTheme(repairColors(raw, basis.theme), basis.theme);
  let typeScale = p.typeScale > 0 ? round2(snapType(p.typeScale)) : basis.typeScale;
  const figureMaxScale = p.figureMaxScale > 0 ? round2(clampNum(p.figureMaxScale, FIGURE_SCALE.min, FIGURE_SCALE.max, basis.figureMaxScale)) : basis.figureMaxScale;
  const d = ctx.store.design.peek();
  let r = await render(ctx, withLook(d, theme, typeScale, figureMaxScale), wantPng, pack);
  const over = (m: PosterMetrics | null) => !!m && m.overflowY > allowance;
  if (over(r.metrics)) {
    if (typeScale > basis.typeScale) {
      typeScale = basis.typeScale;
      r = await render(ctx, withLook(d, theme, typeScale, figureMaxScale), wantPng, pack);
    }
    for (let k = 0; k < 8 && over(r.metrics) && typeScale > TYPE_SCALE.min + 1e-9; k += 1) {
      typeScale = round2(snapType(typeScale - TYPE_SCALE.step));
      r = await render(ctx, withLook(d, theme, typeScale, figureMaxScale), wantPng, pack);
    }
  }
  return { label, hint: cut(p.hint, TEXT_LIMITS.hint), why: cut(p.why ?? '', TEXT_LIMITS.why), theme, typeScale, figureMaxScale, png: r.png };
}

function lookCards(looks: Look[], d: DesignState): AiCard[] {
  return looks.map((l) => {
    const card: Extract<AiCard, { kind: 'theme' }> = { kind: 'theme', label: l.label || l.theme.name, tokens: l.theme };
    if (l.hint) card.hint = l.hint;
    if (l.why) card.why = l.why;
    if (Math.abs(l.typeScale - d.type.scale) > 1e-6) card.typeScale = l.typeScale;
    if (Math.abs(l.figureMaxScale - d.figure.maxScale) > 1e-6) card.figureMaxScale = l.figureMaxScale;
    return card;
  });
}

async function doLooks(
  ctx: WorkContext,
  req: AiRequest,
  basis: Basis,
  plan: DirectorPlan,
  first: { message: ReaderMessage; answer: string },
  baseline: PosterMetrics | null,
  packs: Packs,
): Promise<AiOptions> {
  // いまの見た目のはみ出し（少しの測りの揺れも見のがす）
  const allowance = Math.max(0, baseline?.overflowY ?? 0) + 8;
  ctx.note(NOTE.checking);
  const wantPng = !!ctx.probe;
  let looks: Look[] = [];
  for (let i = 0; i < plan.themes.length; i += 1) looks.push(await shapeLook(ctx, req, basis, plan.themes[i], i, wantPng, allowance, packs.out));
  let say = plan.say;
  const pngs = (await Promise.all(looks.map((l) => pngImage(l.png)))).filter((b): b is ImageBlock => b !== null);
  if (looks.length === 3 && pngs.length === 3) {
    let review: { text: string; checked: CheckedPlan | null } | null = null;
    try {
      review = await ask(ctx, reviewMessages(first.message, first.answer, pngs));
    } catch (e) {
      // 見直しがこけたら、最初の答えを使う（止められたときだけは止まる）
      if (codeOf(e) === 'stopped' || ctx.signal.aborted) throw new AiFailure('stopped');
      review = null;
    }
    const rp = review?.checked;
    if (rp && rp.plan.kind === 'themes' && rp.complete) {
      const next: Look[] = [];
      for (let i = 0; i < rp.plan.themes.length; i += 1) next.push(await shapeLook(ctx, req, basis, rp.plan.themes[i], i, false, allowance, packs.out));
      looks = next;
      if (rp.plan.say) say = rp.plan.say;
    }
  }
  return { reqId: req.id, say: cut(say || SAY_DEFAULT.themes, TEXT_LIMITS.say), cards: lookCards(looks, ctx.store.design.peek()), at: ctx.store.now() };
}

// ───── 絵 ─────

const styleKey = (v: string) => cut(v, 24).normalize('NFKC').replace(/\s/g, '');

/** 仕事の画風が、部屋の画風か（名前で見る。名前が空なら、部屋の画風のつもりとみなす） */
export function inRoomStyle(job: Pick<ArtJob, 'styleLabel'>, style: { label: string } | null | undefined): boolean {
  if (!style) return false;
  return !styleKey(job.styleLabel) || styleKey(job.styleLabel) === styleKey(style.label);
}

/**
 * 描き役に添える参照。どれも白地にのせた不透明の絵（長辺 1024px まで）にしてから渡す
 * （透明つきのまま渡すと、返ってくる絵の透明がこわれる）。
 *   COMPANION … 画風を決めた絵（anchorAssetId。今も一覧にあれば）。無ければ画風の見本（sampleId）。どちらも無ければ添えない
 *   EDIT      … 直す絵だけ
 *   FINISH    … 清書する絵（写真の下書き）と、画風を決めた絵か見本（あれば）
 * 言葉で画風を名指しされて、仕事の画風が部屋の画風とちがうときは、部屋の手本を添えない（添えると、部屋の画風に引っぱられる）
 */
async function refsFor(ctx: WorkContext, job: ArtJob, basis: Basis): Promise<string[]> {
  const exists = (id: string | null | undefined): id is string => !!id && ctx.store.assets.peek().some((a) => a.id === id);
  const flat = async (url: string | null): Promise<string | null> => {
    if (!url) return null;
    alive(ctx);
    const out = await flattenRef(url);
    alive(ctx);
    return out;
  };
  const load = async (id: string): Promise<string | null> => {
    alive(ctx);
    const url = await ctx.store.loadOrig(id);
    alive(ctx);
    return flat(typeof url === 'string' && url.startsWith('data:image/') ? url : null);
  };
  const style = ctx.store.artStyle.peek();
  const anchorId = style?.anchorAssetId;
  const sampleId = style?.sampleId;
  /** 画風の手本: 決めた絵が今もあればそれ、無ければ見本。読めなければ添えない（落とさない） */
  const styleRef = async (): Promise<string | null> => {
    if (!inRoomStyle(job, style)) return null;
    if (exists(anchorId)) {
      const a = await load(anchorId);
      if (a) return a;
    }
    if (!sampleId) return null;
    let url: string | null = null;
    try {
      url = await ctx.loadSample(sampleId, ctx.signal);
    } catch {
      url = null;
    }
    return flat(url);
  };
  const about = async () => (exists(basis.assetId) ? await load(basis.assetId) : null);
  switch (job.job) {
    case 'NEW':
      return [];
    case 'COMPANION': {
      const a = await styleRef();
      return a ? [a] : [];
    }
    case 'EDIT': {
      const a = await about();
      if (!a) throw new AiFailure('no-asset');
      return [a];
    }
    case 'FINISH': {
      const a = await about();
      if (!a) throw new AiFailure('no-asset');
      // 清書する絵そのものが画風を決めた絵なら、2 枚目は添えない（同じ絵を 2 回渡さない）
      const b = anchorId && anchorId === basis.assetId && exists(anchorId) ? null : await styleRef();
      return b ? [a, b] : [a];
    }
  }
}

/**
 * 1 枚描かせて、門番を通す（判定は gate.ts）。
 *   ok・cleaned（うすい膜を取った）… そのまま使う（膜を取ったときは、取ったあとの絵を使う）
 *   clipped（端で切れている）… 1 回目は描き直し、2 回目はそのまま使う（使える絵を失敗にしない）
 *   broken・読めない … 1 回目は描き直し、2 回目は失敗（bad-picture）。こわれた絵は一覧に入れない
 * 描き直しは、同じ注文でもう 1 回だけ。
 */
async function paintChecked(ctx: WorkContext, req: AiRequest, job: ArtJob, refs: string[]): Promise<Uint8Array> {
  const body = painterBody(job, refs);
  for (const attempt of [1, 2] as const) {
    const b64 = await ctx.painterSlot(() => callPainter(ctx.painterFetch, ctx.openaiKey, body, ctx.painter, ctx.signal), ctx.signal);
    alive(ctx);
    let bytes: Uint8Array | null = null;
    try {
      bytes = base64ToBytes(b64);
    } catch {
      bytes = null;
    }
    const r = bytes ? await inspectPng(bytes) : null;
    alive(ctx);
    const verdict = r ? r.verdict : 'unreadable';
    const used = !!r && (verdict === 'ok' || verdict === 'cleaned' || (verdict === 'clipped' && attempt === 2));
    try {
      const info: GateInfo = { reqId: req.id, label: job.label, job: job.job, attempt, measure: r?.measure ?? null, verdict, used };
      if (r?.after) Object.assign(info, { after: r.after, lo: r.lo, hi: r.hi });
      ctx.onGate?.(info);
    } catch {
      /* 知らせる側がこけても、描く道は止めない */
    }
    if (used && r) return r.bytes;
  }
  throw new AiFailure('bad-picture');
}

/** 何枚かを同時に描かせて、できた順に数を知らせる。1 枚もできなければ失敗 */
async function paintAll(ctx: WorkContext, jobs: ArtJob[], one: (job: ArtJob, i: number) => Promise<AiCard>): Promise<AiCard[]> {
  let settled = 0;
  ctx.note(NOTE.drawing(0, jobs.length));
  const results = await Promise.allSettled(
    jobs.map(async (job, i) => {
      try {
        return await one(job, i);
      } finally {
        settled += 1;
        if (!ctx.signal.aborted) ctx.note(NOTE.drawing(settled, jobs.length));
      }
    }),
  );
  alive(ctx);
  const cards = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  if (cards.length === 0) {
    const codes = new Set<FailureCode>(results.map((r) => (r.status === 'rejected' ? codeOf(r.reason) : 'bad-answer')));
    if (codes.has('stopped')) throw new AiFailure('stopped');
    throw new AiFailure(codes.size === 1 ? [...codes][0] : 'no-picture');
  }
  return cards;
}

async function doArt(ctx: WorkContext, req: AiRequest, basis: Basis, plan: DirectorPlan): Promise<AiOptions> {
  // 絵を引きもどしてたのんだ（about.assetId）のに、読みとり役が NEW / COMPANION にしてきたときは、
  // その絵をもとに直す（EDIT）。そうしないと、直したい絵が描き役に渡らない（見本の絵だけが渡る）
  const fromAsset = !!basis.assetId && ctx.store.assets.peek().some((a) => a.id === basis.assetId);
  const room = ctx.store.artStyle.peek();
  const jobs = plan.art.map((j) => {
    if (fromAsset && (j.job === 'NEW' || j.job === 'COMPANION')) return { ...j, job: 'EDIT' as const };
    // 部屋とちがう画風の COMPANION は、合わせる相手がいない（手本を添えない）ので NEW として描かせる
    if (j.job === 'COMPANION' && room && !inRoomStyle(j, room)) return { ...j, job: 'NEW' as const };
    return j;
  });
  const cards = await paintAll(ctx, jobs, async (job) => {
    const refs = await refsFor(ctx, job, basis);
    const bytes = await paintChecked(ctx, req, job, refs);
    let images;
    try {
      images = await ctx.cutout.fromImage(new Blob([bytes as BlobPart], { type: 'image/png' }));
    } catch {
      throw new AiFailure('bad-answer');
    }
    alive(ctx);
    const label = cut(job.label, TEXT_LIMITS.label) || 'イラスト';
    const assetId = await ctx.store.addAsset({ kind: 'request', label: cut(job.label, 12) || 'イラスト', mock: true, reqId: req.id }, images);
    const card: Extract<AiCard, { kind: 'image' }> = { kind: 'image', label, assetId };
    if (job.styleLabel && job.style) card.style = { label: cut(job.styleLabel, 24), promptEn: cut(job.style, 600) };
    ctx.onSaved(card);
    return card;
  });
  const say = cards.length === jobs.length ? cut(plan.say || SAY_DEFAULT.art, TEXT_LIMITS.say) : sayPartial(cards.length);
  return { reqId: req.id, say, cards, at: ctx.store.now() };
}

// ───── スタンプ（線だけの絵） ─────

/** 白地にのせた絵の、暗い点の割合（全体と、ふちの帯） */
export function inkShare(img: { w: number; h: number; data: { data: ArrayLike<number> } }): { all: number; band: number } {
  const { w, h } = img;
  const d = img.data.data;
  const b = Math.max(1, Math.round(Math.min(w, h) * 0.04));
  let ink = 0;
  let inkBand = 0;
  let band = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      const dark = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114 < 128;
      const edge = x < b || y < b || x >= w - b || y >= h - b;
      if (edge) band += 1;
      if (dark) {
        ink += 1;
        if (edge) inkBand += 1;
      }
    }
  }
  return { all: ink / Math.max(1, w * h), band: inkBand / Math.max(1, band) };
}

/**
 * 描けた絵から、線だけを取り出す: 白地にのせる → 線の濃さを透明度にする（中が白く塗られていても、線だけ残る）。
 * 使えない絵（ほとんど何も無い・外や全体が黒い）なら null。
 * 透明度の門番（gate.ts）は通さない: 細い線は面積が小さく「こわれた」と見なされ、白い背景はここでは困らないため。
 */
async function stampImages(ctx: WorkContext, b64: string): Promise<CutoutResult | null> {
  try {
    const flat = await flattenRef(`data:image/png;base64,${b64}`);
    const m = /^data:(image\/[a-z]+);base64,(.+)$/.exec(flat ?? '');
    if (!m) return null;
    const img: LoadedImage = await ctx.cutout.load(new Blob([base64ToBytes(m[2]!) as BlobPart], { type: m[1]! }));
    const ink = inkShare(img);
    if (ink.all < 0.002 || ink.all > 0.4 || ink.band > 0.3) return null;
    return await ctx.cutout.process(img, { mode: 'line', inkColor: '#000000' });
  } catch {
    return null;
  }
}

async function doStamp(ctx: WorkContext, req: AiRequest, plan: DirectorPlan): Promise<AiOptions> {
  // 画風・色・仕事の種類は、返事によらずスタンプの決まりにそろえる（参照の絵は付けない）
  const jobs = plan.art.slice(0, 3).map((j) => ({ ...j, job: 'NEW' as const, style: STAMP_STYLE, styleLabel: 'スタンプ', colors: 'black only' }));
  const cards = await paintAll(ctx, jobs, async (job, i) => {
    const body = painterBody(job, [], STAMP_PAINT.quality);
    let images: CutoutResult | null = null;
    for (let attempt = 0; attempt < 2 && !images; attempt += 1) {
      const b64 = await ctx.painterSlot(() => callPainter(ctx.painterFetch, ctx.openaiKey, body, ctx.painter, ctx.signal), ctx.signal);
      alive(ctx);
      images = await stampImages(ctx, b64);
      alive(ctx);
    }
    if (!images) throw new AiFailure('bad-picture');
    const label = cut(job.label, TEXT_LIMITS.label) || 'スタンプ';
    const assetId = await ctx.store.addAsset({ kind: 'request', label, mock: true, reqId: madeStampTag(req.id, i) }, images);
    const card: Extract<AiCard, { kind: 'image' }> = { kind: 'image', label, assetId };
    ctx.onSaved(card);
    return card;
  });
  // ロゴなどを、ふつうの物に置きかえたときの断りだけは、読みとり役の言葉をそのまま出す
  const swapped = /代わり|かわり|ロゴ|キャラ/.test(plan.say);
  const say = swapped ? cut(plan.say, TEXT_LIMITS.say) : `スタンプを${cards.length}つ作りました`;
  return { reqId: req.id, say, cards, at: ctx.store.now() };
}

/** target 'stamp': 渡すのは言葉と画風の文だけ（ポスターの絵・数字・部屋の画風は渡さない） */
async function processStamp(ctx: WorkContext, req: AiRequest): Promise<AiOptions> {
  const situation = { request: { text: req.text, target: req.target, about: null }, stampStyle: STAMP_STYLE };
  ctx.note(NOTE.shaping);
  let art: CheckedPlan | null = null;
  let refused = false;
  for (const remind of [false, true]) {
    const got = await ask(ctx, [firstMessage(situation, [], remind)], STAMP_READER.effort);
    const c = got?.checked;
    if (c?.plan.kind === 'art' && c.usable && (!art || c.plan.art.length > art.plan.art.length)) art = c;
    if (art && art.plan.art.length >= 3) break;
    refused = !!c && c.plan.kind !== 'art';
  }
  if (!art) throw new AiFailure(refused ? 'refused-text' : 'bad-answer');
  return doStamp(ctx, req, art.plan);
}

// ───── 読みとりの案・ことわり ─────

function choiceCard(c: DirectorPlan['choices'][number]): AiCard {
  const card: Extract<AiCard, { kind: 'choice' }> = { kind: 'choice', label: cut(c.label, TEXT_LIMITS.choiceLabel), followText: cut(c.followText, TEXT_LIMITS.followText) };
  if (c.hint) card.hint = cut(c.hint, TEXT_LIMITS.choiceHint);
  if (c.why) card.why = cut(c.why, TEXT_LIMITS.why);
  return card;
}

/** 言葉だけの返事。形はことわりと同じで、印が talk */
function talkOptions(req: AiRequest, t: { say: string; choices: { label: string; followText: string; hint?: string }[] }, max: number, now: number): AiOptions {
  const cards = t.choices.slice(0, 3).map((c) => choiceCard({ label: c.label, hint: '', followText: c.followText }));
  return { reqId: req.id, say: cut(t.say || SAY_DEFAULT.talk, max), cards, at: now, talk: true };
}

function choiceOptions(req: AiRequest, plan: DirectorPlan, now: number): AiOptions {
  const cards: AiCard[] = plan.choices.map((c) => {
    return choiceCard(c);
  });
  const out: AiOptions = { reqId: req.id, say: cut(plan.say || SAY_DEFAULT[plan.kind === 'refuse' ? 'refuse' : 'choices'], TEXT_LIMITS.say), cards, at: now };
  if (plan.kind === 'refuse') out.refused = true;
  return out;
}

// ───── 配置の数字（geometry。読みとり役に渡す） ─────

const pct = (v: number) => Math.round(v * 1000) / 10;

/** いまのポスターの配置の数字。m は本物の内容包（無ければダミー）で測ったもの */
export function geometryOf(d: DesignState, m: PosterMetrics | null, real: ContentPack | undefined) {
  const size = POSTER_SIZE[d.orientation];
  const pk = real ? packFor(real, d.orientation) : null;
  const leaves = layoutLeaves(d.layout);
  const blocks: { id: BlockId; x: number; y: number; w: number; h: number; area: number; scale?: number }[] = [];
  for (const id of leaves) {
    const r = m?.blocks?.[id];
    if (!r) continue;
    const b: (typeof blocks)[number] = { id, x: pct(r.x / size.w), y: pct(r.y / size.h), w: pct(r.w / size.w), h: pct(r.h / size.h), area: pct((r.w * r.h) / (size.w * size.h)) };
    if (id !== 'kekka') b.scale = d.blockScale?.[id] ?? 1;
    blocks.push(b);
  }
  const fig = pk?.blocks.kekka?.size;
  const minW: Partial<Record<BlockId, number>> = {};
  for (const id of leaves) minW[id] = blockMinWidth(id, pk);
  return {
    sheet: { w: size.w, h: size.h, innerW: size.w - 2 * POSTER_PAD.x, innerH: size.h - 2 * POSTER_PAD.y },
    gapX: GAP.colX,
    gapY: GAP.rootY,
    layout: formatLayout(d.layout),
    blocks,
    figure: fig ? { form: diagramOf(d, real, d.theme)?.form ?? 'cards', w: fig.w, h: fig.h, scaleNow: Math.round((m?.figureScale ?? 0) * 100) / 100, minScale: FIGURE_SCALE.min, maxScale: d.figure.maxScale } : null,
    minW,
    typeScale: d.type.scale,
    overflowY: m ? Math.round(m.overflowY) : null,
    minBodyMm: m ? Math.round(m.minBodyMm * 10) / 10 : null,
    stickers: Object.keys(d.stickers ?? {}).length,
    emptySlots: SLOT_IDS.filter((id) => !d.slots[id]),
    presets: presetsFor(real ?? null)
      .filter((p) => p.orientation === d.orientation)
      .map((p) => ({ name: p.name, layout: formatLayout(p.layout) })),
  };
}

// ───── 配置の案（本物の文章で組んで測る） ─────

const snapFig = (v: number, fb: number) => round2(clampNum(v, FIGURE_SCALE.min, FIGURE_SCALE.max, fb));

type Measured =
  | { ok: true; design: DesignState; lowered: number; line: string; p: ArrangeProposal; key: string }
  | { ok: false; line: string };

function arrangeKey(d: DesignState): string {
  return JSON.stringify([formatLayout(d.layout), d.blockScale ?? {}, d.type.scale, d.figure.maxScale]);
}

/**
 * 1 案を当てて測る。base はいまのデザイン、allowance はゆるすはみ出し（px）。
 * 失敗の line は、読みとり役に返す英語の 1 行（番号つき）。
 */
async function measureArrange(ctx: WorkContext, p: ArrangeProposal, n: number, base: DesignState, real: ContentPack | undefined, allowance: number): Promise<Measured> {
  const want = layoutLeaves(base.layout);
  let tree = base.layout;
  if (p.layout.trim()) {
    const parsed = parseLayout(p.layout);
    if (!parsed) return { ok: false, line: `${n}: the layout could not be read; write it in the notation, e.g. col(title, row(toi, kekka:2, kousatsu)).` };
    const lp = leafProblems(parsed, want);
    const bad = [
      lp.missing.length ? `is missing ${lp.missing.join(', ')}` : '',
      lp.twice.length ? `has ${lp.twice.join(', ')} more than once` : '',
      lp.extra.length ? `has unknown ${lp.extra.join(', ')}` : '',
    ].filter(Boolean);
    if (bad.length) return { ok: false, line: `${n}: the layout ${bad.join(' and ')}; every block must appear exactly once.` };
    tree = normalizeLayout(parsed, base.layout);
  }
  const merged: Record<string, number> = { ...(base.blockScale ?? {}) };
  for (const b of p.blockScale) merged[b.block] = b.scale;
  const bs = normalizeBlockScale(merged) ?? {};
  let typeScale = p.typeScale > 0 ? round2(snapType(p.typeScale)) : base.type.scale;
  const figureMaxScale = p.figureMaxScale > 0 ? snapFig(p.figureMaxScale, base.figure.maxScale) : base.figure.maxScale;
  const make = (ts: number): DesignState => ({ ...base, layout: tree, blockScale: bs, type: { scale: ts }, figure: { maxScale: figureMaxScale } });
  let design = make(typeScale);
  const key = arrangeKey(design);
  if (key === arrangeKey({ ...base, blockScale: normalizeBlockScale(base.blockScale) ?? {} })) {
    return { ok: false, line: `${n}: this is exactly the current sheet; change something.` };
  }
  if (!ctx.probe) return { ok: true, design, lowered: 0, line: `${n}: not measured.`, p, key };
  // 本物の内容包で測る（絵は作らない。外へ出さない）
  let m = (await render(ctx, design, false, real)).metrics;
  if (!m) return { ok: false, line: `${n}: could not be measured.` };
  if (m.tooNarrow.length > 0) {
    const id = m.tooNarrow[0];
    const w = Math.round(m.blocks[id]?.w ?? 0);
    return { ok: false, line: `${n}: ${id} would be ${w} px wide; its minimum is ${blockMinWidth(id, real ? packFor(real, base.orientation) : null)}.` };
  }
  let lowered = 0;
  if (m.overflowY > allowance) {
    ctx.note(NOTE.fitting);
    while (m && m.overflowY > allowance && typeScale > TYPE_SCALE.min + 1e-9) {
      typeScale = round2(snapType(typeScale - TYPE_SCALE.step));
      lowered += 1;
      design = make(typeScale);
      m = (await render(ctx, design, false, real)).metrics;
    }
    if (!m) return { ok: false, line: `${n}: could not be measured.` };
    if (m.overflowY > allowance) {
      return { ok: false, line: `${n}: does not fit: ${Math.round(m.overflowY)} px past the bottom even with all text at ${TYPE_SCALE.min.toFixed(2)}.` };
    }
  }
  const body = Math.round(m.minBodyMm * 10) / 10;
  const fr = m.blocks.kekka;
  const size = POSTER_SIZE[base.orientation];
  const figPart = fr ? `Diagram at scale ${m.figureScale.toFixed(2)}, ${Math.round((fr.w * fr.h * 100) / (size.w * size.h))}% of the sheet. ` : '';
  const line =
    lowered === 0
      ? `${n}: fits. ${figPart}Smallest body text ${body} mm. ${Math.max(0, Math.round(-m.overflowY))} px to spare.`
      : `${n}: fits only after shrinking all text to ${typeScale.toFixed(2)} (body ${body} mm).`;
  return { ok: true, design, lowered, line, p, key: arrangeKey(design) };
}

function arrangeCard(r: Extract<Measured, { ok: true }>, withWhy: boolean): AiCard {
  const d = r.design;
  const card: Extract<AiCard, { kind: 'arrange' }> = {
    kind: 'arrange',
    label: cut(r.p.label, TEXT_LIMITS.label),
    layout: JSON.stringify(d.layout),
    blockScale: { ...(d.blockScale ?? {}) },
    typeScale: d.type.scale,
    figureMaxScale: d.figure.maxScale,
  };
  const hint = cut(r.p.hint, TEXT_LIMITS.hint);
  if (hint) card.hint = hint;
  const why = withWhy ? cut(r.p.why, TEXT_LIMITS.why) : '';
  if (why) card.why = why;
  return card;
}

async function doArrange(
  ctx: WorkContext,
  req: AiRequest,
  plan: DirectorPlan,
  first: { message: ReaderMessage; answer: string },
  real: ContentPack | undefined,
  baseline: PosterMetrics | null,
): Promise<AiOptions> {
  const base = ctx.store.design.peek();
  const allowance = Math.max(0, baseline?.overflowY ?? 0) + 8;
  ctx.note(NOTE.fitting);
  const one: Measured[] = [];
  for (let i = 0; i < plan.arranges.length; i += 1) one.push(await measureArrange(ctx, plan.arranges[i], i + 1, base, real, allowance));
  let say = plan.say;
  const two: Measured[] = [];
  const lines = one.map((r) => r.line);
  for (let i = one.length; i < 3; i += 1) lines.push(`${i + 1}: missing; give three.`);
  const weak = one.length < 3 || one.some((r) => !r.ok || r.lowered >= 2);
  if (weak && ctx.probe) {
    const ap = await revise(ctx, first, lines, real);
    if (ap && ap.arranges.length > 0) {
      for (let i = 0; i < ap.arranges.length; i += 1) two.push(await measureArrange(ctx, ap.arranges[i], i + 1, base, real, allowance));
      if (ap.say) say = ap.say;
    }
  }
  const seen = new Set<string>();
  const cards: AiCard[] = [];
  for (const r of [...two, ...one]) {
    if (!r.ok || seen.has(r.key) || cards.length >= 3) continue;
    seen.add(r.key);
    cards.push(arrangeCard(r, false));
  }
  if (cards.length === 0) throw new AiFailure('no-arrange');
  return { reqId: req.id, say: cut(say || SAY_DEFAULT.arrange, TEXT_LIMITS.say), cards, at: ctx.store.now() };
}

/** 測った結果を見せて 1 回だけ直させる（最初のやりとりの続き）。こけたら null（1 回目の答えで進む） */
async function revise(ctx: WorkContext, first: { message: ReaderMessage; answer: string }, lines: string[], real: ContentPack | undefined): Promise<DirectorPlan | null> {
  assertClean(lines, real);
  try {
    const again = await ask(ctx, arrangeMessages(first.message, first.answer, lines));
    return again?.checked?.usable ? again.checked.plan : null;
  } catch (e) {
    if (codeOf(e) === 'stopped' || ctx.signal.aborted) throw new AiFailure('stopped');
    return null;
  }
}

// ───── アドバイス ─────

type OrderItem = NonNullable<ReturnType<typeof parseOrder>>;

function orderOf(plan: DirectorPlan): OrderItem[] {
  const order = plan.order.map(parseOrder).filter((o): o is OrderItem => o !== null);
  if (order.length > 0) return order;
  return [
    ...plan.themes.map((_, index) => ({ kind: 'theme' as const, index })),
    ...plan.arranges.map((_, index) => ({ kind: 'arrange' as const, index })),
    ...plan.choices.map((_, index) => ({ kind: 'choice' as const, index })),
  ];
}

async function doAdvice(
  ctx: WorkContext,
  req: AiRequest,
  basis: Basis,
  plan: DirectorPlan,
  first: { message: ReaderMessage; answer: string },
  packs: Packs,
  realBaseline: PosterMetrics | null,
  outBaseline: PosterMetrics | null,
): Promise<AiOptions> {
  ctx.note(NOTE.fitting);
  const base = ctx.store.design.peek();
  const lookAllow = Math.max(0, outBaseline?.overflowY ?? 0) + 8;
  const arrAllow = Math.max(0, realBaseline?.overflowY ?? 0) + 8;
  let order = orderOf(plan);
  // 1 回目: order にある配置を測る
  const one = new Map<number, Measured>();
  for (const o of order) {
    if (o.kind !== 'arrange' || one.has(o.index) || !plan.arranges[o.index]) continue;
    one.set(o.index, await measureArrange(ctx, plan.arranges[o.index], o.index + 1, base, packs.real, arrAllow));
  }
  // 入らない・2 段以上下げた配置があれば、アドバイス全体を 1 回だけ直させる
  const two = new Map<number, Measured>();
  let say = plan.say;
  const weak = [...one.values()].some((r) => !r.ok || r.lowered >= 2);
  if (weak && ctx.probe) {
    const lines = [...one.entries()].sort((a, b) => a[0] - b[0]).map(([, r]) => r.line);
    const ap = await revise(ctx, first, lines, packs.real);
    if (ap && ap.kind === 'advice') {
      const o2 = orderOf(ap);
      // order は 2 回目のもの。ただし theme・choice は 1 回目のものを使うので、1 回目に無い番号を指していたら 1 回目の order
      const fitsFirst = o2.every((o) => (o.kind === 'theme' ? o.index < plan.themes.length : o.kind === 'choice' ? o.index < plan.choices.length : o.index < ap.arranges.length));
      for (const o of fitsFirst ? o2 : order) {
        if (o.kind !== 'arrange' || two.has(o.index) || !ap.arranges[o.index]) continue;
        two.set(o.index, await measureArrange(ctx, ap.arranges[o.index], o.index + 1, base, packs.real, arrAllow));
      }
      if (fitsFirst && o2.length > 0) order = o2;
      if (ap.say) say = ap.say;
    }
  }
  const used = new Set<string>();
  const keys = new Set<string>();
  const cards: AiCard[] = [];
  for (const o of order) {
    if (cards.length >= 3) break;
    const k = `${o.kind}:${o.index}`;
    if (used.has(k)) continue;
    used.add(k);
    if (o.kind === 'theme') {
      const p = plan.themes[o.index];
      if (!p) continue;
      const look = await shapeLook(ctx, req, basis, p, o.index, false, lookAllow, packs.out);
      cards.push(...lookCards([look], base));
    } else if (o.kind === 'arrange') {
      const a = two.get(o.index);
      const b = one.get(o.index);
      const r = a?.ok ? a : b?.ok ? b : null;
      if (r && r.ok && !keys.has(r.key)) {
        keys.add(r.key);
        cards.push(arrangeCard(r, true));
      }
    } else {
      const c = plan.choices[o.index];
      if (c) cards.push(choiceCard(c));
    }
  }
  if (cards.length === 0) throw new AiFailure('bad-answer');
  // 用紙に入らない案を落として数が変わったら、「3つ」と言ったままにしない
  const said = /([0-9０-９])つ/.exec(say)?.[1].normalize('NFKC');
  if (!say || (said && Number(said) !== cards.length)) say = sayAdvice(cards.length);
  return { reqId: req.id, say: cut(say, TEXT_LIMITS.say), cards, at: ctx.store.now(), advice: true };
}

// ───── ひとまとめ ─────

export async function processRequest(ctx: WorkContext, req: AiRequest): Promise<AiOptions> {
  // 「ポスターを見ています」は受けたとき（working にするとき）に書いてある
  alive(ctx);
  const local = localTalk(req);
  // こちらで用意した文は、切らずにそのまま出す
  if (local) return talkOptions(req, local, TALK_MAX, ctx.store.now());
  if (req.target === 'stamp') return processStamp(ctx, req);
  const auto = req.target === 'auto';
  const basis = basisOf(ctx.store, req);
  const now = withLook(ctx.store.design.peek(), basis.theme, basis.typeScale, basis.figureMaxScale);
  const packs: Packs = auto || req.target === 'theme' ? packsOf(ctx) : { real: undefined, out: undefined, masked: false };
  // いまのポスターの絵（見た目のたのみごと・おまかせ）。外へ出すので、マスクした内容包かダミーで描く
  const shot = auto || req.target === 'theme' ? await render(ctx, now, true, packs.out) : { metrics: null, png: null };
  // 数字は本物の文章で測る（'auto' だけ。外へは数字だけを出す）
  const realMetrics = auto ? (packs.real ? (await render(ctx, now, false, packs.real)).metrics : shot.metrics) : null;
  const poster = await pngImage(shot.png);
  const situation: Record<string, unknown> = situationOf(ctx.store, req, basis, auto ? realMetrics : shot.metrics, packs.real ?? packNow(ctx));
  if (auto) situation.geometry = geometryOf(ctx.store.design.peek(), realMetrics, packs.real);
  {
    const { request: _r, design, ...rest } = situation as { request: unknown; design: Record<string, unknown> };
    const { slots: _s, assetLabels: _a, ...look } = design;
    assertClean({ ...rest, look }, packs.real ?? packNow(ctx));
  }
  const images: LabelledImage[] = [];
  if (poster) images.push({ label: packs.masked ? AUTO_POSTER_LABEL : IMAGE_LABELS.poster, image: poster });
  // 指さした絵（引きもどした絵）があれば、それも見せる
  const pointed = await pointedImage(ctx, basis.assetId);
  if (pointed) images.push({ label: IMAGE_LABELS.pointed, image: pointed });

  ctx.note(NOTE.thinking);
  // 'auto' でないのに配置・アドバイスで返ってきたら、もう 1 回たのむ
  const kindOk = (c: CheckedPlan | null | undefined) => !!c && (auto || (c.plan.kind !== 'arrange' && c.plan.kind !== 'advice'));
  let message = firstMessage(situation, images);
  let got = await ask(ctx, [message]);
  if (!got?.checked?.complete || !kindOk(got.checked)) {
    const again = firstMessage(situation, images, true);
    const retry = await ask(ctx, [again]);
    if (retry?.checked?.usable && kindOk(retry.checked)) {
      got = retry;
      message = again;
    }
  }
  const checked = got?.checked;
  if (!got || !checked || !checked.usable || !kindOk(checked)) throw new AiFailure('bad-answer');
  alive(ctx);
  const plan = checked.plan;
  switch (plan.kind) {
    case 'themes':
      return doLooks(ctx, req, basis, plan, { message, answer: got.text }, shot.metrics, packs);
    case 'art':
      return doArt(ctx, req, basis, plan);
    case 'arrange':
      return doArrange(ctx, req, plan, { message, answer: got.text }, packs.real, realMetrics);
    case 'advice':
      return doAdvice(ctx, req, basis, plan, { message, answer: got.text }, packs, realMetrics, shot.metrics);
    case 'talk':
      return talkOptions(req, plan, TEXT_LIMITS.talk, ctx.store.now());
    case 'choices':
    case 'refuse':
      return choiceOptions(req, plan, ctx.store.now());
  }
}
