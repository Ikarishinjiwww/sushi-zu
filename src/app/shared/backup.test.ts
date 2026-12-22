/**
 * この端末の控え: 部屋ごとに 2 世代・14 日より古いものを消す・こわれた控えで落ちない。
 */
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import type { ProjectFile } from '../../contracts/store.ts';
import { defaultDesign } from '../../store/index.ts';
import { openKV } from '../../store/idb.ts';
import { BACKUP_MAX_AGE_MS, openBackupBox, looksLikeProject } from './backup.ts';
import { asImportable } from './ProjectControls.tsx';
import { openedText, projectBlob, readProjectFile } from './project.ts';

let n = 0;
const fresh = () => {
  n += 1;
  const kv = openKV(`backup-test-${n}`)!;
  return { kv, box: openBackupBox(kv)! };
};
const file = (assets = 0): ProjectFile => ({
  v: 1,
  app: 'sushi-studio',
  kind: 'project',
  at: 1,
  design: defaultDesign(),
  artStyle: null,
  assets: Array.from({ length: assets }, (_, i) => ({
    meta: { id: `a${i}`, kind: 'drawing', label: 'すし', by: 'u', at: 1, w: 10, h: 10, thumb: 'data:image/png;base64,AA==', mock: false },
    screen: null,
    orig: null,
  })),
});

describe('この端末の控え', () => {
  it('部屋ごとに 2 世代だけのこす（新しい順）', async () => {
    const { box } = fresh();
    await box.save('roomaaaaaaaaaaaaaaaa', file(1), 1000);
    await box.save('roomaaaaaaaaaaaaaaaa', file(2), 2000);
    await box.save('roombbbbbbbbbbbbbbbb', file(5), 2500);
    await box.save('roomaaaaaaaaaaaaaaaa', file(3), 3000);
    const a = await box.list('roomaaaaaaaaaaaaaaaa');
    expect(a.map((x) => [x.at, x.assets])).toEqual([
      [3000, 3],
      [2000, 2],
    ]);
    expect(await box.load('roomaaaaaaaaaaaaaaaa', 1000)).toBeNull();
    expect((await box.load('roomaaaaaaaaaaaaaaaa', 3000))?.assets.length).toBe(3);
    expect((await box.list('roombbbbbbbbbbbbbbbb')).length).toBe(1);
  });

  it('14 日より古い控えは消す', async () => {
    const { box } = fresh();
    const now = 100 * 24 * 3600 * 1000;
    await box.save('roomaaaaaaaaaaaaaaaa', file(1), now - BACKUP_MAX_AGE_MS - 1);
    await box.save('roombbbbbbbbbbbbbbbb', file(1), now - 1000);
    expect(await box.prune(now)).toBe(1);
    expect(await box.list('roomaaaaaaaaaaaaaaaa')).toEqual([]);
    expect((await box.list('roombbbbbbbbbbbbbbbb')).length).toBe(1);
  });

  it('こわれた目次・こわれた控えでも落ちない', async () => {
    const { kv, box } = fresh();
    await kv.set('index', 'こわれた');
    expect(await box.list('roomaaaaaaaaaaaaaaaa')).toEqual([]);
    await kv.set('index', [{ roomId: 'roomaaaaaaaaaaaaaaaa', at: 5 }, null, { roomId: 3 }]);
    expect((await box.list('roomaaaaaaaaaaaaaaaa')).map((x) => x.at)).toEqual([5]);
    await kv.set('b:roomaaaaaaaaaaaaaaaa:5', { app: 'ほか' });
    expect(await box.load('roomaaaaaaaaaaaaaaaa', 5)).toBeNull();
    // 目次がこわれていても、次の控えはとれる
    expect(await box.save('roomaaaaaaaaaaaaaaaa', file(0), 10)).not.toBeNull();
    expect(looksLikeProject(file(0))).toBe(true);
    expect(looksLikeProject(null)).toBe(false);
  });
});

describe('作品のファイル', () => {
  it('切れはしの Blob は、1 つの JSON として読める', async () => {
    for (const k of [0, 1, 3]) {
      const f = file(k);
      const back = JSON.parse(await projectBlob(f).text());
      expect(back).toEqual(f);
    }
  });
  it('読めないファイルは、理由を返す。いちばん古い形（デザインだけ）は包んで渡す', async () => {
    expect((await readProjectFile(new Blob(['{こわれた']))).ok).toBe(false);
    expect((await readProjectFile(new Blob(['42']))).ok).toBe(false);
    const d = defaultDesign();
    expect(asImportable(d)).toEqual({ v: 1, app: 'sushi-studio', at: 0, design: d });
    const f = file(0);
    expect(asImportable(f)).toBe(f);
    expect(openedText({ assets: 12, skipped: 0 })).toBe('イラスト12個を含めて読み込みました');
    expect(openedText({ assets: 2, skipped: 1 })).toContain('読み込めなかったイラストが1個');
  });
});
