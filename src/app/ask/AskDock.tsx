/**
 * カウンター（AskDock）— 「言葉でリクエスト」の入口。舞台（ポスター）のすぐ下に、どのタブでも同じ場所に出る（置くのは役 P）。
 *   キャラクター（ふきだし）・入力・〔手描きを清書〕〔アドバイスをもらう〕。使えないときも、同じ大きさで、中に理由を 1 行。
 *   その下に 1 段: 例の言葉（リクエストがまだ無いあいだ・欄が空でカーソルが入っているあいだ）か、いちばん新しいリクエストの札 1 つ。
 *   案は右のパネルのボード（AskBoard）に出す。送ると、ボードに切りかわる。
 */
import { signal, useComputed } from '@preact/signals';
import type { Signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { AiRequest } from '../../contracts/ai.ts';
import { REQUEST_TEXT_MAX } from '../../contracts/ai.ts';
import type { AskAbout } from '../../contracts/app.ts';
import type { MissionId } from '../../contracts/room.ts';
import { Avatar, Button, Icon, Spinner, Sushi, cx, motionReduced } from '../../ui/index.ts';
import { THEMES } from '../../presets/themes.ts';
import type { AppContextX } from '../context.ts';
import { withDensity } from '../panels/funiki/look.ts';
import { isStampRequest, summaryOf, words } from './AskBoard.tsx';
import { viewOf } from './logic.ts';
import { askOffReason } from './offReason.ts';
import { prewarmThumbs, thumbDesign } from './preview.tsx';
import { sentHere } from './sent.ts';
import { StylePick } from './StylePick.tsx';
import s from './dock.module.css';

// ───── 言葉 ─────

/** タブごとの例の言葉（押すと、そのまま送る） */
export const EXAMPLES: Record<MissionId, string[]> = {
  lobby: ['タイトルをもっと大きく', '夜の回転ずしみたいに', '図をもっと目立たせて'],
  daimoku: ['タイトルをもっと大きく', 'タイトルを目立つデザインに', 'タイトルの横にイラスト'],
  narabe: ['図をもっと目立たせて', 'すっきり並べて', '文献は小さくていい'],
  funiki: ['夜の回転ずしみたいに', '落ち着いた大人っぽい感じ', 'ポップで元気に'],
  sushi: ['えびの握りのイラスト', '湯のみと急須の絵', '流れてくるおすしの絵'],
  shiage: ['離れても読めるように', '全体をもう少し引き締めて'],
};

const HELLO = 'どんなポスターにしたいですか？ 言葉でリクエストできます';
const ROTATE_MS = 3500;

// ───── この画面だけの状態（ctx ごと） ─────

interface DockState {
  /** 欄に入れる言葉（OverflowAsk などから。入れたら null に戻す） */
  draft: Signal<string | null>;
}
const states = new WeakMap<AppContextX, DockState>();
function dockOf(ctx: AppContextX): DockState {
  let st = states.get(ctx);
  if (!st) states.set(ctx, (st = { draft: signal<string | null>(null) }));
  return st;
}

/** 欄に言葉を入れて、カーソルを置く（「用紙に収まるように並べて」など。送るのは本人） */
export function askDraft(ctx: AppContextX, text: string, about?: AskAbout | null): void {
  dockOf(ctx).draft.value = text;
  ctx.askWith(about ?? null);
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

// ───── 本体 ─────

export function AskDock({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const latest = useComputed(() =>
    (store.requests.value ?? [])
      // スタンプを作るリクエストは、スタンプの棚の中で完結するので、ここには出さない
      .filter((r) => !!r && typeof r.id === 'string' && !isStampRequest(r))
      .reduce<AiRequest | null>((best, r) => (!best || (r.at ?? 0) > (best.at ?? 0) || ((r.at ?? 0) === (best.at ?? 0) && r.id > best.id) ? r : best), null),
  ).value;
  const all = (store.requests.value ?? []).filter((r) => !isStampRequest(r));
  const bubble = useBubble(ctx, all);
  // いつも出ている部品なので、ここで「スタイル」のはじめの 8 枚を、手が空いているあいだに作っておく
  useEffect(
    () =>
      prewarmThumbs(ctx, () => {
        const d = store.design.peek();
        return THEMES.slice(0, 8).map((t) => thumbDesign(d, { theme: withDensity(t, d.theme.density) }));
      }),
    [ctx],
  );
  const boardOpen = !!ctx.board.value;
  return (
    <div class={s.dock} data-testid="ask-dock">
      <Counter ctx={ctx} bubble={bubble} hasRequests={all.length > 0} latest={boardOpen ? null : latest} />
    </div>
  );
}

// ───── キャラクターのふきだし ─────

interface Bubble {
  text: string;
  action?: { label: string; run: () => void };
}

function useBubble(ctx: AppContextX, list: readonly AiRequest[]): { value: Bubble | null; clear: () => void } {
  const { store } = ctx;
  const [b, setB] = useState<Bubble | null>(() => (readLocal('sushi:dock-hello') ? null : { text: HELLO }));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const show = (next: Bubble | null, ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    setB(next);
    if (next && ms > 0) timer.current = setTimeout(() => setB(null), ms);
  };
  // はじめのあいさつは 1 回だけ（10 秒か、何かしたら消える）
  useEffect(() => {
    if (!b || b.text !== HELLO) return;
    writeLocal('sushi:dock-hello', '1');
    timer.current = setTimeout(() => setB(null), 10000);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  // 案が届いた: 自分のものなら段を開いて say、ほかの人のものなら「◯◯の「…」に、案が届きました〔見る〕」
  const options = store.options.value;
  useEffect(() => {
    const ready = list.filter((r) => !!options[r.id]);
    if (!seen.current) {
      seen.current = new Set(ready.map((r) => r.id)); // 開いたときにもうあったものは言わない
      return;
    }
    for (const r of ready) {
      if (seen.current.has(r.id)) continue;
      seen.current.add(r.id);
      const o = options[r.id]!;
      const look = () => (ctx.board.value = { reqId: r.id });
      const showing = ctx.board.peek();
      // ボードでそのリクエストを見ているなら、ふきだしは要らない
      if (showing && showing !== 'list' && showing.reqId === r.id) continue;
      if (r.by === store.uid) {
        show({ text: o.say || 'できました', action: { label: '見る', run: look } }, 8000);
      } else {
        const m = store.members.peek().find((x) => x.uid === r.by);
        const w = words(r, store.assets.peek());
        const what = Array.from(w).length > 14 ? `${Array.from(w).slice(0, 13).join('')}…${w.endsWith('」') ? '」' : ''}` : w;
        show({ text: `${m ? `${m.name}さん` : 'ほかのメンバー'}の${what}に、案が届きました`, action: { label: '見る', run: look } }, 6000);
      }
    }
  }, [list, options]);
  return { value: b, clear: () => show(null, 0) };
}

/**
 * ふきだしが出ているあいだ、舞台の左下の札（文章の種類・収まっているか）をよける。札の文字を隠さないため。
 *   ふつうは、ふきだしの右へずらす。右に入りきらない（せまい画面・長いふきだし）ときは、ふきだしの上へ上げる。
 * ふきだしの側を上げないのは、しっぽがキャラクターから離れ、ポスターも余計に隠れるため。
 * 動かす量は舞台の列の css 変数で渡す（札は app.module.css の .stageChips）。
 */
const DODGE_GAP = 8;
function useChipsDodge(ref: { current: HTMLDivElement | null }, shown: string | null): void {
  useLayoutEffect(() => {
    const el = ref.current;
    const host = el?.offsetParent;
    const col = el?.closest<HTMLElement>('[data-testid="stage-col"]');
    if (!shown || !el || !host || !col) return;
    const clear = () => {
      col.style.removeProperty('--chips-x');
      col.style.removeProperty('--chips-y');
    };
    const place = () => {
      const chips = col.querySelector<HTMLElement>('[data-testid="text-source"]')?.parentElement;
      const base = chips?.offsetParent;
      if (!chips || !base) return clear();
      // 出てくる動き（拡大・移動）の途中でも正しい場所になるように、動きの入らない offset* で測る
      const h = host.getBoundingClientRect();
      const b = base.getBoundingClientRect();
      const x = h.left + el.offsetLeft + el.offsetWidth + DODGE_GAP - (b.left + chips.offsetLeft);
      const fits = chips.offsetLeft + x + chips.offsetWidth <= base.clientWidth - DODGE_GAP;
      const y = h.top + el.offsetTop - DODGE_GAP - (b.top + chips.offsetTop + chips.offsetHeight);
      col.style.setProperty('--chips-x', fits ? `${Math.round(x)}px` : '0px');
      col.style.setProperty('--chips-y', fits ? '0px' : `${Math.round(Math.min(0, y))}px`);
    };
    place();
    // 出ているのは長くて 10 秒。そのあいだに札の文字や画面の幅が変わっても、よけ直す
    const iv = setInterval(place, 250);
    return () => {
      clearInterval(iv);
      clear();
    };
  }, [shown]);
}

// ───── カウンター ─────

function Counter({ ctx, bubble, hasRequests, latest }: { ctx: AppContextX; bubble: { value: Bubble | null; clear: () => void }; hasRequests: boolean; latest: AiRequest | null }) {
  const { store } = ctx;
  const dock = dockOf(ctx);
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const [touched, setTouched] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const off = askOffReason(ctx);
  const tab = ctx.panel.value;
  const examples = EXAMPLES[tab] ?? EXAMPLES.funiki;
  const about = ctx.askAbout.value;

  // 空のあいだ、例の言葉がゆっくり入れかわる（さわったら止める・動きを減らす設定では止める）
  const [ex, setEx] = useState(0);
  useEffect(() => {
    setEx(0);
    if (touched || motionReduced()) return;
    const t = setInterval(() => setEx((i) => i + 1), ROTATE_MS);
    return () => clearInterval(t);
  }, [tab, touched]);

  // ほかの所から「欄にカーソルを」（ctx.askWith）・「この言葉を欄に」（askDraft）
  useEffect(
    () =>
      ctx.askFocus.subscribe((n) => {
        if (n > 0) requestAnimationFrame(() => input.current?.focus());
      }),
    [ctx],
  );
  useEffect(
    () =>
      dock.draft.subscribe((t) => {
        if (t === null) return;
        setText(Array.from(t).slice(0, REQUEST_TEXT_MAX).join(''));
        setTouched(true);
        dock.draft.value = null;
        requestAnimationFrame(() => input.current?.focus());
      }),
    [dock],
  );

  const send = (raw: string) => {
    if (off) return;
    const t = Array.from(raw.trim()).slice(0, REQUEST_TEXT_MAX).join('');
    if (!t) return;
    const a = ctx.askAbout.peek();
    const ab = a
      ? {
          ...(a.part ? { part: a.part } : {}),
          ...(a.assetId ? { assetId: a.assetId } : {}),
          ...(a.card ? { card: a.card } : {}),
          ...(a.block ? { block: a.block } : {}),
        }
      : null;
    // カウンターから送るものは、基本ぜんぶ 'auto'（何のリクエストかは読みとり役が決める）。場所あてだけは、その場所
    const id = store.request(t, a?.slot ?? 'auto', ab && Object.keys(ab).length > 0 ? { about: ab } : undefined);
    ctx.askAbout.value = null;
    sentHere.add(id);
    setText('');
    bubble.clear();
    ctx.board.value = { reqId: id };
  };
  const advice = () => {
    if (off) return;
    const id = store.request('', 'auto');
    sentHere.add(id);
    bubble.clear();
    ctx.board.value = { reqId: id };
  };

  const bubbleBox = useRef<HTMLDivElement>(null);
  const bubbleNow = bubble.value && !(off && bubble.value.text === HELLO) ? bubble.value : null;
  useChipsDodge(bubbleBox, bubbleNow?.text ?? null);

  // 対象の札が付いているときは、タブごとの例は出さない（「この案」と関係のない例になるため）
  const showExamples = !off && !about && (!hasRequests || (focused && !text));
  const placeholder = about ? 'どう変えますか？' : `例：${examples[ex % examples.length]}`;

  return (
    <div class={s.counterWrap}>
      <div class={cx(s.counter, off && s.counterOff)} data-testid="ask-counter" data-off={off ? 'true' : undefined}>
        <div class={s.host}>
          <span class={s.noren} aria-hidden="true" />
          <span class={s.mascot}>
            <Sushi kind="maguro" size={34} label="店のキャラクター" />
          </span>
          {bubbleNow && (
            <div ref={bubbleBox} class={s.bubble} role="status" data-testid="dock-bubble">
              <span>{bubbleNow.text}</span>
              {bubbleNow.action && (
                <button
                  type="button"
                  class={s.bubbleBtn}
                  onClick={() => {
                    bubbleNow.action?.run();
                    bubble.clear();
                  }}
                >
                  {bubbleNow.action.label}
                </button>
              )}
            </div>
          )}
        </div>
        <span class={s.title}>言葉でリクエスト</span>
        {off ? (
          <p class={s.offLine} data-testid="ask-off" data-action={off.hostAction ? 'true' : undefined} title={off.text}>
            <span>{off.text}</span>
            {off.hostAction && (
              <Button size="sm" variant="plain" onClick={() => (ctx.hostDrawer.value = true)} data-testid="ask-off-key">
                APIキーを入力
              </Button>
            )}
          </p>
        ) : (
          <form
            class={cx(s.field, about && s.fieldAbout)}
            onSubmit={(e) => {
              e.preventDefault();
              send(text);
            }}
          >
            {about && (
              <span class={s.about} data-testid="ask-about">
                <span class={s.aboutText}>{about.label}</span>
                <button type="button" class={s.aboutX} aria-label="対象を外す" onClick={() => (ctx.askAbout.value = null)}>
                  <Icon name="close" size={12} stroke={2.6} />
                </button>
              </span>
            )}
            <input
              ref={input}
              class={s.input}
              value={text}
              maxLength={REQUEST_TEXT_MAX * 2}
              placeholder={placeholder}
              aria-label="言葉でリクエスト"
              data-testid="ask-input"
              onInput={(e) => {
                setText((e.currentTarget as HTMLInputElement).value);
                setTouched(true);
              }}
              onFocus={() => {
                setFocused(true);
                setTouched(true);
                bubble.clear();
              }}
              onBlur={() => setTimeout(() => setFocused(false), 150)}
              onKeyDown={(e) => {
                // 日本語の変換を確定する Enter では送らない
                if (e.key === 'Enter' && (e.isComposing || e.keyCode === 229)) e.preventDefault();
              }}
            />
            <button type="submit" class={s.send} disabled={!text.trim()} aria-label="送信" data-testid="ask-send">
              <Icon name="send" size={18} stroke={2.4} />
            </button>
          </form>
        )}
        <div class={s.tools}>
          <StylePick ctx={ctx} main />
          <button type="button" class={s.tool} onClick={() => ctx.openSketch()} disabled={!!off} data-testid="dock-sketch">
            <Icon name="pencil" size={16} />
            手描きを清書
          </button>
          <button type="button" class={s.tool} onClick={advice} disabled={!!off} data-testid="dock-advice">
            <Icon name="eye" size={16} />
            アドバイスをもらう
          </button>
        </div>
      </div>
      {(showExamples || latest) && (
        <div class={s.examples} data-testid="ask-examples">
          {latest && !showExamples && <Latest ctx={ctx} req={latest} />}
          {showExamples && (
            <>
              <span class={s.exLead}>例：</span>
              {examples.map((t) => (
                <button type="button" class={s.exChip} onMouseDown={(e) => e.preventDefault()} onClick={() => send(t)}>
                  {t}
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ───── いちばん新しいリクエストの札（1 つだけ）─────

function Latest({ ctx, req }: { ctx: AppContextX; req: AiRequest }) {
  const { store } = ctx;
  const m = store.members.value.find((x) => x.uid === req.by);
  const view = viewOf(req, store.options.value[req.id], store.helperAlive.value);
  const live = view.state === 'working' || view.state === 'arriving';
  return (
    <button type="button" class={s.latest} onClick={() => (ctx.board.value = { reqId: req.id })} data-testid="dock-latest">
      {m ? <Avatar kind={m.avatar} name={m.name} size={20} ring={false} /> : null}
      <span class={s.latestWords}>{words(req, store.assets.value)}</span>
      <span class={s.latestState}>
        {live && <Spinner size={12} />}
        {summaryOf(view)}
      </span>
      <span class={s.latestGo}>見る</span>
    </button>
  );
}
