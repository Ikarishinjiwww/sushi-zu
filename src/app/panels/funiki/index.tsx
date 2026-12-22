/**
 * ステップ 4「スタイル」。
 *   〔一覧〕     用意したスタイルを、このポスターの小さな絵で見くらべる（2 列。順番は動かさない）。上に「みんなの♡」
 *   〔色〕       いまのスタイルのまま、色だけを替える（役 E の ColorwayPicker）
 *   〔フォント〕 いまのスタイルのまま、書体だけを替える（役 E の TypesetPicker。用紙に収まる大きさに合わせ直す）
 *   〔部分ごと〕 ポスターの変えたい部分を選ぶ（名前からも選べる）。その部分だけの選択肢が横に出る
 *   下にいつも: 言葉でリクエストの欄（1 行）。返ってきた案は、みんなで見る
 * 説明の文は置かない。「いまやること」（GuideCard）と光る場所が、次に押す所を示す。
 */
import { signal, useComputed } from '@preact/signals';
import type { Signal } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { PanelComponent } from '../../../contracts/app.ts';
import type { ThemeTokens } from '../../../contracts/design.ts';
import { PART_NAMES } from '../../../contracts/poster.ts';
import type { SushiAvatar } from '../../../contracts/room.ts';
import { THEMES } from '../../../presets/themes.ts';
import { Chip, Icon, LikesRow, PanelSection, PanelShell, Segmented, ThemeCard, cx } from '../../../ui/index.ts';
import { Ask } from '../../ask/Ask.tsx';
import { AskResults, tryAskCardAt } from '../../ask/AskResults.tsx';
import { lookFromCard, requestsFor } from '../../ask/logic.ts';
import { fittingKey, stepAt, tryLook } from '../../ask/look.ts';
import { ThemeSketch, ThumbOrSketch, sketchBoxes, thumbDesign, useThumb, useVisible } from '../../ask/preview.tsx';
import type { AppContextX } from '../../context.ts';
import { GuideCard } from '../../guide/GuideCard.tsx';
import { likesOfMembers, stepInfo, styleCandidates, topLiked } from '../../guide/index.ts';
import { PART_ORDER, PartPopover } from '../../parts/PartPopover.tsx';
import { pickByName } from '../../parts/follow.ts';
import { readOnlyReason } from '../narabe/index.tsx';
import { useLowScreen } from '../../parts/lowScreen.ts';
import { ColorwayPicker, TypesetPicker } from '../../look/pickers.tsx';
import { INK_NOTE, currentPresetId, isDarkPaper, isTryingTheme, withDensity } from './look.ts';
import s from './funiki.module.css';

/** 切りかえ。1093px の幅（パネル 336px）でも 1 行に入る呼び名 */
type Mode = 'list' | 'color' | 'font' | 'parts';
const MODES: { value: Mode; label: string }[] = [
  { value: 'list', label: '一覧' },
  { value: 'color', label: '色' },
  { value: 'font', label: 'フォント' },
  { value: 'parts', label: '部分ごと' },
];

// ───── 一覧 ─────

/** スタイルの一覧の i 番目をプレビュー（プレビューの帯の〔‹〕〔›〕で、前・次へ） */
export function tryThemeAt(ctx: AppContextX, i: number): void {
  const theme = THEMES[i];
  if (!theme) return;
  const look = withDensity(theme, ctx.store.design.peek().theme.density);
  void tryLook(ctx, { key: `theme:${theme.id}`, name: theme.name, look: { theme: look }, step: stepAt(i, THEMES.length, (j) => tryThemeAt(ctx, j)) });
}

/** このポスターを、そのスタイルで描いた小さな絵（描けないあいだは、色で塗った見取り図） */
function PosterThumb({ ctx, theme }: { ctx: AppContextX; theme: ThemeTokens }) {
  const { store } = ctx;
  const d = store.design.value;
  const look = useMemo(() => withDensity(theme, d.theme.density), [theme, d.theme.density]);
  const host = useRef<HTMLSpanElement>(null);
  const visible = useVisible(host);
  const design = useMemo(() => thumbDesign(d, { theme: look }), [d, look]);
  const thumb = useThumb(ctx, design, visible);
  const boxes = useComputed(() => sketchBoxes(ctx, store.design.value.layout, store.design.value.orientation)).value;
  return (
    <span ref={host} class={s.thumbHost}>
      <ThumbOrSketch src={thumb.url} onBroken={thumb.broken} sketch={<ThemeSketch theme={look} orientation={d.orientation} boxes={boxes} />} />
    </span>
  );
}

/** インクを多く使うスタイルの小さい印（しずく）。文は、そのスタイルをプレビューしたときだけ出す */
function InkMark() {
  return (
    <span class={s.ink} title={INK_NOTE} aria-label={INK_NOTE} role="img" data-testid="ink-mark">
      <svg viewBox="0 0 12 14" width="10" height="12" aria-hidden="true">
        <path d="M6 1C4.4 3.6 2 6.2 2 8.6A4 4 0 0 0 10 8.6C10 6.2 7.6 3.6 6 1Z" fill="currentColor" />
      </svg>
    </span>
  );
}

function ThemeChoice({
  ctx,
  theme,
  index,
  applied,
  likedBy,
  compact,
  likeGuide,
}: {
  ctx: AppContextX;
  theme: ThemeTokens;
  index: number;
  applied: boolean;
  likedBy: { kind: SushiAvatar; name: string }[];
  compact: boolean;
  likeGuide?: string;
}) {
  const { store } = ctx;
  const d = store.design.value;
  const key = `theme:${theme.id}`;
  const busy = fittingKey(ctx).value === key;
  const t = ctx.trying.value;
  const trying = isTryingTheme(t?.patch.theme, theme);
  const liked = (store.likes.value[key] ?? []).includes(store.uid);
  const heavy = isDarkPaper(theme);

  const onTry = () => {
    if (trying) {
      ctx.stopTrying();
      return;
    }
    if (applied && !t) {
      ctx.toast({ text: `「${theme.name}」は反映済みです`, tone: 'info', ttl: 2500 });
      return;
    }
    if (applied) {
      // 反映済みのものを押したら、プレビューをやめて、みんなのポスターに戻る
      ctx.stopTrying();
      return;
    }
    tryThemeAt(ctx, index);
  };

  return (
    <div class={s.choice} data-theme={theme.id} data-testid="theme-choice" data-applied={applied ? 'true' : undefined} data-ink={heavy ? 'heavy' : undefined}>
      <ThemeCard
        name={theme.name}
        hint={heavy && trying ? INK_NOTE : undefined}
        orientation={d.orientation}
        preview={<PosterThumb ctx={ctx} theme={theme} />}
        trying={trying}
        applied={applied}
        likedBy={likedBy}
        liked={liked}
        onLike={() => store.toggleLike(key)}
        onTry={onTry}
        busy={busy}
        compact={compact}
        likeGuide={likeGuide}
      />
      {heavy && <InkMark />}
    </div>
  );
}

/** 「みんなの♡」に出すもの（id → 名前・小さな絵・押したときのプレビュー） */
function useLikedRow(ctx: AppContextX) {
  const { store } = ctx;
  return useComputed(() => {
    const likes = likesOfMembers(store.likes.value ?? {}, (store.members.value ?? []).map((m) => m.uid));
    const options = store.options.value ?? {};
    const top = topLiked(likes, styleCandidates(options), 3);
    const base = store.design.value.theme;
    return top
      .map((x) => {
        if (x.id.startsWith('theme:')) {
          const i = THEMES.findIndex((t) => `theme:${t.id}` === x.id);
          const theme = THEMES[i];
          return theme ? { ...x, theme, pick: () => tryThemeAt(ctx, i) } : null;
        }
        const m = /^opt:(.+):(\d+)$/.exec(x.id);
        if (!m) return null;
        const req = (store.requests.value ?? []).find((r) => r.id === m[1]);
        const cards = options[m[1]!]?.cards ?? [];
        const index = Number(m[2]);
        const look = lookFromCard(cards[index], base);
        if (!req || !look) return null;
        const k = cards.slice(0, index).filter((c) => c.kind === 'theme').length;
        return { ...x, theme: look.theme, pick: () => tryAskCardAt(ctx, req, cards, k) };
      })
      .filter((x): x is NonNullable<typeof x> => !!x);
  }).value;
}

function Gallery({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const low = useLowScreen();
  const current = currentPresetId(THEMES, store.design.value.theme);
  const trying = ctx.trying.value?.patch.theme;
  const tryingIdx = trying ? THEMES.findIndex((t) => isTryingTheme(trying, t)) : -1;
  const liked = useLikedRow(ctx);
  const likes = useComputed(() => {
    const out: Record<string, { kind: SushiAvatar; name: string }[]> = {};
    const members = store.members.value;
    for (const t of THEMES) {
      const uids = [...new Set(store.likes.value[`theme:${t.id}`] ?? [])];
      out[t.id] = uids
        .map((u) => members.find((m) => m.uid === u))
        .filter((m): m is NonNullable<typeof m> => !!m)
        .map((m) => ({ kind: m.avatar, name: m.name }));
    }
    return out;
  }).value;
  const previewingLiked = liked.find((x) => trying && isTryingTheme(trying, x.theme))?.id ?? null;
  return (
    <>
      {liked.length > 0 && (
        <div class={s.likes}>
          <LikesRow
            items={liked.map((x) => ({ id: x.id, label: x.label, count: x.count, thumb: <PosterThumb ctx={ctx} theme={x.theme} /> }))}
            onPick={(id) => {
              const hit = liked.find((x) => x.id === id);
              if (!hit) return;
              if (id === previewingLiked) ctx.stopTrying();
              else hit.pick();
            }}
            previewing={previewingLiked}
            applied={current ? `theme:${current}` : null}
          />
        </div>
      )}
      <div class={s.grid} data-testid="theme-gallery" data-guide="theme-cards">
        {THEMES.map((t, i) => (
          <ThemeChoice
            ctx={ctx}
            theme={t}
            index={i}
            applied={t.id === current}
            likedBy={likes[t.id] ?? []}
            compact={low}
            // ♡の光は 1 つだけ: プレビュー中のカード（無ければ最初のカード）
            likeGuide={i === (tryingIdx >= 0 ? tryingIdx : 0) ? 'like' : undefined}
          />
        ))}
      </div>
    </>
  );
}

// ───── 色・フォント ─────

/** 色・フォントの入口で、最後に押したもの（もう一度押したらプレビューをやめるため） */
const lastPick = new WeakMap<AppContextX, Signal<{ key: string; theme: ThemeTokens } | null>>();
function lastOf(ctx: AppContextX) {
  let s = lastPick.get(ctx);
  if (!s) lastPick.set(ctx, (s = signal(null)));
  return s;
}

function LookPicker({ ctx, what }: { ctx: AppContextX; what: 'color' | 'font' }) {
  const last = lastOf(ctx);
  const t = ctx.trying.value;
  const tryingKey = last.value && t && isTryingTheme(t.patch.theme, last.value.theme) ? last.value.key : null;
  // 部品の ThemeCard が台紙（MiniSheet）を持つので、ここは中身だけを渡す
  const thumb = (theme: ThemeTokens) => <PosterThumb ctx={ctx} theme={theme} />;
  const onTry = (o: { key: string; name: string; theme: ThemeTokens; what: 'color' | 'font' }) => {
    if (o.key === tryingKey) {
      ctx.stopTrying();
      return;
    }
    const theme = withDensity(o.theme, ctx.store.design.peek().theme.density);
    last.value = { key: o.key, theme };
    void tryLook(ctx, { key: o.key, name: o.name, look: { theme }, what: o.what });
  };
  const P = what === 'color' ? ColorwayPicker : TypesetPicker;
  return (
    <div class={s.picker} data-testid={`look-${what}`}>
      <P ctx={ctx} thumb={thumb} onTry={onTry} tryingKey={tryingKey} />
    </div>
  );
}

// ───── 部分ごと ─────

function Parts({ ctx }: { ctx: AppContextX }) {
  const picked = ctx.pickedPart.value?.part ?? null;
  return (
    <PanelSection title="変える部分">
      <div class={s.parts} data-testid="part-chips">
        {PART_ORDER.map((p) => (
          <Chip size="sm" label={PART_NAMES[p]} selected={picked === p} onClick={() => (ctx.pickedPart.value = picked === p ? null : pickByName(p))} />
        ))}
      </div>
      <p class={s.partsHint}>
        <Icon name="pointer" size={14} />
        ポスターの上で選ぶこともできます
      </p>
    </PanelSection>
  );
}

// ───── パネル ─────

const Funiki: PanelComponent = ({ ctx: c }) => {
  const ctx = c as AppContextX;
  const [mode, setMode] = useState<Mode>('list');
  const reason = readOnlyReason(ctx);
  const hasResults = useComputed(() => requestsFor(ctx.store.requests.value, 'theme').length > 0).value;
  const step = stepInfo('funiki');
  const tabsRef = useRef<HTMLDivElement>(null);
  const changeMode = (m: Mode) => {
    setMode(m);
    // 一覧でプレビュー中のまま「色」「フォント」へ移ったら、帯の「4/16」（一覧の何番目か）は外す（いま見ている欄と合わない）
    const t = ctx.trying.peek();
    if (m !== 'list' && t?.step) ctx.tryOut({ label: t.label, patch: t.patch, apply: t.apply });
    // 切りかえたら、中身のはじめから見せる（前の一覧のスクロールの位置のまま、途中から見せない）
    const sc = tabsRef.current?.closest('[tabindex="-1"]');
    if (sc) sc.scrollTop = 0;
  };

  // 舞台の道具: 部分ごと = 部分を指さす、ほか = 見るだけ
  useEffect(() => {
    ctx.tool.value = mode === 'parts' ? 'style' : 'view';
    if (mode !== 'parts') ctx.pickedPart.value = null;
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
      title={step.heading}
      // 一言（step.line）は出さない: 「いまやること」と、ステップが変わった瞬間のカードが同じことを言う。
      // 低い画面で一覧を 1 段でも多く見せるため
      who={step.who ?? undefined}
      guide={<GuideCard ctx={ctx} />}
      ask={<Ask ctx={ctx} target="theme" />}
      data-testid="panel-funiki"
    >
      {/* 切りかえは中身の上に貼りつける（一覧をスクロールしても、いつでも替えられる） */}
      <div ref={tabsRef} data-guide="look-tabs" class={s.tabs}>
        <Segmented<Mode> block label="スタイルの決め方" value={mode} onChange={changeMode} options={MODES} />
      </div>
      {reason && (
        <p class={s.readOnly}>
          <Icon name="lock" size={16} />
          {reason}。プレビューはできます
        </p>
      )}
      <div class={cx(s.body)} data-mode={mode}>
        {mode === 'list' && <Gallery ctx={ctx} />}
        {(mode === 'color' || mode === 'font') && <LookPicker ctx={ctx} what={mode} />}
        {mode === 'parts' && <Parts ctx={ctx} />}
      </div>
      {hasResults && (
        <PanelSection title="リクエストした案">
          <AskResults ctx={ctx} target="theme" />
        </PanelSection>
      )}
      {mode === 'parts' && <PartPopover ctx={ctx} />}
    </PanelShell>
  );
};

export default Funiki;
