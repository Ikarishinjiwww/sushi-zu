/**
 * 失敗の種類と、画面に出す一文。
 *
 * 画面に出す文は、やさしい常体で 1 文。何が起きて、次に何をすればよいかだけを書く。
 * 技術のことば・外のサービスの返事・鍵は、文にも例外の中にも入れない（AiFailure は code しか持たない）。
 */

export type FailureCode =
  /** 鍵がちがう（401） */
  | 'auth'
  /** 鍵に、その型番を使う権利がない・残りが足りない */
  | 'permission'
  | 'quota'
  /** 混んでいる（429 / 529 / 5xx） */
  | 'busy'
  /** つながらない */
  | 'network'
  | 'timeout'
  /** 絵の側が、その絵をことわった */
  | 'refused-art'
  /** 読みとりの側が、ことわった */
  | 'refused-text'
  /** 返事の形がおかしかった */
  | 'bad-answer'
  /** こちらの送り方がおかしかった（400） */
  | 'bad-request'
  /** 引きもどした絵が見つからない */
  | 'no-asset'
  /** 止めた（ページを閉じた・処理役を止めた） */
  | 'stopped'
  /** 絵が 1 枚もかけなかった（理由がまちまち） */
  | 'no-picture'
  /** 待っているあいだに時間がたちすぎた */
  | 'expired';

export class AiFailure extends Error {
  readonly code: FailureCode;
  /** 何回目のやり直しでもよいか（混んでいる・つながらない） */
  readonly retryable: boolean;
  /** 429 のとき、待つ時間（ms） */
  readonly retryAfterMs: number | null;
  constructor(code: FailureCode, opts: { retryable?: boolean; retryAfterMs?: number | null } = {}) {
    // message は code だけ（外の返事の文を入れない。鍵の一部が入っていることがある）
    super(code);
    this.name = 'AiFailure';
    this.code = code;
    this.retryable = opts.retryable ?? false;
    this.retryAfterMs = opts.retryAfterMs ?? null;
  }
}

/** 鍵・認証・つながりの問題（state を error にする） */
export function isConnectionProblem(code: FailureCode): boolean {
  return code === 'auth' || code === 'permission' || code === 'quota' || code === 'network';
}

export const SAY = {
  auth: '進行役の鍵がちがうみたい。進行役に声をかけて',
  permission: '進行役の鍵では、これが使えないみたい。進行役に声をかけて',
  quota: '進行役の鍵の残りが足りないみたい。進行役に声をかけて',
  busy: 'いま混んでいる。少し待ってもう一度',
  network: 'つながらなかった。少し待ってもう一度',
  timeout: '時間がかかりすぎた。もう一度たのんでみて',
  'refused-art': 'その絵はかけなかった。別のことばでたのんでみて',
  'refused-text': 'それはうけられなかった。別のことばでたのんでみて',
  'bad-answer': 'うまく考えがまとまらなかった。ことばを変えてもう一度',
  'bad-request': 'うまくたのめなかった。ことばを変えてもう一度',
  'no-asset': 'もとの絵が見つからなかった。絵をえらび直してもう一度',
  stopped: 'とちゅうで止まった。もう一度たのんでみて',
  'no-picture': '絵がかけなかった。少し待ってもう一度',
  expired: '待つあいだに時間がたった。もう一度たのんでみて',
} as const satisfies Record<FailureCode, string>;

/** 何が来ても、画面に出せる一文にする */
export function friendly(e: unknown): string {
  if (e instanceof AiFailure) return SAY[e.code];
  return SAY['bad-answer'];
}

export function codeOf(e: unknown): FailureCode {
  if (e instanceof AiFailure) return e.code;
  if (isAbort(e)) return 'stopped';
  return 'bad-answer';
}

export function isAbort(e: unknown): boolean {
  return !!e && typeof e === 'object' && (e as { name?: unknown }).name === 'AbortError';
}

/** 自己診断の短い説明 */
export const SELF_TEST_SAY = {
  auth: '鍵がちがう',
  permission: 'この鍵では使えない',
  quota: 'この鍵の残りが足りない',
  network: 'つながらない',
  busy: 'いま混んでいる',
  timeout: 'つながらない（時間切れ）',
  noModel: 'この鍵では、使う型が選べない',
  noKey: '鍵が入っていない',
  other: 'うまく確かめられなかった',
} as const;
