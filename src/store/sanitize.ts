/**
 * データベースから来た値を、画面が信じてよい形にする（こわれていれば捨てるか、近い正しい値にする）。
 * どの関数も例外を投げない。
 */
import type { AiCard, AiOptions, AiRequest, AiRequestStatus, AiTarget } from '../contracts/ai.ts';
import { REQUEST_TEXT_MAX, SAY_MAX, TALK_MAX } from '../contracts/ai.ts';
import type { AssetData, AssetKind, AssetMeta } from '../contracts/assets.ts';
import { ASSET_LIMITS } from '../contracts/assets.ts';
import { BLOCK_IDS } from '../contracts/content.ts';
import type { BlockId, TitleVariantId } from '../contracts/content.ts';
import { FIGURE_SCALE, SLOT_IDS, TYPE_SCALE, clampNum, normalizeBlockScale, sanitizeTheme } from '../contracts/design.ts';
import type { SlotId, ThemeTokens } from '../contracts/design.ts';
import { POSTER_PARTS } from '../contracts/poster.ts';
import type { SealedEdit } from '../contracts/edits.ts';
import type { PosterPart } from '../contracts/poster.ts';
import { HOST_AVATAR, MISSIONS, SUSHI_AVATARS } from '../contracts/room.ts';
import type {
  ArtStyle,
  Cursor,
  HistoryEntry,
  Lock,
  Member,
  MissionId,
  RoomMeta,
  SealedPack,
  Snapshot,
  SushiAvatar,
  VoteTopic,
  VoteValue,
} from '../contracts/room.ts';
import type { Profile } from '../contracts/store.ts';
import { SHIROKURO } from '../presets/themes.ts';

export function rec(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/** 配列か、データベースが配列を {0:…} で返したもの → 配列 */
export function list(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') return Object.values(v as Record<string, unknown>);
  return [];
}

export function str(v: unknown, max: number, fallback = ''): string {
  return typeof v === 'string' ? v.slice(0, max) : fallback;
}

export function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/** 呼び名・ラベルなど: 前後の空白と改行・制御文字を落として、長さを切る */
export function cleanText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return Array.from(v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()).slice(0, max).join('');
}

const MISSION_IDS = MISSIONS.map((m) => m.id);
export const TITLE_IDS: TitleVariantId[] = ['toi', 'ketsuron', 'katari', 'jibun'];

export function isMissionId(v: unknown): v is MissionId {
  return typeof v === 'string' && (MISSION_IDS as string[]).includes(v);
}

export function readMeta(v: unknown): RoomMeta | null {
  if (v === null || v === undefined) return null;
  const m = rec(v);
  const out: RoomMeta = {
    v: 1,
    createdAt: num(m.createdAt),
    hostUid: str(m.hostUid, 64),
    mission: isMissionId(m.mission) ? m.mission : 'lobby',
    missionEndsAt: Math.max(0, num(m.missionEndsAt)),
    helperAliveAt: Math.max(0, num(m.helperAliveAt)),
    locked: m.locked === true,
  };
  // あとから足した欄（古い部屋には無い）。正しい値のときだけ入れる
  const at = num(m.missionAt);
  if (at > 0) out.missionAt = at;
  const d = rec(m.decided);
  const decided: NonNullable<RoomMeta['decided']> = {};
  if ((TITLE_IDS as unknown[]).includes(d.title)) decided.title = d.title as TitleVariantId;
  if (d.orientation === 'landscape' || d.orientation === 'portrait') decided.orientation = d.orientation;
  if (decided.title || decided.orientation) out.decided = decided;
  return out;
}

/** 形だけを見る（ホストだけの 'shari' も通す。使ってよい人かどうかは room.ts が見る） */
export function isAvatar(v: unknown): v is SushiAvatar {
  return v === HOST_AVATAR || (typeof v === 'string' && (SUSHI_AVATARS as readonly string[]).includes(v));
}

export const NAME_MAX = 8;

export function readProfile(v: unknown): Profile | null {
  const p = rec(v);
  const name = cleanText(p.name, NAME_MAX);
  if (!name || !isAvatar(p.avatar)) return null;
  return { name, avatar: p.avatar, device: p.device === 'phone' ? 'phone' : 'pc' };
}

/** uid の形（identity.ts と同じ: 英小文字で始まる 16 文字の英小文字と数字） */
const UID_RE = /^[a-z][a-z0-9]{15}$/;
export function isUid(v: unknown): v is string {
  return typeof v === 'string' && UID_RE.test(v);
}

/** いま文を直している所（ブロックの id か 'title/ketsuron'。中身の文字は入らない） */
export function isTextSpot(v: unknown): v is string {
  return typeof v === 'string' && /^[a-z]{1,16}(\/[a-z]{1,16})?$/.test(v);
}

export function readMember(uid: string, v: unknown): Member | null {
  const m = rec(v);
  if (typeof v !== 'object' || v === null) return null;
  // 名前の無い記録は、入った人の記録ではない。読みこみ直しでは、前の接続の後片づけ（切断で消す予約）が、入り直しのあとに届いて
  // 記録が消え、そこへタブだけが書かれることがある（「ゲスト」に見えて、本人も気づけない）。無いものとして読めば、本人が書き直す
  if (typeof m.name !== 'string') return null;
  const out: Member = {
    uid,
    name: cleanText(m.name, NAME_MAX) || 'ゲスト',
    avatar: isAvatar(m.avatar) ? m.avatar : 'maguro',
    device: m.device === 'phone' ? 'phone' : 'pc',
    joinedAt: num(m.joinedAt),
  };
  // つないだスマホの持ち主（自分自身を指すもの・形のおかしいものは、ふつうのメンバーとして読む）
  if (isUid(m.owner) && m.owner !== uid) out.owner = m.owner;
  // いま開いているタブ（だれがどこにいるか）
  if (typeof m.tab === 'string' && (MISSIONS as readonly { id: string }[]).some((x) => x.id === m.tab)) out.tab = m.tab as Member['tab'];
  if (isTextSpot(m.text)) out.text = m.text;
  return out;
}

export function readCursor(v: unknown): Cursor | null {
  const c = rec(v);
  if (typeof c.x !== 'number' || typeof c.y !== 'number' || !Number.isFinite(c.x) || !Number.isFinite(c.y)) return null;
  return { x: c.x, y: c.y, at: num(c.at) };
}

export function readLock(v: unknown): Lock | null {
  const l = rec(v);
  if (typeof l.uid !== 'string' || l.uid.length === 0 || typeof l.at !== 'number' || !Number.isFinite(l.at)) return null;
  return { uid: l.uid.slice(0, 64), at: l.at };
}

export function readVotes(v: unknown): Record<VoteTopic, Record<string, VoteValue>> {
  const r = rec(v);
  const title: Record<string, VoteValue> = {};
  const orientation: Record<string, VoteValue> = {};
  for (const [uid, val] of Object.entries(rec(r.title))) {
    if (typeof val === 'string' && (TITLE_IDS as string[]).includes(val)) title[uid] = val as VoteValue;
  }
  for (const [uid, val] of Object.entries(rec(r.orientation))) {
    if (val === 'landscape' || val === 'portrait') orientation[uid] = val;
  }
  return { title, orientation };
}

export function isVoteValue(topic: VoteTopic, v: unknown): v is VoteValue {
  if (topic === 'title') return typeof v === 'string' && (TITLE_IDS as string[]).includes(v);
  return v === 'landscape' || v === 'portrait';
}

export function readLikes(v: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [target, uids] of Object.entries(rec(v))) {
    const who = Object.entries(rec(uids))
      .filter(([, x]) => x === true)
      .map(([u]) => u)
      .sort();
    if (who.length > 0) out[target] = who;
  }
  return out;
}

const DATA_URL = /^data:image\/(png|webp|jpeg|gif|svg\+xml);base64,[A-Za-z0-9+/]+=*$/;

export function isImageDataUrl(v: unknown, maxLen = 8_000_000): v is string {
  return typeof v === 'string' && v.length <= maxLen && v.startsWith('data:image/') && DATA_URL.test(v);
}

/** data URL の中身のバイト数（base64 をほどいたあと） */
export function dataUrlBytes(url: string): number {
  const i = url.indexOf(',');
  const b64 = i >= 0 ? url.slice(i + 1) : url;
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - pad;
}

const ASSET_KINDS: AssetKind[] = ['drawing', 'request', 'upload'];

export function readAssetMeta(id: string, v: unknown): AssetMeta | null {
  const a = rec(v);
  if (!isImageDataUrl(a.thumb, 200_000)) return null;
  const meta: AssetMeta = {
    id,
    kind: ASSET_KINDS.includes(a.kind as AssetKind) ? (a.kind as AssetKind) : 'upload',
    label: cleanText(a.label, 12) || 'イラスト',
    by: str(a.by, 64),
    at: num(a.at),
    w: Math.max(1, Math.min(10000, Math.round(num(a.w, 1)))),
    h: Math.max(1, Math.min(10000, Math.round(num(a.h, 1)))),
    thumb: a.thumb,
    mock: a.mock === true,
  };
  if (typeof a.reqId === 'string' && a.reqId.length > 0 && a.reqId.length <= 64) meta.reqId = a.reqId;
  if (a.lineArt === true) meta.lineArt = true;
  return meta;
}

export function readAssetData(v: unknown, maxBytes: number): AssetData | null {
  const d = rec(v);
  if (!isImageDataUrl(d.data, Math.ceil(maxBytes * 1.4) + 100)) return null;
  return {
    mime: d.mime === 'image/webp' ? 'image/webp' : 'image/png',
    data: d.data,
    w: Math.max(1, Math.round(num(d.w, 1))),
    h: Math.max(1, Math.round(num(d.h, 1))),
  };
}

/** 素材を入れる前の検査。だめなら日本語の短い理由 */
export function checkAssetData(d: unknown, limit: { maxSide: number; maxBytes: number }, what: string): string | null {
  const x = rec(d);
  if (x.mime !== 'image/png' && x.mime !== 'image/webp') return `${what}の画像はPNGかWebPにしてください`;
  if (typeof x.data !== 'string' || !x.data.startsWith(`data:${x.mime};base64,`) || !DATA_URL.test(x.data)) return `${what}の画像を読み込めませんでした`;
  if (dataUrlBytes(x.data) > limit.maxBytes) return `${what}の画像が大きすぎます`;
  const w = x.w;
  const h = x.h;
  if (typeof w !== 'number' || typeof h !== 'number' || !Number.isFinite(w) || !Number.isFinite(h) || w < 1 || h < 1) return `${what}の画像のサイズを読み取れませんでした`;
  if (Math.max(w, h) > limit.maxSide) return `${what}の画像が大きすぎます`;
  return null;
}

export function checkThumb(t: unknown): string | null {
  if (!isImageDataUrl(t)) return 'サムネイル画像を読み込めませんでした';
  if (dataUrlBytes(t) > ASSET_LIMITS.thumb.maxBytes) return 'サムネイル画像が大きすぎます';
  return null;
}

// ───── ことばでたのむ ─────

const STATUSES: AiRequestStatus[] = ['queued', 'working', 'done', 'error'];

export function isAiTarget(v: unknown): v is AiTarget {
  return v === 'auto' || v === 'theme' || v === 'sticker' || v === 'stamp' || (typeof v === 'string' && (SLOT_IDS as string[]).includes(v));
}

export function isPosterPart(v: unknown): v is PosterPart {
  return typeof v === 'string' && (POSTER_PARTS as readonly string[]).includes(v);
}

export function readFollow(v: unknown): AiRequest['follow'] | undefined {
  const f = rec(v);
  if (typeof f.reqId !== 'string' || f.reqId.length === 0 || f.reqId.length > 64) return undefined;
  const card = f.card;
  if (typeof card !== 'number' || !Number.isInteger(card) || card < 0 || card > 20) return undefined;
  return { reqId: f.reqId, card };
}

export function readAbout(v: unknown): AiRequest['about'] | undefined {
  const a = rec(v);
  const out: NonNullable<AiRequest['about']> = {};
  if (isPosterPart(a.part)) out.part = a.part;
  if (typeof a.assetId === 'string' && a.assetId.length > 0 && a.assetId.length <= 64) out.assetId = a.assetId;
  const c = rec(a.card);
  if (typeof c.reqId === 'string' && c.reqId.length > 0 && c.reqId.length <= 64 && typeof c.index === 'number' && Number.isInteger(c.index) && c.index >= 0 && c.index <= 20) {
    out.card = { reqId: c.reqId, index: c.index };
  }
  // 選んだブロック（「このブロックについて」= 配置のたのみごと）
  if (typeof a.block === 'string' && (BLOCK_IDS as string[]).includes(a.block)) out.block = a.block as BlockId;
  return out.part || out.assetId || out.card || out.block ? out : undefined;
}

export function readRequest(id: string, v: unknown): AiRequest | null {
  const r = rec(v);
  if (typeof v !== 'object' || v === null) return null;
  const req: AiRequest = {
    id,
    by: str(r.by, 64),
    at: num(r.at),
    text: str(r.text, REQUEST_TEXT_MAX),
    target: isAiTarget(r.target) ? r.target : 'theme',
    status: STATUSES.includes(r.status as AiRequestStatus) ? (r.status as AiRequestStatus) : 'queued',
  };
  const follow = readFollow(r.follow);
  if (follow) req.follow = follow;
  const about = readAbout(r.about);
  if (about) req.about = about;
  if (typeof r.note === 'string' && r.note) req.note = r.note.slice(0, 60);
  if (typeof r.error === 'string' && r.error) req.error = r.error.slice(0, 200);
  return req;
}

function readStyle(v: unknown): { label: string; promptEn: string } | undefined {
  const s = rec(v);
  const label = cleanText(s.label, 24);
  const promptEn = str(s.promptEn, 600);
  return label && promptEn ? { label, promptEn } : undefined;
}

export function readCard(v: unknown, base: ThemeTokens): AiCard | null {
  const c = rec(v);
  const label = cleanText(c.label, 24);
  if (!label) return null;
  const hint = typeof c.hint === 'string' && c.hint ? cleanText(c.hint, 40) : undefined;
  // アドバイスの返事のときの「なぜ」（気になった点）
  const why = typeof c.why === 'string' && c.why ? cleanText(c.why, 80) : undefined;
  switch (c.kind) {
    case 'arrange': {
      const card: Extract<AiCard, { kind: 'arrange' }> = { kind: 'arrange', label };
      if (hint) card.hint = hint;
      if (why) card.why = why;
      // ならべ方は文字列のまま（データベースで配列がこわれないように）。読めない JSON は落とす（使う側が normalizeLayout に通す）
      if (typeof c.layout === 'string' && c.layout.length > 0 && c.layout.length <= 20000) {
        try {
          const l = JSON.parse(c.layout) as unknown;
          if (l && typeof l === 'object' && !Array.isArray(l)) card.layout = c.layout;
        } catch {
          /* 落とす */
        }
      }
      if (typeof c.typeScale === 'number' && Number.isFinite(c.typeScale)) card.typeScale = clampNum(c.typeScale, TYPE_SCALE.min, TYPE_SCALE.max, 1);
      if (typeof c.figureMaxScale === 'number' && Number.isFinite(c.figureMaxScale)) card.figureMaxScale = clampNum(c.figureMaxScale, FIGURE_SCALE.min, FIGURE_SCALE.max, FIGURE_SCALE.max);
      // 何も変えない案は出さない
      const bs = normalizeBlockScale(c.blockScale);
      if (!card.layout && !bs && card.typeScale === undefined && card.figureMaxScale === undefined) return null;
      // 案を書く側は、いつも全部の欄を書く。空の {}（全部ふつう）はデータベースで消えるので、無いときは {} として読む
      card.blockScale = bs ?? {};
      return card;
    }
    case 'theme': {
      if (!c.tokens || typeof c.tokens !== 'object') return null;
      const card: Extract<AiCard, { kind: 'theme' }> = { kind: 'theme', label, tokens: sanitizeTheme(c.tokens, base) };
      if (hint) card.hint = hint;
      if (why) card.why = why;
      if (typeof c.typeScale === 'number' && Number.isFinite(c.typeScale)) card.typeScale = clampNum(c.typeScale, TYPE_SCALE.min, TYPE_SCALE.max, 1);
      if (typeof c.figureMaxScale === 'number' && Number.isFinite(c.figureMaxScale)) {
        card.figureMaxScale = clampNum(c.figureMaxScale, FIGURE_SCALE.min, FIGURE_SCALE.max, FIGURE_SCALE.max);
      }
      return card;
    }
    case 'image': {
      if (typeof c.assetId !== 'string' || !c.assetId || c.assetId.length > 64) return null;
      const card: AiCard = { kind: 'image', label, assetId: c.assetId };
      const style = readStyle(c.style);
      if (style) card.style = style;
      return card;
    }
    case 'choice': {
      const followText = str(c.followText, REQUEST_TEXT_MAX);
      if (!followText) return null;
      const card: Extract<AiCard, { kind: 'choice' }> = { kind: 'choice', label, followText };
      if (hint) card.hint = hint;
      if (why) card.why = why;
      return card;
    }
    default:
      return null;
  }
}

export function readOptions(reqId: string, v: unknown, base: ThemeTokens = SHIROKURO): AiOptions | null {
  const o = rec(v);
  if (typeof v !== 'object' || v === null) return null;
  const cards: AiCard[] = [];
  for (const c of list(o.cards)) {
    const card = readCard(c, base);
    if (card) cards.push(card);
    if (cards.length >= 6) break;
  }
  const out: AiOptions = { reqId, say: cleanText(o.say, o.talk === true ? TALK_MAX : SAY_MAX), cards, at: num(o.at) };
  if (o.refused === true) out.refused = true;
  if (o.advice === true) out.advice = true;
  if (o.talk === true) out.talk = true;
  return out;
}

export function readArtStyle(v: unknown): ArtStyle | null {
  const s = rec(v);
  const style = readStyle(s);
  if (!style) return null;
  const out: ArtStyle = { ...style, at: num(s.at) };
  if (typeof s.anchorAssetId === 'string' && s.anchorAssetId.length > 0 && s.anchorAssetId.length <= 64) out.anchorAssetId = s.anchorAssetId;
  // タッチの棚の見本の id（英小文字と数字 24 字以内だけ。ほかは落とす。URL の一部になるので形を固く守る）
  if (typeof s.sampleId === 'string' && /^[a-z0-9]{1,24}$/.test(s.sampleId)) out.sampleId = s.sampleId;
  if (typeof s.by === 'string' && s.by.length > 0 && s.by.length <= 64) out.by = s.by;
  return out;
}

// ───── 保存・履歴・封 ─────

const MAX_DESIGN_JSON = 400_000;

export function readSnapshot(id: string, v: unknown): Snapshot | null {
  const s = rec(v);
  if (typeof s.design !== 'string' || s.design.length === 0 || s.design.length > MAX_DESIGN_JSON) return null;
  const snap: Snapshot = { id, name: cleanText(s.name, 12) || '保存したデザイン', by: str(s.by, 64), at: num(s.at), design: s.design };
  if (s.auto === true) snap.auto = true;
  return snap;
}

const HISTORY_KINDS: HistoryEntry['kind'][] = ['theme', 'layout', 'restore', 'title', 'size', 'flag', 'art', 'text'];

const DESIGN_KEYS = ['orientation', 'titleVariant', 'layout', 'theme', 'type', 'figure', 'flags', 'slots', 'stickers', 'blockScale', 'sushiNames'] as const;
type DesignKey = (typeof DESIGN_KEYS)[number];

export function readHistory(id: string, v: unknown): (HistoryEntry & { scope?: DesignKey[] }) | null {
  const h = rec(v);
  if (typeof h.before !== 'string' || h.before.length === 0 || h.before.length > MAX_DESIGN_JSON) return null;
  const scope = list(h.scope).filter((k): k is DesignKey => (DESIGN_KEYS as readonly unknown[]).includes(k));
  return {
    ...(scope.length > 0 ? { scope: [...new Set(scope)] } : {}),
    id,
    kind: HISTORY_KINDS.includes(h.kind as HistoryEntry['kind']) ? (h.kind as HistoryEntry['kind']) : 'restore',
    label: cleanText(h.label, 40) || '変更',
    by: str(h.by, 64),
    at: num(h.at),
    before: h.before,
    // 変えたあとの値（scope の欄だけ）。無い・おかしい記録は「古い形」として扱う（絵と場所にはさわらない）
    ...(typeof h.after === 'string' && h.after.length > 0 && h.after.length <= MAX_DESIGN_JSON ? { after: h.after } : {}),
    ...readTextMarks(h.texts),
  };
}

const EDIT_KEY = /^[A-Za-z0-9_|@-]{1,200}$/;
export const isEditKey = (k: string): boolean => EDIT_KEY.test(k);

/** 封をした直し 1 件（中身は読まない） */
export function readSealedEdit(v: unknown): SealedEdit | null {
  const s = rec(v);
  if (s.v !== 1 || typeof s.iv !== 'string' || !B64URL.test(s.iv) || s.iv.length > 64) return null;
  if (typeof s.data !== 'string' || !B64URL.test(s.data) || s.data.length > 200_000) return null;
  return { v: 1, iv: s.iv, data: s.data, by: str(s.by, 64), at: num(s.at) };
}

function readTextMarks(v: unknown): { texts?: NonNullable<HistoryEntry['texts']> } {
  const out: NonNullable<HistoryEntry['texts']> = {};
  for (const [k, x] of Object.entries(rec(v))) {
    if (!isEditKey(k)) continue;
    const m = rec(x);
    out[k] = { b: readSealedEdit(m.b), a: typeof m.a === 'string' && B64URL.test(m.a) ? m.a : null };
  }
  return Object.keys(out).length > 0 ? { texts: out } : {};
}

const B64URL = /^[A-Za-z0-9_-]+$/;

export function readSealed(v: unknown): SealedPack | null {
  const s = rec(v);
  if (s.v !== 1) return null;
  if (typeof s.iv !== 'string' || !B64URL.test(s.iv) || s.iv.length > 64) return null;
  if (typeof s.data !== 'string' || !B64URL.test(s.data) || s.data.length > 3_000_000) return null;
  return { v: 1, iv: s.iv, data: s.data, at: num(s.at) };
}

/** 構造がほぼ同じ 2 つの値を、同じところは前の参照のまま 1 つにする（画面の描き直しを減らす） */
export function reconcile<T>(prev: T, next: T): T {
  if (Object.is(prev, next)) return prev;
  if (typeof prev !== 'object' || typeof next !== 'object' || prev === null || next === null) return next;
  if (Array.isArray(prev) !== Array.isArray(next)) return next;
  if (Array.isArray(prev)) {
    const a = prev as unknown[];
    const b = next as unknown[];
    let same = a.length === b.length;
    const out = b.map((x, i) => {
      const r = i < a.length ? reconcile(a[i], x) : x;
      if (r !== a[i]) same = false;
      return r;
    });
    return (same ? prev : out) as T;
  }
  const a = prev as Record<string, unknown>;
  const b = next as Record<string, unknown>;
  const kb = Object.keys(b);
  let same = Object.keys(a).length === kb.length;
  const out: Record<string, unknown> = {};
  for (const k of kb) {
    const has = Object.prototype.hasOwnProperty.call(a, k);
    const r = has ? reconcile(a[k], b[k]) : b[k];
    if (!has || r !== a[k]) same = false;
    out[k] = r;
  }
  // 中身が同じなら（キーの順番がちがっても）前のものをそのまま使う
  return (same ? prev : out) as T;
}

export function jsonEqual(a: unknown, b: unknown): boolean {
  return reconcile(a, b) === a;
}

export type { SlotId };
