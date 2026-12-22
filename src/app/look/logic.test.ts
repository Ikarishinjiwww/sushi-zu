import { describe, expect, it } from 'vitest';
import { sanitizeTheme } from '../../contracts/design.ts';
import { DISTINCT_MIN, availableColorways, colorwayById, lookDistance, recolor } from '../../presets/colorways.ts';
import { SHIROKURO, THEMES } from '../../presets/themes.ts';
import { TYPESETS, retype, typesetById } from '../../presets/typesets.ts';
import { lookItems, lookLead, sameLook } from './logic.ts';

const T = (id: string) => THEMES.find((t) => t.id === id)!;

describe('色・フォントのカード', () => {
  it('色: 元の色 + ぜんぶの組。どれも sanitizeTheme で変わらない', () => {
    for (const t of THEMES) {
      const items = lookItems(t, t, 'color');
      const hasBase = items[0].key === 'color:base';
      expect(items.length).toBe(availableColorways(t).length + (hasBase ? 1 : 0));
      for (const it of items) expect(sanitizeTheme(it.theme, SHIROKURO)).toEqual(it.theme);
      expect(new Set(items.map((i) => i.key)).size).toBe(items.length);
      for (const it of items.slice(hasBase ? 1 : 0)) expect(it.dots).toHaveLength(2);
    }
  });

  it('16 のスタイルのどれでも、ならぶ色のカード（元の色をふくむ）は、どの 2 枚もカードの絵で見分けがつく', () => {
    const bad: string[] = [];
    for (const t of THEMES) {
      const items = lookItems(t, t, 'color');
      for (let i = 0; i < items.length; i += 1)
        for (let j = i + 1; j < items.length; j += 1) {
          const d = lookDistance(items[i].theme, items[j].theme);
          if (d < DISTINCT_MIN) bad.push(`${t.id}: ${items[i].name} と ${items[j].name}（${d.toFixed(3)}）`);
        }
      // 「適用中」は、どの色でも、ちょうど 1 枚
      expect(items.filter((i) => i.applied).length, t.id).toBe(1);
    }
    expect(bad).toEqual([]);
  });

  it('統括が「同じに見える」と言った組は、物差しで落ちる（物差しの確かめ）', () => {
    const mint = T('mint');
    const shinya = T('shinya');
    const yoru = T('yoru');
    const was = (t: typeof mint, a: Record<string, string>, b: Record<string, string>) => lookDistance({ ...t, palette: { ...t.palette, ...a } }, { ...t, palette: { ...t.palette, ...b } });
    expect(was(shinya, { ground: '#0b1a4a', ground2: '#0b1a4a' }, { ground: '#0f1d3d', ground2: '#0f1d3d' })).toBeLessThan(DISTINCT_MIN);
    expect(was(mint, { ground: '#c8d4ff', ground2: '#c8d4ff' }, { ground: '#c6d1f0', ground2: '#c6d1f0' })).toBeLessThan(DISTINCT_MIN);
    expect(was(mint, { ground: '#ffd0d3', ground2: '#ffd0d3' }, { ground: '#ffcadb', ground2: '#ffcadb' })).toBeLessThan(DISTINCT_MIN);
    expect(was(yoru, { paper: '#0a1f19', ground: '#0a1f19', ground2: '#0a1f19' }, { paper: '#0f1f14', ground: '#0f1f14', ground2: '#0f1f14' })).toBeLessThan(DISTINCT_MIN);
  });

  it('ミントのもとの色は、組の「ミント」と同じなので、元の色を二重に出さない', () => {
    const items = lookItems(T('mint'), T('mint'), 'color');
    expect(items[0].key).toBe('color:cobalt');
    // コバルトのスタイルも同じ（元の色 = 組のコバルト）。レモンスカッシュは、元の色と組のレモンが見分けられないので、レモンのカードが「適用中」
    expect(lookItems(T('cobalt'), T('cobalt'), 'color')[0].key).toBe('color:cobalt');
    const lemon = lookItems(T('lemon'), T('lemon'), 'color');
    expect(lemon.some((i) => i.key === 'color:base')).toBe(false);
    expect(lemon.find((i) => i.key === 'color:lemon')?.applied).toBe(true);
    expect(items.find((i) => i.key === 'color:mint')?.applied).toBe(true);
  });

  it('適用中の印: いま反映されている色の組のカードだけ', () => {
    const applied = recolor(T('cobalt'), colorwayById('ichigo')!);
    const items = lookItems(applied, applied, 'color');
    expect(items.filter((i) => i.applied).map((i) => i.key)).toEqual(['color:ichigo']);
    // すき間（density）がちがっても同じ
    const items2 = lookItems(applied, { ...applied, density: 1.08 }, 'color');
    expect(items2.filter((i) => i.applied).map((i) => i.key)).toEqual(['color:ichigo']);
  });

  it('プレビュー中の別のスタイルが base なら、そのスタイルの色ちがいがならび、反映中の印はつかない', () => {
    const applied = recolor(T('mint'), colorwayById('budou')!);
    const items = lookItems(T('lemon'), applied, 'color');
    expect(items.every((i) => i.theme.id === 'lemon')).toBe(true);
    expect(items.some((i) => i.applied)).toBe(false);
  });

  it('色を当てたあとの base でも、元の色に戻せる・どのカードも同じテーマになる', () => {
    const t = T('shinya');
    const a = lookItems(t, t, 'color');
    const b = lookItems(recolor(t, colorwayById('tomato')!), t, 'color');
    expect(b.map((i) => i.theme)).toEqual(a.map((i) => i.theme));
    expect(b[0].key).toBe('color:base');
    expect(b[0].theme).toEqual(t);
    expect(b[0].applied).toBe(true);
  });

  it('フォント: 元のフォント + ぜんぶの組。色の組を当てたものにも効き、色は変えない', () => {
    const t = recolor(T('retro'), colorwayById('mint')!);
    const items = lookItems(t, t, 'font');
    expect(items.length).toBe(TYPESETS.length + (items[0].key === 'font:base' ? 1 : 0));
    for (const it of items) expect(it.theme.palette).toEqual(t.palette);
    const mincho = items.find((i) => i.key === 'font:mincho')!;
    expect(mincho.theme).toEqual(retype(t, typesetById('mincho')!));
  });

  it('一覧にないスタイル（リクエストの案）には、元の色・元のフォントのカードが無い', () => {
    const x = { ...T('note'), id: 'x-abc', name: 'しずか' };
    expect(lookItems(x, x, 'color').some((i) => i.key === 'color:base')).toBe(false);
    expect(lookItems(x, x, 'font').some((i) => i.key === 'font:base')).toBe(false);
    expect(lookLead(x, 'color')).toBe('スタイル「しずか」のまま、色だけを替えます。');
  });

  it('出さない組は、カードにならばない（けいこうペン × 墨）', () => {
    const items = lookItems(T('keiko'), T('keiko'), 'color');
    expect(items.some((i) => i.key === 'color:sumi')).toBe(false);
    expect(lookItems(T('katsuji'), T('katsuji'), 'color').some((i) => i.key === 'color:sumi')).toBe(true);
  });

  it('sameLook は名前とすき間を見ない', () => {
    expect(sameLook(T('mint'), { ...T('mint'), name: 'x', density: 1.1 })).toBe(true);
    expect(sameLook(T('mint'), T('cobalt'))).toBe(false);
  });
});
