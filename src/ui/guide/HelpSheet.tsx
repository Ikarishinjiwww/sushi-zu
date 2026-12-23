/**
 * ヘルプ「使い方」（案内の設計 7 章）。右上の〔使い方〕→「詳しい説明」で開く 1 枚。
 * 中身: 大事なこと・できること・5 つのタブ・困ったときは。
 */
import { Sheet } from '../primitives/overlay.tsx';
import { TAB_LINES } from '../composites/panel.tsx';
import { HELPER_NAME } from '../helperName.ts';
import type { StepView } from './types.ts';
import s from './guide.module.css';

/** 大事なこと（はじめての札と同じこと） */
export const PROMISES: readonly string[] = [
  '文の気になるところは、だれでも直せます。もとの文にはいつでも戻せます',
  '誰かが変更すると、全員のポスターに反映されます。「元に戻す」でいつでも戻せます',
  'タブは、どれからでも開けます',
];

/** ポスターの上でできること・試し方 */
export const HELP_HOW: readonly { name: string; line: string }[] = [
  { name: `${HELPER_NAME}に頼む`, line: `ポスターの下の欄に入力すると、${HELPER_NAME}がその上のやりとりに案を出します。イラストは、そこからポスターへドラッグできます。「アドバイスをもらう」をクリックすると、今のポスターの気になる点が出ます` },
  { name: 'プレビュー', line: 'スタイルや案のカードにカーソルを合わせると、自分の画面だけで試せます。クリックすると、全員のポスターに反映されます' },
  { name: 'ブロックを動かす', line: 'ドラッグして動かします。ほかのブロックの上で離すと、入れ替わります' },
  { name: '幅と大きさを変える', line: '左右の端をドラッグすると幅が、角をドラッグすると文字の大きさが変わります' },
  { name: '文を直す', line: 'ブロックを選んで「文を直す」をクリックします。タイトルは、タイトルのタブで直したり、自分たちの案を書いたりできます。協力者の言葉は変更できません' },
  { name: 'はみ出したとき', line: 'ポスターの左下に出るボタンで、用紙に収められます' },
];

/** 5 つのタブ（文は、タブの名前の下の 1 行と同じ） */
export const HELP_STEPS: readonly StepView[] = [
  { no: 1, name: 'タイトル', line: TAB_LINES.daimoku! },
  { no: 2, name: 'レイアウト', line: TAB_LINES.narabe! },
  { no: 3, name: 'スタイル', line: TAB_LINES.funiki! },
  { no: 4, name: 'イラスト', line: TAB_LINES.sushi! },
  { no: 5, name: '仕上げ', line: TAB_LINES.shiage! },
];

export interface HelpFaq {
  q: string;
  a: string;
  /** ホストにだけ出す */
  hostOnly?: boolean;
}

export const HELP_FAQ: readonly HelpFaq[] = [
  { q: '間違えて変えてしまった', a: '右上の「元に戻す」で、1つ前の状態に戻せます' },
  { q: '画面が動かなくなった', a: 'ページを再読み込みしてください。続きから再開できます' },
  { q: 'スマホでイラストを撮りたい', a: '右上のメンバー一覧を開いて、QRコードをスマホで読み取ります' },
  { q: 'ホストの画面を閉じてしまった', a: '保存しておいたホスト用リンクを開くと、ホストとして戻れます', hostOnly: true },
];

export interface HelpSheetProps {
  open: boolean;
  onClose: () => void;
  /** ステップの表（無ければ HELP_STEPS） */
  steps?: readonly StepView[];
  /** いまのステップの番号（印を付ける） */
  current?: number;
  /** ホストの画面か（ホスト向けの「困ったときは」を足す） */
  isHost?: boolean;
  promises?: readonly string[];
  faq?: readonly HelpFaq[];
  'data-testid'?: string;
}

export function HelpSheet({ open, onClose, steps = HELP_STEPS, isHost, promises = PROMISES, faq = HELP_FAQ, ...rest }: HelpSheetProps) {
  const rows = faq.filter((f) => !f.hostOnly || isHost);
  return (
    <Sheet open={open} onClose={onClose} title="使い方" width={420} data-testid={rest['data-testid'] ?? 'help-sheet'}>
      <div class={s.help}>
        <ul class={s.promises}>
          {promises.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>

        {/* 順番ではないので、番号は付けない */}
        <h3 class={s.helpH}>できること</h3>
        <ul class={s.helpSteps}>
          {HELP_HOW.map((h) => (
            <li key={h.name}>
              <span class={s.helpStepBody}>
                <span class={s.helpStepName}>{h.name}</span>
                <span class={s.helpStepLine}>{h.line}</span>
              </span>
            </li>
          ))}
        </ul>

        <h3 class={s.helpH}>タブ</h3>
        <ul class={s.helpSteps}>
          {steps.map((st) => (
            <li key={st.no}>
              <span class={s.helpStepBody}>
                <span class={s.helpStepName}>{st.name}</span>
                {/* PDF を作れるのはホストだけ（仕上げのタブの 1 行と同じ文） */}
                <span class={s.helpStepLine}>{st.no === 5 && !isHost ? '印刷の前に確認します。PDFはホストが作成します' : st.line}</span>
              </span>
            </li>
          ))}
        </ul>

        <h3 class={s.helpH}>困ったときは</h3>
        <dl class={s.faq}>
          {rows.map((f) => (
            <div key={f.q} class={s.faqRow}>
              <dt>{f.q}</dt>
              <dd>{f.a}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Sheet>
  );
}
