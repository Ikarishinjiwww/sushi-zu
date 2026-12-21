// @vitest-environment happy-dom
/**
 * 読む文字の下限（minBodyMm・minTextMm）。結合で見つかったこと: 対（pair）の a（わざと小さい脇の声）まで数えて、
 * しあげのチェック「本文が 9mm 以上」が落ちていた。直しの波で見つかったこと: 図のカードの中の字（カードにおさめる倍率で
 * 34px より小さくなる）まで本文として数えていて、何もさわらないデザインでも「!」が出ていた。いまは 2 つに分けて数える。
 */
import { describe, expect, it } from 'vitest';
import { measure } from './measure.ts';

const PX_MM = 0.2646;

function build(html: string): HTMLElement {
  const root = document.createElement('div');
  root.className = 'poster';
  root.innerHTML = html;
  document.body.appendChild(root);
  return root;
}

describe('読む文字の下限（minBodyMm = 本文の組、minTextMm = 読む文字ぜんぶ）', () => {
  it('対の a は、どちらにも数えない（b と本文は数える）', () => {
    const root = build(`
      <section data-block="matome">
        <p data-minbody="body" style="font-size:40px">本文</p>
        <div class="p-pair" data-part="body">
          <p class="p-pair-a" data-minbody="body" style="font-size:32px">脇の声</p>
          <p class="p-pair-b" data-minbody="body" style="font-size:40px">主の声</p>
        </div>
      </section>`);
    const m = measure(root, 3179).metrics;
    expect(m.minBodyMm).toBeCloseTo(40 * PX_MM, 1);
    expect(m.minTextMm).toBeCloseTo(40 * PX_MM, 1);
    root.remove();
  });

  it('本文がもっと小さければ、それを数える', () => {
    const root = build(`<section data-block="matome"><p data-minbody="body" style="font-size:30px">本文</p></section>`);
    expect(measure(root, 3179).metrics.minBodyMm).toBeCloseTo(30 * PX_MM, 1);
    root.remove();
  });

  it('行のならび（small）は minTextMm にだけ入り、本文の下限（minBodyMm）は下げない', () => {
    const root = build(`
      <section data-block="toi">
        <p data-minbody="body" style="font-size:40px">本文</p>
        <div class="p-lines" data-minbody="small" style="font-size:31px">行</div>
      </section>`);
    const m = measure(root, 3179).metrics;
    expect(m.minBodyMm).toBeCloseTo(40 * PX_MM, 1);
    expect(m.minTextMm).toBeCloseTo(31 * PX_MM, 1);
    expect(m.minTextAt).toBe('block');
    root.remove();
  });

  it('図の中の字は、図の倍率を掛けて数え、どこにあったかを言う', () => {
    const root = build(`
      <section data-block="toi"><p data-minbody="body" style="font-size:40px">本文</p></section>
      <section data-block="kekka">
        <div class="p-fig" data-figscale="0.9">
          <div data-card="c1"><div class="p-things" data-minbody="small" style="font-size:34px">図の中</div></div>
        </div>
      </section>`);
    const m = measure(root, 3179).metrics;
    expect(m.minTextMm).toBeCloseTo(34 * 0.9 * PX_MM, 1);
    expect(m.minTextAt).toBe('figure');
    expect(m.minBodyMm).toBeCloseTo(40 * PX_MM, 1);
    root.remove();
  });

  it('1 行におさめるために縮んだ行（data-fit="shrunk"）は、その縮んだ大きさで数える', () => {
    const root = build(`
      <section data-block="houhou">
        <div class="p-rows" data-minbody="body" data-fg="" style="font-size:40px">
          <span class="p-key">A</span>
          <span class="p-fl" data-fit="shrunk" style="font-size:30px"><span class="p-fi">長い行</span></span>
        </div>
      </section>`);
    const m = measure(root, 3179).metrics;
    expect(m.minBodyMm).toBeCloseTo(30 * PX_MM, 1);
    expect(m.minTextMm).toBeCloseTo(30 * PX_MM, 1);
    root.remove();
  });

  it('引用文献・謝辞は数えない。何も無ければ 0', () => {
    const root = build(`
      <section data-block="refs"><p data-minbody="body" style="font-size:20px">文献</p></section>
      <section data-block="shaji"><p data-minbody="small" style="font-size:20px">謝辞</p></section>`);
    const m = measure(root, 3179).metrics;
    expect(m.minBodyMm).toBe(0);
    expect(m.minTextMm).toBe(0);
    root.remove();
  });
});

import { layoutShape } from './Poster.tsx';
describe('ならべ方の形（境目を引いている途中で fit を省くかどうかの見分け）', () => {
  it('はば（weights）だけがちがえば同じ形、ならびの順がちがえば別の形', () => {
    const a = { id: 'root', dir: 'col', children: [{ block: 'title' }, { id: 'main', dir: 'row', weights: [880, 2380, 880], children: [{ block: 'toi' }, { block: 'kekka' }, { block: 'kousatsu' }] }] };
    const b = JSON.parse(JSON.stringify(a));
    b.children[1].weights = [900, 2360, 880];
    const c = JSON.parse(JSON.stringify(a));
    c.children[1].children.reverse();
    expect(JSON.stringify(layoutShape(a))).toBe(JSON.stringify(layoutShape(b)));
    expect(JSON.stringify(layoutShape(a))).not.toBe(JSON.stringify(layoutShape(c)));
  });
});
