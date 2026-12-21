/**
 * iPhone でカメラのあいだにページが開き直したとき、写真がなくなる。もどってきたら、そう言う印（sessionStorage）。
 */
import { describe, expect, it } from 'vitest';
import { CAMERA_FLAG_KEY, cameraLostOnReload, clearCameraOpen, markCameraOpen } from './logic.ts';

function kv() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
}

describe('カメラからもどったら、ページが開き直していた', () => {
  it('ページを開く前にカメラを開いて、写真が来ていなければ「開き直した」。1 回だけ言う', () => {
    const s = kv();
    markCameraOpen(1000, s);
    expect(cameraLostOnReload(2000, s)).toBe(true);
    expect(s.m.has(CAMERA_FLAG_KEY)).toBe(false);
    expect(cameraLostOnReload(2000, s)).toBe(false);
  });
  it('同じページのうちにカメラをやめただけなら言わない。写真が来たら印は外れる', () => {
    const s = kv();
    markCameraOpen(3000, s);
    expect(cameraLostOnReload(2000, s)).toBe(false);
    clearCameraOpen(s);
    expect(cameraLostOnReload(9000, s)).toBe(false);
  });
  it('保存場所がこけても、例外を出さない', () => {
    const bad = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); }, removeItem: () => { throw new Error('x'); } };
    expect(() => markCameraOpen(1, bad)).not.toThrow();
    expect(() => clearCameraOpen(bad)).not.toThrow();
    expect(cameraLostOnReload(5, bad)).toBe(false);
    expect(cameraLostOnReload(5, null)).toBe(false);
  });
});

import { SEND_SLOW_MS, sendState } from './logic.ts';
describe('送った絵が届いたか（「レーンにのった」は、ぜんぶ届いてから）', () => {
  it('書きこみが残っているあいだは おくっている。8 秒こえたら つながりが弱い。0 になったら のった', () => {
    expect(sendState(2, 1000, 1500, false)).toBe('sending');
    expect(sendState(1, 1000, 1000 + SEND_SLOW_MS, false)).toBe('slow');
    expect(sendState(0, 1000, 1200, false)).toBe('arrived');
  });
  it('一度届いたら、あとで別の書きこみが残っても「のった」のまま', () => {
    expect(sendState(3, 1000, 2000, true)).toBe('arrived');
  });
});

import { doneTitle } from './logic.ts';
describe('できあがりの画面の題', () => {
  it('届くまでは「できた」と言わない', () => {
    expect(doneTitle('sending')).toBe('おくっている');
    expect(doneTitle('slow')).toBe('おくっている');
    expect(doneTitle(null)).toBe('おくっている');
    expect(doneTitle('arrived')).toBe('できた');
  });
});
