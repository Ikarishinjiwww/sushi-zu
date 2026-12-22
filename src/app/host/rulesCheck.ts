/**
 * 部屋のまもりを確かめる（進行役の道具。Firebase のときだけ）。
 *
 * rules/selftest-core.mjs の checkRoomRules を、押したときだけ読みこんで走らせる（rules/** は書きかえない。型はここに小さく書く）。
 * 使い捨ての部屋（id は zz で始まる）を 1 つ作って、決まりが新しいか古いか・道具に要る書きこみが通るかを見る。
 * 結果は、やさしいことばにする（rulesVerdict）。
 */
import type { FirebaseConfig } from '../../contracts/sync.ts';

export interface RulesReport {
  ruleSet: 'new' | 'old' | 'unknown' | 'unreachable';
  essentialsOk: boolean;
  protectedOk: boolean;
  roomId?: string;
  checks: { name: string; ok: boolean; detail?: string }[];
}

export type CheckRoomRules = (databaseURL: string, prefix: string, opts: { apiKey?: string; projectId?: string }) => Promise<RulesReport>;

/** 試す部屋の頭（使い捨ての部屋だと分かるように zz で始める） */
export const CHECK_PREFIX = 'zzcheck';

/** checkRoomRules を読みこむ（押したときだけ）。読めなければ null */
export async function loadCheckRoomRules(): Promise<CheckRoomRules | null> {
  try {
    const mods = import.meta.glob('../../../rules/selftest-core.mjs');
    const load = Object.values(mods)[0];
    if (!load) return null;
    const m = (await load()) as { checkRoomRules?: CheckRoomRules };
    return typeof m.checkRoomRules === 'function' ? m.checkRoomRules : null;
  } catch (e) {
    console.warn('[rules] 確かめる道具を読めなかった', e);
    return null;
  }
}

/** 新しい決まり（docs/firebase-rules.json）の中身。コピーして貼るため */
export async function loadNewRulesText(): Promise<string | null> {
  try {
    const mods = import.meta.glob('../../../docs/firebase-rules.json', { query: '?raw', import: 'default' });
    const load = Object.values(mods)[0];
    if (!load) return null;
    const t = await load();
    return typeof t === 'string' ? t : null;
  } catch {
    return null;
  }
}

/** 落ちた項目の名前を、やさしいことばに（英語の名前は画面に出さない） */
const CHECK_WORDS: [RegExp, string][] = [
  [/reachable/, 'データベースへの接続'],
  [/^create a room/, 'ルームの作成'],
  [/^rule set/, 'ルールの種類の判定'],
  [/^join/, 'ルームへの参加'],
  [/^presence/, '退出時の後片付け'],
  [/^cursor/, 'カーソル'],
  [/^lock/, '操作中マーク'],
  [/^design: atomic/, 'デザインの変更'],
  [/^mission/, 'ステップの切り替え'],
  [/^read design/, 'デザインの読み込み'],
  [/^unlock/, '操作中マークの解除'],
  [/^remove cursors/, 'カーソルの削除'],
  [/^leave/, 'ルームからの退出'],
  [/^remove history/, '履歴の削除'],
  [/^protected: meta\/hostUid/, 'ホストの乗っ取り防止'],
  [/^protected: the room/, 'ルーム全体の削除防止'],
  [/^protected: shapes/, '不正なデータの防止'],
];
export function checkWord(name: string): string {
  for (const [re, w] of CHECK_WORDS) if (re.test(name)) return w;
  return 'その他の書き込み';
}

export interface RulesVerdict {
  state: 'good' | 'old' | 'wrong' | 'unreachable';
  text: string;
  /** 新しい決まりをコピーする一手を出すか */
  offerCopy: boolean;
  /** 落ちた項目（やさしいことば） */
  failed: string[];
}

export function rulesVerdict(r: RulesReport | null): RulesVerdict {
  if (!r || r.ruleSet === 'unreachable' || r.ruleSet === 'unknown') {
    return { state: 'unreachable', text: 'データベースに接続できません。少し待ってから、もう一度お試しください', offerCopy: false, failed: [] };
  }
  const failed = [...new Set((Array.isArray(r.checks) ? r.checks : []).filter((c) => c && !c.ok).map((c) => checkWord(String(c.name ?? ''))))];
  if (r.ruleSet === 'old') {
    return { state: 'old', text: 'セキュリティルールが古いままです。ツールは使えますが、リンクを知っている人がホストを乗っ取ったり、ルームを削除したりできます', offerCopy: true, failed: [] };
  }
  if (r.essentialsOk && r.protectedOk) {
    return { state: 'good', text: 'セキュリティルールが設定されています。ホストの乗っ取りとルーム全体の削除を防げます', offerCopy: false, failed: [] };
  }
  return { state: 'wrong', text: 'ルールの一部が正しくありません。もう一度コピーして貼り直してください', offerCopy: true, failed };
}

/** 確かめる（runner は差しかえられる）。こけても例外にしない */
export async function runRulesCheck(firebase: FirebaseConfig, runner?: CheckRoomRules | null): Promise<RulesVerdict> {
  const fn = runner ?? (await loadCheckRoomRules());
  if (!fn) return rulesVerdict(null);
  try {
    const r = await fn(firebase.databaseURL, CHECK_PREFIX, { apiKey: firebase.apiKey, projectId: firebase.projectId });
    return rulesVerdict(r);
  } catch (e) {
    console.warn('[rules] 確かめられなかった', e);
    return rulesVerdict(null);
  }
}
