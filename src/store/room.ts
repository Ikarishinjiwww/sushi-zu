/**
 * 部屋の状態と操作（RoomStore の実装）。契約は contracts/store.ts、データの形は contracts/room.ts。
 *
 * 大事な決まり:
 * - 外（データベース）から来た値は、必ず sanitize.ts か normalizeDesign を通してから signal に入れる。
 * - 操作はまず手元の signal を変え（すぐ画面に出る）、それから書く。書きこみの失敗では例外を投げない。
 * - 同じ中身の値が返ってきても（自分の書きこみのこだま）、signal は変えない（reconcile で前の参照を使う）。
 * - openRoom は adapter の connect を呼び、destroy で disconnect する（adapter はこの部屋のもの）。
 *
 * ドラッグの途中（transient）:
 * - 80ms に 1 回までにまとめて送る。最後の値は必ず送る。transient なしで呼ぶと、待たずにすぐ送る。
 * - まだ送っていない値がある場所は、外から来た値より手元の値を見せる（ゴムのように戻らない）。
 * - その場所のロックを持ってドラッグしている間は、外から来たその場所の値を無視する。ロックを手放すと、また反映する。
 */
import { batch, computed, effect, signal, untracked } from '@preact/signals';
import type { ReadonlySignal, Signal } from '@preact/signals';
import type { AiOptions, AiRequest, AiTarget } from '../contracts/ai.ts';
import { REQUEST_TEXT_MAX } from '../contracts/ai.ts';
import type { AssetData, AssetKind, AssetMeta, CutoutResult } from '../contracts/assets.ts';
import { ASSET_LIMITS } from '../contracts/assets.ts';
import { BLOCK_IDS, PARTICIPANT_KEYS } from '../contracts/content.ts';
import type { BlockId, ContentPack, ParticipantKey, TitleVariantId } from '../contracts/content.ts';
import { JOB_IDS, SLOT_IDS, STICKER_LIMITS, isParticipantSushi, makeDesign, normalizeBlockScale, normalizeDesign, normalizeLayout, participantSushi, remapPageStickers, sanitizeTheme } from '../contracts/design.ts';
import type { DesignState, JobId, LayoutNode, LayoutPreset, ParticipantSushi, SlotId, Sticker, ThemeTokens } from '../contracts/design.ts';
import { BLOCK_NAMES } from '../contracts/content.ts';
import { OWN_TITLE_LABEL, OWN_TITLE_PATH, TEXT_EDITS_MAX } from '../contracts/edits.ts';
import type { SealedEdit, SetTextsResult, TextBlocked, TextChange, TextEdit, TextEdits } from '../contracts/edits.ts';
import { blockOfPath, checkOwnTitle, checkText, editKey, editOrientation, sameText, textHash } from '../content/edits.ts';
import { openJson, sealJson } from './seal.ts';
import { isKey } from './link.ts';
import { HISTORY_KEEP, HOST_AVATAR, LOCK_TTL_MS, P, SUSHI_AVATARS, SUSHI_LABEL } from '../contracts/room.ts';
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
  VoteTopic,
  VoteValue,
  SushiAvatar,
} from '../contracts/room.ts';
import type { DeepPartial, OpenRoomOptions, Profile, ProjectFile, RoomLink, RoomStore, StickerInput, StickerPatch } from '../contracts/store.ts';
import type { SyncAdapter, SyncStatus, Unsubscribe } from '../contracts/sync.ts';
import { presetFor } from '../presets/layouts.ts';
import { SHIROKURO } from '../presets/themes.ts';
import { FirebaseAdapter } from './adapters/firebase.ts';
import { LocalAdapter } from './adapters/local.ts';
import { isValidKey } from './adapters/tree.ts';
import type { SyncAdapterX } from './adapters/types.ts';
import { pushId } from './pushid.ts';
import { artChangeLabel, artChangeOf } from './artLabel.ts';
import { lookHistoryLabel } from './lookLabel.ts';
import {
  NAME_MAX,
  TITLE_IDS,
  checkAssetData,
  checkThumb,
  cleanText,
  isAiTarget,
  isAvatar,
  isUid,
  isMissionId,
  isVoteValue,
  jsonEqual,
  readAbout,
  readArtStyle,
  readAssetData,
  readAssetMeta,
  readCursor,
  readFollow,
  readHistory,
  readLikes,
  readLock,
  readMember,
  readMeta,
  readOptions,
  readRequest,
  readSealed,
  readSealedEdit,
  isEditKey,
  isTextSpot,
  readSnapshot,
  readVotes,
  reconcile,
  rec,
} from './sanitize.ts';

// ───── 数字の決まり ─────
export const TRANSIENT_MS = 80;
export const CURSOR_MS = 83;
export const CURSOR_STALE_MS = 10_000;
export const HELPER_ALIVE_MS = 30_000;
export const LOCK_REFRESH_MS = 5_000;
export const REQUESTS_SHOWN = 30;
/** データベースに残すたのみごとの数（古いものから消す） */
export const REQUESTS_KEEP = 60;
/** 保存の数の上限（超えたら古い自動保存から消す） */
export const SNAPSHOTS_KEEP = 40;
const TICK_MS = 1000;
const UNDO_CHECK_MS = 3000;
/** 進行役の引きつぎ: 決まりを見分ける読みこみ（PROTOCOL.md §1）と、書きこみ 1 つずつの待ち時間 */
const CLAIM_READ_MS = 8000;
const CLAIM_WRITE_MS = 15_000;
/** 引きつぎがだめだったあと、手元の hostUid が元にもどるのを待つ長さ */
const CLAIM_SETTLE_MS = 1500;

type DesignKey = Exclude<keyof DesignState, 'v'>;
const ALL_KEYS: DesignKey[] = ['orientation', 'titleVariant', 'layout', 'theme', 'type', 'figure', 'flags', 'slots', 'stickers', 'blockScale', 'sushiNames'];
/** 履歴の種類ごとの、もどす欄（scope が書かれていない古い履歴のため） */
const SCOPE_OF: Record<HistoryEntry['kind'], DesignKey[]> = {
  theme: ['theme'],
  layout: ['orientation', 'layout', 'type', 'figure'],
  title: ['titleVariant'],
  restore: ALL_KEYS,
  size: ['type', 'figure'],
  flag: ['flags'],
  art: ['stickers', 'slots'],
  text: [],
};
/** 同じ人が同じ種類の操作をこの時間の中で続けたら、履歴を 1 つにまとめる */
export const HISTORY_MERGE_MS = 10_000;
/** これより長く履歴が増えていなければ、入ったときに「作業の前」を自動保存する */
export const WORK_GAP_MS = 30 * 60_000;
/** だれがどのタブにいるかを書く間隔の下限 */
export const PRESENCE_MS = 300;
/** スタンプの素材の上限（イラストの上限とは別。色ちがいも 1 つに数える） */
export const STAMP_ASSETS_MAX = 90;
/** スタンプの素材か（reqId が「stamp:」で始まる）。自分たちの絵の枠とは別に数える */
const isStampMeta = (a: { reqId?: unknown } | null | undefined): boolean => typeof a?.reqId === 'string' && a.reqId.startsWith('stamp:');
/** 履歴に出すブロックの名前（内容包の見出しを渡されなかったとき） */
const BLOCK_NAME: Record<BlockId, string> = {
  title: 'タイトル',
  toi: '問い',
  houhou: '方法',
  kekka: '結果',
  dokomade: 'どこまで',
  chuumoku: '注目',
  kousatsu: '考察',
  genkai: '限界',
  anata: 'シール欄',
  refs: '引用文献',
  shaji: '謝辞',
};
/** 履歴に出す場所の名前（setSlot の place が渡されなかったとき） */
const SLOT_NAME: Record<Exclude<SlotId, `participant:${ParticipantKey}`>, string> = {
  'place:self': '図の行1',
  'place:screen': '図の行2',
  'place:beyond': '図の行3',
  group: 'グループのマーク',
  hero: 'タイトルの横',
};
/** 〔紙におさめる〕の履歴の説明（ほかの人には「〇〇が 紙におさめた」と出る） */
export const FIT_LABEL = 'はみ出しを自動調整';
/** 履歴に、もどす欄（scope）を足したもの。データベースにもこの形で入る（契約の HistoryEntry に欄を 1 つ足しただけ） */
export type HistoryEntryX = HistoryEntry & { scope?: DesignKey[] };

/** undo を確かめているあいだの、もどす計算の材料 */
interface UndoOverlay {
  keys: DesignKey[];
  /** 変える前（素材の無い絵は外したもの） */
  before: DesignState;
  /** 変えたあと（after の欄だけが意味を持つ）。古い記録では null */
  after: DesignState | null;
  /** after に入っている欄 */
  afterKeys: Set<DesignKey>;
  /** この操作で置いた絵。そのあと動かしていても、元に戻すと外す */
  added?: Set<string>;
  /** 絵の操作: 位置・重なり・絵の種類を、別々に比べて戻す */
  byPart?: boolean;
}

/** 絵 1 つの手直しを戻す。いまの値が「あと」と同じ所だけを「まえ」に（そのあとほかの変化があった所は、そのまま） */
function undoSticker(now: Sticker, after: Sticker, before: Sticker): Sticker {
  const out = { ...now } as Record<string, unknown>;
  for (const [i, part] of STICKER_PARTS.entries()) if (stickerPart(now, after, before, i) === 'ok') for (const f of part) out[f] = before[f];
  return out as unknown as Sticker;
}

const STICKER_PARTS: (keyof Sticker)[][] = [['anchor', 'x', 'y', 'w', 'rot'], ['layer', 'z'], ['assetId']];
type PartState = 'same' | 'ok' | 'done' | 'lost';
/** その操作が変えた所か（same = 変えていない）、いま戻せるか（done = もう元の形、lost = そのあと別の値に変わった） */
function stickerPart(now: Sticker, after: Sticker, before: Sticker, i: number): PartState {
  const part = STICKER_PARTS[i];
  if (part.every((f) => after[f] === before[f])) return 'same';
  if (part.every((f) => now[f] === before[f])) return 'done';
  // つかむだけで手前（z）に出るので、重なりは層だけで見る
  return part.every((f) => f === 'z' || now[f] === after[f]) ? 'ok' : 'lost';
}

/** 書き出し: 画像を同時に読む数と、1 つを待つ長さ */
const EXPORT_PARALLEL = 3;
const EXPORT_READ_MS = 30_000;
/** 読みこみ: 素材 1 つの書きこみを待つ長さと、ファイルの素材を見る上限 */
const IMPORT_WRITE_MS = 20_000;
const IMPORT_MAX_ITEMS = 1000;
const IMPORT_BAD = 'このファイルは読み込めませんでした。書き出したファイル（.json）か確認してください';
const IMPORT_LOCKED = 'ホストがロック中のため、読み込めません';
const importDecided = (t: ('title' | 'orientation')[]): string =>
  `${t.map((x) => (x === 'title' ? 'タイトル' : '用紙の向き')).join('・')}が今の決定とちがうため、ホストだけが読み込めます`;
const IMPORT_OFFLINE = 'オフラインのため、読み込めませんでした。接続してから、もう一度お試しください';
const IMPORT_WEAK = '通信が不安定なため、イラストをすべて読み込めませんでした。もう一度お試しください';
const IMPORT_CLOSED = 'ルームが閉じています。もう一度開いてください';

/** data URL の文字数の上限（中身の大きさ maxBytes から。base64 と前置きのぶん） */
function dataUrlMaxLen(maxBytes: number): number {
  return Math.ceil((maxBytes * 4) / 3) + 100;
}

/** もどす確かめができなかったとき（回線が切れた・時間切れ）の知らせ */
const UNDO_OFFLINE = 'オフラインのため、元に戻せませんでした';

const FLAG_LABEL = {
  anata: { true: 'シール欄を表示', false: 'シール欄を非表示に' },
} as const;

const TITLE_LABEL: Record<TitleVariantId, string> = { toi: '問いかけ', ketsuron: '結論', katari: '語り', jibun: OWN_TITLE_LABEL };

/** データベースに置く形（layout は文字列） */
export function storedDesign(d: DesignState): Record<string, unknown> {
  return { ...d, layout: JSON.stringify(d.layout) };
}

/** 最初のデザイン（横）。内容包を渡すと、その内容包の始まりの配置・文字の大きさ・図の大きさにする */
export function defaultDesign(pack?: ContentPack | null): DesignState {
  return makeDesign(presetFor(pack, 'landscape'), SHIROKURO);
}

/** 招待リンクから同期の口を作る（Firebase の設定があれば Firebase、無ければ単機モード） */
export function createAdapter(link: Pick<RoomLink, 'firebase'>): SyncAdapter {
  return link.firebase ? new FirebaseAdapter(link.firebase) : new LocalAdapter();
}

function lockPaths(id: string): string[] {
  if (id === 'layout') return ['layout'];
  if (id === 'theme') return ['theme'];
  return [`stickers/${id}`];
}

function lockIdOf(path: string): string {
  return path.startsWith('stickers/') ? path.slice('stickers/'.length) : path;
}

function sameOrder(a: object, b: object): boolean {
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k, i) => k === kb[i]);
}

/** cur の値を、order のキーの並びにする（値は cur のものを使う） */
function reorder<T extends object>(cur: T, order: T): T {
  const out: Record<string, unknown> = {};
  const c = cur as Record<string, unknown>;
  for (const k of Object.keys(order)) out[k] = c[k];
  return out as T;
}

function okKey(id: unknown, max = 64): id is string {
  return typeof id === 'string' && id.length <= max && isValidKey(id);
}

function deepMerge(base: unknown, patch: unknown): unknown {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return patch === undefined ? base : patch;
  const out: Record<string, unknown> = { ...rec(base) };
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (v === undefined) continue;
    out[k] = deepMerge(out[k], v);
  }
  return out;
}

function chars(s: string, max: number): string {
  return Array.from(s).slice(0, max).join('');
}

function withTimeout<T>(p: Promise<T>, ms: number, timers: Set<ReturnType<typeof setTimeout>>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => {
      timers.delete(t);
      reject(new Error('timeout'));
    }, ms);
    timers.add(t);
    p.then(
      (v) => {
        clearTimeout(t);
        timers.delete(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        timers.delete(t);
        reject(e);
      },
    );
  });
}

/** RoomStore に、診断とテストのための読みものを少し足したもの */
export interface RoomStoreX extends RoomStore {
  /** いちばん最近の、書きこみや読みこみの失敗（開発者むけ。画面には出さない） */
  readonly lastError: ReadonlySignal<string | null>;
}

export function openRoom(opts: OpenRoomOptions): RoomStoreX {
  const { roomId, uid } = opts;
  const ax = opts.adapter as SyncAdapterX;
  const DEFAULT = defaultDesign();
  const BASE: DesignState = opts.create?.design ? normalizeDesign(opts.create.design, DEFAULT) : DEFAULT;

  let destroyed = false;
  const unsubs: Unsubscribe[] = [];
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (ms: number, fn: () => void): void => {
    if (destroyed) return;
    const t = setTimeout(() => {
      timers.delete(t);
      if (!destroyed) safe(fn);
    }, ms);
    timers.add(t);
  };
  /** later と同じ（片づけで止まる）。止めたいときのために id を返す */
  const later2 = (ms: number, fn: () => void): ReturnType<typeof setTimeout> => {
    const t = setTimeout(() => {
      timers.delete(t);
      if (!destroyed) safe(fn);
    }, ms);
    timers.add(t);
    return t;
  };

  // ───── 状態 ─────
  const lastError = signal<string | null>(null);
  const adapterStatus = signal<SyncStatus>('connecting');
  const writeFailed = signal(false);
  const status = computed<SyncStatus>(() => (writeFailed.value && adapterStatus.value === 'online' ? 'offline' : adapterStatus.value));
  const phase = signal<'loading' | 'ready' | 'missing'>('loading');
  const meta = signal<RoomMeta | null>(null);
  const joined = signal<Member | null>(null);
  const membersMap = signal<Record<string, Member>>({});
  const cursors = signal<Record<string, Cursor>>({});
  const locks = signal<Record<string, Lock>>({});
  const design = signal<DesignState>(BASE);
  const votes = signal<Record<VoteTopic, Record<string, VoteValue>>>({ title: {}, orientation: {} });
  const likes = signal<Record<string, string[]>>({});
  const assetsMap = signal<Record<string, AssetMeta>>({});
  const requestsMap = signal<Record<string, AiRequest>>({});
  const options = signal<Record<string, AiOptions>>({});
  const artStyleRaw = signal<ArtStyle | null>(null);
  const artStyleChange = signal<{ by: string; at: number; label: string | null } | null>(null);
  const snapshotsMap = signal<Record<string, Snapshot>>({});
  const historyMap = signal<Record<string, HistoryEntryX>>({});
  const hiddenHistory = signal<ReadonlySet<string>>(new Set());
  const sealed = signal<SealedPack | null>(null);
  // ───── 文の直し（封をしたまま届く。開いたものは、この端末のメモリの中だけ） ─────
  const textKey = isKey(opts.textKey) ? opts.textKey : null;
  /** 鍵は editKey（path の / を戻したもの） */
  const editsRaw = signal<Record<string, SealedEdit>>({});
  const textEdits = signal<TextEdits>({});
  const packOwnTitle = signal(false);
  const hasOwnTitle = computed(() => packOwnTitle.value || OWN_TITLE_PATH in editsRaw.value);
  /** 開いた中身（iv ごと。封は書くたびに新しい iv になる）。null = 開けない */
  const openedEdits = new Map<string, { path: string; value: TextEdit['value']; base: string; o: TextEdit['o'] } | null>();
  let editsSeq = 0;
  const clock = signal(0);
  /**
   * 進行役を引きつぐ途中（claimHost の 3 の答えが来るまで、だめなら hostUid が元にもどるまで）。
   * SDK は書きこみを先に手元に当てるので、合いことばがちがっても一瞬 hostUid = 自分 に見える（PROTOCOL.md §3 の flash）。
   * そのあいだ isHost を true にしない（進行役だけの処理が一瞬でも動かないように）。
   */
  const claiming = signal(false);
  /** undo を確かめている途中（2 回目の undo は受けつけない。canUndo も false） */
  const undoBusy = signal(false);
  /** サーバーにまだ届いていない書きこみの数 */
  const pendingCount = signal(0);

  const isHost = computed(() => !claiming.value && meta.value !== null && meta.value.hostUid !== '' && meta.value.hostUid === uid);
  const me = computed(() => joined.value);
  const byNewest = <T extends { at: number; id: string }>(a: T, b: T): number => b.at - a.at || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
  const allMembers = computed(() =>
    Object.values(membersMap.value).sort((a, b) => a.joinedAt - b.joinedAt || (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0)),
  );
  // つないだスマホ（owner のある人）は、メンバーに数えない（人数・投票・♡・並べる所が、ぜんぶそのまま正しくなる）
  const members = computed(() => allMembers.value.filter((m) => !m.owner));
  const companions = computed(() => allMembers.value.filter((m) => !!m.owner));
  /** setPresence で最後に頼まれたタブ（入る前に呼ばれた分も、ここに残す） */
  let wantTab: MissionId | undefined;
  /** いま文を直している所（undefined = まだ頼まれていない、null = 閉じた） */
  let wantText: string | null | undefined;
  const presenceTick = signal(0);
  /** だれがどのタブにいるか（自分も入る。つないだスマホは入れない）。自分の行は、頼まれたタブをすぐ出す */
  const presence = computed(() => {
    void presenceTick.value;
    const spot = (tab?: MissionId, text?: string | null): { tab?: MissionId; text?: string } => ({ ...(tab ? { tab } : {}), ...(text ? { text } : {}) });
    const out: Record<string, { tab?: MissionId; text?: string }> = {};
    for (const m of members.value) out[m.uid] = spot(m.tab, m.text);
    const mine = joined.value;
    if (!mine?.owner && (mine || out[uid])) {
      out[uid] = spot(wantTab ?? mine?.tab, wantText);
    }
    return out;
  });
  // 300ms より細かくは書かない。続けて呼ばれたら、最後の 1 つを必ず書く（間引きで最後が落ちない）
  let presenceLast = 0;
  let presenceTimer: ReturnType<typeof setTimeout> | null = null;
  function writePresence(): void {
    presenceTimer = null;
    if (destroyed) return;
    presenceLast = Date.now();
    void wUpdate(P.member(uid), { tab: wantTab ?? null, text: wantText ?? null });
  }
  function schedulePresence(): void {
    if (presenceTimer !== null) return;
    const wait = PRESENCE_MS - (Date.now() - presenceLast);
    if (wait <= 0) writePresence();
    else presenceTimer = later2(wait, writePresence);
  }
  /** このタブが、だれかのつないだスマホか */
  const isCompanion = (): boolean => !!joined.peek()?.owner;
  const assets = computed(() => Object.values(assetsMap.value).sort(byNewest));
  const requests = computed(() => Object.values(requestsMap.value).sort(byNewest).slice(0, REQUESTS_SHOWN));
  const snapshots = computed(() => Object.values(snapshotsMap.value).sort(byNewest));
  const history = computed(() => {
    const hidden = hiddenHistory.value;
    return Object.values(historyMap.value)
      .filter((h) => !hidden.has(h.id))
      .sort(byNewest);
  });
  const canEdit = computed(() => {
    const m = meta.value;
    return phase.value === 'ready' && joined.value !== null && m !== null && (!m.locked || isHost.value);
  });
  /** 決めた絵が消されていたら、その印（anchorAssetId）は無いものとして扱う */
  const artStyle = computed<ArtStyle | null>(() => {
    const a = artStyleRaw.value;
    if (!a || !a.anchorAssetId || assetsMap.value[a.anchorAssetId]) return a;
    const rest: ArtStyle = { label: a.label, promptEn: a.promptEn, at: a.at };
    // 決めた絵が消えても、棚で選んだ見本は残す（見本にそろえて描きつづける）
    if (a.sampleId) rest.sampleId = a.sampleId;
    if (a.by) rest.by = a.by;
    return rest;
  });
  const helperAlive = computed(() => {
    const m = meta.value;
    if (!m || m.helperAliveAt <= 0) return false;
    return Math.abs(clock.value - m.helperAliveAt) <= HELPER_ALIVE_MS;
  });

  const now = (): number => {
    try {
      const t = ax.now();
      return Number.isFinite(t) ? t : Date.now();
    } catch {
      return Date.now();
    }
  };
  clock.value = now();

  function setIf<T>(sig: Signal<T>, next: T): void {
    const r = reconcile(sig.value, next);
    if (r !== sig.value) sig.value = r;
  }

  function fail(where: string, e: unknown): void {
    const msg = `${where}: ${e instanceof Error ? e.message : String(e)}`;
    lastError.value = msg;
    console.warn('[room]', msg);
  }

  /** 中で何が起きても、外へ例外を出さない */
  function safe<T>(fn: () => T, fallback?: T, where = 'room'): T {
    try {
      return fn();
    } catch (e) {
      fail(where, e);
      return fallback as T;
    }
  }

  /**
   * 届くまで pending に数える。Firebase は切れているあいだ書きこみの約束を終わらせないので、そのあいだは減らない（それが正しい）。
   * 失敗して終わったものも、終わった時点で数から外す（失敗は lastError に出る）。
   */
  function track<T>(p: Promise<T>): Promise<T> {
    pendingCount.value += 1;
    const done = (): void => {
      pendingCount.value = Math.max(0, pendingCount.peek() - 1);
    };
    p.then(done, done);
    return p;
  }

  // ───── 書きこみ（失敗したら 1 回だけやり直す。それでもだめなら status に出す） ─────
  const writeGen = new Map<string, number>();
  /** やり直しの途中も「まだ届いていない」に数える */
  function write(key: string, fn: () => Promise<unknown>): Promise<void> {
    return track(writeTry(key, fn, 0));
  }
  function writeTry(key: string, fn: () => Promise<unknown>, attempt: number): Promise<void> {
    const gen = (writeGen.get(key) ?? 0) + (attempt === 0 ? 1 : 0);
    if (attempt === 0) writeGen.set(key, gen);
    let p: Promise<unknown>;
    try {
      p = fn();
    } catch (e) {
      p = Promise.reject(e);
    }
    return p.then(
      () => {
        if (writeFailed.value) writeFailed.value = false;
        // 書けたら、前の失敗の知らせは消す（画面の「送れなかった」は一時のもの）
        if (lastError.peek() !== null) lastError.value = null;
      },
      (e) =>
        new Promise<void>((resolve) => {
          if (attempt === 0 && !destroyed) {
            later(800, () => {
              // その間に同じ場所へ新しい値を書いていたら、古い値でやり直さない
              if (writeGen.get(key) !== gen) return resolve();
              writeTry(key, fn, 1).then(resolve);
            });
            if (destroyed) resolve();
            return;
          }
          writeFailed.value = true;
          fail(`write ${key}`, e);
          resolve();
        }),
    );
  }
  const wSet = (path: string, value: unknown) => write(path, () => ax.set(path, value));
  const wRemove = (path: string) => write(path, () => ax.remove(path));
  const wUpdate = (path: string, patch: Record<string, unknown>) =>
    write(`${path}|${Object.keys(patch).sort().join(',')}`, () => ax.update(path, patch));

  // ───── デザイン ─────
  /** いちばん最近に届いた design の枝（自分の書きこみもすぐここに入る） */
  let raw: unknown = null;
  /** 間引いていて、まだ送っていない場所（'layout' / 'theme' / 'stickers/<id>'） */
  const pendingPaths = new Set<string>();
  /** ロックを持ってドラッグしている場所（外から来た値を無視する） */
  const holdPaths = new Set<string>();
  /**
   * undo を確かめているあいだ（get の答えを待つあいだ）、もどしたあとの形を先に見せる。
   * 値を写して持つのではなく、届いた最新の形に毎回 3 方向の計算をかけて見せる（そのあいだに届いたほかの人の絵も出る）。
   */
  let undoOverlay: UndoOverlay | null = null;

  function derive(): DesignState {
    let d = normalizeDesign(raw, BASE);
    if (undoOverlay) d = planUndo(d, undoOverlay).next;
    if (pendingPaths.size === 0 && holdPaths.size === 0) return d;
    const cur = design.value;
    for (const p of new Set([...pendingPaths, ...holdPaths])) {
      if (p === 'layout') d.layout = cur.layout;
      else if (p === 'theme') d.theme = cur.theme;
      else if (p === 'blockScale' || p.startsWith('blockScale/')) {
        if (cur.blockScale) d.blockScale = cur.blockScale;
        else delete d.blockScale;
      }
      else if (p.startsWith('stickers/')) {
        const id = p.slice('stickers/'.length);
        d.stickers = { ...d.stickers };
        if (cur.stickers[id]) d.stickers[id] = cur.stickers[id];
        else delete d.stickers[id];
      }
    }
    return d;
  }

  function applyInbound(): void {
    const next = derive();
    const cur = design.peek();
    const r = reconcile(cur, next);
    if (r !== cur) {
      design.value = r;
      return;
    }
    // 中身は同じでも、絵・場所の id の並びが届いた形とちがえば、届いた並びに合わせる（同じオブジェクトのまま並べ直す）。
    // 手元で先に作った並び（もどすの下見など）が残ると、人によって並びがちがったままになるため。
    const st = sameOrder(cur.stickers, next.stickers);
    const sl = sameOrder(cur.slots, next.slots);
    if (st && sl) return;
    design.value = { ...cur, stickers: st ? cur.stickers : reorder(cur.stickers, next.stickers), slots: sl ? cur.slots : reorder(cur.slots, next.slots) };
  }

  function rawSticker(id: string): boolean {
    const s = rec(rec(rec(raw).stickers)[id]);
    return typeof s.assetId === 'string' && s.assetId.length > 0;
  }

  function dropMissingAssets(d: DesignState): DesignState {
    const have = assetsMap.value;
    const slots: DesignState['slots'] = {};
    for (const [k, v] of Object.entries(d.slots) as [SlotId, string][]) if (have[v]) slots[k] = v;
    const stickers: Record<string, Sticker> = {};
    for (const [k, s] of Object.entries(d.stickers)) if (have[s.assetId]) stickers[k] = s;
    return { ...d, slots, stickers };
  }

  /** 変えたあとの、scope の欄だけ（部屋に入っている形のまま）の JSON。もどすときの 3 方向の「あと」 */
  function afterJson(after: DesignState, scope: DesignKey[]): string {
    const st = storedDesign(after);
    const o: Record<string, unknown> = {};
    for (const k of scope) o[k] = st[k];
    return JSON.stringify(o);
  }

  /** 絵の操作の記録: other とちがう絵・場所だけ（もどすとき、入っていない絵にはさわらない） */
  function artJson(d: DesignState, other: DesignState, scope: DesignKey[]): string {
    const o: Record<string, unknown> = {};
    for (const k of scope) {
      if (k !== 'stickers' && k !== 'slots') continue;
      const mine = d[k] as Record<string, unknown>;
      const his = other[k] as Record<string, unknown>;
      o[k] = Object.fromEntries(Object.entries(mine).filter(([id, v]) => !jsonEqual(v, his[id] ?? null)));
    }
    return JSON.stringify(o);
  }

  function historyPatch(
    kind: HistoryEntry['kind'],
    label: string,
    before: DesignState,
    after: DesignState,
    scope?: DesignKey[],
    alone?: boolean,
  ): Record<string, unknown> {
    // 同じ人が同じ種類を 10 秒以内に続けた: 増やさない（最初の「変える前」を残し、説明ともどす欄を足し、「あと」を最後の値にする）
    // 「紙におさめた」は 1 回で当てる一手なので、前後の目もりの操作とまとめない（「もどす」1 回で、おさめる前のはみ出した形に返るため）
    const newest = history.peek()[0] as HistoryEntryX | undefined;
    if (
      kind !== 'restore' &&
      !alone &&
      newest &&
      newest.by === uid &&
      newest.kind === kind &&
      newest.label !== FIT_LABEL &&
      Math.abs(now() - newest.at) < HISTORY_MERGE_MS
    ) {
      const had = newest.scope ?? SCOPE_OF[kind];
      const merged = [...new Set([...had, ...(scope ?? SCOPE_OF[kind])])];
      const out: Record<string, unknown> = {};
      const l = chars(label, 40);
      if (l !== newest.label) out[`${P.history}/${newest.id}/label`] = l;
      if (merged.length !== had.length || !newest.scope) out[`${P.history}/${newest.id}/scope`] = merged;
      out[`${P.history}/${newest.id}/after`] = afterJson(after, merged);
      return out;
    }
    const id = pushId(now());
    const sc = scope && scope.length > 0 ? scope : SCOPE_OF[kind];
    const entry: HistoryEntryX = {
      id,
      kind,
      label: chars(label, 40),
      by: uid,
      at: now(),
      // 絵の操作は、変わった絵だけを書く（動かすたびに、ポスターまるごとの写しを送らない）
      before: kind === 'art' ? artJson(before, after, sc) : JSON.stringify(storedDesign(before)),
      after: kind === 'art' ? artJson(after, before, sc) : afterJson(after, sc),
    };
    if (scope && scope.length > 0) entry.scope = scope;
    const patch: Record<string, unknown> = { [`${P.history}/${id}`]: entry };
    return Object.assign(patch, historyTrim(1));
  }

  /** 履歴をあと add 件足すときに、上限からあふれる古いものを消す patch */
  function historyTrim(add: number): Record<string, unknown> {
    const patch: Record<string, unknown> = {};
    const old = Object.values(historyMap.peek()).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
    const extra = old.length + add - HISTORY_KEEP;
    for (let i = 0; i < extra; i += 1) patch[`${P.history}/${old[i].id}`] = null;
    return patch;
  }

  /** 履歴の文の中の、絵の呼び方（「スタンプ「星」」「イラスト「まぐろ」」。素材がもう無ければ「イラスト」） */
  function artName(assetId: string | undefined): string {
    const a = assetId ? assetsMap.peek()[assetId] : undefined;
    const noun = isStampMeta(a) ? 'スタンプ' : 'イラスト';
    const label = cleanText(a?.label, 12);
    return label && label !== noun ? `${noun}「${label}」` : noun;
  }

  // ───── 文の直し ─────
  const editPath = (key: string): string => P.edit(key.replace(/\//g, '|'));

  /** 届いた封を開いて textEdits にする。開けないもの（鍵がちがう・こわれている・置き場所と中の名前が合わない）は入れない */
  async function openEdits(): Promise<void> {
    if (!textKey) return;
    const seq = (editsSeq += 1);
    const raws = editsRaw.peek();
    await Promise.all(
      Object.entries(raws).map(async ([key, e]) => {
        if (openedEdits.has(e.iv)) return;
        const x = rec(await openJson(e, textKey));
        const o = x.o === 'landscape' || x.o === 'portrait' || x.o === 'both' ? x.o : null;
        const good = typeof x.path === 'string' && typeof x.base === 'string' && o !== null && editKey(x.path, o) === key && x.value !== undefined && x.value !== null;
        openedEdits.set(e.iv, good ? { path: x.path as string, value: x.value as TextEdit['value'], base: x.base as string, o: o! } : null);
      }),
    );
    if (destroyed || seq !== editsSeq) return;
    const next: Record<string, TextEdit> = {};
    for (const [key, e] of Object.entries(raws)) {
      const x = openedEdits.get(e.iv);
      if (x) next[key] = { ...x, by: e.by, at: e.at };
    }
    setIf(textEdits, next as TextEdits);
  }

  const textBlocked = computed<TextBlocked>(() =>
    !textKey ? 'no-key' : joined.value === null || joined.value.owner ? 'not-joined' : status.value !== 'online' ? 'offline' : !canEdit.value ? 'locked' : null,
  );

  /** 履歴に出す文。どの文かだけで、中身は出さない */
  function textLabel(done: { path: string; value: unknown }[]): string {
    const own = done.find((c) => c.path === OWN_TITLE_PATH);
    if (own && done.length === 1) {
      if (own.value === null) return `タイトルの「${OWN_TITLE_LABEL}」を削除`;
      if (!(OWN_TITLE_PATH in editsRaw.peek())) return `タイトルに「${OWN_TITLE_LABEL}」を追加`;
    }
    const names = new Set(
      done.map(({ path }) => {
        const id = blockOfPath(path);
        const v = id === 'title' ? path.split('/')[1] : '';
        return v in TITLE_LABEL ? `タイトル「${TITLE_LABEL[v as TitleVariantId]}」` : `「${BLOCK_NAMES[id]}」`;
      }),
    );
    const back = done.every((c) => c.value === null);
    return `${names.size === 1 ? `${[...names][0]}の` : ''}文を${back ? 'もとに戻す' : '変更'}`;
  }

  /** 「自分たちの案」が無くなるときに、いっしょに書くもの: その案への投票・選択・決定を外す */
  function dropOwnTitle(): Record<string, unknown> {
    if (packOwnTitle.peek()) return {}; // もとの内容包にも、この案がある
    const patch: Record<string, unknown> = {};
    for (const [who, v] of Object.entries(votes.peek().title)) if (v === 'jibun') patch[P.vote('title', who)] = null;
    if (design.peek().titleVariant === 'jibun') patch[`${P.design}/titleVariant`] = TITLE_IDS[0];
    if (isHost.peek() && meta.peek()?.decided?.title === 'jibun') patch[`${P.meta}/decided/title`] = null;
    return patch;
  }

  async function commitTexts(changes: TextChange[], pack: ContentPack): Promise<SetTextsResult> {
    const stop = (): SetTextsResult | null => {
      const why = destroyed ? 'failed' : textBlocked.peek();
      return why ? { ok: false, reason: why } : null;
    };
    const no = stop();
    if (no) return no;
    const orientation = design.peek().orientation;
    const cur = textEdits.peek();
    const jobs: { key: string; path: string; inner: { path: string; value: TextEdit['value']; base: string; o: TextEdit['o'] } | null; drop: string[] }[] = [];
    for (const c of changes) {
      const { path } = c;
      if (path === OWN_TITLE_PATH) {
        if (c.value === null) {
          if (!packOwnTitle.peek() && meta.peek()?.decided?.title === 'jibun' && !isHost.peek()) return { ok: false, reason: 'host-decision', path };
          jobs.push({ key: path, path, inner: null, drop: [path] });
          continue;
        }
        const r = checkOwnTitle(c.value);
        if (!r.ok) return { ok: false, reason: r.reason, path };
        if (!sameText(cur[path]?.value, r.value)) jobs.push({ key: path, path, inner: { path, value: r.value, base: '', o: 'both' }, drop: [] });
        continue;
      }
      // 直しは、いまの向きの 1 件か、両方の向きの 1 件。もとに戻すときは、その両方を外す
      const both = [path, editKey(path, orientation)];
      if (c.value === null) {
        jobs.push({ key: path, path, inner: null, drop: both });
        continue;
      }
      const r = checkText(pack, orientation, path, c.value);
      if (!r.ok) return { ok: false, reason: r.reason, path };
      if (sameText(r.value, r.original)) {
        jobs.push({ key: path, path, inner: null, drop: both });
        continue;
      }
      const o = editOrientation(pack, path, orientation);
      const key = editKey(path, o);
      const base = textHash(r.original);
      if (cur[key]?.base === base && sameText(cur[key].value, r.value)) continue;
      const other = o === 'both' ? [editKey(path, 'landscape'), editKey(path, 'portrait')] : [path];
      jobs.push({ key, path, inner: { path, value: r.value, base, o }, drop: other });
    }
    const sealedNow = await Promise.all(jobs.map((j) => (j.inner ? sealJson(j.inner, textKey!) : null)));
    // 封をしているあいだに、ロックがかかった・切れた
    const late = stop();
    if (late) return late;
    const t = Math.round(now());
    const raws = editsRaw.peek();
    const patch: Record<string, unknown> = {};
    const marks: NonNullable<HistoryEntry['texts']> = {};
    const mark = (key: string, next: SealedEdit | null): void => {
      patch[editPath(key)] = next;
      marks[key.replace(/\//g, '|')] = { b: raws[key] ?? null, a: next?.iv ?? null };
    };
    const done: { path: string; value: unknown }[] = [];
    let count = Object.keys(raws).length;
    for (const [i, j] of jobs.entries()) {
      const gone = j.drop.filter((k) => k in raws);
      const s = sealedNow[i];
      if (j.inner && !s) return { ok: false, reason: 'failed', path: j.path };
      for (const k of gone) mark(k, null);
      count -= gone.length;
      if (j.inner && s) {
        if (!(j.key in raws)) count += 1;
        openedEdits.set(s.iv, j.inner);
        mark(j.key, { v: 1, ...s, by: uid, at: t });
      } else if (gone.length === 0) continue;
      done.push({ path: j.path, value: j.inner ? true : null });
    }
    if (done.length === 0) return { ok: true, changed: 0 };
    if (count > TEXT_EDITS_MAX && count > Object.keys(raws).length) return { ok: false, reason: 'limit' };
    const id = pushId(now());
    const dropsOwn = patch[editPath(OWN_TITLE_PATH)] === null;
    const more = dropsOwn ? dropOwnTitle() : {};
    const variant = more[`${P.design}/titleVariant`];
    const entry: HistoryEntryX = {
      id,
      kind: 'text',
      label: chars(textLabel(done), 40),
      by: uid,
      at: now(),
      before: JSON.stringify(variant ? { titleVariant: design.peek().titleVariant } : {}),
      ...(variant ? { after: JSON.stringify({ titleVariant: variant }), scope: ['titleVariant' as const] } : {}),
      texts: marks,
    };
    try {
      const all = { ...patch, ...more, [`${P.history}/${id}`]: entry, ...historyTrim(1) };
      const send = (): Promise<void> => withTimeout(track(ax.update('', all)), IMPORT_WRITE_MS, timers);
      // 書けたかを画面に返す（保存できていないのに、編集を閉じてしまわないように）。1 回だけやり直す
      await send().catch(send);
    } catch {
      return { ok: false, reason: 'failed' };
    }
    return { ok: true, changed: done.length };
  }

  /** 場所の名前。協力者は、いまの呼び名で（「まぐろさんのマーク」） */
  function slotName(slot: SlotId): string {
    if (slot === 'participant:A' || slot === 'participant:B' || slot === 'participant:C') {
      return `${SUSHI_LABEL[participantSushi(design.peek())[slot.slice(-1) as ParticipantKey]]}さんのマーク`;
    }
    return SLOT_NAME[slot];
  }

  /**
   * デザインを変えて書く。candidate は normalizeDesign を通し、変わらなければ何もしない。
   * makePatch は、通したあとの値から、部屋の根からのパスの patch を作る。
   */
  /**
   * 「変える前」の無い履歴の行（だれかがちょうどその履歴をもどして消したところへ、続きの操作をまとめて書くと、
   * label・scope・after だけの行が残る）を片づける。読む側はもう無視している（害はない）が、ごみを残さない。
   * 正しい行は、いつも before ごと 1 回で書かれるので、before が無い行は、こわれた残りだけ。
   * 書くのは、つながっていて、変えられる人だけ（何人が同時に消しても同じ結果）。失敗しても何も出さない（lastError にしない）。
   */
  function sweepHistoryRow(id: string, v: unknown): void {
    if (!v || typeof v !== 'object' || Array.isArray(v) || 'before' in (v as object)) return;
    if (status.peek() !== 'online' || !canEdit.peek()) return;
    try {
      void ax.remove(`${P.history}/${id}`).catch(() => undefined);
    } catch {
      /* 片づけは、できなくてよい */
    }
  }

  function commitDesign(
    candidate: DesignState,
    makePatch: (n: DesignState) => Record<string, unknown>,
    hist?: { kind: HistoryEntry['kind']; label: string; scope?: DesignKey[]; alone?: boolean },
  ): boolean {
    const prev = design.value;
    const next = normalizeDesign(candidate, BASE);
    if (jsonEqual(prev, next)) return false;
    const patch = makePatch(next);
    if (hist) Object.assign(patch, historyPatch(hist.kind, hist.label, prev, next, hist.scope, hist.alone));
    setIf(design, next);
    void wUpdate('', patch);
    return true;
  }

  /**
   * いまの形（cur）から next へ変える書きこみ。変わった欄だけを書き、絵と場所は 1 つずつ書く。
   * design の根や design/stickers を丸ごと書かない（まだ届いていないほかの人の絵を、古い写しで消さないため）。
   */
  function diffPatch(cur: DesignState, next: DesignState): Record<string, unknown> {
    const patch: Record<string, unknown> = {};
    const st = storedDesign(next);
    for (const k of ALL_KEYS) {
      if (k === 'stickers' || k === 'slots') {
        const a = cur[k] as Record<string, unknown>;
        const b = next[k] as Record<string, unknown>;
        for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
          if (jsonEqual(a[id] ?? null, b[id] ?? null)) continue;
          patch[k === 'stickers' ? P.sticker(id) : `${P.slots}/${id}`] = b[id] ?? null;
        }
      } else if (!jsonEqual(cur[k] ?? null, next[k] ?? null)) {
        // 任意の欄（blockScale）が無くなったときは null で消す
        patch[`${P.design}/${k}`] = st[k] ?? null;
      }
    }
    return patch;
  }

  /** デザインを丸ごと置きかえる（もどす・読みこむ）。ドラッグ中の送りのこしは捨てる。その前の形を自動でのこす */
  /** 丸ごと置きかえると、ホストの決定と食いちがうもの（いまの形と同じなら、変わらないので数えない） */
  function decisionConflicts(next: DesignState): ('title' | 'orientation')[] {
    const dec = meta.peek()?.decided;
    const cur = design.peek();
    const out: ('title' | 'orientation')[] = [];
    if (dec?.title && next.titleVariant !== dec.title && next.titleVariant !== cur.titleVariant) out.push('title');
    if (dec?.orientation && next.orientation !== dec.orientation && next.orientation !== cur.orientation) out.push('orientation');
    return out;
  }

  function readSnapshotDesign(id: string): DesignState | null {
    const s = snapshotsMap.peek()[id];
    if (!s) return null;
    try {
      return dropMissingAssets(normalizeDesign(JSON.parse(s.design), BASE));
    } catch {
      return null;
    }
  }

  function commitWhole(next: DesignState, hist: { kind: HistoryEntry['kind']; label: string }, autoName: string): boolean {
    // 保存したあとに「自分たちの案」が消えていたら、いまの案のまま
    if (next.titleVariant === 'jibun' && !hasOwnTitle.peek()) next = { ...next, titleVariant: design.peek().titleVariant };
    // 決定と食いちがうものは、ホストだけ。ホストなら、食いちがう決定の印も同じ書きこみで外す
    const conflicts = decisionConflicts(next);
    if (conflicts.length > 0 && !isHost.peek()) return false;
    const undecide = Object.fromEntries(conflicts.map((t) => [`${P.meta}/decided/${t}`, null]));
    dropAllThrottles();
    holdPaths.clear();
    const prev = design.peek();
    // 「やること」の印は、丸ごと置きかえても残す（データベースの印は消さないので、手元もそろえる）
    if (prev.jobs) next = { ...next, jobs: prev.jobs };
    return commitDesign(next, (n) => ({ ...autoSnapshotPatch(autoName, prev), ...diffPatch(prev, n), ...undecide }), { ...hist, scope: ALL_KEYS });
  }

  /**
   * 3 方向でくらべて、もどしたあとの形と、書く patch を作る（契約 HistoryEntry.after の説明どおり）。
   * - ふつうの欄: いまの値が after と同じときだけ before にもどす（after の無い古い記録は、いつも before に）
   * - 絵と場所: id ごとに、いまの値が after と同じ（どちらも無い、も同じ）ときだけ before の値にする（無ければ消す）。
   *   after の無い古い記録では、さわらない
   * patch に入るのは、実際に変わる欄・id だけ。
   */
  function planUndo(cur: DesignState, ov: UndoOverlay): { next: DesignState; patch: Record<string, unknown> } {
    const next = { ...cur } as unknown as Record<string, unknown>;
    const patch: Record<string, unknown> = {};
    const bs = storedDesign(ov.before);
    for (const k of ov.keys) {
      const after = ov.after && ov.afterKeys.has(k) ? ov.after : null;
      if (k === 'stickers' || k === 'slots') {
        if (!after) continue;
        const A = after[k] as Record<string, unknown>;
        const B = ov.before[k] as Record<string, unknown>;
        const C = cur[k] as Record<string, unknown>;
        const out: Record<string, unknown> = { ...C };
        for (const id of new Set([...Object.keys(A), ...Object.keys(B), ...Object.keys(C)])) {
          const c = C[id] ?? null;
          const b = B[id] ?? null;
          if (k === 'stickers' && ov.byPart && c && b && A[id]) {
            // 絵の手直し: 変えた所だけを戻す（つかんだときに手前へ出た、などの別の変化があっても、位置は戻せる）
            const back = undoSticker(c as Sticker, A[id] as Sticker, b as Sticker);
            if (jsonEqual(back, c)) continue;
            out[id] = back;
            patch[P.sticker(id)] = back;
            continue;
          }
          // 入れ替える前の素材が、もう無い: 戻せないので、いまの絵のまま（消さない）
          if (k === 'stickers' && ov.byPart && c && A[id] && !b && !ov.added?.has(id)) continue;
          const placed = k === 'stickers' && c !== null && !!ov.added?.has(id);
          if (!placed && (!jsonEqual(c, A[id] ?? null) || jsonEqual(c, b))) continue;
          if (b === null) delete out[id];
          else out[id] = b;
          patch[k === 'stickers' ? P.sticker(id) : `${P.slots}/${id}`] = b;
        }
        next[k] = out;
      } else {
        if (after && !jsonEqual(cur[k] ?? null, after[k] ?? null)) continue;
        if (jsonEqual(cur[k] ?? null, ov.before[k] ?? null)) continue;
        next[k] = ov.before[k];
        patch[`${P.design}/${k}`] = bs[k] ?? null;
      }
    }
    return { next: normalizeDesign(next, BASE), patch };
  }

  /** のこした形の書きこみ（上限をこえたら、自動のものから古い順に消す） */
  function snapshotPatch(name: string, auto: boolean, d: DesignState): { id: string; patch: Record<string, unknown> } {
    const id = pushId(now());
    const snap: Snapshot = { id, name: cleanText(name, 12) || '保存したデザイン', by: uid, at: now(), design: JSON.stringify(storedDesign(d)) };
    if (auto) snap.auto = true;
    const patch: Record<string, unknown> = { [P.snapshot(id)]: snap };
    const all = Object.values(snapshotsMap.peek());
    let extra = all.length + 1 - SNAPSHOTS_KEEP;
    if (extra > 0) {
      const oldestFirst = (a: Snapshot, b: Snapshot) => a.at - b.at || (a.id < b.id ? -1 : 1);
      const order = [...all.filter((s) => s.auto).sort(oldestFirst), ...all.filter((s) => !s.auto).sort(oldestFirst)];
      for (const s of order) {
        if (extra <= 0) break;
        patch[P.snapshot(s.id)] = null;
        extra -= 1;
      }
    }
    return { id, patch };
  }

  /** 大きくもどす前の自動の「のこした形」。いちばん新しいものと同じ形なら増やさない */
  function autoSnapshotPatch(name: string, d: DesignState): Record<string, unknown> {
    const newest = snapshots.peek()[0];
    if (newest) {
      try {
        if (jsonEqual(normalizeDesign(JSON.parse(newest.design), BASE), d)) return {};
      } catch {
        /* 読めない保存とは比べない */
      }
    }
    return snapshotPatch(name, true, d).patch;
  }

  // 間引き（transient）
  interface Throttle {
    timer: ReturnType<typeof setTimeout> | null;
    last: number;
    send: (() => void) | null;
  }
  const throttles = new Map<string, Throttle>();

  function throttled(path: string, transient: boolean, send: () => void): void {
    let t = throttles.get(path);
    if (!t) {
      t = { timer: null, last: 0, send: null };
      throttles.set(path, t);
    }
    if (transient && held.has(lockIdOf(path))) holdPaths.add(path);
    const nowMs = Date.now();
    if (!transient || (t.timer === null && nowMs - t.last >= TRANSIENT_MS)) {
      if (t.timer !== null) {
        clearTimeout(t.timer);
        timers.delete(t.timer);
        t.timer = null;
      }
      t.send = null;
      pendingPaths.delete(path);
      t.last = nowMs;
      send();
      return;
    }
    t.send = send;
    pendingPaths.add(path);
    if (t.timer === null) {
      const th = t;
      th.timer = setTimeout(
        () => {
          timers.delete(th.timer!);
          th.timer = null;
          if (destroyed) return;
          flushThrottle(path);
        },
        Math.max(0, TRANSIENT_MS - (nowMs - t.last)),
      );
      timers.add(th.timer);
    }
  }

  function flushThrottle(path: string): void {
    const t = throttles.get(path);
    if (!t) return;
    if (t.timer !== null) {
      clearTimeout(t.timer);
      timers.delete(t.timer);
      t.timer = null;
    }
    const s = t.send;
    t.send = null;
    pendingPaths.delete(path);
    t.last = Date.now();
    // 送る直前にもう一度見る: 鍵がかかったあとに、ドラッグの最後の値を書かない
    if (s && editable()) safe(s, undefined, 'flush');
  }

  function dropThrottle(path: string): void {
    const t = throttles.get(path);
    if (t?.timer != null) {
      clearTimeout(t.timer);
      timers.delete(t.timer);
    }
    throttles.delete(path);
    pendingPaths.delete(path);
    dragBefore.delete(path);
  }

  /** ドラッグ（transient）が始まる前のデザイン。手を離したときの履歴の「変える前」 */
  const dragBefore = new Map<string, DesignState>();

  /**
   * layout / theme の編集を終える（transient でない呼び出し、またはドラッグ中に手放したとき）。
   * 最後の値を（データベースとちがえば）書き、変える前とちがえば履歴を 1 つ残す。1 回の update で。
   */
  function finishEdit(path: 'layout' | 'theme', fallbackBefore: DesignState, label?: string): void {
    if (!editable()) {
      // 鍵がかかった（か、閉じた）: 最後の値も履歴も書かない。手元はデータベースの値にもどす
      dropThrottle(path);
      holdPaths.delete(path);
      applyInbound();
      return;
    }
    const before = dragBefore.get(path) ?? fallbackBefore;
    dropThrottle(path);
    const cur = design.peek();
    const stored = normalizeDesign(raw, BASE);
    const patch: Record<string, unknown> = {};
    if (path === 'layout') {
      if (!jsonEqual(stored.layout, cur.layout)) patch[P.layout] = JSON.stringify(cur.layout);
      if (!jsonEqual(before.layout, cur.layout)) Object.assign(patch, historyPatch('layout', cleanText(label, 40) || 'ブロックを移動', before, cur, ['layout']));
    } else {
      // つまみを動かして元の値にもどしただけなら、id も元にもどす（'custom' にしない）
      if (!jsonEqual(before.theme, cur.theme) && jsonEqual(before.theme, { ...cur.theme, id: before.theme.id })) {
        setIf(design, { ...cur, theme: before.theme });
      }
      const fin = design.peek();
      if (!jsonEqual(stored.theme, fin.theme)) patch[P.theme] = fin.theme;
      if (!jsonEqual(before.theme, fin.theme)) Object.assign(patch, historyPatch('theme', 'スタイルを調整', before, fin, ['theme']));
    }
    if (Object.keys(patch).length > 0) void wUpdate('', patch);
  }

  /**
   * 絵の手直しを終える（transient でない書きこみ、または引いている途中で手放したとき）。
   * 最後の値を書き、引きはじめとちがえば、履歴を 1 つ残す。1 回の update で。
   */
  function finishSticker(id: string, fallbackBefore: DesignState): void {
    const path = `stickers/${id}`;
    const before = dragBefore.get(path) ?? fallbackBefore;
    dropThrottle(path);
    const cur = design.peek();
    const s = cur.stickers[id];
    if (!editable() || !s || !rawSticker(id)) {
      // 鍵がかかった・ほかの人が消した（または素材が消された）: 書かない。よみがえらせない
      holdPaths.delete(path);
      applyInbound();
      return;
    }
    const patch: Record<string, unknown> = {};
    if (!jsonEqual(normalizeDesign(raw, BASE).stickers[id] ?? null, s)) patch[P.sticker(id)] = s;
    const was = before.stickers[id];
    const from = was && assetsMap.peek()[was.assetId];
    const to = assetsMap.peek()[s.assetId];
    const what = was ? artChangeOf(was, s, isStampMeta(from) && isStampMeta(to) && from?.label === to?.label) : null;
    if (what && was) {
      // 引いているあいだに届いた、ほかの絵の変化は、この履歴に入れない
      const b4: DesignState = { ...cur, stickers: { ...cur.stickers, [id]: was } };
      Object.assign(patch, historyPatch('art', artChangeLabel(artName(was.assetId), what, artName(s.assetId)), b4, cur, ['stickers'], true));
    }
    if (Object.keys(patch).length > 0) void wUpdate('', patch);
  }

  function dropAllThrottles(): void {
    for (const p of [...throttles.keys()]) dropThrottle(p);
  }

  const editable = (): boolean => !destroyed && canEdit.peek();

  // ───── ロック ─────
  const held = new Map<string, { lastAt: number }>();

  function liveLock(id: string): Lock | null {
    const l = locksRaw[id];
    if (!l) return null;
    return now() - l.at < LOCK_TTL_MS ? l : null;
  }

  let locksRaw: Record<string, Lock> = {};

  function refreshLocks(): void {
    const t = now();
    const out: Record<string, Lock> = {};
    for (const [id, l] of Object.entries(locksRaw)) if (t - l.at < LOCK_TTL_MS) out[id] = l;
    for (const [id, h] of held) out[id] = { uid, at: h.lastAt };
    setIf(locks, out);
  }

  function writeLock(id: string): void {
    const h = held.get(id);
    if (!h) return;
    h.lastAt = now();
    void wSet(P.lock(id), { uid, at: h.lastAt });
  }

  function yieldLock(id: string): void {
    if (!held.delete(id)) return;
    ax.cancelRemoveOnDisconnect?.(P.lock(id));
    for (const p of lockPaths(id)) {
      dropThrottle(p);
      holdPaths.delete(p);
    }
    applyInbound();
  }

  function onLocks(v: unknown): void {
    const next: Record<string, Lock> = {};
    for (const [id, x] of Object.entries(rec(v))) {
      const l = readLock(x);
      if (l) next[id] = l;
    }
    locksRaw = next;
    for (const [id, h] of [...held]) {
      const r = next[id];
      if (!r) {
        // 自分のロックが消えた（同じ uid の別のタブが手放した、など）: 持っている間は書き直す
        if (adapterStatus.peek() === 'online') writeLock(id);
      } else if (r.uid !== uid) {
        // 同時に取った: uid の小さいほうが勝つ。自分の取った時刻よりずっとあとの他人のロックは、正しく取られたもの
        if (r.at < h.lastAt + LOCK_TTL_MS && uid < r.uid) writeLock(id);
        else yieldLock(id);
      }
    }
    refreshLocks();
  }

  function releaseLock(id: string): void {
    if (!held.has(id)) return;
    for (const p of lockPaths(id)) {
      if ((p === 'layout' || p === 'theme') && dragBefore.has(p)) finishEdit(p, design.peek());
      else if (p.startsWith('stickers/') && dragBefore.has(p)) finishSticker(id, design.peek());
      else flushThrottle(p);
    }
    held.delete(id);
    ax.cancelRemoveOnDisconnect?.(P.lock(id));
    const r = locksRaw[id];
    if (!r || r.uid === uid) void wRemove(P.lock(id));
    for (const p of lockPaths(id)) holdPaths.delete(p);
    applyInbound();
    refreshLocks();
  }

  async function relock(): Promise<void> {
    for (const id of [...held.keys()]) {
      let cur: Lock | null = null;
      try {
        cur = readLock(await withTimeout(ax.get(P.lock(id)), 5000, timers));
      } catch {
        cur = null;
      }
      if (destroyed || !held.has(id)) continue;
      if (cur && cur.uid !== uid) yieldLock(id);
      else {
        ax.removeOnDisconnect(P.lock(id));
        writeLock(id);
      }
    }
    refreshLocks();
  }

  // ───── カーソル ─────
  let cursorsRaw: Record<string, Cursor> = {};
  let cursorTimer: ReturnType<typeof setTimeout> | null = null;
  let cursorLast = 0;
  let cursorPending: { x: number; y: number } | null = null;
  let cursorArmed = false;

  function refreshCursors(): void {
    const t = now();
    const out: Record<string, Cursor> = {};
    for (const [id, c] of Object.entries(cursorsRaw)) {
      if (id === uid) continue;
      if (t - c.at > CURSOR_STALE_MS) continue;
      out[id] = c;
    }
    setIf(cursors, out);
  }

  function sendCursor(): void {
    if (!cursorPending || destroyed) return;
    const c = cursorPending;
    cursorPending = null;
    cursorLast = Date.now();
    if (!cursorArmed) {
      ax.removeOnDisconnect(P.cursor(uid));
      cursorArmed = true;
    }
    void wSet(P.cursor(uid), { x: c.x, y: c.y, at: now() });
  }

  // ───── 素材の画像 ─────
  const srcSignals = new Map<string, Signal<string | null>>();
  const loadedSrc = new Map<string, string>();
  const loadingSrc = new Set<string>();

  function updateSrc(id: string): void {
    const sig = srcSignals.get(id);
    if (!sig) return;
    const m = assetsMap.peek()[id];
    if (!m) {
      loadedSrc.delete(id);
      if (sig.peek() !== null) sig.value = null;
      return;
    }
    const v = loadedSrc.get(id) ?? m.thumb;
    if (sig.peek() !== v) sig.value = v;
    if (!loadedSrc.has(id) && !loadingSrc.has(id)) {
      loadingSrc.add(id);
      ax.get(P.assetData(id)).then(
        (x) => {
          loadingSrc.delete(id);
          if (destroyed) return;
          const d = readAssetData(x, ASSET_LIMITS.screen.maxBytes);
          if (d && assetsMap.peek()[id]) {
            loadedSrc.set(id, d.data);
            updateSrc(id);
          }
        },
        () => {
          loadingSrc.delete(id);
        },
      );
    }
  }

  // ───── 購読 ─────
  let metaLoaded = false;
  let designLoaded = false;
  let creating = false;
  let createFailed = false;

  function updatePhase(): void {
    let p: 'loading' | 'ready' | 'missing';
    if (!metaLoaded || !designLoaded) p = 'loading';
    else if (meta.peek()) p = 'ready';
    else if (creating && !createFailed) p = 'loading';
    else p = 'missing';
    if (phase.peek() !== p) phase.value = p;
  }

  function sub(fn: () => Unsubscribe): void {
    try {
      unsubs.push(fn());
    } catch (e) {
      fail('subscribe', e);
    }
  }

  /** 子ごとに届く集まり（素材・たのみごと・保存・履歴など） */
  function collection<T>(path: string, sig: Signal<Record<string, T>>, read: (key: string, v: unknown) => T | null, after?: (key: string) => void): void {
    const put = (key: string, v: unknown): void => {
      const item = safe(() => read(key, v), null, `read ${path}`);
      const cur = sig.peek();
      if (item === null) {
        if (key in cur) {
          const next = { ...cur };
          delete next[key];
          sig.value = next;
        }
      } else {
        const r = reconcile(cur[key], item);
        if (r !== cur[key]) sig.value = { ...cur, [key]: r };
      }
      after?.(key);
    };
    sub(() =>
      ax.onChild(path, {
        added: put,
        changed: put,
        removed: (key) => {
          const cur = sig.peek();
          if (key in cur) {
            const next = { ...cur };
            delete next[key];
            sig.value = next;
          }
          after?.(key);
        },
      }),
    );
  }

  sub(() =>
    ax.onStatus((s) => {
      const prev = adapterStatus.peek();
      adapterStatus.value = s;
      if (s === 'online' && prev === 'offline') safe(onReconnect, undefined, 'reconnect');
    }),
  );

  try {
    ax.connect(roomId).catch((e) => {
      fail('connect', e);
      if (adapterStatus.peek() === 'connecting') adapterStatus.value = 'offline';
    });
  } catch (e) {
    fail('connect', e);
  }

  sub(() =>
    ax.onValue(
      P.meta,
      (v) =>
        safe(() => {
          const m = readMeta(v);
          setIf(meta, m);
          if (!metaLoaded) {
            metaLoaded = true;
            if (!m && opts.create && !creating) {
              creating = true;
              const t = now();
              const newMeta: RoomMeta = { v: 1, createdAt: t, hostUid: uid, mission: 'lobby', missionEndsAt: 0, helperAliveAt: 0, locked: false };
              // 合いことばは meta を作るのと同じ update に、パスとして入れる（PROTOCOL.md §2。新しい決まりでは、あとからは足せない）
              const createPatch: Record<string, unknown> = { [P.meta]: newMeta, [P.design]: storedDesign(BASE) };
              const hk = opts.create.hostKey;
              if (typeof hk === 'string' && hk.length >= 16 && hk.length <= 128) createPatch[P.hostKey] = hk;
              void write('create', () => ax.update('', createPatch)).then(() => {
                if (!meta.peek() && writeFailed.peek()) {
                  createFailed = true;
                  updatePhase();
                }
              });
            }
          }
          updatePhase();
        }),
      (err) => {
        fail('meta', err);
        metaLoaded = true;
        designLoaded = true;
        createFailed = true;
        updatePhase();
      },
    ),
  );

  sub(() =>
    ax.onValue(P.design, (v) =>
      safe(() => {
        raw = v;
        designLoaded = true;
        applyInbound();
        updatePhase();
      }),
    ),
  );

  sub(() =>
    ax.onValue(P.edits, (v) =>
      safe(() => {
        const next: Record<string, SealedEdit> = {};
        for (const [k, x] of Object.entries(rec(v))) {
          const e = isEditKey(k) ? readSealedEdit(x) : null;
          if (e) next[k.replace(/\|/g, '/')] = e;
        }
        setIf(editsRaw, next);
        void openEdits();
      }),
    ),
  );

  sub(() =>
    ax.onValue(P.members, (v) =>
      safe(() => {
        const next: Record<string, Member> = {};
        for (const [id, x] of Object.entries(rec(v))) {
          if (!okKey(id)) continue;
          const m = readMember(id, x);
          if (m) next[id] = m;
        }
        setIf(membersMap, next);
        // 自分の在室が消えた（同じ uid の別のタブが閉じた、など）のに、まだ入っている: 書き直す
        if (joined.peek() && !next[uid]) later(400, healMember);
      }),
    ),
  );

  sub(() =>
    ax.onValue(P.cursors, (v) =>
      safe(() => {
        const next: Record<string, Cursor> = {};
        for (const [id, x] of Object.entries(rec(v))) {
          const c = readCursor(x);
          if (c) next[id] = c;
        }
        cursorsRaw = next;
        refreshCursors();
      }),
    ),
  );

  sub(() => ax.onValue(P.locks, (v) => safe(() => onLocks(v))));
  sub(() => ax.onValue(P.votes, (v) => safe(() => setIf(votes, readVotes(v)))));
  sub(() => ax.onValue(P.likes, (v) => safe(() => setIf(likes, readLikes(v)))));
  sub(() =>
    ax.onValue(P.artStyle, (v) =>
      safe(() => {
        const st = readArtStyle(v);
        const by = rec(v).by;
        const at = rec(v).at;
        batch(() => {
          setIf(artStyleRaw, st);
          setIf(artStyleChange, typeof by === 'string' && by.length > 0 && by.length <= 64 && typeof at === 'number' ? { by, at, label: st ? st.label : null } : null);
        });
      }),
    ),
  );
  sub(() => ax.onValue(P.sealed, (v) => safe(() => setIf(sealed, readSealed(v)))));
  collection(P.assets, assetsMap, (k, v) => (okKey(k) ? readAssetMeta(k, v) : null), updateSrc);
  collection(P.requests, requestsMap, (k, v) => (okKey(k) ? readRequest(k, v) : null));
  collection(P.options, options, (k, v) => (okKey(k) ? readOptions(k, v, design.peek().theme) : null));
  collection(P.snapshots, snapshotsMap, (k, v) => (okKey(k) ? readSnapshot(k, v) : null));
  collection(P.history, historyMap, (k, v) => {
    if (!okKey(k)) return null;
    const h = readHistory(k, v);
    if (!h) sweepHistoryRow(k, v);
    return h;
  });

  // 1 秒ごと: 時計・カーソルとロックの期限・自分のロックの更新
  const tick = setInterval(() => {
    if (destroyed) return;
    safe(() => {
      clock.value = now();
      refreshCursors();
      const t = now();
      for (const [id, h] of held) if (t - h.lastAt >= LOCK_REFRESH_MS) writeLock(id);
      refreshLocks();
    });
  }, TICK_MS);

  /**
   * 'shari' はホスト（と、ホストのつないだスマホ）だけのもの。
   * まだ分からないとき（ルームの情報が届いていない・ホストを引きつぐ途中）は null。
   * 読みこみ直しでは情報が届く前に join が呼ばれるので、そこで決めつけると、ホスト本人のシャリが外れてしまう。
   */
  function mayUseHostAvatar(m: Pick<Member, 'owner'>): boolean | null {
    const host = meta.value?.hostUid;
    if (claiming.value || !host) return null;
    return (m.owner ?? uid) === host;
  }

  /** ほかの人が使っていない、最初のアバター（ぜんぶ使われていれば 'maguro'） */
  function freeAvatar(): SushiAvatar {
    const used = new Set(members.peek().filter((x) => x.uid !== uid).map((x) => x.avatar));
    return SUSHI_AVATARS.find((k) => !used.has(k)) ?? 'maguro';
  }

  // 情報が届いてからホストでないと分かった・ホストがほかの人に移った: 'shari' を、空いているアバターに替える。
  // 届いた知らせの途中で書くと、知らせている側の書きこみに上書きされて消えることがある（自分だけ替わって、ほかの人には shari のまま見える）。
  // 知らせが終わってから、もう一度確かめて書く
  const lostHostAvatar = (): boolean => {
    const m = joined.value;
    return !!m && m.avatar === HOST_AVATAR && phase.value === 'ready' && mayUseHostAvatar(m) === false;
  };
  unsubs.push(
    effect(() => {
      if (!lostHostAvatar()) return;
      later(0, () => {
        if (untracked(lostHostAvatar)) store.updateProfile({ avatar: freeAvatar() });
      });
    }),
  );

  function healMember(): void {
    const m = joined.peek();
    if (!m || membersMap.peek()[uid] || adapterStatus.peek() !== 'online') return;
    ax.removeOnDisconnect(P.member(uid));
    void wSet(P.member(uid), m);
  }

  function onReconnect(): void {
    const m = joined.peek();
    if (m) {
      ax.removeOnDisconnect(P.member(uid));
      void wSet(P.member(uid), m);
    }
    if (cursorArmed) ax.removeOnDisconnect(P.cursor(uid));
    if (held.size > 0) void relock();
  }

  /**
   * 引きつぎがだめだったとき: 手元に一瞬見えた hostUid = 自分 が元にもどったのを見てから（長くても 1.5 秒で）claiming を外す。
   * 外したあとで hostUid = 自分 のままなら、それはサーバーが受けつけた本当の値（時間切れのあとで届いた、など）。
   */
  function releaseClaimingWhenReverted(): void {
    const t0 = Date.now();
    const check = (): void => {
      if (!claiming.peek()) return;
      if (meta.peek()?.hostUid !== uid || Date.now() - t0 >= CLAIM_SETTLE_MS) {
        claiming.value = false;
        return;
      }
      later(50, check);
    };
    if (destroyed) claiming.value = false;
    else check();
  }

  // 変えてよくなくなった（鍵がかかった・抜けた）瞬間に、まだ送っていないドラッグの値を捨てる（指摘 7）
  unsubs.push(
    effect(() => {
      if (canEdit.value) return;
      untracked(() =>
        safe(() => {
          if (throttles.size === 0 && holdPaths.size === 0) return;
          dropAllThrottles();
          holdPaths.clear();
          applyInbound();
        }),
      );
    }),
  );

  // ───── 作品をまるごと書き出す・読みこむ ─────
  /** 一度読んだ画像（素材は作ったあと変わらない。名前だけ変わる） */
  const imageCache = new Map<string, AssetData>();

  async function readImage(id: string, size: 'screen' | 'orig'): Promise<AssetData | null> {
    const key = `${size}:${id}`;
    const hit = imageCache.get(key);
    if (hit) return hit;
    try {
      const path = size === 'screen' ? P.assetData(id) : P.assetOrig(id);
      const d = readAssetData(await withTimeout(ax.get(path), EXPORT_READ_MS, timers), ASSET_LIMITS[size].maxBytes);
      if (d) imageCache.set(key, d);
      return d;
    } catch {
      return null; // 読めなかった大きさは null（ほかの大きさで残す）
    }
  }

  /** ファイルの中の素材 1 つを、addAsset と同じ検査にかける。だめなら null */
  function readImportAsset(x: unknown): { meta: AssetMeta; screen: AssetData | null; orig: AssetData | null } | null {
    const it = rec(x);
    const m = rec(it.meta);
    const id = m.id;
    if (!okKey(id)) return null;
    // とても長い文字列は、検査の前に断る（正規表現に大きな文字列を通さない）
    if (typeof m.thumb !== 'string' || m.thumb.length > dataUrlMaxLen(ASSET_LIMITS.thumb.maxBytes) || checkThumb(m.thumb)) return null;
    const meta = readAssetMeta(id, m);
    if (!meta) return null;
    const img = (v: unknown, size: 'screen' | 'orig'): AssetData | null | false => {
      if (v === null || v === undefined) return null;
      const d = rec(v);
      if (typeof d.data !== 'string' || d.data.length > dataUrlMaxLen(ASSET_LIMITS[size].maxBytes)) return false;
      if (checkAssetData(d, ASSET_LIMITS[size], size === 'screen' ? '画面用' : '印刷用')) return false;
      return { mime: d.mime as AssetData['mime'], data: d.data, w: Math.round(d.w as number), h: Math.round(d.h as number) };
    };
    const screen = img(it.screen, 'screen');
    const orig = img(it.orig, 'orig');
    if (screen === false || orig === false) return null;
    return { meta, screen, orig };
  }

  /** importProject の中身（例外は外の importProject が受けとめる） */
  async function importProjectImpl(
    file: unknown,
    onProgress?: (done: number, total: number) => void,
  ): Promise<{ ok: true; assets: number; skipped: number } | { ok: false; reason: string }> {
    if (destroyed) return { ok: false, reason: IMPORT_CLOSED };
    const f = rec(file);
    if (f.app !== 'sushi-studio' || f.v !== 1 || !f.design || typeof f.design !== 'object' || Array.isArray(f.design)) {
      return { ok: false, reason: IMPORT_BAD };
    }
    if (f.kind !== undefined && f.kind !== 'project') return { ok: false, reason: IMPORT_BAD };
    if (!editable()) return { ok: false, reason: IMPORT_LOCKED };
    if (status.peek() !== 'online') return { ok: false, reason: IMPORT_OFFLINE };
    // 決定と食いちがうファイルは、ホストだけ（イラストを足し終えてから断らないように、先に見る）
    const topics = isHost.peek() ? [] : decisionConflicts(normalizeDesign(f.design, BASE));
    if (topics.length > 0) return { ok: false, reason: importDecided(topics) };
    if (f.kind === undefined) {
      // デザインだけの古いファイル（exportDesign の形）
      store.importDesign(f);
      return { ok: true, assets: 0, skipped: 0 };
    }
    const list = Array.isArray(f.assets) ? f.assets : [];
    const have = assetsMap.peek();
    // 上限は addAsset と同じく、スタンプとイラストを別々に数える（スタンプの多いルームのファイルを開いても、絵が落ちない）
    let stampCount = Object.values(have).filter(isStampMeta).length;
    let artCount = Object.keys(have).length - stampCount;
    let skipped = 0;
    const seen = new Set<string>();
    const todo: { meta: AssetMeta; screen: AssetData | null; orig: AssetData | null }[] = [];
    for (let i = 0; i < list.length; i += 1) {
      if (i >= IMPORT_MAX_ITEMS) {
        skipped += list.length - i;
        break;
      }
      const a = readImportAsset(list[i]);
      if (!a) {
        skipped += 1;
        continue;
      }
      if (have[a.meta.id] || seen.has(a.meta.id)) continue; // もうある素材は入れ直さない（増やさない）
      const stamp = isStampMeta(a.meta);
      if (stamp ? stampCount >= STAMP_ASSETS_MAX : artCount >= ASSET_LIMITS.maxAssets) {
        skipped += 1;
        continue;
      }
      seen.add(a.meta.id);
      if (stamp) stampCount += 1;
      else artCount += 1;
      todo.push(a);
    }
    let done = 0;
    const tell = (): void => {
      try {
        onProgress?.(done, todo.length);
      } catch {
        /* 知らせる側の失敗で止めない */
      }
    };
    for (const a of todo) {
      if (destroyed) return { ok: false, reason: IMPORT_CLOSED };
      const id = a.meta.id;
      // 同じ id のまま、一覧・画面用・印刷用を 1 回の書きこみで（読めなかった大きさは書かない）
      const patch: Record<string, unknown> = { [P.asset(id)]: a.meta };
      if (a.screen) patch[P.assetData(id)] = a.screen;
      if (a.orig) patch[P.assetOrig(id)] = a.orig;
      try {
        await withTimeout(track(ax.update('', patch)), IMPORT_WRITE_MS, timers);
      } catch {
        return { ok: false, reason: IMPORT_WEAK };
      }
      if (a.screen) loadedSrc.set(id, a.screen.data);
      if (a.screen) imageCache.set(`screen:${id}`, a.screen);
      if (a.orig) imageCache.set(`orig:${id}`, a.orig);
      done += 1;
      tell();
    }
    if (destroyed) return { ok: false, reason: IMPORT_CLOSED };
    if (!artStyleRaw.peek() && f.artStyle) {
      const st = readArtStyle(f.artStyle);
      // 変えた人は、読みこんだ人（ファイルの中の uid は、この部屋の人とはかぎらない）
      if (st) void wSet(P.artStyle, { ...st, by: uid, at: now() });
    }
    // 届いた素材を一覧に見てから当てる（無い素材の絵は外す）
    if (!editable()) return { ok: false, reason: IMPORT_LOCKED };
    applyImported(f.design);
    return { ok: true, assets: todo.length, skipped };
  }

  /** 読みこんだデザインを当てる（importDesign と importProject の共通） */
  function applyImported(d: unknown): boolean {
    const next = dropMissingAssets(normalizeDesign(d, BASE));
    return commitWhole(next, { kind: 'restore', label: 'ファイルから復元' }, '読み込む前のデザイン');
  }

  /**
   * 「やること」の印（まだ無ければ、自分の uid で）。履歴にもお知らせにも出さない。markJob で頼まれたときだけ付ける
   * （「やること」のタブをやめたので、編集のたびに店が自分で付けるのもやめた。余分な書きこみが 1 つずつ増えるため）。
   * デザインの記録の子（design/jobs/<job>）なので、古い規則でも書ける
   */
  function mark(job: JobId): void {
    if (destroyed || !editable() || !(JOB_IDS as readonly string[]).includes(job)) return;
    const d = design.peek();
    if (d.jobs?.[job]) return;
    const who = joined.peek()?.owner ?? uid;
    setIf(design, { ...d, jobs: { ...(d.jobs ?? {}), [job]: who } });
    void wSet(`${P.design}/jobs/${job}`, who);
  }

  /** しばらくぶり（いちばん新しい履歴が 30 分より前）なら「18:05 作業の前」を自動保存。同じ名前があれば作らない（同時に入った 2 人） */
  function saveBeforeWork(): void {
    if (destroyed || !editable() || phase.peek() !== 'ready') return;
    const hist = Object.values(historyMap.peek());
    if (hist.length === 0) return;
    const newest = Math.max(...hist.map((h) => h.at));
    const t = now();
    if (t - newest < WORK_GAP_MS) return;
    const snaps = Object.values(snapshotsMap.peek());
    if (snaps.some((x) => x.auto && x.at >= newest)) return;
    const dt = new Date(t);
    const name = `${dt.getHours()}:${String(dt.getMinutes()).padStart(2, '0')} 作業の前`;
    if (snaps.some((x) => x.name === name && Math.abs(x.at - t) < 60 * 60_000)) return;
    store.saveSnapshot(name, true);
  }

  /**
   * その履歴を元に戻すと、ホストが決めたもの（タイトル・用紙の向き）が、決めた値から変わってしまうか。
   * だれが書いた履歴かは見ない（メンバーが替えた案を、ホストがそのまま決定することもある）。
   */
  function undoHits(entry: HistoryEntryX | undefined, title: TitleVariantId, orientation: DesignState['orientation'], decided: RoomMeta['decided']): ('title' | 'orientation')[] {
    if (!entry || !decided || (!decided.title && !decided.orientation)) return [];
    const keys = entry.scope ?? SCOPE_OF[entry.kind];
    if (!keys.includes('titleVariant') && !keys.includes('orientation')) return [];
    try {
      const b = rec(JSON.parse(entry.before));
      const a = entry.after ? rec(JSON.parse(entry.after)) : {};
      const hit = (key: 'titleVariant' | 'orientation', now: string, dec: string | undefined): boolean =>
        !!dec && keys.includes(key) && typeof b[key] === 'string' && b[key] !== now && b[key] !== dec && (a[key] === undefined || a[key] === now);
      const out: ('title' | 'orientation')[] = [];
      if (hit('titleVariant', title, decided.title)) out.push('title');
      if (hit('orientation', orientation, decided.orientation)) out.push('orientation');
      return out;
    } catch {
      return [];
    }
  }

  interface ParsedEntry {
    before: DesignState;
    after: DesignState | null;
    keys: DesignKey[];
    afterKeys: Set<DesignKey>;
    added: Set<string>;
  }
  /** 同じ履歴を、デザインが変わるたびに読み直さない（まとめた履歴は、中身が変わると別のオブジェクトになる） */
  const parsedEntries = new WeakMap<object, ParsedEntry | null>();
  function parseEntry(entry: HistoryEntryX): ParsedEntry | null {
    const hit = parsedEntries.get(entry);
    if (hit !== undefined) return hit;
    let out: ParsedEntry | null = null;
    try {
      const b = JSON.parse(entry.before) as unknown;
      if (b && typeof b === 'object') {
        const keys = entry.scope ?? SCOPE_OF[entry.kind];
        out = { before: normalizeDesign(b, BASE), after: null, keys, afterKeys: new Set(), added: new Set() };
        const a = typeof entry.after === 'string' ? (JSON.parse(entry.after) as unknown) : null;
        if (a && typeof a === 'object' && !Array.isArray(a)) {
          out.after = normalizeDesign({ ...storedDesign(BASE), ...(a as Record<string, unknown>) }, BASE);
          for (const k of keys) if (Object.prototype.hasOwnProperty.call(a, k)) out.afterKeys.add(k);
          const was = rec(rec(b).stickers);
          if (entry.kind === 'art' && out.afterKeys.has('stickers')) for (const id of Object.keys(out.after.stickers)) if (!(id in was)) out.added.add(id);
        }
      }
    } catch {
      // before が読めなければ戻せない。after だけ読めないものは「古い形」と同じ（絵にはさわらない）
    }
    parsedEntries.set(entry, out);
    return out;
  }

  const OWN_TITLE_KEY = OWN_TITLE_PATH.replace('/', '|');
  /** 文の直し 1 件が、いま戻せるか */
  function textState(k: string, m: { b: SealedEdit | null; a: string | null }): PartState {
    const c = editsRaw.value[k.replace(/\|/g, '/')]?.iv ?? null;
    return c === (m.b?.iv ?? null) ? 'done' : c === m.a ? 'ok' : 'lost';
  }

  /** 戻す先の絵の素材がもう無ければ、素材はいまの記録のまま（位置・重なりだけを戻す） */
  function usableBefore(b: Sticker, a: Sticker): Sticker {
    return assetsMap.value[b.assetId] ? b : { ...b, assetId: a.assetId };
  }

  /** その履歴が変えた所（'theme' や 'stickers/<id>'） */
  function touched(e: HistoryEntryX): Set<string> {
    const out = new Set<string>();
    for (const k of Object.keys(e.texts ?? {})) out.add(`texts/${k}`);
    const q = parseEntry(e);
    if (!q) return out;
    for (const k of q.keys) {
      const a = q.after && q.afterKeys.has(k) ? q.after : null;
      if (k !== 'stickers' && k !== 'slots') {
        if (!a || !jsonEqual(a[k] ?? null, q.before[k] ?? null)) out.add(k);
        continue;
      }
      if (!a) continue;
      const A = a[k] as Record<string, unknown>;
      const B = q.before[k] as Record<string, unknown>;
      for (const id of new Set([...Object.keys(A), ...Object.keys(B)])) if (!jsonEqual(A[id] ?? null, B[id] ?? null)) out.add(`${k}/${id}`);
    }
    return out;
  }

  /**
   * いま、その履歴を戻せるか。
   *   ok   戻すものがある（ほかの人があとから動かした絵が混ざっていれば、それ以外を戻す）
   *   done もう元の形・ほかの人が消した。戻すものが無い
   *   lost 見た目・ならべ方などを、そのあとほかの人が変えた（または、変えた所がぜんぶ別の値になった）。lost = 変わった所。
   *        だれの履歴にも無い変化（古い版の書きこみなど）が一部にまじるだけなら、そこを残して、ほかを戻す
   */
  function judgeUndo(entry: HistoryEntryX, cur: DesignState, newer: readonly HistoryEntryX[]): { state: 'ok' | 'done' | 'lost'; lost: string[] } {
    const q = parseEntry(entry);
    if (!q) return { state: 'done', lost: [] };
    const have = assetsMap.value;
    const hard: string[] = [];
    const soft: string[] = [];
    let ok = 0;
    const see = (st: PartState, path: string, into: string[]): void => {
      if (st === 'ok') ok += 1;
      else if (st === 'lost' && !into.includes(path)) into.push(path);
    };
    // 文の直しは、封の iv で比べる（書くたびに変わる。中身を開かなくてよい）
    for (const [k, m] of Object.entries(entry.texts ?? {})) see(textState(k, m), `texts/${k}`, soft);
    const compare = (c: unknown, a: unknown, b: unknown): PartState => (jsonEqual(a, b) ? 'same' : jsonEqual(c, b) ? 'done' : jsonEqual(c, a) ? 'ok' : 'lost');
    for (const k of q.keys) {
      const after = q.after && q.afterKeys.has(k) ? q.after : null;
      if (k !== 'stickers' && k !== 'slots') {
        const c = cur[k] ?? null;
        const b = q.before[k] ?? null;
        // 「自分たちの案」を選んでいた所へは、その案がもう無ければ戻せない（いっしょに案も戻すときは別）
        if (k === 'titleVariant' && b === 'jibun' && !hasOwnTitle.value && !entry.texts) continue;
        // 「あと」の無い古い記録は、ほかの人の新しい変更が同じ欄にあるかで見る
        if (!after) see(jsonEqual(c, b) ? 'done' : newer.some((h) => h.by !== uid && touched(h).has(k)) ? 'lost' : 'ok', k, hard);
        else {
          // ほかの人があとから変えた欄は、たまたま同じ値に戻っていても、その人の変更なのでさわらない
          const theirs = newer.some((h) => h.by !== uid && touched(h).has(k));
          const st = compare(c, after[k] ?? null, b);
          see(theirs && st === 'ok' ? 'lost' : st, k, theirs ? hard : soft);
        }
        continue;
      }
      if (!after) continue;
      const A = after[k] as Record<string, unknown>;
      const B = q.before[k] as Record<string, unknown>;
      const C = cur[k] as Record<string, unknown>;
      for (const id of new Set([...Object.keys(A), ...Object.keys(B)])) {
        const a = A[id] ?? null;
        const c = C[id] ?? null;
        const raw0 = B[id] ?? null;
        // もう無い素材の絵には戻せない
        const gone = raw0 !== null && !have[k === 'stickers' ? (raw0 as Sticker).assetId : (raw0 as string)];
        const path = `${k}/${id}`;
        if (k === 'stickers' && entry.kind === 'art' && a && c && raw0) {
          // 絵の手直し。まえの素材が消えていても、位置や重なりは戻せる
          const b = usableBefore(raw0 as Sticker, a as Sticker);
          for (let i = 0; i < STICKER_PARTS.length; i += 1) see(stickerPart(c as Sticker, a as Sticker, b, i), path, soft);
          continue;
        }
        if (jsonEqual(a, raw0) || gone) continue;
        if (k === 'stickers' && q.added.has(id)) see(c === null ? 'done' : newer.some((h) => h.by !== uid && touched(h).has(path)) ? 'lost' : 'ok', path, soft);
        else see(compare(c, a, raw0), path, soft);
      }
    }
    if (hard.length > 0) return { state: 'lost', lost: hard };
    return ok > 0 ? { state: 'ok', lost: [] } : soft.length > 0 ? { state: 'lost', lost: soft } : { state: 'done', lost: [] };
  }

  /** undo() が戻すもの（自分のいちばん新しい、まだ戻すもののある変更）と、戻せない理由 */
  const undoState = computed(() => {
    const list = history.value as HistoryEntryX[];
    const cur = design.value;
    for (let i = 0; i < list.length; i += 1) {
      const entry = list[i];
      if (entry.by !== uid) continue;
      const newer = list.slice(0, i);
      const j = judgeUndo(entry, cur, newer);
      if (j.state === 'done') continue;
      if (j.state === 'lost') {
        const h = newer.find((x) => x.by !== uid && j.lost.some((path) => touched(x).has(path)));
        return { entry, blocked: 'overwritten' as const, by: h ? { uid: h.by, name: members.value.find((m) => m.uid === h.by)?.name ?? null, label: h.label } : { uid: '', name: null, label: '' } };
      }
      const own = entry.texts?.[OWN_TITLE_KEY];
      const dropsDecided = !!own && own.b === null && !packOwnTitle.value && meta.value?.decided?.title === 'jibun' && textState(OWN_TITLE_KEY, own) === 'ok';
      const host = !isHost.value && (dropsDecided || undoHits(entry, cur.titleVariant, cur.orientation, meta.value?.decided).length > 0);
      return { entry, blocked: host ? ('host-decision' as const) : null, by: null };
    }
    return { entry: null, blocked: 'nothing' as const, by: null };
  });
  const undoTarget = computed<HistoryEntry | null>(() => undoState.value.entry);
  const undoBlocked = computed(() => undoState.value.blocked);
  const undoBlockedBy = computed(() => undoState.value.by);
  const canUndo = computed(() => status.value === 'online' && canEdit.value && !undoBusy.value && undoBlocked.value === null);
  const pending = computed(() => pendingCount.value);

  // ───── 操作 ─────

  const store: RoomStoreX = {
    roomId,
    uid,
    status,
    phase,
    meta,
    isHost,
    me,
    members,
    companions,
    presence,
    cursors,
    locks,
    design,
    votes,
    likes,
    assets,
    requests,
    options,
    artStyle,
    snapshots,
    history,
    sealed,
    textEdits,
    textEditsCount: computed(() => Object.keys(editsRaw.value).length),
    textBlocked,
    hasOwnTitle,
    setPackHasOwnTitle(has: boolean) {
      packOwnTitle.value = has === true;
    },
    setTexts(changes: TextChange[], pack: ContentPack) {
      // 例外の中身（文字が入りうる）は、どこにも出さない
      return commitTexts(changes, pack).catch((): SetTextsResult => ({ ok: false, reason: 'failed' }));
    },
    canEdit,
    helperAlive,
    lastError,
    canUndo,
    undoTarget,
    undoBlocked,
    undoBlockedBy,
    artStyleChange,
    pending,
    now,

    /**
     * rules/PROTOCOL.md §3 の手順そのまま。write() / wSet / wUpdate は使わない
     * （やり直しと status / lastError の印がつくため。合いことばがちがうのは、ふつうの答え）。
     */
    async claimHost(hostKey: string): Promise<boolean> {
      if (destroyed) return false;
      if (isHost.peek()) return true;
      if (claiming.peek()) return false;
      if (typeof hostKey !== 'string' || hostKey.length < 16 || hostKey.length > 128) return false;
      if (adapterStatus.peek() === 'offline') return false;
      // 1. どちらの決まりか（読めれば古い決まり。読めなければ新しい決まりで、サーバーがくらべる）
      try {
        const stored = await withTimeout(ax.get(P.hostKey), CLAIM_READ_MS, timers);
        if (stored !== hostKey) return false;
      } catch (e) {
        if (!/permission/i.test(String((e as Error | undefined)?.message))) return false;
      }
      if (destroyed) return false;
      claiming.value = true;
      let ok = false;
      try {
        // 2. 合いことばを置く
        try {
          await withTimeout(track(ax.set(P.hostClaim, hostKey)), CLAIM_WRITE_MS, timers);
        } catch {
          // 届かなかった claim があとから届いても残らないように、消すのを後ろに並べる
          void track(ax.remove(P.hostClaim)).catch(() => undefined);
          return false;
        }
        // 3. 進行役の席に座り、同じ書きこみで claim を消す
        try {
          await withTimeout(track(ax.update('', { [`${P.meta}/hostUid`]: uid, [P.hostClaim]: null })), CLAIM_WRITE_MS, timers);
          ok = true;
          return true;
        } catch {
          await withTimeout(track(ax.remove(P.hostClaim)), CLAIM_WRITE_MS, timers).catch(() => undefined);
          return false;
        }
      } finally {
        if (ok || destroyed) claiming.value = false;
        else releaseClaimingWhenReverted();
      }
    },

    // ───── 入退室 ─────
    async join(profile: Profile) {
      if (destroyed) return;
      const p = rec(profile);
      const m: Member = {
        uid,
        name: cleanText(p.name, NAME_MAX) || 'ゲスト',
        avatar: isAvatar(p.avatar) ? p.avatar : 'maguro',
        device: p.device === 'phone' ? 'phone' : 'pc',
        joinedAt: joined.peek()?.joinedAt ?? now(),
      };
      // つないだスマホとして入る（持ち主のカメラ）。自分を指す・形のおかしい owner は無視して、ふつうのメンバー
      if (isUid(p.owner) && p.owner !== uid) m.owner = p.owner;
      // 入り直し（名前を変えて join し直す）でも、いま開いているタブは残す
      const tab0 = wantTab ?? joined.peek()?.tab;
      if (tab0 && !m.owner) m.tab = tab0;
      if (wantText && !m.owner) m.text = wantText;
      if (m.avatar === HOST_AVATAR && mayUseHostAvatar(m) === false) m.avatar = freeAvatar();
      joined.value = m;
      ax.removeOnDisconnect(P.member(uid));
      await wSet(P.member(uid), m);
      // 授業のあと家から入ったときなど、しばらくぶりの作業の前に、いまの形を自動で保存しておく（あとで戻れるように）
      if (!m.owner) later(1500 + Math.floor(Math.random() * 2500), () => safe(() => saveBeforeWork()));
    },

    updateProfile(patch: Partial<Profile>) {
      safe(() => {
        const cur = joined.peek();
        if (!cur || destroyed) return;
        const p = rec(patch);
        const next: Member = { ...cur };
        if ('name' in p) next.name = cleanText(p.name, NAME_MAX) || cur.name;
        // ホストでない人が 'shari' を選んでも、いまのアバターのまま
        if (isAvatar(p.avatar) && (p.avatar !== HOST_AVATAR || mayUseHostAvatar(cur) !== false)) next.avatar = p.avatar;
        if (p.device === 'pc' || p.device === 'phone') next.device = p.device;
        if (jsonEqual(cur, next)) return;
        joined.value = next;
        void wUpdate(P.member(uid), { name: next.name, avatar: next.avatar, device: next.device });
      });
    },

    leave() {
      safe(() => {
        if (destroyed) return;
        for (const id of [...held.keys()]) releaseLock(id);
        store.hideCursor();
        if (!joined.peek()) return;
        joined.value = null;
        ax.cancelRemoveOnDisconnect?.(P.member(uid));
        void wRemove(P.member(uid));
      });
    },

    destroy() {
      if (destroyed) return;
      safe(() => {
        for (const p of [...throttles.keys()]) flushThrottle(p);
        for (const id of [...held.keys()]) releaseLock(id);
        if (cursorTimer !== null) clearTimeout(cursorTimer);
        cursorTimer = null;
      });
      destroyed = true;
      for (const u of unsubs.splice(0)) {
        try {
          u();
        } catch {
          /* もう外れている */
        }
      }
      clearInterval(tick);
      for (const t of timers) clearTimeout(t);
      timers.clear();
      throttles.clear();
      try {
        ax.disconnect();
      } catch (e) {
        fail('disconnect', e);
      }
    },

    // ───── 進行 ─────
    async setMission(id: MissionId, minutes?: number, o?: { call?: boolean }) {
      if (destroyed || !isHost.peek() || !isMissionId(id)) return;
      const m = meta.peek();
      if (!m) return;
      const prev = m.mission;
      // 作り直し 2: ステップで区切らない（タブはだれでもいつでも）。ステップの終わりの自動保存はしない。
      // 時間は、minutes を渡されたとき（ホストが自分で始めたタイマー）だけ計る
      const mins = typeof minutes === 'number' && Number.isFinite(minutes) ? Math.max(0, Math.min(180, minutes)) : 0;
      const endsAt = mins > 0 ? Math.round(now() + mins * 60_000) : 0;
      // missionAt は「全員をこのタブに呼んだ」時刻。タブが変わったときと、呼び直したとき（call）だけ新しくする（タイマーをかけ直しても動かさない）
      const at = Math.max(Math.round(now()), (m.missionAt ?? 0) + 1);
      await wUpdate(P.meta, prev !== id || o?.call === true ? { mission: id, missionEndsAt: endsAt, missionAt: at } : { mission: id, missionEndsAt: endsAt });
    },

    addMinutes(n: number) {
      safe(() => {
        const m = meta.peek();
        if (destroyed || !isHost.peek() || !m || typeof n !== 'number' || !Number.isFinite(n) || n === 0) return;
        const t = now();
        const from = m.missionEndsAt > 0 ? m.missionEndsAt : t;
        const endsAt = Math.round(Math.max(t, from + n * 60_000));
        void wSet(`${P.meta}/missionEndsAt`, m.missionEndsAt === 0 && n < 0 ? 0 : endsAt);
      });
    },

    setLocked(locked: boolean) {
      if (destroyed || !isHost.peek() || !meta.peek()) return;
      void wSet(`${P.meta}/locked`, locked === true);
    },

    // 「決定」の記録（デザインは変えない）。ホストだけ。知らない値は書かない
    decide(topic: 'title' | 'orientation', value: string | null) {
      safe(() => {
        if (destroyed || !isHost.peek() || !meta.peek()) return;
        if (topic !== 'title' && topic !== 'orientation') return;
        const path = `${P.meta}/decided/${topic}`;
        if (value === null) {
          void wRemove(path);
          return;
        }
        const ok = topic === 'title' ? (TITLE_IDS as unknown[]).includes(value) && (value !== 'jibun' || hasOwnTitle.peek()) : value === 'landscape' || value === 'portrait';
        if (ok) void wSet(path, value);
      });
    },

    // ───── 投票・いいね ─────
    vote(topic: VoteTopic, value: VoteValue | null) {
      safe(() => {
        if (destroyed || (topic !== 'title' && topic !== 'orientation')) return;
        // つないだスマホは投票しない（持ち主がパソコンで投票する。1 人を 2 票に数えない）
        if (isCompanion()) return;
        if (value === null) void wRemove(P.vote(topic, uid));
        else if (isVoteValue(topic, value) && (value !== 'jibun' || hasOwnTitle.peek())) void wSet(P.vote(topic, uid), value);
      });
    },

    clearVotes(topic: VoteTopic) {
      if (destroyed || !isHost.peek() || (topic !== 'title' && topic !== 'orientation')) return;
      void wRemove(`${P.votes}/${topic}`);
    },

    toggleLike(targetId: string) {
      safe(() => {
        if (destroyed || !okKey(targetId)) return;
        if (isCompanion()) return;
        const liked = (likes.peek()[targetId] ?? []).includes(uid);
        if (liked) void wRemove(P.like(targetId, uid));
        else void wSet(P.like(targetId, uid), true);
      });
    },

    // ───── デザイン ─────
    setTitleVariant(id: TitleVariantId) {
      safe(() => {
        if (!editable() || !TITLE_IDS.includes(id) || (id === 'jibun' && !hasOwnTitle.peek())) return;
        // ホストがタイトルを決めたあとは、ホストでない人は替えない（決定の前から開いていたプレビューの「全員に反映」で、決定がこわれない）
        if (meta.peek()?.decided?.title && !isHost.peek()) return;
        const d = design.peek();
        if (d.titleVariant === id) return;
        commitDesign({ ...d, titleVariant: id }, (n) => ({ [`${P.design}/titleVariant`]: n.titleVariant }), {
          kind: 'title',
          scope: ['titleVariant'],
          label: `タイトルを「${TITLE_LABEL[id]}」に変更`,
        });
      });
    },

    applyPreset(preset: LayoutPreset, opts?: { density?: number }) {
      safe(() => {
        if (!editable() || !preset || typeof preset !== 'object') return;
        const d = design.peek();
        // 向きの決定・「向きを変更」は、自動調整の答え（文字・余白・図）ごと 1 回で当てる。
        // 余白は 0.9〜1.1 の数だけ受ける（範囲の外・数でないものは無視して、今までと同じ書きこみ）
        const dens = opts && typeof opts.density === 'number' && Number.isFinite(opts.density) && opts.density >= 0.9 - 1e-9 && opts.density <= 1.1 + 1e-9 ? opts.density : null;
        const theme = dens !== null && Math.abs(dens - d.theme.density) > 1e-9 ? sanitizeTheme({ ...d.theme, density: dens }, d.theme) : null;
        const orientation = preset.orientation === 'portrait' ? 'portrait' : 'landscape';
        // ホストが向きを決めたあとは、ホストでない人は向きを変えない（同じ向きの中のならべ方は、今までどおりだれでも）
        if (orientation !== d.orientation && meta.peek()?.decided?.orientation && !isHost.peek()) return;
        // 向きが変わるとき、紙から測っている絵は、新しい紙の同じ割合の場所へ移す（そのままだと、紙の外のふちに固まる）。
        // 同じ履歴 1 件に入れるので、元に戻すと、絵の場所もいっしょに戻る（そのあとで動かした絵は、戻さない）。
        const moved = orientation !== d.orientation ? remapPageStickers(d.stickers, d.orientation, orientation) : null;
        const movedIds = moved ? moved.ids : [];
        const cand: DesignState = {
          ...d,
          orientation,
          layout: normalizeLayout(preset.layout, d.layout),
          type: preset.type ? { scale: preset.type.scale } : d.type,
          figure: preset.figure ? { maxScale: preset.figure.maxScale } : d.figure,
          ...(moved && movedIds.length > 0 ? { stickers: moved.all } : {}),
          ...(theme ? { theme } : {}),
        };
        dropThrottle('layout');
        holdPaths.delete('layout');
        if (theme) {
          dropThrottle('theme');
          holdPaths.delete('theme');
        }
        commitDesign(
          cand,
          (n) => ({
            [`${P.design}/orientation`]: n.orientation,
            [P.layout]: JSON.stringify(n.layout),
            [`${P.design}/type`]: n.type,
            [`${P.design}/figure`]: n.figure,
            ...Object.fromEntries(movedIds.map((id) => [P.sticker(id), n.stickers[id] ?? null])),
            ...(theme ? { [P.theme]: n.theme } : {}),
          }),
          {
            kind: 'layout',
            label: `レイアウトを「${cleanText(preset.name, 16) || '別の配置'}」に変更`,
            scope: [
              'orientation',
              'layout',
              ...(preset.type ? (['type'] as const) : []),
              ...(preset.figure ? (['figure'] as const) : []),
              ...(movedIds.length > 0 ? (['stickers'] as const) : []),
              ...(theme ? (['theme'] as const) : []),
            ],
          },
        );
      });
    },

    setLayout(layout: LayoutNode, o?: { transient?: boolean; label?: string }) {
      safe(() => {
        if (!editable()) return;
        const d = design.peek();
        const next = normalizeLayout(layout, d.layout);
        const same = jsonEqual(d.layout, next);
        if (o?.transient) {
          if (same) return;
          if (!dragBefore.has('layout')) dragBefore.set('layout', d);
          setIf(design, { ...d, layout: next });
          throttled('layout', true, () => void wSet(P.layout, JSON.stringify(design.peek().layout)));
          return;
        }
        if (!same) {
          setIf(design, { ...d, layout: next });
        }
        finishEdit('layout', d, o?.label);
      });
    },

    applyArrangement(a: { layout?: LayoutNode; blockScale?: Partial<Record<BlockId, number>>; typeScale?: number; figureMaxScale?: number }, label?: string) {
      safe(() => {
        const x = rec(a);
        if (!editable()) return;
        const d = design.peek();
        const cand: DesignState = { ...d };
        const scope: DesignKey[] = [];
        if (x.layout && typeof x.layout === 'object') {
          cand.layout = normalizeLayout(x.layout, d.layout);
          scope.push('layout');
        }
        if (x.blockScale && typeof x.blockScale === 'object' && !Array.isArray(x.blockScale)) {
          // 入れかえ（{} なら全部ふつうに戻す）
          const bs = normalizeBlockScale(x.blockScale);
          if (bs) cand.blockScale = bs;
          else delete cand.blockScale;
          scope.push('blockScale');
        }
        const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
        if (num(x.typeScale)) {
          cand.type = { scale: x.typeScale };
          scope.push('type');
        }
        if (num(x.figureMaxScale)) {
          cand.figure = { maxScale: x.figureMaxScale };
          scope.push('figure');
        }
        if (scope.length === 0) return;
        dropThrottle('layout');
        holdPaths.delete('layout');
        holdPaths.delete('blockScale');
        dragBefore.delete('blockScale');
        const name = cleanText(label, 16);
        commitDesign(
          cand,
          (n) => ({
            ...(scope.includes('layout') ? { [P.layout]: JSON.stringify(n.layout) } : {}),
            ...(scope.includes('blockScale') ? { [`${P.design}/blockScale`]: n.blockScale ?? null } : {}),
            ...(scope.includes('type') ? { [`${P.design}/type`]: n.type } : {}),
            ...(scope.includes('figure') ? { [`${P.design}/figure`]: n.figure } : {}),
          }),
          // 1 回ずつがはっきりした操作なので、続けても 1 件にまとめない（元に戻す 1 回で 1 つ前へ）
          { kind: 'layout', label: name ? `配置を「${name}」に変更` : '配置を変更', scope, alone: true },
        );
      });
    },

    setTypeScale(scale: number) {
      safe(() => {
        if (!editable()) return;
        const d = design.peek();
        commitDesign({ ...d, type: { scale } }, (n) => ({ [`${P.design}/type`]: n.type }), {
          kind: 'size',
          label: '文字サイズを変更',
          scope: ['type', 'figure'],
        });
      });
    },

    setFigureMaxScale(scale: number) {
      safe(() => {
        if (!editable()) return;
        const d = design.peek();
        commitDesign({ ...d, figure: { maxScale: scale } }, (n) => ({ [`${P.design}/figure`]: n.figure }), {
          kind: 'size',
          label: '図のサイズを変更',
          scope: ['type', 'figure'],
        });
      });
    },

    setBlockScale(id: BlockId, scale: number, opts?: { transient?: boolean; label?: string }) {
      safe(() => {
        if (!editable() || typeof id !== 'string' || id === 'kekka' || !(BLOCK_IDS as string[]).includes(id)) return;
        if (typeof scale !== 'number' || !Number.isFinite(scale)) return;
        const d = design.peek();
        const want = normalizeBlockScale({ [id]: scale })?.[id as BlockId] ?? 1;
        const cur = d.blockScale?.[id as BlockId] ?? 1;
        const nextBs = normalizeBlockScale({ ...(d.blockScale ?? {}), [id]: want });
        const next: DesignState = { ...d };
        if (nextBs) next.blockScale = nextBs;
        else delete next.blockScale;
        const path = `${P.design}/blockScale/${id}`;
        if (opts?.transient) {
          // 引いているあいだ: 手元はすぐ、ほかの人へは間引いて送る。届いた古い値で手元を戻さない（holdPaths）
          if (Math.abs(cur - want) < 1e-9) return;
          if (!dragBefore.has('blockScale')) dragBefore.set('blockScale', d);
          holdPaths.add('blockScale');
          setIf(design, next);
          throttled(`blockScale/${id}`, true, () => void wSet(path, design.peek().blockScale?.[id as BlockId] ?? null));
          return;
        }
        const before = dragBefore.get('blockScale') ?? d;
        dragBefore.delete('blockScale');
        holdPaths.delete('blockScale');
        dropThrottle(`blockScale/${id}`);
        const was = before.blockScale?.[id as BlockId] ?? 1;
        setIf(design, next);
        const patch: Record<string, unknown> = { [path]: want === 1 ? null : want };
        if (Math.abs(was - want) > 1e-9) {
          const label = `「${cleanText(opts?.label, 10) || BLOCK_NAME[id as BlockId] || id}」の大きさを変更`;
          // 同じ人が同じブロックを 10 秒以内に続けて変えたら 1 件（ちがうブロック・文字サイズ全体とはまとめない）
          const newest = history.peek()[0];
          const alone = !(newest && newest.by === uid && newest.kind === 'size' && newest.label === label && Math.abs(now() - newest.at) < HISTORY_MERGE_MS);
          Object.assign(patch, historyPatch('size', label, before, next, ['blockScale'], alone));
        }
        void wUpdate('', patch);
      });
    },

    markJob(job: JobId) {
      safe(() => mark(job));
    },

    setPresence(p: { tab?: MissionId; text?: string | null }) {
      safe(() => {
        if (destroyed) return;
        const q = rec(p);
        if ('text' in q) wantText = isTextSpot(q.text) ? q.text : null;
        // text だけを渡されたときは、タブはそのまま
        const tab = 'tab' in q || !('text' in q) ? (isMissionId(q.tab) ? q.tab : undefined) : wantTab;
        // 入る前に呼ばれても覚えておき、入ったときに書く（P は、入ったあとと、タブを替えるたびに呼ぶ）
        wantTab = tab;
        presenceTick.value += 1;
        const cur = joined.peek();
        if (cur?.owner) return;
        if (cur && cur.tab !== tab) {
          const nextMe: Member = { ...cur };
          if (tab) nextMe.tab = tab;
          else delete nextMe.tab;
          joined.value = nextMe;
        }
        // 入っている（このタブで join した、か、データベースに自分の記録がある）ときだけ書く
        if (cur || membersMap.peek()[uid]) schedulePresence();
      });
    },

    setFlag(key, value) {
      safe(() => {
        // participantNames はいつも 'sushi'（どのすしかは setParticipantSushi）。頼まれても何もしない
        if (!editable() || key !== 'anata') return;
        const d = design.peek();
        const labels: Record<string, string> = FLAG_LABEL.anata;
        commitDesign({ ...d, flags: { ...d.flags, [key]: value } }, (n) => ({ [`${P.flags}/${key}`]: n.flags[key] }), {
          kind: 'flag',
          label: labels[String(value)] ?? '表示を変更',
          scope: ['flags'],
        });
      });
    },

    applyTheme(theme: ThemeTokens, label?: string) {
      safe(() => {
        if (!editable() || !theme || typeof theme !== 'object') return;
        const d = design.peek();
        const t = sanitizeTheme(theme, d.theme);
        dropThrottle('theme');
        holdPaths.delete('theme');
        commitDesign({ ...d, theme: t }, (n) => ({ [P.theme]: n.theme }), {
          kind: 'theme',
          scope: ['theme'],
          label: lookHistoryLabel('style', label, t.name),
          // 「全員に反映」は 1 回ずつがはっきりした操作。10 秒以内に続けても、元に戻す 1 回で 1 つ前に戻るように、まとめない
          alone: true,
        });
      });
    },

    applyLook(look: { theme: ThemeTokens; typeScale?: number; figureMaxScale?: number }, label?: string, what?: 'style' | 'color' | 'font') {
      safe(() => {
        const l = rec(look);
        if (!editable() || !l.theme || typeof l.theme !== 'object') return;
        const d = design.peek();
        const t = sanitizeTheme(l.theme, d.theme);
        const cand: DesignState = { ...d, theme: t };
        if (typeof l.typeScale === 'number' && Number.isFinite(l.typeScale)) cand.type = { scale: l.typeScale };
        if (typeof l.figureMaxScale === 'number' && Number.isFinite(l.figureMaxScale)) cand.figure = { maxScale: l.figureMaxScale };
        dropThrottle('theme');
        holdPaths.delete('theme');
        commitDesign(cand, (n) => ({ [P.theme]: n.theme, [`${P.design}/type`]: n.type, [`${P.design}/figure`]: n.figure }), {
          kind: 'theme',
          scope: ['theme', 'type', 'figure'],
          // 色だけ・フォントだけを替えたときは、そう言う（「スタイルを変更」と言うと、何が変わったのか分からない）
          // 文の形は lookLabel.ts の 1 か所で決める（「いまやること」が同じ関数で読み返す）
          label: lookHistoryLabel(what, label, t.name),
          alone: true,
        });
      });
    },

    applyFit(fit: { typeScale?: number; density?: number; figureMaxScale?: number }) {
      safe(() => {
        const f = rec(fit);
        if (!editable()) return;
        const d = design.peek();
        const cand: DesignState = { ...d };
        const scope: DesignKey[] = [];
        const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
        if (num(f.typeScale)) {
          cand.type = { scale: f.typeScale };
          scope.push('type');
        }
        if (num(f.figureMaxScale)) {
          cand.figure = { maxScale: f.figureMaxScale };
          scope.push('figure');
        }
        if (num(f.density)) {
          // すき間はおさめるための目もり。見た目の案ではないので、ふんいきの id・名前はそのまま（'custom' にしない）
          cand.theme = sanitizeTheme({ ...d.theme, density: f.density }, d.theme);
          scope.push('theme');
        }
        if (scope.length === 0) return;
        if (scope.includes('theme')) {
          dropThrottle('theme');
          holdPaths.delete('theme');
        }
        // 書くのは変えた欄だけ（すき間は theme/density の 1 つ。同じ時間にほかの人がつまんだ色を、古い写しで上書きしない）
        commitDesign(
          cand,
          (n) => {
            const p: Record<string, unknown> = {};
            if (scope.includes('type')) p[`${P.design}/type`] = n.type;
            if (scope.includes('figure')) p[`${P.design}/figure`] = n.figure;
            if (scope.includes('theme')) p[`${P.theme}/density`] = n.theme.density;
            return p;
          },
          { kind: 'size', label: FIT_LABEL, scope, alone: true },
        );
      });
    },

    patchTheme(patch: DeepPartial<ThemeTokens>, o?: { transient?: boolean }) {
      safe(() => {
        if (!editable() || !patch || typeof patch !== 'object') return;
        const d = design.peek();
        const merged = deepMerge(d.theme, patch) as Record<string, unknown>;
        const t0 = sanitizeTheme({ ...merged, id: 'custom' }, d.theme);
        // 何も変わらないつまみ（同じ値）は、id も 'custom' にしない
        const t = jsonEqual(d.theme, { ...t0, id: d.theme.id }) ? d.theme : t0;
        const next = normalizeDesign({ ...d, theme: t }, BASE);
        const same = jsonEqual(d, next);
        if (o?.transient) {
          if (same) return;
          if (!dragBefore.has('theme')) dragBefore.set('theme', d);
          setIf(design, next);
          throttled('theme', true, () => void wSet(P.theme, design.peek().theme));
          return;
        }
        if (!same) {
          setIf(design, next);
        }
        finishEdit('theme', d);
      });
    },

    setParticipantSushi(key: ParticipantKey, kind: ParticipantSushi, pack?: Pick<ContentPack, 'participants'> | null): boolean {
      return safe(
        () => {
          if (!editable() || !PARTICIPANT_KEYS.includes(key) || !isParticipantSushi(kind)) return false;
          const d = design.peek();
          const cur = participantSushi(d, pack);
          if (cur[key] === kind) return true;
          if (Object.values(cur).includes(kind)) return false;
          return commitDesign({ ...d, sushiNames: { ...d.sushiNames, [key]: kind } }, (n) => ({ [`${P.design}/sushiNames/${key}`]: n.sushiNames?.[key] ?? null }), {
            kind: 'flag',
            scope: ['sushiNames'],
            label: `協力者${key}さんの呼び名を「${SUSHI_LABEL[kind]}」に変更`,
            alone: true,
          });
        },
        false,
        'setParticipantSushi',
      );
    },

    setSlot(slot: SlotId, assetId: string | null, o?: { place?: string }) {
      safe(() => {
        if (!editable() || !SLOT_IDS.includes(slot)) return;
        if (assetId !== null && (!okKey(assetId) || !assetsMap.peek()[assetId])) return;
        const d = design.peek();
        const slots = { ...d.slots };
        if (assetId === null) delete slots[slot];
        else slots[slot] = assetId;
        const place = cleanText(o?.place, 16) || slotName(slot);
        commitDesign({ ...d, slots }, (n) => ({ [`${P.slots}/${slot}`]: n.slots[slot] ?? null }), {
          kind: 'art',
          scope: ['slots'],
          label: assetId !== null ? `「${place}」に${artName(assetId)}を配置` : `「${place}」から${artName(d.slots[slot])}を削除`,
          alone: true,
        });
      });
    },

    addSticker(input: StickerInput): string | null {
      return safe(
        () => {
          if (!editable() || !input || typeof input !== 'object') return null;
          const d = design.peek();
          if (Object.keys(d.stickers).length >= STICKER_LIMITS.max) return null;
          if (!okKey(input.assetId) || !assetsMap.peek()[input.assetId]) return null;
          const layer: Sticker['layer'] = input.layer === 'back' ? 'back' : 'front';
          const z = Object.values(d.stickers).reduce((mx, s) => (s.layer === layer ? Math.max(mx, s.z) : mx), 0) + 1;
          const id = `k${pushId(now())}`;
          const s = { ...input, id, layer, z, rot: input.rot ?? 0, by: uid } as Sticker;
          const ok = commitDesign({ ...d, stickers: { ...d.stickers, [id]: s } }, (n) => ({ [P.sticker(id)]: n.stickers[id] }), {
            kind: 'art',
            scope: ['stickers'],
            label: `${artName(input.assetId)}を追加`,
            alone: true,
          });
          return ok && design.peek().stickers[id] ? id : null;
        },
        null,
        'addSticker',
      );
    },

    updateSticker(id: string, patch: StickerPatch, o?: { transient?: boolean }) {
      safe(() => {
        if (!editable() || !okKey(id)) return;
        const d = design.peek();
        const cur = d.stickers[id];
        if (!cur) return;
        const path = `stickers/${id}`;
        const p = rec(patch);
        const cand: Sticker = { ...cur };
        for (const k of ['anchor', 'x', 'y', 'w', 'rot', 'layer'] as const) {
          if (p[k] !== undefined) (cand as unknown as Record<string, unknown>)[k] = p[k];
        }
        // 絵の差しかえ（スタンプの色ちがいなど）: このルームにある素材だけ。場所・大きさ・重なりはそのまま
        if (typeof p.assetId === 'string' && p.assetId !== cur.assetId && assetsMap.peek()[p.assetId]) cand.assetId = p.assetId;
        if (cand.layer !== cur.layer) {
          // 層を移したら、その層のいちばん手前に
          cand.z = Object.values(d.stickers).reduce((mx, s) => (s.layer === cand.layer && s.id !== id ? Math.max(mx, s.z) : mx), 0) + 1;
        }
        const next = normalizeDesign({ ...d, stickers: { ...d.stickers, [id]: cand } }, BASE);
        if (!o?.transient) {
          setIf(design, next);
          finishSticker(id, d);
          return;
        }
        if (jsonEqual(d, next)) return;
        if (!dragBefore.has(path)) dragBefore.set(path, d);
        setIf(design, next);
        throttled(path, true, () => {
          const s = design.peek().stickers[id];
          if (!s) return;
          if (!rawSticker(id)) {
            // ほかの人が消した（または素材が消された）: よみがえらせない
            holdPaths.delete(path);
            pendingPaths.delete(path);
            applyInbound();
            return;
          }
          void wSet(P.sticker(id), s);
        });
      });
    },

    removeSticker(id: string) {
      safe(() => {
        if (!editable() || !okKey(id)) return;
        const d = design.peek();
        if (!d.stickers[id]) return;
        dropThrottle(`stickers/${id}`);
        if (held.has(id)) releaseLock(id);
        holdPaths.delete(`stickers/${id}`);
        const stickers = { ...d.stickers };
        delete stickers[id];
        commitDesign({ ...design.peek(), stickers }, () => ({ [P.sticker(id)]: null }), {
          kind: 'art',
          scope: ['stickers'],
          label: `${artName(d.stickers[id].assetId)}を削除`,
          alone: true,
        });
      });
    },

    newestIsSticker(id: string): boolean {
      return safe(
        () => {
          const h = undoTarget.peek();
          if (!h || h.kind !== 'art' || !h.after) return false;
          const has = (json: string) => id in rec(rec(JSON.parse(json)).stickers);
          return has(h.before) !== has(h.after);
        },
        false,
        'newestIsSticker',
      );
    },

    raiseSticker(id: string, o?: { record?: boolean }) {
      safe(() => {
        if (!editable() || !okKey(id)) return;
        const d = design.peek();
        const s = d.stickers[id];
        if (!s) return;
        const top = Object.values(d.stickers).reduce((mx, x) => (x.layer === s.layer && x.id !== id ? Math.max(mx, x.z) : mx), 0);
        if (s.z > top) return;
        commitDesign({ ...d, stickers: { ...d.stickers, [id]: { ...s, z: top + 1 } } }, (n) => ({ [`${P.sticker(id)}/z`]: n.stickers[id]?.z ?? null }), o?.record ? { kind: 'art', scope: ['stickers'], label: artChangeLabel(artName(s.assetId), 'layer'), alone: true } : undefined);
      });
    },

    // ───── ロック・カーソル ─────
    lock(id: string): boolean {
      return safe(
        () => {
          if (!editable() || !okKey(id)) return false;
          // held = このタブが持っているロック。データベースのロック（{uid, at}）が生きていて、このタブのものでなければ、
          // ほかの人か、同じ人の別のタブ（uid が同じ）が持っている → 取らない（2 つのタブで同じ絵を同時につかまない）
          if (held.has(id)) return true;
          if (liveLock(id)) return false;
          held.set(id, { lastAt: now() });
          ax.removeOnDisconnect(P.lock(id));
          writeLock(id);
          refreshLocks();
          return true;
        },
        false,
        'lock',
      );
    },

    unlock(id: string) {
      safe(() => {
        if (destroyed) return;
        releaseLock(id);
      });
    },

    lockOwner(id: string): string | null {
      return safe(
        () => {
          if (held.has(id)) return null;
          // 同じ人の別のタブが持っていれば、自分の uid を返す（空いていない、と分かるように）
          return liveLock(id)?.uid ?? null;
        },
        null,
        'lockOwner',
      );
    },

    moveCursor(x: number, y: number) {
      safe(() => {
        if (destroyed || typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return;
        cursorPending = { x: Math.round(Math.max(-20000, Math.min(20000, x))), y: Math.round(Math.max(-20000, Math.min(20000, y))) };
        if (cursorTimer !== null) return;
        const wait = CURSOR_MS - (Date.now() - cursorLast);
        if (wait <= 0) {
          sendCursor();
          return;
        }
        cursorTimer = setTimeout(() => {
          if (cursorTimer !== null) timers.delete(cursorTimer);
          cursorTimer = null;
          safe(sendCursor);
        }, wait);
        timers.add(cursorTimer);
      });
    },

    hideCursor() {
      safe(() => {
        if (destroyed) return;
        if (cursorTimer !== null) {
          clearTimeout(cursorTimer);
          timers.delete(cursorTimer);
        }
        cursorTimer = null;
        cursorPending = null;
        if (cursorArmed || cursorsRaw[uid]) void wRemove(P.cursor(uid));
      });
    },

    // ───── 素材 ─────
    async addAsset(info: { kind: AssetKind; label: string; mock: boolean; reqId?: string; lineArt?: boolean }, images: CutoutResult): Promise<string> {
      if (destroyed) throw new Error('ルームが閉じています。もう一度開いてください');
      // スタンプは、自分たちの絵の枠とは別に数える（色ちがいで枠を食わないように）
      const isStamp = isStampMeta(info);
      const same = Object.values(assetsMap.peek()).filter((a) => isStampMeta(a) === isStamp).length;
      if (isStamp && same >= STAMP_ASSETS_MAX) {
        throw new Error(`スタンプは${STAMP_ASSETS_MAX}個までです。使わないスタンプを削除してから作ってください`);
      }
      if (!isStamp && same >= ASSET_LIMITS.maxAssets) {
        throw new Error(`イラストは${ASSET_LIMITS.maxAssets}個までです。使わないイラストを削除してから追加してください`);
      }
      const im = rec(images);
      const why = checkThumb(im.thumb) ?? checkAssetData(im.screen, ASSET_LIMITS.screen, '画面用') ?? checkAssetData(im.orig, ASSET_LIMITS.orig, '印刷用');
      if (why) throw new Error(why);
      const screen = im.screen as CutoutResult['screen'];
      const orig = im.orig as CutoutResult['orig'];
      const i = rec(info);
      const id = pushId(now());
      const meta0: AssetMeta = {
        id,
        kind: i.kind === 'drawing' || i.kind === 'request' || i.kind === 'upload' ? i.kind : 'upload',
        label: cleanText(i.label, 12) || 'イラスト',
        // つないだスマホで撮ったイラストは、持ち主（パソコンの人）が追加したものとして出す
        by: joined.peek()?.owner ?? uid,
        at: now(),
        w: Math.round(screen.w),
        h: Math.round(screen.h),
        thumb: im.thumb as string,
        mock: i.mock === true,
      };
      if (okKey(i.reqId)) meta0.reqId = i.reqId;
      if (i.lineArt === true) meta0.lineArt = true;
      loadedSrc.set(id, screen.data);
      void wUpdate('', {
        [P.asset(id)]: meta0,
        [P.assetData(id)]: { mime: screen.mime, data: screen.data, w: Math.round(screen.w), h: Math.round(screen.h) },
        [P.assetOrig(id)]: { mime: orig.mime, data: orig.data, w: Math.round(orig.w), h: Math.round(orig.h) },
      });
      return id;
    },

    renameAsset(id: string, label: string) {
      safe(() => {
        if (destroyed || !okKey(id) || !assetsMap.peek()[id]) return;
        const l = cleanText(label, 12);
        if (!l || l === assetsMap.peek()[id].label) return;
        void wSet(`${P.asset(id)}/label`, l);
      });
    },

    removeAsset(id: string) {
      safe(() => {
        if (!editable() || !okKey(id)) return;
        const d = design.peek();
        const patch: Record<string, unknown> = {
          [P.asset(id)]: null,
          [P.assetData(id)]: null,
          [P.assetOrig(id)]: null,
          [`${P.likes}/${id}`]: null,
        };
        const slots = { ...d.slots };
        for (const [k, v] of Object.entries(d.slots) as [SlotId, string][]) {
          if (v === id) {
            delete slots[k];
            patch[`${P.slots}/${k}`] = null;
          }
        }
        const stickers = { ...d.stickers };
        for (const [k, s] of Object.entries(d.stickers)) {
          if (s.assetId === id) {
            delete stickers[k];
            patch[P.sticker(k)] = null;
            dropThrottle(`stickers/${k}`);
            holdPaths.delete(`stickers/${k}`);
          }
        }
        const next = normalizeDesign({ ...d, slots, stickers }, BASE);
        setIf(design, next);
        void wUpdate('', patch);
      });
    },

    assetSrc(id: string): ReadonlySignal<string | null> {
      let sig = srcSignals.get(id);
      if (!sig) {
        sig = signal<string | null>(null);
        if (typeof id === 'string' && okKey(id)) {
          srcSignals.set(id, sig);
          safe(() => updateSrc(id));
        }
      }
      return sig;
    },

    async loadOrig(id: string): Promise<string | null> {
      if (destroyed || !okKey(id)) return null;
      try {
        const d = readAssetData(await withTimeout(ax.get(P.assetOrig(id)), 30_000, timers), ASSET_LIMITS.orig.maxBytes);
        if (d) return d.data;
      } catch {
        /* 画面用にする */
      }
      if (loadedSrc.has(id)) return loadedSrc.get(id)!;
      try {
        const d = readAssetData(await withTimeout(ax.get(P.assetData(id)), 30_000, timers), ASSET_LIMITS.screen.maxBytes);
        if (d) return d.data;
      } catch {
        /* 見本の画像にする */
      }
      return assetsMap.peek()[id]?.thumb ?? null;
    },

    // ───── ことばでたのむ ─────
    request(text: string, target: AiTarget, o?: Pick<AiRequest, 'follow' | 'about'>): string {
      return safe(
        () => {
          const id = pushId(now());
          if (destroyed) return id;
          const req: AiRequest = {
            id,
            by: uid,
            at: now(),
            text: chars(typeof text === 'string' ? text.trim() : '', REQUEST_TEXT_MAX),
            target: isAiTarget(target) ? target : 'theme',
            status: 'queued',
          };
          const follow = readFollow(o?.follow);
          if (follow) req.follow = follow;
          const about = readAbout(o?.about);
          if (about) req.about = about;
          const patch: Record<string, unknown> = { [P.request(id)]: req };
          const old = Object.values(requestsMap.peek()).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
          const extra = old.length + 1 - REQUESTS_KEEP;
          for (let k = 0; k < extra; k += 1) {
            patch[P.request(old[k].id)] = null;
            patch[P.option(old[k].id)] = null;
          }
          void wUpdate('', patch);
          return id;
        },
        pushId(),
        'request',
      );
    },

    updateRequest(id: string, patch: Partial<Pick<AiRequest, 'status' | 'note' | 'error'>>) {
      safe(() => {
        if (destroyed || !okKey(id) || !requestsMap.peek()[id]) return;
        const p = rec(patch);
        const out: Record<string, unknown> = {};
        if (p.status === 'queued' || p.status === 'working' || p.status === 'done' || p.status === 'error') out.status = p.status;
        if ('note' in p) out.note = typeof p.note === 'string' && p.note ? p.note.slice(0, 60) : null;
        if ('error' in p) out.error = typeof p.error === 'string' && p.error ? p.error.slice(0, 200) : null;
        if (Object.keys(out).length > 0) void wUpdate(P.request(id), out);
      });
    },

    publishOptions(o: AiOptions) {
      safe(() => {
        if (destroyed || !o || !okKey(o.reqId)) return;
        const clean = readOptions(o.reqId, o, design.peek().theme);
        if (!clean) return;
        void wSet(P.option(o.reqId), { ...clean, at: clean.at || now() });
      });
    },

    setArtStyle(style: { label: string; promptEn: string; anchorAssetId?: string; sampleId?: string } | null) {
      safe(() => {
        if (destroyed) return;
        if (style === null) {
          // 「おまかせ」に戻した。だれが戻したかを知らせられるように、名前の空の記録を残す（読むと null = おまかせ）
          void wSet(P.artStyle, { label: '', promptEn: '', by: uid, at: now() });
          return;
        }
        const s = readArtStyle({ ...rec(style), by: uid, at: now() });
        if (s) void wSet(P.artStyle, s);
      });
    },

    beatHelper(alive: boolean) {
      safe(() => {
        if (destroyed || !meta.peek()) return;
        void wSet(`${P.meta}/helperAliveAt`, alive ? now() : 0);
      });
    },

    // ───── 保存・もどす ─────
    saveSnapshot(name: string, auto?: boolean): string {
      return safe(
        () => {
          if (destroyed) return pushId(now());
          const { id, patch } = snapshotPatch(name, auto === true, design.peek());
          void wUpdate('', patch);
          return id;
        },
        pushId(),
        'saveSnapshot',
      );
    },

    restoreSnapshot(id: string): boolean {
      return safe(() => {
        if (!editable() || !okKey(id)) return false;
        const next = readSnapshotDesign(id);
        if (!next) return false;
        return commitWhole(next, { kind: 'restore', label: `「${snapshotsMap.peek()[id].name}」を復元` }, '復元前のデザイン');
      }, false);
    },

    restoreConflicts(id: string): ('title' | 'orientation')[] {
      return safe(() => {
        const next = readSnapshotDesign(id);
        return next ? decisionConflicts(next) : [];
      }, []);
    },

    removeSnapshot(id: string) {
      safe(() => {
        if (!editable() || !okKey(id) || !snapshotsMap.peek()[id]) return;
        void wRemove(P.snapshot(id));
      });
    },

    undo(onlyId?: string): boolean {
      return safe(
        () => {
          // つながっていない: もどさない（古い見え方のまま、ほかの人の新しい変更を上書きしないため。canUndo と同じ条件）
          if (!editable() || status.peek() !== 'online' || undoBusy.peek()) return false;
          const { entry, blocked } = undoState.peek();
          if (!entry || blocked !== null || (onlyId !== undefined && entry.id !== onlyId)) return false;
          const q = parseEntry(entry);
          if (!q) return false;
          const ov: UndoOverlay = { keys: q.keys, before: dropMissingAssets(q.before), after: q.after, afterKeys: q.afterKeys, byPart: entry.kind === 'art' };
          // 自分が置いた絵は、動かしたあとでも外す。ただし、ほかの人がさわった絵は残す
          const newer = (history.peek() as HistoryEntryX[]).filter((h) => h.by !== uid && h.at >= entry.at && h.id !== entry.id).map(touched);
          ov.added = new Set([...q.added].filter((id) => !newer.some((t) => t.has(`stickers/${id}`))));
          if (ov.byPart && q.after) {
            const stickers = { ...ov.before.stickers };
            for (const [id, b] of Object.entries(q.before.stickers)) if (q.after.stickers[id] && design.peek().stickers[id]) stickers[id] = usableBefore(b, q.after.stickers[id]);
            ov.before = { ...ov.before, stickers };
          }
          if (ov.before.titleVariant === 'jibun' && !hasOwnTitle.peek() && !entry.texts) ov.before = { ...ov.before, titleVariant: design.peek().titleVariant };
          for (const k of ov.added) {
            // 送りのこした動きで、外した絵がよみがえらないように
            dropThrottle(`stickers/${k}`);
            if (held.has(k)) releaseLock(k);
            holdPaths.delete(`stickers/${k}`);
          }
          const hide = new Set(hiddenHistory.peek());
          hide.add(entry.id);
          hiddenHistory.value = hide;
          undoOverlay = ov;
          undoBusy.value = true;
          applyInbound();
          // 消す → 当てる。同時にほかの人が同じ履歴をもどしていたら、当てない。確かめられなければ、書かない
          void withTimeout(ax.get(`${P.history}/${entry.id}`), UNDO_CHECK_MS, timers)
            .then(
              (v) => (v !== null && v !== undefined ? 'yes' : 'no'),
              () => 'unknown',
            )
            .then((res) =>
              safe(() => {
                if (destroyed) return;
                if (undoOverlay === ov) undoOverlay = null;
                undoBusy.value = false;
                if (res === 'no') {
                  // ほかの人がもうもどした（その書きこみが届く）。隠したままにする
                  applyInbound();
                  return;
                }
                const base = derive();
                // 確かめているあいだに、ほかの人が同じ所を変えた: 戻さず、履歴も残す（理由は undoBlocked に出る）
                const lost = judgeUndo(entry, base, (history.peek() as HistoryEntryX[]).filter((h) => h.at > entry.at)).state === 'lost';
                if (res === 'unknown' || lost || status.peek() !== 'online' || !editable()) {
                  const h = new Set(hiddenHistory.peek());
                  h.delete(entry.id);
                  hiddenHistory.value = h;
                  applyInbound();
                  if (res === 'unknown' || status.peek() !== 'online') lastError.value = UNDO_OFFLINE;
                  return;
                }
                // 書く直前の形から差分を作る（確かめているあいだに届いたほかの人の絵・自分の変更を、古い写しで上書きしない）
                const plan = planUndo(base, ov);
                const patch: Record<string, unknown> = { [`${P.history}/${entry.id}`]: null, ...plan.patch };
                for (const [k, m] of Object.entries(entry.texts ?? {})) {
                  if (textState(k, m) !== 'ok') continue;
                  patch[P.edit(k)] = m.b;
                  if (k === OWN_TITLE_KEY && !m.b) Object.assign(patch, dropOwnTitle());
                }
                // ホストが決定を元に戻した: 「決定」の印も、同じ書きこみで外す（投票の状態に戻る。ポスターと印が食いちがわない）
                if (isHost.peek()) for (const t of undoHits(entry, base.titleVariant, base.orientation, meta.peek()?.decided)) patch[`${P.meta}/decided/${t}`] = null;
                if (entry.kind === 'restore') Object.assign(patch, autoSnapshotPatch('元に戻す前のデザイン', base));
                void wUpdate('', patch);
                applyInbound();
              }, undefined, 'undo'),
            );
          return true;
        },
        false,
        'undo',
      );
    },

    importDesign(input: unknown): boolean {
      return safe(() => {
        if (!editable()) return false;
        const env = rec(input);
        const d = env.app === 'sushi-studio' && env.design && typeof env.design === 'object' ? env.design : input;
        return applyImported(d);
      }, false);
    },

    exportDesign() {
      return { v: 1 as const, app: 'sushi-studio' as const, at: now(), design: JSON.parse(JSON.stringify(design.peek())) as DesignState };
    },

    async exportProject(onProgress?: (done: number, total: number) => void): Promise<ProjectFile> {
      const file: ProjectFile = {
        v: 1,
        app: 'sushi-studio',
        kind: 'project',
        at: now(),
        design: JSON.parse(JSON.stringify(design.peek())) as DesignState,
        artStyle: artStyle.peek() ? (JSON.parse(JSON.stringify(artStyle.peek())) as ArtStyle) : null,
        assets: [],
      };
      const metas = assets.peek().map((m) => JSON.parse(JSON.stringify(m)) as AssetMeta);
      const total = metas.length;
      const out: (ProjectFile['assets'][number] | null)[] = metas.map(() => null);
      let done = 0;
      let next = 0;
      const tell = (): void => {
        try {
          onProgress?.(done, total);
        } catch {
          /* 知らせる側の失敗で止めない */
        }
      };
      // 画像は同時に EXPORT_PARALLEL 個まで読む
      const worker = async (): Promise<void> => {
        while (!destroyed && next < total) {
          const i = next;
          next += 1;
          const m = metas[i];
          const [screen, orig] = await Promise.all([readImage(m.id, 'screen'), readImage(m.id, 'orig')]);
          if (destroyed) return;
          out[i] = { meta: m, screen, orig };
          done += 1;
          tell();
        }
      };
      await Promise.all(Array.from({ length: Math.min(EXPORT_PARALLEL, total) }, () => worker()));
      // 途中で destroy() されたら、読めたぶんだけで静かに終わる
      file.assets = out.filter((x): x is ProjectFile['assets'][number] => x !== null);
      return file;
    },

    async importProject(file: unknown, onProgress?: (done: number, total: number) => void) {
      try {
        return await importProjectImpl(file, onProgress);
      } catch (e) {
        fail('importProject', e);
        return { ok: false as const, reason: IMPORT_BAD };
      }
    },

    setSealed(pack: SealedPack | null) {
      safe(() => {
        if (destroyed || !isHost.peek()) return;
        if (pack === null) {
          void wRemove(P.sealed);
          return;
        }
        const s = readSealed(pack);
        if (s) void wSet(P.sealed, s);
      });
    },
  };

  return store;
}
