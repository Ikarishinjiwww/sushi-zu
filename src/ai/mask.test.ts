import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ContentPack } from '../contracts/content.ts';
import { sceneSample } from '../content/scene.fixture.ts';
import { validatePack } from '../content/validate.ts';
import { realLike } from './testing.ts';
import { MASK_KEEP, carriesPackText, isStructValue, maskPack } from './mask.ts';

const dummy = JSON.parse(readFileSync(new URL('../../public/packs/dummy.json', import.meta.url), 'utf8')) as ContentPack;

/** 文字の欄を、道すじつきで集める */
function strings(v: unknown, path = '', out: [string, string][] = []): [string, string][] {
  if (typeof v === 'string') out.push([path, v]);
  else if (Array.isArray(v)) v.forEach((x, i) => strings(x, `${path}[${i}]`, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) strings(x, `${path}.${k}`, out);
  return out;
}

/** 道すじの最後のキー（配列の番号は除く） */
const keyOf = (path: string): string => path.replace(/(\[\d+\])+$/, '').split('.').pop() ?? '';
const kj = JSON.parse(readFileSync(new URL('../content/fixtures/dummy-kj.json', import.meta.url), 'utf8')) as ContentPack;
const isSymbol = (c: string) => !/[\p{L}\p{N}]/u.test(c);

describe.each([
  ['場面の図の見本', dummy],
  ['もとの図の見本', kj],
])('maskPack: %s', (_name, dummy) => {
  const masked = maskPack(dummy);

  it('validate に通り、同じ入力から同じ出力', () => {
    expect(masked).not.toBeNull();
    expect(validatePack(masked).ok).toBe(true);
    expect(JSON.stringify(maskPack(dummy))).toBe(JSON.stringify(masked));
  });

  it('文字数が同じで、印（{A} {Aさん} ** _）は残り、もとの文字が 4 字以上つづいて残らない', () => {
    const before = new Map(strings(dummy));
    const after = new Map(strings(masked));
    let checked = 0;
    let turned = 0;
    for (const [path, orig] of before) {
      if (path === '.name' || path.startsWith('.participants')) continue;
      const now = after.get(path);
      expect(now, path).toBeDefined();
      expect(Array.from(now!).length, path).toBe(Array.from(orig).length);
      for (const mark of orig.match(/\{[ABC](?:さん)?\}|\*\*/g) ?? []) expect(now, path).toContain(mark);
      // マスクが残してよいと決めた値は飛ばす（同じ一覧を見る）。ただし、日本語が残っていないことは見る
      if (isStructValue(keyOf(path), orig)) {
        expect(orig, path).toMatch(/^[\x21-\x7e]{1,40}$/);
        continue;
      }
      if (MASK_KEEP.has(orig)) continue;
      // 同じ位置に、記号でない 4 字以上のもとの文字がつづいて残っていないこと
      const a = Array.from(orig);
      const b = Array.from(now!);
      let same = 0;
      for (let i = 0; i < a.length; i += 1) {
        const keptWord = [...MASK_KEEP].some((w) => orig.includes(w));
        same = a[i] === b[i] && !isSymbol(a[i]) ? same + 1 : 0;
        if (!keptWord) expect(same, `${path}: ${orig}`).toBeLessThan(4);
      }
      if (path.includes('.byOrientation.') && path.includes('.kekka.')) turned += 1;
      checked += 1;
    }
    expect(checked).toBeGreaterThan(50);
    // 向きごとの図も見ている（持っている見本では）
    if (dummy.byOrientation?.portrait?.blocks?.kekka) expect(turned).toBeGreaterThan(30);
  });

  it('送る直前の確かめ: 本物に見立てた内容包で、マスクしたものは通り、もとの文は止まる', () => {
    const real = realLike(dummy);
    expect(validatePack(real).ok).toBe(true);
    const hidden = maskPack(real);
    expect(hidden).not.toBeNull();
    expect(carriesPackText(JSON.stringify(hidden), real)).toBe(false);
    expect(carriesPackText(JSON.stringify(real), real)).toBe(true);
  });
});

describe('maskPack: 場面の図（form: scene）', () => {
  const pack: ContentPack = {
    ...dummy,
    blocks: { ...dummy.blocks, kekka: sceneSample() },
    byOrientation: { portrait: { blocks: { kekka: sceneSample() } } },
  };
  const masked = maskPack(pack);

  it('検査に通り、形（form・tone・id・座標）はそのまま、文字の欄はぜんぶ入れかわる', () => {
    expect(masked).not.toBeNull();
    const after = new Map(strings(masked));
    const kept = /\.(kind|id|form|dir|place|by|tone|headTone|no)$/;
    let hidden = 0;
    for (const [path, orig] of strings(pack)) {
      if (!path.includes('.kekka.')) continue;
      const now = after.get(path);
      if (kept.test(path)) expect(now, path).toBe(orig);
      else if (!MASK_KEEP.has(orig)) {
        expect(now, path).not.toBe(orig);
        // 同じ位置に、もとの字が 1 つも残らない（記号と、呼び名の印は別）
        const a = Array.from(orig.replace(/\{[ABC]\}/g, ''));
        const b = Array.from(now!.replace(/\{[ABC]\}/g, ''));
        expect(b.length, path).toBe(a.length);
        a.forEach((c, i) => !isSymbol(c) && expect(b[i], path).not.toBe(c));
        hidden += 1;
      }
    }
    expect(hidden).toBeGreaterThan(50);
    const f = masked!.blocks.kekka as ReturnType<typeof sceneSample>;
    expect(f.size).toEqual(sceneSample().size);
    expect(f.kinds.map((k) => k.rect)).toEqual(sceneSample().kinds.map((k) => k.rect));
  });
});
