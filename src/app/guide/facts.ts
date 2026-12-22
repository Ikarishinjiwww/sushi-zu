/**
 * 「いまやること」が見る事実の束（GuideFacts）と、それを AppContext と手元の印から作る readFacts。
 *
 * GuideFacts はふつうの値だけ（signal や store を入れない）。tasksFor はこれだけを見るので、テストで自由に作れる。
 * readFacts は .value で読む（computed の中で呼べば、読んだ signal が変わったときに作り直される）。
 *
 * 約束（contracts）とデータの形は変えない。「決まった」「このステップになってから」は、いまある状態から読む
 * （読み方とその理由は、それぞれの関数の上に書いた。報告にもまとめた）。
 */
import type { AppContext } from '../../contracts/app.ts';
import type { DesignState, ThemeTokens } from '../../contracts/design.ts';
import type { PosterMetrics } from '../../contracts/poster.ts';
import { SUSHI_LABEL } from '../../contracts/room.ts';
import type { HistoryEntry, Member, MissionId, RoomMeta, Snapshot } from '../../contracts/room.ts';
import { THEMES } from '../../presets/themes.ts';
import { packFor } from '../../content/orientation.ts';
import { kindOf, optionLikeId } from '../ask/logic.ts';
import { checksLeft as countChecksLeft, evaluateChecks } from '../panels/shiage/checks.ts';
// 履歴の文は、作る側（店）と同じ 1 か所の関数で読む（文が変わっても黙ってずれない）
import { lookHistoryKinds } from '../../store/lookLabel.ts';
import { DECIDED_RE } from '../room/events.ts';
import { hostLinkCopied, hostLinkFor } from '../shared/hostlink.ts';
import type { GuideLocal } from './local.ts';
import { likesOfMembers, topLiked } from './likes.ts';
import type { LikeCandidate, LikedItem } from './likes.ts';

export type Orientation = 'landscape' | 'portrait';

export interface GuideFacts {
  /** いまのステップ（meta.mission。読めなければ集合） */
  step: MissionId;
  isHost: boolean;
  /** 自分の名前とアイコン（入室前は null） */
  me: { name: string; avatarLabel: string } | null;
  /** いま参加している PC のメンバーの数（自分をふくむ。スマホだけの人・抜けた人は数えない） */
  pcCount: number;
  /** 自分のほかに、いまルームにいる人の数（スマホもふくむ） */
  othersCount: number;
  /** 自分と同じ名前のスマホが入っている（「スマホでも参加する」） */
  phoneJoined: boolean;

  // ── 集合（ホスト） ──
  /** 本番の文章を、このパソコンに読み込んだ（サンプルでない） */
  packLoaded: boolean;
  /** 本番の文章を、メンバーの画面にも表示している（ルームに暗号化して置いている） */
  packShared: boolean;
  /** メンバーにも表示できるリンクか（鍵のある招待リンク） */
  packCanShare: boolean;
  /** このブラウザにホスト用リンクがある（無ければ「保存する」行は出さない。押せない行を「いま」にしない） */
  hostLinkAvailable: boolean;
  hostLinkCopied: boolean;

  // ── タイトル ──
  /** タイトル案の id（内容包の順） */
  titleVariants: string[];
  /** 見たタイトル案（プレビューしたもの + いまポスターに出ているもの） */
  titlesSeen: string[];
  /** 1 つでも自分でプレビューした（添え書きを「あと1つ」に変える） */
  titlePreviewed: boolean;
  myTitleVote: string | null;
  /** 投票した PC のメンバーの数 */
  titleVotedPc: number;
  titleDecided: boolean;

  // ── レイアウト ──
  myOrientationVote: Orientation | null;
  orientationVotedPc: number;
  orientationDecided: boolean;
  /**
   * 文章量の都合で、収まる向きが 1 つしかなく、いまの向きがそれのとき、その向き（投票と決定の行を 1 行の ✓ に替える）。
   * もう片方が「入りきらない」と測れていないあいだは null（今までどおり投票する）。
   */
  onlyFits: Orientation | null;
  /** はみ出し（px。正ならはみ出し）。測れていない・プレビュー中で分からない・書体の読みこみ前は null（確認中） */
  overflowY: number | null;
  /** このステップでブロックを動かした（だれでも） */
  blocksMoved: boolean;

  // ── スタイル ──
  /** 自分がスタイルを 1 つでもプレビューした（か、自分で反映した） */
  themePreviewed: boolean;
  /** 自分の♡がスタイルに 1 つでもある */
  myStyleLike: boolean;
  /** スタイルに♡をつけた PC のメンバーの数 */
  styleLikedPc: number;
  /** このステップになってから、だれかがスタイルを変えた */
  styleApplied: boolean;
  /** みんなの♡（多い順に 3 つまで） */
  topStyles: LikedItem[];
  partsOpened: boolean;
  /** このステップになってから、だれかが色だけ・フォントだけを替えた（履歴の説明「色を「…」に変更」「フォントを「…」に変更」） */
  lookTweaked: boolean;
  /** 自分がスタイルを言葉でリクエストした */
  themeAsked: boolean;

  // ── イラスト ──
  assetCount: number;
  /** ポスターに置いたイラストの数（ステッカー + 場所） */
  placedCount: number;
  /** 協力者の呼び方をだれかが選んだ */
  namesChosen: boolean;

  // ── 仕上げ ──
  distanceUsed: boolean;
  /** 通っていないチェックの数。測っている途中で、まだ通らないものが無ければ null（確認中） */
  checksLeft: number | null;
  locked: boolean;
}

// ───── ステップの始まり ─────

/**
 * ステップの終わりの自動保存の名前（store の setMission が「「<名前>」のおわり」で書く）。
 * ステップの名前は言いかえの途中なので、名前は問わない。「の終わり」に直されても読めるようにしておく。
 */
export const STEP_END_RE = /^「[^「」]{1,10}」の(?:おわり|終わり)$/;

/**
 * いまのステップが始まった時刻の目じるし: いちばん新しい「ステップの終わり」の自動保存。
 * ホストは setMission の中で、meta を書く直前にこれを書く（集合から出るときだけは書かない）。
 * だから、これより後の記録は「このステップになってから」のもの。見つからなければ null（そのときは古い記録も数える）。
 */
export function stepStartMark(snaps: readonly Snapshot[]): Snapshot | null {
  let best: Snapshot | null = null;
  for (const s of snaps ?? []) {
    if (!s || !s.auto || typeof s.name !== 'string' || !STEP_END_RE.test(s.name)) continue;
    if (!best || s.at > best.at) best = s;
  }
  return best;
}

const parsedBy: Record<'design' | 'before' | 'after', WeakMap<object, Partial<DesignState> | null>> = {
  design: new WeakMap(),
  before: new WeakMap(),
  after: new WeakMap(),
};
/** 保存した形・履歴の JSON を読む（同じ記録の同じ欄は 1 回だけ読む。読めなければ null） */
function parseField(holder: Snapshot | HistoryEntry, field: 'design' | 'before' | 'after'): Partial<DesignState> | null {
  const cache = parsedBy[field];
  if (cache.has(holder)) return cache.get(holder)!;
  let v: Partial<DesignState> | null = null;
  try {
    const json = (holder as unknown as Record<string, unknown>)[field];
    const o = typeof json === 'string' ? JSON.parse(json) : null;
    v = o && typeof o === 'object' && !Array.isArray(o) ? (o as Partial<DesignState>) : null;
  } catch {
    v = null;
  }
  cache.set(holder, v);
  return v;
}

/**
 * 「このステップになってから」の始まりの時刻。meta.missionAt（ステップが変わったときに store が書く）を先に信じ、
 * 無い古いルームだけ、ステップの終わりの自動保存から読む。どちらも無ければ null（時刻を問わない）。
 */
export function stepSince(meta: Pick<RoomMeta, 'missionAt'> | null | undefined, snaps: readonly Snapshot[]): number | null {
  const at = meta?.missionAt;
  if (typeof at === 'number' && Number.isFinite(at) && at > 0) return at;
  return stepStartMark(snaps)?.at ?? null;
}

/**
 * ステップの始まりの形（スタイルが変わったかを比べる相手）。missionAt があるときは、その少し前までに書かれた
 * 「ステップの終わり」の自動保存だけを使う（それより古い印を、このステップの始まりとまちがえない）。
 */
function stepStartSnap(meta: Pick<RoomMeta, 'missionAt'> | null | undefined, snaps: readonly Snapshot[]): Snapshot | null {
  const mark = stepStartMark(snaps);
  const at = meta?.missionAt;
  if (!mark || typeof at !== 'number' || !(at > 0)) return mark;
  // setMission は、自動保存を書いてから meta を書く。そのあいだは数秒もない
  return mark.at <= at && at - mark.at < 60_000 ? mark : null;
}

// ───── タイトルが決まった ─────

/**
 * タイトルが決まった = ホストの「決定」が残した自動保存（events.ts の DECIDED_RE の名前）があり、
 * その時のタイトル案が、いまポスターに出ているものと同じ。
 *
 * 指示書の「履歴に kind 'title' がある」は使わない: メンバーがタイトルのプレビューを「全員に反映」しても kind 'title' が残るので、
 * ホストが決めていないのに ✓ になってしまう。「票がいちばん多い案と同じ」も使わない: 最初から出ている案に 1 票入っただけで ✓ になる。
 * 決定の自動保存は、「タイトルが決まりました」のお祝いと同じ印なので、お祝いとチェックがずれない。
 * 案は保存した形の titleVariant で比べる（ラベルで比べると、ホストだけ本番の文章を読みこんでいるとき、メンバーの画面で合わない）。
 * ホストの uid は問わない（ホスト用リンクで引きついだあとも読めるように。自動保存はホストの決定と「戻す前の形」などだけが書き、名前で分けられる）。
 */
export function titleDecidedFrom(snaps: readonly Snapshot[], design: Pick<DesignState, 'titleVariant'>, labelToId?: (label: string) => string | null): boolean {
  let best: Snapshot | null = null;
  let label = '';
  for (const s of snaps ?? []) {
    if (!s || !s.auto || typeof s.name !== 'string') continue;
    const m = DECIDED_RE.exec(s.name);
    if (!m) continue;
    if (!best || s.at > best.at) {
      best = s;
      label = m[1] ?? '';
    }
  }
  if (!best) return false;
  const d = parseField(best, 'design');
  const id = typeof d?.titleVariant === 'string' ? d.titleVariant : labelToId ? labelToId(label) : null;
  return id !== null && id === design.titleVariant;
}

/**
 * タイトルが決まった（新しい読み方）。ホストの「決定」が meta.decided に書かれていれば、それだけを信じる:
 * 決めた案が、いまポスターに出ている案と同じあいだ ✓（だれかが別の案を全員に反映したら外れる。元に戻せばまた付く）。
 * meta.decided が 1 つも無い（古いルーム・まだ何も決めていない）ときだけ、保存の名前から読む（titleDecidedFrom）。
 */
export function titleDecidedNow(args: {
  meta: Pick<RoomMeta, 'decided'> | null | undefined;
  design: Pick<DesignState, 'titleVariant'>;
  snapshots: readonly Snapshot[];
  labelToId?: (label: string) => string | null;
}): boolean {
  const d = args.meta?.decided;
  if (d && (d.title || d.orientation)) return !!d.title && d.title === args.design.titleVariant;
  return titleDecidedFrom(args.snapshots, args.design, args.labelToId);
}

// ───── 向きが決まった ─────

/**
 * 向きを決めた印の自動保存の名前（画面の側の「向きを決定する」が、store.saveSnapshot(name, true) で書くとよい）。
 * いまは向きの「決定」の操作が無いので、これが無くても下の読み方で決まる。あれば、それをいちばんに信じる。
 */
export function orientationDecidedName(o: Orientation): string {
  return o === 'portrait' ? '向き「縦向き」' : '向き「横向き」';
}
export const ORIENTATION_DECIDED_RE = /^向き「(横向き|縦向き)」$/;

/**
 * 向きが決まった。次のどれか:
 *  1. 向きを決めた印の自動保存があり、その向きがいまの向きと同じ
 *  2. 票（いる人の票だけ）がいちばん多い向きが 1 つに決まっていて、いまの向きがそれと同じで、
 *     まだ投票していない PC のメンバーが全員反対に入れても、ひっくり返らない（または、このステップで向きを変える操作があった）
 *  3. 同数（1 対 1 など）で、いまの向きがその片方で、このステップで向きを変える操作があった（ホストが同数から選んだ）
 * 指示書の読み方（票が 1 つ以上 + いちばん多い向き = いまの向き）だけだと、最初から出ている横向きに 1 票入っただけで ✓ になる。
 * 2 の「ひっくり返らない」を足して、それを防いだ。全員が投票し終えていれば、いつも 2 で決まる（止まったままにならない）。
 */
export function orientationDecidedFrom(args: {
  votes: Readonly<Record<string, unknown>>;
  members: readonly Member[];
  orientation: Orientation;
  snapshots: readonly Snapshot[];
  history: readonly HistoryEntry[];
  since: number | null;
}): boolean {
  const { votes, members, orientation, snapshots, history, since } = args;
  // 1. 決めた印
  let mark: Snapshot | null = null;
  for (const s of snapshots ?? []) {
    if (!s || !s.auto || typeof s.name !== 'string' || !ORIENTATION_DECIDED_RE.test(s.name)) continue;
    if (!mark || s.at > mark.at) mark = s;
  }
  if (mark) {
    const d = parseField(mark, 'design');
    const o = d?.orientation === 'portrait' || d?.orientation === 'landscape' ? d.orientation : ORIENTATION_DECIDED_RE.exec(mark.name)?.[1] === '縦向き' ? 'portrait' : 'landscape';
    if (o === orientation) return true;
  }
  // 2・3. 票
  const count = { landscape: 0, portrait: 0 };
  const uids = new Set<string>();
  let pcNotVoted = 0;
  for (const m of members ?? []) {
    if (!m || uids.has(m.uid)) continue;
    uids.add(m.uid);
    const v = votes?.[m.uid];
    if (v === 'landscape' || v === 'portrait') count[v] += 1;
    else if (m.device === 'pc') pcNotVoted += 1;
  }
  const total = count.landscape + count.portrait;
  if (total === 0) return false;
  const mine = count[orientation];
  const other = count[orientation === 'landscape' ? 'portrait' : 'landscape'];
  if (mine < other) return false;
  const changed = (history ?? []).some(
    (h) => h && h.kind === 'layout' && Array.isArray(h.scope) && h.scope.includes('orientation') && (since === null || h.at >= since),
  );
  if (mine === other) return changed;
  return mine - other > pcNotVoted || changed;
}

/**
 * 向きが決まった（新しい読み方）。meta.decided に向きがあれば ✓（ホストが一度決めたら、そのあと「向きを変更」や
 * 「元に戻す」で向きが変わっても、決まったまま。「元に戻す」1 回で、決めたあとの 1 行（用紙の向き：横 ／ 向きを変更）が
 * 投票のカードに戻ってしまわないように）。
 * meta.decided が 1 つも無いときだけ、今までの読み方（印の保存・票）。
 * タイトルだけ決めたルームでは向きは「まだ」（票からは読まない: 新しいルームでは、ホストが決めるまで決まらない）。
 */
export function orientationDecidedNow(args: Parameters<typeof orientationDecidedFrom>[0] & { meta: Pick<RoomMeta, 'decided'> | null | undefined }): boolean {
  const d = args.meta?.decided;
  if (d && (d.title || d.orientation)) return !!d.orientation;
  return orientationDecidedFrom(args);
}

/**
 * 収まる向きが 1 つだけで、いまの向きがそれなら、その向き。
 * もう片方が 'over' と測れていて、いまの向きが 'over' でないときだけ（両方 'over' なら、どちらも選べないので null）。
 */
export function onlyFitsFrom(fit: Readonly<Record<Orientation, string>> | null | undefined, current: Orientation): Orientation | null {
  if (!fit) return null;
  const other: Orientation = current === 'landscape' ? 'portrait' : 'landscape';
  return fit[other] === 'over' && fit[current] !== 'over' ? current : null;
}

/** 保存の名前の案のラベル → 案の id（古いルームの読み方のため） */
function variantsOf(ctx: Pick<AppContext, 'packs' | 'store'>): { id: string; label: string }[] {
  try {
    // たて向き用のタイトル案を持つ内容包がありうるので、いまの向きの内容から読む
    const vs = packFor(ctx.packs.pack.value, ctx.store.design.value.orientation)?.blocks?.title?.variants;
    return Array.isArray(vs) ? vs.filter((v) => v && typeof v.id === 'string').map((v) => ({ id: v.id, label: String(v.label ?? '') })) : [];
  } catch {
    return [];
  }
}

/**
 * タイトルが決まったか。タイトル・仕上げのパネルも「いまやること」も、これ 1 つで読む（読み方を 1 つにする）。
 * .value で読むので、部品の中や computed の中で呼べば、変わったときに描き直される。
 */
export function isTitleDecided(ctx: Pick<AppContext, 'store' | 'packs'>): boolean {
  try {
    const { store } = ctx;
    const variants = variantsOf(ctx);
    return titleDecidedNow({
      meta: store.meta.value,
      design: store.design.value,
      snapshots: store.snapshots.value ?? [],
      labelToId: (label) => variants.find((v) => v.label === label)?.id ?? null,
    });
  } catch {
    return false;
  }
}

/** 向きが決まったか（isTitleDecided と同じ考え方） */
export function isOrientationDecided(ctx: Pick<AppContext, 'store'>): boolean {
  try {
    const { store } = ctx;
    const meta = store.meta.value;
    const snapshots = store.snapshots.value ?? [];
    return orientationDecidedNow({
      meta,
      votes: store.votes.value?.orientation ?? {},
      members: store.members.value ?? [],
      orientation: store.design.value.orientation,
      snapshots,
      history: store.history.value ?? [],
      since: stepSince(meta, snapshots),
    });
  } catch {
    return false;
  }
}

// ───── スタイルが変わった ─────

/** 同じ値なら同じ文字列（キーの順番に左右されない）。すき間（density）は「はみ出しを自動調整」が変えるので見ない */
function themeKey(t: unknown): string {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort);
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      return Object.fromEntries(
        Object.keys(o)
          .filter((k) => k !== 'density')
          .sort()
          .map((k) => [k, sort(o[k])]),
      );
    }
    return v;
  };
  try {
    return JSON.stringify(sort(t));
  } catch {
    return '';
  }
}

/**
 * このステップになってから、だれかがスタイルを変えた。次のどちらか:
 *  - 履歴に kind 'theme' があり、ステップの始まりより新しい（目じるしが無ければ、時刻を問わない）
 *  - ステップの始まりの自動保存のスタイルと、いまのスタイルがちがう
 *    （履歴は新しい 20 件しか残らないので、そのあと部分ごとの調整などで押し出されても ✓ が外れないように）
 * 反映を「元に戻す」で取り消すと、履歴が消え、スタイルも始まりと同じにもどるので、✓ も外れる（うそにならない）。
 */
export function styleAppliedFrom(history: readonly HistoryEntry[], mark: Snapshot | null, theme: ThemeTokens, sinceAt?: number | null): boolean {
  // 始まりの時刻は、渡されればそれ（meta.missionAt）。無ければ始まりの自動保存の時刻
  const since = sinceAt !== undefined ? sinceAt : mark ? mark.at : null;
  if ((history ?? []).some((h) => h && h.kind === 'theme' && (since === null || h.at >= since))) return true;
  if (!mark) return false;
  const d = parseField(mark, 'design');
  if (!d || !d.theme) return false;
  return themeKey(d.theme) !== themeKey(theme);
}

/**
 * このステップになってから、色・フォント・部分のどれかを替えた記録がある
 * （スタイルの履歴のうち、スタイルをまるごと替えたもの以外: 「色を「…」に変更」「フォントを「…」に変更」・部分ごとの調整）
 */
/** スタイルをまるごと替えた（だけ）でなければ、手直し。部分ごとの調整（どの種類にも当たらない）も手直し */
function isTweak(label: string): boolean {
  const ks = lookHistoryKinds(label);
  return ks.length === 0 || ks.some((k) => k !== 'style');
}

export function lookTweakedFrom(history: readonly HistoryEntry[], since: number | null): boolean {
  return (history ?? []).some((h) => h && h.kind === 'theme' && typeof h.label === 'string' && isTweak(h.label) && (since === null || h.at >= since));
}

// ───── ブロックを動かした・協力者の呼び方 ─────

/** ドラッグでの並べかえ（kind 'layout' で、向きを変えないもの）が、このステップにある */
export function blocksMovedFrom(history: readonly HistoryEntry[], since: number | null): boolean {
  return (history ?? []).some(
    (h) => h && h.kind === 'layout' && !(Array.isArray(h.scope) && h.scope.includes('orientation')) && (since === null || h.at >= since),
  );
}

/** 協力者の呼び方を選んだ: いま「すしの名前」になっている、または、呼び方を変えた履歴がある */
export function namesChosenFrom(history: readonly HistoryEntry[], design: Pick<DesignState, 'flags'>): boolean {
  if (design.flags?.participantNames === 'sushi') return true;
  for (const h of history ?? []) {
    if (!h || h.kind !== 'flag') continue;
    const b = parseField(h, 'before');
    const a = parseField(h, 'after');
    const pb = b?.flags?.participantNames;
    const pa = a?.flags?.participantNames;
    if (pa !== undefined && pb !== pa) return true;
  }
  return false;
}

// ───── 測りもの（プレビュー中は使わない） ─────

interface MetricsCache {
  design: unknown;
  metrics: PosterMetrics;
  /** プレビュー中に見た測りもの（プレビューをやめた直後、まだ測り直されていないあいだ、これを使わない） */
  tryingMetrics: PosterMetrics | null;
  /** プレビューしていたデザインの鍵。反映してデザインがそれと同じになったら、プレビュー中の測りものをそのまま使える（測り直しが来ないことがある） */
  tryingKey?: string;
}

const TRY_KEYS = ['theme', 'titleVariant', 'layout', 'orientation', 'type', 'figure'] as const;
function designKey(d: Record<string, unknown>, patch?: Record<string, unknown>): string {
  try {
    return JSON.stringify(TRY_KEYS.map((k) => (patch && k in patch ? patch[k] : d[k])));
  } catch {
    return '';
  }
}
const metricsCache = new WeakMap<object, MetricsCache>();

/**
 * みんなに見えているポスターの測りもの。ctx.metrics は、プレビュー中はプレビューしているものの値なので、
 * そのあいだは、プレビュー前に測った値（デザインが変わっていなければ）を使う。分からなければ null。
 */
export function sharedMetrics(ctx: Pick<AppContext, 'metrics' | 'trying' | 'store'>): PosterMetrics | null {
  const m = ctx.metrics.value;
  const t = ctx.trying.value;
  const d = ctx.store.design.value;
  const c = metricsCache.get(ctx);
  if (t) {
    const tryingKey = designKey(d as unknown as Record<string, unknown>, t.patch as Record<string, unknown>);
    if (c) {
      c.tryingMetrics = m;
      c.tryingKey = tryingKey;
    } else if (m) metricsCache.set(ctx, { design: null, metrics: m, tryingMetrics: m, tryingKey });
    return c && c.design === d ? c.metrics : null;
  }
  if (!m) return null;
  if (c && c.tryingMetrics === m) {
    // プレビューをやめた直後: 測り直しが届くまで、前の値（同じデザインのとき）だけを使う。
    // 反映して、いまのデザインがプレビューしていたものと同じなら、プレビュー中の測りものがそのまま正しい
    if (c.design === d) return c.metrics;
    if (c.tryingKey && c.tryingKey === designKey(d as unknown as Record<string, unknown>)) {
      metricsCache.set(ctx, { design: d, metrics: m, tryingMetrics: null });
      return m;
    }
    return null;
  }
  metricsCache.set(ctx, { design: d, metrics: m, tryingMetrics: null });
  return m;
}

// ───── 全部まとめる ─────

function isMission(v: unknown): v is MissionId {
  return v === 'lobby' || v === 'daimoku' || v === 'narabe' || v === 'funiki' || v === 'sushi' || v === 'shiage';
}

/** スタイルの候補（♡の対象）: 用意したスタイル + 言葉でリクエストして返ってきたスタイルの案 */
export function styleCandidates(options: Readonly<Record<string, { reqId?: string; at?: number; cards?: readonly { kind?: string; label?: string }[] }>>): LikeCandidate[] {
  const out: LikeCandidate[] = THEMES.map((t) => ({ id: `theme:${t.id}`, label: t.name }));
  const list = Object.entries(options ?? {}).sort((a, b) => (a[1]?.at ?? 0) - (b[1]?.at ?? 0) || (a[0] < b[0] ? -1 : 1));
  for (const [reqId, o] of list) {
    const cards = Array.isArray(o?.cards) ? o.cards : [];
    cards.forEach((c, i) => {
      if (c && c.kind === 'theme') out.push({ id: optionLikeId(reqId, i), label: typeof c.label === 'string' && c.label ? c.label : 'リクエストの案' });
    });
  }
  return out;
}

export function readFacts(ctx: AppContext, local: GuideLocal): GuideFacts {
  const { store } = ctx;
  const meta = store.meta.value;
  const step: MissionId = isMission(meta?.mission) ? meta.mission : 'lobby';
  const uid = store.uid;
  const isHost = store.isHost.value;
  const meRaw = store.me.value;
  const membersRaw = store.members.value ?? [];
  // 同じ uid は 1 人（念のため）
  const members: Member[] = [];
  for (const m of membersRaw) if (m && typeof m.uid === 'string' && !members.some((x) => x.uid === m.uid)) members.push(m);
  const pc = members.filter((m) => m.device === 'pc');
  const pcUids = new Set(pc.map((m) => m.uid));
  const design = store.design.value;
  const snapshots = store.snapshots.value ?? [];
  const history = store.history.value ?? [];
  const votes = store.votes.value ?? ({} as Record<string, Record<string, unknown>>);
  const mark = stepStartSnap(meta, snapshots);
  const since = stepSince(meta, snapshots);

  // 集合
  let packLoaded = false;
  try {
    packLoaded = ctx.packs.source.value !== 'dummy';
  } catch {
    packLoaded = false;
  }
  let linkAvailable = false;
  let copied = false;
  try {
    linkAvailable = hostLinkFor(ctx.link) !== null;
    copied = hostLinkCopied(store.roomId);
  } catch {
    linkAvailable = false;
  }

  // タイトル
  const variants = variantsOf(ctx);
  const titleVotes = votes.title ?? {};
  const seenLocal = local.titlesSeen.value;
  const titlesSeen = [...new Set([...seenLocal, design.titleVariant])].filter((id) => variants.length === 0 || variants.some((v) => v.id === id));
  const myTitle = titleVotes[uid];

  // レイアウト
  const orientVotes = votes.orientation ?? {};
  const myOrient = orientVotes[uid];
  const metrics = sharedMetrics(ctx);
  const overflowY = metrics && metrics.fontsReady && Number.isFinite(metrics.overflowY) ? metrics.overflowY : null;

  // スタイル
  const likesRaw = store.likes.value ?? {};
  const candidates = styleCandidates(store.options.value ?? {});
  const styleIds = new Set(candidates.map((c) => c.id));
  const likes = likesOfMembers(likesRaw, members.map((m) => m.uid));
  const likedPc = new Set<string>();
  for (const [id, us] of Object.entries(likes)) if (styleIds.has(id)) for (const u of us) if (pcUids.has(u)) likedPc.add(u);
  const myStyleLike = Object.entries(likesRaw).some(([id, us]) => styleIds.has(id) && Array.isArray(us) && us.includes(uid));
  const appliedByMe = history.some((h) => h && h.kind === 'theme' && h.by === uid && (since === null || h.at >= since));

  // 仕上げ
  const titleDecided = titleDecidedNow({ meta, design, snapshots, labelToId: (label) => variants.find((v) => v.label === label)?.id ?? null });
  let checksLeft: number | null = null;
  try {
    const rows = evaluateChecks({
      metrics: metrics && metrics.fontsReady ? metrics : null,
      source: ctx.packs.source.value,
      titleDecided,
    });
    // 仕上げのパネルの見出し「あとN件」と同じ関数で数える（ホストは「本番の文章」も数える。メンバーは数えない）
    checksLeft = countChecksLeft(rows, isHost);
  } catch {
    checksLeft = null;
  }

  const placed = Object.keys(design.stickers ?? {}).length + Object.values(design.slots ?? {}).filter((v) => typeof v === 'string' && v).length;

  return {
    step,
    isHost,
    me: meRaw ? { name: meRaw.name, avatarLabel: SUSHI_LABEL[meRaw.avatar] ?? '' } : null,
    pcCount: pc.length,
    othersCount: members.filter((m) => m.uid !== uid).length,
    // 自分のパソコンに出た QR でつないだスマホ（store.companions の owner が自分）。古いつなぎ方（同じ名前のスマホのメンバー）も数える
    phoneJoined: (store.companions?.value ?? []).some((c) => c.owner === uid) || (!!meRaw && members.some((m) => m.uid !== uid && m.device === 'phone' && m.name === meRaw.name)),
    packLoaded,
    packShared: !!store.sealed.value,
    packCanShare: !!ctx.link.key,
    hostLinkAvailable: linkAvailable,
    hostLinkCopied: copied,
    titleVariants: variants.map((v) => v.id),
    titlesSeen,
    titlePreviewed: seenLocal.length > 0,
    myTitleVote: typeof myTitle === 'string' ? myTitle : null,
    titleVotedPc: pc.filter((m) => typeof titleVotes[m.uid] === 'string').length,
    titleDecided,
    myOrientationVote: myOrient === 'landscape' || myOrient === 'portrait' ? myOrient : null,
    orientationVotedPc: pc.filter((m) => orientVotes[m.uid] === 'landscape' || orientVotes[m.uid] === 'portrait').length,
    orientationDecided: orientationDecidedNow({ meta, votes: orientVotes, members, orientation: design.orientation, snapshots, history, since }),
    onlyFits: onlyFitsFrom(local.orientationFit?.value, design.orientation),
    overflowY,
    blocksMoved: blocksMovedFrom(history, since),
    themePreviewed: local.themePreviews.value > 0 || appliedByMe,
    myStyleLike,
    styleLikedPc: likedPc.size,
    styleApplied: styleAppliedFrom(history, mark, design.theme, since),
    topStyles: topLiked(likes, candidates, 3),
    partsOpened: local.partsOpened.value,
    lookTweaked: lookTweakedFrom(history, since),
    themeAsked: (store.requests.value ?? []).some((r) => r && r.by === uid && kindOf(r.target) === 'theme'),
    assetCount: (store.assets.value ?? []).length,
    placedCount: placed,
    namesChosen: namesChosenFrom(history, design),
    distanceUsed: local.distanceUsed.value,
    checksLeft,
    locked: meta?.locked === true,
  };
}
