/**
 * カウンター（AskDock）— 大将に頼む入口。舞台（ポスター）のすぐ下に、どのタブでも同じ場所に出る（置くのは役 P）。
 *   上: やりとりのシート（AskThread。開け閉めできる。返事も案も、ここに出る）
 *   下: 入力欄（1〜4 行）・〔画風〕〔手描きを清書〕〔アドバイスをもらう〕。使えないときも、同じ大きさで、中に理由を 1 行
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { REQUEST_TEXT_MAX, cleanRequestText } from '../../contracts/ai.ts';
import type { MissionId } from '../../contracts/room.ts';
import { Button, Icon, Taisho, cx, motionReduced, preloadTaisho } from '../../ui/index.ts';
import { THEMES } from '../../presets/themes.ts';
import type { AppContextX } from '../context.ts';
import { withDensity } from '../panels/funiki/look.ts';
import { AskThread, openChat, useChatWatch } from './AskThread.tsx';
import { draftOf } from './draft.ts';
import { HELPER_NAME } from './helper.ts';
import { askOffReason } from './offReason.ts';
import { prewarmThumbs, thumbDesign } from './preview.tsx';
import { sentHere } from './sent.ts';
import { StylePick } from './StylePick.tsx';
import s from './dock.module.css';

// ───── 言葉 ─────

/** タブごとの例の言葉（あいさつの下の札。押すと欄に入る） */
export const EXAMPLES: Record<MissionId, string[]> = {
  lobby: ['タイトルをもっと大きく', '夜の回転ずしみたいに', '図をもっと目立たせて'],
  daimoku: ['タイトルをもっと大きく', 'タイトルを目立つデザインに', 'タイトルの横にイラスト'],
  narabe: ['図をもっと目立たせて', 'すっきり並べて', '文献は小さくていい'],
  funiki: ['夜の回転ずしみたいに', '落ち着いた大人っぽい感じ', 'ポップで元気に'],
  sushi: ['えびの握りのイラスト', '湯のみと急須の絵', '流れてくるおすしの絵'],
  shiage: ['離れても読めるように', '全体をもう少し引き締めて'],
};

preloadTaisho();

const ROTATE_MS = 3500;
/** 入力欄の 1 行の高さ（dock.module.css の .input と同じ） */
const LINE_H = 22;

// ───── 本体 ─────

export function AskDock({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  useChatWatch(ctx);
  // いつも出ている部品なので、ここで「スタイル」のはじめの 8 枚を、手が空いているあいだに作っておく
  useEffect(
    () =>
      prewarmThumbs(ctx, () => {
        const d = store.design.peek();
        return THEMES.slice(0, 8).map((t) => thumbDesign(d, { theme: withDensity(t, d.theme.density) }));
      }),
    [ctx],
  );
  const off = askOffReason(ctx);
  const advice = () => {
    if (askOffReason(ctx)) return;
    const id = store.request('', 'auto');
    sentHere.add(id);
    openChat(ctx, id);
  };
  return (
    <div class={s.dock} data-testid="ask-dock">
      <AskThread ctx={ctx} off={!!off} examples={EXAMPLES[ctx.panel.value] ?? EXAMPLES.funiki} onAdvice={advice} />
      <Counter ctx={ctx} advice={advice} />
    </div>
  );
}

// ───── カウンター ─────

/** 何字多いか（足りていれば負）。数え方と改行の整え方は cleanRequestText と同じ */
const tooLong = (raw: string): number => cleanRequestText(raw, Number.MAX_SAFE_INTEGER).length - REQUEST_TEXT_MAX;
/** この字数を切ったら、残りの字数を出す */
const NEAR_LIMIT = 20;

function Counter({ ctx, advice }: { ctx: AppContextX; advice: () => void }) {
  const { store } = ctx;
  const draft = draftOf(ctx);
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const [touched, setTouched] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const off = askOffReason(ctx);
  const tab = ctx.panel.value;
  const examples = EXAMPLES[tab] ?? EXAMPLES.funiki;
  const about = ctx.askAbout.value;
  const box = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    if (!box.current || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setNarrow(!!e && e.contentRect.width < 860));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);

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
      draft.subscribe((t) => {
        if (t === null) return;
        setText(cleanRequestText(t));
        setTouched(true);
        draft.value = null;
        requestAnimationFrame(() => input.current?.focus());
      }),
    [draft],
  );

  const send = (raw: string) => {
    // 長すぎるものは、だまって切らずに止める（残りの字数は欄の下に出ている）
    if (off || tooLong(raw) > 0) return;
    const t = cleanRequestText(raw);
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
    openChat(ctx, id);
  };
  // 1 行から 4 行まで、入れた分だけ高くなる
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    // 空のときは 1 行。長い例の言葉（薄い字）が折り返しても、欄は高くしない
    if (!text) {
      el.style.height = `${LINE_H}px`;
      return;
    }
    el.style.height = 'auto';
    el.style.height = `${Math.min(LINE_H * 4, Math.max(LINE_H, el.scrollHeight))}px`;
  }, [text, !!off]);

  const left = -tooLong(text);
  // せまい画面では、例まで入れると途中で切れる
  const placeholder = about ? 'どう変えますか？' : narrow ? `${HELPER_NAME}に頼む` : `${HELPER_NAME}に頼む（例：${examples[ex % examples.length]}）`;

  return (
    <div ref={box} class={s.counterWrap}>
      <div class={cx(s.counter, off && s.counterOff)} data-testid="ask-counter" data-off={off ? 'true' : undefined}>
        <div class={s.host}>
          <span class={s.noren} aria-hidden="true" />
          <span class={s.mascot}>
            {/* せまいときは、横の名前が出ないので、絵の側で読み上げる */}
            <Taisho size={34} label={narrow ? HELPER_NAME : undefined} />
          </span>
        </div>
        <span class={s.title}>{HELPER_NAME}</span>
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
            data-ask-drop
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
            <textarea
              ref={input}
              rows={1}
              class={s.input}
              value={text}
              maxLength={REQUEST_TEXT_MAX * 2}
              placeholder={placeholder}
              aria-label={`${HELPER_NAME}に頼む`}
              data-testid="ask-input"
              onInput={(e) => {
                setText((e.currentTarget as HTMLTextAreaElement).value);
                setTouched(true);
              }}
              onFocus={() => {
                setFocused(true);
                setTouched(true);
              }}
              onBlur={() => setFocused(false)}
              onKeyDown={(e) => {
                // Enter で送る。Shift + Enter は改行。日本語の変換を確定する Enter では、送りも改行もしない（変換の側に任せる）
                if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || e.shiftKey) return;
                e.preventDefault();
                send(text);
              }}
            />
            <button type="submit" class={s.send} disabled={!text.trim() || left < 0} aria-label="送信" data-testid="ask-send">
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
      {/* いつも同じ高さの 1 行（出たり消えたりで、ポスターの大きさが変わらないように） */}
      <div class={s.foot} aria-live="polite">
        {!off && focused && <span data-testid="ask-keys">Enterで送信・Shift＋Enterで改行</span>}
        {!off && left <= NEAR_LIMIT && (
          <span class={s.left} data-over={left < 0 ? 'true' : undefined} data-testid="ask-left">
            {left < 0 ? `${-left}字多いです` : `あと${left}字`}
          </span>
        )}
      </div>
    </div>
  );
}
