/**
 * 大将とのやりとり（ポスターの下、入力欄の上に開くシート）。古いものが上、新しいものが下。
 *   あいさつ（決まった文。どこにも書かない・送らない）は、この画面で部屋に入った時刻の所に出す。
 *   先にいた人のリクエストがたくさんあっても、入った人の目の前にあいさつが来るように（いちばん上に置くと、下から見始めるので見えない）。
 * 開く・閉じるは、この画面だけの状態:
 *   入ったとき・自分がリクエストしたとき・ほかの所から案を開いたとき（ctx.board）に開く。
 *   ほかの人のリクエストでは開かない（閉じていれば、取っ手に小さい印）。
 */
import { signal, useComputed, useSignal } from '@preact/signals';
import type { Signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import type { AiRequest } from '../../contracts/ai.ts';
import { Avatar, Icon, Sushi, cx } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import { sceneNow } from '../look/figureShape.tsx';
import { aboutText, ago, GONE, Gone, isAdvice, isStampRequest, Reply, TalkChips, words } from './AskBoard.tsx';
import { askDraft } from './draft.ts';
import { GREETING, HELPER_NAME } from './helper.ts';
import { holdPeekAt } from './hoverPeek.ts';
import { sentHere } from './sent.ts';
import s from './chat.module.css';

/** 並べる数（古いものは出さない。小さなポスターの絵を作りすぎないため） */
const KEEP = 30;

export interface ChatState {
  open: Signal<boolean>;
  /** 閉じているあいだに、新しいものが届いた */
  dot: Signal<boolean>;
  /** 見せたいリクエスト（開いたら、そこまで動く） */
  focus: Signal<string | null>;
  /** 部屋に入った時刻（あいさつの場所） */
  enteredAt: number;
}
const chats = new WeakMap<AppContextX, ChatState>();
export function chatOf(ctx: AppContextX): ChatState {
  let c = chats.get(ctx);
  if (!c) chats.set(ctx, (c = { open: signal(true), dot: signal(false), focus: signal<string | null>(null), enteredAt: ctx.store.now() }));
  return c;
}
export function openChat(ctx: AppContextX, reqId?: string): void {
  const c = chatOf(ctx);
  c.open.value = true;
  c.dot.value = false;
  if (reqId) c.focus.value = reqId;
}

/** 新しいリクエスト・返事を見はって、開くか、印を付ける */
export function useChatWatch(ctx: AppContextX): void {
  const { store } = ctx;
  const c = chatOf(ctx);
  // ほかの所から「この案を見る」（イラストの清書・スタイルの〔案を見る〕など）。右のパネルは入れかえず、ここで見せる
  useEffect(
    () =>
      ctx.board.subscribe((b) => {
        if (!b) return;
        openChat(ctx, b === 'list' ? undefined : b.reqId);
        queueMicrotask(() => {
          if (ctx.board.peek() === b) ctx.board.value = null;
        });
      }),
    [ctx],
  );
  const seen = useRef<{ reqs: Set<string>; done: Set<string> } | null>(null);
  const reqs = store.requests.value;
  const options = store.options.value;
  useEffect(() => {
    const ready = reqs.filter((r) => !!options[r.id] || r.status === 'error').map((r) => r.id);
    if (!seen.current) {
      seen.current = { reqs: new Set(reqs.map((r) => r.id)), done: new Set(ready) };
      return;
    }
    let mine = false;
    let news = false;
    for (const r of reqs) {
      if (seen.current.reqs.has(r.id)) continue;
      seen.current.reqs.add(r.id);
      // 自分が送ったもの。スタンプは棚の中で完結する。入ったあと自動で送られるアドバイスは、本人が送ったのではない
      if (r.by === store.uid && !isStampRequest(r) && (!isAdvice(r) || sentHere.has(r.id))) mine = true;
      else news = true;
    }
    for (const id of ready) {
      if (seen.current.done.has(id)) continue;
      seen.current.done.add(id);
      news = true;
    }
    if (mine) openChat(ctx);
    else if (news && !c.open.peek()) c.dot.value = true;
  }, [reqs, options]);
}

export function AskThread({ ctx, off, examples, onAdvice }: { ctx: AppContextX; off: boolean; examples: readonly string[]; onAdvice: () => void }) {
  const { store } = ctx;
  const c = chatOf(ctx);
  const open = c.open.value;
  const list = useComputed(() =>
    (store.requests.value ?? [])
      .filter((r) => !!r && typeof r.id === 'string')
      .slice()
      .sort((a, b) => (a.at ?? 0) - (b.at ?? 0) || (a.id < b.id ? -1 : 1))
      .slice(-KEEP),
  ).value;
  const before = list.filter((r) => (r.at ?? 0) < c.enteredAt);
  const after = list.filter((r) => (r.at ?? 0) >= c.enteredAt);

  // いちばん下に付いていく（自分で上へ動かしているあいだは、動かさない）
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const below = useSignal(false);
  const settled = useRef(0);
  // 入ったあと自動で送られるアドバイスが、読んでいるあいさつを押し流さないように。
  // 自分が送る・下へ動かす・札を押すまでは付いていかず、「新しいやりとり」の札を出す
  const held = useRef(false);
  if (!held.current && after.length > 0 && after.every((r) => isAdvice(r) && !sentHere.has(r.id))) {
    held.current = true;
    stick.current = false;
  }
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const follow = () => {
    const b = box.current;
    if (!b) return;
    if (!stick.current) {
      const more = b.scrollHeight - b.clientHeight - b.scrollTop > 40;
      if (more !== below.peek()) below.value = more;
      return;
    }
    if (below.peek()) below.value = false;
    // 最後のやりとりが箱より高いときは、頼んだ言葉 → 返事 → 案のカード の順に、頭から全部入る所を見せる
    // （案が下に切れて、あることに気づかない、とならないように。返事が箱より高ければ、返事の頭）
    const last = inner.current?.lastElementChild as HTMLElement | null;
    const bottom = b.scrollHeight - b.clientHeight;
    let to = bottom;
    if (last) {
      const base = b.getBoundingClientRect().top - b.scrollTop;
      const cards = last.querySelector<HTMLElement>('[data-cards]');
      const heads = [last, last.querySelector<HTMLElement>('[data-reply]')].filter((x): x is HTMLElement => !!x).map((x) => x.getBoundingClientRect().top - base - 3);
      const fits = (el: HTMLElement) => {
        const end = el.getBoundingClientRect().bottom - base;
        return heads.find((t) => end - t <= b.clientHeight);
      };
      const fit = fits(last) ?? fits(cards ?? last) ?? heads[heads.length - 1] ?? bottom;
      to = Math.max(0, Math.min(bottom, fit));
    }
    if (Math.abs(b.scrollTop - to) < 1) return;
    // 止まったカーソルの下に流れてきたカードは、プレビューしない
    if (pointer.current) holdPeekAt(pointer.current.x, pointer.current.y);
    b.scrollTop = to;
    settled.current = b.scrollTop;
  };
  useLayoutEffect(follow);
  useEffect(() => {
    if (!inner.current || !box.current || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(follow);
    ro.observe(inner.current);
    ro.observe(box.current);
    return () => ro.disconnect();
  }, [open]);
  // 見せたいリクエストへ
  const focus = c.focus.value;
  useLayoutEffect(() => {
    if (!focus || !open) return;
    const el = inner.current?.querySelector<HTMLElement>(`[data-req="${CSS.escape(focus)}"]`);
    if (!el || !box.current) return;
    c.focus.value = null;
    const isLast = el === inner.current?.lastElementChild;
    stick.current = isLast;
    if (isLast) follow();
    else box.current.scrollTop = Math.max(0, el.offsetTop - 6);
  }, [focus, open, list]);

  return (
    <section class={s.sheet} data-open={open ? 'true' : 'false'} aria-label={`${HELPER_NAME}とのやりとり`} data-testid="ask-board">
      <button
        type="button"
        class={s.handle}
        aria-expanded={open ? 'true' : 'false'}
        onClick={() => {
          if (open) c.open.value = false;
          else {
            stick.current = true;
            openChat(ctx);
          }
        }}
        data-testid="ask-sheet-toggle"
      >
        <span class={s.grip} aria-hidden="true" />
        <span class={s.handleName}>{HELPER_NAME}とのやりとり</span>
        {!open && c.dot.value && <span class={s.dot} role="status" aria-label="新しいやりとりがあります" data-testid="chat-dot" />}
        <span class={s.handleGo}>
          {open ? '閉じる' : '開く'}
          <Icon name="chevronDown" size={14} stroke={2.6} class={cx(!open && s.up)} />
        </span>
      </button>
      <div class={s.body} aria-hidden={open ? undefined : 'true'} {...(open ? {} : { inert: true })}>
        <div
          ref={box}
          class={s.scroll}
          tabIndex={-1}
          onPointerMove={(e) => (pointer.current = { x: e.clientX, y: e.clientY })}
          onPointerLeave={() => (pointer.current = null)}
          onWheel={(e) => {
            if (e.deltaY < 0) stick.current = false;
          }}
          onScroll={(e) => {
            const b = e.currentTarget as HTMLElement;
            // イラストを引き出すときに上のふちを通っても、やりとりは動かさない（置いたあと、同じ所を見ていられるように）
            if (document.documentElement.hasAttribute('data-asset-dragging')) {
              b.scrollTop = settled.current;
              return;
            }
            settled.current = b.scrollTop;
            const left = b.scrollHeight - b.clientHeight - b.scrollTop;
            if (left < 24) {
              stick.current = true;
              below.value = false;
            }
            else if (b.contains(document.activeElement) || pointer.current) {
              const last = inner.current?.lastElementChild as HTMLElement | null;
              // やりとりの頭より上へ動かしたときだけ（こちらで動かしたときは、頭か、それより下にいる）
              if (!last || b.scrollTop < last.offsetTop - 30) stick.current = false;
            }
          }}
          data-testid="chat-scroll"
        >
          <div ref={inner} class={s.list}>
            {before.map((r) => (
              <Turn key={r.id} ctx={ctx} req={r} />
            ))}
            <Greeting key="greeting" ctx={ctx} off={off} examples={examples} onAdvice={onAdvice} />
            {after.map((r) => (
              <Turn key={r.id} ctx={ctx} req={r} />
            ))}
          </div>
        </div>
        {below.value && (
          <button
            type="button"
            class={s.jump}
            onClick={() => {
              stick.current = true;
              follow();
            }}
            data-testid="chat-jump"
          >
            新しいやりとり
            <Icon name="chevronDown" size={13} stroke={2.6} />
          </button>
        )}
      </div>
    </section>
  );
}

function Face() {
  return (
    <span class={s.face} aria-hidden="true">
      <Sushi kind="maguro" size={24} />
    </span>
  );
}

function Greeting({ ctx, off, examples, onAdvice }: { ctx: AppContextX; off: boolean; examples: readonly string[]; onAdvice: () => void }) {
  return (
    <div class={s.turn} data-testid="ask-greeting">
      <div class={s.reply}>
        <Face />
        <div class={s.replyBody}>
          <span class={s.name}>{HELPER_NAME}</span>
          {GREETING.map((t) => (
            <p class={s.bubble}>{t}</p>
          ))}
          {/* 受けつけていないあいだは、押しても入れる欄が無いので出さない（理由は入力欄の所に出る） */}
          {!off && (
            <div class={s.starters}>
              <TalkChips items={examples.map((t) => ({ label: t, text: t }))} onPick={(t) => askDraft(ctx, t)} />
              <button type="button" class={s.advice} onClick={onAdvice} data-testid="greeting-advice">
                <Icon name="eye" size={14} />
                アドバイスをもらう
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** リクエスト 1 件: 頼んだ人の言葉（右）→ 大将の返事（左） */
function Turn({ ctx, req }: { ctx: AppContextX; req: AiRequest }) {
  const { store } = ctx;
  const m = store.members.value.find((x) => x.uid === req.by) ?? null;
  const name = req.by === store.uid ? 'あなた' : m?.name ?? GONE;
  const about = aboutText(req, sceneNow(ctx));
  // ふつうの言葉は、入力したとおりに（改行も）。清書・アドバイス・スタンプなどは、何を頼んだかの名前
  const plain = !!req.text && !isStampRequest(req) && !req.about?.assetId;
  return (
    <div class={s.turn} data-req={req.id} data-testid="ask-request">
      <div class={s.said} data-mine={req.by === store.uid ? 'true' : undefined}>
        <span class={s.saidWho}>
          <span class={s.ago}>{ago(store.now(), req.at)}</span>
          <span>{name}</span>
          {m ? <Avatar kind={m.avatar} name={m.name} size={22} ring={false} /> : <Gone />}
        </span>
        <p class={s.saidText} data-testid="ask-words">
          {about && <span class={s.about}>{about}</span>}
          {plain ? req.text : words(req, store.assets.value)}
        </p>
      </div>
      <div class={s.reply} data-reply>
        <Face />
        <div class={s.replyBody}>
          <span class={s.name}>{HELPER_NAME}</span>
          <Reply ctx={ctx} req={req} />
        </div>
      </div>
    </div>
  );
}
