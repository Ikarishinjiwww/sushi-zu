/**
 * 道具の中で直した文を重ねた内容包を、文章ファイル（JSON）にする（AI-FIRST 11-6）。
 * 中身は本物の文章なので、うまくいかなくても、文の中身・検査の文は外（お知らせ・console）へ出さない。
 */
import type { ContentPack } from '../../contracts/content.ts';
import type { TextEdits } from '../../contracts/edits.ts';
import { blockOfPath, sameText, textFields } from '../../content/edits.ts';
import { validatePack } from '../../content/index.ts';

/** 内容包の name の上限（src/content/validate.ts と同じ） */
const NAME_MAX = 60;
const two = (n: number) => String(n).padStart(2, '0');

/** 「◯◯（道具で直した版 12/23 10:55）」。直した版をもう一度直しても、後ろに重ねていかない */
export function editedPackName(name: string, now: Date): string {
  const tail = `（道具で直した版 ${now.getMonth() + 1}/${now.getDate()} ${two(now.getHours())}:${two(now.getMinutes())}）`;
  const head = [...name.replace(/（道具で直した版[^）]*）$/, '')].slice(0, NAME_MAX - tail.length).join('');
  return head + tail;
}

export function editedPackFile(now: Date): string {
  return `直した文章-${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}.json`;
}

/** 読み込み直せる形になっているときだけ、ファイルの中身を返す */
export function editedPackText(pack: ContentPack, now: Date): string | null {
  try {
    const next = { ...pack, name: editedPackName(pack.name, now) };
    return validatePack(next).ok ? JSON.stringify(next, null, 2) : null;
  } catch {
    return null;
  }
}

/**
 * 当たらなかった直し（mergeTexts の stale）のうち、ほんとうに合わなくなったもの。
 * 保存したファイルを読み込み直すと、もとの文がもう直した文になっている。それは「合わなくなった」と言わない。
 */
export function lostEdits(base: ContentPack, edits: TextEdits, stale: readonly string[]): string[] {
  return stale.filter((key) => {
    const e = edits[key];
    if (!e) return true;
    const sides = e.o === 'both' ? (['landscape', 'portrait'] as const) : ([e.o] as const);
    const now = sides.flatMap((o) => textFields(base, null, o, blockOfPath(e.path)).filter((f) => f.path === e.path));
    return now.length === 0 || now.some((f) => !sameText(f.value, e.value));
  });
}
