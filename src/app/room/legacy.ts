/**
 * 古いルームのデータに残っている言い方を、いまの画面の言い方に読みかえる。
 * 履歴の説明（HistoryEntry.label）と保存の名前（Snapshot.name）はデータベースに文字のまま入っているため、
 * 書き直し（12/22）より前に作られたルームでは古い言い方のまま届く。画面に出す直前にここを通す。
 * 新しい言い方はそのまま返す（何度通してもよい）。
 */

/** 履歴の説明を「〜しました」の前に置ける形にする（例:「ならべかえた」→「ブロックを移動」） */
const HISTORY_EXACT: Record<string, string> = {
  紙におさめた: 'はみ出しを自動調整',
  シールの欄を出した: 'シール欄を表示',
  シールの欄をしまった: 'シール欄を非表示に',
  呼び名をすしにした: '協力者の呼び方をすしの名前に変更',
  呼び名を文字にした: '協力者の呼び方をアルファベットに変更',
  ならべかえた: 'ブロックを移動',
  ふんいきを少し変えた: 'スタイルを調整',
  ファイルから読みこんだ: 'ファイルから復元',
  文字の大きさを変えた: '文字サイズを変更',
  図の大きさを変えた: '図のサイズを変更',
  表示を変えた: '表示を変更',
  変えた: '変更',
};

/** 名前の入る古い形。「」の中はそのまま運ぶ（「」は events.ts の appliedToAll が見ている） */
const HISTORY_RE: [RegExp, (name: string) => string][] = [
  [/^題目を「(.+)」に変えた$/, (n) => `タイトルを「${n}」に変更`],
  [/^ならべ方を「(.+)」に変えた$/, (n) => `レイアウトを「${n === 'べつの形' ? '別の配置' : n}」に変更`],
  [/^ふんいきを「(.+)」に変えた$/, (n) => `スタイルを「${n}」に変更`],
  [/^「(.+)」にもどした$/, (n) => `「${snapshotName(n)}」を復元`],
];

export function historyLabel(label: string): string {
  const t = label.trim();
  const exact = HISTORY_EXACT[t];
  if (exact) return exact;
  for (const [re, f] of HISTORY_RE) {
    const m = re.exec(t);
    if (m) return f(m[1]!);
  }
  // 知らない古い形（「〜た」で終わる文）は、「〜しました」に続けられないので、いちばん広い言い方にする
  if (/[たっ]$/.test(t)) return '変更';
  return t;
}

/** 保存の名前（自動でつく名前だけ。人が付けた名前は変えない） */
const SNAP_EXACT: Record<string, string> = {
  のこした形: '保存したデザイン',
  読みこむ前の形: '読み込む前のデザイン',
  もどす前の形: '元に戻す前のデザイン',
};

export function snapshotName(name: string): string {
  const exact = SNAP_EXACT[name];
  if (exact) return exact;
  const decided = /^題目「(.+)」$/.exec(name);
  if (decided) return `タイトル「${decided[1]}」`;
  const end = /^「(.+)」のおわり$/.exec(name);
  if (end) return `「${STEP_RENAME[end[1]!] ?? end[1]}」の終わり`;
  return name;
}

/** 古いステップ名 → 新しいステップ名（自動保存の名前の中にだけ残っている） */
const STEP_RENAME: Record<string, string> = {
  あつまる: '集合',
  題目: 'タイトル',
  ならべる: 'レイアウト',
  ふんいき: 'スタイル',
  すしと絵: 'イラスト',
  しあげ: '仕上げ',
};
