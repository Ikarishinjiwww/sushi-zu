import { afterEach, describe, expect, it, vi } from 'vitest';

function fakeStorage(fail = false): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => {
      if (fail) throw new Error('blocked');
      return m.get(k) ?? null;
    },
    setItem: (k: string, v: string) => {
      if (fail) throw new Error('blocked');
      m.set(k, v);
    },
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    get length() {
      return m.size;
    },
  } as Storage;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('identity', () => {
  it('uid is stable in localStorage and well-formed', async () => {
    vi.stubGlobal('localStorage', fakeStorage());
    const { getUid } = await import('./identity.ts');
    const a = getUid();
    expect(a).toMatch(/^[a-z][a-z0-9]{15}$/);
    expect(getUid()).toBe(a);
    vi.resetModules();
    const again = await import('./identity.ts');
    expect(again.getUid()).toBe(a); // 読みこみ直しても同じ
  });

  it('a garbage stored uid is replaced', async () => {
    const s = fakeStorage();
    s.setItem('sushi-studio:uid', '../../etc');
    vi.stubGlobal('localStorage', s);
    const { getUid } = await import('./identity.ts');
    expect(getUid()).toMatch(/^[a-z][a-z0-9]{15}$/);
  });

  it('falls back to memory when storage throws', async () => {
    vi.stubGlobal('localStorage', fakeStorage(true));
    const { getUid, loadProfile, saveProfile } = await import('./identity.ts');
    const a = getUid();
    expect(getUid()).toBe(a);
    saveProfile({ name: 'まぐろ好き', avatar: 'maguro', device: 'pc' });
    expect(loadProfile()).toEqual({ name: 'まぐろ好き', avatar: 'maguro', device: 'pc' });
  });

  it('profile is validated on load', async () => {
    const s = fakeStorage();
    vi.stubGlobal('localStorage', s);
    const { loadProfile, saveProfile } = await import('./identity.ts');
    expect(loadProfile()).toBeNull();
    s.setItem('sushi-studio:profile', '{bad');
    expect(loadProfile()).toBeNull();
    s.setItem('sushi-studio:profile', JSON.stringify({ name: 'x', avatar: 'pizza' }));
    expect(loadProfile()).toBeNull();
    saveProfile({ name: '  ながいながいながい名前  ', avatar: 'ebi', device: 'phone' });
    expect(loadProfile()).toEqual({ name: 'ながいながいなが', avatar: 'ebi', device: 'phone' });
  });
});
