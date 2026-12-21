import { describe, expect, it } from 'vitest';
import { AiFailure } from './errors.ts';
import { classify, callJson } from './http.ts';
import { checkPlan, cut, screenText } from './plan.ts';
import { painterImage, readerText } from './services.ts';
import { artPlan, fakeFetch, hang, job, respond, themesPlan } from './testing.ts';

describe('画面に出る文字の安全弁（通しで見つかったこと: 案の名前に「生成り」が出た）', () => {
  it('「生成り」は「きなり」に置きかえる', () => {
    expect(screenText('生成りの紙に藍')).toBe('きなりの紙に藍');
  });
  it('それでも「生成」「AI」「ＡＩ」「モデル」が残る欄は、その欄だけ安全な形にする', () => {
    const p = themesPlan(3);
    p.themes[0].label = '生成りと藍';
    p.themes[0].hint = '生成りの地で、やわらかく';
    p.themes[1].label = 'AIらしい青';
    p.themes[1].hint = 'モデルのおすすめ';
    p.themes[2].label = 'ＡＩ';
    (p as { say: string }).say = '生成した案を 3 つ';
    const c = checkPlan(JSON.stringify(p))!;
    expect(c.plan.themes.map((t) => t.label)).toEqual(['きなりと藍', '案 2', '案 3']);
    expect(c.plan.themes[0].hint).toBe('きなりの地で、やわらかく');
    expect(c.plan.themes[1].hint).toBe('');
    expect(c.plan.say).toBe('');
  });
  it('絵の名前・ふでの名前・えらぶ道も。描き役への英語の注文にはさわらない', () => {
    const p = artPlan([job({ label: 'AIの絵', styleLabel: '生成アート', subject: 'AI generated model, kinari paper' })]);
    const c = checkPlan(JSON.stringify(p))!;
    expect(c.plan.art[0]!.label).toBe('絵 1');
    expect(c.plan.art[0]!.styleLabel).toBe('');
    expect(c.plan.art[0]!.subject).toBe('AI generated model, kinari paper');
    const ch = checkPlan(JSON.stringify({ kind: 'choices', say: 'どちら?', choices: [{ label: 'モデル風', hint: 'AI', followText: 'もっと明るく' }, { label: '生成りで', hint: '', followText: 'きなり' }] }))!;
    expect(ch.plan.choices.map((x) => [x.label, x.hint])).toEqual([['案 1', ''], ['きなりで', '']]);
    expect(ch.plan.choices[0]!.followText).toBe('もっと明るく');
  });
});

describe('checkPlan', () => {
  it('ちょうど 3 つの案は complete', () => {
    const c = checkPlan(JSON.stringify(themesPlan(3)))!;
    expect(c.complete).toBe(true);
    expect(c.plan.themes).toHaveLength(3);
  });
  it('2 つ・4 つは complete でないが、使える', () => {
    for (const n of [2, 4]) {
      const c = checkPlan(JSON.stringify(themesPlan(n)))!;
      expect(c.complete).toBe(false);
      expect(c.usable).toBe(true);
      expect(c.plan.themes.length).toBeLessThanOrEqual(3);
    }
  });
  it('色のこわれた案は捨てる', () => {
    const p = themesPlan(3);
    (p.themes[1].tokens.palette as Record<string, unknown>).ink = 'black';
    const c = checkPlan(JSON.stringify(p))!;
    expect(c.plan.themes).toHaveLength(2);
    expect(c.complete).toBe(false);
  });
  it('JSON でない・知らない kind は null。``` で囲まれていても読む', () => {
    expect(checkPlan('ごめんなさい')).toBeNull();
    expect(checkPlan('{"kind":"poem"}')).toBeNull();
    expect(checkPlan('```json\n' + JSON.stringify(themesPlan(3)) + '\n```')?.complete).toBe(true);
  });
  it('絵の注文: 足りない欄は捨て、4 つまで', () => {
    const p = artPlan([job(), job({ subject: '' }), job({ job: 'DRAW' as never }), job(), job(), job(), job()]);
    const c = checkPlan(JSON.stringify(p))!;
    expect(c.plan.art).toHaveLength(4);
    expect(checkPlan(JSON.stringify(artPlan([])))!.usable).toBe(false);
  });
  it('ことわりは、選べるものが無くても使える', () => {
    expect(checkPlan(JSON.stringify({ kind: 'refuse', say: 'できない', themes: [], art: [], choices: [] }))!.usable).toBe(true);
  });
  it('cut はサロゲートペアを割らない', () => {
    expect(cut('🍣🍣🍣', 2)).toBe('🍣🍣');
    expect(cut('あいう', 5)).toBe('あいう');
  });
});

describe('返事の読み方', () => {
  it('読みとり: text だけをつなぐ。end_turn でなければ bad-answer、refusal は refused-text', () => {
    expect(readerText({ content: [{ type: 'thinking', thinking: 'x' }, { type: 'text', text: '{"a"' }, { type: 'text', text: ':1}' }], stop_reason: 'end_turn' })).toBe('{"a":1}');
    expect(() => readerText({ content: [{ type: 'text', text: '{}' }], stop_reason: 'max_tokens' })).toThrow(AiFailure);
    try {
      readerText({ content: [], stop_reason: 'refusal' });
    } catch (e) {
      expect((e as AiFailure).code).toBe('refused-text');
    }
  });
  it('描き役: image_generation_call の result。無ければ失敗', () => {
    const b64 = 'A'.repeat(200);
    expect(painterImage({ output: [{ type: 'reasoning' }, { type: 'image_generation_call', result: b64 }] })).toBe(b64);
    const codeOf = (j: unknown) => {
      try {
        painterImage(j);
        return 'ok';
      } catch (e) {
        return (e as AiFailure).code;
      }
    };
    expect(codeOf({ output: [{ type: 'image_generation_call', status: 'failed' }] })).toBe('refused-art');
    expect(codeOf({ status: 'failed', error: { code: 'moderation_blocked' }, output: [] })).toBe('refused-art');
    expect(codeOf({ output: [{ type: 'message' }] })).toBe('bad-answer');
  });
});

describe('HTTP の失敗の見分け', () => {
  const c = (service: 'reader' | 'painter', status: number, body: unknown = {}) => classify(service, status, body).code;
  it('状態の番号ごと', () => {
    expect(c('reader', 401)).toBe('auth');
    expect(c('painter', 401)).toBe('auth');
    expect(c('reader', 403)).toBe('permission');
    expect(c('reader', 404)).toBe('permission');
    expect(c('reader', 429)).toBe('busy');
    expect(c('painter', 429, { error: { code: 'insufficient_quota' } })).toBe('quota');
    expect(c('reader', 529)).toBe('busy');
    expect(c('reader', 500)).toBe('busy');
    expect(c('reader', 400, { error: { type: 'invalid_request_error', message: 'Your credit balance is too low' } })).toBe('quota');
    expect(c('reader', 400)).toBe('bad-request');
    expect(c('painter', 400, { error: { code: 'moderation_blocked', message: 'x' } })).toBe('refused-art');
    expect(c('painter', 400, { error: { message: 'Your request was rejected by the safety system.' } })).toBe('refused-art');
    expect(classify('reader', 529, {}).retryable).toBe(true);
    expect(classify('reader', 401, {}).retryable).toBe(false);
  });

  const tune = { timeoutMs: 200, backoffMs: 5, retryAfterCapMs: 60 };
  const run = async (route: Parameters<typeof fakeFetch>[0], signal?: AbortSignal) => {
    const f = fakeFetch(route);
    try {
      await callJson(f.fn, 'https://x.test/', { method: 'POST' }, { ...tune, service: 'reader', signal });
      return { code: 'ok', n: f.calls.length };
    } catch (e) {
      return { code: (e as AiFailure).code, n: f.calls.length, e };
    }
  };

  it('5xx・529・つながらない は 1 回だけやり直す', async () => {
    expect(await run((_, n) => (n === 1 ? respond({}, 529) : respond({ ok: 1 })))).toEqual({ code: 'ok', n: 2 });
    expect((await run(() => respond({}, 503))).n).toBe(2);
    expect((await run(() => respond({}, 503))).code).toBe('busy');
    const net = await run(() => {
      throw new TypeError('Failed to fetch');
    });
    expect(net.code).toBe('network');
    expect(net.n).toBe(2);
  });
  it('401 はやり直さない', async () => {
    expect(await run(() => respond({}, 401))).toMatchObject({ code: 'auth', n: 1 });
  });
  it('429 は retry-after を守る（上限まで）', async () => {
    const t0 = Date.now();
    const r = await run((_, n) => (n === 1 ? respond({}, 429, { 'retry-after': '30' }) : respond({ ok: 1 })));
    expect(r).toEqual({ code: 'ok', n: 2 });
    const waited = Date.now() - t0;
    expect(waited).toBeGreaterThanOrEqual(55);
    expect(waited).toBeLessThan(1000);
  });
  it('時間切れは timeout、外から止めたら stopped', async () => {
    expect((await run((call) => hang(call.signal))).code).toBe('timeout');
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 20);
    expect((await run((call) => hang(call.signal), ctl.signal)).code).toBe('stopped');
  });
  it('200 なのに JSON でない返事は、混んでいる扱いで 1 回やり直す', async () => {
    const r = await run((_, n) => (n === 1 ? new Response('<html>', { status: 200 }) : respond({ ok: 1 })));
    expect(r).toEqual({ code: 'ok', n: 2 });
  });
  it('例外の message に外の返事の文が入らない', async () => {
    const r = await run(() => respond({ error: { message: 'Incorrect API key provided: sk-abc***xyz' } }, 401));
    expect(String((r.e as Error).message)).toBe('auth');
  });
});
