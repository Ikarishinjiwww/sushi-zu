import { describe, expect, it } from 'vitest';
import type { TextField } from '../../contracts/edits.ts';
import { didText } from '../room/events.ts';
import { groupFields } from './figure.ts';
import { markHint, oneLine, problemOf, rowsRange, tidy } from './open.ts';

const f = (path: string, label = '', original: string | string[] = 'x'): TextField => ({ path, label, value: original, original, edited: false, maxChars: 10, maxLines: 8, voice: false, voiceLines: [] });

describe('文を直す', () => {
  it('行を足せるのは、数が形と結びついていない欄だけ', () => {
    expect(rowsRange('title/toi/h1')).toEqual({ min: 1, max: 2 });
    expect(rowsRange('title/jibun/lead')).toEqual({ min: 0, max: 3 });
    expect(rowsRange('dokomade/items/0/lines')).toEqual({ min: 1, max: 8 });
    expect(rowsRange('chuumoku/items/0/cols/1/lines')).toEqual({ min: 1, max: 8 });
    expect(rowsRange('anata/items/0/labels')).toBeNull();
    expect(rowsRange('kekka/cards/K4/name')).toBeNull();
  });
  it('足した空の行は落とす。改行は入らない', () => {
    expect(tidy('title/toi/h1', ['a', ''])).toEqual(['a']);
    expect(tidy('anata/items/0/labels', ['a', ''])).toEqual(['a', '']);
    expect(oneLine('a\n b\r\nc')).toBe('abc');
  });
  it('空・長すぎは保存できない。サブタイトルと横の文は空でよい', () => {
    expect(problemOf(f('toi/items/0/text'), ' ')).toBe('文を入力してください');
    expect(problemOf(f('toi/items/0/text'), 'あ'.repeat(11))).toBe('10文字以内で入力してください');
    expect(problemOf(f('title/toi/h1', '', ['x']), [''])).toBe('文を入力してください');
    expect(problemOf(f('title/toi/sub'), '')).toBeNull();
    expect(problemOf(f('title/toi/lead', '', ['x']), [])).toBeNull();
  });
  it('書き方の説明は、使われている欄だけ', () => {
    expect(markHint('ふつうの文')).toBeNull();
    expect(markHint('**強く** {Aさん}')).toContain('太字');
    expect(markHint('{B}')).toContain('呼び名');
  });
  it('図の欄は、カードごとにまとめる', () => {
    const g = groupFields([f('kekka/heading', '見出し'), f('kekka/cards/K1/name', 'カード 1 の名前'), f('kekka/cards/K1/things', 'カード 1 の具体例'), f('kekka/caption', '図の説明')]);
    expect(g.map((x) => [x.title, x.fields.map((y) => y.label)])).toEqual([
      [null, ['見出し', '図の説明']],
      ['カード 1', ['名前', '具体例']],
    ]);
  });
  it('お知らせの文', () => {
    expect(didText('「問い」の文を変更')).toBe('「問い」の文を変更しました');
    expect(didText('「問い」の文をもとに戻す')).toBe('「問い」の文をもとに戻しました');
  });
});
