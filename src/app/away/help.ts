/**
 * 「使い方」（バーの〔？〕で開く窓）の、新しい作り（タブ）に合わせた文。文だけ（役 P2 が書き、役 P が HelpSheet に渡す）。
 * 形は HelpSheet の props にそのまま渡せる: <HelpSheet promises={NEW_HELP.promises} steps={NEW_HELP.tabs} faq={NEW_HELP.faq} … />
 * 見出しは「6つのステップ」→ NEW_HELP.tabsTitle（「5つのタブ」）に替える。
 */
import type { HelpFaq, StepView } from '../../ui/index.ts';

export const NEW_HELP: {
  promises: readonly string[];
  tabsTitle: string;
  tabs: readonly StepView[];
  faqTitle: string;
  faq: readonly HelpFaq[];
} = {
  promises: [
    '上のタブは、どれからでも、いつでも開けます',
    'ポスターをさわると、全員のポスターが変わります',
    '変えたものは、右上の「元に戻す」でいつでも戻せます',
  ],
  tabsTitle: '5つのタブ',
  tabs: [
    { no: 1, name: 'タイトル', line: '3つの案から投票して、ホストが決めます' },
    { no: 2, name: 'レイアウト', line: '用紙の向きを決めます。ブロックは引いて動かす・幅や大きさを変えられます' },
    { no: 3, name: 'スタイル', line: 'もとになるスタイルを選んで、色・フォントを自由に変えられます' },
    { no: 4, name: 'イラスト', line: 'スタンプや絵を足せます。足さなくてもかまいません' },
    { no: 5, name: '仕上げ', line: '離れて見て確かめ、保存します。PDFはホストが作ります' },
  ],
  faqTitle: '困ったときは',
  faq: [
    { q: '文章が用紙からはみ出した', a: 'ポスターの左下の「自動調整」か、レイアウトのタブの「はみ出しを自動調整」で直せます' },
    { q: 'まちがえて変えてしまった', a: '右上の「元に戻す」で、ひとつ前の状態に戻せます' },
    { q: 'スマホで絵を撮りたい', a: 'イラストのタブの「スマホで撮る」でQRコードを出して、スマホで読み取ります' },
    { q: '前の状態に戻したい', a: '仕上げのタブの「保存したデザイン」から、保存した状態に戻せます。気に入った形は、名前を付けて保存しておきましょう' },
    { q: '画面が動かなくなった', a: 'ページを再読み込みしてください。続きから再開できます' },
    { q: 'ホストの画面を閉じてしまった', a: '保存しておいたホスト用リンクを開くと、ホストとして戻れます', hostOnly: true },
  ],
};
