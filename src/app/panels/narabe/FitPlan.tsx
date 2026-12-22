/**
 * 「おさまり」の札の中身: はみ出したら、少し待って「おさめ方」を測って探し、
 *   - 見つかれば〔紙におさめる〕1 つ（押すと 1 回で当たる。下に、何が変わるか）
 *   - 見つからなければ、正直な文と、結果つきの道（押せない道は「これでも あと 1.1cm」）
 *
 * 決まり:
 * - 画面のポスターの測りもの（ctx.metrics）がいつも正しい。書体が読めきる前（fontsReady = false）は何もしない。
 * - 当てたあとも画面でまだはみ出していれば、その形でもう一度探す（形が変わるので鍵が変わる）。
 *   測った答えが「もうおさまる」なのに画面ではみ出しているとき（測る係と画面のずれ）は、目もりを 1 段進める一手を出す。
 * - 押したあと、形が変わるまでは、もう一度押せない（二度押しで 2 回当てない）。
 */
import { useEffect, useState } from 'preact/hooks';
import type { DesignState } from '../../../contracts/design.ts';
import { changeList, knobLadder, type FitKnobs, type FitOption, type FitPlan } from '../../../poster/fitplan.ts';
import { Icon, Spinner } from '../../../ui/index.ts';
import type { AppContextX } from '../../context.ts';
import { applyOption, applyPlanKnobs, planFor, planKey, plannedFor } from './plan.ts';
import s from './narabe.module.css';

/** はみ出してから探しはじめるまで（ms）。続けてさわっているあいだは探さない */
export const PLAN_DELAY_MS = 400;
/** 測れなかったときに測り直すまで（ms）と、あきらめるまでの回数 */
export const PLAN_RETRY_MS = 1500;
export const PLAN_TRIES = 8;

export type PlanState = 'idle' | 'wait' | 'ready' | 'none' | 'failed';

export interface FitPlanViewModel {
  state: PlanState;
  plan: FitPlan | null;
  /** 当てる目もり（ready のとき） */
  knobs: FitKnobs | null;
  changes: string[];
  /** 目もりの札の下の文を、こちらで言う（札のもとの文「下の一手で…」を出さない） */
  ownSub: boolean;
  meterFix?: { label: string; onClick: () => void; busy?: boolean };
  /** 画面ではまだはみ出しているのに、測った答えはおさまると言っている（ずれ） */
  drift: boolean;
  pending: boolean;
  choose: (o: FitOption) => void;
  overflowCmNow: number;
  /** failed のときの 1 文 */
  note?: string;
}

const NOTE_UNMEASURED = '収める方法を計算できませんでした。「細かく調整」で文字サイズや余白を小さくするか、ブロックの配置を変えてください';
const NOTE_AT_END = '文字サイズと余白はこれ以上小さくできません。ブロックの配置を変えると収まる場合があります';

const knobsOf = (d: DesignState): FitKnobs => ({ typeScale: d.type.scale, density: d.theme.density, figureMaxScale: d.figure.maxScale });

export function useFitPlan(ctx: AppContextX, active: boolean): FitPlanViewModel {
  const { store } = ctx;
  const d = store.design.value;
  const m = ctx.metrics.value;
  const probe = ctx.probe.value;
  const over = active && !!m && m.fontsReady && Number.isFinite(m.overflowY) && m.overflowY > 0;
  const key = planKey(d);
  const [got, setGot] = useState<{ key: string; plan: FitPlan | null; done: boolean; tries: number } | null>(null);
  const [pendingKey, setPendingKey] = useState<string | null>(null);

  useEffect(() => {
    if (!over || !probe) return;
    const cached = plannedFor(ctx, d);
    if (cached) {
      setGot({ key, plan: cached, done: true, tries: 0 });
      return;
    }
    const tries = got?.key === key ? got.tries : 0;
    if (got?.key === key && got.done) return;
    if (got?.key !== key) setGot({ key, plan: null, done: false, tries: 0 });
    let alive = true;
    // 測れなかった（書体を読みこみ中・打ち切られた）ときは、少し待って測り直す。何度も測れなければ、そう言う
    const t = setTimeout(
      () => {
        void planFor(ctx, store.design.peek()).then((plan) => {
          if (!alive || planKey(store.design.peek()) !== key) return;
          if (plan || tries + 1 >= PLAN_TRIES) setGot({ key, plan, done: true, tries: tries + 1 });
          else setGot({ key, plan: null, done: false, tries: tries + 1 });
        });
      },
      tries === 0 ? PLAN_DELAY_MS : PLAN_RETRY_MS,
    );
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [over, key, probe, got?.key === key ? got.tries : -1]);

  // 形が変わったら、押した印を外す。変わらないまま 4 秒たっても外す（当たらなかったとき）
  useEffect(() => {
    if (pendingKey && pendingKey !== key) setPendingKey(null);
  }, [key, pendingKey]);
  useEffect(() => {
    if (!pendingKey) return;
    const t = setTimeout(() => setPendingKey(null), 4000);
    return () => clearTimeout(t);
  }, [pendingKey]);

  const pending = pendingKey === key;
  const choose = (o: FitOption) => {
    if (!(o.fits || o.thenFits) || pending || planKey(store.design.peek()) !== key) return;
    setPendingKey(key);
    applyOption(store, o.apply, ctx.packs.pack.peek());
  };
  const overflowCmNow = m ? Math.round(Math.max(0, m.overflowY) * 0.02646 * 10) / 10 : 0;
  const base: FitPlanViewModel = { state: 'idle', plan: null, knobs: null, changes: [], ownSub: false, drift: false, pending, choose, overflowCmNow };
  if (!over) return base;
  if (!probe) return { ...base, state: 'failed', ownSub: true, note: NOTE_UNMEASURED };
  const cur = got?.key === key ? got : null;
  if (!cur || !cur.done) {
    return { ...base, state: 'wait', meterFix: { label: 'はみ出しを自動調整', onClick: () => undefined, busy: true } };
  }
  const plan = cur.plan;
  if (!plan) return { ...base, state: 'failed', ownSub: true, note: NOTE_UNMEASURED };
  if (plan.fits) {
    let knobs = plan.knobs;
    let drift = false;
    if (plan.changes.length === 0) {
      // 測る係は「もうおさまる」と言うのに、画面ではみ出している。画面を正しいとして、目もりを 1 段進める
      drift = true;
      const next = knobLadder(knobsOf(d), m!.figureScale > 0 ? Math.min(d.figure.maxScale, m!.figureScale) : 0)[0];
      if (!next) return { ...base, state: 'failed', ownSub: true, plan, drift, note: NOTE_AT_END };
      knobs = next;
    }
    const changes = changeList(knobsOf(d), knobs).map((c) => c.text);
    const k = knobs;
    return {
      ...base,
      state: 'ready',
      plan,
      knobs,
      changes,
      drift,
      meterFix: {
        label: 'はみ出しを自動調整',
        busy: pending,
        onClick: () => {
          if (pending || planKey(store.design.peek()) !== key) return;
          setPendingKey(key);
          applyPlanKnobs(store, k);
        },
      },
    };
  }
  return { ...base, state: 'none', plan, ownSub: true };
}

function optionResult(o: FitOption): string {
  if (!o.fits && o.thenFits) return 'このあと「はみ出しを自動調整」で収まります';
  if (!o.fits) return `あと${o.overflowCm.toFixed(1)}cm`;
  if (o.readable) return '収まります';
  if (o.minBodyMm > 0 && o.minBodyMm < 8.95) return `収まります（本文が${o.minBodyMm.toFixed(1)}mmになります）`;
  return `収まります（いちばん小さい文字が${o.minTextMm.toFixed(1)}mmになります）`;
}

export function FitPlanView({ view }: { view: FitPlanViewModel }) {
  if (view.state === 'idle') return null;
  if (view.state === 'wait') {
    return (
      <p class={s.quiet} data-testid="fit-plan-wait">
        <Spinner size={14} />
        収める方法を探しています…
      </p>
    );
  }
  if (view.state === 'failed') {
    return (
      <p class={s.planHead} data-testid="fit-plan-none">
        {view.note ?? NOTE_UNMEASURED}
      </p>
    );
  }
  if (view.state === 'ready') {
    return (
      <p class={s.changes} data-testid="fit-plan-changes">
        {view.changes.map((c, i) => (
          <span class={s.change} key={i}>
            {c}
          </span>
        ))}
      </p>
    );
  }
  const plan = view.plan;
  if (!plan || plan.fits) return null;
  const head =
    plan.best.overflowY > 0
      ? `文字サイズと余白を限界まで小さくしても、あと${plan.best.overflowCm.toFixed(1)}cm収まりません`
      : '文字サイズと余白だけで収めると、文字が小さくなりすぎます';
  return (
    <div class={s.plan} data-testid="fit-plan-options">
      <p class={s.planHead}>{head}</p>
      {plan.options.length > 0 ? (
        <ul class={s.options}>
          {plan.options.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                class={s.option}
                data-option={o.id}
                data-fits={o.fits ? '1' : o.thenFits ? 'then' : '0'}
                data-readable={o.readable ? '1' : '0'}
                data-testid="fit-option"
                aria-disabled={(o.fits || o.thenFits) && !view.pending ? undefined : 'true'}
                onClick={() => view.choose(o)}
              >
                <span class={s.optionLabel}>{o.label}</span>
                <span class={s.optionResult}>
                  {o.fits && o.readable ? <Icon name="check" size={13} stroke={3} /> : null}
                  {optionResult(o)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p class={s.quiet}>ブロックの配置を変えると収まる場合があります</p>
      )}
    </div>
  );
}
