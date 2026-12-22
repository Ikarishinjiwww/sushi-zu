// @vitest-environment happy-dom
/** 収まりの札（FitMeter）の 2 行目。使う側が下で正直に言いなおすときは、空の文字で 2 行目を出さない（CSS の形の決め打ちをやめた） */
import { render } from 'preact';
import { describe, expect, it } from 'vitest';
import { FitMeter } from './stage.tsx';

function draw(el: preact.ComponentChild): HTMLElement {
  const box = document.createElement('div');
  render(el, box);
  return box;
}

describe('FitMeter sub', () => {
  it('without sub: the standard second line for each state', () => {
    expect(draw(<FitMeter overflowCm={3} />).textContent).toContain('下のボタンで用紙に収められます');
    expect(draw(<FitMeter overflowCm={0} />).textContent).toContain('このまま印刷できます');
    expect(draw(<FitMeter overflowCm={-4} />).textContent).toContain('あと4.0cm余裕があります');
  });
  it('sub replaces the second line; an empty sub removes it', () => {
    const a = draw(<FitMeter overflowCm={3} sub="目もりを端まで使っても、あと1.0cm入りきりません" />);
    expect(a.textContent).toContain('あと1.0cm入りきりません');
    expect(a.textContent).not.toContain('下のボタン');
    const b = draw(<FitMeter overflowCm={3} sub="" />);
    expect(b.textContent).not.toContain('下のボタン');
    expect(b.textContent).toContain('はみ出しています');
    expect(b.querySelectorAll('[data-testid=fit-meter] > span').length).toBe(1);
  });
});
