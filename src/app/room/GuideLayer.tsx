/**
 * はじめての札（このブラウザで 1 回だけ）。説明は、ここと右上の〔使い方〕だけ（AI-FIRST 8-1）。
 * 黄色のヒント（CoachTip）は、やめた。
 */
import { useEffect, useState } from 'preact/hooks';
import { WelcomeCard } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import { welcomeDone } from './welcome.ts';
import { askOffReason } from '../ask/offReason.ts';

/** はじめのカードの、押せる例（押すとそのまま送る） */
const WELCOME_EXAMPLES = ['夜の回転ずしみたいに', '図をもっと目立たせて', 'えびの握りのイラスト'];

export function GuideLayer({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;

  // はじめて入ったとき（このブラウザで 1 回だけ）のカード。入る前（名前を決める前）は出さない
  const joined = !!store.me.value;
  const [welcome, setWelcome] = useState(false);
  useEffect(() => {
    if (!joined) return;
    try {
      if (localStorage.getItem('sushi:welcome') === '1') {
        welcomeDone.value = true;
        return;
      }
      localStorage.setItem('sushi:welcome', '1');
    } catch {
      welcomeDone.value = true;
      return;
    }
    // いちばん先に出す（ホストのメンバーの窓は、このカードを閉じてから。Bar が待つ）
    const t = setTimeout(() => setWelcome(true), 300);
    return () => clearTimeout(t);
  }, [joined]);

  // 届いているアドバイス（いちばん新しいもの）
  const adviceId = (() => {
    const all = Object.values(store.options.value ?? {}).filter((o) => o && o.advice && !o.refused && o.cards.length > 0);
    all.sort((a, b) => b.at - a.at);
    return all[0]?.reqId ?? null;
  })();

  return (
    <>
      <WelcomeCard
        open={welcome}
        examples={askOffReason(ctx) ? [] : WELCOME_EXAMPLES}
        onAdvice={
          adviceId
            ? () => {
                setWelcome(false);
                welcomeDone.value = true;
                ctx.board.value = { reqId: adviceId };
              }
            : undefined
        }
        onKeys={
          askOffReason(ctx)?.hostAction
            ? () => {
                setWelcome(false);
                welcomeDone.value = true;
                ctx.hostDrawer.value = true;
              }
            : undefined
        }
        onExample={(text) => {
          setWelcome(false);
          welcomeDone.value = true;
          try {
            store.request(text, 'auto');
          } catch {
            /* 送れなくても、カードは閉じる */
          }
        }}
        onStart={() => {
          setWelcome(false);
          welcomeDone.value = true;
        }}
        onShow={() => {
          setWelcome(false);
          welcomeDone.value = true;
          ctx.abilities.value = true;
        }}
      />
    </>
  );
}
