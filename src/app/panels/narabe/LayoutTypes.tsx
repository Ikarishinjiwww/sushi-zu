/**
 * 「レイアウトの型」の段（作り直し 2）。いまの向きの型を並べる（1 つしか無ければ段ごと出さない）。
 * 向きのプレビュー中は、その向きの型を並べる。クリック = プレビューをその型に替える（自分の画面だけ）。
 * ふだんは、スタイルのカードと同じ動き: のせる（0.35 秒）= のぞき見（自分の画面だけ・帯なし）、クリック = みんなのポスターが変わる。
 * 当て方は、向きの決定と同じ「自動調整の答え（文字・余白・図）ごと 1 回で当てる」。
 * 本人へのお知らせ「レイアウトを「横・図が左」に変更しました〔元に戻す〕」は、履歴から events.ts が出す。
 */
import { useMemo, useRef, useState } from 'preact/hooks';
import { normalizeLayout } from '../../../contracts/design.ts';
import type { LayoutPreset, Orientation } from '../../../contracts/design.ts';
import type { TryState } from '../../../contracts/app.ts';
import { presetsFor } from '../../../presets/layouts.ts';
import { Badge, LayoutSketch, MiniSheet, PanelSection, Spinner } from '../../../ui/index.ts';
import type { AppContextX } from '../../context.ts';
import { fitFor, tryPreset } from '../../ask/look.ts';
import { decideHooks } from '../../guide/voteTrial.ts';
import { MakeBox } from '../../parts/MakeBox.tsx';
import { estimateBoxes } from '../../ask/sketch.ts';
import { applyPresetWith, planFor } from './plan.ts';
import { outlookDesign } from './index.tsx';
import s from './narabe.module.css';

const PEEK_MS = 350;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** その型の、収まる大きさの答え（文字 → だめなら自動調整と同じ答え）。測るのをやめたら null */
async function answerFor(ctx: AppContextX, p: LayoutPreset): Promise<{ preset: LayoutPreset; density?: number } | null> {
  const d = ctx.store.design.peek();
  const design = outlookDesign(d, p);
  let scale = p.type?.scale ?? d.type.scale;
  let figureMax = (p.figure ?? d.figure).maxScale;
  let density: number | undefined;
  if (ctx.probe.peek()) {
    const ans = await fitFor(ctx, design, `narabe-type-${p.id}`);
    if (ans === 'cancelled') return null;
    if (ans && ans.fits) scale = ans.typeScale;
    else {
      const plan = await planFor(ctx, design);
      if (plan && plan.fits) {
        scale = plan.knobs.typeScale;
        figureMax = plan.knobs.figureMaxScale;
        if (Math.abs(plan.knobs.density - d.theme.density) > 1e-6) density = plan.knobs.density;
      } else if (ans) scale = ans.typeScale;
    }
  }
  return { preset: { ...p, type: { scale }, figure: { ...(p.figure ?? d.figure), maxScale: figureMax } }, density };
}

/** その型を、答えごと 1 回で当てる（全員のポスター） */
async function applyType(ctx: AppContextX, p: LayoutPreset): Promise<void> {
  const a = await answerFor(ctx, p);
  if (a) applyPresetWith(ctx.store, a.preset, a.density);
}

/** 向きのプレビュー中（のぞき見は数えない）なら、その向き。型の一覧は、いま見えている向きのものを出す */
export function previewOrientation(t: TryState | null | undefined): Orientation | null {
  return t && !t.peek && t.patch.layout && t.patch.orientation ? t.patch.orientation : null;
}

/** 向きのプレビューを、その向きの別の型に替える（自分の画面だけ。帯の「この案に決定／投票」は向きのまま） */
async function previewType(ctx: AppContextX, p: LayoutPreset): Promise<void> {
  const a = await answerFor(ctx, p);
  // 測っているあいだに、プレビューをやめた・向きを替えたら、何もしない
  if (!a || previewOrientation(ctx.trying.peek()) !== p.orientation) return;
  await tryPreset(ctx, a.preset, undefined, {
    density: a.density,
    vote: { kind: 'orientation', value: p.orientation },
    decide: () => decideHooks.orientation?.(p.orientation),
  });
}

function TypeCard({ ctx, preset, current, previewing }: { ctx: AppContextX; preset: LayoutPreset; current: boolean; /** 向きのプレビュー中（クリック = プレビューを替える） */ previewing: boolean }) {
  const { store } = ctx;
  const d = store.design.value;
  const boxes = useMemo(() => estimateBoxes(preset.layout, preset.orientation).map((b) => ({ ...b, strong: b.block === 'title', figure: b.block === 'kekka' })), [preset]);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const peekRef = useRef<(() => void) | null>(null);

  const startPeek = () => {
    // 向きのプレビュー中は、クリックだけ（のせて離したときに、向きのプレビューを消さないため）
    if (current || busy || previewing) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      // 待っているあいだに、ほかのプレビューが始まっていたら、じゃましない
      const t = ctx.trying.peek();
      if (t && !t.peek) return;
      const apply = () => void applyType(ctx, preset);
      peekRef.current = apply;
      ctx.tryOut({
        label: preset.name,
        patch: { layout: normalizeLayout(preset.layout, d.layout), orientation: preset.orientation, figure: preset.figure ?? d.figure, type: { scale: preset.type?.scale ?? d.type.scale } },
        apply,
        peek: true,
      });
    }, PEEK_MS);
  };
  const endPeek = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const t = ctx.trying.peek();
    if (t && t.apply === peekRef.current) ctx.stopTrying();
    peekRef.current = null;
  };
  const onClick = async () => {
    if (current || busy || (!previewing && !store.canEdit.peek())) return;
    endPeek();
    setBusy(true);
    try {
      await (previewing ? previewType(ctx, preset) : applyType(ctx, preset));
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      class={s.typeCard}
      data-current={current ? 'true' : undefined}
      data-preset={preset.id}
      data-testid="layout-type"
      aria-pressed={current ? 'true' : 'false'}
      aria-label={`レイアウトの型「${preset.name}」${current ? (previewing ? '（プレビュー中）' : '（適用中）') : previewing ? 'をプレビュー' : 'にする'}`}
      onPointerEnter={(e) => e.pointerType === 'mouse' && startPeek()}
      onPointerLeave={endPeek}
      onFocus={startPeek}
      onBlur={endPeek}
      onClick={() => void onClick()}
    >
      <span class={s.typeMedia}>
        <MiniSheet orientation={preset.orientation}>
          {/* 本物の小さな絵だと、型のちがいが見えない（どれも細かい文字の用紙）。置き方だけを大きく描く */}
          <LayoutSketch boxes={boxes} orientation={preset.orientation} />
        </MiniSheet>
        {busy && (
          <span class={s.typeBusy}>
            <Spinner size={18} />
          </span>
        )}
      </span>
      <span class={s.typeText}>
        <span class={s.typeName}>
          {preset.name}
          {current && (previewing ? <Badge tone="info">プレビュー中</Badge> : <Badge tone="neutral">適用中</Badge>)}
        </span>
        <span class={s.typeHint}>{preset.hint}</span>
      </span>
    </button>
  );
}

export function LayoutTypes({ ctx }: { ctx: AppContextX }) {
  const d = ctx.store.design.value;
  const pack = ctx.packs.pack.value;
  const t = ctx.trying.value;
  const preview = previewOrientation(t);
  // 決まっている向きではなく、いまポスターに見えている向きの型（AI-FIRST 9-7）
  const o = preview ?? d.orientation;
  const layout = preview ? t!.patch.layout : d.layout;
  const list = useMemo(() => presetsFor(pack).filter((p) => p.orientation === o), [pack, o]);
  if (list.length < 2) return null;
  return (
    <PanelSection title={preview ? `レイアウトの型（${o === 'portrait' ? '縦向き' : '横向き'}）` : 'レイアウトの型'}>
      <div class={s.types} data-guide="layout-types" data-testid="layout-types" data-preview={preview ?? undefined}>
        {list.map((p) => (
          <TypeCard key={p.id} ctx={ctx} preset={p} previewing={!!preview} current={same(layout, normalizeLayout(p.layout, d.layout))} />
        ))}
      </div>
      {/* 型の一覧だけがすべてではない、と分かるように（11-4）。向きのプレビュー中は出さない（送ると、プレビューが終わるため） */}
      {!preview && (
        <MakeBox ctx={ctx} title="ここにない配置" lead="ほしい配置を入力すると、その場で作れます" placeholder="例：図を大きく、考察を右に" label="作りたい配置" testid="layout-make" />
      )}
    </PanelSection>
  );
}
