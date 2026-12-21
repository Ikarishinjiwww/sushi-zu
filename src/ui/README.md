# src/ui — 画面の部品

## 考え方

夜の小さなすし屋のカウンター。上のバーは藍の**のれん**、右のパネルは白木の**品書き**、まんなかの台は灯りに照らされた**ほぼ無彩色の台**で、その上にポスターの紙が 1 枚置かれている。
組員はひとりひとりが**すし**（アバターとカーソル）で、ミッションは回転ずしの**お皿**の色で見分け、撮った絵は**レーン**に乗って流れてくる。
にぎやかさは「入る・決める・当てる・のこす」の瞬間にだけ出し、ポスターのまわりはいつも静かにしておく（紙の色を正しく見るため）。

## 使うときの決まり

- 読みこみは `src/ui/index.ts` からだけ。ここで `tokens.css` が 1 回読まれる。
- 画面の外側に `<UiRoot>` を 1 つ置く。トークン（`--ui-*`）と書体はその中で効く。書体の `<link>` は UiRoot が描かれたときに 1 回だけ足される（import しただけでは何も起きない）。
- **ポスターは `.ui-poster-slot` の中に入れる**（`StageSheet` / `MiniSheet` が用意する）。ここで継承を `all: initial` で切るので、部品の文字・色・行の高さはポスターに流れこまない。部品の CSS は CSS Modules か `ui-` で始まるクラスだけで、要素セレクタは書かない。
- 色は `var(--ui-…)` を使う。新しい色を足すときは `tokens.css` に名前をつけて足す。舞台（`--ui-stage`）のまわりに色を置かない。
- 動きは `transition` と一度きりの `animation` だけ。続けて動くもの（くるくる・カーソルのすし・入口のレーン）は transform と opacity だけ。`--ui-motion` が `0`（OS の設定か `UiRoot motion="reduce"`）のとき、すべて止まるか一瞬で終わる。JS で動きを決めるときは `motionReduced(el)` を見る。
- お祝い（`Celebration`）は `pointer-events: none`。入力をじゃましない。
- ことばは `SPEC.md` 3 章の語をそのまま使う。「AI」「生成」、モデル名は出さない。
- 押せるものは 40px 以上。フォーカスは `--ui-focus-ring` で見える。文字のコントラストは 4.5 以上（`--ui-ink-3` が白地でぎりぎり 4.9）。
- `Stage` は大きさのある親の中に置く（`container-type: size` を使っている）。`RoomFrame` に入れれば自動でそうなる。
- 舞台の上に浮かべるものは、場所を自分で決めない。`Stage top={…}`（上のふち。札と `ToastStack placement="top"`。新しいものが上）と `Stage dock={[<StageControls/>, <TryBar/>]}`（下のふち。右に見え方の道具、左にためし中の帯。入りきらなければ帯が上の段へ上がり、重ならない）に入れる。下の列の高さは CSS 変数 `--ui-stage-reserve-bottom` と、台に出る `ui-stage-reserve` の知らせで分かる（編集の舞台は「紙ぜんぶを見る」でその分を空ける）。
- 絵や案に、どうやって出てきたかの印は付けない（画面で区別しない）。

## 主な組み合わせ

| 場面 | 部品 |
|---|---|
| 部屋の骨組み | `RoomFrame`（`RoomBar` / `Stage` / `PanelShell`） |
| ためす → みんなに当てる → もどす | `ThemeCard` などを押す → `TryBar` → `ToastStack`（`action: もどす`） → `StageSheet sweepKey` |
| さわって変える | 部分の四角を `Popover anchor` に。中身は `PartChoices`（`ChoiceTile` と `Swatch` を 2 段まで ＋ `AskBox compact`）。`bounds` に舞台の四角を渡すと、舞台の中に収まる |
| 引きもどして直す | `Lane` / `OptionCards` が `DRAG_ASSET` / `DRAG_OPTION` を dataTransfer に入れる。`AskBox onDropItem` が受ける |
| はみ出し | `FitMeter overflowCm fix` |
| 鍵・設定を入れる | `TextField type="password" reveal`、何行かなら `TextArea` |
| 送れなかったこと | `RoomBar status` に短い 1 行 |
| 数を 1 段ずつ | `Stepper`（値は `snapStep` で min からのきざみにそろう） |
| 合わせている途中のカード | `ThemeCard busy`、細い列なら `compact` |

部品の一覧は `demo/ui.html`（`#room` `#join` `#landing` `#phone-home` で画面いっぱい）。確かめは `node e2e/ui.e2e.mjs`。
