/**
 * 部屋の状態と操作（RoomStore）。画面（src/app, src/editor）と「ことばでたのむ」（src/ai）は、この口だけを使う。
 * 実装は src/store（SyncAdapter の上に作る）。
 *
 * 約束:
 * - 状態は @preact/signals の signal。読むだけ（書くのは下の操作だけ）。
 * - design はいつも正しい形（normalizeDesign を通したもの）。読み手は null や欠けを気にしなくてよい。
 * - 操作はまず手元の状態を変え（すぐ画面に出る）、それから同期する。失敗しても例外を投げず、status で分かるようにする。
 * - canEdit が false のとき、デザインを変える操作は何もしない。
 * - transient: true はドラッグの途中。80ms に 1 回までにまとめて送り、履歴に残さない。
 *   手を離したら transient なしでもう一度呼ぶ（必ず最後の値が残る）。
 * - デザインを変える操作は、変える前と変えたあとを history に残す。undo() でもどせる。
 *   残すもの: applyTheme / applyLook / applyFit / applyPreset / restoreSnapshot / importDesign / importProject / setTitleVariant、
 *   それに、transient でない setLayout / patchTheme / setTypeScale / setFigureMaxScale / setFlag。
 *   同じ人が同じ種類の操作を 10 秒以内に続けたときは、履歴を増やさない（最初の「変える前」を残し、「変えたあと」を最後の値にする）。
 *   絵を置く・外す・場所に入れる/外す は、1 回 1 件（kind 'art'）。置いたものを元に戻すと、そのあと動かしていても外れる。
 *   外したものを元に戻すと、同じ id・場所・大きさ・重なりで戻る。
 *   絵を動かす・大きさ・回転・重なり・色も、transient でない最後の書きこみで 1 件（引きはじめ → 引きおわり）。つかんだだけで手前に出るのは残さない。
 * - undo() は、3 方向でくらべてもどす（HistoryEntry.after の説明を見る）: その操作が変えた欄のうち、いまもその操作のあとの値のままの欄だけをもどす。
 *   その操作のあとで、ほかの人が置いた絵・動かした絵は、もどしても消えない。書くのは、もどす欄（絵は 1 枚ずつ）だけで、design を丸ごと書かない。
 * - 大きくもどす前には、いまの形を自動でのこす（auto の Snapshot）: restoreSnapshot / importDesign / importProject の前、
 *   それに undo() が kind 'restore' の記録をもどす前。同じ形がいちばん新しくのこっていれば増やさない。
 * - つながっていない（status が 'online' でない）あいだは、undo() は何もしない（古い見え方のまま、ほかの人の新しい変更を上書きしないため）。
 */
import type { ReadonlySignal } from '@preact/signals';
import type { AiOptions, AiRequest, AiTarget } from './ai.ts';
import type { AssetData, AssetKind, AssetMeta, CutoutResult } from './assets.ts';
import type { BlockId, ContentPack, ParticipantKey, TitleVariantId } from './content.ts';
import type { SetTextsResult, TextBlocked, TextChange, TextEdits } from './edits.ts';
import type { DesignState, JobId, LayoutNode, LayoutPreset, ParticipantSushi, SlotId, Sticker, ThemeTokens } from './design.ts';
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
} from './room.ts';
import type { FirebaseConfig, SyncAdapter, SyncStatus } from './sync.ts';

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

export interface Profile {
  name: string;
  avatar: SushiAvatar;
  device: 'pc' | 'phone';
  /** つないだスマホとして入るとき、持ち主の uid（自分の uid・形のおかしい値は無視して、ふつうのメンバーとして入る） */
  owner?: string;
}

export type StickerInput = Pick<Sticker, 'assetId' | 'anchor' | 'x' | 'y' | 'w'> & Partial<Pick<Sticker, 'rot' | 'layer'>>;
/** assetId: 絵の差しかえ（同じルームにある素材だけ。場所・大きさ・重なりはそのまま） */
export type StickerPatch = Partial<Pick<Sticker, 'assetId' | 'anchor' | 'x' | 'y' | 'w' | 'rot' | 'layer'>>;

export interface RoomStore {
  readonly roomId: string;
  readonly uid: string;

  // ───── 状態 ─────
  /** 接続 */
  readonly status: ReadonlySignal<SyncStatus>;
  /** loading = 読みこみ中、ready = 使える、missing = その部屋は無い */
  readonly phase: ReadonlySignal<'loading' | 'ready' | 'missing'>;
  readonly meta: ReadonlySignal<RoomMeta | null>;
  readonly isHost: ReadonlySignal<boolean>;
  /** 入室するまでは null */
  readonly me: ReadonlySignal<Member | null>;
  /** 入った順 */
  /** つないだスマホ（owner のある人）の一覧。members には入らない */
  /** だれがどのタブを開いているか（uid → { tab }）。自分も入る。つないだスマホは入らない */
  readonly presence: ReadonlySignal<Record<string, { tab?: MissionId; text?: string }>>;
  readonly companions: ReadonlySignal<Member[]>;
  readonly members: ReadonlySignal<Member[]>;
  /** 自分以外のカーソル（10 秒より古いものは入れない） */
  readonly cursors: ReadonlySignal<Record<string, Cursor>>;
  /** 生きているロック（期限切れは入れない） */
  readonly locks: ReadonlySignal<Record<string, Lock>>;
  readonly design: ReadonlySignal<DesignState>;
  readonly votes: ReadonlySignal<Record<VoteTopic, Record<string, VoteValue>>>;
  /** targetId → いいねした人の uid */
  readonly likes: ReadonlySignal<Record<string, string[]>>;
  /** 新しい順 */
  readonly assets: ReadonlySignal<AssetMeta[]>;
  /** 新しい順（直近 30 件） */
  readonly requests: ReadonlySignal<AiRequest[]>;
  readonly options: ReadonlySignal<Record<string, AiOptions>>;
  readonly artStyle: ReadonlySignal<ArtStyle | null>;
  /** 新しい順 */
  readonly snapshots: ReadonlySignal<Snapshot[]>;
  /** 新しい順 */
  readonly history: ReadonlySignal<HistoryEntry[]>;
  readonly sealed: ReadonlySignal<SealedPack | null>;
  /** 文の直し（封を開いたもの。鍵の無い人・開けないものは入らない）。重ねるのは src/content の mergeTextEdits */
  readonly textEdits: ReadonlySignal<TextEdits>;
  /** 部屋にある直しの件数（鍵の無い人でも分かる） */
  readonly textEditsCount: ReadonlySignal<number>;
  /** 文を変えられない理由。null = 変えられる */
  readonly textBlocked: ReadonlySignal<TextBlocked>;
  /** 「自分たちの案」（'jibun'）があるか。無いあいだは、投票・決定・選択の相手にならない */
  readonly hasOwnTitle: ReadonlySignal<boolean>;
  /** デザインを変えてよいか（部屋に鍵がかかっていて、ホストでなければ false。入室前も false） */
  readonly canEdit: ReadonlySignal<boolean>;
  /** ホストが「ことばのたのみごと」を受けつけているか */
  readonly helperAlive: ReadonlySignal<boolean>;
  /** 書きこみに失敗したときの短い説明（無ければ null）。画面の片すみに出すためのもの */
  readonly lastError: ReadonlySignal<string | null>;
  /** いま undo() できるか: つながっていて、変えてよくて、履歴が 1 件以上ある */
  readonly canUndo: ReadonlySignal<boolean>;
  /**
   * undo() が戻すもの = **自分の**いちばん新しい変更（ほかの人の変更は戻さない）。
   * もう元の形になっている・ほかの人が消した、など、戻すものが残っていない変更は飛ばす。無ければ null。
   * 画面の文（「元に戻す：…」「元に戻しました（…）」）は、history の先頭ではなく、これで作る
   */
  readonly undoTarget: ReadonlySignal<HistoryEntry | null>;
  /**
   * 元に戻せない理由（このとき canUndo は false、undo() は何もしないで false）。戻せるときは null。
   *   'nothing'       自分の変更が無い
   *   'host-decision' 戻すと、ホストが決めたタイトル・用紙の向きが変わってしまう（ホストだけが戻せる）
   *   'overwritten'   自分のあとに、ほかの人が同じ所を変えた。だれかは undoBlockedBy
   */
  readonly undoBlocked: ReadonlySignal<'nothing' | 'host-decision' | 'overwritten' | null>;
  /** 'overwritten' のときの、変えた人（退室していて名前が分からなければ name は null）と、その履歴の文。ほかのときは null */
  readonly undoBlockedBy: ReadonlySignal<{ uid: string; name: string | null; label: string } | null>;
  /**
   * サーバーにまだ届いていない書きこみの数（0 なら、ぜんぶ届いた）。
   * 回線が切れているあいだは 0 にならない。スマホの「おくっています → とどいた」と、閉じる前の注意に使う。
   */
  readonly pending: ReadonlySignal<number>;
  /** サーバーの時刻（ms） */
  now(): number;

  // ───── 入退室 ─────
  join(profile: Profile): Promise<void>;
  updateProfile(patch: Partial<Profile>): void;
  /** 部屋から抜ける（在室・カーソル・ロックを消す） */
  leave(): void;
  /** 購読をすべて止める（画面を閉じるとき） */
  destroy(): void;

  /**
   * 進行役を引きつぐ（進行役用のリンクで開いた人が呼ぶ）。合いことばが合えば、自分が進行役になって true。
   * 手順は rules/PROTOCOL.md の 3 章のとおり。合わない・合いことばの無い部屋・つながっていない → 何も変えずに false。
   * 合わないのは「失敗」ではないので、status・lastError は動かさない。
   * 答えが出るまでのあいだ、isHost を true にしない（合わなかったときに、進行役だけの処理が一瞬でも動かないように）。
   */
  claimHost(hostKey: string): Promise<boolean>;

  // ───── 進行（ホストだけ。ホストでなければ何もしない） ─────
  /** ミッションを変える。minutes を省くと MISSIONS の標準の長さ。0 なら時間を計らない。前のミッションの終わりに自動保存する */
  /** opts.call: 「全員をこのタブに呼ぶ」。同じタブでも missionAt を新しくする（2 回目の呼びかけも届く）。タイマーのときは渡さない */
  setMission(id: MissionId, minutes?: number, opts?: { call?: boolean }): Promise<void>;
  /** 残り時間をのばす・ちぢめる */
  addMinutes(n: number): void;
  setLocked(locked: boolean): void;
  /**
   * 「決定」を記録する（meta.decided）。デザインは変えない（先に setTitleVariant / applyPreset で当ててから呼ぶ）。
   * value が null なら、その欄の決定を取り消す。ホストでなければ何もしない。
   */
  decide(topic: 'title', value: TitleVariantId | null): void;
  decide(topic: 'orientation', value: 'landscape' | 'portrait' | null): void;

  // ───── 投票・いいね ─────
  /** null で取り消す */
  vote(topic: VoteTopic, value: VoteValue | null): void;
  /** ホストだけ */
  clearVotes(topic: VoteTopic): void;
  toggleLike(targetId: string): void;

  // ───── デザイン ─────
  setTitleVariant(id: TitleVariantId): void;
  /**
   * たて・よこ、ならべ方、（あれば）文字と図の大きさをまとめて変える（履歴 1 件。元に戻す 1 回で、ぜんぶと用紙に置いた絵の場所が戻る）。
   * opts.density（0.9〜1.1）を渡すと、同じ書きこみで余白も変える（向きの決定を、自動調整の答えごと 1 回で当てるため）。
   * 範囲の外・数でない値は無視する。渡さなければ今までと同じ書きこみ。
   */
  applyPreset(preset: LayoutPreset, opts?: { density?: number }): void;
  /** label: 履歴の文（「「問い」と「考察」を入れ替え」など）。無ければ「ブロックを移動」 */
  setLayout(layout: LayoutNode, opts?: { transient?: boolean; label?: string }): void;
  setTypeScale(scale: number): void;
  /**
   * 配置の案を当てる: ならべ方・ブロックごとの文字の倍率・文字の大きさ・図の大きさを、ひとまとめに変える。
   * 履歴は 1 件「配置を「◯◯」に変更」（kind は setLayout と同じ 'layout'）。元に戻す 1 回で、ぜんぶ（と、ブロックに付いた絵の場所）が戻る。
   * 無い欄は変えない。blockScale は入れかえ（{} なら全部ふつうに戻す）。値は normalizeDesign の範囲に収める。
   */
  applyArrangement(a: { layout?: LayoutNode; blockScale?: Partial<Record<BlockId, number>>; typeScale?: number; figureMaxScale?: number }, label?: string): void;
  setFigureMaxScale(scale: number): void;
  /**
   * ブロックごとの文字の倍率（BLOCK_SCALE の範囲・5% きざみに丸める。1 は「ふつう」= 消す。kekka は持たない）。
   * 履歴 1 件「「方法」の大きさを変更」（kind 'size'）。同じ人が同じブロックを 10 秒以内に続けて変えたら 1 件にまとめる。
   * transient: 引いているあいだ（手元はすぐ変わり、ほかの人へは間引いて送る。履歴は書かない）。最後に transient なしで呼ぶ。
   * label: 履歴に出すブロックの名前（内容包の見出しなど）。無ければ決まった名前
   */
  setBlockScale(id: BlockId, scale: number, opts?: { transient?: boolean; label?: string }): void;
  /**
   * 「やること」の印を付ける（まだ付いていなければ、自分の uid で。履歴にもお知らせにも出さない）。
   * いまは、どの画面も使っていない（「やること」のタブをやめた）。店が自分で付けることもしない
   */
  markJob(job: JobId): void;
  /** 自分の「いまのタブ」を全員に知らせる（members/<uid>/tab。切断で消える。300ms より細かくは書かない） */
  /** text = いま文を直している所（'toi' などのブロック id か 'title/ketsuron'。閉じたら null）。渡さなかった欄はそのまま */
  setPresence(p: { tab?: MissionId; text?: string | null }): void;
  setFlag<K extends keyof DesignState['flags']>(key: K, value: DesignState['flags'][K]): void;
  /** テーマを丸ごと変える。label は履歴に出す名前（省くと theme.name） */
  applyTheme(theme: ThemeTokens, label?: string): void;
  /**
   * 見た目の案を当てる: テーマと、（あれば）文字・図の大きさを、ひとまとめに変える。履歴は 1 件。
   * what は、履歴とお知らせの言い方を決める（省くと 'style'）:
   * 'style' = 「スタイルを「◯◯」に変更」、'color' = 「色を「◯◯」に変更」、'font' = 「フォントを「◯◯」に変更」。
   * 色だけ・フォントだけを替えたとき（src/presets/colorways.ts・typesets.ts）に、スタイルを替えたと言わないため。
   */
  applyLook(look: { theme: ThemeTokens; typeScale?: number; figureMaxScale?: number }, label?: string, what?: 'style' | 'color' | 'font'): void;
  /**
   * 紙におさめる: 文字の大きさ・すき間（theme.density）・図の大きさを、ひとまとめに変える。履歴は 1 件で、説明は「紙におさめた」（kind は 'size'）。
   * 省いた欄は変えない。値は normalizeDesign / sanitizeTheme の範囲に収める。すき間を変えても、ふんいきの id は変えない（'custom' にしない。見た目の案ではなく、おさめるための目もりだから）。
   */
  applyFit(fit: { typeScale?: number; density?: number; figureMaxScale?: number }): void;
  /** テーマの一部だけ変える（つまみ）。sanitizeTheme を通し、id を 'custom' にする */
  patchTheme(patch: DeepPartial<ThemeTokens>, opts?: { transient?: boolean }): void;
  /**
   * 協力者の呼び名（すし）を替える。履歴 1 件「協力者Aさんの呼び名を「サーモン」に変更」。
   * ほかの協力者が使っているもの（初めの値も含む）・8 種類でないもの・編集できないときは、何もしないで false。もうその名前なら true。
   * pack: いまの内容包。初めの値が まぐろ・えび・たまご でない内容包でも、重なりを正しく見るために渡す
   */
  setParticipantSushi(key: ParticipantKey, kind: ParticipantSushi, pack?: Pick<ContentPack, 'participants'> | null): boolean;
  /** place: 履歴の文に出す場所の名前（「図の「自分」」など。無ければ決まった名前） */
  setSlot(slot: SlotId, assetId: string | null, opts?: { place?: string }): void;
  /** 置いたステッカーの id を返す。上限をこえたら null */
  addSticker(input: StickerInput): string | null;
  updateSticker(id: string, patch: StickerPatch, opts?: { transient?: boolean }): void;
  removeSticker(id: string): void;
  /**
   * undo() が戻すものが、「自分がこの絵を置いた・外した」ものか（= 自分の最後の変更が、その絵か）。
   * お知らせの〔元に戻す〕は、これが true なら undo() を使う（履歴の〔元に戻す〕と同じ 1 回になり、二重に戻らない）
   */
  newestIsSticker(id: string): boolean;
  /** いちばん手前に出す。record: 〔前面へ〕を押したとき（履歴に 1 件）。つかんだついでのときは渡さない */
  raiseSticker(id: string, opts?: { record?: boolean }): void;

  // ───── ロック・カーソル ─────
  /**
   * 取れたら true（このタブがすでに持っていても true）。ほかの人が持っていたら false。
   * 同じ人の別のタブ（uid が同じ）が持っているときも false（2 つのタブで同じ絵を同時につかまない）。
   */
  lock(id: string): boolean;
  unlock(id: string): void;
  /** ほかの人（か、同じ人の別のタブ）が持っていればその uid。空いているか、このタブのものなら null */
  lockOwner(id: string): string | null;
  /** ポスター座標。中で間引く（1 秒に 12 回まで） */
  moveCursor(x: number, y: number): void;
  hideCursor(): void;

  // ───── 素材 ─────
  /** 素材だなに入れる。入れた素材の id を返す。上限をこえたら例外（message は日本語） */
  addAsset(info: { kind: AssetKind; label: string; mock: boolean; reqId?: string; lineArt?: boolean }, images: CutoutResult): Promise<string>;
  renameAsset(id: string, label: string): void;
  /** 素材を消す。それを使っている場所（slots）とステッカーも外す */
  removeAsset(id: string): void;
  /** 画面用の画像（data URL）。読めるまでは小さい見本を返す。知らない id なら null。同じ id には同じ signal を返す */
  assetSrc(id: string): ReadonlySignal<string | null>;
  /** 印刷用の画像（data URL）。無ければ画面用を返す */
  loadOrig(id: string): Promise<string | null>;

  // ───── ことばでたのむ ─────
  /** たのみごとを出す。id を返す。text が空なら「おまかせ」 */
  request(text: string, target: AiTarget, opts?: Pick<AiRequest, 'follow' | 'about'>): string;
  /** 絵のふんいきを決める・外す（だれでも。最初に絵を使った人の画面が呼ぶ） */
  /**
   * だれが・いつ・どの画風に変えたか（label が null = 「おまかせ」に戻した）。ほかの人へのお知らせのため。まだだれも変えていなければ null
   */
  readonly artStyleChange: ReadonlySignal<{ by: string; at: number; label: string | null } | null>;
  setArtStyle(style: { label: string; promptEn: string; anchorAssetId?: string; sampleId?: string } | null): void;
  // ここから下はホストの処理役（src/ai）だけが使う
  updateRequest(id: string, patch: Partial<Pick<AiRequest, 'status' | 'note' | 'error'>>): void;
  publishOptions(options: AiOptions): void;
  /** 受けつけ中の印を書く（alive = false で消す）。10 秒ごとに呼ぶ */
  beatHelper(alive: boolean): void;

  // ───── 保存・もどす ─────
  saveSnapshot(name: string, auto?: boolean): string;
  /** のこした形にもどす。その前に、いまの形を自動でのこす（「もどす前の形」） */
  restoreSnapshot(id: string): boolean;
  /**
   * その保存に戻すと、ホストの決定と食いちがうもの（タイトルの案・用紙の向き）。空なら、だれでも戻せる。
   * 空でないときは、ホストだけが戻せる（ホストが戻すと、食いちがう決定の印も外れる）。メンバーの restoreSnapshot は何もしないで false
   */
  restoreConflicts(id: string): ('title' | 'orientation')[];
  removeSnapshot(id: string): void;
  /**
   * 自分のいちばん新しい変更（undoTarget）を戻し、その履歴を消す。そのあとにほかの人が変えた所には、さわらない。
   * 戻せなければ（undoBlocked）何もしないで false。id を渡すと、undoTarget がその履歴のときだけ戻す（お知らせの〔元に戻す〕のため）
   */
  undo(id?: string): boolean;
  /**
   * 文を変える（1 回 = 履歴 1 件。中身は履歴に出ない）。pack は**もとの**内容包（直しを重ねる前）。
   * value が null・もとの文と同じ = もとの文に戻す。path 'title/jibun' は自分たちの案（null = 削除。投票も消える）
   */
  setTexts(changes: TextChange[], pack: ContentPack): Promise<SetTextsResult>;
  /** もとの内容包（ファイル）が、はじめから「自分たちの案」を持っているか。持っていれば、投票・決定の相手になる */
  setPackHasOwnTitle(has: boolean): void;
  /**
   * 書き出したファイルから読みこむ（normalizeDesign を通す）。使っている素材が部屋に無ければ、その場所とステッカーは外す。
   * その前に、いまの形を自動でのこす（「読みこむ前の形」）
   */
  importDesign(design: unknown): boolean;
  /** いまのデザインを書き出す用の形にする（絵は入らない。絵ごとのこすのは exportProject） */
  exportDesign(): { v: 1; app: 'sushi-studio'; at: number; design: DesignState };
  /**
   * 作品をまるごと書き出す用の形にする: いまのデザイン、絵のふんいき、部屋にある素材ぜんぶ（一覧・画面用・印刷用）。
   * 印刷用の画像まで読むので時間がかかる。onProgress は素材 1 つごと。読めなかった大きさは null で入る。
   * 内容包（文字）は入らない。
   */
  exportProject(onProgress?: (done: number, total: number) => void): Promise<ProjectFile>;
  /**
   * まるごとのファイルから読みこむ。部屋に無い素材を、同じ id で入れ直し（addAsset と同じ検査を通す）、
   * 届いたのを待ってから、デザインを importDesign と同じように当てる。
   * デザインだけの古いファイル（exportDesign の形）も受けつける（assets は 0）。
   * assets = 入れ直した素材の数、skipped = 検査を通らなかった・上限をこえた素材の数。
   * 変えてはいけない・つながっていない・形がおかしい・絵を入れきれなかった → ok: false と理由（日本語）。例外は出さない。
   */
  importProject(
    file: unknown,
    onProgress?: (done: number, total: number) => void,
  ): Promise<{ ok: true; assets: number; skipped: number } | { ok: false; reason: string }>;

  // ───── 内容包を配る（暗号化したものだけ。ホストだけ） ─────
  setSealed(pack: SealedPack | null): void;
}

/** 作品をまるごと書き出したファイルの形（デザイン + 絵。文字は入らない） */
export interface ProjectFile {
  v: 1;
  app: 'sushi-studio';
  kind: 'project';
  at: number;
  design: DesignState;
  artStyle: ArtStyle | null;
  /** 部屋にあった素材ぜんぶ（ポスターに置いていないものも）。読めなかった大きさは null */
  assets: { meta: AssetMeta; screen: AssetData | null; orig: AssetData | null }[];
}

export interface OpenRoomOptions {
  adapter: SyncAdapter;
  roomId: string;
  uid: string;
  /** 部屋を作る人だけ渡す。部屋がまだ無ければ、これで作ってホストになる。hostKey があれば、合いことばとして 1 回だけ書く */
  create?: { design: DesignState; hostKey?: string };
  /** 文の直しの封の鍵（招待リンクの k=）。無ければ、直しを読めない・書けない */
  textKey?: string | null;
}

/** src/store が実装して export する関数の形 */
export type OpenRoom = (opts: OpenRoomOptions) => RoomStore;

// ───── 招待リンク ─────

/**
 * リンクの # より後ろ（サーバーには送られない）:
 *   r=<roomId>            部屋
 *   f=<base64url>         Firebase の設定（JSON の [apiKey, databaseURL, projectId] を base64url にしたもの）。無ければ単機モード
 *   k=<base64url 32byte>  内容包を配るときの鍵（配らなければ無い）
 *   m=cam                 スマホで絵を撮る画面から始める（任意）
 *   h=<英数字 32 文字>     進行役の合いことば（進行役用のリンクにだけ入る。メンバーに配るリンクには入れない）
 */
export interface RoomLink {
  roomId: string;
  firebase: FirebaseConfig | null;
  key: string | null;
  mode: 'cam' | null;
  /** 進行役の合いことば。無ければ省く */
  host?: string | null;
  /**
   * mode が 'cam' のときだけ: つなぐ相手（QR を出したパソコンの人）。o=<uid>&on=<名前>&oa=<アイコン>。
   * 3 つがそろって形が正しいときだけ入る（どれかおかしければ null = ふつうの招待として読む）
   */
  owner?: { uid: string; name: string; avatar: SushiAvatar } | null;
}

// ───── 内容包の置き場（その端末の中だけ） ─────

export type PackSource = 'dummy' | 'file' | 'shared';

export interface PackStore {
  /** いま使っている内容包（最初はダミー） */
  readonly pack: ReadonlySignal<ContentPack>;
  readonly source: ReadonlySignal<PackSource>;
  /** 見本（ダミー）の内容包。いま使っているものは変えない。読めなければ null */
  sample(): Promise<ContentPack | null>;
  /** ダミーを読みこむ（./packs/dummy.json）。この端末に保存した本物があれば、それを使う */
  init(): Promise<void>;
  /** ファイルから読みこんで、この端末に保存する。形がおかしければ ok: false と理由（日本語） */
  loadFile(file: Blob): Promise<{ ok: true } | { ok: false; reason: string }>;
  /** 配られた内容包を使う（保存はしない） */
  useShared(pack: ContentPack): void;
  /** この端末に保存した本物を消して、ダミーにもどす */
  forget(): Promise<void>;
}
