/** 入力欄に入れる言葉（この画面だけ）。大将の札・収まらないときの案内などから */
import { signal } from '@preact/signals';
import type { Signal } from '@preact/signals';
import type { AskAbout } from '../../contracts/app.ts';
import type { AppContextX } from '../context.ts';

const drafts = new WeakMap<AppContextX, Signal<string | null>>();
export function draftOf(ctx: AppContextX): Signal<string | null> {
  let d = drafts.get(ctx);
  if (!d) drafts.set(ctx, (d = signal<string | null>(null)));
  return d;
}

/** 欄に言葉を入れて、カーソルを置く（「用紙に収まるように並べて」など。送るのは本人） */
export function askDraft(ctx: AppContextX, text: string, about?: AskAbout | null): void {
  draftOf(ctx).value = text;
  ctx.askWith(about ?? null);
}
