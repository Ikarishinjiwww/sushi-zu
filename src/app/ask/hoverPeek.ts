/**
 * 見た目のカード（スタイル・色・フォント・言葉でリクエストの案）の動き。
 *   のせる（0.35 秒）・キーボードで選ぶ = のぞき見（自分の画面だけ。外すと、すぐ元に戻る）
 *   クリック・タップ                    = みんなのポスターが変わる
 * タッチでは、のせられないので、タップ = 変わる（元に戻せるので、それでよい）。
 *
 * PowerPoint でテーマを選ぶときと同じ形。「自分だけのプレビュー → 全員に反映」の 2 段をやめた
 * （持ち主が「全員に反映を押してよいのか分からない」で止まったため）。
 */
import { signal } from '@preact/signals';
import type { Signal } from '@preact/signals';
import type { AppContextX } from '../context.ts';
import { applyLookNow, endPeek, peekLook, type LookPick } from './look.ts';

export const PEEK_DELAY_MS = 350;

const peekKeys = new WeakMap<AppContextX, Signal<string | null>>();
/** いま、のぞき見しているカードの key（無ければ null） */
export function peekKeyOf(ctx: AppContextX): Signal<string | null> {
  let s = peekKeys.get(ctx);
  if (!s) peekKeys.set(ctx, (s = signal<string | null>(null)));
  return s;
}

let timer: ReturnType<typeof setTimeout> | null = null;
/**
 * クリックの直後は、のぞき見を始めない（押したあとに一覧がずれて、ポインタの下に別のカードが来ても、
 * 「押したのに別のスタイルになった」と見えないように）。押したカードからポインタが 1 度出るまで、
 * かつ押してから CLICK_QUIET_MS のあいだは止める。
 */
const CLICK_QUIET_MS = 900;
let clicked: { key: string; at: number } | null = null;
function quiet(key: string): boolean {
  if (!clicked) return false;
  if (Date.now() - clicked.at < CLICK_QUIET_MS) return true;
  return clicked.key === key;
}

/**
 * 一覧をこちらで動かすとき（〔ここにないスタイルも作れます〕）に、いまのポインタの場所を渡す。
 * ポインタが止まったままなら、下に流れてきたカードはプレビューしない（本人は何ものせていない）。
 */
let still: { x: number; y: number } | null = null;
export function holdPeekAt(x: number, y: number): void {
  still = { x, y };
}

/**
 * のぞき見できるもの（見た目の案 LookPick のほか、配置の案など）。
 * run = のぞき見を始める（ctx.tryOut を peek: true で呼ぶ）。
 */
export interface Peekable {
  key: string;
  run: () => void;
}

function startPeek(ctx: AppContextX, pick: LookPick | Peekable): void {
  peekKeyOf(ctx).value = pick.key;
  if ('run' in pick) pick.run();
  else void peekLook(ctx, pick);
}

/** のぞき見をやめる（key を渡したら、そのカードののぞき見のときだけ） */
export function stopPeek(ctx: AppContextX, key?: string): void {
  if (timer) clearTimeout(timer);
  timer = null;
  const k = peekKeyOf(ctx);
  if (key && k.peek() !== key) return;
  k.value = null;
  endPeek(ctx);
}

export interface PeekHandlers {
  onPointerEnter: (e: PointerEvent) => void;
  onPointerLeave: (e: PointerEvent) => void;
  onFocusIn: (e: FocusEvent) => void;
  onFocusOut: (e: FocusEvent) => void;
}

/**
 * カードの外側の要素に付ける。pick() が null なら何もしない（読めない案など）。
 * skip() が true のあいだは、のぞき見しない（いま全員に当たっているもの）。
 */
export function peekHandlers(ctx: AppContextX, pick: () => LookPick | Peekable | null, skip?: () => boolean): PeekHandlers {
  return {
    onPointerEnter: (e) => {
      if (e.pointerType === 'touch') return;
      if (timer) clearTimeout(timer);
      timer = null;
      if (still && Math.abs(e.clientX - still.x) < 2 && Math.abs(e.clientY - still.y) < 2) return;
      still = null;
      timer = setTimeout(() => {
        timer = null;
        const p = pick();
        if (!p || quiet(p.key)) return;
        if (skip?.()) {
          // 当たっているものにのせたら、ほかののぞき見はやめて、いまのポスターを見せる
          stopPeek(ctx);
          return;
        }
        startPeek(ctx, p);
      }, PEEK_DELAY_MS);
    },
    onPointerLeave: (e) => {
      if (e.pointerType === 'touch') return;
      const p = pick();
      if (timer) clearTimeout(timer);
      timer = null;
      if (p && clicked?.key === p.key) clicked = null;
      if (p) stopPeek(ctx, p.key);
    },
    onFocusIn: (e) => {
      // キーボードで来たときだけ（クリックでもフォーカスは来るので、:focus-visible で見分ける）
      const t = e.target as HTMLElement | null;
      let kb = false;
      try {
        kb = !!t?.matches(':focus-visible');
      } catch {
        kb = false;
      }
      if (!kb || t?.closest('[data-no-peek]')) return;
      const p = pick();
      if (!p || skip?.()) return;
      startPeek(ctx, p);
    },
    onFocusOut: (e) => {
      const next = e.relatedTarget as Node | null;
      const cur = e.currentTarget as Node | null;
      if (next && cur?.contains(next)) return;
      const p = pick();
      if (p) stopPeek(ctx, p.key);
    },
  };
}

/** クリックの直後の決まり（のぞき見を止める）だけをする。配置の案・絵のカードなど、当て方が別のもの用 */
export function markClicked(ctx: AppContextX, key: string): void {
  if (timer) clearTimeout(timer);
  timer = null;
  clicked = { key, at: Date.now() };
  peekKeyOf(ctx).value = null;
}

/** クリック: みんなのポスターを変える（入りきらないときは confirm で聞く） */
export function applyPick(ctx: AppContextX, pick: LookPick | null, confirm?: (name: string) => Promise<boolean>): void {
  if (!pick) return;
  if (timer) clearTimeout(timer);
  timer = null;
  clicked = { key: pick.key, at: Date.now() };
  peekKeyOf(ctx).value = null;
  if (!ctx.store.canEdit.peek()) {
    ctx.toast({ text: '今は変更できません（閲覧のみ）', tone: 'info', ttl: 3000 });
    return;
  }
  void applyLookNow(ctx, pick, confirm);
}

// ───── 入りきらないときの確認（パネルに 1 つ置く窓が受ける）─────

const asks = new WeakMap<AppContextX, Signal<{ name: string; answer: (ok: boolean) => void } | null>>();
export function overflowAskOf(ctx: AppContextX): Signal<{ name: string; answer: (ok: boolean) => void } | null> {
  let s = asks.get(ctx);
  if (!s) asks.set(ctx, (s = signal<{ name: string; answer: (ok: boolean) => void } | null>(null)));
  return s;
}

/** applyPick に渡す確認。窓が置かれていなければ、聞かずに当てる（今までの帯と同じく、当てたあとに知らせが出る） */
export function confirmOverflow(ctx: AppContextX): (name: string) => Promise<boolean> {
  return (name) =>
    new Promise<boolean>((resolve) => {
      const s = overflowAskOf(ctx);
      s.peek()?.answer(false);
      s.value = {
        name,
        answer: (ok) => {
          if (s.peek()?.name === name) s.value = null;
          resolve(ok);
        },
      };
    });
}
