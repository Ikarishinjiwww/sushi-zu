/**
 * PDF にする流れ（純粋な順番だけ。中身は呼ぶ側が渡す）:
 *   1. 使っている絵の、印刷用の大きさを集める（進み具合を出す）
 *   2. 見えないところに、印刷用のポスターを組む
 *   3. 書体と 1 行に収める処理が落ちつくのを待つ
 *   4. 印刷の画面を開く（閉じるまで待つ）
 *   5. 片づける（途中でこけても、必ず）
 * 同時に 2 つは走らない（準備中にもう一度押しても、何もしない）。
 */
import type { DesignState } from '../../contracts/design.ts';
import { SLOT_IDS } from '../../contracts/design.ts';

export type PrintStage = 'gather' | 'mount' | 'settle' | 'print' | 'cleanup';

/** ポスターに出ている絵（場所 → 置いた絵の順。重ねない） */
export function assetsInUse(design: DesignState, known?: (id: string) => boolean): string[] {
  const out: string[] = [];
  const add = (id: unknown) => {
    if (typeof id !== 'string' || !id || out.includes(id)) return;
    if (known && !known(id)) return;
    out.push(id);
  };
  for (const k of SLOT_IDS) add(design.slots?.[k]);
  const st = Object.values(design.stickers ?? {}).sort((a, b) => (a.layer === b.layer ? a.z - b.z : a.layer === 'back' ? -1 : 1));
  for (const s of st) add(s.assetId);
  return out;
}

export interface Mounted {
  el: HTMLElement;
  unmount(): void;
}

export interface PrintDeps {
  gather(ids: string[], progress: (done: number, total: number) => void): Promise<Record<string, string | null>>;
  mount(images: Record<string, string | null>): Promise<Mounted>;
  settle(el: HTMLElement): Promise<void>;
  print(el: HTMLElement): Promise<void>;
}

export interface PrintRunner {
  /** 走らせる。もう走っていたら null（何もしない） */
  run(ids: string[], deps: PrintDeps, onStage?: (s: PrintStage, done?: number, total?: number) => void): Promise<'done' | 'failed'> | null;
  readonly busy: boolean;
}

export function createPrintRunner(): PrintRunner {
  let busy = false;
  return {
    get busy() {
      return busy;
    },
    run(ids, deps, onStage) {
      if (busy) return null;
      busy = true;
      return (async () => {
        let mounted: Mounted | null = null;
        try {
          onStage?.('gather', 0, ids.length);
          const images = await deps.gather(ids, (d, t) => onStage?.('gather', d, t));
          onStage?.('mount');
          mounted = await deps.mount(images);
          onStage?.('settle');
          await deps.settle(mounted.el);
          onStage?.('print');
          await deps.print(mounted.el);
          return 'done' as const;
        } catch (e) {
          console.warn('[print] PDF の準備がうまくいかなかった', e);
          return 'failed' as const;
        } finally {
          onStage?.('cleanup');
          try {
            mounted?.unmount();
          } catch {
            /* もう外れている */
          }
          busy = false;
        }
      })();
    },
  };
}

/**
 * 測りものが落ちつくのを待つ: 書体が読めた知らせが来て、そのあと quietMs のあいだ新しい知らせが来なければ終わり。
 * now / wait は差しかえられる（テストのため）。
 */
export async function waitSettled(
  read: () => { fontsReady: boolean; at: number } | null,
  opts: { quietMs?: number; timeoutMs?: number; now?: () => number; wait?: (ms: number) => Promise<void> } = {},
): Promise<boolean> {
  const quiet = opts.quietMs ?? 450;
  const timeout = opts.timeoutMs ?? 12000;
  const now = opts.now ?? (() => Date.now());
  const wait = opts.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const t0 = now();
  while (now() - t0 < timeout) {
    const m = read();
    if (m && m.fontsReady && now() - m.at >= quiet) return true;
    await wait(80);
  }
  return false;
}

/** Chromium か（Chrome・Edge）。見分け方は 1 つにまとめた（../shared/browser.ts） */
export { isChromium } from '../shared/browser.ts';

/** Chromium でないときに、印刷の前に出す 1 文 */
export const NOT_CHROMIUM_NOTE = 'PDFはChromeかEdgeで作成してください。このブラウザでは、用紙サイズがA0にならないことがあります';
