/** 入力中の文を、自分の画面のポスターにだけ重ねる。重ね方は src/content/edits.ts（保存した直しと同じ道） */
import type { ContentPack } from '../contracts/content.ts';
import type { Orientation } from '../contracts/design.ts';
import type { TextPreview } from '../contracts/poster.ts';
import { mergeTextPreview } from '../content/index.ts';

export function applyTextPreview(pack: ContentPack, texts: readonly TextPreview[], orientation: Orientation): ContentPack {
  return mergeTextPreview(pack, Object.fromEntries(texts.map((t) => [t.path, t.value])), orientation);
}
