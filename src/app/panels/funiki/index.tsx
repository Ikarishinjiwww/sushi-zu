/**
 * タブ「スタイル」（作り直し 2）。ねらい: 「もとを選ぶ → 自分たちで変える」が見ただけで分かり、押したらその場でみんなのポスターが変わる。
 *   ① スタイル       もとになるスタイルの一覧（このポスターの小さな絵。2 列）。上に「さっきまでのスタイル」「みんなの♡」
 *   ② 色             いまのスタイルのまま色だけ。いちばん上に「自分で色を作る」の大きい入口
 *   ③ フォント       いまのスタイルのままフォントだけ
 *   ④ ここだけ変える ポスターの見出しや段落をクリックすると、そこだけ変えられる（部分の名前からも選べる）
 *   下にいつも: 言葉でリクエストの欄
 * カードの動きは、どれも同じ: のせる（0.35 秒）= のぞき見（自分だけ）、クリック = みんなのポスターが変わる（../../ask/hoverPeek.ts）。
 * 舞台の道具は、このタブではいつも 'style'（文字の部分をクリックで選べる）。①〜③で文字の部分が押されたら、④に切りかえる。
 */
import { useComputed } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { PanelComponent } from '../../../contracts/app.ts';
import type { ThemeTokens } from '../../../contracts/design.ts';
import { PART_NAMES } from '../../../contracts/poster.ts';
import type { PosterPart } from '../../../contracts/poster.ts';
import type { SushiAvatar } from '../../../contracts/room.ts';
import { THEMES } from '../../../presets/themes.ts';
import { Avatar, Chip, Icon, LikesRow, PanelSection, PanelShell, TabAbilities, ThemeCard, cx } from '../../../ui/index.ts';
import { Ask } from '../../ask/Ask.tsx';
import { AskResults } from '../../ask/AskResults.tsx';
import { applyPick, confirmOverflow, peekHandlers, peekKeyOf, stopPeek } from '../../ask/hoverPeek.ts';
import { lookFromCard, requestsFor } from '../../ask/logic.ts';
import type { LookPick } from '../../ask/look.ts';
import { fittingKey } from '../../ask/look.ts';
import { OverflowAsk } from '../../ask/OverflowAsk.tsx';
import { ThemeSketch, ThumbOrSketch, sketchBoxes, thumbDesign, useThumb, useVisible } from '../../ask/preview.tsx';
import type { AppContextX } from '../../context.ts';
import { likesOfMembers, styleCandidates, topLiked } from '../../guide/index.ts';
import { lookItems, type LookWhat } from '../../look/logic.ts';
import lookCss from '../../look/look.module.css';
import { PART_ORDER, PartPopover } from '../../parts/PartPopover.tsx';
import { pickByName, pickedFromElement, stageEl } from '../../parts/follow.ts';
import { useLowScreen } from '../../parts/lowScreen.ts';
import { readOnlyReason } from '../narabe/index.tsx';
import { INK_NOTE, currentPresetId, isDarkPaper, withDensity } from './look.ts';
import { liveCtx } from './live.ts';
import { recentLooks, recentToShow } from './recent.ts';
import { shuffleLook } from './shuffle.ts';
import s from './funiki.module.css';

const LEAD = (
  <>
    色・フォント・かたちを決めます。<b>もとになるスタイルを選んでから、自分たちで自由に変えられます</b>
  </>
);

type Mode = 'list' | 'color' | 'font' | 'parts';
const MODES: { value: Mode; num: string; label: string }[] = [
  { value: 'list', num: '1', label: 'スタイル' },
  { value: 'color', num: '2', label: '色' },
  { value: 'font', num: '3', label: 'フォント' },
  { value: 'parts', num: '4', label: 'ここだけ変える' },
];

// ───── 小さな絵 ─────

/** このポスターを、そのスタイルで描いた小さな絵（描けないあいだは、色で塗った見取り図） */
function PosterThumb({ ctx, theme, typeScale }: { ctx: AppContextX; theme: ThemeTokens; typeScale?: number }) {
  const { store } = ctx;
  const d = store.design.value;
  const look = useMemo(() => withDensity(theme, d.theme.density), [theme, d.theme.density]);
  const host = useRef<HTMLSpanElement>(null);
  const visible = useVisible(host);
  const design = useMemo(() => thumbDesign(d, { theme: look, ...(typeScale ? { type: { scale: typeScale } } : {}) }), [d, look, typeScale]);
  const thumb = useThumb(ctx, design, visible);
  const boxes = useComputed(() => sketchBoxes(ctx, store.design.value.layout, store.design.value.orientation)).value;
  return (
    <span ref={host} class={s.thumbHost}>
      <ThumbOrSketch src={thumb.url} onBroken={thumb.broken} sketch={<ThemeSketch theme={look} orientation={d.orientation} boxes={boxes} />} />
    </span>
  );
}

function InkMark() {
  return (
    <span class={s.ink} title={INK_NOTE} aria-label={INK_NOTE} role="img" data-testid="ink-mark">
      <svg viewBox="0 0 12 14" width="10" height="12" aria-hidden="true">
        <path d="M6 1C4.4 3.6 2 6.2 2 8.6A4 4 0 0 0 10 8.6C10 6.2 7.6 3.6 6 1Z" fill="currentColor" />
      </svg>
    </span>
  );
}

/**
 * 見た目のカード 1 枚（スタイル・色・フォント共通）。のせる = のぞき見、クリック = みんなのポスターが変わる。
 * 「プレビュー中」の札は出さない（のぞき見は舞台の左上の札が言う。カードは「適用中」だけ）。
 */
function LookCard({
  ctx,
  pick,
  applied,
  preview,
  lead,
  likedBy,
  liked,
  onLike,
  compact,
  ink,
  testid,
}: {
  ctx: AppContextX;
  pick: LookPick;
  applied: boolean;
  preview: preact.ComponentChildren;
  lead?: preact.ComponentChildren;
  likedBy?: { kind: SushiAvatar; name: string }[];
  liked?: boolean;
  onLike?: () => void;
  compact?: boolean;
  ink?: boolean;
  testid: string;
}) {
  const busy = fittingKey(ctx).value === pick.key;
  const peeking = peekKeyOf(ctx).value === pick.key;
  const h = peekHandlers(
    ctx,
    () => pick,
    () => applied,
  );
  return (
    <div
      class={cx(s.choice, peeking && s.peeking)}
      data-key={pick.key}
      data-testid={testid}
      data-applied={applied ? 'true' : undefined}
      onPointerEnter={h.onPointerEnter}
      onPointerLeave={h.onPointerLeave}
      onFocusIn={h.onFocusIn}
      onFocusOut={h.onFocusOut}
    >
      <ThemeCard
        name={pick.name}
        lead={lead}
        orientation={ctx.store.design.value.orientation}
        preview={preview}
        applied={applied}
        likedBy={likedBy}
        liked={liked}
        onLike={onLike}
        onTry={() => {
          if (applied) {
            stopPeek(ctx);
            return;
          }
          applyPick(ctx, pick, confirmOverflow(ctx));
        }}
        busy={busy}
        compact={compact}
      />
      {ink && <InkMark />}
    </div>
  );
}

// ───── ① スタイル ─────

function themePick(ctx: AppContextX, theme: ThemeTokens): LookPick {
  return { key: `theme:${theme.id}`, name: theme.name, look: { theme: withDensity(theme, ctx.store.design.peek().theme.density) } };
}

/** 「さっきまでのスタイル」: 押すと、その見た目に戻る（全員のポスター） */
function Recent({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const list = recentLooks(ctx).value;
  const shown = recentToShow(list, store.design.value.theme);
  const members = store.members.value;
  // 段は、空のときも同じ高さを取っておく（押した直後に段が増えて一覧がずれ、ポインタの下に別のカードが来ないように）
  return (
    <div class={s.recent} data-testid="recent-looks">
      <h3 class={s.subTitle}>さっきまでのスタイル</h3>
      <div class={s.recentRow}>
        {shown.length === 0 && <p class={s.recentEmpty}>変えたスタイルが、ここに並びます。押すと戻せます</p>}
        {shown.map((r, i) => {
          const pick: LookPick = { key: `recent:${i}:${r.at}`, name: r.theme.name || 'さっきのスタイル', look: { theme: r.theme, typeScale: r.typeScale } };
          const who = r.by ? members.find((m) => m.uid === r.by) : undefined;
          const h = peekHandlers(ctx, () => pick);
          return (
            <button
              type="button"
              class={cx(s.recentItem, peekKeyOf(ctx).value === pick.key && s.peeking)}
              onClick={() => applyPick(ctx, pick, confirmOverflow(ctx))}
              onPointerEnter={h.onPointerEnter}
              onPointerLeave={h.onPointerLeave}
              onFocusIn={h.onFocusIn}
              onFocusOut={h.onFocusOut}
              aria-label={`「${pick.name}」に戻す`}
              data-testid="recent-look"
            >
              <span class={s.recentThumb}>
                <PosterThumb ctx={ctx} theme={r.theme} typeScale={r.typeScale} />
              </span>
              <span class={s.recentName}>{pick.name}</span>
              {who && (
                <span class={s.recentWho}>
                  <Avatar kind={who.avatar} name={who.name} size={18} ring={false} />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** 「みんなの♡」に出すもの */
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
          const theme = THEMES.find((t) => `theme:${t.id}` === x.id);
          return theme ? { ...x, theme, pick: themePick(ctx, theme) } : null;
        }
        const m = /^opt:(.+):(\d+)$/.exec(x.id);
        if (!m) return null;
        const cards = options[m[1]!]?.cards ?? [];
        const card = cards[Number(m[2])];
        const look = lookFromCard(card, base);
        if (!look || !card) return null;
        return { ...x, theme: look.theme, pick: { key: x.id, name: card.kind === 'theme' ? card.label : look.theme.name, look } as LookPick };
      })
      .filter((x): x is NonNullable<typeof x> => !!x);
  }).value;
}

function Gallery({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const low = useLowScreen();
  const current = currentPresetId(THEMES, store.design.value.theme);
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
  return (
    <>
      <div class={s.howRow}>
        <p class={s.how} data-testid="peek-how">
          <Icon name="pointer" size={14} />
          <span>
            <span class={s.howSoft}>カードにポインタをのせると、のぞき見できます。</span>
            <b class={s.howKey}>クリックすると、みんなのポスターが変わります</b>
          </span>
        </p>
        <Shuffle ctx={ctx} />
      </div>
      <Recent ctx={ctx} />
      {/* 段は、♡がまだ無いときも同じ高さを取っておく（初めて♡が付いたときに、一覧がポインタの下でずれないように） */}
      {liked.length === 0 && (
        <div class={s.likes}>
          <h3 class={s.subTitle}>みんなの♡</h3>
          <p class={s.likesEmpty}>♡が多いスタイルが、ここに出ます</p>
        </div>
      )}
      {liked.length > 0 && (
        <div class={s.likes}>
          <LikesRow
            items={liked.map((x) => ({ id: x.id, label: x.label, count: x.count, thumb: <PosterThumb ctx={ctx} theme={x.theme} /> }))}
            onPick={(id) => applyPick(ctx, liked.find((x) => x.id === id)?.pick ?? null, confirmOverflow(ctx))}
            applied={current ? `theme:${current}` : null}
          />
          <p class={s.likesNote}>♡が多いスタイルが、ここに出ます</p>
        </div>
      )}
      <div class={s.grid} data-testid="theme-gallery" data-guide="theme-cards">
        {THEMES.map((t) => {
          const key = `theme:${t.id}`;
          return (
            <LookCard
              ctx={ctx}
              pick={themePick(ctx, t)}
              applied={t.id === current}
              preview={<PosterThumb ctx={ctx} theme={t} />}
              likedBy={likes[t.id] ?? []}
              liked={(store.likes.value[key] ?? []).includes(store.uid)}
              onLike={() => store.toggleLike(key)}
              compact={low}
              ink={isDarkPaper(t)}
              testid="theme-choice"
            />
          );
        })}
      </div>
    </>
  );
}

/** さいころの絵（部品の絵に無いので、ここで描く） */
function Dice() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <rect x="3.5" y="3.5" width="17" height="17" rx="4" fill="none" stroke="currentColor" stroke-width="2" />
      <circle cx="8.5" cy="8.5" r="1.5" fill="currentColor" />
      <circle cx="15.5" cy="15.5" r="1.5" fill="currentColor" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" />
      <circle cx="15.5" cy="8.5" r="1.5" fill="currentColor" />
      <circle cx="8.5" cy="15.5" r="1.5" fill="currentColor" />
    </svg>
  );
}

const SHUFFLE_WAIT_MS = 1200;
let lastShuffleId: string | null = null;

/** 〔シャッフル〕: でたらめな組み合わせを、みんなのポスターに当てる（のぞき見は無し）。押してから 1.2 秒は押せない */
function Shuffle({ ctx }: { ctx: AppContextX }) {
  const [wait, setWait] = useState(false);
  const [roll, setRoll] = useState(0);
  const canEdit = ctx.store.canEdit.value;
  const go = () => {
    if (wait || !canEdit) return;
    const cur = ctx.store.design.peek().theme;
    const r = shuffleLook(cur, lastShuffleId);
    if (!r) return;
    lastShuffleId = THEMES.find((t) => r.names[0] === t.name)?.id ?? null;
    setWait(true);
    setRoll((n) => n + 1);
    setTimeout(() => setWait(false), SHUFFLE_WAIT_MS);
    stopPeek(ctx);
    applyPick(ctx, { key: 'shuffle', name: r.label, look: { theme: r.theme }, toast: `シャッフル：${r.names.join('／')}` }, confirmOverflow(ctx));
  };
  return (
    <button
      type="button"
      class={s.shuffle}
      onClick={go}
      disabled={wait || !canEdit}
      data-testid="shuffle"
      title="スタイル・色・フォントを、でたらめに組み合わせます"
    >
      <span class={s.dice} key={roll} data-roll={roll > 0 ? 'true' : undefined}>
        <Dice />
      </span>
      シャッフル
    </button>
  );
}

// ───── ② 色・③ フォント ─────

function Dots({ dots }: { dots: [string, string] }) {
  return (
    <>
      <span class={lookCss.dot} style={{ background: dots[0] }} />
      <span class={lookCss.dot} style={{ background: dots[1] }} />
    </>
  );
}

/** 色・フォントの一覧。もとは、いま全員に当たっているスタイル（のぞき見で一覧が入れかわらないように） */
function LookGrid({ ctx, what }: { ctx: AppContextX; what: LookWhat }) {
  const applied = ctx.store.design.value.theme;
  const items = useMemo(() => {
    try {
      return lookItems(applied, applied, what);
    } catch {
      return [];
    }
  }, [applied, what]);
  const name = applied.name ? `「${applied.name}」` : 'いまのスタイル';
  return (
    <>
      <p class={s.how}>
        <span>
          {what === 'color' ? `${name}のまま、色だけを変えます。` : `${name}のまま、フォントだけを変えます。`}
          <b class={s.howKey}>クリックすると、みんなのポスターが変わります</b>
        </span>
      </p>
      <div class={s.grid} data-testid={what === 'color' ? 'colorway-picker' : 'typeset-picker'}>
        {items.map((it) => (
          <LookCard
            ctx={ctx}
            pick={{ key: it.key, name: it.name, look: { theme: withDensity(it.theme, applied.density) }, what }}
            applied={it.applied}
            lead={it.dots ? <Dots dots={it.dots} /> : undefined}
            preview={what === 'font' ? <span class={lookCss.zoom}>{<PosterThumb ctx={ctx} theme={it.theme} />}</span> : <PosterThumb ctx={ctx} theme={it.theme} />}
            testid={`look-${what}`}
          />
        ))}
      </div>
    </>
  );
}

/** ②のいちばん上: 自分で色を作る（④の「背景と配色」を開く。好きな色を自由に選べる） */
function MakeColor({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" class={s.bigEntry} onClick={onOpen} data-testid="make-color">
      <span class={s.bigIcon} aria-hidden="true">
        <span class={s.wheel} />
      </span>
      <span class={s.bigText}>
        <b>自分で色を作る</b>
        <span>背景・文字・強調の色を、好きな色に変えられます</span>
      </span>
      <Icon name="chevronRight" size={18} />
    </button>
  );
}

/** ③のいちばん上: 見出しだけ・本文だけ、別のフォントにもできる（④へ） */
function PartFontLink({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" class={s.smallEntry} onClick={onOpen} data-testid="part-font">
      <span>
        見出しだけ・本文だけ、別のフォントにもできます
        <b>④ ここだけ変える</b>
      </span>
      <Icon name="chevronRight" size={16} />
    </button>
  );
}

// ───── ④ ここだけ変える ─────

function Parts({ ctx }: { ctx: AppContextX }) {
  const picked = ctx.pickedPart.value?.part ?? null;
  return (
    <>
      <p class={s.partsLead}>
        <Icon name="pointer" size={16} />
        <span>
          <b>ポスターの見出しや段落をクリックすると、そこだけ変えられます</b>
          <span class={s.partsSub}>選ぶとすぐ、みんなのポスターが変わります</span>
        </span>
      </p>
      <PanelSection title="名前から選ぶ">
        <div class={s.parts} data-testid="part-chips">
          {PART_ORDER.map((p) => (
            <Chip size="sm" label={PART_NAMES[p]} selected={picked === p} onClick={() => (ctx.pickedPart.value = picked === p ? null : pickByName(p))} />
          ))}
        </div>
      </PanelSection>
    </>
  );
}

/** 舞台のブロックの〔スタイル〕から来たとき: そのブロックの見出しを選ぶ（無ければ、そのブロックの本文） */
function pickInBlock(block: string): ReturnType<typeof pickByName> | null {
  const st = stageEl();
  if (!st) return null;
  const root = st.querySelector(`[data-block="${block}"]`);
  if (!root) return null;
  const order: PosterPart[] = block === 'title' ? ['title'] : ['heading', 'label', 'body', 'panel'];
  for (const part of order) {
    const el = root.matches(`[data-part="${part}"]`) ? root : root.querySelector(`[data-part="${part}"]`);
    if (el && !el.closest('[data-sticker]')) return pickedFromElement(el, part);
  }
  return null;
}

// ───── パネル ─────

const Funiki: PanelComponent = ({ ctx: c }) => {
  const ctx = c as AppContextX;
  const [mode, setMode] = useState<Mode>('list');
  const reason = readOnlyReason(ctx);
  const hasResults = useComputed(() => requestsFor(ctx.store.requests.value, 'theme').length > 0).value;
  const tabsRef = useRef<HTMLDivElement>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  // ④の窓は、選ぶとすぐ全員に当たる（帯を出さない）。下書きの仕組みはそのまま使う
  const live = useMemo(() => liveCtx(ctx), [ctx]);
  const low = useLowScreen();
  // 「さっきまでのスタイル」の記録を始める（タブを開く前に当たったものは数えない）
  recentLooks(ctx);

  const changeMode = (m: Mode) => {
    stopPeek(ctx);
    setMode(m);
    if (m !== 'parts') ctx.pickedPart.value = null;
    const sc = tabsRef.current?.closest('[tabindex="-1"]');
    if (sc) sc.scrollTop = 0;
  };

  // 舞台の道具: このタブではいつも、文字の部分をクリックで選べる
  useEffect(() => {
    ctx.tool.value = 'style';
  }, [ctx]);
  useEffect(
    () => () => {
      stopPeek(ctx);
      ctx.pickedPart.value = null;
    },
    [ctx],
  );

  // ①〜③で舞台の文字の部分がクリックされたら、④に切りかえる（選ばれた部分はそのまま）
  useEffect(
    () =>
      ctx.pickedPart.subscribe((p) => {
        if (p && modeRef.current !== 'parts') {
          stopPeek(ctx);
          setMode('parts');
        }
      }),
    [ctx],
  );

  // 舞台でブロックの〔スタイル〕が押された: ④を開いて、そのブロックの見出しを選ぶ
  useEffect(
    () =>
      ctx.styleBlock.subscribe((b) => {
        if (!b) return;
        stopPeek(ctx);
        setMode('parts');
        // パネルが替わった直後は、舞台の描き直しを 1 フレーム待つ
        requestAnimationFrame(() => {
          const p = pickInBlock(b);
          ctx.pickedPart.value = p ?? pickByName('heading');
          ctx.styleBlock.value = null;
        });
      }),
    [ctx],
  );

  return (
    <PanelShell
      mission="funiki"
      kicker=""
      title="スタイル"
      // ほかのタブと同じ「このタブでできること」の箱。低い画面では、カードの 2 段目を見せるため出さない
      guide={low ? undefined : <TabAbilities lead={LEAD} items={[]} memory="funiki" />}
      ask={<Ask ctx={ctx} target="theme" placeholder="イメージを言葉で（例：落ち着いた感じ）" />}
      data-testid="panel-funiki"
    >
      <div ref={tabsRef} data-guide="look-tabs" class={s.tabs} role="tablist" aria-label="スタイルの決め方">
        {MODES.map((m) => (
          <button
            type="button"
            role="tab"
            class={s.tab}
            aria-selected={mode === m.value ? 'true' : 'false'}
            onClick={() => changeMode(m.value)}
            data-mode={m.value}
            data-testid={`funiki-tab-${m.value}`}
          >
            <span class={s.tabNum} aria-hidden="true">
              {m.num}
            </span>
            {m.label}
          </button>
        ))}
      </div>
      {reason && (
        <p class={s.readOnly}>
          <Icon name="lock" size={16} />
          {reason}。のぞき見はできます
        </p>
      )}
      <div class={s.body} data-mode={mode}>
        {mode === 'list' && <Gallery ctx={ctx} />}
        {mode === 'color' && (
          <>
            <MakeColor
              onOpen={() => {
                setMode('parts');
                ctx.pickedPart.value = pickByName('paper');
              }}
            />
            <LookGrid ctx={ctx} what="color" />
          </>
        )}
        {mode === 'font' && (
          <>
            <PartFontLink
              onOpen={() => {
                setMode('parts');
                ctx.pickedPart.value = pickByName('heading');
              }}
            />
            <LookGrid ctx={ctx} what="font" />
          </>
        )}
        {mode === 'parts' && <Parts ctx={ctx} />}
      </div>
      {hasResults && (
        <PanelSection title="リクエストした案">
          <p class={s.askNote}>イメージを言葉で伝えると、案が3つ届きます。のせるとのぞき見、クリックで変わります</p>
          <AskResults ctx={ctx} target="theme" />
        </PanelSection>
      )}
      {!hasResults && mode === 'list' && <p class={s.askNote}>下の欄にイメージを言葉で伝えると、案が3つ届きます（例：落ち着いた感じ）</p>}
      {mode === 'parts' && <PartPopover ctx={live} />}
      <OverflowAsk ctx={ctx} />
    </PanelShell>
  );
};

export default Funiki;
