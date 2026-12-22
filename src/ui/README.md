# src/ui — 画面の部品

## 考え方（方向 B2「ぷにぷに」）

白い面を 1px の細い線（`--ui-hair`）で区切った、静かで正確なまわりに、つやのある立体のすしのキャラクターがいる。
ポスターが置かれる舞台は色を持たない灰（`--ui-wall`）で、ポスターの色を正しく見られる。
影があるのは、本当に浮いているものだけ（ポスター・プレビューの帯・最初のヒント・吹き出し・対話の窓・引き出し）。
色には役わりがある: **ミント** = 主ボタンと選んだ印、**いちご** = 「いまやること」の「いま」の行と ♡ だけ、**レモン** = 最初の 1 回だけのヒントだけ、**そら** = フォーカスの輪とほかの人のカーソル。
書体: 見出し・アプリの名前 = Kiwi Maru 500、画面の文字 = Zen Maru Gothic 500/700、ひとりで立っている数字（タイマー・14%・3/12・♡の数・4/6）= LINE Seed JP 700。文の中の数字は本文の書体のまま。

## 使うときの決まり

- 読みこみは `src/ui/index.ts` からだけ。ここで `tokens.css` が 1 回読まれる。
- 画面の外側に `<UiRoot>` を 1 つ置く。トークン（`--ui-*`）と書体はその中で効く。書体の `<link>` は UiRoot が描かれたときに 1 回だけ足される。読めないときは Yu Gothic UI・BIZ UDPゴシック・Meiryo で出る。
- **ポスターは `.ui-poster-slot` の中に入れる**（`StageSheet` / `MiniSheet` が用意する）。ここで継承を `all: initial` で切るので、部品の文字・色・行の高さはポスターに流れこまない。部品の CSS は CSS Modules か `ui-` で始まるクラスだけで、要素セレクタは書かない。
- 色・影・書体・字間・面は `var(--ui-…)` を使い、部品の CSS にじか書きしない（方向を替えるときは `tokens.css` だけを変える）。とくに `--ui-panel`（パネルの面）・`--ui-tray`（いまやることの盆）・`--ui-font*`・`--ui-tracking*`・`--ui-lift-*`・`--ui-press-*`。
- 押せるものはカプセル（`--ui-r-pill`）。主ボタン = ミントの面 + 上の細い明るい線 + 下 2px の濃いふち、ふつう = 白 + 細い線 + 下 2px。押すと `--ui-press-depth`（1px）沈む。
- 動きは `transition` と一度きりの `animation` だけ。ずっと動くのは、いまのステップのすし・「いま」の行の息・押す場所の光の輪だけ。`--ui-motion` が `0`（OS の設定か `UiRoot motion="reduce"`）のとき、すべて止まるか一瞬で終わる。JS で動きを決めるときは `motionReduced(el)` を見る。
- 押せるものは 40px 以上（見た目が小さいものは、まわりに透明の押せる範囲）。フォーカスはそらの色の輪。文字のコントラストは 4.5 以上（主ボタンの面 `--ui-primary` は B2 の #19b394 では 2.7 なので、同じ色相で 4.5 まで濃くした）。
- `Stage` は大きさのある親の中に置く（`container-type: size`）。`RoomFrame` に入れれば自動でそうなる。
- 舞台の上に浮かべるものは場所を自分で決めない。`Stage dock={[<StageControls/>, <TryBar/>]}`: 見え方の道具は舞台の右のふちの細い縦の帯になり（その幅だけポスターの場所が右を空ける）、プレビューの帯は左下。`notices`（`ToastStack placement="dock"`）は帯の右か、せまければ帯のすぐ上。下の列の高さは `--ui-stage-reserve-bottom` と `ui-stage-reserve` の知らせで分かる（帯が出ても値は変わらない＝ポスターが動かない）。
- 文は COMMON.md の決まり（言い方を作らない・です／ます・数字の前後に空白なし・「AI」を出さない）。案内の文は guide.md のまま。

## 案内（いまやること）

- 中身は `src/app/guide` が決める。部品は渡された行を描くだけ（`TaskCard` `CoachTip` `StepCard` `HelpSheet` `LikesRow` `StyleShelf` `OutlookBadge` `HostChecklist`）。形は `src/ui/guide/types.ts`（app の形と構造が同じ）。
- 「いま」の行と押す場所を同じ色で結ぶ: 根に `data-guide-now="like"`（`UiRoot guideNow` でも付く）、押す場所に `data-guide="like"`。`tokens.css` が 3 秒に 1 回の光の輪を付ける（動きを減らすときは輪だけ）。`Button` / `IconButton` は `data-guide` を受ける。部品の側で付けてある名前: `undo`・`apply-all`・`zoom`・`distance`・`poster`・`panel-head`・`lane`・`autofit`・`vote`・`decide-title`。
- 引数の一覧と使い方は `/tmp/…/rework/ui-kit-api.md`（第 2 段への渡し書き）と `demo/ui.html#guide`。

## 主な組み合わせ

| 場面 | 部品 |
|---|---|
| ルームの骨組み | `RoomFrame`（`RoomBar` / `Stage` / `PanelShell guide={<TaskCard/>} ask={<AskBox compact/>}`） |
| プレビュー → 全員に反映 → 元に戻す | `ThemeCard` などを押す → `TryBar`（`onCompare` で反映前と比べる）→ `ToastStack`（`action: 元に戻す`）→ `StageSheet sweepKey` |
| 部分ごとに調整 | 部分の四角を `Popover anchor` に。中身は `PartChoices`（`ChoiceTile` と `Swatch` を 2 段まで ＋ `AskBox compact`） |
| ドラッグで戻してリクエスト | `Lane` / `OptionCards` が `DRAG_ASSET` / `DRAG_OPTION` を dataTransfer に入れる。`AskBox onDropItem` が受ける |
| はみ出し | `FitMeter overflowCm fix`（ボタンに `data-guide="autofit"`） |
| 送れなかったこと | `RoomBar status` に短い 1 行 |
| 数を 1 段ずつ | `Stepper`（値は `snapStep` で min からのきざみにそろう） |

部品の一覧は `demo/ui.html`（`#room` `#room/member/funiki/try` `#join` `#landing` `#phone-home` で画面いっぱい）。
確かめ: `node e2e/ui.e2e.mjs`（合否）、`node e2e/ui-shots.mjs`（目で見る @2x の写真を `shots/ui2/` に）。
