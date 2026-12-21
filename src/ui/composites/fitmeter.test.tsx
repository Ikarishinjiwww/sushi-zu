// @vitest-environment happy-dom
/** おさまりの札（FitMeter）の 2 行目。使う側が下で正直に言いなおすときは、空の文字で 2 行目を出さない（CSS の形の決め打ちをやめた） */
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
    expect(draw(<FitMeter overflowCm={3} />).textContent).toContain('下の一手で、紙の中にもどせる');
    expect(draw(<FitMeter overflowCm={0} />).textContent).toContain('このまま印刷できる');
    expect(draw(<FitMeter overflowCm={-4} />).textContent).toContain('あと 4.0 cm 余っている');
  });
  it('sub replaces the second line; an empty sub removes it', () => {
    const a = draw(<FitMeter overflowCm={3} sub="目もりを端まで使っても、あと 1.0cm 入りきらない" />);
    expect(a.textContent).toContain('あと 1.0cm 入りきらない');
    expect(a.textContent).not.toContain('下の一手');
    const b = draw(<FitMeter overflowCm={3} sub="" />);
    expect(b.textContent).not.toContain('下の一手');
    expect(b.textContent).toContain('はみ出している');
    expect(b.querySelectorAll('[data-testid=fit-meter] > span').length).toBe(1);
  });
});
