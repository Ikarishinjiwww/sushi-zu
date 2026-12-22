/**
 * 失敗の種類と、画面に出す一文。
 *
 * 画面に出す文は、です・ます で短く。何が起きたかと、どうすればよいかだけを書く（COMMON の日本語の決まり）。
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
  /** 描き直しても、返ってきた絵が門番を通らなかった（背景が抜けていない・ほとんど何も描かれていない） */
  | 'bad-picture'
  /** 待っているあいだに時間がたちすぎた */
  | 'expired'
  /** 配置の案が、どれも用紙におさまらなかった */
  | 'no-arrange';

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
  auth: 'ホストのAPIキーが正しくないようです。ホストに確認してください',
  permission: 'ホストのAPIキーでは、この機能を使えないようです。ホストに確認してください',
  quota: 'ホストのAPIキーの利用上限に達したようです。ホストに確認してください',
  busy: '混み合っています。少し待ってから、もう一度お試しください',
  network: '接続できませんでした。少し待ってから、もう一度お試しください',
  timeout: '時間がかかりすぎました。もう一度リクエストしてください',
  'refused-art': 'そのイラストは描けませんでした。別の言葉でリクエストしてください',
  'refused-text': 'そのリクエストには対応できませんでした。別の言葉でリクエストしてください',
  'bad-answer': 'うまく案をまとめられませんでした。言葉を変えて、もう一度お試しください',
  'bad-request': 'リクエストを送れませんでした。言葉を変えて、もう一度お試しください',
  'no-asset': '元のイラストが見つかりませんでした。イラストを選び直して、もう一度お試しください',
  stopped: '途中で止まりました。もう一度リクエストしてください',
  'no-picture': 'イラストを描けませんでした。少し待ってから、もう一度お試しください',
  'bad-picture': 'イラストをきれいに描けませんでした。もう一度リクエストしてください',
  expired: '待っている間に時間切れになりました。もう一度リクエストしてください',
  'no-arrange': 'この用紙では、うまく並べられませんでした。言葉を変えて、もう一度お試しください',
} as const satisfies Record<FailureCode, string>;

/** キーを入れ直す前に始めたリクエストが、つながりの問題で失敗したとき（いまのキーの問題ではないので、キーのことは言わない） */
export const STALE_SAY = 'うまくいきませんでした。もう一度リクエストしてください';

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
  auth: 'APIキーが正しくありません',
  permission: 'このキーでは使えません',
  quota: 'このキーの利用上限に達しています',
  network: '接続できません',
  busy: '混み合っています',
  timeout: '接続できません（時間切れ）',
  noModel: 'このキーでは、必要な機能を利用できません',
  noKey: 'APIキーが入力されていません',
  other: '確認できませんでした',
} as const;
