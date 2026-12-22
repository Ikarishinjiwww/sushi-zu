/**
 * ならべ方（プリセット）。説明の順番（1 → 6）が左上から右下へ流れるものだけを置く。
 * 数字（幅の比・文字の大きさ）は、素案の内容がはみ出さずに収まるように決めてある。
 * 内容包を差しかえたら、tools の確認（はみ出しの検査）をもう一度通すこと。
 */
import type { ContentPack } from '../contracts/content.ts';
import { FIGURE_SCALE, TYPE_SCALE, normalizeLayout } from '../contracts/design.ts';
import type { LayoutNode, LayoutPreset, Orientation } from '../contracts/design.ts';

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

/**
 * たて・図をまんなかに: 上に 1・2、まんなかに図（紙の幅いっぱい）とまとめ、下に 4・5・6、いちばん下に文献。
 * 下の段は [4 考察 | 5 | 6 と謝辞] の 3 列（考察がいちばん長いので広く）。引用文献は紙の幅いっぱいで 3 段に流す（低くなる）。
 * 12/22 にダミー（本物と文字数が同じ）で測って決めた: 前の形（4|5 の 2 列 + 6・文献・謝辞の段）より、文字 1.0 のはみ出しが
 * 平均 760 → 600px ほどに減る（収まる組み合わせ 3/96 → 90/96 前後）。幅の比 1.3:1:1 は、文字をいちばん大きく（1.15）しても
 * 5・6 の見出しが 1 行に入る（折れない）、いちばん考察が広い値（1.5 以上だと、書体によって見出しが折れる）。
 */
const TATE_ZU_CHUO: LayoutNode = {
  id: 'root',
  dir: 'col',
  weights: [1, 1, 1, 1, 1, 1],
  children: [
    { block: 'title' },
    { id: 'top', dir: 'row', weights: [1, 1], children: [{ block: 'toi' }, { block: 'houhou' }] },
    { block: 'kekka' },
    { id: 'matome', dir: 'row', weights: [1292, 1600], children: [{ block: 'dokomade' }, { block: 'chuumoku' }] },
    {
      id: 'bottom',
      dir: 'row',
      weights: [1.3, 1, 1],
      children: [{ block: 'kousatsu' }, { block: 'genkai' }, { id: 'side', dir: 'col', weights: [1, 1], children: [{ block: 'anata' }, { block: 'shaji' }] }],
    },
    { block: 'refs' },
  ],
};

/**
 * 横・図が左・大きく: 図とまとめを左の 6 割に上から下まで。文章は右に 2 列（1・2・4 | 5・6・謝辞）。
 * ひと目で「3 段」とちがうと分かる形（ならびを変えられることに気づくための型。作り直し 2）。
 */
const YOKO_ZU_HIDARI: LayoutNode = {
  id: 'root',
  dir: 'col',
  weights: [1, 1, 1],
  children: [
    { block: 'title' },
    {
      id: 'main',
      dir: 'row',
      weights: [2460, 840, 840],
      children: [
        {
          id: 'fig',
          dir: 'col',
          weights: [1, 1],
          children: [
            { block: 'kekka' },
            { id: 'matome', dir: 'row', weights: [1, 1.2], children: [{ block: 'dokomade' }, { block: 'chuumoku' }] },
          ],
        },
        { id: 'colA', dir: 'col', weights: [1, 1, 1], children: [{ block: 'toi' }, { block: 'houhou' }, { block: 'kousatsu' }] },
        { id: 'colB', dir: 'col', weights: [1, 1, 1], children: [{ block: 'genkai' }, { block: 'anata' }, { block: 'shaji' }] },
      ],
    },
    { block: 'refs' },
  ],
};

/**
 * 横・図が上: 図を上に大きく（右にまとめ 2 つ）。文章は下に横 5 つ（1・2・4・5・6）、いちばん下に文献と謝辞。
 */
const YOKO_ZU_UE: LayoutNode = {
  id: 'root',
  dir: 'col',
  weights: [1, 1, 1, 1],
  children: [
    { block: 'title' },
    {
      id: 'top',
      dir: 'row',
      weights: [2680, 1460],
      children: [{ block: 'kekka' }, { id: 'matome', dir: 'col', weights: [1, 1], children: [{ block: 'dokomade' }, { block: 'chuumoku' }] }],
    },
    {
      id: 'texts',
      dir: 'row',
      weights: [1, 1, 1, 1, 1],
      children: [{ block: 'toi' }, { block: 'houhou' }, { block: 'kousatsu' }, { block: 'genkai' }, { block: 'anata' }],
    },
    { id: 'foot', dir: 'row', weights: [3444, 760], children: [{ block: 'refs' }, { block: 'shaji' }] },
  ],
};

/**
 * 縦・2段: 図を上に用紙の幅いっぱい。その下に 2 列（左 1・2・まとめ | 右 4・5・6・謝辞）、いちばん下に文献。
 */
const TATE_2DAN: LayoutNode = {
  id: 'root',
  dir: 'col',
  weights: [1, 1, 1, 1],
  children: [
    { block: 'title' },
    { block: 'kekka' },
    {
      id: 'cols',
      dir: 'row',
      weights: [1, 1],
      children: [
        { id: 'colL', dir: 'col', weights: [1, 1, 1, 1], children: [{ block: 'toi' }, { block: 'houhou' }, { block: 'dokomade' }, { block: 'chuumoku' }] },
        { id: 'colR', dir: 'col', weights: [1, 1, 1, 1], children: [{ block: 'kousatsu' }, { block: 'genkai' }, { block: 'anata' }, { block: 'shaji' }] },
      ],
    },
    { block: 'refs' },
  ],
};

export const LAYOUT_PRESETS: LayoutPreset[] = [
  {
    id: 'yoko-3dan',
    name: '横・3段',
    hint: '左から右へ読む配置。図は中央',
    orientation: 'landscape',
    layout: YOKO_3DAN,
    type: { scale: 1 },
    figure: { maxScale: 1.3 },
  },
  {
    id: 'tate-zu-chuo',
    name: '縦・図が中央',
    hint: '上から下へ読む配置。図は用紙の幅いっぱい',
    orientation: 'portrait',
    layout: TATE_ZU_CHUO,
    // たての始まりの文字の倍率。いまのダミー（よこ用に書いた文章と図）では、たてで 1.0 には入らない（測った表は役 F の報告）。
    // 画面の側は向きのカードで 1.0 から探して当てる。内容包がたて用のならべ方・図を持てば、そちらが先（presetFor）
    type: { scale: 0.85 },
    figure: { maxScale: 1 },
  },
  // ── 作り直し 2 で足した型（向きごとの「最初の 1 つ」は上の 2 つのまま。presetFor はそれを使う）。文字の倍率は見本の内容包で測った値
  {
    id: 'yoko-zu-hidari',
    name: '横・図が左',
    hint: '図を左に大きく。文章は右に2列',
    orientation: 'landscape',
    layout: YOKO_ZU_HIDARI,
    type: { scale: 1 },
    figure: { maxScale: 1.3 },
  },
  {
    id: 'yoko-zu-ue',
    name: '横・図が上',
    hint: '図を上に大きく。文章は下に横並び',
    orientation: 'landscape',
    layout: YOKO_ZU_UE,
    type: { scale: 1 },
    figure: { maxScale: 1 },
  },
  {
    id: 'tate-2dan',
    name: '縦・2段',
    hint: '図の下に、文章を2列',
    orientation: 'portrait',
    layout: TATE_2DAN,
    type: { scale: 0.9 },
    figure: { maxScale: 1 },
  },
];

export const DEFAULT_PRESET = LAYOUT_PRESETS[0];

export function presetById(id: string): LayoutPreset | null {
  return LAYOUT_PRESETS.find((p) => p.id === id) ?? null;
}

/** 内容包が持っているならべ方の id（向きごとに 1 つ） */
export const PACK_PRESET_ID: Record<Orientation, string> = { landscape: 'pack-yoko', portrait: 'pack-tate' };

const clamp = (v: unknown, lo: number, hi: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined;

const packPresetCache = new WeakMap<ContentPack, Partial<Record<Orientation, LayoutPreset | null>>>();

/** 内容包が、その向きのならべ方を持っていれば、それをならべ方（LayoutPreset）にしたもの。無ければ null（同じ内容包には同じ参照） */
export function packPreset(pack: ContentPack | null | undefined, orientation: Orientation): LayoutPreset | null {
  if (!pack) return null;
  let byO = packPresetCache.get(pack);
  if (byO && byO[orientation] !== undefined) return byO[orientation]!;
  let out: LayoutPreset | null = null;
  try {
    const l = pack.byOrientation?.[orientation]?.layout;
    if (l && l.layout) {
      const tool = LAYOUT_PRESETS.find((p) => p.orientation === orientation)!;
      const scale = clamp(l.type?.scale, TYPE_SCALE.min, TYPE_SCALE.max);
      const fig = clamp(l.figure?.maxScale, FIGURE_SCALE.min, FIGURE_SCALE.max);
      out = {
        id: PACK_PRESET_ID[orientation],
        name: orientation === 'portrait' ? '縦・文章ファイルの配置' : '横・文章ファイルの配置',
        hint: '文章ファイルに入っている配置',
        orientation,
        layout: normalizeLayout(l.layout, tool.layout),
        type: { scale: scale ?? tool.type?.scale ?? 1 },
        figure: { maxScale: fig ?? tool.figure?.maxScale ?? FIGURE_SCALE.max },
      };
    }
  } catch {
    out = null;
  }
  if (!byO) packPresetCache.set(pack, (byO = {}));
  byO[orientation] = out;
  return out;
}

/**
 * その向きで当てるならべ方: 内容包が持っていればそれ、無ければ道具の LAYOUT_PRESETS のその向きの最初の 1 つ。
 * 向きのカード・向きを決めるとき・「最初のレイアウトに戻す」は、これを使う。
 */
export function presetFor(pack: ContentPack | null | undefined, orientation: Orientation): LayoutPreset {
  return packPreset(pack, orientation) ?? LAYOUT_PRESETS.find((p) => p.orientation === orientation) ?? LAYOUT_PRESETS[0]!;
}

/** ならべ方の一覧（内容包が持っているものを、その向きの先頭に）。planFit の presets に渡す・id で探すときに使う */
export function presetsFor(pack: ContentPack | null | undefined): LayoutPreset[] {
  const out: LayoutPreset[] = [];
  for (const o of ['landscape', 'portrait'] as const) {
    const pp = packPreset(pack, o);
    if (pp) out.push(pp);
    out.push(...LAYOUT_PRESETS.filter((p) => p.orientation === o));
  }
  return out;
}

/** id でならべ方を探す（内容包のものもふくむ） */
export function presetByIdFor(pack: ContentPack | null | undefined, id: string): LayoutPreset | null {
  return presetsFor(pack).find((p) => p.id === id) ?? null;
}
