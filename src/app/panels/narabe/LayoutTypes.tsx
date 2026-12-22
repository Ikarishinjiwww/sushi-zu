/**
 * 「レイアウトの型」の段（作り直し 2）。いまの向きの型を並べる（1 つしか無ければ段ごと出さない）。
 * スタイルのカードと同じ動き: のせる（0.35 秒）= のぞき見（自分の画面だけ・帯なし）、クリック = みんなのポスターが変わる。
 * 当て方は、向きの決定と同じ「自動調整の答え（文字・余白・図）ごと 1 回で当てる」。
 * 本人へのお知らせ「レイアウトを「横・図が左」に変更しました〔元に戻す〕」は、履歴から events.ts が出す。
 */
import { useMemo, useRef, useState } from 'preact/hooks';
import { normalizeLayout } from '../../../contracts/design.ts';
import type { LayoutPreset } from '../../../contracts/design.ts';
import { presetsFor } from '../../../presets/layouts.ts';
import { Badge, LayoutSketch, MiniSheet, PanelSection, Spinner } from '../../../ui/index.ts';
import type { AppContextX } from '../../context.ts';
import { fitFor } from '../../ask/look.ts';
import { ThumbOrSketch, thumbDesign, useThumb, useVisible } from '../../ask/preview.tsx';
import { estimateBoxes } from '../../ask/sketch.ts';
import { applyPresetWith, planFor } from './plan.ts';
import { outlookDesign } from './index.tsx';
import s from './narabe.module.css';

const PEEK_MS = 350;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** その型を、収まる大きさの答えごと 1 回で当てる */
async function applyType(ctx: AppContextX, p: LayoutPreset): Promise<void> {
  const { store } = ctx;
  const d = store.design.peek();
  const design = outlookDesign(d, p);
  let scale = p.type?.scale ?? d.type.scale;
  let figureMax = (p.figure ?? d.figure).maxScale;
  let density: number | undefined;
  if (ctx.probe.peek()) {
    const ans = await fitFor(ctx, design, `narabe-type-${p.id}`);
    if (ans === 'cancelled') return;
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
  applyPresetWith(store, { ...p, type: { scale }, figure: { ...(p.figure ?? d.figure), maxScale: figureMax } }, density);
}

function TypeCard({ ctx, preset, current }: { ctx: AppContextX; preset: LayoutPreset; current: boolean }) {
  const { store } = ctx;
  const d = store.design.value;
  const host = useRef<HTMLButtonElement>(null);
  const visible = useVisible(host as unknown as { current: HTMLDivElement | null });
  const design = useMemo(() => thumbDesign(d, { layout: normalizeLayout(preset.layout, d.layout), figure: preset.figure ?? d.figure, type: { scale: preset.type?.scale ?? d.type.scale } }), [d, preset]);
  const thumb = useThumb(ctx, design, visible);
  const boxes = useMemo(() => estimateBoxes(preset.layout, preset.orientation).map((b) => ({ ...b, strong: b.block === 'title', figure: b.block === 'kekka' })), [preset]);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const peekRef = useRef<(() => void) | null>(null);

  const startPeek = () => {
    if (current || busy) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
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
    if (current || busy || !store.canEdit.peek()) return;
    endPeek();
    setBusy(true);
    try {
      await applyType(ctx, preset);
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      ref={host}
      type="button"
      class={s.typeCard}
      data-current={current ? 'true' : undefined}
      data-preset={preset.id}
      data-testid="layout-type"
      aria-pressed={current ? 'true' : 'false'}
      aria-label={`レイアウトの型「${preset.name}」${current ? '（適用中）' : 'にする'}`}
      onPointerEnter={(e) => e.pointerType === 'mouse' && startPeek()}
      onPointerLeave={endPeek}
      onFocus={startPeek}
      onBlur={endPeek}
      onClick={() => void onClick()}
    >
      <span class={s.typeMedia}>
        <MiniSheet orientation={preset.orientation}>
          <ThumbOrSketch src={thumb.url} onBroken={thumb.broken} sketch={<LayoutSketch boxes={boxes} orientation={preset.orientation} />} />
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
          {current && <Badge tone="neutral">適用中</Badge>}
        </span>
        <span class={s.typeHint}>{preset.hint}</span>
      </span>
    </button>
  );
}

export function LayoutTypes({ ctx }: { ctx: AppContextX }) {
  const d = ctx.store.design.value;
  const pack = ctx.packs.pack.value;
  const list = useMemo(() => presetsFor(pack).filter((p) => p.orientation === d.orientation), [pack, d.orientation]);
  if (list.length < 2) return null;
  return (
    <PanelSection title="レイアウトの型" note="のせると、のぞき見できます">
      <div class={s.types} data-guide="layout-types" data-testid="layout-types">
        {list.map((p) => (
          <TypeCard key={p.id} ctx={ctx} preset={p} current={same(d.layout, normalizeLayout(p.layout, d.layout))} />
        ))}
      </div>
    </PanelSection>
  );
}
