/**
 * 同期の口（SyncAdapter）— 実体は2つ。
 *   LocalAdapter    : BroadcastChannel + localStorage。同じブラウザのタブどうしで同期する（開発・単機モード・テスト用）
 *   FirebaseAdapter : Firebase Realtime Database
 * どちらも同じ意味で動くこと。画面側はこの口だけを使い、Firebase を直接さわらない。
 *
 * パスは部屋の中の相対パス（例: 'design/blocks/toi'）。先頭に / を付けない。
 * 値は JSON にできるものだけ。null を set するのは remove と同じ。
 */

export type Unsubscribe = () => void;
export type SyncStatus = 'connecting' | 'online' | 'offline';

export interface ChildHandlers {
  added?: (key: string, value: unknown) => void;
  changed?: (key: string, value: unknown) => void;
  removed?: (key: string) => void;
}

export interface SyncAdapter {
  /** 部屋につなぐ。roomId は 16 文字以上の英数字 */
  connect(roomId: string): Promise<void>;
  disconnect(): void;

  /** その場所の値を丸ごと置きかえる */
  set(path: string, value: unknown): Promise<void>;
  /** 子を何個かまとめて書く（書かなかった子はそのまま）。キーに / を含めると深い場所を一度に書ける */
  update(path: string, patch: Record<string, unknown>): Promise<void>;
  remove(path: string): Promise<void>;
  /** 時刻順に並ぶ新しいキーを作って書き、キーを返す */
  push(path: string, value: unknown): Promise<string>;
  /** 一度だけ読む */
  get(path: string): Promise<unknown>;

  /** 値が変わるたびに呼ぶ（最初に現在の値で1回呼ぶ。無ければ null） */
  onValue(path: string, cb: (value: unknown) => void): Unsubscribe;
  /** 子の増減・変更を1つずつ受け取る（最初に今ある子を added で流す） */
  onChild(path: string, handlers: ChildHandlers): Unsubscribe;

  /** 切断されたときに、その場所を消すよう予約する（在室・ロックの後始末） */
  removeOnDisconnect(path: string): void;
  /** その予約を取り消す（ロックをほかの人にゆずったあとなど）。実装が無ければ呼ばない */
  cancelRemoveOnDisconnect?(path: string): void;

  /** サーバー時刻（ms）。Local では Date.now() */
  now(): number;

  /** 接続の状態 */
  onStatus(cb: (s: SyncStatus) => void): Unsubscribe;
}

/** Firebase のウェブ用の設定（公開してよい値） */
export interface FirebaseConfig {
  apiKey: string;
  authDomain?: string;
  databaseURL: string;
  projectId: string;
  appId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
}
