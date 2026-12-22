/**
 * イラストを描く道: 参照を白地にのせる・1 回だけ描かせる・門番・タッチの見本。
 */
import { readdirSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import type { AiRequest, HelperHost } from '../contracts/ai.ts';
import type { CutoutResult } from '../contracts/assets.ts';
import { party } from '../store/testkit.ts';
import type { Party } from '../store/testkit.ts';
import { SAY } from './errors.ts';
import { createHelperHost } from './index.ts';
import type { HelperDeps, HelperTuning } from './index.ts';
import { mockPlan, threeApart } from './mock.ts';
import { base64ToBytes, decodePng } from './png.ts';
import { ART_REPERTOIRE, PAINTER, READER } from './prompts.ts';
import { OPENAI_URL, ANTHROPIC_URL, painterBody, painterImage } from './services.ts';
import { ART_GROUPS, ART_STYLES, isSampleId, sampleRefUrl, sampleThumbUrl, styleFromSample } from './styles.ts';
import { SETTINGS_KEY } from './vault.ts';
import type { GateInfo } from './work.ts';
import { NOTE, drawingProgress, sayPartial } from './work.ts';
import { artPlan, fakeCutout, fakeFetch, gatePicture, job, memoryStorage, painterMany, painterOk, readerOk, respond, until } from './testing.ts';
import type { Call } from './testing.ts';

const FAST: Partial<HelperTuning> = { readerTimeoutMs: 2000, painterTimeoutMs: 2000, backoffMs: 5, retryAfterCapMs: 30, heartbeatMs: 40, mockSpeed: 0.01, pointedWaitMs: 30 };

const open: { p: Party; h: HelperHost }[] = [];
afterEach(() => {
  for (const o of open.splice(0)) {
    o.h.destroy();
    o.p.destroy();
  }
});

/** 透明つきの絵（ルームの絵のつもり） */
async function transparentAsset(): Promise<CutoutResult> {
  const data = `data:image/png;base64,${await gatePicture('clean')}`;
  return { thumb: data, screen: { mime: 'image/png', data, w: 64, h: 64 }, orig: { mime: 'image/png', data, w: 64, h: 64 } };
}

async function room(o: { painter?: (call: Call, n: number) => Response | Promise<Response>; reader?: () => Response; deps?: Partial<HelperDeps>; keys?: [string, string] } = {}) {
  const p = await party(1);
  const storage = memoryStorage();
  const keys = o.keys ?? ['ak-test-0000', 'ok-test-0000'];
  storage.setItem(SETTINGS_KEY, JSON.stringify({ anthropicKey: keys[0], openaiKey: keys[1], enabled: true }));
  let pn = 0;
  const f = fakeFetch(async (call) => {
    if (call.url === ANTHROPIC_URL) return o.reader ? o.reader() : readerOk(artPlan([job()]));
    if (call.url === OPENAI_URL) return o.painter ? o.painter(call, ++pn) : painterOk(await gatePicture('clean'));
    return respond({}, 404);
  });
  const gates: GateInfo[] = [];
  const h = createHelperHost({ store: p.host, cutout: fakeCutout(), storage, fetch: f.fn, tuning: FAST, onGate: (g) => gates.push(g), ...o.deps });
  open.push({ p, h });
  h.start();
  return { p, h, f, gates };
}

const reqOf = (p: Party, id: string): AiRequest | undefined => p.host.requests.value.find((r) => r.id === id);
const ended = (p: Party, id: string) => ['done', 'error'].includes(reqOf(p, id)?.status ?? '');
const painterCalls = (f: ReturnType<typeof fakeFetch>) => f.calls.filter((c) => c.url === OPENAI_URL);
const refsOf = (c: Call) =>
  ((c.body!.input as { content: { type: string; image_url?: string }[] }[])[0].content.filter((x) => x.type === 'input_image').map((x) => x.image_url!));

/** data URL の絵が、どの点も不透明か（PNG のときだけ読める。JPEG はもともと不透明） */
async function opaque(url: string): Promise<boolean> {
  const [head, b64] = url.split(',');
  if (head.startsWith('data:image/jpeg')) return true;
  const img = await decodePng(base64ToBytes(b64));
  if (!img) return false;
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] !== 255) return false;
  return true;
}

describe('描き役への送り方', () => {
  it('max_tool_calls: 1 を付ける', () => {
    expect(painterBody(job(), [])).toMatchObject({ max_tool_calls: 1, tools: [{ type: 'image_generation', background: 'transparent', quality: PAINTER.quality }] });
  });

  it('絵の呼び出しが 2 つ以上あれば、完了した最初の 1 枚を使う', () => {
    const a = 'A'.repeat(200);
    const b = 'B'.repeat(200);
    const out = (calls: unknown[]) => ({ output: [{ type: 'reasoning' }, ...calls] });
    expect(painterImage(out([{ type: 'image_generation_call', status: 'generating', result: a }, { type: 'image_generation_call', status: 'completed', result: b }]))).toBe(b);
    expect(painterImage(out([{ type: 'image_generation_call', status: 'completed', result: a }, { type: 'image_generation_call', status: 'completed', result: b }]))).toBe(a);
    // 完了したものが無く、失敗だけ → ことわられた扱い
    expect(() => painterImage(out([{ type: 'image_generation_call', status: 'failed' }]))).toThrow('refused-art');
  });
});

describe('門番（描いた絵をイラスト一覧に入れる前）', () => {
  it('1 回目がこわれた絵なら、同じ注文でもう 1 回だけ描かせ、きれいな方だけを入れる', async () => {
    const { p, f, gates } = await room({ painter: async (_, n) => painterOk(await gatePicture(n === 1 ? 'dirty' : 'clean')) });
    const id = p.guests[0].request('まぐろ', 'participant:A');
    expect(await until(() => ended(p, id))).toBe(true);
    expect(reqOf(p, id)?.status).toBe('done');
    const pc = painterCalls(f);
    expect(pc).toHaveLength(2);
    expect(pc[0].raw).toBe(pc[1].raw);
    expect(p.host.assets.value).toHaveLength(1);
    expect(gates.map((g) => [g.attempt, g.verdict, g.used])).toEqual([
      [1, 'broken', false],
      [2, 'ok', true],
    ]);
    expect(gates[0].measure!.opaqueBand).toBe(1);
  });

  it('2 回ともこわれていたら、失敗としてきれいに終わる（一覧に入れない・文が出る）', async () => {
    const { p, f } = await room({ painter: async () => painterOk(await gatePicture('dirty')) });
    const id = p.guests[0].request('まぐろ', 'participant:A');
    expect(await until(() => ended(p, id))).toBe(true);
    expect(reqOf(p, id)).toMatchObject({ status: 'error', error: SAY['bad-picture'] });
    expect(painterCalls(f)).toHaveLength(2);
    expect(p.host.assets.value).toHaveLength(0);
    expect(p.host.options.value[id]).toBeUndefined();
  });

  it('うすい膜は、描き直さずに膜を取って 1 回で通す。一覧に入るのは取ったあとの絵', async () => {
    const seen: Uint8Array[] = [];
    const cutout = fakeCutout();
    const orig = cutout.fromImage.bind(cutout);
    cutout.fromImage = async (b: Blob) => (seen.push(new Uint8Array(await b.arrayBuffer())), orig(b));
    const { p, f, gates } = await room({ painter: async () => painterOk(await gatePicture('film')), deps: { cutout } });
    const id = p.guests[0].request('まぐろ', 'participant:A');
    expect(await until(() => ended(p, id))).toBe(true);
    expect(reqOf(p, id)?.status).toBe('done');
    expect(painterCalls(f)).toHaveLength(1);
    expect(gates.map((g) => [g.verdict, g.used])).toEqual([['cleaned', true]]);
    expect(gates[0].lo).toBeGreaterThanOrEqual(8);
    const img = await decodePng(seen[0]);
    // 膜（丸の外）は消えている: 帯（各辺 3px）の点はどれも透明。丸の中は不透明のまま
    let left = 0;
    for (let y = 0; y < 64; y += 1)
      for (let x = 0; x < 64; x += 1) if ((x < 3 || y < 3 || x >= 61 || y >= 61) && img!.data[(y * 64 + x) * 4 + 3] > 0) left += 1;
    expect(left).toBe(0);
    expect(img!.data[(32 * 64 + 32) * 4 + 3]).toBe(255);
  });

  it('端で切れた絵は 1 回目は描き直し、2 回目なら（切れていても）使う', async () => {
    const { p, f, gates } = await room({ painter: async () => painterOk(await gatePicture('clipped')) });
    const id = p.guests[0].request('まぐろ', 'participant:A');
    expect(await until(() => ended(p, id))).toBe(true);
    expect(reqOf(p, id)?.status).toBe('done');
    expect(painterCalls(f)).toHaveLength(2);
    expect(gates.map((g) => [g.verdict, g.used])).toEqual([
      ['clipped', false],
      ['clipped', true],
    ]);
    expect(p.host.assets.value).toHaveLength(1);
  });

  it('ほとんど何も描かれていない絵も、2 回で失敗', async () => {
    const { p, gates } = await room({ painter: async () => painterOk(await gatePicture('empty')) });
    const id = p.guests[0].request('まぐろ', 'participant:A');
    expect(await until(() => ended(p, id))).toBe(true);
    expect(reqOf(p, id)).toMatchObject({ status: 'error', error: SAY['bad-picture'] });
    expect(gates.map((g) => g.verdict)).toEqual(['broken', 'broken']);
  });

  it('PNG として読めない絵も、もう 1 回描かせ、だめなら失敗（例外で落ちない）', async () => {
    const { p, gates } = await room({ painter: () => painterOk('A'.repeat(400)) });
    const id = p.guests[0].request('まぐろ', 'participant:A');
    expect(await until(() => ended(p, id))).toBe(true);
    expect(reqOf(p, id)).toMatchObject({ status: 'error', error: SAY['bad-picture'] });
    expect(gates.map((g) => g.verdict)).toEqual(['unreadable', 'unreadable']);
  });

  it('3 枚のうち 1 枚だけ 2 回こわれたら、残りの 2 枚を出す', async () => {
    const plan = artPlan([job({ label: 'いち', subject: 's1' }), job({ label: 'に', subject: 's2' }), job({ label: 'さん', subject: 's3' })]);
    const { p } = await room({
      reader: () => readerOk(plan),
      painter: async (call) => painterOk(await gatePicture(call.raw.includes('s2') ? 'dirty' : 'clean')),
    });
    const id = p.guests[0].request('すし', 'sticker');
    expect(await until(() => ended(p, id))).toBe(true);
    const o = p.host.options.value[id];
    expect(o.cards.map((c) => c.label)).toEqual(['いち', 'さん']);
    expect(o.say).toBe(sayPartial(2));
    expect(p.host.assets.value).toHaveLength(2);
  });

  it('返事に 2 枚あれば、完了した最初の 1 枚を門番にかける', async () => {
    const dirty = await gatePicture('dirty');
    const clean = await gatePicture('clean');
    const { p, f } = await room({ painter: () => painterMany([{ status: 'generating', result: dirty }, { status: 'completed', result: clean }, { status: 'completed', result: dirty }]) });
    const id = p.guests[0].request('まぐろ', 'participant:A');
    expect(await until(() => ended(p, id))).toBe(true);
    expect(reqOf(p, id)?.status).toBe('done');
    expect(painterCalls(f)).toHaveLength(1);
  });
});

describe('参照は白地にのせて渡す', () => {
  it('COMPANION・EDIT・FINISH のどれも、参照は不透明（ルームの絵は透明つき）', async () => {
    const jobs = [job({ job: 'COMPANION', subject: 'c' }), job({ job: 'EDIT', subject: 'e' }), job({ job: 'FINISH', subject: 'f' })].map((j) => ({ ...j, styleLabel: '水彩' }));
    const s = await room({ reader: () => readerOk(artPlan(jobs)) });
    const anchor = await s.p.host.addAsset({ kind: 'drawing', label: 'みほん', mock: false }, await transparentAsset());
    const sketch = await s.p.host.addAsset({ kind: 'drawing', label: 'らくがき', mock: false }, await transparentAsset());
    s.p.host.setArtStyle({ label: '水彩', promptEn: 'watercolour', anchorAssetId: anchor });
    await s.p.settle();
    s.h.start();
    const id = s.p.guests[0].request('きれいにして', 'sticker', { about: { assetId: sketch } });
    expect(await until(() => ended(s.p, id))).toBe(true);
    expect(reqOf(s.p, id)?.status).toBe('done');
    const refs = painterCalls(s.f).flatMap(refsOf);
    // COMPANION は EDIT になる（絵を引きもどしている）: EDIT 1 + EDIT 1 + FINISH 2
    expect(refs).toHaveLength(4);
    for (const r of refs) expect(await opaque(r)).toBe(true);
    // もとの絵は透明つき（白地にのせる前は不透明でない）
    expect(await opaque((await s.p.host.loadOrig(sketch))!)).toBe(false);
  });
});

describe('タッチの見本（sampleId）', () => {
  const sampleUrl = async () => `data:image/png;base64,${await gatePicture('clean')}`;

  it('見本だけのタッチでも COMPANION で、見本を白地にして 1 枚添える', async () => {
    const asked: string[] = [];
    const s = await room({
      reader: () => readerOk(artPlan([job({ job: 'COMPANION', styleLabel: 'ねんど' })])),
      deps: { loadSample: async (id) => (asked.push(id), sampleUrl()) },
    });
    s.p.guests[0].setArtStyle(styleFromSample('clay'));
    await s.p.settle();
    expect(s.p.host.artStyle.value).toMatchObject({ label: 'ねんど', sampleId: 'clay' });
    s.h.start();
    const id = s.p.guests[0].request('えび', 'participant:B');
    expect(await until(() => ended(s.p, id))).toBe(true);
    expect(reqOf(s.p, id)?.status).toBe('done');
    expect(asked).toEqual(['clay']);
    const refs = painterCalls(s.f).flatMap(refsOf);
    expect(refs).toHaveLength(1);
    expect(await opaque(refs[0])).toBe(true);
    // 読みとり役には、タッチが決まっていると伝わる
    const sit = JSON.parse((s.f.calls.find((c) => c.url === ANTHROPIC_URL)!.body!.messages as { content: { text: string }[] }[])[0].content[0].text);
    expect(sit.design.artStyle).toMatchObject({ label: 'ねんど' });
  });

  it('見本が読めなければ、参照なしで描く（落とさない）', async () => {
    const asked: string[] = [];
    const s = await room({ reader: () => readerOk(artPlan([job({ job: 'COMPANION', styleLabel: 'ドット絵' })])), deps: { loadSample: async (id) => (asked.push(id), null) } });
    s.p.host.setArtStyle(styleFromSample('pixel'));
    await s.p.settle();
    s.h.start();
    const id = s.p.guests[0].request('えび', 'participant:B');
    expect(await until(() => ended(s.p, id))).toBe(true);
    expect(reqOf(s.p, id)?.status).toBe('done');
    expect(asked).toEqual(['pixel']);
    expect(painterCalls(s.f).flatMap(refsOf)).toHaveLength(0);
  });

  it('見本を読む途中で例外が出ても、参照なしで描く', async () => {
    let tried = 0;
    const s = await room({
      reader: () => readerOk(artPlan([job({ job: 'COMPANION', styleLabel: 'ドット絵' })])),
      deps: {
        loadSample: async () => {
          tried += 1;
          throw new Error('x');
        },
      },
    });
    s.p.host.setArtStyle(styleFromSample('pixel'));
    await s.p.settle();
    s.h.start();
    const id = s.p.guests[0].request('えび', 'participant:B');
    expect(await until(() => ended(s.p, id))).toBe(true);
    expect(reqOf(s.p, id)?.status).toBe('done');
    expect(tried).toBe(1);
  });

  it('言葉で名指しした画風が部屋とちがえば、部屋の手本を添えない（清書は、もとの絵だけ）', async () => {
    const asked: string[] = [];
    let kind: 'COMPANION' | 'FINISH' = 'COMPANION';
    const s = await room({ reader: () => readerOk(artPlan([job({ job: kind, styleLabel: 'ドット絵' })])), deps: { loadSample: async (id) => (asked.push(id), sampleUrl()) } });
    const sketch = await s.p.host.addAsset({ kind: 'drawing', label: 'らくがき', mock: false }, await transparentAsset());
    s.p.host.setArtStyle(styleFromSample('watercolor'));
    await s.p.settle();
    s.h.start();
    const a = s.p.guests[0].request('ドット絵でえび', 'sticker');
    expect(await until(() => ended(s.p, a))).toBe(true);
    expect(painterCalls(s.f).flatMap(refsOf)).toHaveLength(0);
    kind = 'FINISH';
    const b = s.p.guests[0].request('ドット絵できれいにして', 'sticker', { about: { assetId: sketch } });
    expect(await until(() => ended(s.p, b))).toBe(true);
    expect(reqOf(s.p, b)?.status).toBe('done');
    expect(painterCalls(s.f).flatMap(refsOf)).toHaveLength(1);
    expect(asked).toEqual([]);
  });

  it('決めた絵（anchorAssetId）があれば、見本より先にそれ。消されたら見本にもどる', async () => {
    const asked: string[] = [];
    const s = await room({ reader: () => readerOk(artPlan([job({ job: 'COMPANION', styleLabel: 'フェルト' })])), deps: { loadSample: async (id) => (asked.push(id), sampleUrl()) } });
    const anchor = await s.p.host.addAsset({ kind: 'request', label: 'えび', mock: true }, await transparentAsset());
    s.p.host.setArtStyle({ ...styleFromSample('felt')!, anchorAssetId: anchor });
    await s.p.settle();
    s.h.start();
    const a = s.p.guests[0].request('たまご', 'participant:C');
    expect(await until(() => ended(s.p, a))).toBe(true);
    expect(asked).toEqual([]);
    expect(painterCalls(s.f).flatMap(refsOf)).toHaveLength(1);
    s.p.host.removeAsset(anchor);
    await s.p.settle();
    expect(s.p.host.artStyle.value).toMatchObject({ sampleId: 'felt' });
    expect(s.p.host.artStyle.value?.anchorAssetId).toBeUndefined();
    const b = s.p.guests[0].request('たまご', 'participant:C');
    expect(await until(() => ended(s.p, b))).toBe(true);
    expect(reqOf(s.p, b)?.status).toBe('done');
    expect(asked).toEqual(['felt']);
  });

  it('練習用の役: 18 のタッチのどれを選んでも、COMPANION で絵が返る', { timeout: 60_000 }, async () => {
    const s = await room({ keys: ['mock', 'mock'], deps: { loadSample: async () => sampleUrl() } });
    s.h.start();
    for (const st of ART_STYLES) {
      s.p.host.setArtStyle(styleFromSample(st.id));
      await s.p.settle();
      const id = s.p.guests[0].request('えびとたまご', 'sticker');
      expect(await until(() => ended(s.p, id), 10_000)).toBe(true);
      const o = s.p.host.options.value[id];
      expect(reqOf(s.p, id)?.status, st.id).toBe('done');
      expect(o.cards).toHaveLength(2);
      expect(o.cards.every((c) => c.kind === 'image' && c.style?.label === st.label)).toBe(true);
    }
  });
});

describe('練習用の読みとり役とタッチ', () => {
  it('タッチなし: NEW を 3 つ、group は 3 つともちがい、ひとつは solid', () => {
    for (const text of ['まぐろのイラストがほしい', 'えび', 'たまご', 'のれん', 'お茶', 'いくら']) {
      const plan = mockPlan({ request: { text, target: 'sticker' } });
      expect(plan.art.map((a) => a.job)).toEqual(['NEW', 'NEW', 'NEW']);
      const groups = plan.art.map((a) => ART_REPERTOIRE.find((r) => r.label === a.styleLabel)!.group);
      expect(new Set(groups).size).toBe(3);
      expect(groups).toContain('solid');
    }
    expect(threeApart('x')).toHaveLength(3);
  });

  it('タッチあり: COMPANION で、styleLabel はそのタッチ', () => {
    const st = styleFromSample('clay')!;
    const plan = mockPlan({ request: { text: 'えびとたまご', target: 'sticker' }, design: { artStyle: { label: st.label, promptEn: st.promptEn } } });
    expect(plan.art.map((a) => [a.job, a.styleLabel])).toEqual([
      ['COMPANION', 'ねんど'],
      ['COMPANION', 'ねんど'],
    ]);
  });
});

describe('タッチの棚の口（styles.ts）', () => {
  const dir = new URL('../../public/art-styles/', import.meta.url);
  it('ART_REPERTOIRE と見本の絵が 1 対 1（足りない・余るがない）', () => {
    const ids = ART_REPERTOIRE.map((r) => r.id).sort();
    expect(ids).toHaveLength(18);
    expect(new Set(ids).size).toBe(18);
    const thumbs = readdirSync(dir).filter((f) => f.endsWith('.webp')).map((f) => f.replace(/\.webp$/, '')).sort();
    const refs = readdirSync(new URL('ref/', dir)).filter((f) => f.endsWith('.webp')).map((f) => f.replace(/\.webp$/, '')).sort();
    expect(thumbs).toEqual(ids);
    expect(refs).toEqual(ids);
    expect(readdirSync(dir).filter((f) => !f.endsWith('.webp') && f !== 'ref')).toEqual([]);
  });

  it('ART_STYLES: id・名前・分け方・URL（BASE_URL から組む）', () => {
    expect(ART_STYLES).toHaveLength(18);
    for (const s of ART_STYLES) {
      const r = ART_REPERTOIRE.find((x) => x.id === s.id)!;
      expect(s).toEqual({ id: r.id, label: r.label, group: r.group, thumb: sampleThumbUrl(r.id), ref: sampleRefUrl(r.id) });
      expect(s.thumb).toBe(`${import.meta.env.BASE_URL}art-styles/${s.id}.webp`);
      expect(s.ref).toBe(`${import.meta.env.BASE_URL}art-styles/ref/${s.id}.webp`);
      expect(ART_GROUPS.some((g) => g.id === s.group)).toBe(true);
      expect(isSampleId(s.id)).toBe(true);
    }
  });

  it('styleFromSample は setArtStyle にそのまま渡せる形。知らない id は null', () => {
    const r = ART_REPERTOIRE[4];
    expect(styleFromSample(r.id)).toEqual({ label: r.label, promptEn: r.style, sampleId: r.id });
    expect(styleFromSample('nope')).toBeNull();
    expect(styleFromSample('../x')).toBeNull();
    expect(isSampleId('CLAY')).toBe(false);
  });

  it('読みとり役の型番は prompts.ts のもの（ここに書かない）', () => {
    expect(READER.model).toMatch(/^claude-/);
  });
});

describe('進みぐあい', () => {
  it('NOTE.drawing の文から、描き終えた数と全体の数を値で取り出せる', () => {
    expect(NOTE.drawing(1, 3)).toBe('描いています（1/3）');
    expect(drawingProgress(NOTE.drawing(2, 4))).toEqual({ done: 2, all: 4 });
    expect(drawingProgress(NOTE.reading)).toBeNull();
    expect(drawingProgress(undefined)).toBeNull();
  });

  it('描いているあいだ work.ts が書く進みぐあいの文は、どれも drawingProgress で読める', async () => {
    const notes: string[] = [];
    const { p } = await room({ reader: () => readerOk(artPlan([job(), job(), job()])) });
    const orig = p.host.updateRequest.bind(p.host);
    (p.host as { updateRequest: typeof orig }).updateRequest = (rid, patch) => {
      if (patch.note) notes.push(patch.note);
      orig(rid, patch);
    };
    const id = p.guests[0].request('まぐろ', 'participant:A');
    expect(await until(() => ended(p, id))).toBe(true);
    const drawing = notes.filter((n) => n !== NOTE.reading && n !== NOTE.thinking && n !== NOTE.checking);
    expect(drawing.length).toBeGreaterThanOrEqual(2);
    expect(drawing.map((n) => drawingProgress(n))).toEqual(drawing.map((_, i) => ({ done: i, all: 3 })));
  });
});
