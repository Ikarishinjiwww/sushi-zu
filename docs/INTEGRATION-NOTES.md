# 結合のメモ（12/22 の作り直しのあと）

> 【12/22 18:50 の印・作り直し 2】古い作りの説明: 1 章の表の「いまやること」「ステップの始まり」の行、2 章ぜんぶ（ステップごとの画面の形）、5 章の class・app の説明（ステップごとの通し）。3 章（規則）・4 章（向きごとの内容）・6 章（プロセスの決まり）・7 章は、そのまま使える見こみ。形が決まったら書き直す。

12/22 に、10 人が同じ作業ツリーを別々の持ち場で書きかえて、見た目・言葉・案内を作り直した（持ち主が朝に出した不合格の理由 4 つ:
見た目が一つの型にはまっている／日本語が不自然／はじめて来た人が画面の案内だけで動けない／道具として考えた跡が見えない）。
このメモは、それを 1 つの製品として確かめる側から見た、作りのつなぎ目と、残っていること。仕様は `SPEC.md`。

## 1. この波で入ったもの（どこを見ればよいか）

| もの | 場所 | ひとこと |
|---|---|---|
| 「いまやること」の案内 | `src/app/guide/`（`tasks.ts` 純粋な関数・`facts.ts`・`local.ts`・`hints.ts`・`GuideCard.tsx`）、`src/app/room/GuideLayer.tsx`、部品 `src/ui/guide/`（`TaskCard`・`CoachTip`・`StepCard`・`HelpSheet`） | 行は事実から自動で ✓。「いま」は 1 個だけ。根の `data-guide-now` と押す場所の `data-guide` が光でつながる |
| 決定の記録 | `RoomMeta.decided`（`src/contracts/room.ts`）・`store.decide`（`src/store/room.ts`）・`isTitleDecided`／`isOrientationDecided`（`src/app/guide/facts.ts`） | 「決まった」は、記録の値がいまのデザインの値と同じあいだだけ |
| ステップの始まり | `RoomMeta.missionAt`（`setMission` が、ステップが変わったときだけ書く） | 「このステップになってから反映された」を読む |
| スタイル 16 個 × 色 10 × フォント 10 | `src/presets/themes.ts`・`colorways.ts`・`typesets.ts`、画面 `src/app/look/pickers.tsx`・`src/app/panels/funiki/` | 台紙のあるスタイル（`palette.ground`）。色・フォントを替えても `theme.id` は変わらない |
| イラストのタッチ 18 個 | `src/ai/styles.ts`（`ART_STYLES`・`ART_GROUPS`・`styleFromSample`）、見本 `public/art-styles/<id>.webp`（棚）と `ref/<id>.webp`（描き役に渡す白地） | 選ぶと `artStyle.sampleId`。そのあとのリクエスト・清書がそのタッチでそろう |
| 門番 | `src/ai/gate.ts` | 描いた絵を一覧に入れる前に測る。こわれた絵は 1 回だけ描き直し、だめなら `bad-picture`。うすい膜は取って通す（`cleaned`） |
| 向きごとの内容 | `ContentPack.byOrientation`（`src/contracts/content.ts`）・`packFor`（`src/content/orientation.ts`）・`presetFor`（`src/presets/layouts.ts`） | 横と縦で別の文章・図・レイアウト。下の 4 章 |
| 部品の見た目 B2 | `src/ui/tokens.css`・`src/ui/**` | 主ボタン #0c866c。古いトークン名（`--ui-ai-*` など）は別名として残っているが、`src/ui/tokens.css` の外ではもう使っていない（別名の段は消してよい） |
| 押せる範囲 44px | 部品（見えない当たり判定） | 見た目は 40px でもよい。e2e は、ボタンの上端の 2px 外の点で `elementFromPoint` を見る |
| データベースの規則 | `rules/database.rules.json` = `docs/firebase-rules.json` | 12/22 に、`meta/missionAt`・`meta/decided`・`artStyle/sampleId` の形の確かめを足した（下の 3 章） |

## 2. 画面の形で、決まっていること（台本はこの形に合わせて書く）

1. 同じ操作を 2 か所に置かない。「いまやること」の行にボタンが出るのは、その操作の置き場がパネルに無いときだけ。
   - 集合（ホスト）: 進めるのはパネルの「始める」（`[data-testid=start]`）。集合のあいだ、上のバーの「次のステップへ」は出ない。タイトルからは `[data-testid=room-bar] [data-guide=next-step]`。
   - レイアウト: 「はみ出しを自動調整」はパネルのボタン（`[data-guide=autofit]`）だけ。
   - イラスト: 3 つの入口（`add-phone`・`add-ask`・`add-file`）は、いつもパネルに出ている。協力者の呼び方はパネルの切りかえ（`[data-guide=names]`）だけ。
   - 仕上げ: 「完成にする」はパネルの下の主ボタン（`[data-guide=finish]`）だけ。完成のあとは、「いまやること」の代わりに完成のカード（「PDFを作成」）。
2. `TaskCard` は「いまの行 + 次の必須 1 つ + 任意 1 つ」だけ。できた行は 1.2 秒でたたむ（DOM には `data-state="done"`・`data-collapsed="true"` で残る。たたまれた行のボタンは押せない）。全部は `[data-testid=task-progress]`。
3. ステップが変わったことは、パソコンではカード（`[data-testid=step-card]`）。お知らせは出さない。スマホだけお知らせ。
4. 本番の文章を読み込むのは、そのパソコンだけ。メンバーにも見せるのは別の操作（ホストメニューの `share-switch`。既定はオフ）。
5. ホストメニュー: 上から「授業前の準備」（`host-prep`）→ 共有のスイッチ → 「授業中に使うもの」（ステップ・タイマー・ロック・メンバー・QR）→「設定」（ふだんは閉じる。`host-settings-toggle` で開く。中に本番の文章 `host-content`・セキュリティ `host-rules`・書き出し `host-export`・ホスト用リンク `host-link-copy`・版の印 `build-stamp`、受付中のキーの欄）。
6. ロックしたことは、メンバーのパソコンではお知らせではなく、舞台の上の 1 行（`locked-note`）。ホストがいないあいだは `host-away-note`。接続の点は、つながっていないときだけ出る。

## 3. データベースの規則（持ち主が貼るもの）

- 貼るもの: `docs/firebase-rules.json`（= `rules/database.rules.json`。1 バイトも違わないことを `rules/run.mjs` が確かめる）。戻すとき: `docs/firebase-rules-old.json`。
- 12/22 に足したこと:
  - `meta/missionAt`: 数。
  - `meta/decided`: 子を持つ。`title` は 1〜32 字の文字列、`orientation` は `landscape` か `portrait`。ほかの子は書けない。最後の子を消すと `decided` ごと消える（それは通る）。
  - `artStyle/sampleId`: 1〜32 字の文字列。
  store の書きこむ道（`wSet`・`wUpdate`・`wRemove`）を全部見た。この波で増えた欄は、この 3 つの場所だけ。
- 確かめ（`node rules/run.mjs`）: 新しい規則・古い規則の両方で、アプリの store（3 人）の全部の操作が拒否 0 で通る（12/22 の欄の確かめを足した: 決定・取り消し・missionAt・sampleId・向きを変えたときに同じ書きこみでイラストが動く・元に戻す）。悪い書きこみの表（`abuse`）に、形のちがう値 8 行と正しい値 5 行を足した。canary（わざとまちがえた規則）では app が落ちる（落ちるのが正しい）。
- 古い規則のままのルームでも、アプリは同じに動く（古い規則は形を確かめないだけ）。

## 4. 向きごとの内容（`byOrientation`）

内容包に任意の欄 `byOrientation` を 1 つ足すだけ。無ければ、どちらの向きも `blocks` のまま。

```json
{
  "v": 1, "kind": "real", "name": "本番 12/23", "participants": { … }, "blocks": { …横で描く内容（今のまま）… },
  "byOrientation": {
    "portrait": {
      "blocks": { "kekka": { …縦用に描き直した図… }, "chuumoku": { …縦用に短くした文… }, "anata": null },
      "layout": { "layout": { "id": "root", "dir": "col", "weights": [1,1,1], "children": [ { "block": "title" }, … ] }, "type": { "scale": 1 }, "figure": { "maxScale": 1 } }
    }
  }
}
```

- キーは `landscape` か `portrait`。`blocks` には入れかえたいブロックだけ。`null` は「その向きでは描かない」（title は null にできない）。
- `layout` は任意。書けば、その向きでは道具のレイアウトより先に使われる（id は `pack-tate`／`pack-yoko`）。その向きで描くブロックは、どれもちょうど 1 回。`type.scale` 0.85〜1.15、`figure.maxScale` 0.95〜1.3。
- 上限: ファイル全体で 1.5MB、入れ子 12 段、1 つの枝の子は 20 まで。おかしい所は、読み込むときに場所つきで断る。共有しても差しかえはそのまま届く。
- 図を縦用に描き直すとき: `size.w` を紙の縦の内側（2959px）に近づけると、図が紙の幅を使える。高さを下げたいときは行（things・voice）を減らす。例は `e2e/fixtures/make-tate-pack.mjs`。

## 5. 確かめの道具

- `node e2e/run-all.mjs`: 写しを取り、全部の台本を 1 つずつ重い列に通し、`shots/p3/run-all-<時刻>.md` に台本ごとの「通った / 落ちた / 出口 / 秒」と落ちた行を書く。`--list`・名前で絞る・`--failed`（前回落ちたものだけ）・`--firebase`（本物のデータベースを使うレビューも）。
- `e2e/class.e2e.mjs`: 授業 1 回分の通し（5 画面: ホスト 1280×720、メンバー 1280×600・1093×520・1366×768、スマホ 390×844）。案内がうそを言わないこと（「いま」は 0 か 1 個・光る相手が見えている・決定が全員に残る・元に戻すと戻る）、みんなの♡、タッチの棚、反映前と比べる、読みこみ直し・抜けて入り直し・ホストが 30 秒いない、最後に 5 画面のポスターが同じ（設計データ + 描いたブロックの位置を紙の大きさで割ったもの）、画面の文字の決まり、エラー 0。
- `e2e/app.e2e.mjs`: 1〜2 人の細かい操作（プレビュー・全員に反映・元に戻す・お知らせ・保存と呼び出し・ホストメニュー・本番の文章の共有・ホストの引きつぎ・作品ファイルの書き出しと読み込み・別のウィンドウ）。
- `e2e/ai.e2e.mjs`: 言葉でリクエスト（練習用の役）。門番を本物のブラウザで通す確かめ（`demo/ai.html?spy=1&gate=film|dirty`）。
- 本物のデータベースを使う台本（`--firebase`、`e2e/review/*` の一部）と本物の描き役（`class.e2e.mjs --real-services`）は、非公開の設定を、走らせるときに読むだけ。統括だけが走らせる。

## 6. この機械でのプロセスの決まり（12/22 の昼に、メモリの使いすぎで機械が落ちてから）

CPU 2 つ・メモリ 8GB・スワップなし。開発サーバー + ブラウザ + テストが同時にいくつも走ると落ちる。

1. 作業ツリーを見る・絵を撮るための開発サーバーは、共有の 1 つ（127.0.0.1:5300）を使う。自分で立てない。
2. ブラウザを使う確かめ・vitest の全体・ビルドは、重い列（`with-lock.sh`。1 回 18 分まで）を通す。絵を数枚撮るだけ・1 ページで測るだけ（2 分以内）は軽い列（`with-light.sh`）。
3. 1 分より長い e2e は写し（snap）で走らせる。写しを取る前に tsc が緑のこと。
4. 立てたプロセスは残さない。自分が立てたものだけを pid で止める。

## 7. 前の版から残っていること（授業で困りそうな順）

1. **Safari・Firefox・本物の iPhone では一度も動かしていない。** この環境には Chromium しか無い。ホストは Chrome か Edge で使う。iOS は 16.4 以上。
2. **本物のデータベースの規則が、まだ古いまま**（持ち主が貼るまで）。古いままでもアプリは動くが、リンクを知った人はホストを乗っ取れる・ルームを消せる。
3. 境目を引くときの重さ: 遅いパソコン（CPU 4 倍おそく）では、34ms をこえるコマが 1 ドラッグに 10〜20 残る。
4. 60 分を通して開きっぱなしにした確かめは、役 I2 の `soak.e2e.mjs`。
5. 回線が切れていたあいだに向きが変わった、など 3 方向のくらべがきわどいときは、だれもさわっていない絵が「変わった」と見えて「元に戻す」で残ることがある（消さない側にたおれる）。
6. 練習用の役（キーに `mock`）は公開するものにも入っている（外へ出ない練習のための機能。絵は描いた形を手続きで作り、画像のファイルは持たない）。

（この波の数字は、統括の公開前の `run-all` の報告 `shots/p3/run-all-*.md` を見る。）
