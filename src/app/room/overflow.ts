/**
 * 1 つの操作で、紙におさまっていたものがはみ出したら、その操作をした人に、はみ出しの量と直し方の一手を知らせる。
 *   「すしの名前にしたら 2.1cm はみ出した」〔紙におさめる〕
 *   〔紙におさめる〕は「ならべる」の札と同じ答え（測って見つけた、いちばんおだやかな直し方を 1 回で当てる）。
 *   目もりだけでは道がないときは、押すと「ならべる」が開く（そこで結果つきの道をえらぶ）。
 *
 * - 知らせるのは、その操作をした本人だけ（ほかの人には「〇〇が △△」〔もどす〕が出ている）。
 * - ためし中は見ない（ためし中の測りものは、手元だけのもの）。
 * - 1 つの操作（履歴の 1 件）につき 1 回だけ。
 * - 「ならべる」のパネルが開いているときは出さない（パネルの目もりと、ポスターの下の赤い帯が同じことを言っている）。
 *   ほかのパネルのときだけ、気をつける知らせの席に 1 つ。
 */
import { effect, signal } from '@preact/signals';
import type { PosterMetrics } from '../../contracts/poster.ts';
import type { HistoryEntry } from '../../contracts/room.ts';
import type { AppContextX } from '../context.ts';
import { overflowCm } from '../panels/narabe/fix.ts';
import { applyPlanKnobs, planFor, planKey } from '../panels/narabe/plan.ts';
import { historyLabel } from './legacy.ts';
import { undoMine } from './undoMark.ts';

/** レイアウトのタブの「細かく調整」を開いてほしい（パネルが受けて false に戻す） */
export const openFine = signal(false);

/** 操作のあとで、はみ出しを見に行く時間（ms）。これより古い操作のせいにはしない */
export const NUDGE_WINDOW_MS = 8000;

/** 履歴の説明（「スタイルを「のれん」に変更」の形）→「〜したため」。古いルームの説明は legacy.ts で読みかえる */
export function actionPhrase(label: string): string {
  const t = historyLabel(label);
  return /戻す$/.test(t) ? t.replace(/戻す$/, '戻したため') : `${t}したため`;
}

export function nudgeText(label: string, overflowY: number): string {
  return `${actionPhrase(label)}、用紙から${overflowCm(overflowY).toFixed(1)}cmはみ出しています`;
}

/**
 * お知らせの〔紙におさめる〕を押したとき。押したときの形で、もう一度答えを見る（たいていは覚えている答え）。
 * そのあいだにほかの人が直していたら何もしない。目もりで直せなければ「ならべる」を開く。
 */
export async function runFitFromNudge(ctx: AppContextX): Promise<void> {
  const { store } = ctx;
  const m = ctx.metrics.peek();
  if (!m || !(m.overflowY > 0) || !store.canEdit.peek()) return;
  const d = store.design.peek();
  const plan = await planFor(ctx, d);
  if (planKey(store.design.peek()) !== planKey(d)) return;
  if (plan && plan.fits && plan.changes.length > 0) applyPlanKnobs(store, plan.knobs);
  else {
    // 自動調整だけでは決められない: レイアウトのタブの「細かく調整」で、収め方を選ぶ
    ctx.board.value = null;
    ctx.panel.value = 'narabe';
    openFine.value = true;
  }
}

/** はみ出させた操作（自分の、新しい、まだ知らせていないもの）。なければ null */
export function blameEntry(history: HistoryEntry[], uid: string, now: number, told: Set<string>): HistoryEntry | null {
  const h = history[0];
  if (!h || h.by !== uid) return null;
  if (Math.abs(now - h.at) > NUDGE_WINDOW_MS) return null;
  if (told.has(`${h.id}:${h.label}`)) return null;
  return h;
}

/** 見はりを始める。止める関数を返す */
export function watchOverflow(ctx: AppContextX): () => void {
  const { store } = ctx;
  let fitting: boolean | null = null;
  const told = new Set<string>();
  let retry: ReturnType<typeof setTimeout> | null = null;
  const stop = effect(() => {
    const m: PosterMetrics | null = ctx.metrics.value;
    const trying = ctx.trying.value;
    // 「文を直す」の入力中も見ない（自分の画面だけの測りもの。保存して閉じたあとに見る）
    const typing = ctx.textEdit.value;
    if (!m || trying || typing || !m.fontsReady || !Number.isFinite(m.overflowY)) return;
    const over = m.overflowY > 0;
    const was = fitting;
    fitting = !over;
    if (was !== true || !over) return;
    const find = (): HistoryEntry | null => {
      try {
        return blameEntry(store.history.peek(), store.uid, store.now(), told);
      } catch {
        return null;
      }
    };
    const h = find();
    if (h) return tell(h, m.overflowY);
    // 保存した文のように、測りものが先で、履歴があとから届くことがある: 少し待って、もう 1 回だけ見る
    if (retry) clearTimeout(retry);
    retry = setTimeout(() => {
      const late = find();
      const now = ctx.metrics.peek();
      if (late && now && now.overflowY > 0 && !ctx.trying.peek() && !ctx.textEdit.peek()) tell(late, now.overflowY);
    }, 400);
  });
  return () => {
    if (retry) clearTimeout(retry);
    stop();
  };

  function tell(h: HistoryEntry, overflowY: number): void {
    told.add(`${h.id}:${h.label}`);
    if (ctx.panel.peek() === 'narabe') return;
    const canFix = store.canEdit.peek();
    const text = nudgeText(h.label, overflowY);
    const key = `overflow:${h.id}`;
    const entry = h;
    ctx.toast({
      text,
      tone: 'warn',
      ttl: 9000,
      key,
      action: canFix ? { label: 'はみ出しを自動調整', run: () => void runFitFromNudge(ctx) } : undefined,
    });
    // 押すまでに答えが出ているように、先に探しはじめる（「ならべる」の札と同じ答えを使う）。
    // 自動調整では収まらないと分かったら、同じお知らせのボタンを〔元に戻す〕に替える（自分の変更なので、戻すのがいちばん近い道）
    if (canFix) {
      const d0 = store.design.peek();
      void planFor(ctx, d0).then((plan) => {
        if (planKey(store.design.peek()) !== planKey(d0)) return;
        if (plan && plan.fits && plan.changes.length > 0) return;
        if (!ctx.toasts.peek().some((t) => (t as { key?: string }).key === key)) return;
        ctx.toast({
          text,
          tone: 'warn',
          ttl: 9000,
          key,
          action: {
            label: '元に戻す',
            run: () => {
              if (!undoMine(store, entry.id)) ctx.panel.value = 'narabe';
            },
          },
        });
      });
    }
  }
}
