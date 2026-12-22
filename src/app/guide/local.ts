/**
 * 手元だけの印（案内の設計 3 章「作り」）。同期しない。自分の画面の「いまやること」だけに効く。
 *
 * - 見たタイトル案の id、スタイルをプレビューした回数、離れて見たか、部分ごとの調整を開いたか → sessionStorage
 *   （読みこみ直しても残る。タブを閉じれば消える。次の授業で同じルームを開き直すことはないので、それでよい）
 * - どの初回ヒントを見たか → localStorage（「1 回見たら、もう出ない」を、タブを閉じても守るため）
 * - 鍵はルームの id ごとに分ける（同じブラウザで別のルームを開いても混ざらない）。
 * - 置き場が読めない・書けない（プライベートブラウズ・容量切れ・アクセサが例外を投げる）ときは、
 *   このページの中だけ覚えて動く。例外を外へ出さない。
 * - テストでは置き場を差しかえられる（createGuideLocal の opts）。
 */
import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';

/** sessionStorage / localStorage と同じ形（必要なところだけ） */
export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * 向きごとの見こみ（レイアウトのパネルが測った結果）。
 * fits = 標準か 1 段階小さくして収まる／tight = 収まるが読みにくい／over = 文字を下限まで小さくしても入りきらない／unknown = まだ分からない。
 * 置き場には書かない（文章・スタイルが変われば変わるので、そのたびに測り直したものだけを信じる）。
 */
export type OrientationFit = 'fits' | 'tight' | 'over' | 'unknown';
export type OrientationFits = Readonly<Record<'landscape' | 'portrait', OrientationFit>>;

export interface GuideLocal {
  readonly roomId: string;
  /** 向きごとの見こみ（レイアウトのパネルが入れる） */
  readonly orientationFit: ReadonlySignal<OrientationFits>;
  setOrientationFit(o: 'landscape' | 'portrait', fit: OrientationFit): void;
  /** プレビューで見たタイトル案の id（重なりなし） */
  readonly titlesSeen: ReadonlySignal<readonly string[]>;
  /** スタイルをプレビューした回数 */
  readonly themePreviews: ReadonlySignal<number>;
  /** 「離れて見る」を 1 回でも使ったか */
  readonly distanceUsed: ReadonlySignal<boolean>;
  /** 「部分ごとに調整」を 1 回でも開いたか */
  readonly partsOpened: ReadonlySignal<boolean>;
  /** 見た初回ヒントの id */
  readonly hintsSeen: ReadonlySignal<readonly string[]>;
  markTitleSeen(id: string): void;
  markThemePreviewed(): void;
  markDistanceUsed(): void;
  markPartsOpened(): void;
  markHintSeen(id: string): void;
}

interface SessionData {
  titles: string[];
  themes: number;
  distance: boolean;
  parts: boolean;
}

const PREFIX = 'sushi-studio:guide:';
/** 覚えておく数の上限（こわれたデータで大きくならないように） */
const LIST_MAX = 16;
const ID_RE = /^[A-Za-z0-9_:-]{1,64}$/;

function defaultStore(kind: 'sessionStorage' | 'localStorage'): KeyValue | null {
  try {
    const s = (globalThis as Record<string, unknown>)[kind] as KeyValue | undefined;
    return s && typeof s.getItem === 'function' && typeof s.setItem === 'function' ? s : null;
  } catch {
    // アクセサそのものが例外を投げるブラウザがある（サイトのデータを止めているとき）
    return null;
  }
}

function readJson(store: KeyValue | null, key: string): unknown {
  if (!store) return null;
  try {
    const v = store.getItem(key);
    return typeof v === 'string' ? JSON.parse(v) : null;
  } catch {
    return null;
  }
}

function writeJson(store: KeyValue | null, key: string, value: unknown): void {
  if (!store) return;
  try {
    store.setItem(key, JSON.stringify(value));
  } catch {
    /* 書けなくても、このページの中の signal には残っている */
  }
}

function cleanIds(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) if (typeof x === 'string' && ID_RE.test(x) && !out.includes(x)) out.push(x);
  return out.slice(-LIST_MAX);
}

function cleanSession(v: unknown): SessionData {
  const r = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const n = typeof r.themes === 'number' && Number.isFinite(r.themes) ? Math.max(0, Math.min(9999, Math.floor(r.themes))) : 0;
  return { titles: cleanIds(r.titles), themes: n, distance: r.distance === true, parts: r.parts === true };
}

export function createGuideLocal(roomId: string, opts: { session?: KeyValue | null; local?: KeyValue | null } = {}): GuideLocal {
  const session = opts.session === undefined ? defaultStore('sessionStorage') : opts.session;
  const local = opts.local === undefined ? defaultStore('localStorage') : opts.local;
  const sKey = `${PREFIX}${roomId}`;
  const hKey = `${PREFIX}hints:${roomId}`;

  const start = cleanSession(readJson(session, sKey));
  const titlesSeen = signal<readonly string[]>(start.titles);
  const themePreviews = signal(start.themes);
  const distanceUsed = signal(start.distance);
  const partsOpened = signal(start.parts);
  const hintsSeen = signal<readonly string[]>(cleanIds(readJson(local, hKey)));

  const saveSession = () =>
    writeJson(session, sKey, { titles: titlesSeen.peek(), themes: themePreviews.peek(), distance: distanceUsed.peek(), parts: partsOpened.peek() });

  const orientationFit = signal<OrientationFits>({ landscape: 'unknown', portrait: 'unknown' });

  return {
    roomId,
    orientationFit,
    setOrientationFit(o, fit) {
      if (o !== 'landscape' && o !== 'portrait') return;
      const f: OrientationFit = fit === 'fits' || fit === 'tight' || fit === 'over' ? fit : 'unknown';
      if (orientationFit.peek()[o] === f) return;
      orientationFit.value = { ...orientationFit.peek(), [o]: f };
    },
    titlesSeen,
    themePreviews,
    distanceUsed,
    partsOpened,
    hintsSeen,
    markTitleSeen(id) {
      if (typeof id !== 'string' || !ID_RE.test(id) || titlesSeen.peek().includes(id)) return;
      titlesSeen.value = [...titlesSeen.peek(), id].slice(-LIST_MAX);
      saveSession();
    },
    markThemePreviewed() {
      themePreviews.value = Math.min(9999, themePreviews.peek() + 1);
      saveSession();
    },
    markDistanceUsed() {
      if (distanceUsed.peek()) return;
      distanceUsed.value = true;
      saveSession();
    },
    markPartsOpened() {
      if (partsOpened.peek()) return;
      partsOpened.value = true;
      saveSession();
    },
    markHintSeen(id) {
      if (typeof id !== 'string' || !ID_RE.test(id) || hintsSeen.peek().includes(id)) return;
      hintsSeen.value = [...hintsSeen.peek(), id].slice(-LIST_MAX);
      writeJson(local, hKey, hintsSeen.peek());
    },
  };
}
