/**
 * 案内の土台（作り直し 2）。パソコンの部屋に 1 つだけ置く。
 * - 最初の 1 回だけのヒント（CoachTip）。舞台の左下の決まった帯に出し、相手を光らせる。何か操作したら消える。
 * - ステップの切りかわりのカードと「いま」の光は、もう出さない（タブはだれでも・いつでも開ける）。
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { CoachTip, WelcomeCard } from '../../ui/index.ts';
import type { Box } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import { useGuide } from '../guide/index.ts';
import { welcomeDone } from './welcome.ts';
import { askOffReason } from '../ask/offReason.ts';

/** はじめのカードの、押せる例（押すとそのまま送る） */
const WELCOME_EXAMPLES = ['夜の回転ずしみたいに', '図をもっと目立たせて', 'えびの握りのイラスト'];
import { voteTrialOf } from '../guide/voteTrial.ts';

/**
 * 最初のヒントの出し場所は、舞台の左下の決まった帯だけ（お知らせ・プレビューの帯の、すぐ上）。
 * 押す物・読む物（次のステップへ・パネルの見出し・イラストの帯）の上に出さないため。相手は光らせて結ぶ（矢印では指さない）。
 */
function useBandAnchor(open: boolean): Box | null {
  const [box, setBox] = useState<Box | null>(null);
  useEffect(() => {
    if (!open) {
      setBox(null);
      return;
    }
    let raf = 0;
    let last = '';
    const tick = () => {
      let b: Box | null = null;
      try {
        const stage = document.querySelector<HTMLElement>('[data-testid=stage]');
        if (stage) {
          const r = stage.getBoundingClientRect();
          const reserve = parseFloat(getComputedStyle(stage).getPropertyValue('--ui-stage-reserve-bottom')) || 82;
          let top = r.bottom - reserve + 8;
          // プレビューの帯・お知らせが左下にあれば、その上
          for (const sel of ['[data-testid=try-bar]', '[data-ui-notices] [role=status]']) {
            for (const el of Array.from(stage.querySelectorAll<HTMLElement>(sel))) {
              const er = el.getBoundingClientRect();
              if (er.height > 0 && er.left < r.left + r.width / 2) top = Math.min(top, er.top - 4);
            }
          }
          b = { x: r.left + 16, y: top, w: 280, h: 1 };
        }
      } catch {
        b = null;
      }
      const k = b ? `${Math.round(b.x)},${Math.round(b.y)}` : '';
      if (k !== last) {
        last = k;
        setBox(b);
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [open]);
  return box;
}

/** ヒントの相手を、出ているあいだだけ光らせる（data-guide-glow） */
function useGlowTarget(target: string | null) {
  useEffect(() => {
    if (!target) return;
    const els = Array.from(document.querySelectorAll<HTMLElement>(`.ui-root [data-guide="${CSS.escape(target)}"]`)).filter((el) => !el.closest('.ui-poster-slot'));
    for (const el of els) el.setAttribute('data-guide-glow', 'on');
    return () => {
      for (const el of els) el.removeAttribute('data-guide-glow');
    };
  }, [target]);
}

export function GuideLayer({ ctx }: { ctx: AppContextX }) {
  const g = useGuide(ctx);
  const { store } = ctx;
  const anchor = useRef<HTMLSpanElement>(null);

  // 何か操作したら、出ているヒントを消す（ヒントそのものの中の操作は数えない）
  useEffect(() => {
    const on = (e: Event) => {
      const t = e.target as Element | null;
      if (t && typeof t.closest === 'function' && t.closest('[data-testid=coach-tip]')) return;
      if (e instanceof KeyboardEvent && (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta' || e.key === 'Tab')) return;
      if (!g.model.hint.peek()) return;
      g.model.event('action');
    };
    window.addEventListener('pointerdown', on, true);
    window.addEventListener('keydown', on, true);
    return () => {
      window.removeEventListener('pointerdown', on, true);
      window.removeEventListener('keydown', on, true);
    };
  }, [g.model]);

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

  const hint = welcome ? null : g.hint;
  // 届いているアドバイス（いちばん新しいもの）
  const adviceId = (() => {
    const all = Object.values(store.options.value ?? {}).filter((o) => o && o.advice && !o.refused && o.cards.length > 0);
    all.sort((a, b) => b.at - a.at);
    return all[0]?.reqId ?? null;
  })();
  const band = useBandAnchor(!!hint);
  useGlowTarget(hint?.target ?? null);
  // タイトル・向きのプレビュー（投票で決めるもの）では、帯に「全員に反映」が無い。そこにあるボタンの名前で言う
  // プレビューをやめたあとも、出ているあいだは同じ文のまま（帯が消えたとたんに、別のボタンの名前に変わらない）
  const voteSeen = useRef<boolean | null>(null);
  const tryingNow = ctx.trying.value;
  if (hint?.id !== 'preview') voteSeen.current = null;
  else if (tryingNow) voteSeen.current = !!voteTrialOf(tryingNow);
  const vote = hint?.id === 'preview' && voteSeen.current;
  const hintText = !hint
    ? ''
    : vote
      ? store.isHost.value
        ? 'いまは自分の画面だけのプレビューです。「この案に決定」で、全員のポスターが変わります'
        : 'いまは自分の画面だけのプレビューです。良ければ「この案に投票」を押します'
      : hint.text;

  return (
    <>
      <span ref={anchor} hidden data-testid="guide-layer" />
      <CoachTip
        open={!!hint && !!band}
        text={hintText}
        target={hint?.target}
        anchor={band ?? undefined}
        prefer={['top']}
        noArrow
        onClose={() => g.model.event('close')}
      />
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
