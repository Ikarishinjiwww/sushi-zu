/**
 * 部屋のデータの形（Realtime Database の rooms/{roomId}/ の下）。
 *
 * ここに入るのはデザインと進行だけ。内容包（文字）は平文では入れない。
 * 絵（素材）は入る。大きさの段階は assets.ts を見る。
 *
 * rooms/{roomId}/
 *   meta                       RoomMeta
 *   members/{uid}              Member            切断で消える
 *   cursors/{uid}              Cursor            切断で消える
 *   locks/{id}                 Lock              切断で消える（id = 'layout' / 'theme' / ステッカーの id）
 *   design/                    DesignState を次の形で持つ
 *     orientation, titleVariant, type, figure, flags, slots   … そのまま
 *     layout                   文字列（LayoutNode を JSON.stringify したもの。丸ごと置きかえる）
 *     theme                    ThemeTokens（丸ごと置きかえる）
 *     stickers/{id}            Sticker（1 枚ずつ）
 *     edits/{鍵}               SealedEdit        文の直し（招待リンクの鍵で封をしたもの。src/contracts/edits.ts）
 *   votes/{topic}/{uid}        VoteValue         題目・たてよこの投票
 *   likes/{targetId}/{uid}     true              テーマ・絵への「いいね」
 *   assets/{assetId}           AssetMeta         絵の一覧（小さい見本つき）
 *   assetData/{assetId}        AssetData         画面用の画像（使うときに読む）
 *   assetOrig/{assetId}        AssetData         印刷用の画像（書き出すときだけ読む）
 *   requests/{reqId}           AiRequest         ことばのたのみごと（ホストが読む）
 *   options/{reqId}            AiOptions         返ってきた案
 *   artStyle                   ArtStyle          絵のふんいき（そろえるため）
 *   snapshots/{snapId}         Snapshot          保存したデザイン
 *   history/{histId}           HistoryEntry      大きく変えた記録（もどすため。新しい 20 件だけ残す）
 *   sealed                     SealedPack        暗号化した内容包（ホストが「みんなに配る」を選んだときだけ）
 *   secret/hostKey             文字列            進行役の合いことば。部屋を作るときに 1 回だけ書く（新しい決まりでは、だれも読めない）
 *   secret/claim               文字列            進行役を引きつぐあいだだけ書く合いことば（すぐ消す）
 *
 * 進行役の引きつぎ（進行役のブラウザがなくなっても、進行役用のリンクがあれば続けられる）:
 *   進行役用のリンクは、合いことば（h=）を持つ。引きつぐ人は
 *     1. secret/claim に合いことばを書く
 *     2. meta/hostUid を自分の uid にし、同じ書きこみで secret/claim を消す
 *   新しい決まり（docs/firebase-rules.json）では、2 は claim と hostKey が同じときだけ通る。
 *   古い決まりでは secret/hostKey が読めるので、手元でくらべて、ちがえば何も書かない。
 *   くわしい手順と、エミュレーターで 1 つずつ確かめた結果は rules/PROTOCOL.md（実装はこれに従う）。
 *   合いことばは、部屋を作る書きこみ（meta を作るのと同じ update）で 1 回だけ書く。あとからは足せない。
 *
 * 注意: rooms/{roomId} の根を丸ごと読まない（画像まで全部落ちてくる）。必ず上の枝ごとに読む。
 */
import type { DesignState } from './design.ts';
import type { TitleVariantId } from './content.ts';
import type { SealedEdit } from './edits.ts';

/** すしの種類（アバターとカーソル）。部屋の中で重ならないように選ぶ */
export const SUSHI_AVATARS = ['maguro', 'ebi', 'tamago', 'ikura', 'kappa', 'salmon', 'ika', 'anago'] as const;
/** ホストだけのアバター（ネタの無い、白いシャリだけのすし）。メンバーが選ぶ 8 つの列（SUSHI_AVATARS）には入れない */
export const HOST_AVATAR = 'shari' as const;
export type SushiAvatar = (typeof SUSHI_AVATARS)[number] | typeof HOST_AVATAR;

export const SUSHI_LABEL: Record<SushiAvatar, string> = {
  maguro: 'まぐろ',
  ebi: 'えび',
  tamago: 'たまご',
  ikura: 'いくら',
  kappa: 'かっぱ巻き',
  salmon: 'サーモン',
  ika: 'いか',
  anago: 'あなご',
  shari: 'シャリ',
};

export type MissionId = 'lobby' | 'daimoku' | 'narabe' | 'funiki' | 'sushi' | 'shiage';

export const MISSIONS: { id: MissionId; name: string; minutes: number; goal: string }[] = [
  { id: 'lobby', name: '集合', minutes: 2, goal: 'メンバーがそろうのを待ちます' },
  { id: 'daimoku', name: 'タイトル', minutes: 4, goal: 'ポスターのタイトルを、3つの案から選びます' },
  { id: 'narabe', name: 'レイアウト', minutes: 8, goal: '用紙の向きと、ブロックの並びを決めます' },
  { id: 'funiki', name: 'スタイル', minutes: 10, goal: '色やフォントなど、全体のスタイルを決めます' },
  { id: 'sushi', name: 'イラスト', minutes: 10, goal: 'イラストを用意して、ポスターに置きます' },
  { id: 'shiage', name: '仕上げ', minutes: 5, goal: '離れて見て確認し、保存します' },
];

export interface RoomMeta {
  v: 1;
  createdAt: number;
  /** 部屋を作った人の uid（ホスト） */
  hostUid: string;
  mission: MissionId;
  /** そのミッションの終わりの時刻（ms）。計っていなければ 0 */
  missionEndsAt: number;
  /** ホストが「ことばのたのみごと」を受けつけている印。ホストが 10 秒ごとに書く時刻。30 秒より古ければ受けつけていない */
  helperAliveAt: number;
  /** しあげで鍵をかけたら true（ホスト以外は変えられない） */
  locked: boolean;
  /**
   * いまのステップが始まった時刻（サーバーの時刻、ms）。setMission が、mission と同じ書きこみで書く。
   * 12/22 より前に作った部屋には無い（無ければ 0 として扱い、「このステップになってから」は履歴などから推し量る）。
   */
  missionAt?: number;
  /**
   * ホストが「決定」を押して決めたもの。無い欄は、まだ決めていない。
   * 「決まった」と見なすのは、ここの値が、いまのデザインの値と同じあいだだけ（あとから元に戻したら、決まっていないに戻る）。
   * 保存の名前（「題目「…」」）から読むやり方は、名前が 12 字で切れると読めなくなるので、やめる（古い部屋のためにだけ残す）。
   */
  decided?: { title?: TitleVariantId; orientation?: 'landscape' | 'portrait' };
}

export interface Member {
  uid: string;
  /** 呼び名（8字以内。本名でなくてよい） */
  name: string;
  avatar: SushiAvatar;
  /** 'pc' か 'phone'（画面の幅で決める） */
  device: 'pc' | 'phone';
  joinedAt: number;
  /**
   * つないだスマホ（その人のカメラ）のときだけ: 持ち主（パソコンのほう）の uid。
   * 自分のパソコンに出た QR で開いたスマホは、別のメンバーにならず、持ち主のカメラになる。
   * こういう人は store.members に入れない（人数・投票・♡ に数えない）。store.companions に入る。
   */
  owner?: string;
  /** いま開いているタブ（自分の画面だけのもの。だれがどこにいるかを見せる。切断でメンバーの記録ごと消える） */
  tab?: MissionId;
  /** いま文を直している所（'toi' などのブロック id か 'title/ketsuron'。中身の文字は入れない） */
  text?: string;
}

export interface Cursor {
  /** ポスター座標 */
  x: number;
  y: number;
  at: number;
}

export interface Lock {
  uid: string;
  at: number;
}
/** これより古いロックは無いものとして扱う（持ち主が落ちたときの保険） */
export const LOCK_TTL_MS = 15_000;

export type VoteTopic = 'title' | 'orientation';
/** votes/title/{uid} = TitleVariantId, votes/orientation/{uid} = 'landscape' | 'portrait' */
export type VoteValue = TitleVariantId | 'landscape' | 'portrait';

export interface Snapshot {
  id: string;
  /** 名前（12字以内） */
  name: string;
  by: string;
  at: number;
  /** 自動で保存したものは true（ミッションの終わり・大きく変える前） */
  auto?: boolean;
  /** design（layout は文字列のまま）を JSON.stringify したもの */
  design: string;
}

export interface HistoryEntry {
  id: string;
  /** art = 絵を置く・外す・場所に入れる/外す（1 回 1 件。続けてもまとめない） */
  kind: 'theme' | 'layout' | 'restore' | 'title' | 'size' | 'flag' | 'art' | 'text';
  /** 表示用の短い説明（「ふんいきを のれん に変えた」など） */
  label: string;
  by: string;
  at: number;
  /** 変える前のデザイン（JSON.stringify したもの）。これに戻せる */
  before: string;
  /**
   * もどすときに書きもどす欄（DesignState のキー）。その操作が変えた欄だけをもどし、
   * あとからほかの人が置いた絵などは消さない。無ければ kind から決める。
   */
  scope?: string[];
  /**
   * 変えたあとの、scope の欄だけの値（部屋に入っている形のまま JSON.stringify したもの。layout は文字列のまま）。
   * もどすとき、**いまの値がこれと同じ欄だけ** を before にもどす。絵（stickers）と場所（slots）は 1 つずつくらべる:
   *   いまの値が after と同じ（どちらにも無い、も同じ）→ before の値にする（before に無ければ消す）
   *   ちがう（その操作のあとで、だれかが置いた・動かした・消した）→ いまのまま残す
   * 続けた操作をまとめたとき（同じ人・同じ種類・10 秒以内）は、最後の値に書きかえる。
   * 無い記録（古い形）は、ふつうの欄だけをもどし、絵と場所にはさわらない。
   */
  after?: string;
  /**
   * 文の直し（kind 'text'）: 直しの鍵ごとの、変える前（封をしたまま。null = 無かった）と、変えたあとの封の iv（null = 消した）。
   * 中身の文字は、ここにも label にも入らない
   */
  texts?: Record<string, { b: SealedEdit | null; a: string | null }>;
}
export const HISTORY_KEEP = 40;

/** 絵のふんいき。最初に選ばれた絵のふんいきを部屋のふんいきにして、あとの絵をそろえる */
export interface ArtStyle {
  /** 日本語の短い名前（「太い線の絵」など） */
  label: string;
  /** 絵を描く側へ渡す説明（英語） */
  promptEn: string;
  /** このふんいきを決めた絵（あとの絵を、これにそろえて描く）。消されていたら無いものとして扱う */
  anchorAssetId?: string;
  /**
   * タッチの棚から選んだときの、見本の id（src/ai/prompts.ts の ART_REPERTOIRE の id。英小文字と数字、24 字以内）。
   * anchorAssetId が無い（または消された）あいだは、この見本（public/art-styles/ref/<id>.webp）にそろえて描く。
   */
  sampleId?: string;
  /** 変えた人の uid */
  by?: string;
  at: number;
}

/** 暗号化した内容包。鍵は招待リンクの # より後ろにだけある（サーバーには送られない） */
export interface SealedPack {
  v: 1;
  /** AES-GCM の iv（base64url） */
  iv: string;
  /** 暗号文（base64url） */
  data: string;
  at: number;
}

/** 部屋の中のパス。文字列の組み立てをここに集める */
export const P = {
  meta: 'meta',
  members: 'members',
  member: (uid: string) => `members/${uid}`,
  cursors: 'cursors',
  cursor: (uid: string) => `cursors/${uid}`,
  locks: 'locks',
  lock: (id: string) => `locks/${id}`,
  design: 'design',
  layout: 'design/layout',
  theme: 'design/theme',
  flags: 'design/flags',
  slots: 'design/slots',
  stickers: 'design/stickers',
  sticker: (id: string) => `design/stickers/${id}`,
  /** 文の直し（封をしたもの。鍵は path の / を | にしたもの）。design の下に置く理由は contracts/edits.ts */
  edits: 'design/edits',
  edit: (key: string) => `design/edits/${key}`,
  votes: 'votes',
  vote: (topic: VoteTopic, uid: string) => `votes/${topic}/${uid}`,
  likes: 'likes',
  like: (targetId: string, uid: string) => `likes/${targetId}/${uid}`,
  assets: 'assets',
  asset: (id: string) => `assets/${id}`,
  assetData: (id: string) => `assetData/${id}`,
  assetOrig: (id: string) => `assetOrig/${id}`,
  requests: 'requests',
  request: (id: string) => `requests/${id}`,
  options: 'options',
  option: (id: string) => `options/${id}`,
  artStyle: 'artStyle',
  snapshots: 'snapshots',
  snapshot: (id: string) => `snapshots/${id}`,
  history: 'history',
  sealed: 'sealed',
  hostKey: 'secret/hostKey',
  hostClaim: 'secret/claim',
} as const;

/** 進行役の合いことばの長さ（英数字） */
export const HOST_KEY_LEN = 32;

/** 部屋の ID: 20 文字の英小文字と数字 */
export function newRoomId(): string {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

export function isRoomId(s: unknown): s is string {
  return typeof s === 'string' && /^[a-z0-9]{16,40}$/.test(s);
}

/** 型のためだけの再輸出（DesignState を部屋の文脈で使う側のため） */
export type { DesignState };
