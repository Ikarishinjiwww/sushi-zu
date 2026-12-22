import { afterEach, describe, expect, it } from 'vitest';
import { createGuideLocal } from './local.ts';
import type { KeyValue } from './local.ts';

function memoryKV(): KeyValue & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

/** 読むのも書くのも例外を投げる置き場（プライベートブラウズ・サイトのデータを止めているとき） */
const broken: KeyValue = {
  getItem() {
    throw new Error('SecurityError');
  },
  setItem() {
    throw new Error('QuotaExceededError');
  },
};

describe('手元の印', () => {
  it('印を付けると signal が変わり、置き場に写る。読みこみ直しても残る', () => {
    const session = memoryKV();
    const local = memoryKV();
    const a = createGuideLocal('room1', { session, local });
    expect(a.titlesSeen.value).toEqual([]);
    a.markTitleSeen('ketsuron');
    a.markTitleSeen('ketsuron');
    a.markTitleSeen('katari');
    a.markThemePreviewed();
    a.markThemePreviewed();
    a.markDistanceUsed();
    a.markPartsOpened();
    a.markHintSeen('preview');
    expect(a.titlesSeen.value).toEqual(['ketsuron', 'katari']);
    expect(a.themePreviews.value).toBe(2);

    const b = createGuideLocal('room1', { session, local });
    expect(b.titlesSeen.value).toEqual(['ketsuron', 'katari']);
    expect(b.themePreviews.value).toBe(2);
    expect(b.distanceUsed.value).toBe(true);
    expect(b.partsOpened.value).toBe(true);
    expect(b.hintsSeen.value).toEqual(['preview']);
  });

  it('ヒントだけは localStorage（タブを閉じても出さない）、ほかは sessionStorage', () => {
    const session = memoryKV();
    const local = memoryKV();
    const a = createGuideLocal('room1', { session, local });
    a.markHintSeen('undo');
    a.markDistanceUsed();
    // 新しいタブ: sessionStorage は空、localStorage は同じ
    const b = createGuideLocal('room1', { session: memoryKV(), local });
    expect(b.hintsSeen.value).toEqual(['undo']);
    expect(b.distanceUsed.value).toBe(false);
  });

  it('ルームごとに分ける', () => {
    const session = memoryKV();
    const local = memoryKV();
    createGuideLocal('room1', { session, local }).markTitleSeen('toi');
    createGuideLocal('room1', { session, local }).markHintSeen('like');
    const other = createGuideLocal('room2', { session, local });
    expect(other.titlesSeen.value).toEqual([]);
    expect(other.hintsSeen.value).toEqual([]);
  });

  it('置き場が例外を投げても落ちない。このページの中では覚えている', () => {
    const a = createGuideLocal('room1', { session: broken, local: broken });
    expect(() => {
      a.markTitleSeen('toi');
      a.markThemePreviewed();
      a.markDistanceUsed();
      a.markHintSeen('lane');
    }).not.toThrow();
    expect(a.titlesSeen.value).toEqual(['toi']);
    expect(a.distanceUsed.value).toBe(true);
    expect(a.hintsSeen.value).toEqual(['lane']);
  });

  it('置き場が無くても動く', () => {
    const a = createGuideLocal('room1', { session: null, local: null });
    a.markThemePreviewed();
    expect(a.themePreviews.value).toBe(1);
  });

  it('こわれた・おかしなデータは無いものとして読む', () => {
    const session = memoryKV();
    const local = memoryKV();
    session.data.set('sushi-studio:guide:room1', '{こわれた');
    local.data.set('sushi-studio:guide:hints:room1', JSON.stringify(['ok', 3, '<script>', 'ok']));
    const a = createGuideLocal('room1', { session, local });
    expect(a.titlesSeen.value).toEqual([]);
    expect(a.themePreviews.value).toBe(0);
    expect(a.hintsSeen.value).toEqual(['ok']);
    session.data.set('sushi-studio:guide:room2', JSON.stringify({ titles: 'toi', themes: -5, distance: 'yes' }));
    const b = createGuideLocal('room2', { session, local });
    expect(b.titlesSeen.value).toEqual([]);
    expect(b.themePreviews.value).toBe(0);
    expect(b.distanceUsed.value).toBe(false);
  });

  it('おかしな id は印にしない', () => {
    const a = createGuideLocal('room1', { session: memoryKV(), local: memoryKV() });
    a.markTitleSeen('');
    a.markTitleSeen(42 as unknown as string);
    a.markHintSeen('a b');
    expect(a.titlesSeen.value).toEqual([]);
    expect(a.hintsSeen.value).toEqual([]);
  });

  describe('既定の置き場（globalThis）', () => {
    const g = globalThis as Record<string, unknown>;
    afterEach(() => {
      delete g.sessionStorage;
      delete g.localStorage;
    });

    it('アクセサが例外を投げるブラウザでも落ちない', () => {
      Object.defineProperty(g, 'sessionStorage', {
        configurable: true,
        get() {
          throw new Error('SecurityError');
        },
      });
      Object.defineProperty(g, 'localStorage', {
        configurable: true,
        get() {
          throw new Error('SecurityError');
        },
      });
      const a = createGuideLocal('room1');
      expect(() => a.markDistanceUsed()).not.toThrow();
      expect(a.distanceUsed.value).toBe(true);
    });

    it('ふつうのブラウザでは sessionStorage に写す', () => {
      const s = memoryKV();
      g.sessionStorage = s;
      g.localStorage = memoryKV();
      createGuideLocal('room1').markDistanceUsed();
      expect(JSON.parse(s.data.get('sushi-studio:guide:room1')!).distance).toBe(true);
    });
  });
});
