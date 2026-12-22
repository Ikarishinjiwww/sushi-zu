/**
 * ステップ 3「レイアウト」。
 *   見出し → だれが決めるか →「いまやること」（はみ出しを自動調整 のボタンの中身はここ）
 *   → 用紙の向き（2 枚のカード。選ぶ前に、測った見こみ: 標準／小さくなる／入りきらない）
 *   → 用紙に収まるか（目もり。はみ出したら、測って見つけた直し方）
 *   → 細かく調整（ふだんは閉じる: 文字サイズ・余白・図のサイズ・シール欄・最初のレイアウトに戻す）
 * ホストには、下に「『横向き』に決定」。片方の向きに文章が入りきらないと分かったら、投票も決定も出さない
 * （入りきらない向きはプレビューだけできる。「いまやること」は 1 行の ✓ に替わる）。
 * 舞台は、このパネルのあいだ「レイアウト」の道具（ブロックをドラッグで動かす・境目を引く）。
 */
import { useComputed } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { PanelComponent } from '../../../contracts/app.ts';
import { FIGURE_SCALE, TYPE_SCALE, normalizeLayout } from '../../../contracts/design.ts';
import type { DesignState, LayoutPreset, Orientation } from '../../../contracts/design.ts';
import { READABLE_MM } from '../../../contracts/poster.ts';
import type { SushiAvatar } from '../../../contracts/room.ts';
import { presetFor } from '../../../presets/layouts.ts';
import { AvatarStack, Badge, Button, Card, Dialog, FitMeter, Icon, LayoutSketch, MiniSheet, OutlookBadge, PanelSection, PanelShell, Spinner, Stepper, Switch, TabAbilities } from '../../../ui/index.ts';
import type { AppContextX } from '../../context.ts';
import { fitFor, fittingKey, overflowOf, stepAt, tryPreset } from '../../ask/look.ts';
import { ThumbOrSketch, thumbDesign, useThumb, useVisible } from '../../ask/preview.tsx';
import { estimateBoxes } from '../../ask/sketch.ts';
import { guideFor, isOrientationDecided, orientationOutlook, reportOrientationFit, sharedMetrics } from '../../guide/index.ts';
import type { Outlook } from '../../guide/index.ts';
import { DENSITY, FIGURE_STEP, bodyMm, densityText, figureStepper, figureText, fitTolerance, growCandidate, overflowCm, round2, snapTo } from './fix.ts';
import { FitPlanView, useFitPlan } from './FitPlan.tsx';
import { LayoutTypes } from './LayoutTypes.tsx';
import { applyPresetWith, planFor } from './plan.ts';
import { decideHooks } from '../../guide/voteTrial.ts';
import type { FitKnobs } from '../../../poster/fitplan.ts';
import s from './narabe.module.css';

export const ORIENT_NAME: Record<Orientation, string> = { landscape: '横向き', portrait: '縦向き' };
const ORIENT_SHORT: Record<Orientation, string> = { landscape: '横', portrait: '縦' };
const ORIENTS: Orientation[] = ['landscape', 'portrait'];
export const CHANGE_NOTE = 'ブロックの並びは、この向きの標準に戻ります。スタイルとイラストはそのままです';

/** 確認の窓の文: 当たる形（文字の大きさ）と合わせる。測れていないあいだ・収まらないときは、並びのことだけ */
function changeNote(m: { knobs: { typeScale: number } | null; checking: boolean }): string {
  if (m.checking || !m.knobs) return CHANGE_NOTE;
  return `${CHANGE_NOTE}。本文の文字は${bodyMm(m.knobs.typeScale)}mmになります`;
}

/**
 * その向きで当てるレイアウト。探し方はここ 1 か所だけ: 内容包が向きごとの並べ方を持っていればそれ、
 * 無ければ組み込みのその向きの 1 つ（presetFor。たて用に描き直した内容を、内容包だけで差しかえられるように）。
 */
export function presetForOrientation(ctx: AppContextX, o: Orientation): LayoutPreset {
  return presetFor(ctx.packs.pack.value, o);
}

const sameLayout = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function presetIsCurrent(d: DesignState, p: LayoutPreset): boolean {
  return d.orientation === p.orientation && sameLayout(d.layout, normalizeLayout(p.layout, d.layout));
}

/** 編集できないときの 1 行 */
export function readOnlyReason(ctx: AppContextX): string | null {
  const { store } = ctx;
  if (store.canEdit.value) return null;
  if (!store.me.value) return 'ルームに参加すると編集できます';
  if (store.meta.value?.locked) return 'ホストがロック中です。編集はできません';
  return 'いまは閲覧のみです';
}

// ───── 向きの見こみ ─────

/**
 * 見こみを測るときと、カードを押してプレビューするときの文字の大きさの始まり。どちらも「標準（1）」から下に探す
 * （そうしないと、たて向きの組み込みの倍率 0.85 から探して、もっと大きく入るのに「かなり小さい」と言ってしまう）。
 */
export const OUTLOOK_START = 1;

/** 向きのカードで選ぶもの = その向きの組み込みのレイアウトを、標準の文字から探して当てる */
export function presetForCard(p: LayoutPreset): LayoutPreset {
  return { ...p, type: { scale: OUTLOOK_START } };
}

/** 見こみを測るデザイン（その向きのレイアウトを、標準の文字で。絵は高さに効かないので外す） */
export function outlookDesign(d: DesignState, p: LayoutPreset): DesignState {
  return {
    ...d,
    orientation: p.orientation,
    layout: normalizeLayout(p.layout, d.layout),
    figure: p.figure ?? d.figure,
    type: { scale: OUTLOOK_START },
    stickers: {},
    slots: {},
  };
}

/**
 * カードに出す見こみの文。強さ（色）は orientationOutlook のまま、文は短く、測った本文の大きさ（mm）で言う
 * （プレビューの帯の「文字10.6→9.5mm」と同じ物差し。せまいカードで 4 行に折り返さないように）。
 */
export function outlookForCard(o: Outlook | null, typeScale: number | null): Outlook | null {
  if (!o) return null;
  if (!o.ok || typeScale === null) return o;
  const mm = bodyMm(typeScale);
  // mm だけでは良いか悪いか分からないので、言葉を先に。読める下限（本文 9mm）まで下がったら、そう言う
  if (!o.steps) return { ...o, text: `文字サイズ：標準（${mm}mm）` };
  if (o.steps === 1) return { ...o, text: `文字が少し小さめ（${mm}mm）` };
  const floor = Number(mm) <= READABLE_MM.body + 0.05;
  return { ...o, text: floor ? `読める下限の文字（${mm}mm）` : `文字が小さめ（${mm}mm）` };
}

/** 片方の向きだけが入りきらないとき、その向き（両方入りきらない・分からないときは null） */
export function overOrientation(outlooks: Partial<Record<Orientation, Outlook | null>>): Orientation | null {
  const l = outlooks.landscape;
  const p = outlooks.portrait;
  if (!l || !p) return null;
  if (!l.ok && p.ok) return 'landscape';
  if (!p.ok && l.ok) return 'portrait';
  return null;
}

interface MeasuredOutlook {
  outlook: Outlook | null;
  typeScale: number | null;
  /** 当てる目もり（文字・余白・図）。「はみ出しを自動調整」と同じ答え。文字だけで収まるときは density・figure はいまのまま */
  knobs: FitKnobs | null;
  checking: boolean;
}
type OutlookAns = { outlook: Outlook | null; typeScale: number | null; knobs: FitKnobs | null };

/** いちばん新しい見こみの目もり（カードのプレビューも、同じ答えで見せるため） */
const lastKnobs: Partial<Record<Orientation, FitKnobs | null>> = {};

/** 2 つの向きの見こみを、いまの内容とスタイルで測る（少し待ってから。形が変わったら測り直す） */
function useOutlooks(ctx: AppContextX): Record<Orientation, MeasuredOutlook> {
  const { store } = ctx;
  const d = store.design.value;
  const probe = ctx.probe.value;
  const pack = ctx.packs.pack.value;
  const designs = useMemo(() => ORIENTS.map((o) => presetForOrientation(ctx, o)).map((p) => ({ p, design: outlookDesign(d, p) })), [d, pack]);
  const key = useMemo(() => JSON.stringify(designs.map((x) => x.design)), [designs]);
  const [got, setGot] = useState<{ key: string; pack: unknown; by: Partial<Record<Orientation, OutlookAns>> } | null>(null);
  useEffect(() => {
    if (!probe) return;
    if (got?.key === key && got.pack === pack) return;
    let alive = true;
    const t = setTimeout(() => {
      void (async () => {
        const by: Partial<Record<Orientation, OutlookAns>> = {};
        for (const { p, design } of designs) {
          const ans = await fitFor(ctx, design, `narabe-outlook-${p.orientation}`);
          if (!alive || ans === 'cancelled') return;
          if (ans && !ans.fits) {
            // 文字だけでは収まらないときは、「はみ出しを自動調整」と同じ答え（余白と図も動かす）で見る。
            // そうしないと、台紙のあるスタイルの縦などで「入りきりません」と悲観の側にうそを言う
            const plan = await planFor(ctx, design);
            if (!alive) return;
            if (plan && plan.fits) {
              by[p.orientation] = { outlook: orientationOutlook({ typeScale: plan.knobs.typeScale, fits: true }, OUTLOOK_START), typeScale: plan.knobs.typeScale, knobs: plan.knobs };
              continue;
            }
          }
          by[p.orientation] = {
            outlook: ans ? orientationOutlook(ans, OUTLOOK_START) : null,
            typeScale: ans ? ans.typeScale : null,
            knobs: ans && ans.fits ? { typeScale: ans.typeScale, density: design.theme.density, figureMaxScale: design.figure.maxScale } : null,
          };
        }
        if (alive) setGot({ key, pack, by });
      })();
    }, 500);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [key, probe, pack]);

  const fresh = got && got.key === key && got.pack === pack ? got.by : null;
  // 案内（いまやること）にも、測った答えを入れる。分からないあいだは 'unknown'
  useEffect(() => {
    for (const o of ['landscape', 'portrait'] as const) {
      reportOrientationFit(ctx, o, fresh?.[o]?.outlook ?? null);
      lastKnobs[o] = fresh?.[o]?.knobs ?? null;
    }
  }, [fresh]);
  const one = (o: Orientation): MeasuredOutlook => ({
    outlook: fresh?.[o]?.outlook ?? null,
    typeScale: fresh?.[o]?.typeScale ?? null,
    knobs: fresh?.[o]?.knobs ?? null,
    checking: !!probe && !fresh,
  });
  return { landscape: one('landscape'), portrait: one('portrait') };
}

// ───── 向きのカード ─────

/** 組み込みのレイアウトの i 番目をプレビューする（プレビューの帯の ‹ › で前・次へ） */
export function tryPresetAt(ctx: AppContextX, i: number): void {
  const o = ORIENTS[i];
  if (!o) return;
  // 見こみと同じ答え（文字・余白・図）で見せる。帯の主ボタンは、メンバー「この案に投票」・ホスト「この案に決定」
  const base = presetForCard(presetForOrientation(ctx, o));
  const k = lastKnobs[o] ?? null;
  const preset: LayoutPreset = k ? { ...base, type: { scale: k.typeScale }, figure: { ...(base.figure ?? ctx.store.design.peek().figure), maxScale: k.figureMaxScale } } : base;
  void tryPreset(ctx, preset, stepAt(i, ORIENTS.length, (j) => tryPresetAt(ctx, j)), {
    density: k?.density,
    vote: { kind: 'orientation', value: o },
    decide: () => decideHooks.orientation?.(o),
  });
}

function OrientationCard({
  ctx,
  preset,
  voters,
  mine,
  measured,
  over,
  showVote,
  decided,
}: {
  ctx: AppContextX;
  preset: LayoutPreset;
  voters: { kind: SushiAvatar; name: string }[];
  mine: boolean;
  measured: MeasuredOutlook;
  /** この向きには文章が入りきらない（もう片方は入る）。選べない見た目にする */
  over: boolean;
  showVote: boolean;
  decided: boolean;
}) {
  const { store } = ctx;
  const d = store.design.value;
  const host = useRef<HTMLDivElement>(null);
  const visible = useVisible(host);
  const design = useMemo(
    () => thumbDesign(d, { orientation: preset.orientation, layout: normalizeLayout(preset.layout, d.layout), type: { scale: measured.typeScale ?? OUTLOOK_START }, figure: preset.figure ?? d.figure }),
    [d, preset, measured.typeScale],
  );
  const thumb = useThumb(ctx, design, visible);
  const current = d.orientation === preset.orientation;
  const t = ctx.trying.value;
  const trying = !!t && t.patch.orientation === preset.orientation && !!t.patch.layout;
  const busy = fittingKey(ctx).value === `preset:${preset.id}`;
  const boxes = useMemo(() => estimateBoxes(preset.layout, preset.orientation).map((b) => ({ ...b, strong: b.block === 'title', figure: b.block === 'kekka' })), [preset]);
  const name = ORIENT_NAME[preset.orientation];
  // 適用中の向きは、見こみではなく、いまの本当の大きさと収まりを言う（細かく調整の mm と同じ物差し）
  const m = sharedMetrics(ctx);
  // はみ出しているあいだは、見こみ（自動調整で入る大きさ）のまま。はみ出しは下の目もりが言う
  const nowOutlook =
    current && !t && m && m.fontsReady && Number.isFinite(m.overflowY) && m.overflowY <= 0
      ? outlookForCard(orientationOutlook({ typeScale: d.type.scale, fits: true }, OUTLOOK_START), d.type.scale)
      : null;

  const onTry = () => {
    if (trying || current) {
      ctx.stopTrying();
      return;
    }
    tryPresetAt(ctx, ORIENTS.indexOf(preset.orientation));
  };

  return (
    <div ref={host} class={s.orient} data-preset={preset.id} data-orientation={preset.orientation} data-over={over ? 'true' : undefined} data-testid="preset-card">
      <Card
        media={
          <div class={s.media}>
            <MiniSheet orientation={preset.orientation}>
              <ThumbOrSketch src={thumb.url} onBroken={thumb.broken} sketch={<LayoutSketch boxes={boxes} orientation={preset.orientation} />} />
            </MiniSheet>
            {voters.length > 0 && showVote && (
              <span class={s.voters} data-testid="preset-voters">
                <AvatarStack people={voters} size={22} max={4} />
              </span>
            )}
            {busy && (
              <span class={s.busy} aria-hidden="true">
                <Spinner size={20} />
              </span>
            )}
          </div>
        }
        // 「決定」「適用中」の札は、小さい絵の上に重ねず、名前の行に置く（絵のタイトルを隠さない）
        title={
          <span class={s.nameRow}>
            <span>{name}</span>
            {decided ? <Badge tone="ok">決定</Badge> : trying ? <Badge tone="info">プレビュー中</Badge> : current ? <Badge tone="neutral">適用中</Badge> : null}
          </span>
        }
        sub={
          <span class={s.outlook} data-testid="outlook">
            {nowOutlook || measured.outlook ? (
              <OutlookBadge outlook={nowOutlook ?? outlookForCard(measured.outlook, measured.typeScale)} class={s.badge} />
            ) : measured.checking ? (
              <span class={s.checking} data-testid="outlook-checking">
                <Spinner size={12} />
                確認中です
              </span>
            ) : null}
          </span>
        }
        selected={trying}
        onSelect={onTry}
        selectLabel={`${name}をプレビュー`}
        actions={
          showVote ? (
            <Button
              size="sm"
              variant="plain"
              class={mine ? s.voted : undefined}
              icon={mine ? 'check' : 'vote'}
              onClick={() => {
                // 「投票済み」をもう一度押すと取り消す（黙って取り消さない）
                if (mine) {
                  store.vote('orientation', null);
                  ctx.toast({ text: '投票を取り消しました', tone: 'info', ttl: 3000 });
                } else store.vote('orientation', preset.orientation);
              }}
              title={mine ? '押すと取り消します' : undefined}
              disabled={!store.me.value || decided}
              data-testid="preset-vote"
            >
              {mine ? '投票済み' : '投票する'}
            </Button>
          ) : undefined
        }
      />
    </div>
  );
}

// ───── パネル ─────

function useVoters(ctx: AppContextX) {
  const { store } = ctx;
  return useComputed(() => {
    const votes = store.votes.value.orientation ?? {};
    const by: Record<string, { kind: SushiAvatar; name: string }[]> = {};
    for (const m of store.members.value) {
      const v = votes[m.uid];
      if (v === 'landscape' || v === 'portrait') (by[v] ??= []).push({ kind: m.avatar, name: m.name });
    }
    const mine = votes[store.uid];
    return { by, mine: mine === 'landscape' || mine === 'portrait' ? mine : null };
  }).value;
}

/** ホストが決める向き: プレビュー中の向き → 票の多い向き（同数なら、いまの向き）→ いまの向き。入りきらない向きは選ばない */
export function orientationTarget(by: Partial<Record<Orientation, readonly unknown[]>>, trying: Orientation | null, current: Orientation, over: Orientation | null): Orientation {
  const ok = (o: Orientation) => o !== over;
  if (trying && ok(trying)) return trying;
  const l = by.landscape?.length ?? 0;
  const p = by.portrait?.length ?? 0;
  const top: Orientation | null = l > p ? 'landscape' : p > l ? 'portrait' : null;
  if (top && ok(top)) return top;
  if (ok(current)) return current;
  return current === 'landscape' ? 'portrait' : 'landscape';
}


const Narabe: PanelComponent = ({ ctx: c }) => {
  const ctx = c as AppContextX;
  const { store } = ctx;
  const d = store.design.value;
  // プレビュー中はプレビューの測りもの。そうでなければ「いまやること」の行と同じ 1 つの測りもの（sharedMetrics）を読む
  const shared = sharedMetrics(ctx);
  const m = ctx.trying.value ? ctx.metrics.value : shared && shared.fontsReady ? shared : null;
  const canEdit = store.canEdit.value;
  const isHost = store.isHost.value;
  const reason = readOnlyReason(ctx);
  const trying = ctx.trying.value;
  const { by, mine } = useVoters(ctx);
  const outlooks = useOutlooks(ctx);
  const over = overOrientation({ landscape: outlooks.landscape.outlook, portrait: outlooks.portrait.outlook });
  const decided = useComputed(() => isOrientationDecided(ctx)).value;
  const nowGuide = guideFor(ctx).now.value?.guide ?? null;
  const [fineOpen, setFineOpen] = useState(false);
  const [changing, setChanging] = useState(false);
  const [confirm, setConfirm] = useState(false);

  // 舞台は レイアウト の道具に（このパネルが出ているあいだ）
  useEffect(() => {
    ctx.tool.value = 'free';
    return () => {
      /* 舞台の道具は、タブが変わったときに context が決める */
    };
  }, [ctx]);

  // ───── 収まり ─────
  // はみ出したら、少し待って「収め方」を測って探す（./FitPlan.tsx）。押すと 1 回で当たる
  const fitPlan = useFitPlan(ctx, !trying && canEdit);
  const planRef = useRef(fitPlan);
  planRef.current = fitPlan;

  // はっきり余っていたら、文字を 1 段大きくできるか、測る係でたしかめる
  const grow = !trying && canEdit ? growCandidate(d, m) : null;
  const [growOk, setGrowOk] = useState<{ key: string; ok: boolean } | null>(null);
  const growKey = grow !== null ? JSON.stringify([grow, d.layout, d.theme, d.orientation, d.figure, d.flags, d.titleVariant]) : '';
  useEffect(() => {
    if (grow === null || !ctx.probe.value) return;
    if (growOk?.key === growKey) return;
    let alive = true;
    const t = setTimeout(() => {
      void overflowOf(ctx, { ...store.design.peek(), type: { scale: grow }, stickers: {}, slots: {} }, 'narabe-grow').then((o) => {
        if (alive && o !== null) setGrowOk({ key: growKey, ok: o <= 0 });
      });
    }, 700);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [growKey, ctx.probe.value]);
  const canGrow = grow !== null && growOk?.key === growKey && growOk.ok;

  const overflowY = m?.overflowY ?? 0;
  // 「文字を大きくできる」と言うのは、測る係がたしかめたときだけ。それ以外の余りは「ぴったり」と言う
  const meterTolerance = overflowY <= 0 && !canGrow ? Math.max(fitTolerance(overflowY), Math.abs(overflowCm(overflowY)) + 0.1) : fitTolerance(overflowY);
  // 〔はみ出しを自動調整〕は、ここ（目もりの下）だけに置く。「いまやること」の行は文だけで、このボタン（data-guide="autofit"）が光る
  const meterFix =
    overflowY > 0
      ? fitPlan.meterFix
      : canGrow
        ? { label: `文字を大きくする（${bodyMm(d.type.scale)}→${bodyMm(grow!)}mm）`, onClick: () => store.setTypeScale(grow!), busy: false }
        : undefined;

  const fit = m ? (
    <div
      class={s.fit}
      data-testid="narabe-fit"
      data-overflow={Math.round(overflowY)}
      data-plan={overflowY > 0 && !trying ? fitPlan.state : undefined}
      // はみ出しているのに〔はみ出しを自動調整〕のボタンが無いとき（プレビュー中・自動では収まらず方法を選ぶとき）は、
      // このまとまりが「いまやること」の光の相手（ボタンがあるときは、ボタンが相手）
      data-guide={overflowY > 0 && !(trying ? undefined : meterFix) ? 'autofit' : undefined}
    >
      {trying && (
        <p class={s.quiet} data-testid="narabe-fit-trying">
          プレビュー中のレイアウトで確認しています
        </p>
      )}
      <FitMeter
        // 2 行目の「下のボタンで…」は、ボタンがあるときだけ（方法を選ぶとき・プレビュー中は、下の文が言う）
        sub={overflowY > 0 && (fitPlan.ownSub || !!trying) ? '' : undefined}
        overflowCm={overflowCm(overflowY)}
        tolerance={meterTolerance}
        orientation={trying?.patch.orientation ?? d.orientation}
        fix={trying ? undefined : meterFix}
      />
      {trying && overflowY > 0 && (
        <p class={s.quiet} data-testid="narabe-trial-note">
          {/はみ出/.test(trying.label) ? '文字をいちばん小さくしても、用紙からはみ出します' : '全員に反映すると、ここで調整できます'}
        </p>
      )}
      {!trying && overflowY > 0 && canEdit && <FitPlanView view={fitPlan} />}
    </div>
  ) : (
    <p class={s.quiet} data-testid="narabe-fit-wait">
      <Spinner size={14} /> 用紙に収まるか確認しています
    </p>
  );

  // ───── 決定（ホスト） ─────
  const tryingOrient: Orientation | null = trying?.patch.orientation && trying.patch.layout ? trying.patch.orientation : null;
  const target = orientationTarget(by, tryingOrient, d.orientation, over);
  // 収まる向きが 1 つだけで、いまその向きなら、決めることは無い（いまやることも ✓ の 1 行になる）
  const onlyOne = over !== null && d.orientation !== over;
  /** 見こみの答えを当てる。測れていないあいだは呼ばない（ボタンが待つ） */
  const applyOutlook = (p: LayoutPreset, m: MeasuredOutlook) => {
    const k = m.knobs;
    const figure = { ...(p.figure ?? d.figure), ...(k ? { maxScale: k.figureMaxScale } : {}) };
    applyPresetWith(store, { ...p, type: { scale: k?.typeScale ?? m.typeScale ?? OUTLOOK_START }, figure }, k && Math.abs(k.density - d.theme.density) > 1e-6 ? k.density : undefined);
  };
  // プレビューの帯の「この案に決定」（ホスト）も、同じ決め方で（見こみの答えごと当てる）
  const decideTo = (o: Orientation) => {
    if (!store.isHost.peek()) return;
    if (d.orientation !== o && outlooks[o].checking) {
      ctx.toast({ text: '文字の大きさを確認しています。少し待ってから、もう一度押してください', tone: 'info', ttl: 4000 });
      return;
    }
    ctx.stopTrying();
    if (d.orientation !== o) applyOutlook(presetForOrientation(ctx, o), outlooks[o]);
    store.decide('orientation', o);
    setChanging(false);
  };
  useEffect(() => {
    decideHooks.orientation = decideTo;
    return () => {
      if (decideHooks.orientation === decideTo) decideHooks.orientation = undefined;
    };
  });
  const decide = () => {
    if (!isHost) return;
    if (d.orientation !== target && outlooks[target].checking) return;
    const p = presetForOrientation(ctx, target);
    ctx.stopTrying();
    if (d.orientation !== target) {
      // ちがう向きにするときだけ、その向きのレイアウトを当てる（同じ向きなら、ドラッグで並べかえた形を消さない）。
      // 見こみと同じ答え（文字・余白・図）を、1 回の書きこみで当てる
      applyOutlook(p, outlooks[target]);
    }
    store.decide('orientation', target);
  };

  // ───── 決めたあとの「向きを変更」（ホスト。先生に「たてにそろえて」と言われても、あわてないように） ─────
  const changeTo: Orientation = tryingOrient ?? (d.orientation === 'landscape' ? 'portrait' : 'landscape');
  const applyChange = () => {
    if (!isHost || outlooks[changeTo].checking) return;
    const p = presetForOrientation(ctx, changeTo);
    ctx.stopTrying();
    applyOutlook(p, outlooks[changeTo]);
    store.decide('orientation', changeTo);
    setConfirm(false);
    setChanging(false);
    ctx.toast({ text: `用紙の向きを${ORIENT_SHORT[changeTo]}に変更しました`, tone: 'good', ttl: 4000 });
  };
  const showCards = !decided || changing;

  const foot = !isHost
    ? undefined
    : changing ? (
        <div class={s.changeFoot}>
          <Button variant="quiet" onClick={() => (ctx.stopTrying(), setChanging(false))} data-testid="change-orientation-cancel">
            やめる
          </Button>
          <Button variant="primary" size="lg" block disabled={!canEdit || changeTo === d.orientation} onClick={() => setConfirm(true)} data-testid="change-orientation-go">
            「{ORIENT_NAME[changeTo]}」に変更
          </Button>
        </div>
      ) : decided || onlyOne ? undefined : (
        <Button
          variant={nowGuide === 'decide-orientation' ? 'primary' : 'plain'}
          size="lg"
          block
          disabled={!canEdit}
          // 向きを変えて決めるときは、見こみが測れるまで待つ（倍率 1 のまま当てて、はみ出した形にしない）
          busy={d.orientation !== target && outlooks[target].checking}
          onClick={decide}
          data-guide="decide-orientation"
          data-testid="decide-orientation"
        >
          「{ORIENT_NAME[target]}」に決定
        </Button>
      );

  // 「いまやること」が「用紙に収まっているか確認する」（はみ出している）のときは、そのまとまりを上に出す（スクロールせずに直せる）
  const fitFirst = false;
  void nowGuide;
  const fitSection = <PanelSection title="用紙に収まるか">{fit}</PanelSection>;

  // ───── 細かく ─────
  const scale = d.type.scale;
  const atFloor = scale <= TYPE_SCALE.min + 1e-6;
  // 図が用紙の幅で決まっているときは、見えている大きさから増やし減らしする（fix.ts の figureStepper）
  const fig = figureStepper(d.figure.maxScale, m?.figureScale);
  const base = presetForOrientation(ctx, d.orientation);
  const resetDisabled = !canEdit || sameLayout(d.layout, normalizeLayout(base.layout, d.layout));

  return (
    <PanelShell
      mission="narabe"
      title="レイアウト"
      guide={
        <TabAbilities
          memory="narabe"
          lead="用紙の向きと、ブロックの並べ方・大きさを決めます"
          items={[
            { id: 'orient', icon: 'vote', text: '用紙の向き（横・縦）を投票で決めます', target: 'orientation' },
            { id: 'blocks', icon: 'fit', text: 'ブロックは、動かす・幅・大きさを自由に変えられます', target: 'blocks-howto' },
            { id: 'ask', icon: 'ask', text: '下の「言葉でたのむ」でも変えられます', sub: '例：図をもっと目立たせて', onClick: () => ctx.askWith() },
          ]}
        />
      }
      primary={foot}
      data-testid="panel-narabe"
    >
      {reason && (
        <p class={s.readOnly} data-testid="narabe-readonly">
          <Icon name="lock" size={16} />
          {reason}
        </p>
      )}

      {fitFirst && fitSection}
      <PanelSection title="用紙の向き">
        {!showCards && (
          <div class={s.summary} data-testid="orientation-summary" data-guide="orientation">
            <span class={s.decidedMark} aria-hidden="true">
              <Icon name="check" size={12} stroke={3.4} />
            </span>
            <span class={s.summaryText}>用紙の向き：{ORIENT_SHORT[d.orientation]}</span>
            {isHost ? (
              <Button size="sm" variant="quiet" disabled={!canEdit} onClick={() => setChanging(true)} data-testid="change-orientation">
                向きを変更
              </Button>
            ) : (
              <span class={s.summaryNote}>ホストが変更できます</span>
            )}
          </div>
        )}
        {showCards && (
          <div class={s.orients} data-guide="orientation">
            {ORIENTS.map((o) => {
              const p = presetForOrientation(ctx, o);
              return (
                <OrientationCard
                  key={o}
                  ctx={ctx}
                  preset={p}
                  voters={by[o] ?? []}
                  mine={mine === o}
                  measured={outlooks[o]}
                  over={over === o}
                  showVote={over === null && !changing}
                  decided={decided && d.orientation === o}
                />
              );
            })}
          </div>
        )}
      </PanelSection>

      <LayoutTypes ctx={ctx} />

      <PanelSection title="ブロックを動かす・大きさを変える">
        <ul class={s.howto} data-guide="blocks-howto" data-testid="blocks-howto">
          {(
            [
              ['move', 'ブロックをつかんで、好きな場所へ動かせます。ほかのブロックの上に落とすと、入れ替わります'],
              ['width', '左右のふちを引くと、幅が変わります'],
              ['size', '角を引くと、そのブロックの文字が大きく・小さくなります'],
            ] as const
          ).map(([k, text]) => (
            <li class={s.howtoRow} key={k}>
              <span class={s.howtoText}>{text}</span>
              <button type="button" class={s.howtoDemo} onClick={() => ctx.demo(k)} data-testid={`demo-${k}`}>
                見本を見る
              </button>
            </li>
          ))}
        </ul>
        <p class={s.howtoNote}>まわりのブロックは自動でよけます。はみ出したら〔自動調整〕で直せます</p>
      </PanelSection>

      {!fitFirst && fitSection}

      <section class={s.fine}>
        <button type="button" class={s.fineHead} aria-expanded={fineOpen ? 'true' : 'false'} onClick={() => setFineOpen(!fineOpen)} data-testid="fine-toggle">
          <span class={s.fineTitle}>細かく調整</span>
          <span class={s.fineNow}>
            文字{bodyMm(scale)}mm・余白{densityText(round2(d.theme.density))}
          </span>
          <span class={s.fineChevron} aria-hidden="true">
            <Icon name="chevronDown" size={16} />
          </span>
        </button>
        {fineOpen && (
          <div class={s.fineBody} data-testid="fine-body">
            <div>
              <Stepper
                label="文字サイズ"
                value={scale}
                min={TYPE_SCALE.min}
                max={TYPE_SCALE.max}
                step={TYPE_SCALE.step}
                disabled={!canEdit}
                format={(v) => `${bodyMm(v)}mm`}
                onChange={(v) => store.setTypeScale(snapTo(v, TYPE_SCALE.min, TYPE_SCALE.max, TYPE_SCALE.step))}
              />
              {atFloor && (
                <p class={s.quiet} data-testid="type-floor">
                  いちばん小さいサイズです
                </p>
              )}
            </div>
            <Stepper
              label="余白"
              value={round2(d.theme.density)}
              min={DENSITY.min}
              max={DENSITY.max}
              step={DENSITY.step}
              disabled={!canEdit}
              format={densityText}
              onChange={(v) => store.patchTheme({ density: snapTo(v, DENSITY.min, DENSITY.max, DENSITY.step) })}
            />
            <div>
              <Stepper
                label="図のサイズ"
                value={fig.value}
                min={FIGURE_SCALE.min}
                max={fig.max}
                step={FIGURE_STEP}
                disabled={!canEdit}
                format={figureText}
                onChange={(v) => store.setFigureMaxScale(snapTo(v, FIGURE_SCALE.min, FIGURE_SCALE.max, FIGURE_STEP))}
              />
              {fig.limited && <p class={s.quiet}>いまは用紙の幅いっぱいです</p>}
            </div>
            <Switch
              label="シール欄"
              hint={d.flags.anata ? '来場者がシールを貼る欄です' : 'オンにすると、シールを貼る欄が表示されます'}
              checked={d.flags.anata}
              disabled={!canEdit}
              onChange={(v) => store.setFlag('anata', v)}
              data-testid="anata-switch"
            />
            <Button variant="quiet" size="sm" icon="undo" disabled={resetDisabled} onClick={() => store.setLayout(normalizeLayout(base.layout, d.layout))} data-testid="reset-layout">
              最初のレイアウトに戻す
            </Button>
          </div>
        )}
      </section>
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title={`用紙の向きを${ORIENT_SHORT[changeTo]}に変更`}
        text={changeNote(outlooks[changeTo])}
        actions={
          <>
            <Button variant="quiet" onClick={() => setConfirm(false)}>
              キャンセル
            </Button>
            <Button variant="primary" busy={outlooks[changeTo].checking} onClick={applyChange} data-testid="change-orientation-confirm">
              変更する
            </Button>
          </>
        }
      />
    </PanelShell>
  );
};

export default Narabe;
