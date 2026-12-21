import { describe, expect, it } from 'vitest';
import type { DesignState, Sticker } from '../../contracts/design.ts';
import { assetsInUse, createPrintRunner, waitSettled, type PrintDeps } from './flow.ts';

const st = (id: string, assetId: string, z: number, layer: 'front' | 'back' = 'front'): Sticker => ({ id, assetId, anchor: 'page', x: 0, y: 0, w: 100, rot: 0, layer, z, by: 'u' });

describe('使っている絵', () => {
  it('場所 → 置いた絵（うしろから手前）の順。重ねない。知らない絵は外す', () => {
    const d = { slots: { group: 'g', 'participant:A': 'a' }, stickers: { k1: st('k1', 'x', 2), k2: st('k2', 'a', 1), k3: st('k3', 'y', 5, 'back'), k4: st('k4', 'gone', 1) } } as unknown as DesignState;
    expect(assetsInUse(d)).toEqual(['a', 'g', 'y', 'gone', 'x']);
    expect(assetsInUse(d, (id) => id !== 'gone')).toEqual(['a', 'g', 'y', 'x']);
  });
});

function fakeDeps(log: string[], fail?: 'gather' | 'mount' | 'settle' | 'print'): PrintDeps {
  const step = async (name: string) => {
    log.push(name);
    await Promise.resolve();
    if (fail === name) throw new Error(name);
  };
  return {
    async gather(ids, progress) {
      for (let i = 0; i < ids.length; i += 1) progress(i + 1, ids.length);
      await step('gather');
      return Object.fromEntries(ids.map((id) => [id, `data:${id}`]));
    },
    async mount() {
      await step('mount');
      return { el: {} as HTMLElement, unmount: () => log.push('unmount') };
    },
    settle: () => step('settle'),
    print: () => step('print'),
  };
}

describe('PDF にする順番', () => {
  it('集める → 組む → 落ちつく → 印刷 → 片づける', async () => {
    const log: string[] = [];
    const stages: string[] = [];
    const r = createPrintRunner();
    const res = await r.run(['a', 'b'], fakeDeps(log), (s, d, t) => stages.push(d !== undefined ? `${s}${d}/${t}` : s));
    expect(res).toBe('done');
    expect(log).toEqual(['gather', 'mount', 'settle', 'print', 'unmount']);
    expect(stages).toEqual(['gather0/2', 'gather1/2', 'gather2/2', 'mount', 'settle', 'print', 'cleanup']);
    expect(r.busy).toBe(false);
  });
  it('途中でこけても、片づけて、また押せる', async () => {
    for (const f of ['settle', 'print'] as const) {
      const log: string[] = [];
      const r = createPrintRunner();
      expect(await r.run(['a'], fakeDeps(log, f))).toBe('failed');
      expect(log.at(-1)).toBe('unmount');
      expect(r.busy).toBe(false);
    }
    const lm: string[] = [];
    const rm = createPrintRunner();
    expect(await rm.run(['a'], fakeDeps(lm, 'mount'))).toBe('failed');
    expect(lm).toEqual(['gather', 'mount']);
    expect(rm.busy).toBe(false);
    const log: string[] = [];
    const r = createPrintRunner();
    expect(await r.run(['a'], fakeDeps(log, 'gather'))).toBe('failed');
    expect(log).toEqual(['gather']);
  });
  it('準備中にもう一度押しても、何もしない', async () => {
    const log: string[] = [];
    const r = createPrintRunner();
    const p1 = r.run([], fakeDeps(log));
    const p2 = r.run([], fakeDeps(log));
    expect(p1).not.toBeNull();
    expect(p2).toBeNull();
    await p1;
    expect(log.filter((x) => x === 'print')).toHaveLength(1);
    expect(r.run([], fakeDeps(log))).not.toBeNull();
  });
  it('落ちつくのを待つ: 書体が読めて、しばらく知らせが来なければ', async () => {
    let t = 0;
    const seen: { fontsReady: boolean; at: number }[] = [
      { fontsReady: false, at: 0 },
      { fontsReady: true, at: 100 },
    ];
    let cur: { fontsReady: boolean; at: number } | null = null;
    const ok = await waitSettled(() => cur, {
      quietMs: 300,
      timeoutMs: 5000,
      now: () => t,
      wait: async (ms) => {
        t += ms;
        if (t >= 50 && t < 100) cur = seen[0]!;
        if (t >= 100 && cur !== seen[1]) cur = seen[1]!;
      },
    });
    expect(ok).toBe(true);
    expect(t).toBeGreaterThanOrEqual(400);
    let t2 = 0;
    expect(await waitSettled(() => ({ fontsReady: false, at: 0 }), { timeoutMs: 1000, now: () => t2, wait: async (ms) => void (t2 += ms) })).toBe(false);
  });
});

import { isChromium } from './flow.ts';
describe('PDF を作るブラウザ（Chrome・Edge でないときは先に言う）', () => {
  it('userAgentData の brands に Chromium があれば Chromium', () => {
    expect(isChromium({ userAgent: 'x', userAgentData: { brands: [{ brand: 'Chromium' }, { brand: 'Microsoft Edge' }] } })).toBe(true);
    expect(isChromium({ userAgent: 'Chrome/126', userAgentData: { brands: [{ brand: 'Not A Brand' }] } })).toBe(false);
  });
  it('brands が無ければ UA で見る', () => {
    expect(isChromium({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36' })).toBe(true);
    expect(isChromium({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0' })).toBe(true);
    expect(isChromium({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0' })).toBe(false);
    expect(isChromium({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15' })).toBe(false);
    expect(isChromium({ userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0 Mobile/15E148 Safari/604.1' })).toBe(false);
    // 見分け方は shared/browser.ts の 1 つにまとめた。分からないとき（navigator が無い）は、知らせない側（うるさくしない）
    expect(isChromium(null)).toBe(true);
  });
});
