/**
 * ヘルプ「使い方」（案内の設計 7 章）。右上の「？」から、いつでも開ける 1 枚。
 * 中身: 3 つの約束・5 つのタブ（名前と一言）・困ったときは。
 */
import { Sheet } from '../primitives/overlay.tsx';
import { cx } from '../util.ts';
import type { StepView } from './types.ts';
import s from './guide.module.css';

/** 3 つの約束（作り直し 2。はじめのカードと同じこと） */
export const PROMISES: readonly string[] = [
  '文章は変わりません。変えられるのは、並べ方と大きさ・色とフォント・絵です',
  'だれかが変えると、全員のポスターが変わります。〔元に戻す〕でいつでも戻せます',
  '上のタブは、どれからでも、いつでも開けます',
];

/** 5 つのタブ（それぞれのタブの上の説明と同じ文） */
export const HELP_STEPS: readonly StepView[] = [
  { no: 1, name: 'タイトル', line: 'ポスターのタイトルを、3つの案から決めます（投票 → ホストが決定）' },
  { no: 2, name: 'レイアウト', line: '用紙の向きと、ブロックの並べ方・大きさを決めます' },
  { no: 3, name: 'スタイル', line: '色・フォント・かたちを決めます。もとになるスタイルを選んでから、自由に変えられます' },
  { no: 4, name: 'イラスト', line: 'ポスターにスタンプや絵を足せます。足さなくてもかまいません' },
  { no: 5, name: '仕上げ', line: '印刷の前に確かめて、PDFを作ります' },
];

export interface HelpFaq {
  q: string;
  a: string;
  /** ホストにだけ出す */
  hostOnly?: boolean;
}

export const HELP_FAQ: readonly HelpFaq[] = [
  { q: '間違えて変えてしまった', a: '右上の「元に戻す」で、ひとつ前の状態に戻せます' },
  { q: '画面が動かなくなった', a: 'ページを再読み込みしてください。続きから再開できます' },
  { q: 'スマホでイラストを撮りたい', a: '「イラスト」のタブでQRコードを表示して、スマホで読み取ります' },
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

export function HelpSheet({ open, onClose, steps = HELP_STEPS, current, isHost, promises = PROMISES, faq = HELP_FAQ, ...rest }: HelpSheetProps) {
  const rows = faq.filter((f) => !f.hostOnly || isHost);
  return (
    <Sheet open={open} onClose={onClose} title="使い方" width={420} data-testid={rest['data-testid'] ?? 'help-sheet'}>
      <div class={s.help}>
        <ol class={s.promises}>
          {promises.map((p, i) => (
            <li key={p}>
              <span class={s.promiseNo} aria-hidden="true">
                {i + 1}
              </span>
              <span>{p}</span>
            </li>
          ))}
        </ol>

        <h3 class={s.helpH}>5つのタブ</h3>
        <ol class={s.helpSteps}>
          {steps.map((st) => (
            <li key={st.no} class={cx(st.no === current && s.helpStepNow)} aria-current={st.no === current ? 'step' : undefined}>
              <span class={s.helpStepNo}>{st.no}</span>
              <span class={s.helpStepBody}>
                <span class={s.helpStepName}>{st.name}</span>
                <span class={s.helpStepLine}>{st.line}</span>
              </span>
            </li>
          ))}
        </ol>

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
