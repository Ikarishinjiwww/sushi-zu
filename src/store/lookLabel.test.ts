import { describe, expect, it } from 'vitest';
import { lookComboLabel, lookHistoryKind, lookHistoryKinds, lookHistoryLabel } from './lookLabel.ts';
import type { LookWhat } from './lookLabel.ts';

describe('lookHistoryLabel ↔ lookHistoryKind', () => {
  it('作った文を読むと、同じ種類にもどる（名前にかぎかっこや長い名前があっても）', () => {
    const names = ['ミント', 'いちご', '明朝', 'すしの「ことば」', 'とても長い名前のスタイルですしのことばすしのことば', '', '  '];
    for (const what of ['style', 'color', 'font'] as LookWhat[]) {
      for (const n of names) {
        const label = lookHistoryLabel(what, n, 'プレーン');
        expect(lookHistoryKind(label)).toBe(what);
      }
    }
  });

  it('文の形は、画面に出している言い方のまま', () => {
    expect(lookHistoryLabel('color', 'いちご')).toBe('色を「いちご」に変更');
    expect(lookHistoryLabel('font', '明朝')).toBe('フォントを「明朝」に変更');
    expect(lookHistoryLabel('style', 'ミント')).toBe('スタイルを「ミント」に変更');
    expect(lookHistoryLabel(undefined, 'ミント')).toBe('スタイルを「ミント」に変更');
    expect(lookHistoryLabel('style', '', 'プレーン')).toBe('スタイルを「プレーン」に変更');
  });

  it('部分だけ変えた言い方は、そのまま。種類は null（部分の調整）', () => {
    expect(lookHistoryLabel('style', '見出しの色を変更')).toBe('見出しの色を変更');
    expect(lookHistoryLabel('style', '本文のフォントと文字サイズを変更')).toBe('本文のフォントと文字サイズを変更');
    expect(lookHistoryKind('見出しの色を変更')).toBeNull();
    expect(lookHistoryLabel('style', 'ブロックの枠の色と形を変更')).toBe('ブロックの枠の色と形を変更');
    expect(lookHistoryLabel('style', 'プレーン＋')).toBe('スタイルを「プレーン＋」に変更');
  });

  it('部分ごとの調整・ほかの履歴・古い言い方', () => {
    expect(lookHistoryKind('タイトルの色を変更')).toBeNull();
    expect(lookHistoryKind('レイアウトを「横」に変更')).toBeNull();
    expect(lookHistoryKind('ふんいきを「ミント」に変更')).toBe('style');
    expect(lookHistoryKind(undefined)).toBeNull();
    expect(lookHistoryKind(3)).toBeNull();
  });
});

describe('スタイル・色・フォントの反映は、続けても 1 回ずつ元に戻せる', () => {
  it('10 秒以内に スタイル → 色 → フォント と反映しても、履歴は 3 件、元に戻すで 1 つずつ戻る', async () => {
    const { party } = await import('./testkit.ts');
    const { THEMES } = await import('../presets/themes.ts');
    const p = await party(1);
    const [h, g] = p.all;
    const t0 = JSON.stringify(g.design.value.theme);
    const a = THEMES.find((t) => t.id === 'mint')!;
    h.applyLook({ theme: a }, a.name, 'style');
    await p.settle();
    const t1 = JSON.stringify(g.design.value.theme);
    h.applyLook({ theme: { ...a, palette: { ...a.palette, accent: '#e8336f' } } }, 'いちご', 'color');
    await p.settle();
    const t2 = JSON.stringify(g.design.value.theme);
    h.applyLook({ theme: { ...a, palette: { ...a.palette, accent: '#e8336f' }, fonts: { ...a.fonts, title: 'noto-serif' } } }, '明朝', 'font');
    await p.settle();
    expect(h.history.value.slice(0, 3).map((x) => lookHistoryKind(x.label))).toEqual(['font', 'color', 'style']);
    for (const want of [t2, t1, t0]) {
      expect(h.undo()).toBe(true);
      await p.settle();
      expect(JSON.stringify(g.design.value.theme)).toBe(want);
    }
    for (const s of p.all) expect(s.lastError.value).toBeNull();
    p.destroy();
  });
});

describe('重ねて 1 回で反映したときの説明（lookComboLabel）', () => {
  it('替えたもの全部の名前を、スタイル・色・フォントの順で言う', () => {
    const label = lookComboLabel([
      { what: 'font', name: 'スタンダード' },
      { what: 'style', name: 'ゆうやけ' },
      { what: 'color', name: 'ミント色' },
    ]);
    expect(label).toBe('スタイル・色・フォントを変更（ゆうやけ／ミント色／スタンダード）');
    expect(lookComboLabel([{ what: 'color', name: 'ミント色' }, { what: 'font', name: '明朝' }])).toBe('色・フォントを変更（ミント色／明朝）');
  });

  it('1 つだけなら、ふつうの文と同じ', () => {
    expect(lookComboLabel([{ what: 'font', name: '明朝' }])).toBe(lookHistoryLabel('font', '明朝'));
  });

  it('店に名前として渡しても、文はそのまま（lookHistoryLabel が通す）。読むと全部の種類にもどる', () => {
    const label = lookComboLabel([{ what: 'style', name: 'ゆうやけ' }, { what: 'color', name: 'ミント色' }, { what: 'font', name: 'スタンダード' }]);
    expect(lookHistoryLabel('font', label)).toBe(label);
    expect(lookHistoryKinds(label)).toEqual(['style', 'color', 'font']);
    expect(lookHistoryKind(label)).toBe('style');
    const cf = lookComboLabel([{ what: 'color', name: 'いちご' }, { what: 'font', name: '明朝' }]);
    expect(lookHistoryKinds(cf)).toEqual(['color', 'font']);
    expect(lookHistoryKind(cf)).toBe('color');
    expect(lookHistoryKinds('フォントを「明朝」に変更')).toEqual(['font']);
    expect(lookHistoryKinds('タイトルの色を変更')).toEqual([]);
  });

  it('店で反映すると、履歴の説明は重ねた全部の名前になる', async () => {
    const { party } = await import('./testkit.ts');
    const { THEMES } = await import('../presets/themes.ts');
    const p = await party(1);
    const [h] = p.all;
    const a = THEMES.find((t) => t.id === 'mint')!;
    const label = lookComboLabel([{ what: 'style', name: 'ゆうやけ' }, { what: 'font', name: 'スタンダード' }]);
    h.applyLook({ theme: a }, label, 'font');
    await p.settle();
    expect(h.history.value[0].label).toBe('スタイル・フォントを変更（ゆうやけ／スタンダード）');
  });
});
