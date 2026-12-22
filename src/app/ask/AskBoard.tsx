/**
 * ボード（AskBoard）— リクエスト 1 件の、進みぐあいと案。右のパネルに、タブの中身のかわりに出る（置くのは役 P。ctx.board が null でないとき）。
 *
 *   ← ◯◯に戻る
 *   だれが・何を（アドバイスのときは「アドバイス」）
 *   進みぐあい（出た言葉を上から積む。終わったものに ✓、いまのものは動く点）
 *   say（店のキャラクターの声）
 *   カード（横長: 左に小さなポスター 128px、右に名前・ひとこと。折り返して切らない）
 *     theme・arrange … カーソルを合わせる = プレビュー（大きいままのポスターで）、クリック = 全員に反映
 *     image          … 3 つ横並び。クリック = ポスターに置く（引いて置くこともできる）
 *     choice         … 幅いっぱいの文字のカード。クリック = そのリクエストし直す
 *     アドバイス     … 理由（why）が先。キャラクターの声で切らずに → その下に絵・名前・ひとこと
 *   はじめの 2 回だけ、使い方の 1 行
 *   これまでのリクエスト（ほかの人のものも。押すと、そのボードに）
 */
import { useComputed } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { AiCard, AiOptions, AiRequest } from '../../contracts/ai.ts';
import { REQUEST_TEXT_MAX } from '../../contracts/ai.ts';
import type { AssetMeta } from '../../contracts/assets.ts';
import type { DesignState } from '../../contracts/design.ts';
import { figureSkinOf } from '../../contracts/design.ts';
import { PART_NAMES, partNameOf } from '../../contracts/poster.ts';
import { SHAPE_NAMES, sceneNow, shapeName, shapeOnly, shapePick, shapeToast, tallNow } from '../look/figureShape.tsx';
import type { Member } from '../../contracts/room.ts';
import { Avatar, Button, DRAG_ASSET, DRAG_OPTION, Icon, LikeButton, MiniSheet, Spinner, Sushi, cx } from '../../ui/index.ts';
import { drawingProgress } from '../../ai/work.ts';
import type { AppContextX } from '../context.ts';
import { sameTokens } from '../parts/draft.ts';
import { applyArrange, arrangeFromCard, arrangePatch, isArrangeApplied, peekArrange } from './arrange.ts';
import { applyPick, confirmOverflow, markClicked, peekHandlers, peekKeyOf } from './hoverPeek.ts';
import { cardCount, friendlyError, lookFromCard, optionLikeId, viewOf, WORDS, type RequestView } from './logic.ts';
import type { LookPick } from './look.ts';
import { fittingKey } from './look.ts';
import { ThemeSketch, ThumbOrSketch, sketchBoxes, thumbDesign, useThumb, useVisible } from './preview.tsx';
import { sentHere } from './sent.ts';
import { swapTarget, applyImage } from './swap.ts';
import s from './board.module.css';

const HINT = 'カードにカーソルを合わせると、自分の画面だけでプレビューできます。クリックすると、全員のポスターに反映されます';
const HINT_IMAGE = 'クリックすると、ポスターに置けます。ドラッグして好きな場所に置くこともできます';
const HINT_SWAP = 'クリックすると、ポスターのイラストと入れ替わります';
/** 同じ内容を、部屋の画風とは別の画風でもう一度リクエストリクエストするときに付ける（読みとり役がこの言葉を知っている） */
const OTHER_STYLES = '（ほかの画風で）';

/** 届いた文の終わりの「。」は取って出す（ふきだし・理由は言い切りの短い声なので） */
function noStop(t: string): string {
  return t.replace(/[。．.]+\s*$/u, '');
}

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeLocal(key: string, v: string): void {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* 覚えられなくてもよい */
  }
}

export function ago(now: number, at: number): string {
  const m = Math.floor(Math.max(0, now - at) / 60000);
  if (m < 1) return 'たった今';
  if (m < 60) return `${m}分前`;
  return `${Math.floor(m / 60)}時間前`;
}

export const isAdvice = (req: AiRequest): boolean => !req.text && req.target === 'auto' && !req.follow;

/** スタンプを作るリクエスト（イラストのタブの「ここにないスタンプ」から） */
export const isStampRequest = (req: AiRequest): boolean => (req.target as string) === 'stamp';

/**
 * 見出しに出す、リクエストの内容。
 * 絵についての空のリクエストは「清書」（もとが写真・手描き・自分の画像）か「描き直し」（言葉で描いた絵）。
 */
export function words(req: AiRequest, assets: readonly AssetMeta[]): string {
  if (isStampRequest(req)) return `スタンプ「${req.text}」`;
  const from = req.about?.assetId;
  const other = req.text === OTHER_STYLES;
  if (from && (!req.text || other)) {
    const kind = assets.find((a) => a.id === from)?.kind;
    return `${kind === 'drawing' || kind === 'upload' ? '清書' : '描き直し'}${other ? OTHER_STYLES : ''}`;
  }
  if (isAdvice(req)) return 'アドバイス';
  return req.text ? `「${req.text}」` : WORDS.omakase;
}

function aboutText(req: AiRequest, scene: boolean): string | null {
  const a = req.about;
  if (a?.part && PART_NAMES[a.part]) return `${partNameOf(a.part, scene)}について`;
  if (a?.block) return 'ブロックについて';
  if (a?.assetId) return 'このイラストについて';
  if (a?.card) return '前の案をもとにリクエスト';
  return null;
}

/** 1 行の短い状態（「3つの案」「案を3つ考えています…」） */
export function summaryOf(view: RequestView): string {
  switch (view.state) {
    case 'working':
      return view.note;
    case 'paused':
      return '途中で止まっています';
    case 'error':
      return 'うまくいきませんでした';
    case 'arriving':
      return WORDS.arriving;
    case 'refused':
      return '代わりの案';
    case 'done':
      return view.options.advice ? `気になった点が${cardCount(view.options)}つ` : `${cardCount(view.options)}つの案`;
  }
}

/** 進みぐあいの言葉を、出た順に覚える（この画面だけ。読みこみ直すと、いまの言葉だけになる） */
const notesSeen = new Map<string, string[]>();
function notesOf(reqId: string, now: string | null): string[] {
  let list = notesSeen.get(reqId);
  if (!list) notesSeen.set(reqId, (list = []));
  if (now && list[list.length - 1] !== now) {
    // 「描いています（1/3）」は 1 行だけにして、数字を入れかえる
    const last = list[list.length - 1];
    if (last && drawingProgress(last) && drawingProgress(now)) list[list.length - 1] = now;
    else list.push(now);
  }
  return list.slice(-5);
}

// ───── 本体 ─────

export function AskBoard({ ctx, backLabel, onBack }: { ctx: AppContextX; backLabel: string; onBack: () => void }) {
  const { store } = ctx;
  const b = ctx.board.value;
  const all = useComputed(() =>
    (store.requests.value ?? [])
      .filter((r) => !!r && typeof r.id === 'string')
      .slice()
      .sort((a, c) => (c.at ?? 0) - (a.at ?? 0) || (a.id < c.id ? 1 : -1)),
  ).value;
  const req = b && b !== 'list' ? all.find((r) => r.id === b.reqId) ?? null : null;
  const others = all.filter((r) => r.id !== req?.id).slice(0, 20);
  // 使い方の 1 行は、はじめの 2 回だけ
  const [hint] = useState(() => {
    const n = Number(readLocal('sushi:board-hint') ?? '0') || 0;
    writeLocal('sushi:board-hint', String(n + 1));
    return n < 2;
  });
  return (
    <aside class={s.board} aria-label="リクエストの案" data-testid="ask-board">
      <div class={s.top}>
        <button type="button" class={s.back} onClick={onBack} data-testid="board-back">
          <Icon name="chevronLeft" size={16} stroke={2.4} />
          {backLabel}
        </button>
      </div>
      <div class={s.scroll} tabIndex={-1}>
        {req ? <Request ctx={ctx} req={req} hint={hint} /> : b !== 'list' && <p class={s.gone}>このリクエストは見つかりませんでした</p>}
        {others.length > 0 && (
          <section class={s.history} data-testid="board-history">
            <h3 class={s.histTitle}>これまでのリクエスト</h3>
            {others.map((r) => (
              <HistoryRow ctx={ctx} req={r} />
            ))}
          </section>
        )}
      </div>
    </aside>
  );
}

/** リクエストした人が、もうルームにいないとき */
const GONE = '退室した人';
function Gone() {
  return (
    <span class={s.dot} aria-hidden="true">
      <Icon name="people" size={13} />
    </span>
  );
}

function HistoryRow({ ctx, req }: { ctx: AppContextX; req: AiRequest }) {
  const { store } = ctx;
  const m = store.members.value.find((x) => x.uid === req.by);
  const view = viewOf(req, store.options.value[req.id], store.helperAlive.value);
  return (
    <button type="button" class={s.histRow} onClick={() => (ctx.board.value = { reqId: req.id })} data-testid="board-history-row">
      {m ? <Avatar kind={m.avatar} name={m.name} size={22} ring={false} /> : <Gone />}
      <span class={s.histWords}>
        {!m && <span class={s.histGone}>{GONE}</span>}
        {words(req, store.assets.value)}
      </span>
      <span class={s.histState}>{summaryOf(view)}</span>
      <span class={s.histAgo}>{ago(store.now(), req.at)}</span>
    </button>
  );
}

function Request({ ctx, req, hint }: { ctx: AppContextX; req: AiRequest; hint: boolean }) {
  const { store } = ctx;
  const options = store.options.value[req.id];
  const alive = store.helperAlive.value;
  const view = viewOf(req, options, alive);
  const m = store.members.value.find((x) => x.uid === req.by) ?? null;
  const name = req.by === store.uid ? 'あなた' : m?.name ?? GONE;
  const about = aboutText(req, sceneNow(ctx));
  const canAsk = !!store.me.value && alive;
  const working = view.state === 'working';
  const seen = notesOf(req.id, working ? view.note : null);
  // 止まっているあいだは、途中の言葉ではなく「止まっている」と言う（動く印も出さない）
  const notes = view.state === 'paused' ? [] : seen;
  const finished = view.state === 'done' || view.state === 'refused';
  // 届いたら、進みぐあいはたたむ（この画面で動いているのを見ていたときだけ、0.2 秒で縮める。前のリクエストでは出さない）
  const sawWorking = useRef(!finished);
  if (!finished) sawWorking.current = true;
  const [folding, setFolding] = useState(false);
  useEffect(() => {
    if (!finished || !sawWorking.current) return;
    sawWorking.current = false;
    setFolding(true);
    const t = setTimeout(() => setFolding(false), 220);
    return () => clearTimeout(t);
  }, [finished]);
  const showSteps = (!finished || folding) && view.state !== 'error';
  const again = () => {
    if (!canAsk) return;
    const id = store.request(req.text, req.target, { ...(req.about ? { about: req.about } : {}), ...(req.follow ? { follow: req.follow } : {}) });
    sentHere.add(id);
    ctx.board.value = { reqId: id };
  };
  return (
    <section class={s.req} data-req={req.id} data-state={view.state} data-testid="ask-request">
      <p class={s.who}>
        {m ? <Avatar kind={m.avatar} name={m.name} size={24} ring={false} /> : <Gone />}
        <span>{name}</span>
        <span class={s.ago}>{ago(store.now(), req.at)}</span>
      </p>
      <h2 class={s.words}>{words(req, store.assets.value)}</h2>
      {about && <p class={s.about}>{about}</p>}

      {/* 進みぐあい: 出た言葉を上から積む */}
      {showSteps && (
        <ol class={cx(s.steps, folding && s.stepsFold)} aria-live="polite" data-testid="ask-working">
          {notes.map((n, i) => {
            const now = !finished && i === notes.length - 1;
            return (
              <li class={cx(s.step, now && s.stepNow)}>
                {now ? <span class={s.pulse} aria-hidden="true" /> : <Icon name="check" size={14} stroke={2.8} class={s.stepDone} />}
                <span>{n}</span>
              </li>
            );
          })}
          {notes.length === 0 && !finished && (
            <li class={cx(s.step, s.stepNow)}>
              <span class={view.state === 'paused' ? s.still : s.pulse} aria-hidden="true" />
              <span>{view.state === 'paused' ? WORDS.paused : view.state === 'arriving' ? WORDS.arriving : WORDS.working}</span>
            </li>
          )}
        </ol>
      )}
      {view.state === 'error' && (
        <div class={s.error} data-testid="ask-error">
          <p>
            {friendlyError(view.message)}
            <span class={s.errorNext}>
              {canAsk
                ? '言い方を変えると、うまくいくことがあります'
                : store.isHost.value
                  ? 'APIキーを入力すると、もう一度リクエストできます'
                  : 'ホストがルームを開くと、もう一度リクエストできます'}
            </span>
          </p>
          {canAsk && (
            <Button size="sm" variant="plain" icon="retry" onClick={again} data-testid="ask-again">
              もう一度リクエスト
            </Button>
          )}
        </div>
      )}
      {finished && <Done ctx={ctx} req={req} options={(view as Extract<RequestView, { state: 'done' | 'refused' }>).options} refused={view.state === 'refused'} hint={hint} />}
    </section>
  );
}

function Done({ ctx, req, options, refused, hint }: { ctx: AppContextX; req: AiRequest; options: AiOptions; refused: boolean; hint: boolean }) {
  const cards = options.cards.slice(0, 4);
  const images = cards.filter((c) => c.kind === 'image');
  const say = noStop(options.say || (refused ? '' : 'できました'));
  // カードの下の 1 行（はじめの 2 回だけ）は、カードの種類で言い分ける。言葉のカードだけのときは出さない
  const swap = images.length > 0 && !!swapTarget(ctx, req, options);
  const { store } = ctx;
  // 部屋の画風が決まっていると 3 つとも同じ画風で届くので、ほかの画風でも見られるように
  const canOther = images.length > 0 && !isStampRequest(req) && !!store.artStyle.value && !!store.me.value && store.helperAlive.value;
  const others = () => {
    const base = req.text.split(OTHER_STYLES).join('').trim();
    const room = REQUEST_TEXT_MAX - Array.from(OTHER_STYLES).length;
    const id = store.request(`${Array.from(base).slice(0, room).join('')}${OTHER_STYLES}`, req.target, req.about ? { about: req.about } : undefined);
    sentHere.add(id);
    ctx.board.value = { reqId: id };
  };
  const looks = cards.some((c) => c.kind === 'theme' || c.kind === 'arrange');
  const hintText = !hint ? null : looks ? HINT : images.length > 0 ? (swap ? HINT_SWAP : HINT_IMAGE) : null;
  return (
    <div class={s.done} data-testid="ask-done">
      {(say || refused) && (
        <p class={s.say}>
          <span class={s.sayFace} aria-hidden="true">
            <Sushi kind="maguro" size={24} />
          </span>
          <span class={s.sayText}>
            {say}
            {refused && (options.cards.length > 0 ? `${say ? '。' : ''}代わりに、次のことができます` : '')}
          </span>
        </p>
      )}
      {images.length > 0 && (
        <div class={s.pics}>
          {cards.map((c, i) => (c.kind === 'image' ? <ImageCard ctx={ctx} req={req} options={options} card={c} index={i} /> : null))}
        </div>
      )}
      {canOther && (
        <button type="button" class={s.other} onClick={others} data-testid="ask-other-styles">
          ほかの画風でも見る
        </button>
      )}
      <div class={s.cards}>
        {cards.map((c, i) =>
          c.kind === 'theme' ? (
            <ThemeCard ctx={ctx} req={req} card={c} index={i} />
          ) : c.kind === 'arrange' ? (
            <ArrangeCard ctx={ctx} req={req} card={c} index={i} />
          ) : c.kind === 'choice' ? (
            <ChoiceCard ctx={ctx} req={req} card={c} index={i} />
          ) : null,
        )}
      </div>
      {hintText && <p class={s.hint}>{hintText}</p>}
    </div>
  );
}

// ───── カード ─────

function hereLikers(uids: readonly string[] | undefined, members: readonly Member[]): string[] {
  if (!Array.isArray(uids)) return [];
  const here = new Set(members.map((m) => m.uid));
  return [...new Set(uids.filter((u) => here.has(u)))];
}

/** 〔これをもとにリクエスト〕といいね（どのカードにも） */
function Extras({ ctx, req, card, index }: { ctx: AppContextX; req: AiRequest; card: AiCard; index: number }) {
  const { store } = ctx;
  const likeId = optionLikeId(req.id, index);
  const likers = hereLikers(store.likes.value[likeId], store.members.value);
  const base = () =>
    ctx.askWith(
      card.kind === 'image'
        ? { assetId: card.assetId, card: { reqId: req.id, index }, label: 'このイラストについて' }
        : { card: { reqId: req.id, index }, label: `「${Array.from(card.label).slice(0, 8).join('')}」をもとに` },
    );
  return (
    <span class={s.extras}>
      {!isStampRequest(req) && <button type="button" class={s.base} onClick={base} data-no-peek data-testid="ask-base">
        <span class={s.phrase}>これをもとに</span>
        <span class={s.phrase}>リクエスト</span>
      </button>}
      <LikeButton liked={likers.includes(store.uid)} count={likers.length} onToggle={() => store.toggleLike(likeId)} of={card.label} />
    </span>
  );
}

/** 理由（アドバイス）。キャラクターの声で、切らずに */
function Why({ text }: { text: string }) {
  return (
    <p class={s.why}>
      <span class={s.whyFace} aria-hidden="true">
        <Sushi kind="maguro" size={18} flat />
      </span>
      <span>{text}</span>
    </p>
  );
}

function Thumb({ ctx, design }: { ctx: AppContextX; design: DesignState | null }) {
  const host = useRef<HTMLSpanElement>(null);
  const visible = useVisible(host);
  const thumb = useThumb(ctx, design, visible);
  const d = ctx.store.design.value;
  const boxes = useComputed(() => sketchBoxes(ctx, ctx.store.design.value.layout, ctx.store.design.value.orientation)).value;
  return (
    <span ref={host} class={s.thumb}>
      <MiniSheet orientation={d.orientation}>
        <ThumbOrSketch src={thumb.url} onBroken={thumb.broken} sketch={<ThemeSketch theme={design?.theme ?? d.theme} orientation={d.orientation} boxes={boxes} layout={design?.layout} />} />
      </MiniSheet>
    </span>
  );
}

/** 横長のカードの形（左に小さなポスター、右に名前とひとこと） */
function Row({
  ctx,
  req,
  card,
  index,
  design,
  peeking,
  busy,
  applied,
  tag,
  disabled,
  onClick,
  hover,
  testid,
}: {
  ctx: AppContextX;
  req: AiRequest;
  card: Extract<AiCard, { kind: 'theme' | 'arrange' }>;
  index: number;
  design: DesignState | null;
  peeking: boolean;
  busy: boolean;
  applied: boolean;
  tag?: string;
  disabled: boolean;
  onClick: () => void;
  hover: ReturnType<typeof peekHandlers>;
  testid: string;
}) {
  const why = typeof card.why === 'string' && card.why.trim() ? noStop(card.why.trim()) : null;
  return (
    <div class={cx(s.card, peeking && s.peeking)} data-testid={testid} data-index={index} data-kind={card.kind}>
      {why && <Why text={why} />}
      <button
        type="button"
        class={s.row}
        onClick={onClick}
        onPointerEnter={hover.onPointerEnter}
        onPointerLeave={hover.onPointerLeave}
        onFocus={(e) => hover.onFocusIn(e as unknown as FocusEvent)}
        onBlur={(e) => hover.onFocusOut(e as unknown as FocusEvent)}
        disabled={disabled}
        aria-label={applied ? `${card.label}（適用中）` : `${card.label}に変更`}
      >
        <span class={s.thumbWrap}>
          <Thumb ctx={ctx} design={design} />
          {busy && (
            <span class={s.busy}>
              <Spinner size={16} />
            </span>
          )}
          {applied && <span class={s.applied}>適用中</span>}
        </span>
        <span class={s.text}>
          <span class={s.name}>
            {tag && <span class={s.tag}>{tag}</span>}
            {card.label}
          </span>
          {card.hint && <span class={s.sub}>{card.hint}</span>}
        </span>
      </button>
      <Extras ctx={ctx} req={req} card={card} index={index} />
    </div>
  );
}

function ThemeCard({ ctx, req, card, index }: { ctx: AppContextX; req: AiRequest; card: Extract<AiCard, { kind: 'theme' }>; index: number }) {
  const d = ctx.store.design.value;
  const look = useMemo(() => lookFromCard(card, d.theme), [card, d.theme]);
  const design = useMemo(() => (look ? thumbDesign(d, { theme: look.theme, type: { scale: look.typeScale ?? d.type.scale } }) : null), [look, d]);
  const key = `opt:${req.id}:${index}`;
  const applied = !!look && sameTokens(look.theme, d.theme, ['density']);
  // 図の形だけがちがう案は、スタイルのタブの「図の形」で選んだのと同じに扱う（名前と文字の大きさは今のまま・同じ知らせ）
  const tall = tallNow(ctx);
  const skin = look && look.typeScale === undefined && look.figureMaxScale === undefined ? shapeOnly(d.theme, look.theme) : null;
  // 適用したあとも、名前は同じ言い方のまま
  const shown = skin ?? (applied && card.label === SHAPE_NAMES[figureSkinOf(d.theme)] ? figureSkinOf(d.theme) : null);
  const pick: LookPick | null = !look ? null : skin ? shapePick(d.theme, skin, key, shapeName(skin, tall), shapeToast(d.theme, skin, tall)) : { key, name: card.label || look.theme.name, look };
  const hover = peekHandlers(
    ctx,
    () => pick,
    () => applied,
  );
  return (
    <Row
      ctx={ctx}
      req={req}
      // 形だけの案の名前は、「図の形」の欄と同じ言い方にそろえる（縦と横でちがう）
      card={shown ? { ...card, label: shapeName(shown, tall) } : card}
      index={index}
      design={design}
      peeking={peekKeyOf(ctx).value === key}
      busy={fittingKey(ctx).value === key}
      applied={applied}
      tag="スタイル"
      disabled={!look}
      onClick={() => pick && !applied && applyPick(ctx, pick, confirmOverflow(ctx))}
      hover={hover}
      testid="ask-theme-card"
    />
  );
}

function ArrangeCard({ ctx, req, card, index }: { ctx: AppContextX; req: AiRequest; card: Extract<AiCard, { kind: 'arrange' }>; index: number }) {
  const d = ctx.store.design.value;
  const a = useMemo(() => arrangeFromCard(card, d), [card, d.layout]);
  const design = useMemo(() => (a ? thumbDesign(d, arrangePatch(d, a)) : null), [a, d]);
  const key = `arr:${req.id}:${index}`;
  const label = card.label || '配置の案';
  const applied = useMemo(() => !!a && isArrangeApplied(d, a), [a, d]);
  const hover = peekHandlers(
    ctx,
    () => (a ? { key, run: () => peekArrange(ctx, label, a) } : null),
    () => applied,
  );
  return (
    <Row
      ctx={ctx}
      req={req}
      card={card}
      index={index}
      design={design}
      peeking={peekKeyOf(ctx).value === key}
      busy={false}
      applied={applied}
      tag="配置"
      disabled={!a}
      onClick={() => {
        if (!a || applied) return;
        markClicked(ctx, key);
        applyArrange(ctx, label, a);
      }}
      hover={hover}
      testid="ask-arrange-card"
    />
  );
}

function setDrag(e: DragEvent, entries: [string, string][], text: string) {
  const dt = e.dataTransfer;
  if (!dt) return;
  for (const [k, v] of entries) dt.setData(k, v);
  dt.setData('text/plain', text);
  dt.effectAllowed = 'copy';
}

function ImageCard({ ctx, req, options, card, index }: { ctx: AppContextX; req: AiRequest; options: AiOptions; card: Extract<AiCard, { kind: 'image' }>; index: number }) {
  const { store } = ctx;
  const src = store.assetSrc(card.assetId).value;
  const paper = store.design.value.theme.palette.paper;
  return (
    <div class={s.picCard} data-testid="ask-image-card" data-index={index}>
      <button
        type="button"
        class={s.picHit}
        draggable
        onDragStart={(e) =>
          setDrag(
            e as unknown as DragEvent,
            [
              [DRAG_ASSET, card.assetId],
              [DRAG_OPTION, `${req.id}:${index}`],
            ],
            card.label,
          )
        }
        onClick={() => {
          const r = applyImage(ctx, req, options, card.assetId);
          if (r === 'placed') ctx.toast({ text: `「${card.label}」をポスターに置きました。ドラッグで動かせます`, tone: 'info', ttl: 4000 });
          else if (r === 'swapped') ctx.toast({ text: `イラストを「${card.label}」に入れ替えました`, tone: 'info', ttl: 4000 });
        }}
        aria-label={`${card.label}をポスターに置く`}
      >
        <span class={s.pic} style={{ background: paper }}>
          {!src ? (
            <Spinner size={16} />
          ) : isStampRequest(req) ? (
            // スタンプの素材は黒い線。ポスターと同じように、スタイルの強調の色で見せる
            <span class={s.stamp} style={{ background: store.design.value.theme.palette.accent, maskImage: `url("${src}")`, WebkitMaskImage: `url("${src}")` }} />
          ) : (
            <img src={src} alt="" draggable={false} />
          )}
        </span>
        <span class={s.picName}>{card.label}</span>
      </button>
      <Extras ctx={ctx} req={req} card={card} index={index} />
    </div>
  );
}

function ChoiceCard({ ctx, req, card, index }: { ctx: AppContextX; req: AiRequest; card: Extract<AiCard, { kind: 'choice' }>; index: number }) {
  const { store } = ctx;
  const canAsk = !!store.me.value && store.helperAlive.value;
  const why = typeof card.why === 'string' && card.why.trim() ? noStop(card.why.trim()) : null;
  const go = () => {
    if (!canAsk || !card.followText) return;
    const id = store.request(card.followText, req.target, { follow: { reqId: req.id, card: index }, ...(req.about ? { about: req.about } : {}) });
    sentHere.add(id);
    ctx.board.value = { reqId: id };
  };
  return (
    <div class={s.card} data-testid="ask-choice-card" data-index={index}>
      {why && <Why text={why} />}
      <button type="button" class={s.choice} onClick={go} disabled={!canAsk}>
        <span class={s.text}>
          <span class={s.name}>{card.label}</span>
          {card.hint && <span class={s.sub}>{card.hint}</span>}
        </span>
        <span class={s.choiceGo}>
          この内容でリクエスト
          <Icon name="chevronRight" size={14} />
        </span>
      </button>
    </div>
  );
}
