/**
 * ミッション 3「ふんいき」。
 *   〔えらぶ〕        11 のふんいきを、このポスターの小さな絵で見くらべる。押すと ためせる（文字はおさまる大きさに）
 *   〔さわって変える〕 ポスターの変えたいところをさわる（名前からも選べる）。その部分だけの選択肢が横に出る
 *   下にいつも: ことばでたのむ欄。たのんだ案はみんなで見る
 */
import { useComputed } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { PanelComponent } from '../../../contracts/app.ts';
import type { ThemeTokens } from '../../../contracts/design.ts';
import { PART_NAMES } from '../../../contracts/poster.ts';
import type { SushiAvatar } from '../../../contracts/room.ts';
import { THEMES } from '../../../presets/themes.ts';
import { Chip, Icon, PanelSection, PanelShell, Segmented, ThemeCard } from '../../../ui/index.ts';
import { Ask } from '../../ask/Ask.tsx';
import { AskResults } from '../../ask/AskResults.tsx';
import { requestsFor } from '../../ask/logic.ts';
import { fittingKey, stepAt, tryLook } from '../../ask/look.ts';
import { ThemeSketch, ThumbOrSketch, sketchBoxes, thumbDesign, useThumb, useVisible } from '../../ask/preview.tsx';
import type { AppContextX } from '../../context.ts';
import { PART_ORDER, PartPopover } from '../../parts/PartPopover.tsx';
import { pickByName } from '../../parts/follow.ts';
import { liveDraft } from '../../parts/session.ts';
import { readOnlyReason } from '../narabe/index.tsx';
import { useLowScreen } from '../../parts/lowScreen.ts';
import { DARK_NOTE, currentPresetId, isDarkPaper, isTryingTheme, withDensity } from './look.ts';
import s from './funiki.module.css';

export const ASK_EXAMPLES = ['あったかい感じ', 'おちついた感じ', 'ポップに', '和風に', 'かっこよく', '語りを目立たせて'];

type Mode = 'pick' | 'touch';

// ───── えらぶ ─────

/** ふんいきの一覧の i 番目をためす（ためしの帯の〔‹〕〔›〕で、前・次へ） */
export function tryThemeAt(ctx: AppContextX, i: number): void {
  const theme = THEMES[i];
  if (!theme) return;
  const look = withDensity(theme, ctx.store.design.peek().theme.density);
  void tryLook(ctx, { key: `theme:${theme.id}`, name: theme.name, look: { theme: look }, step: stepAt(i, THEMES.length, (j) => tryThemeAt(ctx, j)) });
}

// 高さ 640px 以下の画面では、ふんいきのカードを小さい形にして、2 段がそっくり見えるようにする
function ThemeChoice({ ctx, theme, applied, likedBy, compact }: { ctx: AppContextX; theme: ThemeTokens; applied: boolean; likedBy: { kind: SushiAvatar; name: string }[]; compact: boolean }) {
  const { store } = ctx;
  const d = store.design.value;
  const look = useMemo(() => withDensity(theme, d.theme.density), [theme, d.theme.density]);
  const host = useRef<HTMLDivElement>(null);
  const visible = useVisible(host);
  const design = useMemo(() => thumbDesign(d, { theme: look }), [d, look]);
  const thumb = useThumb(ctx, design, visible);
  const boxes = useComputed(() => sketchBoxes(ctx, store.design.value.layout, store.design.value.orientation)).value;
  const key = `theme:${theme.id}`;
  const busy = fittingKey(ctx).value === key;
  const t = ctx.trying.value;
  const trying = !liveDraft(ctx) && isTryingTheme(t?.patch.theme, theme);
  const liked = likedBy.length > 0 && (store.likes.value[key] ?? []).includes(store.uid);

  const onTry = () => {
    if (trying) {
      ctx.stopTrying();
      return;
    }
    if (applied && !t) {
      ctx.toast({ text: `「${theme.name}」は、いまポスターに当たっている`, tone: 'info', ttl: 2500 });
      return;
    }
    if (applied) {
      ctx.stopTrying();
      return;
    }
    tryThemeAt(ctx, THEMES.indexOf(theme));
  };

  return (
    <div ref={host} class={s.choice} data-theme={theme.id} data-testid="theme-choice" data-applied={applied ? 'true' : undefined}>
      <ThemeCard
        name={theme.name}
        hint={isDarkPaper(theme) ? DARK_NOTE : undefined}
        orientation={d.orientation}
        preview={<ThumbOrSketch src={thumb.url} onBroken={thumb.broken} sketch={<ThemeSketch theme={look} orientation={d.orientation} boxes={boxes} />} />}
        trying={trying}
        applied={applied}
        likedBy={likedBy}
        liked={liked}
        onLike={() => store.toggleLike(key)}
        onTry={onTry}
        busy={busy}
        compact={compact}
      />
    </div>
  );
}

function Gallery({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const low = useLowScreen();
  const sheet = store.design.value.theme;
  const current = currentPresetId(THEMES, sheet);
  const likes = useComputed(() => {
    const out: Record<string, { kind: SushiAvatar; name: string }[]> = {};
    const members = store.members.value;
    for (const t of THEMES) {
      const uids = store.likes.value[`theme:${t.id}`] ?? [];
      out[t.id] = uids.map((u) => members.find((m) => m.uid === u)).filter((m): m is NonNullable<typeof m> => !!m).map((m) => ({ kind: m.avatar, name: m.name }));
    }
    return out;
  }).value;
  return (
    <PanelSection title="ふんいき" note={current ? `いまは「${THEMES.find((t) => t.id === current)?.name}」` : sheet.id.startsWith('x-') ? 'いまは たのんだ案' : `いまは「${sheet.name}」`}>
      <div class={s.grid} data-testid="theme-gallery">
        {THEMES.map((t) => (
          <ThemeChoice ctx={ctx} theme={t} applied={t.id === current} likedBy={likes[t.id] ?? []} compact={low} />
        ))}
      </div>
    </PanelSection>
  );
}

// ───── さわって変える ─────

function Touch({ ctx }: { ctx: AppContextX }) {
  const picked = ctx.pickedPart.value?.part ?? null;
  const draft = liveDraft(ctx);
  return (
    <PanelSection>
      {draft && (
        <p class={s.draftNote} data-testid="draft-note">
          <Icon name="eye" size={16} />
          変えたところは、まだ自分だけに見えている。左下の「みんなに当てる」で、みんなのポスターに出る
        </p>
      )}
      <div class={s.invite}>
        <span class={s.inviteIcon} aria-hidden="true">
          <Icon name="pointer" size={22} />
        </span>
        <p class={s.inviteText}>ポスターの 変えたいところを さわる</p>
      </div>
      <p class={s.sub}>名前から選んでもよい</p>
      <div class={s.parts} data-testid="part-chips">
        {PART_ORDER.map((p) => (
          <Chip size="sm" label={PART_NAMES[p]} selected={picked === p} onClick={() => (ctx.pickedPart.value = picked === p ? null : pickByName(p))} />
        ))}
      </div>
    </PanelSection>
  );
}

// ───── パネル ─────

function AskDock({ ctx }: { ctx: AppContextX }) {
  const [focused, setFocused] = useState(false);
  const none = useComputed(() => requestsFor(ctx.store.requests.value, 'theme').length === 0).value;
  return (
    <div
      class={s.dock}
      // 例のことばは、書く欄に入ったときだけ出す。ボタン（おまかせ）を押したときに出すと、
      // 押しているあいだに欄が上へずれて、押したはずのボタンが押されない（結合で見つかったこと）
      onFocusIn={(e) => {
        const t = (e as FocusEvent).target as HTMLElement | null;
        if (t && t.tagName === 'INPUT') setFocused(true);
      }}
      onFocusOut={(e) => {
        const next = (e as FocusEvent).relatedTarget as Node | null;
        if (!next || !(e.currentTarget as HTMLElement).contains(next)) setFocused(false);
      }}
    >
      {/* 説明の 1 行は欄の中のうすい字に入れて、欄を低くする（ふんいきのカードを広く見せる） */}
      <Ask ctx={ctx} target="theme" placeholder={none ? '書くと、案が 3 つ出る' : 'どんなふうに変えたい？'} examples={focused ? ASK_EXAMPLES : undefined} exampleRow />
    </div>
  );
}

const Funiki: PanelComponent = ({ ctx: c }) => {
  const ctx = c as AppContextX;
  const [mode, setMode] = useState<Mode>('pick');
  const reason = readOnlyReason(ctx);
  const hasResults = useComputed(() => requestsFor(ctx.store.requests.value, 'theme').length > 0).value;

  // 舞台の道具: えらぶ = 見るだけ、さわって変える = 部分を指さす
  useEffect(() => {
    ctx.tool.value = mode === 'touch' ? 'style' : 'view';
    if (mode !== 'touch') ctx.pickedPart.value = null;
  }, [mode, ctx]);
  useEffect(
    () => () => {
      if (ctx.tool.peek() === 'style') ctx.tool.value = 'view';
      ctx.pickedPart.value = null;
    },
    [ctx],
  );

  return (
    <PanelShell
      mission="funiki"
      title="ふんいきを選ぶ"
      goal="押すと、自分だけにためせる"
      peek={
        <Segmented<Mode>
          block
          label="選び方"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'pick', label: 'えらぶ' },
            { value: 'touch', label: 'さわって変える', icon: 'pointer' },
          ]}
        />
      }
      primary={<AskDock ctx={ctx} />}
      data-testid="panel-funiki"
    >
      {reason && (
        <PanelSection>
          <p class={s.readOnly}>
            <Icon name="lock" size={16} />
            {reason}。ためすことはできる
          </p>
        </PanelSection>
      )}
      {mode === 'pick' ? <Gallery ctx={ctx} /> : <Touch ctx={ctx} />}
      {hasResults && (
        <PanelSection title="たのんだ案" note="みんなのたのみごと">
          <AskResults ctx={ctx} target="theme" />
        </PanelSection>
      )}
      {mode === 'touch' && <PartPopover ctx={ctx} />}
    </PanelShell>
  );
};

export default Funiki;
