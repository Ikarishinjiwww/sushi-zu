import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ContentPack } from '../../contracts/content.ts';
import { validatePack } from '../../content/index.ts';
import { editedPackFile, editedPackName, editedPackText } from './textFile.ts';

const pack = JSON.parse(readFileSync('public/packs/dummy.json', 'utf8')) as ContentPack;
const now = new Date(2026, 11, 23, 9, 5);

describe('直した文章のファイル', () => {
  it('名前の後ろに、直した版と日時を付ける。二重に付けず、上限をこえない', () => {
    expect(editedPackName('見本', now)).toBe('見本（道具で直した版 12/23 9:05）'.replace(' 9:', ' 09:'));
    expect(editedPackName(editedPackName('見本', new Date(2026, 11, 22, 1, 1)), now)).toBe(editedPackName('見本', now));
    expect([...editedPackName('あ'.repeat(60), now)].length).toBeLessThanOrEqual(60);
    expect(editedPackFile(now)).toBe('直した文章-1223-0905.json');
  });
  it('もう一度読み込める形で出す。だめな形なら null（中身は出さない）', () => {
    expect(validatePack(JSON.parse(editedPackText(pack, now)!)).ok).toBe(true);
    expect(editedPackText({ ...pack, blocks: 'x' } as never, now)).toBe(null);
  });
});
