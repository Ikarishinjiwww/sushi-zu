/** 場面の図（form: 'scene'）を、読みとり役の道で通す: 図の言い方・図の形（スキン）・送る直前の確かめ */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import type { AiRequest, AiTarget } from '../contracts/ai.ts';
import type { ContentPack } from '../contracts/content.ts';
import { THEME_ENUMS, figureSkinOf } from '../contracts/design.ts';
import type { FigureSkin, ThemeTokens } from '../contracts/design.ts';
import { LAYOUT_PRESETS } from '../presets/layouts.ts';
import { THEMES } from '../presets/themes.ts';
import { party } from '../store/testkit.ts';
import { createHelperHost } from './index.ts';
import { createMockFetch } from './mock.ts';
import { shapeName } from '../app/look/figureShape.tsx';
import { COMPOSITION_OF, compositionOf } from '../poster/scene/skin.ts';
import { mockPlan } from './mock.ts';
import { TOKENS_SCHEMA, readerSystem, skinName } from './prompts.ts';
import type { DirectorPlan } from './prompts.ts';
import { ANTHROPIC_URL } from './services.ts';
import { fakeCutout, fakeFetch, fakeProbe, memoryStorage, readerOk, realLike, themesPlan, until } from './testing.ts';

const read = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8')) as ContentPack;
const scene = read('../../public/packs/dummy.json');
const kj = read('../content/fixtures/dummy-kj.json');
const done: (() => void)[] = [];
afterEach(() => done.splice(0).forEach((f) => f()));

async function ask(pack: ContentPack | null, text: string, target: AiTarget, about?: AiRequest['about'], o: { plan?: DirectorPlan; theme?: ThemeTokens; artStyle?: string; portrait?: boolean } = {}) {
  const p = await party(1);
  const mock = createMockFetch({ speed: 0.001 });
  const f = fakeFetch((c) => (o.plan && c.url === ANTHROPIC_URL ? readerOk(o.plan) : mock(c.url, { method: c.method, body: c.raw, signal: c.signal })));
  const h = createHelperHost({ store: p.host, cutout: fakeCutout(), probe: fakeProbe(), storage: memoryStorage(), fetch: f.fn, pack: () => pack, tuning: { backoffMs: 5, pointedWaitMs: 20 } });
  done.push(() => {
    h.destroy();
    p.destroy();
  });
  if (o.theme) p.host.applyTheme(o.theme);
  if (o.portrait) p.host.applyPreset({ ...LAYOUT_PRESETS.find((x) => x.orientation === 'portrait')! });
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
      const { req, sit } = await ask(scene, text, target, about, { theme: THEMES.find((t) => t.id === 'note')! });
      expect(req.status).toBe('done');
      expect(sit.design.diagram.form).toBe('scene');
      const words = Object.values(sit.design.diagram.words).join('・');
      for (const w of ['場所', '帯', '項目', 'ひとこと', '注']) expect(words).toContain(w);
      expect(words).not.toMatch(/カード|線|行/);
      expect(sit.design.diagram.layoutNow).toBe('columns');
      if (target === 'auto') expect(sit.geometry.figure).toMatchObject({ form: 'scene', ...(scene.blocks.kekka as { size: object }).size });
    }
  });

  it('帯は 3 列の構図だけ。一覧・コマ（縦も横も）では、場所のあいだの矢印と言う', async () => {
    const theme = (id: string) => THEMES.find((t) => t.id === id)!;
    for (const [id, portrait, layoutNow, relation] of [['note', false, 'columns', '帯'], ['katsuji', false, 'list', '場所のあいだの矢印'], ['lemon', false, 'manga panels', '場所のあいだの矢印'], ['note', true, 'list', '場所のあいだの矢印'], ['lemon', true, 'manga panels', '場所のあいだの矢印'], ['shirokuro', false, 'list', '場所のあいだの矢印']] as const) {
      const { sit } = await ask(scene, '大人っぽく', 'theme', undefined, { theme: theme(id), portrait });
      expect(sit.design.orientation).toBe(portrait ? 'portrait' : 'landscape');
      expect(sit.design.diagram, id).toMatchObject({ layoutNow, words: { relation } });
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
    for (const k of THEME_ENUMS.figureSkin) expect(s, k).toContain(`- "${k}": landscape ${shapeName(k, false)} = `);
    for (const k of THEME_ENUMS.figureSkin) expect(s, k).toContain(`. Portrait ${shapeName(k, true)} = `);
    expect((TOKENS_SCHEMA.properties as Record<string, { properties: { skin: { enum: string[] } } }>).figure!.properties.skin.enum).toEqual([...THEME_ENUMS.figureSkin, '']);
  });
});

describe('台本と、描かれるものの食いちがいを見張る', () => {
  const s = readerSystem([]);
  const line = (k: string) => s.split('\n').find((l) => l.startsWith(`- "${k}": landscape `))!;

  it('6 つの形の説明は、描く側の構図の表（COMPOSITION_OF）と、横も縦も同じ', () => {
    const word = { basho: /^columns/, ichiran: /^(a list|the( \w+)? list)/, koma: /^manga panels/ };
    /** 構図ごとに、その絵に出ないもの */
    const never = { basho: /panel|bubble/, ichiran: /bubble|tape|paper note|window|panel|column/, koma: /tape|paper note|window|column/ };
    for (const k of THEME_ENUMS.figureSkin) {
      const [yoko, tate] = line(k).split('. Portrait ').map((x) => x.split(' = ')[1]!);
      for (const [text, comp] of [[yoko, COMPOSITION_OF[k].yoko], [tate, COMPOSITION_OF[k].tate]] as const) {
        expect(text, k).toMatch(word[comp]);
        expect(text, k).not.toMatch(never[comp]);
      }
    }
    // 縦の決まりの文: コマになる形の名前が、表と同じ
    const panels = THEME_ENUMS.figureSkin.filter((k) => COMPOSITION_OF[k].tate === 'koma');
    expect(panels).toEqual(['fukidashi']);
    expect(s).toContain('On a PORTRAIT sheet "fukidashi" is manga panels; the other five are one and the same list');
    expect(s).toContain('You choose only the name of a form');
    expect(s).not.toMatch(/the same content in the same places|every form is the same list/);
  });

  it('振り分け: 図の描き方の願いは、図のブロックを選んでいても見た目。それ以外のブロックの願いは配置', () => {
    expect(s).toContain('also when `about.block` is the diagram → "themes"');
    expect(s).toContain('`about.block` is set and the wish is not about how the diagram is drawn → "arrange"');
    expect(s).toContain('it is about arrangement, unless the block is the diagram and the wish is about how it is drawn');
    expect(s).not.toMatch(/`about\.block` is set it is about arrangement\./);
    const kind = (text: string, block?: string) => mockPlan({ request: { text, target: 'auto', about: block ? { block } : null } }).kind;
    expect(kind('もっと静かに', 'kekka')).toBe('themes');
    expect(kind('図をふせんみたいに')).toBe('themes');
    expect(kind('もっと大きく', 'kekka')).toBe('arrange');
    expect(kind('もっと静かに', 'toi')).toBe('arrange');
  });
});

describe('図の形（スキン）', () => {
  it('練習用の役: いまの形と合わせて、その向きの構図がそろう。出ないものを説明に書かない', () => {
    const absent = { basho: /ふきだし|コマ|一覧/, ichiran: /ふきだし|ふせん|テープ|コマ|ウィンドウ|列/, koma: /ふせん|テープ|ウィンドウ|列|一覧/ };
    for (const id of ['shirokuro', 'note', 'lemon', 'yoru']) {
      for (const portrait of [false, true]) {
        for (const text of ['図をふせんみたいに', '図をポップに', '図を一覧に', '図をゲームの窓に', '図をひかりに', '図をもっと静かに']) {
          const theme = THEMES.find((t) => t.id === id)!;
          const { themes } = mockPlan({ request: { text, target: 'auto' }, design: { orientation: portrait ? 'portrait' : 'landscape', theme } });
          const offered = themes.map((t) => t.tokens.figure!.skin);
          expect(offered).toHaveLength(3);
          expect(offered, `${id} ${text}`).not.toContain(theme.figure!.skin);
          const comps = new Set([theme.figure!.skin, ...offered].map((k) => compositionOf(k, portrait)));
          expect(comps.size, `${id} ${text}`).toBe(portrait ? 2 : 3);
          themes.forEach((t, i) => {
            expect(t.label).toBe(shapeName(offered[i]!, portrait));
            expect(t.hint, `${id} ${text}`).not.toMatch(absent[compositionOf(offered[i]!, portrait)]);
            expect(Array.from(t.hint).length).toBeLessThanOrEqual(30);
          });
        }
      }
    }
  });

  it('練習の部屋で出た言葉: 図の描き方は形の案、大きさ・場所は配置、絵がほしいは絵', () => {
    const plan = (text: string, id: string, portrait: boolean, block?: string) =>
      mockPlan({ request: { text, target: 'auto', about: block ? { block } : null }, design: { orientation: portrait ? 'portrait' : 'landscape', theme: THEMES.find((t) => t.id === id)! } });
    const shapes: [string, FigureSkin][] = [
      ['図をマンガのコマ割りみたいにしてほしい', 'fukidashi'],
      ['図をコマ割りに', 'fukidashi'],
      ['図を手書きっぽく', 'fusen'],
      ['図の数字を大きく', 'kappan'],
      ['数字の一覧みたいな図にして', 'kappan'],
      ['図を付箋みたいに', 'fusen'],
      ['図をふきだしにして', 'fukidashi'],
      ['図を手描きっぽく', 'fusen'],
      ['図をドット絵みたいに', 'mado'],
      ['図を枠で囲んで', 'waku'],
    ];
    for (const portrait of [false, true]) {
      // プレーンは大きな数字、レモンスカッシュはふきだし、ノートはふせん
      for (const id of ['shirokuro', 'lemon', 'note']) {
        const now = THEMES.find((t) => t.id === id)!.figure!.skin;
        for (const [text, want] of shapes) {
          const p = plan(text, id, portrait);
          const got = p.themes.map((t) => t.tokens.figure!.skin);
          expect(p.kind, text).toBe('themes');
          expect(got, text).toHaveLength(3);
          if (want === now) {
            expect(got, text).not.toContain(want);
            expect(p.say, text).toBe(`今の図が「${shapeName(want, portrait)}」です`);
          } else {
            expect(got[0], text).toBe(want);
            expect(p.themes[0]!.label).toBe(shapeName(want, portrait));
          }
          // 図の形だけが変わる
          for (const t of p.themes) expect({ ...t.tokens, figure: 0 }).toEqual({ ...plan(text, id, portrait).themes[0]!.tokens, figure: 0 });
        }
      }
      for (const text of ['図を大きく', '図をもっと小さく', '図を大きくして上に', '図を枠いっぱいに大きく']) expect(plan(text, 'shirokuro', portrait).kind, text).toBe('arrange');
      expect(plan('もっと上に', 'shirokuro', portrait, 'kekka').kind).toBe('arrange');
      for (const text of ['マンガみたいな絵を描いて', '図の横にイラストを置きたい', 'ドット絵でえび', 'お茶の写真みたいな絵']) expect(plan(text, 'shirokuro', portrait).kind, text).toBe('art');
    }
  });

  it('台本も、同じ言葉を同じ形に向ける', () => {
    const s = readerSystem([]);
    for (const w of ['図をマンガのコマ割りに', '図を手書きっぽく', '数字の一覧みたいな図に', '"図の数字を大きく" is a wish for the form with giant numerals', '付箋・手書き → "fusen"', 'マンガ・コマ・ふきだし → "fukidashi"', '数字・一覧・リスト → "kappan"']) expect(s).toContain(w);
    expect(s).not.toContain('may be the current one, unless they named it');
  });

  it('形の名前は、画面（図の形の欄）と同じ。横も縦も', () => {
    for (const k of THEME_ENUMS.figureSkin) for (const portrait of [false, true]) expect(skinName(k, portrait), k).toBe(shapeName(k, portrait));
  });

  const yuuyake = THEMES.find((t) => t.id === 'yuuyake')!;

  it('「図をふせんみたいに」: 図の形だけが変わり、色・書体・ほかの値はそのまま', async () => {
    for (const [text, about] of [['図をふせんみたいに', undefined], ['もっと静かに', { block: 'kekka' }]] as [string, AiRequest['about']][]) {
      const { cards, before } = await ask(scene, text, 'auto', about, { theme: yuuyake });
      expect(cards).toHaveLength(3);
      expect(new Set(skins(cards)).size).toBe(3);
      for (const c of cards as unknown as { label: string; tokens: ThemeTokens }[]) expect(c.label).toBe(shapeName(c.tokens.figure!.skin, false));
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
