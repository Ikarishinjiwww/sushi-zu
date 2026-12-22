/**
 * ステップの表（案内の設計 2 章）。画面に出す名前・見出し・一言・だれが決めるか・目安の分。
 *
 * contracts/room.ts の MISSIONS は古い名前のまま残っている（あとで統括がそろえる）。
 * ここでは id（MissionId）だけを借り、画面の文はこの表から出す。表の文は設計のまま（言いかえない）。
 */
import type { MissionId } from '../../contracts/room.ts';

export interface StepInfo {
  id: MissionId;
  /** 画面での番号（1 から） */
  no: number;
  /** 名前（ステップの並び・切りかわりのカード） */
  name: string;
  /** パネルの見出し（「スタイルを決める」） */
  heading: string;
  /** 一言（切りかわりのカードと、パネルの見出しの下） */
  line: string;
  /** だれが決めるか（パネルの見出しの下に小さく 1 行）。集合には無い */
  who: string | null;
  /** 目安の分 */
  minutes: number;
}

export const STEPS: readonly StepInfo[] = [
  { id: 'lobby', no: 1, name: '集合', heading: 'メンバーの集合を待つ', line: 'メンバーがそろうのを待ちます', who: null, minutes: 2 },
  {
    id: 'daimoku',
    no: 2,
    name: 'タイトル',
    heading: 'タイトルを決める',
    line: 'ポスターのタイトルを、3つの案から選びます',
    who: '投票で選び、ホストが決定します',
    minutes: 4,
  },
  {
    id: 'narabe',
    no: 3,
    name: 'レイアウト',
    heading: 'レイアウトを決める',
    line: '用紙の向きと、ブロックの並びを決めます',
    who: '向きは投票で決めます',
    minutes: 8,
  },
  {
    id: 'funiki',
    no: 4,
    name: 'スタイル',
    heading: 'スタイルを決める',
    line: '色やフォントなど、全体のスタイルを決めます',
    who: '「全員に反映」はだれでも押せます',
    minutes: 10,
  },
  { id: 'sushi', no: 5, name: 'イラスト', heading: 'イラストを置く', line: 'イラストを用意して、ポスターに置きます', who: 'だれでも追加・配置できます', minutes: 10 },
  { id: 'shiage', no: 6, name: '仕上げ', heading: '仕上げる', line: '離れて見て確認し、保存します', who: '保存とPDFはホストが行います', minutes: 5 },
];

export const STEP_COUNT = STEPS.length;

/** id からステップを引く。知らない id（古いデータ・こわれたデータ）は集合として扱う（画面を落とさない） */
export function stepInfo(id: MissionId | string | null | undefined): StepInfo {
  return STEPS.find((s) => s.id === id) ?? STEPS[0]!;
}

/** 次のステップ（最後なら null）。ホストの「次のステップへ」が使う */
export function nextStep(id: MissionId): StepInfo | null {
  const i = STEPS.findIndex((s) => s.id === id);
  return i >= 0 && i + 1 < STEPS.length ? STEPS[i + 1]! : null;
}

/** パネルの見出しの上の小さい札「ステップ4/6」 */
export function stepCounter(s: StepInfo): string {
  return `ステップ${s.no}/${STEP_COUNT}`;
}

/** ステップが変わった瞬間のカード（全員の画面のまん中に 2.5 秒）。4 行をそのまま上から描けばよい */
export interface StepCard {
  kicker: string;
  name: string;
  line: string;
  minutes: string;
}
export function stepCard(s: StepInfo): StepCard {
  return { kicker: `ステップ${s.no}`, name: s.name, line: s.line, minutes: `目安${s.minutes}分` };
}

/** 切りかわりのカードを出しておく時間（ms）。クリックですぐ消せる */
export const STEP_CARD_MS = 2500;

/**
 * タイマーの文。endsAt = meta.missionEndsAt（0 なら計っていない → null）。
 * 残りは「残り9:57」。過ぎても止めず、「目安を2分超過」と静かに出す（赤くしない・点滅させない、は画面の側）。
 * 超過の分は切り上げ（10 秒過ぎただけでも「1分超過」。「0分超過」という変な文を出さない）。
 */
export function timerText(endsAt: number, now: number): { text: string; over: boolean } | null {
  if (!Number.isFinite(endsAt) || endsAt <= 0 || !Number.isFinite(now)) return null;
  const left = endsAt - now;
  if (left > 0) {
    const sec = Math.ceil(left / 1000);
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return { text: `残り${m}:${String(s).padStart(2, '0')}`, over: false };
  }
  const overMin = Math.max(1, Math.ceil(-left / 60_000));
  return { text: `目安を${overMin}分超過`, over: true };
}

// ───── 必須が全部できたときの 1 行（3 章） ─────

export const DONE_MEMBER = 'このステップは完了です。ホストが次のステップへ進めます';
export const DONE_HOST = '準備ができました';
export const NEXT_STEP_LABEL = '次のステップへ';
/** ホストの「次のステップへ」の data-guide */
export const NEXT_STEP_GUIDE = 'next-step';

export function doneLine(isHost: boolean): { text: string; action?: { id: string; label: string }; guide?: string } {
  return isHost ? { text: DONE_HOST, action: { id: 'next-step', label: NEXT_STEP_LABEL }, guide: NEXT_STEP_GUIDE } : { text: DONE_MEMBER };
}

/**
 * たたんだ 1 行に、たたんで見えなくなった大事な 1 文を残す（収まる向きが 1 つだけのとき「この文章量では、横向きだけが収まります」）。
 * 部品のたたんだ 1 行には添え書きの欄が無いので、文のあとに続ける。
 */
export function doneWithNote<T extends { text: string }>(line: T, onlyFits: 'landscape' | 'portrait' | null): T {
  if (!onlyFits) return line;
  return { ...line, text: `${line.text}（この文章量では、${onlyFits === 'portrait' ? '縦向き' : '横向き'}だけが収まります）` };
}

