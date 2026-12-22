/**
 * 最初の 1 回だけのヒント（案内の設計 4 章）。
 *
 * 決まり（ここに閉じる）:
 * - 同時に出すのは 1 つ。
 * - 1 回見たら、もう出ない（見た印は local.ts の markHintSeen。出した瞬間に付ける）。
 * - 何か操作したら消える。「×」でも消える。
 * - 自分の操作がきっかけのヒント（プレビューの帯・全員に反映・部分ごとに調整・離れて見る）は、
 *   その操作が前のヒントを消すので、新しいほうに入れかえる。
 *   操作でないきっかけ（♡が見えた・レーンにイラストが来た）は、ほかのヒントが出ていれば待つ
 *   （見た印を付けないので、次に同じことが起きたときに出る）。
 */

export type HintId = 'preview' | 'undo' | 'like' | 'lane' | 'parts' | 'distance';

export interface HintDef {
  id: HintId;
  /** 指す場所（data-guide と同じ名前） */
  target: string;
  text: string;
}

export const HINTS: Record<HintId, HintDef> = {
  // 作り直し 2: 最初のヒントは 1 人 3 つまで（like = のぞき見・undo = 元に戻せる・lane = 引いて動かせる）。ほかは出さない
  preview: { id: 'preview', target: 'apply-all', text: 'いまは自分の画面だけのプレビューです' },
  undo: { id: 'undo', target: 'undo', text: '変えたものは、ここからいつでも元に戻せます' },
  like: { id: 'like', target: 'theme-cards', text: 'カードにポインタをのせると、のぞき見できます（自分の画面だけ）。クリックすると、みんなのポスターが変わります' },
  lane: { id: 'lane', target: 'stamps', text: 'スタンプやイラストは、ポスターの上で引いて動かせます' },
  parts: { id: 'parts', target: 'poster', text: 'ポスターの変えたい部分を選ぶと、その部分だけ調整できます' },
  distance: { id: 'distance', target: 'zoom', text: '3m離れて見たときの大きさです' },
};

/**
 * ヒントを動かすできごと。
 * - preview-shown: はじめてプレビューの帯が出た（自分がカードを押した）
 * - applied: 自分が全員に反映した
 * - like-visible: スタイルのステップで♡が見えた
 * - lane-filled: レーンにイラストが来た
 * - parts-opened: 「部分ごとに調整」を開いた
 * - distance-opened: 「離れて見る」を押した
 * - action: ほかの何かの操作（押す・ドラッグ・キー）
 * - close: 「×」
 */
export type HintEvent = 'preview-shown' | 'applied' | 'like-visible' | 'lane-filled' | 'parts-opened' | 'distance-opened' | 'action' | 'close';

const TRIGGER: Partial<Record<HintEvent, HintId>> = {
  applied: 'undo',
  'like-visible': 'like',
  'lane-filled': 'lane',
  // 「離れて見る」のヒントは出さない（舞台の下の帯が同じことを言っていて、完成のあとのメンバーの画面で知らせが重なる）。
  // 文（HINTS.distance）と、できごとの名前は残す（見たかどうかの記録の形を変えない）
};

/** 操作ではないきっかけ（出ているヒントを消さない） */
const PASSIVE: ReadonlySet<HintEvent> = new Set<HintEvent>(['like-visible', 'lane-filled']);

/**
 * できごとのあとに出しておくヒント（無ければ null）。
 * seen = 見たヒント（いま出ているものを含んでよい）。showing = いま出ているヒント。
 */
export function nextHint(event: HintEvent, seen: Iterable<string>, showing: HintId | null): HintId | null {
  const seenSet = new Set(seen);
  const cur = showing && HINTS[showing] ? showing : null;
  const trig = TRIGGER[event];
  if (!trig) return null; // action / close / 知らないできごと: 消す
  const passive = PASSIVE.has(event);
  if (trig === cur) return cur;
  if (seenSet.has(trig)) return passive ? cur : null;
  if (passive) return cur ?? trig;
  return trig;
}

export function hintDef(id: HintId | null | undefined): HintDef | null {
  return id && HINTS[id] ? HINTS[id] : null;
}
