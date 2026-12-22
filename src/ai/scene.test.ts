/** 場面の図（form: 'scene'）を、読みとり役の道で通す: 図の言い方・図の形（スキン）・送る直前の確かめ */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import type { AiRequest, AiTarget } from '../contracts/ai.ts';
import type { ContentPack } from '../contracts/content.ts';
import { THEME_ENUMS, figureSkinOf } from '../contracts/design.ts';
import type { ThemeTokens } from '../contracts/design.ts';
import { THEMES } from '../presets/themes.ts';
import { party } from '../store/testkit.ts';
import { createHelperHost } from './index.ts';
import { createMockFetch } from './mock.ts';
import { SHAPE_NAMES } from '../app/look/figureShape.tsx';
import { SKIN_NAMES, TOKENS_SCHEMA, readerSystem } from './prompts.ts';
import type { DirectorPlan } from './prompts.ts';
import { ANTHROPIC_URL } from './services.ts';
import { fakeCutout, fakeFetch, fakeProbe, memoryStorage, readerOk, realLike, themesPlan, until } from './testing.ts';

const read = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8')) as ContentPack;
const scene = read('../../public/packs/dummy.json');
const kj = read('../content/fixtures/dummy-kj.json');
const done: (() => void)[] = [];
afterEach(() => done.splice(0).forEach((f) => f()));

async function ask(pack: ContentPack | null, text: string, target: AiTarget, about?: AiRequest['about'], o: { plan?: DirectorPlan; theme?: ThemeTokens; artStyle?: string } = {}) {
  const p = await party(1);
  const mock = createMockFetch({ speed: 0.001 });
  const f = fakeFetch((c) => (o.plan && c.url === ANTHROPIC_URL ? readerOk(o.plan) : mock(c.url, { method: c.method, body: c.raw, signal: c.signal })));
  const h = createHelperHost({ store: p.host, cutout: fakeCutout(), probe: fakeProbe(), storage: memoryStorage(), fetch: f.fn, pack: () => pack, tuning: { backoffMs: 5, pointedWaitMs: 20 } });
  done.push(() => {
    h.destroy();
    p.destroy();
  });
  if (o.theme) p.host.applyTheme(o.theme);
  if (o.artStyle) p.host.setArtStyle({ label: '水彩', promptEn: o.artStyle });
  await p.settle();
  h.saveSettings({ anthropicKey: 'ak-test-0000', openaiKey: 'ok-test-0000', enabled: true });
  h.start();
  const before = p.host.design.value.theme;
  const id = p.host.request(text, target, about ? { about } : undefined);
  const get = () => p.host.requests.value.find((r) => r.id === id)!;
  expect(await until(() => ['done', 'error'].includes(get()?.status), 8000)).toBe(true);
  const first = f.calls.find((c) => c.url === ANTHROPIC_URL);
  const raw = first ? (first.body!.messages as { content: { text: string }[] }[])[0]!.content[0]!.text : '{}';
  return { req: get(), cards: p.host.options.value[id]?.cards ?? [], sit: JSON.parse(raw), calls: f.calls, before };
}
const skins = (cards: { kind: string }[]) => cards.map((c) => (c as unknown as { tokens: ThemeTokens }).tokens?.figure?.skin);
const rest = (t: ThemeTokens) => ({ ...t, figure: 0, id: 0, name: 0 });

describe('図についての言い方', () => {
  it('場面の図では、場所・帯・項目・ひとこと・注。もとの図の言葉は渡さない', async () => {
    for (const [text, target, about] of [['', 'auto'], ['図をもっと大きく', 'auto'], ['大人っぽく', 'theme'], ['もっと大きく', 'auto', { block: 'kekka' }]] as [string, AiTarget, AiRequest['about']?][]) {
      const { req, sit } = await ask(scene, text, target, about);
      expect(req.status).toBe('done');
      expect(sit.design.diagram.form).toBe('scene');
      const words = Object.values(sit.design.diagram.words).join('・');
      for (const w of ['場所', '帯', '項目', 'ひとこと', '注']) expect(words).toContain(w);
      expect(words).not.toMatch(/カード|矢印|線|行/);
      if (target === 'auto') expect(sit.geometry.figure).toMatchObject({ form: 'scene', ...(scene.blocks.kekka as { size: object }).size });
    }
  });

  it('もとの図では、カード・線・行。図の形は効かないと伝わる', async () => {
    const { sit } = await ask(kj, '図をもっと大きく', 'auto');
    expect(sit.design.diagram).toMatchObject({ form: 'cards', skinWorks: false, words: { card: 'カード', place: '行' } });
    expect(sit.geometry.figure.form).toBe('cards');
  });

  it('台本は、どちらの形にも通じる（カードと線だけの図とは言わない）', () => {
    const s = readerSystem([]);
    expect(s).not.toMatch(/diagram made of cards|diagram's cards and lines|row label of the diagram/);
    for (const k of THEME_ENUMS.figureSkin) expect(s, k).toContain(`- "${k}" (${SHAPE_NAMES[k]}):`);
    expect((TOKENS_SCHEMA.properties as Record<string, { properties: { skin: { enum: string[] } } }>).figure!.properties.skin.enum).toEqual([...THEME_ENUMS.figureSkin, '']);
  });
});

describe('図の形（スキン）', () => {
  it('形の名前は、画面（図の形の欄）と同じ', () => {
    expect(SKIN_NAMES).toEqual(SHAPE_NAMES);
  });

  const yuuyake = THEMES.find((t) => t.id === 'yuuyake')!;

  it('「図をふせんみたいに」: 図の形だけが変わり、色・書体・ほかの値はそのまま', async () => {
    for (const [text, about] of [['図をふせんみたいに', undefined], ['もっと静かに', { block: 'kekka' }]] as [string, AiRequest['about']][]) {
      const { cards, before } = await ask(scene, text, 'auto', about, { theme: yuuyake });
      expect(cards).toHaveLength(3);
      expect(new Set(skins(cards)).size).toBe(3);
      for (const c of cards as unknown as { label: string; tokens: ThemeTokens }[]) expect(c.label).toBe(SHAPE_NAMES[c.tokens.figure!.skin]);
      if (text.includes('ふせん')) expect(skins(cards)[0]).toBe('fusen');
      for (const c of cards) expect(rest((c as unknown as { tokens: ThemeTokens }).tokens)).toEqual(rest(before));
    }
  });

  it('書いてある形はそのまま。知らない値・空は、新しいスタイルならスタイルから、少しの調整ならいまの形のまま', async () => {
    const other = THEMES.find((t) => t.id === 'yoru')!;
    const of = (t: ThemeTokens, skin: string) => {
      const { v: _v, id: _i, name: _n, ...x } = structuredClone(t);
      return { ...x, figure: { skin } } as never;
    };
    const plan = themesPlan(3);
    plan.themes[0]!.tokens = of(other, 'mado');
    plan.themes[1]!.tokens = of(other, 'nazo');
    plan.themes[2]!.tokens = of(yuuyake, '');
    const { cards } = await ask(scene, 'かっこよく', 'theme', undefined, { plan, theme: yuuyake });
    const derived = figureSkinOf({ ...other, id: 'x', figure: undefined });
    expect(skins(cards)).toEqual(['mado', derived, 'fukidashi']);
  });

  it('図の部品を指さしたら、図の形も変えてよい値に入る（もとの図では入らない）', async () => {
    expect((await ask(scene, 'かわいく', 'theme', { part: 'card' })).sit.partTokens.tokens).toContain('figure.skin');
    expect((await ask(scene, 'かわいく', 'theme', { part: 'heading' })).sit.partTokens.tokens).not.toContain('figure.skin');
    expect((await ask(kj, 'かわいく', 'theme', { part: 'card' })).sit.partTokens.tokens).not.toContain('figure.skin');
  });
});

describe('送る直前の確かめ', () => {
  const real = realLike(scene);
  const caption = (p: ContentPack) => (p.blocks.kekka as unknown as { caption: string }).caption;

  it('本物: 道具が組んだ中身に本文が入っていたら、外を 1 回も呼ばずに止める', async () => {
    // 図の長い一文が、まちがって道具の側の欄に入ってしまった、という状態を作る
    const r = await ask(real, '大人っぽく', 'auto', undefined, { artStyle: `x ${caption(real)}` });
    expect(r.req.status).toBe('error');
    expect(r.calls).toHaveLength(0);
  });

  it('本物: ふつうのリクエストと、メンバーが自分で入力した言葉では止めない', async () => {
    for (const text of ['大人っぽく', caption(real).slice(0, 40)]) expect((await ask(real, text, 'theme')).req.status).toBe('done');
    for (const text of ['', '図をもっと大きく']) expect((await ask(real, text, 'auto')).req.status).toBe('done');
  });

  it('公開の見本（dummy）では止めない（守るものが無く、置き文字とたまたま一致しうる）', async () => {
    const r = await ask(scene, '大人っぽく', 'auto', undefined, { artStyle: `x ${caption(scene)}` });
    expect(r.req.status).toBe('done');
    expect(r.calls.length).toBeGreaterThan(0);
  });
});
