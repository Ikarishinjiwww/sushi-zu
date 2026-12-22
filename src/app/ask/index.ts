/**
 * src/app/ask — 「ことばでたのむ」の欄と、出てきた案（どのパネルからも使う）。
 *
 * ── 使い方（この 2 つだけ。形は変えない） ──
 *
 *   import { Ask, AskResults } from '../../ask/index.ts';
 *
 *   <Ask ctx={ctx} target="theme" examples={['あったかい感じ', …]} />
 *     ctx        AppContext（AppContextX）
 *     target     AiTarget: 'theme' | 'sticker' | SlotId
 *     placeholder?  欄の中のことば
 *     examples?     例のことば（押すと、そのまま送る）。compact では出ない
 *     compact?      1 行だけの小さな形（ポップオーバーの中）
 *     lead?         例のことばの上のひとこと
 *     onSent?(reqId)  送ったあと
 *   - 送る → ctx.ask(text, target)。何も書かずに送ると「おまかせ」。80 字まで（変換中は送らない）。
 *   - ctx.askAbout があれば、はずせる札として出し、いっしょに送る（ほかの種類の欄で付けた札は、出さない・添えない）。
 *   - 案のカードや絵を引きもどすと札が付く（DRAG_OPTION / DRAG_ASSET。ctx.dragAsset でポインターで引っぱってきた絵も）。
 *   - 進行役の画面が受けつけていない・部屋に入っていないときは、理由を 1 文出して送れない。
 *
 *   <AskResults ctx={ctx} target="sticker" onUse={(assetId, card, from) => …} />
 *     target     この種類のたのみごとを出す（'theme' = ふんいき、それ以外 = 絵。'sticker' と SlotId は同じ種類）
 *     filter?(req)   出すものを自分で決める（target の種類で分けるかわりに）
 *     onUse?(assetId, card, { reqId, index })  絵の案を押したとき。無ければ押せない（引きもどしといいねはできる）
 *     limit?     出す数（標準 12）
 *   - 部屋のみんなのたのみごと（新しい順）。動いている / 止まっている / うまくいかなかった〔もう一度〕/ 案。
 *   - ふんいきの案は押すと「ためす」（おさまる文字の大きさをさがしてから）。当てると store.applyLook（履歴 1 件）。
 *   - 読みとりの案（choice）は押すと、そのことばで たのみ直す（follow と about を引きつぐ）。
 *   - ぜんぶ store の signal から決まる（読みこみ直しても、ほかの端末でも同じ）。
 *
 * ほかに使ってよいもの: optionLikeId(reqId, index)（いいねの id）、OFF_HELPER（受けつけていないときのことば）。
 */
export { Ask, OFF_HELPER, OFF_NOT_JOINED, OFF_NOT_SET, OFF_NOT_SET_HOST, askOffReason, type AskProps } from './Ask.tsx';
export { AskResults, type AskResultsProps } from './AskResults.tsx';
export { optionLikeId } from './logic.ts';

export { AskDock, EXAMPLES as ASK_EXAMPLES } from './AskDock.tsx';
export { askDraft } from './draft.ts';
export { HELPER_NAME } from './helper.ts';
export { StylePick } from './StylePick.tsx';
