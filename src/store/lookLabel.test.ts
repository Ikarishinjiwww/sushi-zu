import { describe, expect, it } from 'vitest';
import { lookHistoryKind, lookHistoryLabel } from './lookLabel.ts';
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
