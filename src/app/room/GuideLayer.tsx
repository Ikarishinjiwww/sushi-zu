/**
 * 案内の土台（案内の設計 2〜4 章）。パソコンの部屋に 1 つだけ置く。
 *
 * - アプリの根（.ui-root）に data-guide-now を付ける。「いま」の行の押す場所が、静かに光る。
 *   自分だけほかのステップのパネルを開いているあいだは付けない（そのパネルに、光る相手がいない）。
 *   ホストで、必須の行が全部できたら「次のステップへ」を光らせる。
 * - 最初の 1 回だけのヒント（CoachTip）。何か操作したら消える（pointerdown / keydown を拾って 'action'）。
 * - ステップが変わった瞬間のカード（StepCard）。全員の画面。開いたときのステップでは出さない。
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { MissionId } from '../../contracts/room.ts';
import { CoachTip, StepCard } from '../../ui/index.ts';
import type { Box } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import { STEP_CARD_MS, stepCard, stepInfo, useGuide } from '../guide/index.ts';
import type { StepCard as StepCardData } from '../guide/index.ts';
import { guideNowFor } from './lines.ts';

/**
 * ヒントの吹き出しを、どちら側に出すか（相手と、そのとなりの押せるものをふさがない側）。
 * パネルの中の相手（♡・イラスト一覧）は左（舞台の側）。右上の「元に戻す」は下。舞台の右の縦の帯は左。
 * 「全員に反映」は舞台の左下の帯の中なので上（ポスターの上にかかるが、押すものはない）。
 */
const HINT_SIDE: Record<string, ('top' | 'bottom' | 'left' | 'right')[]> = {
  like: ['left', 'bottom'],
  lane: ['left', 'top'],
  // 下に出すと、パネルの見出しにかぶる。左（バーのメンバーの並びの上）に出す
  undo: ['left', 'bottom'],
  zoom: ['left', 'bottom'],
  'apply-all': ['top', 'right'],
  poster: ['top', 'bottom'],
};

/** パネルの中の相手。吹き出しは、パネルと舞台の縦の帯の外（ポスターの上）に出す（一覧のカードやボタンをふさがない） */
const IN_PANEL = new Set(['like', 'lane']);

/**
 * パネルの中の相手のための、指す四角: 相手と同じ高さで、左はパネルの左のふち。
 * これを左に出せば、吹き出しはパネルの外（舞台の上）に出て、矢印はパネルのふちの、相手の高さを指す。
 * 相手が画面に無ければ null（吹き出しも出ない: 光る相手が無いのに指さない）。出ているあいだだけ追いかける。
 */
function useOutsideAnchor(target: string | null): Box | null | undefined {
  const [box, setBox] = useState<Box | null>(null);
  const on = !!target && IN_PANEL.has(target);
  useEffect(() => {
    if (!on || !target) return;
    let raf = 0;
    let last = '';
    const tick = () => {
      let b: Box | null = null;
      try {
        for (const el of Array.from(document.querySelectorAll<HTMLElement>(`.ui-root [data-guide="${CSS.escape(target)}"]`))) {
          if (el.closest('.ui-poster-slot')) continue;
          const r = el.getBoundingClientRect();
          const slot = el.closest<HTMLElement>('[data-testid=panel-slot]')?.getBoundingClientRect();
          if (!slot || r.width <= 0 || r.height <= 0 || r.bottom < slot.top || r.top > slot.bottom) continue;
          // 上に貼りついた切りかえ（タブ）の下などに隠れている相手は、指さない（矢印の先に何も無くなる）
          const cy = Math.min(Math.max(r.top + r.height / 2, slot.top + 1), slot.bottom - 1);
          const hit = document.elementFromPoint(r.left + Math.min(r.width / 2, 40), cy);
          if (!hit || !(el === hit || el.contains(hit) || hit.contains(el))) continue;
          // 舞台の右のふちの縦の帯（拡大・全体表示…）もふさがないよう、その左から
          const rail = document.querySelector<HTMLElement>('[data-testid=stage-controls]')?.getBoundingClientRect();
          const left = rail && rail.width > 0 && rail.left < slot.left ? rail.left : slot.left;
          b = { x: left, y: r.top, w: Math.max(1, r.right - left), h: r.height };
          break;
        }
      } catch {
        b = null;
      }
      const k = b ? `${Math.round(b.x)},${Math.round(b.y)},${Math.round(b.w)},${Math.round(b.h)}` : '';
      if (k !== last) {
        last = k;
        setBox(b);
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [on, target]);
  return on ? box : undefined;
}

export function GuideLayer({ ctx }: { ctx: AppContextX }) {
  const g = useGuide(ctx);
  const { store } = ctx;
  const mission: MissionId = store.meta.value?.mission ?? 'lobby';
  const now = guideNowFor({ now: g.model.guideNow.value, done: g.done, isHost: store.isHost.value, mission, viewing: ctx.panel.value });
  const anchor = useRef<HTMLSpanElement>(null);

  // 根に「いま」を付ける（根は main.tsx の UiRoot。ここからは属性だけを書く）
  useEffect(() => {
    const root = anchor.current?.closest<HTMLElement>('.ui-root');
    if (!root) return;
    if (now) root.setAttribute('data-guide-now', now);
    else root.removeAttribute('data-guide-now');
  }, [now]);
  useEffect(
    () => () => {
      anchor.current?.closest<HTMLElement>('.ui-root')?.removeAttribute('data-guide-now');
    },
    [],
  );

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

  // ステップが変わった瞬間のカード（開いたときのステップでは出さない）
  const [card, setCard] = useState<StepCardData | null>(null);
  const last = useRef<MissionId | null>(store.meta.peek()?.mission ?? null);
  useEffect(() => {
    if (last.current === null) {
      last.current = mission;
      return;
    }
    if (mission === last.current) return;
    last.current = mission;
    setCard(stepCard(stepInfo(mission)));
  }, [mission]);

  const me = store.members.value.find((m) => m.uid === store.uid);
  const hint = g.hint;
  const outside = useOutsideAnchor(hint?.target ?? null);

  return (
    <>
      <span ref={anchor} hidden data-testid="guide-layer" data-guide-now-value={now ?? ''} />
      <CoachTip
        open={!!hint && outside !== null}
        text={hint?.text ?? ''}
        target={hint?.target}
        anchor={outside ?? undefined}
        prefer={outside ? ['left'] : hint ? HINT_SIDE[hint.target] : undefined}
        onClose={() => g.model.event('close')}
      />
      <StepCard card={card} ms={STEP_CARD_MS} sushi={me?.avatar} onClose={() => setCard(null)} />
    </>
  );
}
