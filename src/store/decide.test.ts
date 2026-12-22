/**
 * 「決定」（meta.decided）・ステップの始まりの時刻（meta.missionAt）・applyLook の 3 つ目の引数（色だけ・フォントだけ）。
 * 案内（src/app/guide）の「決まった」「このステップになってから」と、履歴の説明が、これに頼っている。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { THEMES } from '../presets/themes.ts';
import { party } from './testkit.ts';
import type { Party } from './testkit.ts';

let parties: Party[] = [];
async function room(guests = 1): Promise<Party> {
  const p = await party(guests);
  parties.push(p);
  return p;
}
afterEach(() => {
  for (const p of parties) {
    for (const s of p.all) expect(s.lastError.value, `lastError of ${s.uid}`).toBeNull();
    p.destroy();
  }
  parties = [];
});

describe('decide（ホストの「決定」）', () => {
  it('ホストが決めると、全員の meta.decided に届く。デザインは変えない', async () => {
    const p = await room(1);
    const [h, g] = p.all;
    const before = JSON.stringify(g.design.value);
    h.decide('title', 'katari');
    h.decide('orientation', 'portrait');
    await p.settle();
    expect(g.meta.value?.decided).toEqual({ title: 'katari', orientation: 'portrait' });
    expect(JSON.stringify(g.design.value)).toBe(before);
  });

  it('メンバーは決められない', async () => {
    const p = await room(1);
    const [h, g] = p.all;
    g.decide('title', 'toi');
    await p.settle();
    expect(h.meta.value?.decided).toBeUndefined();
  });

  it('知らない値・知らない話題は書かない', async () => {
    const p = await room(1);
    const [h, g] = p.all;
    h.decide('title', 'nope' as never);
    h.decide('orientation', 'square' as never);
    h.decide('color' as never, 'red' as never);
    await p.settle();
    expect(g.meta.value?.decided).toBeUndefined();
  });

  it('決め直すと新しい値。null で取り消すと、その話題だけ消える', async () => {
    const p = await room(1);
    const [h, g] = p.all;
    h.decide('title', 'toi');
    h.decide('orientation', 'landscape');
    await p.settle();
    h.decide('title', 'ketsuron');
    await p.settle();
    expect(g.meta.value?.decided).toEqual({ title: 'ketsuron', orientation: 'landscape' });
    h.decide('title', null);
    await p.settle();
    expect(g.meta.value?.decided).toEqual({ orientation: 'landscape' });
    h.decide('orientation', null);
    await p.settle();
    expect(g.meta.value?.decided).toBeUndefined();
  });

  it('ホストを引きついだあとも、前のホストの決定が読める', async () => {
    const p = await room(1);
    const [h, g] = p.all;
    h.decide('title', 'katari');
    await p.settle();
    expect(g.meta.value?.decided?.title).toBe('katari');
    // 決定はホストの uid に結びついていない（meta の値そのもの）
    expect(Object.keys(g.meta.value?.decided ?? {})).toEqual(['title']);
  });
});

describe('missionAt（いまのステップが始まった時刻）', () => {
  it('ステップが変わったときだけ書かれる。同じステップでタイマーをかけ直しても動かない', async () => {
    const p = await room(1);
    const [h, g] = p.all;
    const t0 = Date.now();
    await h.setMission('daimoku');
    await p.settle();
    const at1 = g.meta.value?.missionAt ?? 0;
    expect(at1).toBeGreaterThanOrEqual(t0 - 1000);
    expect(at1).toBeLessThanOrEqual(Date.now() + 1000);
    await new Promise((r) => setTimeout(r, 15));
    await h.setMission('daimoku', 2);
    await p.settle();
    expect(g.meta.value?.missionAt).toBe(at1);
    await new Promise((r) => setTimeout(r, 15));
    await h.setMission('narabe');
    await p.settle();
    expect(g.meta.value?.missionAt ?? 0).toBeGreaterThan(at1);
  });

  it('メンバーは書けない', async () => {
    const p = await room(1);
    const [h, g] = p.all;
    await g.setMission('funiki');
    await p.settle();
    expect(h.meta.value?.mission).toBe('lobby');
    expect(h.meta.value?.missionAt).toBeUndefined();
  });

  it('「ステップの終わり」の自動保存は、missionAt より前に書かれる（案内が始まりの印に使う）', async () => {
    const p = await room(1);
    const [h, g] = p.all;
    await h.setMission('daimoku');
    await p.settle();
    await h.setMission('narabe');
    await p.settle();
    const mark = g.snapshots.value.find((s) => s.auto && s.name === '「タイトル」の終わり');
    expect(mark).toBeTruthy();
    expect(mark!.at).toBeLessThanOrEqual(g.meta.value!.missionAt!);
  });
});

describe('applyLook の 3 つ目の引数（何を替えたか）', () => {
  const theme = THEMES[1]!;
  const cases: [string | undefined, string][] = [
    [undefined, `スタイルを「ミント」に変更`],
    ['style', `スタイルを「ミント」に変更`],
    ['color', `色を「ミント」に変更`],
    ['font', `フォントを「ミント」に変更`],
    ['x', `スタイルを「ミント」に変更`],
  ];
  for (const [what, label] of cases) {
    it(`what=${String(what)} → 「${label}」。履歴は 1 件、元に戻すと前のテーマと文字サイズ`, async () => {
      const p = await room(1);
      const [h, g] = p.all;
      const before = JSON.stringify({ theme: g.design.value.theme, type: g.design.value.type });
      const n0 = g.history.value.length;
      g.applyLook({ theme, typeScale: 0.9 }, 'ミント', what as never);
      await p.settle();
      expect(h.history.value.length).toBe(n0 + 1);
      expect(h.history.value[0]).toMatchObject({ kind: 'theme', label });
      expect(h.design.value.type.scale).toBe(0.9);
      expect(g.undo()).toBe(true);
      await p.settle();
      expect(JSON.stringify({ theme: h.design.value.theme, type: h.design.value.type })).toBe(before);
    });
  }
});

describe('決めたあとの守り（決定の前から開いていたプレビューの「全員に反映」で、決定がこわれない）', () => {
  it('タイトルを決めたあとは、ホストでない人の setTitleVariant は書かない。ホストは替えられる', async () => {
    const { party } = await import('./testkit.ts');
    const p = await party(1);
    const [h, g] = p.all;
    h.setTitleVariant('toi');
    await p.settle();
    h.decide('title', 'toi');
    await p.settle();
    g.setTitleVariant('katari');
    await p.settle();
    for (const s of p.all) expect(s.design.value.titleVariant).toBe('toi');
    h.setTitleVariant('ketsuron');
    await p.settle();
    expect(g.design.value.titleVariant).toBe('ketsuron');
    // 決定を外せば、だれでも
    h.decide('title', null);
    await p.settle();
    g.setTitleVariant('katari');
    await p.settle();
    expect(h.design.value.titleVariant).toBe('katari');
    for (const s of p.all) expect(s.lastError.value).toBeNull();
    p.destroy();
  });

  it('向きを決めたあとは、ホストでない人の applyPreset で向きが変わるものは書かない。同じ向きのならべ方はだれでも', async () => {
    const { party } = await import('./testkit.ts');
    const { LAYOUT_PRESETS } = await import('../presets/layouts.ts');
    const LAND = LAYOUT_PRESETS.find((x) => x.orientation === 'landscape')!;
    const PORT = LAYOUT_PRESETS.find((x) => x.orientation === 'portrait')!;
    const p = await party(1);
    const [h, g] = p.all;
    h.applyPreset(LAND);
    await p.settle();
    h.decide('orientation', 'landscape');
    await p.settle();
    g.applyPreset(PORT);
    await p.settle();
    for (const s of p.all) expect(s.design.value.orientation).toBe('landscape');
    // 同じ向きの中（文字の大きさを替えた横のならべ方）は、だれでも
    g.applyPreset({ ...LAND, type: { scale: 0.95 } });
    await p.settle();
    expect(h.design.value.type.scale).toBe(0.95);
    // ホストは向きを変えられる
    h.applyPreset(PORT);
    await p.settle();
    expect(g.design.value.orientation).toBe('portrait');
    for (const s of p.all) expect(s.lastError.value).toBeNull();
    p.destroy();
  });
});
