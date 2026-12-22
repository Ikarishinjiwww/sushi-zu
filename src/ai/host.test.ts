import { computed } from '@preact/signals';
import { afterEach, describe, expect, it } from 'vitest';
import type { AiRequest, HelperHost } from '../contracts/ai.ts';
import { contrast, sanitizeTheme } from '../contracts/design.ts';
import type { DesignState } from '../contracts/design.ts';
import { THEMES } from '../presets/themes.ts';
import { party, sleep, tinyImages } from '../store/testkit.ts';
import type { Party } from '../store/testkit.ts';
import { SAY, SELF_TEST_SAY } from './errors.ts';
import { DEFAULT_TUNING, createHelperHost } from './index.ts';
import type { HelperDeps, HelperTuning } from './index.ts';
import { mockPicture } from './mock.ts';
import { IMAGE_LABELS, PAINTER, READER, READER_REVIEW } from './prompts.ts';
import { ANTHROPIC_URL, OPENAI_URL, REMINDER } from './services.ts';
import { SETTINGS_KEY } from './vault.ts';
import { NOTE, sayPartial } from './work.ts';
import {
  artPlan,
  fakeCutout,
  fakeFetch,
  fakeProbe,
  hang,
  job,
  memoryStorage,
  painterOk,
  readerOk,
  respond,
  themesPlan,
  until,
} from './testing.ts';
import type { Call } from './testing.ts';

const FAST: Partial<HelperTuning> = {
  readerTimeoutMs: 400,
  painterTimeoutMs: 400,
  selfTestTimeoutMs: 300,
  backoffMs: 5,
  retryAfterCapMs: 30,
  heartbeatMs: 40,
  staleMs: 60_000,
  mockSpeed: 0.01,
  pointedWaitMs: 30,
};

let PIC = '';
const pic = async () => (PIC ||= await mockPicture('test picture #b5452c #17233f', 64));

const open: { p: Party; helpers: HelperHost[] }[] = [];
afterEach(() => {
  for (const o of open.splice(0)) {
    o.helpers.forEach((h) => h.destroy());
    o.p.destroy();
  }
});

interface Setup {
  p: Party;
  helper: HelperHost;
  storage: ReturnType<typeof memoryStorage>;
  f: ReturnType<typeof fakeFetch> | null;
  cutout: ReturnType<typeof fakeCutout>;
}

async function setup(
  route: ((call: Call, n: number) => Response | Promise<Response>) | null,
  o: { keys?: [string, string]; deps?: Partial<HelperDeps>; tuning?: Partial<HelperTuning>; start?: boolean; guests?: number } = {},
): Promise<Setup> {
  const p = await party(o.guests ?? 1);
  const storage = memoryStorage();
  const keys = o.keys ?? ['ak-test-0000', 'ok-test-0000'];
  storage.setItem(SETTINGS_KEY, JSON.stringify({ anthropicKey: keys[0], openaiKey: keys[1], enabled: true }));
  const f = route ? fakeFetch(route) : null;
  const cutout = fakeCutout();
  const helper = createHelperHost({ store: p.host, cutout, storage, fetch: f?.fn, tuning: { ...FAST, ...o.tuning }, ...o.deps });
  open.push({ p, helpers: [helper] });
  if (o.start !== false) helper.start();
  return { p, helper, storage, f, cutout };
}

const reqOf = (p: Party, id: string): AiRequest | undefined => p.host.requests.value.find((r) => r.id === id);
const guestReq = (p: Party, id: string): AiRequest | undefined => p.guests[0].requests.value.find((r) => r.id === id);
const ended = (p: Party, id: string) => {
  const r = reqOf(p, id);
  return !!r && (r.status === 'done' || r.status === 'error');
};

/** 読みとりの返事と、描き役の返事を決める道具 */
function router(o: { reader?: (call: Call, n: number) => Response | Promise<Response>; painter?: (call: Call, n: number) => Response | Promise<Response> }) {
  let rn = 0;
  let pn = 0;
  return async (call: Call): Promise<Response> => {
    if (call.url === ANTHROPIC_URL) return o.reader ? o.reader(call, ++rn) : readerOk(themesPlan(3));
    if (call.url === OPENAI_URL) return o.painter ? o.painter(call, ++pn) : painterOk(await pic());
    if (call.url.startsWith('https://api.anthropic.com/v1/models')) return respond({ data: [{ id: READER.model }], has_more: false });
    if (call.url.startsWith('https://api.openai.com/v1/models')) return respond({ data: [{ id: PAINTER.model }] });
    return respond({}, 404);
  };
}

const userText = (c: Call): string => {
  const msgs = (c.body?.messages ?? []) as { content: { type: string; text?: string }[] | string }[];
  const first = msgs[0]?.content;
  return Array.isArray(first) ? (first.find((b) => b.type === 'text')?.text ?? '') : '';
};
/** ホストが書いた note を順に集める */
function watchNotes(p: Party): string[] {
  const notes: string[] = [];
  const orig = p.host.updateRequest.bind(p.host);
  (p.host as { updateRequest: typeof orig }).updateRequest = (id, patch) => {
    if (patch.note) notes.push(patch.note);
    orig(id, patch);
  };
  return notes;
}
const situationOf = (c: Call) => JSON.parse(userText(c).replace(REMINDER, ''));

// ─────────────────────────────────────────────

describe('練習用の役（mock）で、メンバー → 進行役 → メンバー', () => {
  it('見た目・絵・絵の直し・おまかせ が、メンバーの画面にカードと絵で届く', { timeout: 40_000 }, async () => {
    const { p } = await setup(null, { keys: ['mock', 'mock'], tuning: { readerTimeoutMs: 10_000, painterTimeoutMs: 10_000 } });
    const g = p.guests[0];
    await p.settle();
    const look = g.request('もっとあったかい感じにして', 'theme');
    expect(await until(() => guestReq(p, look)?.status === "done", 10_000)).toBe(true);
    const opts = g.options.value[look];
    expect(opts.cards).toHaveLength(3);
    for (const c of opts.cards) {
      expect(c.kind).toBe('theme');
      if (c.kind === 'theme') expect(sanitizeTheme(c.tokens, THEMES[0])).toEqual(c.tokens);
    }
    // 少しうすくした強調色は、基準の色に戻されずに、色味を残して手直しされる
    const t1 = opts.cards[1].kind === 'theme' ? opts.cards[1].tokens : null;
    expect(t1 && contrast(t1.palette.accent, t1.palette.paper)).toBeGreaterThanOrEqual(3);

    const art = g.request('まぐろの絵がほしい', 'participant:A');
    expect(await until(() => guestReq(p, art)?.status === 'done', 10_000)).toBe(true);
    const ao = g.options.value[art];
    expect(ao.cards.length).toBe(3);
    expect(ao.cards.every((c) => c.kind === 'image' && g.assets.value.some((a) => a.id === c.assetId && a.reqId === art))).toBe(true);

    const first = ao.cards[0].kind === 'image' ? ao.cards[0].assetId : '';
    const edit = g.request('線をもっと太くして', 'participant:A', { about: { assetId: first } });
    expect(await until(() => guestReq(p, edit)?.status === "done", 10_000)).toBe(true);
    expect(g.options.value[edit].cards.length).toBe(3);

    const omakase = g.request('', 'theme');
    expect(await until(() => guestReq(p, omakase)?.status === "done", 10_000)).toBe(true);
    expect(g.options.value[omakase].cards).toHaveLength(3);
    expect(g.assets.value.length).toBe(6);
  });

  it('文字を変えるたのみは、ことわりのカード', async () => {
    const { p } = await setup(null, { keys: ['mock', 'mock'] });
    const id = p.guests[0].request('題目を変えて', 'theme');
    expect(await until(() => guestReq(p, id)?.status === "done", 10_000)).toBe(true);
    const o = p.guests[0].options.value[id];
    expect(o.refused).toBe(true);
    expect(o.cards.every((c) => c.kind === 'choice')).toBe(true);
  });
});

describe('受けつけ', () => {
  it('古い順に、同時に 3 つまで（待っているものには「順番を待っています」）。外を呼ぶ前に working にしている', async () => {
    const order: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    let statusAtCall: string[] = [];
    const s = await setup(null, { start: false });
    const { p } = s;
    const route = router({
      reader: async (call) => {
        const t = situationOf(call).request.text as string;
        order.push(t);
        const id = p.host.requests.value.find((r) => r.text === t)?.id;
        statusAtCall.push(id ? (reqOf(p, id)?.status ?? '?') : '?');
        await gate;
        return readerOk(themesPlan(3));
      },
    });
    s.helper.destroy();
    const f = fakeFetch(route);
    const helper = createHelperHost({ store: p.host, cutout: s.cutout, storage: s.storage, fetch: f.fn, tuning: FAST });
    open[open.length - 1].helpers.push(helper);
    const ids: string[] = [];
    for (const t of ['いち', 'に', 'さん', 'よん']) {
      ids.push(p.guests[0].request(t, 'theme'));
      await sleep(3);
    }
    await p.settle();
    helper.start();
    await until(() => order.length >= 3);
    await sleep(30);
    expect(order).toEqual(['いち', 'に', 'さん']);
    expect(reqOf(p, ids[3])?.status).toBe('queued');
    expect(reqOf(p, ids[3])?.note).toBe(NOTE.waiting);
    release();
    expect(await until(() => ids.every((id) => ended(p, id)), 4000)).toBe(true);
    expect(order).toEqual(['いち', 'に', 'さん', 'よん']);
    expect(statusAtCall.every((x) => x === 'working')).toBe(true);
    expect(f.maxLive.reader).toBeLessThanOrEqual(3);
    statusAtCall = [];
  });

  it('描き役は全体で同時に 4 枚まで', async () => {
    const { p, f } = await setup(
      router({
        reader: () => readerOk(artPlan([job(), job(), job(), job()])),
        painter: async () => {
          await sleep(25);
          return painterOk(await pic());
        },
      }),
    );
    const a = p.guests[0].request('すしを4つ', 'sticker');
    const b = p.guests[0].request('すしをもう4つ', 'sticker');
    expect(await until(() => ended(p, a) && ended(p, b), 5000)).toBe(true);
    expect(f!.calls.filter((c) => c.url === OPENAI_URL)).toHaveLength(8);
    expect(f!.maxLive.painter).toBeLessThanOrEqual(4);
    expect(f!.maxLive.painter).toBeGreaterThanOrEqual(3);
    expect(reqOf(p, a)?.status).toBe('done');
    expect(p.host.assets.value.length).toBe(8);
  });

  it('同じたのみごとを 2 回やらない（状態が何度変わっても）', async () => {
    const { p, f } = await setup(router({ reader: async () => (await sleep(30), readerOk(themesPlan(3))) }));
    const id = p.guests[0].request('あかるく', 'theme');
    for (let i = 0; i < 10; i += 1) {
      p.host.updateRequest(id, { note: `x${i}` });
      await sleep(2);
    }
    expect(await until(() => ended(p, id))).toBe(true);
    await sleep(50);
    expect(f!.calls.filter((c) => c.url === ANTHROPIC_URL)).toHaveLength(1);
  });

  it('ホストでなければ、何もしない', async () => {
    const p = await party(1);
    const f = fakeFetch(router({}));
    const storage = memoryStorage();
    storage.setItem(SETTINGS_KEY, JSON.stringify({ anthropicKey: 'a', openaiKey: 'b' }));
    const h = createHelperHost({ store: p.guests[0], cutout: fakeCutout(), storage, fetch: f.fn, tuning: FAST });
    open.push({ p, helpers: [h] });
    h.start();
    const id = p.guests[0].request('あかるく', 'theme');
    await sleep(80);
    expect(f.calls).toHaveLength(0);
    expect(guestReq(p, id)?.status).toBe('queued');
    expect(h.state.value).toBe('off');
  });

  it('鍵が無ければ needs-keys で、受けない。入れたら受ける', async () => {
    const { p, helper, f } = await setup(router({}), { keys: ['', ''] });
    const id = p.guests[0].request('あかるく', 'theme');
    await sleep(50);
    expect(helper.state.value).toBe('needs-keys');
    expect(f!.calls).toHaveLength(0);
    helper.saveSettings({ anthropicKey: '  ak-x \n', openaiKey: 'ok-y' });
    expect(helper.settings.value.anthropicKey).toBe('ak-x');
    expect(await until(() => reqOf(p, id)?.status === 'done')).toBe(true);
    expect(helper.state.value).toBe('ready');
  });

  it('読みこみ直しで working のまま残ったもの: 3 分より古ければ error、新しければ 1 回だけやり直す', async () => {
    const s = await setup(router({}), { start: false });
    const { p } = s;
    const fresh = p.guests[0].request('あたらしい', 'theme');
    const stale = p.guests[0].request('ふるい', 'theme');
    await p.settle();
    p.host.updateRequest(fresh, { status: 'working', note: NOTE.reading });
    p.host.updateRequest(stale, { status: 'working', note: NOTE.reading });
    // 古いほうは、前のページが 4 分前に受けたことにする
    s.storage.setItem('sushi-studio.helper.resume.v1', JSON.stringify({ claimed: { [stale]: Date.now() - 4 * 60_000, [fresh]: Date.now() - 1000 }, resumed: {} }));
    await p.settle();
    s.helper.start();
    expect(await until(() => ended(p, fresh) && ended(p, stale))).toBe(true);
    expect(reqOf(p, stale)?.status).toBe('error');
    expect(reqOf(p, stale)?.error).toBe(SAY.stopped);
    expect(reqOf(p, fresh)?.status).toBe('done');
    expect(s.f!.calls.filter((c) => c.url === ANTHROPIC_URL)).toHaveLength(1);
  });

  it('やり直しの途中でまた読みこみ直したら、2 回目は続けずに error', async () => {
    const s = await setup(router({}), { start: false });
    const { p } = s;
    const id = p.guests[0].request('もういちど', 'theme');
    await p.settle();
    p.host.updateRequest(id, { status: 'working' });
    s.storage.setItem('sushi-studio.helper.resume.v1', JSON.stringify({ claimed: { [id]: Date.now() - 1000 }, resumed: { [id]: Date.now() - 900 } }));
    s.helper.start();
    expect(await until(() => ended(p, id))).toBe(true);
    expect(reqOf(p, id)?.status).toBe('error');
    expect(s.f!.calls).toHaveLength(0);
  });

  it('受けつけを止めていたあいだにたまった、3 分より古いたのみごとは、まとめて処理せず「時間がたった」で返す', async () => {
    // 直しの波で見つかったこと: 15 分まで受けていたので、止めていた間の 10 件を、始めた瞬間に順に全部処理していた
    expect(DEFAULT_TUNING.queuedMaxAgeMs).toBe(3 * 60_000);
    const p = await party(1);
    const storage = memoryStorage();
    storage.setItem(SETTINGS_KEY, JSON.stringify({ anthropicKey: 'ak-test-0000', openaiKey: 'ok-test-0000', enabled: true }));
    const f = fakeFetch(router({}));
    const ago: Record<string, number> = {};
    // 進行役から見たたのみごとの時刻だけを前にずらす（出したのが何分前か、を作る）
    const shifted = computed(() => p.host.requests.value.map((r) => (ago[r.id] ? { ...r, at: r.at - ago[r.id]! } : r)));
    const store = new Proxy(p.host, { get: (t, k) => (k === 'requests' ? shifted : Reflect.get(t, k)) });
    const helper = createHelperHost({ store, cutout: fakeCutout(), storage, fetch: f.fn, tuning: { ...FAST, queuedMaxAgeMs: DEFAULT_TUNING.queuedMaxAgeMs } });
    open.push({ p, helpers: [helper] });
    const old = p.guests[0].request('ふるい', 'theme');
    const fresh = p.guests[0].request('あたらしい', 'theme');
    ago[old] = 3 * 60_000 + 5_000;
    ago[fresh] = 2 * 60_000;
    await p.settle();
    helper.start();
    expect(await until(() => ended(p, old) && ended(p, fresh))).toBe(true);
    expect(reqOf(p, old)?.status).toBe('error');
    expect(reqOf(p, old)?.error).toBe(SAY.expired);
    expect(reqOf(p, fresh)?.status).toBe('done');
    expect(f.calls.filter((c) => c.url === ANTHROPIC_URL)).toHaveLength(1);
  });

  it('止めたあとは新しく受けない。進んでいるものは最後まで', async () => {
    const { p, helper, f } = await setup(router({ reader: async () => (await sleep(40), readerOk(themesPlan(3))) }));
    const a = p.guests[0].request('ひとつめ', 'theme');
    await until(() => reqOf(p, a)?.status === 'working');
    helper.stop();
    const b = p.guests[0].request('ふたつめ', 'theme');
    expect(await until(() => ended(p, a))).toBe(true);
    expect(reqOf(p, a)?.status).toBe('done');
    await sleep(60);
    expect(reqOf(p, b)?.status).toBe('queued');
    expect(f!.calls).toHaveLength(1);
    expect(helper.state.value).toBe('off');
  });
});

describe('受けつけ中の印', () => {
  it('始めると書き、10 秒（ここでは 40ms）ごとに書き、止めると消す', async () => {
    const s = await setup(router({}), { start: false });
    const beats: boolean[] = [];
    const orig = s.p.host.beatHelper.bind(s.p.host);
    (s.p.host as { beatHelper: (a: boolean) => void }).beatHelper = (a: boolean) => {
      beats.push(a);
      orig(a);
    };
    s.helper.start();
    expect(beats).toEqual([true]);
    await sleep(130);
    expect(beats.filter((b) => b).length).toBeGreaterThanOrEqual(3);
    await until(() => s.p.guests[0].helperAlive.value);
    s.helper.stop();
    expect(beats[beats.length - 1]).toBe(false);
    const n = beats.length;
    await sleep(100);
    expect(beats.length).toBe(n);
    s.helper.start();
    expect(beats[beats.length - 1]).toBe(true);
    s.helper.destroy();
    expect(beats[beats.length - 1]).toBe(false);
    await sleep(100);
    expect(beats[beats.length - 1]).toBe(false);
  });

  it('pagehide で消し、bfcache から戻ったら付け直す', async () => {
    const w = new EventTarget();
    (globalThis as { window?: unknown }).window = w;
    try {
      const s = await setup(router({}), { start: false });
      const beats: boolean[] = [];
      const orig = s.p.host.beatHelper.bind(s.p.host);
      (s.p.host as { beatHelper: (a: boolean) => void }).beatHelper = (a: boolean) => {
        beats.push(a);
        orig(a);
      };
      s.helper.start();
      w.dispatchEvent(new Event('pagehide'));
      expect(beats).toEqual([true, false]);
      const show = new Event('pageshow') as Event & { persisted?: boolean };
      Object.defineProperty(show, 'persisted', { value: true });
      w.dispatchEvent(show);
      expect(beats).toEqual([true, false, true]);
      s.helper.destroy();
      w.dispatchEvent(new Event('pagehide'));
      expect(beats[beats.length - 1]).toBe(false);
    } finally {
      delete (globalThis as { window?: unknown }).window;
    }
  });
});

describe('見た目の案', () => {
  it('3 つでなければ、追いの一言をつけて 1 回だけたのみ直す。それでも足りなければ、ある分だけ', async () => {
    const { p, f } = await setup(router({ reader: () => readerOk(themesPlan(2)) }));
    const id = p.guests[0].request('しずかに', 'theme');
    expect(await until(() => ended(p, id))).toBe(true);
    const calls = f!.calls.filter((c) => c.url === ANTHROPIC_URL);
    expect(calls).toHaveLength(2);
    expect(userText(calls[0]).endsWith(REMINDER)).toBe(false);
    expect(userText(calls[1]).endsWith(REMINDER)).toBe(true);
    expect(p.host.options.value[id].cards).toHaveLength(2);
  });

  it('2 回ともこわれていたら error（やさしい一文）', async () => {
    const { p } = await setup(router({ reader: () => readerOk('ごめん、わからない') }));
    const id = p.guests[0].request('しずかに', 'theme');
    expect(await until(() => ended(p, id))).toBe(true);
    expect(reqOf(p, id)).toMatchObject({ status: 'error', error: SAY['bad-answer'] });
  });

  it('途中で切れた返事（max_tokens）はたのみ直す', async () => {
    const { p, f } = await setup(router({ reader: (_, n) => (n === 1 ? readerOk('{"kind":"the', 'max_tokens') : readerOk(themesPlan(3))) }));
    const id = p.guests[0].request('しずかに', 'theme');
    expect(await until(() => ended(p, id))).toBe(true);
    expect(reqOf(p, id)?.status).toBe('done');
    expect(f!.calls).toHaveLength(2);
  });

  it('id・名前・文字数・大きさ（0.05 きざみ、範囲内、今と同じなら付けない）', async () => {
    const long = 'とてもながいなまえのあん';
    const plan = themesPlan(3);
    plan.say = 'これは二十四字をこえるとても長いひとことでカードの上に出すには長すぎる';
    plan.themes[0] = { ...plan.themes[0], label: long, hint: 'あ'.repeat(50), typeScale: 1.13, figureMaxScale: 2 };
    plan.themes[1] = { ...plan.themes[1], typeScale: 0.5 };
    plan.themes[2] = { ...plan.themes[2], typeScale: 0, figureMaxScale: 0 };
    const { p } = await setup(router({ reader: () => readerOk(plan) }));
    const id = p.guests[0].request('文字を大きく', 'theme');
    expect(await until(() => ended(p, id))).toBe(true);
    const o = p.host.options.value[id];
    expect(Array.from(o.say).length).toBeLessThanOrEqual(24);
    const [a, b, c] = o.cards;
    if (a.kind !== 'theme' || b.kind !== 'theme' || c.kind !== 'theme') throw new Error('kind');
    expect(a.tokens.id).toBe(`x-${id}-0`);
    expect(Array.from(a.label).length).toBeLessThanOrEqual(10);
    expect(Array.from(a.hint ?? '').length).toBeLessThanOrEqual(30);
    expect(a.typeScale).toBe(1.15);
    expect(a.figureMaxScale).toBe(1.3 === p.host.design.value.figure.maxScale ? undefined : 1.3);
    expect(b.typeScale).toBe(0.85);
    expect(c.typeScale).toBeUndefined();
    expect(c.figureMaxScale).toBeUndefined();
  });

  it('紙からはみ出す案は、文字を下げる。上げた案ははみ出したら上げをやめる', async () => {
    // いまの見た目（倍率 1.0、余白 1.0）はおさまる紙。倍率を上げるか、余白を広げると、はみ出す
    const probe = fakeProbe({
      overflow: (d: DesignState) => (d.type.scale > 1.01 ? 300 : d.theme.density > 1.05 && d.type.scale > 0.96 ? 200 : -50),
    });
    const plan = themesPlan(3);
    plan.themes[0].typeScale = 1.1;
    plan.themes[1].tokens.density = 1.1;
    const { p } = await setup(router({ reader: () => readerOk(plan) }), { deps: { probe } });
    const id = p.guests[0].request('文字を大きく', 'theme');
    expect(await until(() => ended(p, id))).toBe(true);
    const [a, b, c] = p.host.options.value[id].cards;
    if (a.kind !== 'theme' || b.kind !== 'theme' || c.kind !== 'theme') throw new Error('kind');
    expect(a.typeScale).toBeUndefined(); // 上げをやめて、いまのまま
    expect(b.typeScale).toBe(0.95); // 1 段下げる
    expect(c.typeScale).toBeUndefined();
  });

  it('いまの見た目がもうはみ出しているときは、それより増えた分だけを直す（ダミーと本物の長さのちがいを持ちこまない）', async () => {
    const probe = fakeProbe({ overflow: (d: DesignState) => (d.theme.density > 1.05 ? 400 : 90) });
    const plan = themesPlan(3);
    plan.themes[1].tokens.density = 1.1;
    const { p } = await setup(router({ reader: () => readerOk(plan) }), { deps: { probe } });
    const id = p.guests[0].request('あったかく', 'theme');
    expect(await until(() => ended(p, id))).toBe(true);
    const [a, b] = p.host.options.value[id].cards;
    if (a.kind !== 'theme' || b.kind !== 'theme') throw new Error('kind');
    expect(a.typeScale).toBeUndefined();
    expect(b.typeScale).toBe(0.85); // 下限まで下げても増えた分は消えない
  });

  it('絵が 3 枚あれば見直しを 1 回。見直しの答えを使う', async () => {
    const probe = fakeProbe();
    const second = themesPlan(3);
    second.themes = second.themes.map((t, i) => ({ ...t, label: `直し${i}` }));
    const { p, f } = await setup(router({ reader: (_, n) => readerOk(n === 1 ? themesPlan(3) : second) }), { deps: { probe } });
    const notes = watchNotes(p);
    const id = p.guests[0].request('あったかく', 'theme');
    expect(await until(() => ended(p, id))).toBe(true);
    const calls = f!.calls.filter((c) => c.url === ANTHROPIC_URL);
    expect(calls).toHaveLength(2);
    // 1 回目: ポスターの絵が 1 枚。2 回目: 1 回目の質問・答え・見直しの一言と 3 枚
    const m1 = calls[0].body!.messages as { content: { type: string }[] }[];
    expect(m1[0].content.filter((b) => b.type === 'image')).toHaveLength(1);
    const m2 = calls[1].body!.messages as { role: string; content: unknown }[];
    expect(m2.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    const last = m2[2].content as { type: string; text?: string }[];
    expect(last[0].text).toBe(READER_REVIEW);
    expect(last.filter((b) => b.type === 'image')).toHaveLength(3);
    expect(p.host.options.value[id].cards.map((c) => c.label)).toEqual(['直し0', '直し1', '直し2']);
    expect(notes).toContain(NOTE.thinking);
    expect(notes).toContain(NOTE.checking);
  });

  it('見直しがこけた・こわれていたら、最初の答えを使う', async () => {
    for (const bad of [() => respond({}, 500), () => readerOk('???')]) {
      const { p } = await setup(router({ reader: (_, n) => (n === 1 ? readerOk(themesPlan(3)) : bad()) }), { deps: { probe: fakeProbe() } });
      const id = p.guests[0].request('あったかく', 'theme');
      expect(await until(() => ended(p, id))).toBe(true);
      expect(reqOf(p, id)?.status).toBe('done');
      expect(p.host.options.value[id].cards.map((c) => c.label)).toEqual(['案1', '案2', '案3']);
    }
  });

  it('引きもどした案（about.card）の色を、いまの見た目として渡す', async () => {
    const { p, f } = await setup(router({}));
    const first = p.guests[0].request('あったかく', 'theme');
    expect(await until(() => ended(p, first))).toBe(true);
    const card = p.host.options.value[first].cards[0];
    const next = p.guests[0].request('もう少しあたたかく', 'theme', { about: { card: { reqId: first, index: 0 } } });
    expect(await until(() => ended(p, next))).toBe(true);
    const sit = situationOf(f!.calls.filter((c) => c.url === ANTHROPIC_URL)[1]);
    expect(card.kind === 'theme' && sit.design.theme.palette).toEqual(card.kind === 'theme' ? card.tokens.palette : null);
    expect(sit.design.themeName).toBe(card.kind === 'theme' ? card.tokens.name : '');
    expect(sit.request.about.card).toEqual({ reqId: first, index: 0 });
  });

  it('指さした部分（about.part）は partTokens を添える', async () => {
    const { p, f } = await setup(router({}));
    const id = p.guests[0].request('', 'theme', { about: { part: 'heading' } });
    expect(await until(() => ended(p, id))).toBe(true);
    const sit = situationOf(f!.calls[0]);
    expect(sit.partTokens.tokens).toContain('fonts.heading');
    expect(sit.request.about.part).toBe('heading');
    expect(sit.design.metrics).toBeNull();
  });

  it('色が少し足りない案は、色味を残して直す（基準の色に戻さない）', async () => {
    const plan = themesPlan(3);
    const t = plan.themes[0].tokens;
    t.palette = { ...t.palette, ink: '#6a5a70', accent: '#e0a080' };
    const { p } = await setup(router({ reader: () => readerOk(plan) }));
    const id = p.guests[0].request('やわらかく', 'theme');
    expect(await until(() => ended(p, id))).toBe(true);
    const c = p.host.options.value[id].cards[0];
    if (c.kind !== 'theme') throw new Error('kind');
    expect(c.tokens.palette.ink).not.toBe(THEMES[0].palette.ink);
    expect(c.tokens.palette.ink).not.toBe('#6a5a70');
    expect(contrast(c.tokens.palette.ink, c.tokens.palette.paper)).toBeGreaterThanOrEqual(7);
    expect(c.tokens.palette.accent).not.toBe(THEMES[0].palette.accent);
  });
});

describe('絵', () => {
  it('絵の種類ごとに、添える絵が決まっている', async () => {
    const s = await setup(null, { start: false });
    const { p } = s;
    // 見本の絵（ふんいきを決めた絵）と、引きもどす絵
    const anchor = await p.host.addAsset({ kind: 'drawing', label: 'みほん', mock: false }, tinyImages());
    const sketch = await p.host.addAsset({ kind: 'drawing', label: 'らくがき', mock: false }, tinyImages());
    p.host.setArtStyle({ label: 'ふでの線', promptEn: 'Bold sumi-brush', anchorAssetId: anchor });
    await p.settle();
    const jobs = [job({ job: 'NEW' }), job({ job: 'COMPANION' }), job({ job: 'EDIT' }), job({ job: 'FINISH' })];
    const f = fakeFetch(router({ reader: () => readerOk(artPlan(jobs)) }));
    s.helper.destroy();
    const h = createHelperHost({ store: p.host, cutout: s.cutout, storage: s.storage, fetch: f.fn, tuning: FAST });
    open[open.length - 1].helpers.push(h);
    h.start();
    const id = p.guests[0].request('しあげて', 'sticker', { about: { assetId: sketch } });
    expect(await until(() => ended(p, id))).toBe(true);
    expect(reqOf(p, id)?.status).toBe('done');
    const pc = f.calls.filter((c) => c.url === OPENAI_URL);
    const refsOf = (c: Call) => {
      const input = c.body!.input as { content: { type: string; text?: string; image_url?: string }[] }[];
      return { kind: input[0].content[0].text!.split('.')[0], n: input[0].content.filter((x) => x.type === 'input_image').length };
    };
    const got = Object.fromEntries(pc.map((c) => [refsOf(c).kind, refsOf(c).n]));
    // 絵を引きもどしているので、NEW と COMPANION は EDIT として、その絵を渡す
    expect(got).toEqual({ EDIT: 1, FINISH: 2 });
    expect(pc).toHaveLength(4);
    // 作られた絵の、ふんいきの情報
    const cards = p.host.options.value[id].cards;
    expect(cards).toHaveLength(4);
    expect(cards[0]).toMatchObject({ kind: 'image', style: { label: 'ふでの線', promptEn: 'Bold sumi-brush outline' } });
    // ふんいきは自分では決めない
    expect(p.host.artStyle.value?.anchorAssetId).toBe(anchor);
  });

  it('絵を引きもどしたのに NEW / COMPANION が来たら、EDIT にしてその絵を渡す', async () => {
    const s = await setup(null, { start: false });
    const { p } = s;
    const anchor = await p.host.addAsset({ kind: 'drawing', label: 'みほん', mock: false }, tinyImages());
    const target = await p.host.addAsset({ kind: 'request', label: 'まぐろ', mock: true }, tinyImages());
    p.host.setArtStyle({ label: 'ふでの線', promptEn: 'brush', anchorAssetId: anchor });
    await p.settle();
    const f = fakeFetch(router({ reader: () => readerOk(artPlan([job({ job: 'COMPANION' }), job({ job: 'NEW' })])) }));
    s.helper.destroy();
    const h = createHelperHost({ store: p.host, cutout: s.cutout, storage: s.storage, fetch: f.fn, tuning: FAST });
    open[open.length - 1].helpers.push(h);
    h.start();
    const id = p.guests[0].request('線をもっと太くして', 'participant:A', { about: { assetId: target } });
    expect(await until(() => ended(p, id))).toBe(true);
    const kinds = f.calls
      .filter((c) => c.url === OPENAI_URL)
      .map((c) => (c.body!.input as { content: { type: string; text?: string }[] }[])[0].content)
      .map((ct) => [ct[0].text!.split('.')[0], ct.filter((x) => x.type === 'input_image').length]);
    expect(kinds).toEqual([
      ['EDIT', 1],
      ['EDIT', 1],
    ]);
  });

  it('描いている数を note に出す', async () => {
    const { p } = await setup(
      router({ reader: () => readerOk(artPlan([job(), job(), job()])), painter: async () => (await sleep(20), painterOk(await pic())) }),
      { tuning: { maxPainters: 1 } },
    );
    const notes = watchNotes(p);
    const id = p.guests[0].request('まぐろ', 'participant:A');
    expect(await until(() => ended(p, id))).toBe(true);
    expect(notes).toEqual([NOTE.reading, NOTE.thinking, '描いています（0/3）', '描いています（1/3）', '描いています（2/3）', '描いています（3/3）']);
  });

  it('一部だけかけたら、かけた分だけ出して、やさしいひとこと', async () => {
    const { p } = await setup(
      router({ reader: () => readerOk(artPlan([job(), job(), job()])), painter: async (_, n) => (n === 2 ? respond({ error: { code: 'moderation_blocked' } }, 400) : painterOk(await pic())) }),
      { tuning: { maxPainters: 1 } },
    );
    const id = p.guests[0].request('まぐろ', 'participant:A');
    expect(await until(() => ended(p, id))).toBe(true);
    const o = p.host.options.value[id];
    expect(o.cards).toHaveLength(2);
    expect(o.say).toBe(sayPartial(2));
  });

  it('1 枚もかけなければ error（理由が同じならその理由）', async () => {
    const { p } = await setup(router({ reader: () => readerOk(artPlan([job(), job()])), painter: () => respond({ error: { code: 'moderation_blocked' } }, 400) }));
    const id = p.guests[0].request('こわい絵', 'sticker');
    expect(await until(() => ended(p, id))).toBe(true);
    expect(reqOf(p, id)).toMatchObject({ status: 'error', error: SAY['refused-art'] });
    expect(p.host.options.value[id]).toBeUndefined();
  });

  it('直す絵（about.assetId）が消えていたら error「もとの絵が見つからなかった」', async () => {
    const { p } = await setup(router({ reader: () => readerOk(artPlan([job({ job: 'EDIT' })])) }));
    const id = p.guests[0].request('線を太く', 'sticker', { about: { assetId: 'nonexistent0000000' } });
    expect(await until(() => ended(p, id))).toBe(true);
    expect(reqOf(p, id)).toMatchObject({ status: 'error', error: SAY['no-asset'] });
  });
});

describe('失敗の一文', () => {
  const cases: [string, () => Response | Promise<Response>, string, boolean][] = [
    ['401', () => respond({ error: { type: 'authentication_error', message: 'invalid x-api-key' } }, 401), SAY.auth, true],
    ['403', () => respond({}, 403), SAY.permission, true],
    ['404 型番なし', () => respond({ error: { type: 'not_found_error' } }, 404), SAY.permission, true],
    ['400 残高', () => respond({ error: { message: 'Your credit balance is too low' } }, 400), SAY.quota, true],
    ['400', () => respond({ error: { type: 'invalid_request_error' } }, 400), SAY['bad-request'], false],
    ['529 が続く', () => respond({ error: { type: 'overloaded_error' } }, 529), SAY.busy, false],
    ['500 が続く', () => respond({}, 500), SAY.busy, false],
    ['429 が続く', () => respond({}, 429, { 'retry-after': '1' }), SAY.busy, false],
    [
      'つながらない',
      () => {
        throw new TypeError('Failed to fetch');
      },
      SAY.network,
      true,
    ],
    ['ことわり', () => readerOk('', 'refusal'), SAY['refused-text'], false],
  ];
  for (const [name, reader, say, isError] of cases) {
    it(`読みとり: ${name}`, async () => {
      const { p, helper } = await setup(router({ reader }));
      const id = p.guests[0].request('あかるく', 'theme');
      expect(await until(() => ended(p, id), 3000)).toBe(true);
      expect(reqOf(p, id)).toMatchObject({ status: 'error', error: say });
      expect(reqOf(p, id)?.note).toBeUndefined();
      expect(helper.state.value).toBe(isError ? 'error' : 'ready');
    });
  }

  it('時間切れ', async () => {
    const { p } = await setup(router({ reader: (call) => hang(call.signal) }), { tuning: { readerTimeoutMs: 60 } });
    const id = p.guests[0].request('あかるく', 'theme');
    expect(await until(() => ended(p, id), 3000)).toBe(true);
    expect(reqOf(p, id)).toMatchObject({ status: 'error', error: SAY.timeout });
  });

  it('描き役: 401 / 429 残高なし / 混んでいる / 時間切れ', async () => {
    const painters: [() => Response | Promise<Response>, string][] = [
      [() => respond({ error: { code: 'invalid_api_key' } }, 401), SAY.auth],
      [() => respond({ error: { code: 'insufficient_quota', type: 'insufficient_quota' } }, 429), SAY.quota],
      [() => respond({}, 503), SAY.busy],
    ];
    for (const [painter, say] of painters) {
      const { p } = await setup(router({ reader: () => readerOk(artPlan([job()])), painter }));
      const id = p.guests[0].request('まぐろ', 'participant:A');
      expect(await until(() => ended(p, id), 3000)).toBe(true);
      expect(reqOf(p, id)).toMatchObject({ status: 'error', error: say });
    }
  });

  it('つぎにうまくいけば error の状態は消える', async () => {
    let fail = true;
    const { p, helper } = await setup(router({ reader: () => (fail ? respond({}, 401) : readerOk(themesPlan(3))) }));
    const a = p.guests[0].request('あかるく', 'theme');
    expect(await until(() => ended(p, a))).toBe(true);
    expect(helper.state.value).toBe('error');
    fail = false;
    const b = p.guests[0].request('あかるく', 'theme');
    expect(await until(() => ended(p, b))).toBe(true);
    expect(helper.state.value).toBe('ready');
  });
});

describe('どこで止まっても、必ず done か error で終わる', () => {
  type Mode = 'throw' | 'hang';
  /** k 番目に待つところでこける（throw）か、返ってこない（hang → destroy で止める） */
  async function killAt(k: number, mode: Mode, kind: 'theme' | 'art') {
    let n = 0;
    const hit = () => (n += 1) === k;
    const boom = async <T>(signal: AbortSignal | null, go: () => Promise<T>): Promise<T> => {
      if (!hit()) return go();
      if (mode === 'throw') throw new Error('boom');
      await hang(signal);
      return go();
    };
    const p = await party(1);
    const storage = memoryStorage();
    storage.setItem(SETTINGS_KEY, JSON.stringify({ anthropicKey: 'a-key-1', openaiKey: 'o-key-1' }));
    const anchor = await p.host.addAsset({ kind: 'drawing', label: 'みほん', mock: false }, tinyImages());
    p.host.setArtStyle({ label: 'ふでの線', promptEn: 'brush', anchorAssetId: anchor });
    const plan = kind === 'theme' ? themesPlan(3) : artPlan([job({ job: 'COMPANION' }), job({ job: 'EDIT' })]);
    const route = router({ reader: (_, i) => readerOk(i === 1 ? plan : kind === 'theme' ? themesPlan(3) : plan) });
    const f = fakeFetch((call) => boom(call.signal, async () => route(call)));
    const probe0 = fakeProbe();
    const probe = { ...probe0, render: (d: DesignState, o?: { png?: boolean }) => boom(null, () => probe0.render(d, o)) };
    const cut0 = fakeCutout();
    const cutout = { ...cut0, fromImage: (b: Blob) => boom(null, () => cut0.fromImage(b)) };
    const store = p.host;
    const wrapped = Object.create(store) as typeof store;
    wrapped.addAsset = (info, images) => boom(null, () => store.addAsset(info, images));
    wrapped.loadOrig = (id) => boom(null, () => store.loadOrig(id));
    const h = createHelperHost({ store: wrapped, cutout, probe, storage, fetch: f.fn, tuning: FAST });
    open.push({ p, helpers: [h] });
    h.start();
    const id = p.guests[0].request('ためし', kind === 'theme' ? 'theme' : 'sticker', { about: { assetId: anchor } });
    let ok = await until(() => ended(p, id), mode === 'hang' ? 300 : 3000);
    if (!ok && mode === 'hang') {
      h.destroy();
      ok = await until(() => ended(p, id), 2000);
    }
    // カードのない絵を残さない（遅れて届いた絵も片づく）
    await sleep(60);
    const carded = new Set((p.host.options.value[id]?.cards ?? []).flatMap((c) => (c.kind === 'image' ? [c.assetId] : [])));
    const orphans = p.host.assets.value.filter((a) => a.reqId === id && !carded.has(a.id)).length;
    return { ok, n, status: reqOf(p, id)?.status, orphans };
  }

  for (const kind of ['theme', 'art'] as const) {
    for (const mode of ['throw', 'hang'] as const) {
      it(`${kind} / ${mode}`, async () => {
        let k = 1;
        for (; k < 40; k += 1) {
          const r = await killAt(k, mode, kind);
          expect(r.ok, `k=${k}`).toBe(true);
          expect(['done', 'error']).toContain(r.status);
          expect(r.orphans, `k=${k}`).toBe(0);
          if (r.n < k) break; // もう待つところが残っていない
        }
        expect(k).toBeGreaterThan(4);
      }, 60_000);
    }
  }

  it('全体の上限をこえたら止めて error', async () => {
    const cutout = fakeCutout({ hang: true });
    const { p } = await setup(router({ reader: () => readerOk(artPlan([job()])) }), { deps: { cutout }, tuning: { requestDeadlineMs: 120 } });
    const id = p.guests[0].request('まぐろ', 'sticker');
    expect(await until(() => ended(p, id), 2000)).toBe(true);
    expect(reqOf(p, id)).toMatchObject({ status: 'error', error: SAY.timeout });
  });
});

describe('自己診断', () => {
  it('両方つながって、型番がある', async () => {
    const { helper } = await setup(router({}));
    const r = await helper.selfTest();
    expect(r.reader.ok).toBe(true);
    expect(r.painter.ok).toBe(true);
    expect(r.reader.detail).toBeUndefined();
  });
  it('鍵ちがい・つながらない・型番なし', async () => {
    const { helper } = await setup((call) => {
      if (call.url.startsWith('https://api.anthropic.com')) return respond({}, 401);
      throw new TypeError('Failed to fetch');
    });
    const r = await helper.selfTest();
    expect(r.reader).toMatchObject({ ok: false, detail: SELF_TEST_SAY.auth });
    expect(r.painter).toMatchObject({ ok: false, detail: SELF_TEST_SAY.network });
    expect(helper.state.value).toBe('error');
    const { helper: h2 } = await setup(() => respond({ data: [{ id: 'other-model' }] }));
    const r2 = await h2.selfTest();
    expect(r2.reader.ok).toBe(false);
    expect(r2.reader.detail).toBe(SELF_TEST_SAY.noModel);
  });
  it('練習用（mock）', async () => {
    const { helper } = await setup(null, { keys: ['mock', 'mock'] });
    const r = await helper.selfTest();
    expect(r.reader.ok && r.painter.ok).toBe(true);
  });
  it('鍵が無ければ、呼ばずに「鍵が入っていない」', async () => {
    const { helper, f } = await setup(router({}), { keys: ['', 'x'] });
    const r = await helper.selfTest();
    expect(r.reader).toMatchObject({ ok: false, detail: SELF_TEST_SAY.noKey });
    expect(f!.calls.every((c) => !c.url.includes('anthropic'))).toBe(true);
  });
});

describe('設定の置き場', () => {
  it('localStorage がこけても、このタブの中では使える', async () => {
    const p = await party(0);
    const storage = memoryStorage({ throws: true });
    const h = createHelperHost({ store: p.host, cutout: fakeCutout(), storage, fetch: fakeFetch(router({})).fn, tuning: FAST });
    open.push({ p, helpers: [h] });
    h.saveSettings({ anthropicKey: 'a', openaiKey: 'b' });
    expect(h.settings.value).toMatchObject({ anthropicKey: 'a', openaiKey: 'b', enabled: true });
    h.start();
    expect(h.state.value).toBe('ready');
    h.saveSettings({ enabled: false });
    expect(h.state.value).toBe('off');
  });
  it('こわれた値が入っていても読める', async () => {
    const p = await party(0);
    const storage = memoryStorage();
    storage.setItem(SETTINGS_KEY, '{not json');
    const h = createHelperHost({ store: p.host, cutout: fakeCutout(), storage, tuning: FAST });
    open.push({ p, helpers: [h] });
    expect(h.settings.value).toEqual({ anthropicKey: '', openaiKey: '', enabled: true });
    storage.setItem(SETTINGS_KEY, JSON.stringify({ anthropicKey: 42, openaiKey: 'x'.repeat(5000), enabled: 'yes' }));
    const h2 = createHelperHost({ store: p.host, cutout: fakeCutout(), storage, tuning: FAST });
    open[open.length - 1].helpers.push(h2);
    expect(h2.settings.value).toEqual({ anthropicKey: '', openaiKey: '', enabled: true });
  });
});

describe('読みとり役に見せる絵', () => {
  const bigImages = async () => {
    const url = `data:image/png;base64,${await pic()}`;
    return { thumb: url, screen: { mime: 'image/png' as const, data: url, w: 64, h: 64 }, orig: { mime: 'image/png' as const, data: url, w: 64, h: 64 } };
  };
  const blocks = (c: Call) => ((c.body!.messages as { content: { type: string; text?: string }[] }[])[0].content);

  it('見た目: いまのポスターの絵の前に IMAGE_LABELS.poster', async () => {
    const { p, f } = await setup(router({}), { deps: { probe: fakeProbe({ png: true }) } });
    const id = p.guests[0].request('あったかく', 'theme');
    expect(await until(() => ended(p, id))).toBe(true);
    const b = blocks(f!.calls[0]);
    expect(b.map((x) => x.type)).toEqual(['text', 'text', 'image']);
    expect(b[1].text).toBe(IMAGE_LABELS.poster);
  });

  it('絵のたのみごとでは、ポスターは描かない。指さした絵を IMAGE_LABELS.pointed のあとに見せる', async () => {
    const probe = fakeProbe();
    const s = await setup(router({ reader: () => readerOk(artPlan([job({ job: 'EDIT' })])) }), { deps: { probe }, start: false });
    const a = await s.p.host.addAsset({ kind: 'request', label: 'まぐろ', mock: true }, await bigImages());
    await s.p.settle();
    s.helper.start();
    const id = s.p.guests[0].request('線を太く', 'participant:A', { about: { assetId: a } });
    expect(await until(() => ended(s.p, id))).toBe(true);
    const b = blocks(s.f!.calls.find((c) => c.url === ANTHROPIC_URL)!);
    expect(b.map((x) => x.type)).toEqual(['text', 'text', 'image']);
    expect(b[1].text).toBe(IMAGE_LABELS.pointed);
    expect(probe.renders).toHaveLength(0);
  });

  it('見直しの一言のあとの 3 枚には、ラベルを付けない', async () => {
    const { p, f } = await setup(router({}), { deps: { probe: fakeProbe() } });
    const id = p.guests[0].request('あったかく', 'theme');
    expect(await until(() => ended(p, id))).toBe(true);
    const review = f!.calls.filter((c) => c.url === ANTHROPIC_URL)[1];
    const last = (review.body!.messages as { content: { type: string }[] }[])[2].content;
    expect(last.map((x) => x.type)).toEqual(['text', 'image', 'image', 'image']);
  });
});

describe('カードのない絵を残さない', () => {
  it('描いている途中で止めたら、描けた絵はカードにして done。止めたあとに届いた絵は消す', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    let n = 0;
    const { p, helper } = await setup(
      router({
        reader: () => readerOk(artPlan([job({ label: 'いち' }), job({ label: 'に' }), job({ label: 'さん' })])),
        painter: async () => {
          n += 1;
          if (n > 1) await gate;
          return painterOk(await pic());
        },
      }),
      { tuning: { maxPainters: 4 } },
    );
    const store = p.host;
    // 止めたあとに描き役が返してきた絵が保存されるところまで進むように、止める合図を描き役に届けない
    const id = p.guests[0].request('すし', 'sticker');
    expect(await until(() => store.assets.value.some((a) => a.reqId === id))).toBe(true);
    helper.destroy();
    expect(await until(() => ended(p, id))).toBe(true);
    expect(reqOf(p, id)?.status).toBe('done');
    const cards = store.options.value[id].cards;
    expect(cards).toHaveLength(1);
    expect(store.options.value[id].say).toBe(sayPartial(1));
    release();
    await sleep(80);
    const left = store.assets.value.filter((a) => a.reqId === id).map((a) => a.id);
    expect(left).toEqual(cards.map((c) => (c.kind === 'image' ? c.assetId : '')));
  });
});

describe('カードのない絵を残さない（保存が止めたあとに終わる）', () => {
  it('止めたあとに保存が終わった絵は消える', async () => {
    const p = await party(1);
    const storage = memoryStorage();
    storage.setItem(SETTINGS_KEY, JSON.stringify({ anthropicKey: 'a', openaiKey: 'b' }));
    const store = p.host;
    const wrapped = Object.create(store) as typeof store;
    let saving = false;
    wrapped.addAsset = async (info, images) => {
      saving = true;
      const id = await store.addAsset(info, images);
      await sleep(60);
      return id;
    };
    const f = fakeFetch(router({ reader: () => readerOk(artPlan([job()])) }));
    const h = createHelperHost({ store: wrapped, cutout: fakeCutout(), storage, fetch: f.fn, tuning: FAST });
    open.push({ p, helpers: [h] });
    h.start();
    const id = p.guests[0].request('すし', 'sticker');
    expect(await until(() => saving)).toBe(true);
    h.destroy();
    expect(await until(() => ended(p, id))).toBe(true);
    expect(reqOf(p, id)).toMatchObject({ status: 'error', error: SAY.stopped });
    await sleep(120);
    expect(store.assets.value.filter((a) => a.reqId === id)).toHaveLength(0);
  });
});
