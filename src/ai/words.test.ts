import { describe, expect, it } from 'vitest';
import type { ContentPack } from '../contracts/content.ts';
import { makeDesign } from '../contracts/design.ts';
import { DEFAULT_PRESET } from '../presets/layouts.ts';
import { THEMES } from '../presets/themes.ts';
import { mockPlan } from './mock.ts';
import { readerSystem } from './prompts.ts';
import { sushiNamesOf } from './work.ts';

describe('画面に出る言葉', () => {
  it('練習用の役の返事に「台紙」「語り」が出ない', () => {
    for (const target of ['theme', 'auto', 'sticker']) {
      for (const text of ['', '大人っぽく', 'どれか', '文字を消して', '図を大きく', 'えび', 'アドバイス']) {
        const { themes, art, arranges, choices, say } = mockPlan({ request: { text, target } });
        const shown = [say, ...[...themes, ...arranges, ...choices].flatMap((c) => [c.label, c.hint, c.why ?? '']), ...art.map((a) => a.label)].join('\n');
        expect(shown, `${target}:${text}`).not.toMatch(/台紙|語り/);
      }
    }
  });

  it('台本に出る「台紙」「語り」は、書かないと決めた 1 行だけ。すしの決め打ちが無い', () => {
    const lines = readerSystem([]).split('\n').filter((l) => /台紙|語り/.test(l));
    expect(lines).toHaveLength(1);
    expect(lines[0]!.replace('Never write 台紙 or 語り.', '')).not.toMatch(/台紙|語り/);
    expect(readerSystem([])).not.toMatch(/まぐろ \(A\)|まぐろ \/ えび/);
  });

  it('呼び名は選んだすし。内容包の知らない文字は外へ出さない', () => {
    const d = makeDesign(DEFAULT_PRESET, THEMES[0]!);
    const pack = { participants: { A: { letter: 'A', sushi: 'ひみつの文字' }, B: { letter: 'B', sushi: 'いか' }, C: { letter: 'C', sushi: 'たまご' } } } as unknown as ContentPack;
    expect(sushiNamesOf({ ...d, sushiNames: { C: 'salmon' } }, pack)).toEqual({ A: 'まぐろ', B: 'いか', C: 'サーモン' });
  });
});
