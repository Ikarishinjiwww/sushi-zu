/**
 * スタイル一覧の最後の 1 枚「ここにないスタイル」: ほしい雰囲気を言葉で入力して、その場で作る。
 * 一覧のスタイルしか選べない、と思われないように、ほかのカードと同じ大きさで並びの中に置く（AI-FIRST 11-5）。
 * 文と流れは、スタンプの「ここにないスタンプ」（panels/sushi/StampSection.tsx の MakeBox）と同じ。
 *   送る先は 'theme'（'auto' だと「夏祭り」がイラストの依頼と読まれることがある。ここは必ずスタイルの案が返る）。
 *   届いた案はボードに出る。勝手には切りかえず、欄の中の〔案を見る〕（とカウンターの〔見る〕）で開く。
 */
import { useEffect, useState } from 'preact/hooks';
import { REQUEST_TEXT_MAX } from '../../../contracts/ai.ts';
import { Button } from '../../../ui/index.ts';
import { holdPeekAt } from '../../ask/hoverPeek.ts';
import { viewOf } from '../../ask/logic.ts';
import { askOffReason } from '../../ask/offReason.ts';
import { sentHere } from '../../ask/sent.ts';
import type { AppContextX } from '../../context.ts';
import s from './funiki.module.css';

/** この画面で最後に作ったもの（タブを開き直しても、進み具合が続きから見えるように） */
const last = new WeakMap<AppContextX, string>();

/** いまスタイルを作れるか（リクエストが止まっていない・編集できる） */
export const canMakeStyle = (ctx: AppContextX): boolean => !askOffReason(ctx) && ctx.store.canEdit.value;

/** 一覧の上の 1 行。最後のカードはスクロールしないと見えないので、ここから動いて、すぐ入力できるようにする */
export function MakeJump() {
  const go = (e: MouseEvent) => {
    const input = document.querySelector<HTMLTextAreaElement>('[data-testid="style-make-input"]');
    const sc = input?.closest<HTMLElement>('[tabindex="-1"]');
    if (!input || !sc) return;
    holdPeekAt(e.clientX, e.clientY);
    // 先にカーソルを入れる（動きは自分で付けるので、ブラウザには動かさせない）
    input.focus({ preventScroll: true });
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    sc.scrollTo({ top: sc.scrollHeight, behavior: still ? 'auto' : 'smooth' });
  };
  return (
    <button type="button" class={s.makeJump} onClick={go} data-testid="style-make-jump">
      <span>ここにないスタイルも作れます</span>
      <span aria-hidden="true">↓</span>
    </button>
  );
}

export function StyleMake({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const [text, setText] = useState('');
  const [, redraw] = useState(0);
  const off = askOffReason(ctx);
  const canEdit = store.canEdit.value;
  const id = last.get(ctx) ?? null;
  const req = id ? store.requests.value.find((r) => r.id === id) ?? null : null;
  const view = req ? viewOf(req, store.options.value[req.id], store.helperAlive.value) : null;
  const working = view?.state === 'working' || view?.state === 'arriving';
  const done = view?.state === 'done' || view?.state === 'refused';
  const ready = !off && canEdit && !working && text.trim().length > 0;

  // 案を見に行ったら（どの〔見る〕からでも）、次に開いたときは、はじめの説明に戻す
  useEffect(
    () =>
      ctx.board.subscribe((b) => {
        const now = last.get(ctx);
        if (b && b !== 'list' && b.reqId === now && store.options.peek()[now]) last.delete(ctx);
      }),
    [ctx],
  );

  const send = () => {
    if (!ready) return;
    const sent = store.request(Array.from(text.trim()).slice(0, REQUEST_TEXT_MAX).join(''), 'theme');
    if (!sent) return;
    sentHere.add(sent);
    last.set(ctx, sent);
    setText('');
    redraw((n) => n + 1);
  };

  const line = off ? off.text : working ? '作っています…' : view?.state === 'error' ? '作れませんでした。もう一度お試しください' : done ? 'できました' : null;
  return (
    <form
      class={s.make}
      data-off={off ? 'true' : undefined}
      data-testid="style-make"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <b class={s.makeTitle}>ここにないスタイル</b>
      <p class={s.makeLine} role="status" data-tone={!off && view?.state === 'error' ? 'warn' : undefined} data-testid="style-make-line">
        {line ?? 'ほしい雰囲気を入力すると、その場で作れます'}
      </p>
      <textarea
        class={s.makeInput}
        value={text}
        rows={2}
        maxLength={REQUEST_TEXT_MAX}
        placeholder={'例：夏祭り、レトロな喫茶店、理科のノート'}
        aria-label="作りたいスタイル"
        disabled={!!off || !canEdit}
        enterkeyhint="send"
        onInput={(e) => setText((e.currentTarget as HTMLTextAreaElement).value.replace(/\n/g, ''))}
        onKeyDown={(e) => {
          // Enter で送る。日本語の変換を確定する Enter では送らない
          if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
          e.preventDefault();
          send();
        }}
        data-testid="style-make-input"
      />
      <div class={s.makeFoot}>
        {off?.hostAction ? (
          <Button size="sm" variant="plain" onClick={() => (ctx.hostDrawer.value = true)} data-testid="style-make-key">
            APIキーを入力
          </Button>
        ) : done && !text.trim() ? (
          <Button size="sm" variant="primary" onClick={() => (ctx.board.value = { reqId: id! })} data-testid="style-make-see">
            案を見る
          </Button>
        ) : (
          <Button size="sm" variant="primary" disabled={!ready} busy={working} onClick={send} data-testid="style-make-send">
            作る
          </Button>
        )}
      </div>
    </form>
  );
}
