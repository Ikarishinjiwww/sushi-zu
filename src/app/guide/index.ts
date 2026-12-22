/**
 * 案内（いまやること・初回ヒント・みんなの♡）の外への口。画面の側は、ここだけを使えばよい。
 *
 *   const g = useGuide(ctx);   // { step, tasks, now, done, hint, model }
 *
 * - 中は computed。store の signal・AppContext の signal・手元の印が変われば、勝手に作り直される。
 * - 手元の印（見たタイトル案・スタイルのプレビュー・離れて見た・部分ごとの調整）と初回ヒントのきっかけは、
 *   AppContext の動き（trying・distance・tool・pickedPart・panel・history）から、ここで自動で拾う（watchGuide）。
 *   画面の側が mark… を呼び忘れても、チェックが止まったままにならないように。
 * - 同じ ctx には同じもの（guideFor）。いくつの部品が useGuide を呼んでも、見はりは 1 つだけ動く。
 */
import { computed, effect, signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import type { AppContext } from '../../contracts/app.ts';
import { appliedToAll } from '../room/events.ts';
import { readFacts } from './facts.ts';
import type { GuideFacts } from './facts.ts';
import { hintDef, nextHint } from './hints.ts';
import type { HintDef, HintEvent, HintId } from './hints.ts';
import { createGuideLocal } from './local.ts';
import type { GuideLocal, KeyValue, OrientationFit } from './local.ts';
import { stepInfo } from './steps.ts';
import type { StepInfo } from './steps.ts';
import { guideNow, nowTask, stepDone, tasksFor } from './tasks.ts';
import type { GuideTask, Outlook } from './tasks.ts';

export * from './steps.ts';
export * from './tasks.ts';
export * from './hints.ts';
export * from './likes.ts';
export * from './local.ts';
export * from './facts.ts';

export interface GuideModel {
  readonly local: GuideLocal;
  readonly facts: ReadonlySignal<GuideFacts>;
  readonly step: ReadonlySignal<StepInfo>;
  readonly tasks: ReadonlySignal<GuideTask[]>;
  readonly now: ReadonlySignal<GuideTask | null>;
  readonly done: ReadonlySignal<boolean>;
  /** アプリの根に付ける data-guide-now の値 */
  readonly guideNow: ReadonlySignal<string | null>;
  /** いま出しておく初回ヒント（無ければ null） */
  readonly hint: ReadonlySignal<HintDef | null>;
  /** ヒントを動かすできごとを伝える（画面の側は、ふつう 'action' と 'close' だけ呼べばよい） */
  event(e: HintEvent): void;
  /** 見はりを始める。止める関数を返す（数えていて、最後の 1 つが止めたときに止まる） */
  retain(): () => void;
}

const models = new WeakMap<object, GuideModel>();

/** その ctx の案内（同じ ctx には同じもの）。opts はテストで置き場を差しかえるためのもの */
export function guideFor(ctx: AppContext, opts?: { session?: KeyValue | null; local?: KeyValue | null }): GuideModel {
  const had = models.get(ctx);
  if (had) return had;
  const local = createGuideLocal(ctx.store.roomId, opts);
  const showing = signal<HintId | null>(null);
  const facts = computed(() => readFacts(ctx, local));
  const tasks = computed(() => tasksFor(facts.value.step, facts.value));
  const event = (e: HintEvent) => {
    try {
      const cur = showing.peek();
      const next = nextHint(e, local.hintsSeen.peek(), cur);
      if (next === cur) return;
      showing.value = next;
      // 出した瞬間に「見た」にする（1 回見たら、もう出ない）
      if (next) local.markHintSeen(next);
    } catch {
      /* ヒントが出ないだけ。画面は落とさない */
    }
  };
  let users = 0;
  let stop: (() => void) | null = null;
  const model: GuideModel = {
    local,
    facts,
    step: computed(() => stepInfo(facts.value.step)),
    tasks,
    now: computed(() => nowTask(tasks.value)),
    done: computed(() => stepDone(tasks.value)),
    guideNow: computed(() => guideNow(tasks.value)),
    hint: computed(() => hintDef(showing.value)),
    event,
    retain() {
      users += 1;
      if (users === 1) stop = watchGuide(ctx, local, event);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        users -= 1;
        if (users === 0 && stop) {
          stop();
          stop = null;
        }
      };
    },
  };
  models.set(ctx, model);
  return model;
}

/**
 * AppContext の動きから、手元の印とヒントのきっかけを拾う。止める関数を返す。
 * - プレビューが始まった: タイトル案なら markTitleSeen、スタイルなら markThemePreviewed。ヒント 'preview-shown'
 * - 「離れて見る」（distance が 'fit' 以外）: markDistanceUsed。ヒント 'distance-opened'
 * - 部分ごとの調整（舞台の道具が 'style'、または部分を選んだ）: markPartsOpened。ヒント 'parts-opened'
 * - 自分が全員に反映した（履歴に自分の新しい記録が増え、events.ts の appliedToAll がそう言う）: ヒント 'applied'
 * - スタイルのパネルが開いた: ヒント 'like-visible'。イラストのパネルでレーンに 1 つ以上: ヒント 'lane-filled'
 */
export function watchGuide(ctx: AppContext, local: GuideLocal, event: (e: HintEvent) => void): () => void {
  const offs: (() => void)[] = [];
  const guard = (fn: () => void) => () => {
    try {
      fn();
    } catch {
      /* 拾えなかっただけ */
    }
  };

  let lastTrying: unknown = ctx.trying.peek();
  offs.push(
    effect(
      guard(() => {
        const t = ctx.trying.value;
        if (t === lastTrying) return;
        const wasOff = !lastTrying;
        lastTrying = t;
        if (!t) return;
        const p = t.patch ?? {};
        if (typeof p.titleVariant === 'string') local.markTitleSeen(p.titleVariant);
        if (p.theme) local.markThemePreviewed();
        if (wasOff) event('preview-shown');
      }),
    ),
  );

  offs.push(
    effect(
      guard(() => {
        const d = ctx.distance.value;
        if (d && d !== 'fit') {
          local.markDistanceUsed();
          event('distance-opened');
        }
      }),
    ),
  );

  offs.push(
    effect(
      guard(() => {
        const open = ctx.tool.value === 'style' || ctx.pickedPart.value !== null;
        if (open) {
          local.markPartsOpened();
          event('parts-opened');
        }
      }),
    ),
  );

  // 見はりを始めた時に、もうあった記録は数えない（読みこみ直したときに、昔の反映でヒントを出さない）
  const known = new Set(ctx.store.history.peek().map((h) => `${h.id}:${h.label}`));
  offs.push(
    effect(
      guard(() => {
        const list = ctx.store.history.value;
        const top = list[0];
        if (!top) return;
        const k = `${top.id}:${top.label}`;
        if (known.has(k)) return;
        known.add(k);
        if (top.by !== ctx.store.uid) return;
        const appliedAt = (ctx as { appliedAt?: { current?: number } }).appliedAt?.current ?? 0;
        if (appliedToAll(top, appliedAt, Date.now())) event('applied');
      }),
    ),
  );

  offs.push(
    effect(
      guard(() => {
        const panel = ctx.panel.value;
        if (panel === 'funiki') event('like-visible');
        if (panel === 'sushi' && ctx.store.assets.value.length > 0) event('lane-filled');
      }),
    ),
  );

  return () => {
    for (const off of offs.splice(0)) {
      try {
        off();
      } catch {
        /* もう外れている */
      }
    }
  };
}

/**
 * レイアウトのパネルが測った向きの見こみを入れる口。outlook は orientationOutlook(...) の答え（null = まだ分からない）。
 * 入りきらない（ok が false）= 'over'、2 段階以上小さくなる = 'tight'、それ以外 = 'fits'。
 */
export function reportOrientationFit(ctx: AppContext, o: 'landscape' | 'portrait', outlook: Outlook | null | undefined): void {
  try {
    const fit: OrientationFit = !outlook ? 'unknown' : !outlook.ok ? 'over' : (outlook.steps ?? 0) >= 2 ? 'tight' : 'fits';
    guideFor(ctx).local.setOrientationFit(o, fit);
  } catch {
    /* 案内が少し古いままになるだけ */
  }
}

/** 画面の側の 1 つの口。部品の中で呼ぶ（読んだ signal が変われば描き直される） */
export function useGuide(ctx: AppContext): {
  step: StepInfo;
  tasks: GuideTask[];
  now: GuideTask | null;
  done: boolean;
  hint: HintDef | null;
  model: GuideModel;
} {
  const model = guideFor(ctx);
  useEffect(() => model.retain(), [model]);
  return { step: model.step.value, tasks: model.tasks.value, now: model.now.value, done: model.done.value, hint: model.hint.value, model };
}
