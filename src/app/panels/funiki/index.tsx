/**
 * タブ「スタイル」。色・フォント・形を決める。切りかえは 5 つ（順番は無い）。
 *   スタイル   一覧（いまのポスターを、そのスタイルで描いた小さな絵。2 列）。上に、あるときだけ「最近使ったスタイル」「みんなの♡」
 *   色         いまのスタイルのまま色だけ。いちばん上に「自分で色を選ぶ」
 *   フォント   いまのスタイルのままフォントだけ。カードは、そのフォントで書いた見本の文字
 *   図の形     結果の図の描き方だけ（形を選べる図のときだけ出る）
 *   部分ごと   ポスターの見出しや段落をクリックすると、そこだけ変えられる（部分の名前からも選べる）
 * カードの動きは、どれも同じ: カーソルを合わせる（0.35 秒）= プレビュー（自分の画面だけ）、クリック = 全員のポスターに反映（../../ask/hoverPeek.ts）。
 * 説明はパネルに置かない（はじめての札と〔使い方〕が受け持つ。AI-FIRST 8-1）。言葉でリクエストはカウンターだけ。
 * 舞台の道具は、このタブではいつも 'style'（文字の部分をクリックで選べる）。どこを開いていても、文字の部分が押されたら「部分ごと」に切りかえる。
 */
import { useComputed } from '@preact/signals';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { PanelComponent } from '../../../contracts/app.ts';
import type { ThemeTokens } from '../../../contracts/design.ts';
import { partNameOf } from '../../../contracts/poster.ts';
import type { PosterPart } from '../../../contracts/poster.ts';
import type { SushiAvatar } from '../../../contracts/room.ts';
import { ensureFonts, fontStack, nearestWeight } from '../../../poster/index.ts';
import { THEMES } from '../../../presets/themes.ts';
import { Avatar, Chip, Icon, LikesRow, PanelSection, PanelShell, ThemeCard, cx } from '../../../ui/index.ts';
import { applyPick, confirmOverflow, peekHandlers, peekKeyOf, stopPeek } from '../../ask/hoverPeek.ts';
import { lookFromCard } from '../../ask/logic.ts';
import type { LookPick } from '../../ask/look.ts';
import { fittingKey } from '../../ask/look.ts';
import { OverflowAsk } from '../../ask/OverflowAsk.tsx';
import { ThemeSketch, ThumbOrSketch, sketchBoxes, thumbDesign, useThumb, useVisible } from '../../ask/preview.tsx';
import type { AppContextX } from '../../context.ts';
import { likesOfMembers, styleCandidates, topLiked } from '../../guide/index.ts';
import { OWN_MARK, ShapeArt, TALL_NOTE, sceneNow, shapeItems, tallNow } from '../../look/figureShape.tsx';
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
import { MakeJump, StyleMake, canMakeStyle } from './StyleMake.tsx';
import s from './funiki.module.css';

type Mode = 'list' | 'color' | 'font' | 'shape' | 'parts';
const MODES: { value: Mode; label: string }[] = [
  { value: 'list', label: 'スタイル' },
  { value: 'color', label: '色' },
  { value: 'font', label: 'フォント' },
  { value: 'shape', label: '図の形' },
  { value: 'parts', label: '部分ごと' },
];

// ───── 小さな絵 ─────

/** このポスターを、そのスタイルで描いた小さな絵（描けないあいだは、色で塗った見取り図） */
function PosterThumb({ ctx, theme, typeScale, close }: { ctx: AppContextX; theme: ThemeTokens; typeScale?: number; /** タイトルのあたりを大きく切り出す（用紙全体を縮めると、書体と枠のちがいが見えない） */ close?: boolean }) {
  const { store } = ctx;
  const d = store.design.value;
  const look = useMemo(() => withDensity(theme, d.theme.density), [theme, d.theme.density]);
  const host = useRef<HTMLSpanElement>(null);
  const visible = useVisible(host);
  const design = useMemo(() => thumbDesign(d, { theme: look, ...(typeScale ? { type: { scale: typeScale } } : {}) }), [d, look, typeScale]);
  const thumb = useThumb(ctx, design, visible);
  const boxes = useComputed(() => sketchBoxes(ctx, store.design.value.layout, store.design.value.orientation)).value;
  return (
    <span ref={host} class={cx(s.thumbHost, close && s.close)} data-orientation={d.orientation}>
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
 * 見た目のカード 1 枚（スタイル・色・フォント共通）。カーソルを合わせる = プレビュー、クリック = 全員に反映。
 * 「プレビュー中」の札はカードには出さない（舞台の左上の札が言う。カードは「適用中」だけ）。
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
  orientation,
  name,
  same,
  mark,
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
  /** 絵の入れ物の向き（無ければポスターの向き。フォントの見本はいつも横） */
  orientation?: 'landscape' | 'portrait';
  /** カードの名前（無ければ pick.name。プレビューの札と言い方を変えるとき） */
  name?: string;
  /** 「適用中」とは言わないが、いまの見た目と同じ（プレビューも変更もしない） */
  same?: boolean;
  /** 名前の右の、控えめな印（♡の無いカードだけ） */
  mark?: string;
}) {
  const busy = fittingKey(ctx).value === pick.key;
  const peeking = peekKeyOf(ctx).value === pick.key;
  const h = peekHandlers(
    ctx,
    () => pick,
    () => applied || !!same,
  );
  const use = () => {
    if (applied || same) {
      stopPeek(ctx);
      return;
    }
    applyPick(ctx, pick, confirmOverflow(ctx));
  };
  return (
    <div
      class={cx(s.choice, peeking && s.peeking)}
      // 名前や余白をクリックしても反映する（枠とプレビューが出る範囲と、押せる範囲をそろえる）。絵のボタンと♡は、それぞれが受ける
      onClick={(e) => {
        if (!(e.target as Element).closest('button')) use();
      }}
      data-key={pick.key}
      data-testid={testid}
      data-applied={applied ? 'true' : undefined}
      onPointerEnter={h.onPointerEnter}
      onPointerLeave={h.onPointerLeave}
      onFocusIn={h.onFocusIn}
      onFocusOut={h.onFocusOut}
    >
      <ThemeCard
        name={name ?? pick.name}
        lead={lead}
        orientation={orientation ?? ctx.store.design.value.orientation}
        preview={preview}
        applied={applied}
        likedBy={likedBy}
        liked={liked}
        onLike={onLike}
        onTry={use}
        busy={busy}
        compact={compact}
      />
      {ink && <InkMark />}
      {mark && <span class={s.ownMark}>{mark}</span>}
    </div>
  );
}

// ───── スタイル ─────

function themePick(ctx: AppContextX, theme: ThemeTokens): LookPick {
  return { key: `theme:${theme.id}`, name: theme.name, look: { theme: withDensity(theme, ctx.store.design.peek().theme.density) } };
}

/** 「最近使ったスタイル」（あるときだけ）: 押すと、その見た目に戻る（全員のポスター） */
function Recent({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const list = recentLooks(ctx).value;
  const shown = recentToShow(list, store.design.value.theme);
  const members = store.members.value;
  if (shown.length === 0) return null;
  return (
    <div class={s.recent} data-testid="recent-looks">
      <h3 class={s.subTitle}>最近使ったスタイル</h3>
      <div class={s.recentRow}>
        {shown.map((r, i) => {
          const pick: LookPick = { key: `recent:${i}:${r.at}`, name: r.theme.name || '前のスタイル', look: { theme: r.theme, typeScale: r.typeScale } };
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
  // 「最近使ったスタイル」「みんなの♡」の段が出たり消えたりしたら、そのぶんスクロールを足して、一覧をポインタの下で動かさない
  // （押したカードの下に、別のカードが来ないように。空の箱で場所を取っておくことはしない）
  const gridRef = useRef<HTMLDivElement>(null);
  const gridTop = useRef<number | null>(null);
  const recent = recentToShow(recentLooks(ctx).value, store.design.value.theme).length > 0;
  const rows = `${recent ? 'r' : ''}${liked.length > 0 ? 'l' : ''}`;
  const canMake = canMakeStyle(ctx);
  const above = `${canMake ? 'm' : ''}${rows}`;
  const hadAbove = useRef(above);
  useLayoutEffect(() => {
    const g = gridRef.current;
    if (!g) return;
    const top = g.getBoundingClientRect().top;
    if (hadAbove.current !== above && gridTop.current !== null) {
      const sc = g.closest<HTMLElement>('[tabindex="-1"]');
      const d = top - gridTop.current;
      // いちばん上を見ているときに案内の 1 行だけが出たら、足さない（足すと、出たばかりの 1 行が隠れる）
      const onlyLine = hadAbove.current.replace('m', '') === rows;
      if (sc && Math.abs(d) > 1 && !(onlyLine && sc.scrollTop < 4)) sc.scrollTop += d;
    }
    hadAbove.current = above;
    gridTop.current = g.getBoundingClientRect().top;
  });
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
      {canMake && <MakeJump />}
      <Recent ctx={ctx} />
      {liked.length > 0 && (
        <div class={s.likes}>
          <LikesRow
            items={liked.map((x) => ({ id: x.id, label: x.label, count: x.count, thumb: <PosterThumb ctx={ctx} theme={x.theme} /> }))}
            onPick={(id) => applyPick(ctx, liked.find((x) => x.id === id)?.pick ?? null, confirmOverflow(ctx))}
            applied={current ? `theme:${current}` : null}
          />
        </div>
      )}
      <div ref={gridRef} class={s.listHead}>
        <h3 class={s.subTitle}>スタイル一覧</h3>
        <Shuffle ctx={ctx} />
      </div>
      <div class={s.grid} data-testid="theme-gallery" data-guide="theme-cards">
        {THEMES.map((t) => {
          const key = `theme:${t.id}`;
          return (
            <LookCard
              ctx={ctx}
              pick={themePick(ctx, t)}
              applied={t.id === current}
              preview={<PosterThumb ctx={ctx} theme={t} close />}
              orientation="landscape"
              likedBy={likes[t.id] ?? []}
              liked={(store.likes.value[key] ?? []).includes(store.uid)}
              onLike={() => store.toggleLike(key)}
              compact={low}
              ink={isDarkPaper(t)}
              testid="theme-choice"
            />
          );
        })}
        <StyleMake ctx={ctx} />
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

/** 〔シャッフル〕: ランダムな組み合わせを、全員のポスターに反映する（プレビューは無し）。押してから 1.2 秒は押せない */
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
      title="スタイル・色・フォントをランダムに組み合わせます"
    >
      <span class={s.dice} key={roll} data-roll={roll > 0 ? 'true' : undefined}>
        <Dice />
      </span>
      シャッフル
    </button>
  );
}

// ───── 色・フォント ─────

/**
 * フォントの見本: そのフォントで書いた文字（タイトルの書体で 2 行・本文の書体で 1 行）。
 * ポスターの小さな絵では字がつぶれて、書体のちがいが見えない。書体は、見えているカードの分だけ読みこむ。
 */
function FontSample({ theme }: { theme: ThemeTokens }) {
  const host = useRef<HTMLSpanElement>(null);
  const visible = useVisible(host);
  const { title, body } = theme.fonts;
  useEffect(() => {
    if (visible) void ensureFonts([title, body]).catch(() => undefined);
  }, [visible, title, body]);
  return (
    <span ref={host} class={s.fontSample} aria-hidden="true">
      <span class={s.fontTitle} style={{ fontFamily: fontStack(title), fontWeight: nearestWeight(title, theme.titleWeight) }}>
        ポスターの
        <br />
        タイトル
      </span>
      <span class={s.fontBody} style={{ fontFamily: fontStack(body), fontWeight: nearestWeight(body, 400) }}>
        本文はこの書体になります
      </span>
    </span>
  );
}

function Dots({ dots }: { dots: [string, string] }) {
  return (
    <>
      <span class={lookCss.dot} style={{ background: dots[0] }} />
      <span class={lookCss.dot} style={{ background: dots[1] }} />
    </>
  );
}

/** 色・フォントの一覧。もとは、いま全員に当たっているスタイル（プレビューで一覧が入れかわらないように） */
function LookGrid({ ctx, what }: { ctx: AppContextX; what: LookWhat }) {
  const applied = ctx.store.design.value.theme;
  const items = useMemo(() => {
    try {
      return lookItems(applied, applied, what);
    } catch {
      return [];
    }
  }, [applied, what]);
  return (
      <div class={s.grid} data-testid={what === 'color' ? 'colorway-picker' : 'typeset-picker'}>
        {items.map((it) => (
          <LookCard
            ctx={ctx}
            pick={{ key: it.key, name: it.name, look: { theme: withDensity(it.theme, applied.density) }, what }}
            applied={it.applied}
            lead={it.dots ? <Dots dots={it.dots} /> : undefined}
            preview={what === 'font' ? <FontSample theme={it.theme} /> : <PosterThumb ctx={ctx} theme={it.theme} />}
            orientation={what === 'font' ? 'landscape' : undefined}
            testid={`look-${what}`}
          />
        ))}
      </div>
  );
}

/** 図の形。もとは、いま全員に当たっているスタイル */
function ShapeGrid({ ctx }: { ctx: AppContextX }) {
  const theme = ctx.store.design.value.theme;
  const tall = tallNow(ctx);
  const items = useMemo(() => shapeItems(theme, tall), [theme, tall]);
  return (
    <>
      {tall && (
        <p class={s.tallNote} data-testid="shape-tall-note">
          {TALL_NOTE}
        </p>
      )}
      <div class={s.grid} data-testid="shape-picker">
        {items.map((it) => (
          <LookCard
            ctx={ctx}
            pick={it.pick}
            name={it.name}
            applied={it.applied}
            same={it.same}
            mark={it.own ? OWN_MARK : undefined}
            preview={<ShapeArt skin={it.skin} theme={theme} portrait={tall} />}
            orientation="landscape"
            testid="look-shape"
          />
        ))}
      </div>
    </>
  );
}

/** 色のいちばん上: 自分で色を選ぶ（「部分ごと」の「台紙と配色」を開く。好きな色を自由に選べる） */
function MakeColor({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" class={s.bigEntry} onClick={onOpen} data-testid="make-color">
      <span class={s.bigIcon} aria-hidden="true">
        <span class={s.wheel} />
      </span>
      <span class={s.bigText}>
        <b>自分で色を選ぶ</b>
        <span>紙・文字・強調の色を、好きな色に変えられます</span>
      </span>
      <Icon name="chevronRight" size={18} />
    </button>
  );
}

// ───── 部分ごと ─────

function Parts({ ctx }: { ctx: AppContextX }) {
  const picked = ctx.pickedPart.value?.part ?? null;
  const scene = useComputed(() => sceneNow(ctx)).value;
  return (
      <PanelSection title="変える部分を選ぶ">
        <div class={s.parts} data-testid="part-chips">
          {PART_ORDER.map((p) => (
            <Chip size="sm" label={partNameOf(p, scene)} selected={picked === p} onClick={() => (ctx.pickedPart.value = picked === p ? null : pickByName(p))} />
          ))}
        </div>
        <p class={s.partsNote}>ポスターの見出しや段落をクリックしても選べます</p>
      </PanelSection>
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
  const [picked, setMode] = useState<Mode>('list');
  // もとの図（形を選べない）のときは、「図の形」を出さない。開いているあいだに文章が替わったら、一覧に戻る
  const shapeOn = useComputed(() => sceneNow(ctx)).value;
  const mode: Mode = picked === 'shape' && !shapeOn ? 'list' : picked;
  const reason = readOnlyReason(ctx);
  const tabsRef = useRef<HTMLDivElement>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  // 「部分ごと」の窓は、選ぶとすぐ全員に当たる（帯を出さない）。下書きの仕組みはそのまま使う
  const live = useMemo(() => liveCtx(ctx), [ctx]);
  // 「最近使ったスタイル」の記録を始める（タブを開く前に当たったものは数えない）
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

  // 舞台の文字の部分がクリックされたら、「部分ごと」に切りかえる（選ばれた部分はそのまま）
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

  // 舞台でブロックの〔スタイル〕が押された: 「部分ごと」を開いて、そのブロックの見出しを選ぶ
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
      goal="色・フォント・形を決めます"
      data-testid="panel-funiki"
    >
      <div ref={tabsRef} data-guide="look-tabs" class={s.tabs} role="tablist" aria-label="スタイルの決め方">
        {MODES.filter((m) => m.value !== 'shape' || shapeOn).map((m) => (
          <button
            type="button"
            role="tab"
            class={s.tab}
            aria-selected={mode === m.value ? 'true' : 'false'}
            onClick={() => changeMode(m.value)}
            data-mode={m.value}
            data-testid={`funiki-tab-${m.value}`}
          >
            {m.label}
          </button>
        ))}
      </div>
      {reason && (
        <p class={s.readOnly}>
          <Icon name="lock" size={16} />
          {reason}。プレビューはできます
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
        {mode === 'font' && <LookGrid ctx={ctx} what="font" />}
        {mode === 'shape' && <ShapeGrid ctx={ctx} />}
        {mode === 'parts' && <Parts ctx={ctx} />}
      </div>
      {mode === 'parts' && <PartPopover ctx={live} />}
      <OverflowAsk ctx={ctx} />
    </PanelShell>
  );
};

export default Funiki;
