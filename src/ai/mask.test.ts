import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ContentPack } from '../contracts/content.ts';
import { validatePack } from '../content/validate.ts';
import { MASK_KEEP, maskPack } from './mask.ts';

const dummy = JSON.parse(readFileSync(new URL('../../public/packs/dummy.json', import.meta.url), 'utf8')) as ContentPack;

/** 文字の欄を、道すじつきで集める */
function strings(v: unknown, path = '', out: [string, string][] = []): [string, string][] {
  if (typeof v === 'string') out.push([path, v]);
  else if (Array.isArray(v)) v.forEach((x, i) => strings(x, `${path}[${i}]`, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) strings(x, `${path}.${k}`, out);
  return out;
}

const STRUCT = /\.(kind|id|t|place|by|from|to|line|emphasis|align|dir|v|no|block)$/;
const isSymbol = (c: string) => !/[\p{L}\p{N}]/u.test(c);

describe('maskPack', () => {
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
    for (const [path, orig] of before) {
      if (path === '.name' || path.startsWith('.participants')) continue;
      const now = after.get(path);
      expect(now, path).toBeDefined();
      expect(Array.from(now!).length, path).toBe(Array.from(orig).length);
      for (const mark of orig.match(/\{[ABC](?:さん)?\}|\*\*/g) ?? []) expect(now, path).toContain(mark);
      if (STRUCT.test(path) && /^[A-Za-z0-9_:#.-]{1,40}$/.test(orig)) continue;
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
      checked += 1;
    }
    expect(checked).toBeGreaterThan(50);
  });
});
