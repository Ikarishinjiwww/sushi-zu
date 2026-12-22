/**
 * 道具の中で直した文が、読みとり役・描き役へそのまま出ないこと（AI-FIRST.md 11-7）。
 * 送る中身をぜんぶ取って調べる。ポスターの絵は、代わりの係が「描いた内容包の JSON」を絵の中身にして返すので、
 * 絵の中に直した文字があれば、ここで見つかる。
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import type { AiRequest, AiTarget } from '../contracts/ai.ts';
import type { CutoutApi } from '../contracts/assets.ts';
import { mergeTexts, textFields, textHash } from '../content/edits.ts';
import { BLOCK_IDS } from '../contracts/content.ts';
import type { ContentPack } from '../contracts/content.ts';
import type { DesignState } from '../contracts/design.ts';
import { OWN_TITLE_PATH } from '../contracts/edits.ts';
import type { OwnTitle, TextEdit, TextEdits } from '../contracts/edits.ts';
import type { PosterProbe } from '../contracts/poster.ts';
import { party, tinyImages } from '../store/testkit.ts';
import { createHelperHost } from './index.ts';
import { createMockFetch } from './mock.ts';
import { fakeCutout, fakeFetch, fakeProbe, memoryStorage, until } from './testing.ts';

/** 目印。どの字も、すしの置き文字には無い（1 字でも出れば漏れ） */
const MARK = '檸檬薔薇憂鬱';
const LEAK = /[檸檬薔薇憂鬱]/u;
const dummy = JSON.parse(readFileSync(new URL('../../public/packs/dummy.json', import.meta.url), 'utf8')) as ContentPack;

const done: (() => void)[] = [];
afterEach(() => done.splice(0).forEach((f) => f()));

const own: OwnTitle = { h1: [`${MARK}自分たち`, `${MARK}二行目の題目`], sub: `${MARK}副題`, lead: [`${MARK}横の文`] };
const put = (path: string, value: TextEdit['value'], base: string): TextEdit => ({ path, value, base, o: 'both', by: 'u1', at: 1 });

/** 直せる欄をぜんぶ目印入りに直し、自分たちの案も足した直し（協力者の言葉の行は、決まりどおり変えない） */
function editsOf(extra = ''): TextEdits {
  const out: Record<string, TextEdit> = {};
  for (const block of BLOCK_IDS) {
    for (const f of textFields(dummy, null, 'landscape', block)) {
      if (f.voice) continue;
      const mark = (x: string) => Array.from(`${MARK}${extra}${x}`).slice(0, 60).join('');
      const value = typeof f.original === 'string' ? mark(f.original) : f.original.map((x, n) => (f.voiceLines.includes(n) ? x : mark(x)));
      out[f.path] = put(f.path, value, textHash(f.original));
    }
  }
  out[OWN_TITLE_PATH] = put(OWN_TITLE_PATH, own, '');
  return out;
}

/** 直しを重ねた内容包（P が読みとり役に渡すのと同じ作り方） */
function edited(extra = ''): ContentPack {
  const edits = editsOf(extra);
  const m = mergeTexts(dummy, edits);
  expect(m.stale).toEqual([]);
  expect(m.applied).toBe(Object.keys(edits).length);
  return structuredClone(m.pack);
}

interface Shot {
  design: DesignState;
  pack: ContentPack | undefined;
  png: boolean;
}

async function run(pack: ContentPack | (() => ContentPack), asks: [string, AiTarget, AiRequest['about']?][], overflow?: (d: DesignState) => number) {
  const p = await party(1);
  const base = fakeProbe({ overflow });
  const shots: Shot[] = [];
  const probe: PosterProbe = {
    ...base,
    async render(design, o) {
      shots.push({ design, pack: o?.pack, png: !!o?.png });
      const m = await base.render(design, { ...o, png: false });
      const body = `PACK${JSON.stringify(o?.pack ?? 'dummy')}${' '.repeat(200)}`;
      return { metrics: m.metrics, png: o?.png ? new Blob([body], { type: 'image/png' }) : null };
    },
  };
  // スタンプの道（白地にのせる → 線を取り出す）も最後まで通す
  const basic = fakeCutout();
  const cutout: CutoutApi = {
    ...basic,
    load: async () => ({ w: 20, h: 20, data: { width: 20, height: 20, data: Uint8ClampedArray.from({ length: 1600 }, (_, i) => (i % 4 === 3 ? 255 : (i >> 2) % 20 === 10 ? 0 : 255)) } as unknown as ImageData }),
    process: async () => tinyImages(),
  };
  const mock = createMockFetch({ speed: 0.001 });
  const f = fakeFetch((call) => mock(call.url, { method: call.method, body: call.raw, signal: call.signal }));
  const helper = createHelperHost({ store: p.host, cutout, probe, storage: memoryStorage(), fetch: f.fn, pack: typeof pack === 'function' ? pack : () => pack, tuning: { backoffMs: 5, pointedWaitMs: 20 } });
  done.push(() => {
    helper.destroy();
    p.destroy();
  });
  helper.saveSettings({ anthropicKey: 'ak-test-0000', openaiKey: 'ok-test-0000', enabled: true });
  helper.start();
  for (const [text, target, about] of asks) {
    const id = p.host.request(text, target, about ? { about } : undefined);
    const get = () => p.host.requests.value.find((r) => r.id === id);
    expect(await until(() => get()?.status === 'done' || get()?.status === 'error', 15_000), text).toBe(true);
    expect(get()?.status, `${target}:${text}:${get()?.error}`).toBe('done');
  }
  const sent: string[] = [];
  const pictures: string[] = [];
  for (const c of f.calls) {
    let raw = c.raw;
    raw = raw.replace(/("data":"|;base64,)([A-Za-z0-9+/=]{100,})/g, (_, h: string, b: string) => {
      const text = Buffer.from(b, 'base64').toString('utf8');
      if (text.startsWith('PACK')) pictures.push(text.slice(4).trim());
      return h;
    });
    sent.push(`${c.url}\n${JSON.stringify(c.headers)}\n${raw}`);
  }
  // 部屋に書いたもの（案・進み具合・エラーの文）にも出ない
  const room = JSON.stringify([p.host.options.value, p.host.requests.value]);
  return { sent, pictures, shots, room };
}

const ALL: [string, AiTarget, AiRequest['about']?][] = [
  ['夜の回転ずしみたいに', 'auto'],
  ['えびのイラスト', 'auto'],
  ['図をもっと大きく', 'auto'],
  ['図をふせんみたいに', 'auto'],
  ['もっと静かに', 'auto', { block: 'kekka' }],
  ['もっと大きく', 'auto', { block: 'kekka' }],
  ['ここを変えて', 'theme', { part: 'card' }],
  ['全部大きくして', 'auto'],
  ['ここを大きく', 'auto', { block: 'toi' }],
  ['', 'auto'],
  ['アドバイス 全部大きく', 'auto'],
  ['大人っぽく', 'theme'],
  ['ここを変えて', 'theme', { part: 'heading' }],
  ['まぐろ', 'sticker'],
  ['まぐろ', 'participant:A'],
  ['電球', 'stamp'],
];

describe('直した文は、そのまま外へ出ない', () => {
  it('どのたのみ方でも、送る中身・送る絵・部屋の記録に、目印が 1 字も無い', { timeout: 60_000 }, async () => {
    const pack = edited();
    // 大きい文字は入らないことにして、測って直させる道（arrangeRevise）も通す
    const r = await run(pack, ALL, (d) => (Object.values(d.blockScale ?? {}).some((x) => x > 1.5) ? 400 : -200));
    expect(r.sent.some((s) => s.includes('Here is what happened when the program built'))).toBe(true);
    for (const s of r.sent) expect(s).not.toMatch(LEAK);
    expect(r.pictures.length).toBeGreaterThan(5);
    for (const s of r.pictures) expect(s).not.toMatch(LEAK);
    expect(r.room).not.toMatch(LEAK);

    // 直しを重ねたものから作っている: 送った絵の文字数は、直したあとの文字数。測る方は、直したあとの内容包そのもの
    const h1 = pack.blocks.title.variants.map((v) => v.h1.map((x) => Array.from(x).length));
    for (const s of r.pictures) expect((JSON.parse(s) as ContentPack).blocks.title.variants.map((v) => v.h1.map((x) => Array.from(x).length))).toEqual(h1);
    // 自分たちの案も入っている（マスクして、4 つ目の題目として）
    expect(pack.blocks.title.variants.at(-1)).toMatchObject({ id: 'jibun', h1: own.h1 });
    for (const s of r.pictures) expect((JSON.parse(s) as ContentPack).blocks.title.variants.at(-1)!.id).toBe('jibun');
    // もとの文に、直しの分だけ長くなっている（もとの内容包を見ていれば、同じ長さになる）
    expect(h1.slice(0, 3)).not.toEqual(dummy.blocks.title.variants.map((v) => v.h1.map((x) => Array.from(x).length)));
    expect(r.shots.some((s) => s.pack === pack)).toBe(true);
    // 送る絵の図も、場面の図のまま（文字だけ置きかえ）
    for (const s of r.pictures) expect((JSON.parse(s) as ContentPack).blocks.kekka).toMatchObject({ form: 'scene' });
    // 本物の文章では、絵を作らない
    for (const s of r.shots) if (s.png) expect(JSON.stringify(s.pack ?? '')).not.toMatch(LEAK);
  });

  it('リクエストのあいだに文が直されたら、次のリクエストは直したあとの文で測る', { timeout: 30_000 }, async () => {
    const first = edited();
    const second = edited('あいうえお');
    let n = 0;
    // 1 つのリクエストの中では、始めに読んだものを使いつづける（1 回だけ読む）
    const r = await run(() => (n++ === 0 ? first : second), [['夜の回転ずしみたいに', 'auto'], ['図を大きく', 'auto']]);
    expect(n).toBe(2);
    const real = r.shots.filter((s) => s.pack === first || s.pack === second).map((s) => s.pack === first);
    expect(real[0]).toBe(true);
    expect(real.at(-1)).toBe(false);
    for (const s of [...r.sent, ...r.pictures, r.room]) expect(s).not.toMatch(LEAK);
  });

  it('マスクできない内容包なら、ダミーの絵にもどる（直した文は出ない）', { timeout: 30_000 }, async () => {
    const pack = edited();
    (pack as unknown as { blocks: Record<string, unknown> }).blocks.nazo = { text: MARK };
    const r = await run(pack, [['大人っぽく', 'auto'], ['図を大きく', 'auto']]);
    for (const s of [...r.sent, ...r.pictures, r.room]) expect(s).not.toMatch(LEAK);
    for (const s of r.pictures) expect(s).toBe('"dummy"');
  });
});
