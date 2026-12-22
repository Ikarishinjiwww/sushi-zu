/**
 * 部屋のみんなのたのみごとと、出てきた案（新しい順）。案はみんなで同じものを見る。
 * - 動いているあいだ: そのときのひとこと（note）
 * - うまくいかなかった: やさしい 1 行と〔もう一度〕
 * - できた: ひとこと（say）と案のカード
 *     ふんいきの案 … 小さな見本・名前・理由・いいね。押すと ためす（当てると applyLook）
 *     絵の案       … 紙の色の上に絵。押すと onUse（どうするかは呼んだ側が決める）
 *     読みとりの案 … 押すと、そのことばで たのみ直す
 * - できないことだった: やさしく、ほかのやり方を出す
 * 古いものは 1 行にたたむ。開いておくのは 5 件まで。
 */
import { useComputed } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { AiCard, AiOptions, AiRequest, AiTarget } from '../../contracts/ai.ts';
import { PART_NAMES } from '../../contracts/poster.ts';
import type { Member } from '../../contracts/room.ts';
import { Avatar, Button, DRAG_ASSET, DRAG_OPTION, Icon, LikeButton, MiniSheet, ProgressDots, Spinner, cx } from '../../ui/index.ts';
import { drawingProgress } from '../../ai/work.ts';
import type { AppContextX } from '../context.ts';
import { cardCount, expandedIds, lookFromCard, optionLikeId, requestsFor, viewOf, WORDS, type RequestView } from './logic.ts';
import { fittingKey, stepAt, tryLook, type LookPick } from './look.ts';
import { applyPick, confirmOverflow, peekHandlers, peekKeyOf } from './hoverPeek.ts';
import { sameTokens } from '../parts/draft.ts';
import { ThemeSketch, ThumbOrSketch, sketchBoxes, thumbDesign, useThumb, useVisible } from './preview.tsx';
import { sentHere } from './sent.ts';
import s from './ask.module.css';

export interface AskResultsProps {
  ctx: AppContextX;
  target: AiTarget;
  /** どのたのみごとを出すか（無ければ、target と同じ種類のもの: ふんいき / 絵） */
  filter?: (r: AiRequest) => boolean;
  /** 絵の案を押したとき（置く・場所に入れる など。呼んだ側が決める） */
  onUse?: (assetId: string, card: Extract<AiCard, { kind: 'image' }>, from: { reqId: string; index: number }) => void;
  /** 一覧に出す数（標準 12） */
  limit?: number;
  class?: string;
}

export function AskResults({ ctx, target, filter, onUse, limit = 12, class: cls }: AskResultsProps) {
  const { store } = ctx;
  const list = useComputed(() => requestsFor(store.requests.value, target, filter).slice(0, Math.max(1, limit))).value;
  const options = store.options.value;
  const members = store.members.value;
  const alive = store.helperAlive.value;
  const [opened, setOpened] = useState<string[]>([]);
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const ids = list.map((r) => r.id);
  const expanded = expandedIds(ids, opened, closed);

  const toggle = (id: string) => {
    if (expanded.has(id)) {
      setOpened((o) => o.filter((x) => x !== id));
      setClosed((c) => new Set(c).add(id));
    } else {
      setOpened((o) => [id, ...o.filter((x) => x !== id)]);
      setClosed((c) => {
        const n = new Set(c);
        n.delete(id);
        return n;
      });
    }
  };

  if (list.length === 0) return null;
  return (
    <div class={cx(s.results, cls)} data-testid="ask-results" data-target={target}>
      {list.map((r) =>
        expanded.has(r.id) ? (
          <RequestBlock key={r.id} ctx={ctx} req={r} options={options[r.id]} members={members} alive={alive} onUse={onUse} onCollapse={() => toggle(r.id)} />
        ) : (
          <RequestLine key={r.id} req={r} options={options[r.id]} members={members} alive={alive} onOpen={() => toggle(r.id)} />
        ),
      )}
    </div>
  );
}

// ───── 1 件 ─────

function who(members: Member[], uid: string, me: string): { member: Member | null; name: string } {
  const m = members.find((x) => x.uid === uid) ?? null;
  return { member: m, name: uid === me ? 'あなた' : m?.name ?? 'ほかのメンバー' };
}

function aboutText(req: AiRequest): string | null {
  const a = req.about;
  if (!a) return null;
  if (a.part && PART_NAMES[a.part]) return `${PART_NAMES[a.part]}について`;
  if (a.assetId) return 'このイラストについて';
  if (a.card) return '前の案について';
  return null;
}

function quote(req: AiRequest): string {
  return req.text ? `「${req.text}」` : WORDS.omakase;
}

function summary(view: RequestView): string {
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
      return '代わりの方法';
    case 'done':
      return `${cardCount(view.options)}つの案`;
  }
}

function RequestLine({ req, options, members, alive, onOpen }: { req: AiRequest; options?: AiOptions; members: Member[]; alive: boolean; onOpen: () => void }) {
  const view = viewOf(req, options, alive);
  const w = who(members, req.by, '');
  return (
    <button type="button" class={s.line} onClick={onOpen} aria-expanded="false" data-req={req.id} data-testid="ask-line">
      {w.member ? <Avatar kind={w.member.avatar} name={w.member.name} size={22} ring={false} /> : <span class={s.lineDot} />}
      <span class={s.lineText}>{quote(req)}</span>
      <span class={s.lineState}>{summary(view)}</span>
      <Icon name="chevronDown" size={16} />
    </button>
  );
}

function RequestBlock({
  ctx,
  req,
  options,
  members,
  alive,
  onUse,
  onCollapse,
}: {
  ctx: AppContextX;
  req: AiRequest;
  options?: AiOptions;
  members: Member[];
  alive: boolean;
  onUse?: AskResultsProps['onUse'];
  onCollapse: () => void;
}) {
  const { store } = ctx;
  const view = viewOf(req, options, alive);
  const w = who(members, req.by, store.uid);
  const ref = useRef<HTMLDivElement>(null);
  const canAsk = !!store.me.value && alive;
  const about = aboutText(req);
  // 描いている数は文から自分で読まず、drawingProgress で受ける（done = 描き終えた数）
  const progress = view.state === 'working' ? drawingProgress(view.note) : null;

  // この端末で出したたのみごとが終わったら、見えるところへ
  const announced = useRef(false);
  useEffect(() => {
    if (announced.current) return;
    if ((view.state === 'done' || view.state === 'refused') && sentHere.has(req.id)) {
      announced.current = true;
      sentHere.delete(req.id);
      try {
        ref.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      } catch {
        /* なくてよい */
      }
    }
  }, [view.state, req.id]);

  const again = () => {
    if (!canAsk) return;
    const id = store.request(req.text, req.target, { ...(req.about ? { about: req.about } : {}), ...(req.follow ? { follow: req.follow } : {}) });
    sentHere.add(id);
  };

  return (
    <div ref={ref} class={s.block} data-req={req.id} data-state={view.state} data-testid="ask-request">
      <div class={s.head}>
        {w.member ? <Avatar kind={w.member.avatar} name={w.member.name} size={28} /> : <span class={s.lineDot} />}
        <span class={s.headText}>
          <span class={s.headWho}>{w.name}</span>
          <span class={s.headWords}>
            {quote(req)}
            {about && <span class={s.headAbout}>{about}</span>}
          </span>
        </span>
        <button type="button" class={s.fold} onClick={onCollapse} aria-label="折りたたむ" aria-expanded="true">
          <Icon name="chevronDown" size={16} />
        </button>
      </div>

      {view.state === 'working' && (
        <p class={s.state} role="status" data-testid="ask-working">
          {progress ? <ProgressDots total={progress.all} done={progress.done} label="イラストを描いています" /> : <Spinner size={16} />}
          <span>{view.note}</span>
        </p>
      )}
      {view.state === 'arriving' && (
        <p class={s.state} role="status">
          <Spinner size={16} />
          <span>{WORDS.arriving}</span>
        </p>
      )}
      {view.state === 'paused' && (
        <p class={cx(s.state, s.stateQuiet)} role="status" data-testid="ask-paused">
          <Icon name="clock" size={16} />
          <span>{WORDS.paused}</span>
        </p>
      )}
      {view.state === 'error' && (
        <p class={cx(s.state, s.stateQuiet)} role="status" data-testid="ask-error">
          <Icon name="retry" size={16} />
          <span class={s.grow}>{view.message}</span>
          {canAsk && (
            <Button size="sm" variant="plain" icon="retry" onClick={again} data-testid="ask-again">
              もう一度
            </Button>
          )}
        </p>
      )}
      {view.state === 'refused' && (
        <div class={s.refused} data-testid="ask-refused">
          <p class={s.say}>
            {view.options.say ? `${view.options.say}。` : ''}
            {view.options.cards.length > 0 ? '代わりにこんなことができます' : '見た目の変更ならリクエストできます'}
          </p>
          <Cards ctx={ctx} req={req} options={view.options} canAsk={canAsk} onUse={onUse} />
        </div>
      )}
      {view.state === 'done' && (
        <div data-testid="ask-done">
          {view.options.say && <p class={s.say}>{view.options.say}</p>}
          <Cards ctx={ctx} req={req} options={view.options} canAsk={canAsk} onUse={onUse} />
        </div>
      )}
    </div>
  );
}

// ───── カード ─────

/**
 * ♡をつけた人のうち、いまルームにいる人だけ（スタイルの一覧・「みんなの♡」と同じ数え方。
 * 抜けた人の♡を数えると、一覧と数がずれる）
 */
function hereLikers(uids: readonly string[] | undefined, members: readonly Member[]): string[] {
  if (!Array.isArray(uids)) return [];
  const here = new Set(members.map((m) => m.uid));
  return [...new Set(uids.filter((u) => here.has(u)))];
}

function Cards({ ctx, req, options, canAsk, onUse }: { ctx: AppContextX; req: AiRequest; options: AiOptions; canAsk: boolean; onUse?: AskResultsProps['onUse'] }) {
  const cards = options.cards.slice(0, 6);
  const images = cards.filter((c) => c.kind === 'image');
  return (
    <div class={cx(s.cards, images.length === cards.length && s.cardsGrid, cards.length > 0 && cards.every((c) => c.kind === 'theme') && s.cardsTheme)}>
      {cards.map((c, i) =>
        c.kind === 'theme' ? (
          <ThemeResult ctx={ctx} req={req} card={c} index={i} all={cards} />
        ) : c.kind === 'image' ? (
          <ImageResult ctx={ctx} req={req} card={c} index={i} onUse={onUse} />
        ) : c.kind === 'choice' ? (
          <ChoiceResult ctx={ctx} req={req} card={c} index={i} canAsk={canAsk} />
        ) : null,
      )}
    </div>
  );
}

function setDrag(e: DragEvent, entries: [string, string][], text: string) {
  const dt = e.dataTransfer;
  if (!dt) return;
  for (const [k, v] of entries) dt.setData(k, v);
  dt.setData('text/plain', text);
  dt.effectAllowed = 'copy';
}

/**
 * たのんだ案（同じたのみごとの、ふんいきの案のならび）の k 番目をためす。ためしの帯の〔‹〕〔›〕で、前・次の案へ。
 * all は、そのたのみごとのカードぜんぶ（ふんいきの案だけを順に数える）。
 */
export function tryAskCardAt(ctx: AppContextX, req: AiRequest, all: AiCard[], k: number): void {
  const themes = all.map((c, i) => ({ c, i })).filter((x): x is { c: Extract<AiCard, { kind: 'theme' }>; i: number } => x.c.kind === 'theme');
  const hit = themes[k];
  if (!hit) return;
  const look = lookFromCard(hit.c, ctx.store.design.peek().theme);
  if (!look) return;
  void tryLook(ctx, { key: `opt:${req.id}:${hit.i}`, name: hit.c.label || look.theme.name, look, step: stepAt(k, themes.length, (j) => tryAskCardAt(ctx, req, all, j)) });
}

function ThemeResult({ ctx, req, card, index }: { ctx: AppContextX; req: AiRequest; card: Extract<AiCard, { kind: 'theme' }>; index: number; all: AiCard[] }) {
  const { store } = ctx;
  const d = store.design.value;
  const look = useMemo(() => lookFromCard(card, d.theme), [card, d.theme]);
  const host = useRef<HTMLDivElement>(null);
  const visible = useVisible(host);
  const design = useMemo(() => (look ? thumbDesign(d, { theme: look.theme, type: { scale: look.typeScale ?? d.type.scale } }) : null), [look, d]);
  const thumb = useThumb(ctx, design, visible);
  const likeId = optionLikeId(req.id, index);
  const likers = hereLikers(store.likes.value[likeId], store.members.value);
  const key = `opt:${req.id}:${index}`;
  const fitting = fittingKey(ctx).value === key;
  // のせる = のぞき見（自分だけ）、クリック = みんなのポスターが変わる（スタイルのカードと同じ。./hoverPeek.ts）
  const peeking = peekKeyOf(ctx).value === key;
  const applied = !!look && sameTokens(look.theme, d.theme, ['density']);
  const canEdit = store.canEdit.value;
  const ab = ctx.askAbout.value?.card;
  const isAbout = !!ab && ab.reqId === req.id && ab.index === index;
  const boxes = useComputed(() => sketchBoxes(ctx, store.design.value.layout, store.design.value.orientation)).value;
  const pick: LookPick | null = look ? { key, name: card.label || look.theme.name, look } : null;
  const h = peekHandlers(
    ctx,
    () => pick,
    () => applied,
  );
  const trying = peeking || applied;

  const onTry = () => {
    if (!pick || applied) return;
    applyPick(ctx, pick, confirmOverflow(ctx));
  };

  return (
    <div
      ref={host}
      class={cx(s.opt, trying && s.optOn, isAbout && s.optAbout)}
      draggable
      onDragStart={(e) => setDrag(e as unknown as DragEvent, [[DRAG_OPTION, `${req.id}:${index}`]], card.label)}
      data-testid="ask-theme-card"
      data-index={index}
      data-applied={applied ? 'true' : undefined}
      onPointerEnter={h.onPointerEnter}
      onPointerLeave={h.onPointerLeave}
      onFocusIn={h.onFocusIn}
      onFocusOut={h.onFocusOut}
    >
      <button type="button" class={s.optHit} onClick={onTry} aria-pressed={applied ? 'true' : 'false'} aria-label={applied ? `${card.label}（いまのスタイル）` : `${card.label}に変更`} disabled={!look}>
        <span class={s.optMedia}>
          <MiniSheet orientation={d.orientation}>
            {look && <ThumbOrSketch src={thumb.url} onBroken={thumb.broken} sketch={<ThemeSketch theme={look.theme} orientation={d.orientation} boxes={boxes} />} />}
          </MiniSheet>
          {fitting && (
            <span class={s.optBusy} aria-hidden="true">
              <Spinner size={18} />
            </span>
          )}
        </span>
        <span class={s.optText}>
          <span class={s.optLabel}>{card.label}</span>
          {card.hint && <span class={s.optHint}>{card.hint}</span>}
          {applied && <span class={s.optHint}>いまのスタイル</span>}
          {!canEdit && <span class={s.optHint}>閲覧のみ（いまは変更できません）</span>}
        </span>
      </button>
      <span class={s.optFoot}>
        <span class={s.grip} aria-hidden="true" title="リクエスト欄にドラッグすると、この案の続きをリクエストできます">
          <Icon name="grip" size={14} />
        </span>
        <LikeButton liked={likers.includes(store.uid)} count={likers.length} onToggle={() => store.toggleLike(likeId)} of={card.label} />
      </span>
    </div>
  );
}

function ImageResult({
  ctx,
  req,
  card,
  index,
  onUse,
}: {
  ctx: AppContextX;
  req: AiRequest;
  card: Extract<AiCard, { kind: 'image' }>;
  index: number;
  onUse?: AskResultsProps['onUse'];
}) {
  const { store } = ctx;
  const src = store.assetSrc(card.assetId).value;
  const paper = store.design.value.theme.palette.paper;
  const likeId = optionLikeId(req.id, index);
  const likers = hereLikers(store.likes.value[likeId], store.members.value);
  const ab = ctx.askAbout.value;
  const isAbout = !!ab && ((ab.card && ab.card.reqId === req.id && ab.card.index === index) || (!ab.card && ab.assetId === card.assetId));
  return (
    <div
      class={cx(s.pic, isAbout && s.optAbout)}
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
      data-testid="ask-image-card"
    >
      <button type="button" class={s.picHit} onClick={() => onUse?.(card.assetId, card, { reqId: req.id, index })} disabled={!onUse} aria-label={card.label}>
        <span class={s.picArt} style={{ background: paper }}>
          {src ? <img src={src} alt="" draggable={false} /> : <Spinner size={18} />}
        </span>
        <span class={s.picLabel}>{card.label}</span>
      </button>
      <LikeButton class={s.picLike} liked={likers.includes(store.uid)} count={likers.length} onToggle={() => store.toggleLike(likeId)} of={card.label} />
    </div>
  );
}

function ChoiceResult({ ctx, req, card, index, canAsk }: { ctx: AppContextX; req: AiRequest; card: Extract<AiCard, { kind: 'choice' }>; index: number; canAsk: boolean }) {
  const { store } = ctx;
  const go = () => {
    if (!canAsk || !card.followText) return;
    const id = store.request(card.followText, req.target, { follow: { reqId: req.id, card: index }, ...(req.about ? { about: req.about } : {}) });
    sentHere.add(id);
  };
  return (
    <button type="button" class={s.choice} onClick={go} disabled={!canAsk} data-testid="ask-choice-card">
      <span class={s.choiceText}>
        <span class={s.choiceLabel}>{card.label}</span>
        {card.hint && <span class={s.choiceHint}>{card.hint}</span>}
      </span>
      <Icon name="chevronRight" size={18} />
    </button>
  );
}
