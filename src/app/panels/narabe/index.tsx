/**
 * ミッション 2「ならべる」。
 *   いつも上に: おさまりの目もり（はみ出したら、測って見つけた〔紙におさめる〕1 つか、正直な文と結果つきの道）
 *   たて・よこ: ならべ方のカード（このポスターの小さな絵・ひとこと・票）。押すと、おさまる文字の大きさでためせる
 *   つかんで動かす: ポスターの上でブロックを引っぱれる、という絵。さいしょのならべ方にもどす
 *   こまかく: 文字の大きさ・すき間・図の大きさ・シールの欄
 * 舞台は「ならべる」の道具（ブロックを動かす・境目を引く）にする。
 */
import { useComputed } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { PanelComponent } from '../../../contracts/app.ts';
import { FIGURE_SCALE, TYPE_SCALE, normalizeLayout } from '../../../contracts/design.ts';
import type { DesignState, LayoutPreset } from '../../../contracts/design.ts';
import type { SushiAvatar } from '../../../contracts/room.ts';
import { LAYOUT_PRESETS } from '../../../presets/layouts.ts';
import { AvatarStack, Badge, Button, Card, FitMeter, Icon, LayoutSketch, MiniSheet, PanelSection, PanelShell, Spinner, Stepper, Switch } from '../../../ui/index.ts';
import type { AppContextX } from '../../context.ts';
import { fittingKey, overflowOf, stepAt, tryPreset } from '../../ask/look.ts';
import { ThumbOrSketch, thumbDesign, useThumb, useVisible } from '../../ask/preview.tsx';
import { estimateBoxes } from '../../ask/sketch.ts';
import { DENSITY, FIGURE_STEP, bodyMm, densityText, figureStepper, figureText, fitTolerance, growCandidate, overflowCm, round2, snapTo } from './fix.ts';
import { FitPlanView, useFitPlan } from './FitPlan.tsx';
import s from './narabe.module.css';

const sameLayout = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function presetIsCurrent(d: DesignState, p: LayoutPreset): boolean {
  return d.orientation === p.orientation && sameLayout(d.layout, normalizeLayout(p.layout, d.layout));
}

/** 編集できないときの 1 行 */
export function readOnlyReason(ctx: AppContextX): string | null {
  const { store } = ctx;
  if (store.canEdit.value) return null;
  if (!store.me.value) return '部屋に入ると、変えられる';
  if (store.meta.value?.locked) return '鍵がかかっているので、見るだけ';
  return 'いまは見るだけ';
}

// ───── たて・よこ ─────

/** ならべ方の一覧の i 番目をためす（ためしの帯の〔‹〕〔›〕で、前・次へ） */
export function tryPresetAt(ctx: AppContextX, i: number): void {
  const p = LAYOUT_PRESETS[i];
  if (!p) return;
  void tryPreset(ctx, p, stepAt(i, LAYOUT_PRESETS.length, (j) => tryPresetAt(ctx, j)));
}

function PresetChoice({ ctx, preset, voters, mine }: { ctx: AppContextX; preset: LayoutPreset; voters: { kind: SushiAvatar; name: string }[]; mine: boolean }) {
  const { store } = ctx;
  const d = store.design.value;
  const host = useRef<HTMLDivElement>(null);
  const visible = useVisible(host);
  const design = useMemo(
    () => thumbDesign(d, { orientation: preset.orientation, layout: normalizeLayout(preset.layout, d.layout), type: preset.type ?? d.type, figure: preset.figure ?? d.figure }),
    [d, preset],
  );
  const thumb = useThumb(ctx, design, visible);
  const current = presetIsCurrent(d, preset);
  const t = ctx.trying.value;
  const trying = !!t && t.patch.orientation === preset.orientation && !!t.patch.layout && sameLayout(t.patch.layout, normalizeLayout(preset.layout, d.layout));
  const busy = fittingKey(ctx).value === `preset:${preset.id}`;
  const boxes = useMemo(() => estimateBoxes(preset.layout, preset.orientation).map((b) => ({ ...b, strong: b.block === 'title', figure: b.block === 'kekka' })), [preset]);

  const onTry = () => {
    if (trying || current) {
      ctx.stopTrying();
      if (current) ctx.toast({ text: 'いまポスターに出ている ならべ方', tone: 'info', ttl: 2500 });
      return;
    }
    tryPresetAt(ctx, LAYOUT_PRESETS.indexOf(preset));
  };

  return (
    <div ref={host} class={s.preset} data-preset={preset.id} data-testid="preset-card">
      <Card
        media={
          <div class={s.presetMedia}>
            <MiniSheet orientation={preset.orientation}>
              <ThumbOrSketch src={thumb.url} onBroken={thumb.broken} sketch={<LayoutSketch boxes={boxes} orientation={preset.orientation} />} />
            </MiniSheet>
            {voters.length > 0 && (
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
        corner={current ? <Badge tone="ok">いまの</Badge> : undefined}
        title={preset.name}
        sub={preset.hint}
        selected={trying}
        onSelect={onTry}
        selectLabel={`${preset.name}をためす`}
        actions={
          <Button size="sm" variant={mine ? 'primary' : 'plain'} icon={mine ? 'check' : 'vote'} onClick={() => store.vote('orientation', mine ? null : preset.orientation)} disabled={!store.me.value} data-testid="preset-vote">
            {mine ? '入れた' : '票を入れる'}
          </Button>
        }
      />
    </div>
  );
}

// ───── つかんで動かす の絵 ─────

function DragHint() {
  return (
    <svg class={s.hintArt} viewBox="0 0 120 80" aria-hidden="true">
      <rect x="1" y="1" width="118" height="78" rx="5" fill="#fff" stroke="#d8d0c4" />
      <rect x="8" y="8" width="104" height="12" rx="2" fill="#2c3d63" />
      <rect x="8" y="25" width="30" height="47" rx="3" fill="#f1ece3" />
      <rect x="82" y="25" width="30" height="47" rx="3" fill="#f1ece3" />
      <g class={s.hintDivider}>
        <rect x="42" y="25" width="36" height="47" rx="3" fill="#e7ebf4" stroke="#8b98b8" stroke-dasharray="3 2" />
      </g>
      <g class={s.hintBlock}>
        <rect x="8" y="25" width="30" height="22" rx="3" fill="#fff" stroke="#2c3d63" stroke-width="1.6" />
        <path d="M14 32h18M14 37h14M14 42h16" stroke="#2c3d63" stroke-width="1.6" stroke-linecap="round" opacity=".55" />
        <path class={s.hintHand} d="M31 44l2 9 2.4-3.4 4.2 1.2z" fill="#2a2420" stroke="#fff" stroke-width="1" />
      </g>
    </svg>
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

const Narabe: PanelComponent = ({ ctx: c }) => {
  const ctx = c as AppContextX;
  const { store } = ctx;
  const d = store.design.value;
  const m = ctx.metrics.value;
  const canEdit = store.canEdit.value;
  const reason = readOnlyReason(ctx);
  const trying = ctx.trying.value;
  const { by, mine } = useVoters(ctx);

  // 舞台は ならべる の道具に（このパネルが出ているあいだ）
  useEffect(() => {
    ctx.tool.value = 'layout';
    return () => {
      if (ctx.tool.peek() === 'layout') ctx.tool.value = 'view';
    };
  }, [ctx]);

  // ───── おさまり ─────
  // はみ出したら、少し待って「おさめ方」を測って探す（./FitPlan.tsx）。押すと 1 回で当たる
  const fitPlan = useFitPlan(ctx, !trying && canEdit);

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
  const meterFix =
    overflowY > 0
      ? fitPlan.meterFix
      : canGrow
        ? { label: '文字を1段大きく', onClick: () => store.setTypeScale(grow!), busy: false }
        : undefined;

  const peek = m ? (
    <div class={s.peek} data-testid="narabe-fit" data-overflow={Math.round(overflowY)} data-plan={overflowY > 0 && !trying ? fitPlan.state : undefined}>
      <FitMeter
        // 2 行目の「下の一手で…」は、下に一手があるときだけ（道をえらぶとき・ためし中は、下の文が言う）
        sub={overflowY > 0 && (fitPlan.ownSub || !!trying) ? '' : undefined}
        overflowCm={overflowCm(overflowY)}
        tolerance={meterTolerance}
        orientation={trying?.patch.orientation ?? d.orientation}
        fix={meterFix}
      />
      {trying && overflowY > 0 && (
        <p class={s.quiet} data-testid="narabe-trial-note">
          {/はみ出す/.test(trying.label) ? 'いちばん小さい文字でも、紙からはみ出す。当てたあと、ここで直し方をえらべる' : 'ためし中。当ててから直せる'}
        </p>
      )}
      {!trying && overflowY > 0 && canEdit && <FitPlanView view={fitPlan} />}
    </div>
  ) : (
    <p class={s.quiet} data-testid="narabe-fit-wait">
      <Spinner size={14} /> 紙におさまるか測っている
    </p>
  );

  // ───── こまかく ─────
  const scale = d.type.scale;
  const atFloor = scale <= TYPE_SCALE.min + 1e-6;
  // 図が紙の幅で決まっているときは、見えている大きさから増やし減らしする（fix.ts の figureStepper）
  const fig = figureStepper(d.figure.maxScale, m?.figureScale);
  const figLimited = fig.limited;
  const figShown = fig.value;
  const base = LAYOUT_PRESETS.find((p) => p.orientation === d.orientation) ?? LAYOUT_PRESETS[0]!;
  const resetDisabled = !canEdit || sameLayout(d.layout, normalizeLayout(base.layout, d.layout));

  return (
    <PanelShell mission="narabe" title="ならべ方を決める" goal="たて・よこを選んで、紙の中におさめる" peek={peek} data-testid="panel-narabe">
      {reason && (
        <PanelSection>
          <p class={s.readOnly} data-testid="narabe-readonly">
            <Icon name="lock" size={16} />
            {reason}
          </p>
        </PanelSection>
      )}

      <PanelSection title="たて・よこ" note="押すと、自分だけにためせる">
        <div class={s.presets}>
          {LAYOUT_PRESETS.map((p) => (
            <PresetChoice ctx={ctx} preset={p} voters={by[p.orientation] ?? []} mine={mine === p.orientation} />
          ))}
        </div>
      </PanelSection>

      <PanelSection title="つかんで動かす">
        <div class={s.hint}>
          <DragHint />
          <p class={s.hintText}>
            ブロックは、つかんで動かせる。
            <br />
            すき間を引くと、幅が変わる。
          </p>
        </div>
        <Button variant="quiet" size="sm" icon="undo" disabled={resetDisabled} onClick={() => store.setLayout(normalizeLayout(base.layout, d.layout))} data-testid="reset-layout">
          さいしょのならべ方にもどす
        </Button>
      </PanelSection>

      <PanelSection title="こまかく">
        <div class={s.fine}>
          <div>
            <Stepper
              label="文字の大きさ"
              value={scale}
              min={TYPE_SCALE.min}
              max={TYPE_SCALE.max}
              step={TYPE_SCALE.step}
              disabled={!canEdit}
              format={(v) => `${bodyMm(v)} mm`}
              onChange={(v) => store.setTypeScale(snapTo(v, TYPE_SCALE.min, TYPE_SCALE.max, TYPE_SCALE.step))}
            />
            {atFloor && <p class={s.quiet} data-testid="type-floor">いちばん小さい大きさ。これより小さいと、はなれて読みにくい</p>}
          </div>
          <Stepper
            label="すき間"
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
              label="図の大きさ"
              value={figShown}
              min={FIGURE_SCALE.min}
              max={fig.max}
              step={FIGURE_STEP}
              disabled={!canEdit}
              format={figureText}
              onChange={(v) => store.setFigureMaxScale(snapTo(v, FIGURE_SCALE.min, FIGURE_SCALE.max, FIGURE_STEP))}
            />
            {figLimited && <p class={s.quiet}>いまは紙の幅いっぱい。これより大きくはならない</p>}
          </div>
          <Switch
            label="シールの欄"
            hint={d.flags.anata ? 'みんながシールを貼る場所。しまうと、その分があく' : 'しまってある。出すと、シールを貼る場所ができる'}
            checked={d.flags.anata}
            disabled={!canEdit}
            onChange={(v) => store.setFlag('anata', v)}
            data-testid="anata-switch"
          />
        </div>
      </PanelSection>
    </PanelShell>
  );
};

export default Narabe;
