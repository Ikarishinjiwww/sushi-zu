/**
 * 舞台の操作口（ctx.editor）を受けとる口。
 */
import type { Signal } from '@preact/signals';
import type { PosterEditorHandle } from '../../contracts/poster.ts';

export type HandleRef = (h: unknown) => void;

/**
 * 舞台の操作口の受け口を、舞台ごとに作る。どの舞台が入れたかを覚え、
 * null（外れた）は、いま入っている操作口を入れた舞台から来たときだけ受けとる。
 */
export function makeHandleRefs(target: Signal<PosterEditorHandle | null>): { editor: HandleRef; fallback: HandleRef; rescue: HandleRef } {
  let owner: string | null = null;
  const make =
    (key: string): HandleRef =>
    (h) => {
      const next = (h as PosterEditorHandle | null) ?? null;
      if (next) {
        owner = key;
        if (target.peek() !== next) target.value = next;
      } else if (owner === key) {
        owner = null;
        if (target.peek() !== null) target.value = null;
      }
    };
  return { editor: make('editor'), fallback: make('fallback'), rescue: make('rescue') };
}

