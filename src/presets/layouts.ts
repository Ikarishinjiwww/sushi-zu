/**
 * ならべ方（プリセット）。説明の順番（1 → 6）が左上から右下へ流れるものだけを置く。
 * 数字（幅の比・文字の大きさ）は、素案の内容がはみ出さずに収まるように決めてある。
 * 内容包を差しかえたら、tools の確認（はみ出しの検査）をもう一度通すこと。
 */
import type { LayoutNode, LayoutPreset } from '../contracts/design.ts';

/** よこ・3だん（素案のならべ方）: 左に 1・2、まんなかに図とまとめ、右に 4・5・6、下に文献 */
const YOKO_3DAN: LayoutNode = {
  id: 'root',
  dir: 'col',
  weights: [1, 1, 1],
  children: [
    { block: 'title' },
    {
      id: 'main',
      dir: 'row',
      weights: [880, 2380, 880],
      children: [
        { id: 'left', dir: 'col', weights: [1, 1], children: [{ block: 'toi' }, { block: 'houhou' }] },
        {
          id: 'mid',
          dir: 'col',
          weights: [1, 1],
          children: [
            { block: 'kekka' },
            { id: 'matome', dir: 'row', weights: [1036, 1284], children: [{ block: 'dokomade' }, { block: 'chuumoku' }] },
          ],
        },
        { id: 'right', dir: 'col', weights: [1, 1, 1], children: [{ block: 'kousatsu' }, { block: 'genkai' }, { block: 'anata' }] },
      ],
    },
    { id: 'foot', dir: 'row', weights: [3444, 760], children: [{ block: 'refs' }, { block: 'shaji' }] },
  ],
};

/** たて・図をまんなかに: 上に 1・2、まんなかに図（紙の幅いっぱい）、下に 4・5・6 */
const TATE_ZU_CHUO: LayoutNode = {
  id: 'root',
  dir: 'col',
  weights: [1, 1, 1, 1, 1, 1],
  children: [
    { block: 'title' },
    { id: 'top', dir: 'row', weights: [1, 1], children: [{ block: 'toi' }, { block: 'houhou' }] },
    { block: 'kekka' },
    { id: 'matome', dir: 'row', weights: [1292, 1600], children: [{ block: 'dokomade' }, { block: 'chuumoku' }] },
    { id: 'bottom', dir: 'row', weights: [1, 1], children: [{ block: 'kousatsu' }, { block: 'genkai' }] },
    {
      id: 'foot',
      dir: 'row',
      weights: [1000, 1892],
      children: [{ block: 'anata' }, { id: 'footR', dir: 'col', weights: [1, 1], children: [{ block: 'refs' }, { block: 'shaji' }] }],
    },
  ],
};

export const LAYOUT_PRESETS: LayoutPreset[] = [
  {
    id: 'yoko-3dan',
    name: 'よこ・3だん',
    hint: '左から右へ読む。図がまんなか',
    orientation: 'landscape',
    layout: YOKO_3DAN,
    type: { scale: 1 },
    figure: { maxScale: 1.3 },
  },
  {
    id: 'tate-zu-chuo',
    name: 'たて・図をまんなかに',
    hint: '上から下へ読む。図が紙の幅いっぱい',
    orientation: 'portrait',
    layout: TATE_ZU_CHUO,
    // たては、いまの内容だと文字を下限（9mm）まで下げてやっと入る。図も紙の幅より少し小さくする
    type: { scale: 0.85 },
    figure: { maxScale: 1 },
  },
];

export const DEFAULT_PRESET = LAYOUT_PRESETS[0];

export function presetById(id: string): LayoutPreset | null {
  return LAYOUT_PRESETS.find((p) => p.id === id) ?? null;
}
