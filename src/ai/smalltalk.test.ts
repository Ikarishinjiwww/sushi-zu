import { afterEach, describe, expect, it } from 'vitest';
import type { AiTarget } from '../contracts/ai.ts';
import { REQUEST_TEXT_MAX, TALK_MAX, cleanRequestText } from '../contracts/ai.ts';
import { party } from '../store/testkit.ts';
import { createHelperHost } from './index.ts';
import { mockPlan } from './mock.ts';
import { checkPlan } from './plan.ts';
import { PLAN_SCHEMA, TEXT_LIMITS, readerSystem } from './prompts.ts';
import { AUTO_ADVICE, AUTO_TALK } from './prompts.auto.ts';
import { ANTHROPIC_URL } from './services.ts';
import { smallTalk } from './smalltalk.ts';
import { fakeCutout, fakeFetch, fakeProbe, hang, memoryStorage, readerOk, until } from './testing.ts';

const done: (() => void)[] = [];
afterEach(() => done.splice(0).forEach((f) => f()));

const say = (t: string) => smallTalk(t)?.say;
const JA = { test: say('テスト')!, who: say('誰')!, howto: say('使い方')!, thanks: say('ありがとう')! };

describe('その場の返事（smallTalk）', () => {
  it('テスト・あいさつ・質問・お礼は、全体が決まった形のときだけ返す', () => {
    for (const t of ['テスト', ' テスト。 ', 'テスト！！', 'こんにちは〜', 'TEST', 'Hello!', 'あ', 'aaa', '見えてる？', 'テスト問題', '聞こえる…']) expect(say(t), t).toBe(JA.test);
    for (const t of ['あなたは誰？', 'あなたはだれですか？', '大将って何者？', '誰ですか', '何ができるの？', 'なにができますか', 'できることを教えて', 'テスト問題\n何も作らないで、あなたが誰で何ができるか教えて']) expect(say(t), t).toBe(JA.who);
    for (const t of ['使い方は？', '使い方を教えて', 'どうやって使うの？']) expect(say(t), t).toBe(JA.howto);
    for (const t of ['ありがとう！', 'ありがとうございます。', 'Thanks']) expect(say(t), t).toBe(JA.thanks);
  });

  it('中国語・英語の質問には、その言葉で返す', () => {
    for (const t of ['测试', 'test问题', '你好！']) expect(say(t), t).toMatch(/^收到了/);
    for (const t of ['你是谁？', '你能干什么', '你会做什么？']) expect(say(t), t).toMatch(/^我是这里的大将/);
    expect(say('怎么用？')).toMatch(/^在下面的输入栏/);
    expect(say('谢谢！')).toMatch(/^不客气/);
    expect(say('Who are you?')).toMatch(/^I'm Taisho/);
    expect(say('what can you do')).toMatch(/^I'm Taisho/);
    expect(say('How do I use this?')).toMatch(/^Type what you want/);
  });

  it('願いや、長い文・ほかの話は拾わない（読みとり役へ）', () => {
    for (const t of [
      '',
      'テスト前っぽい緊張感のあるデザインに',
      'タイトルは誰が決めるの',
      '使い方を書いたイラスト',
      'できることを一覧の図にして',
      '何ができるか分かるデザインにして',
      'ありがとうの気持ちが伝わる感じ',
      '夜の回転ずしみたいに',
      '大将みたいなキャラのイラスト',
      '図をテストの答案みたいに',
      'いい感じに',
      'こんにちは、えびのイラストがほしい',
      'あいうえおの文字を大きく',
    ])
      expect(smallTalk(t), t).toBeNull();
  });

  it('次の例は 3 つ（お礼には無し）。名前は 12 字まで', () => {
    for (const t of ['テスト', '你是谁', 'who are you', '使い方']) {
      const c = smallTalk(t)!.choices;
      expect(c).toHaveLength(3);
      for (const x of c) expect(Array.from(x.label).length).toBeLessThanOrEqual(TEXT_LIMITS.choiceLabel);
    }
    expect(smallTalk('ありがとう')!.choices).toEqual([]);
  });
});

async function room(route: Parameters<typeof fakeFetch>[0]) {
  const p = await party(1);
  const f = fakeFetch(route);
  const probe = fakeProbe();
  const h = createHelperHost({ store: p.host, cutout: fakeCutout(), probe, storage: memoryStorage(), fetch: f.fn, tuning: { backoffMs: 5 } });
  done.push(() => {
    h.destroy();
    p.destroy();
  });
  h.saveSettings({ anthropicKey: 'ak-test-0000', openaiKey: 'ok-test-0000', enabled: true });
  h.start();
  const g = p.guests[0]!;
  const send = async (text: string, target: AiTarget = 'auto') => {
    const id = g.request(text, target);
    const req = () => g.requests.value.find((r) => r.id === id);
    expect(await until(() => ['done', 'error'].includes(req()?.status ?? '') && (req()?.status === 'error' || !!g.options.value[id]))).toBe(true);
    return { req: req()!, options: g.options.value[id] };
  };
  return { f, probe, send, g };
}
const talkPlan = (over: object = {}) => ({ kind: 'talk', say: '見た目を受け持っています。色や図の形を、言葉でどうぞ。', themes: [], arranges: [], art: [], choices: [{ label: '夜の回転ずし', hint: '', why: '', followText: '夜の回転ずしみたいに' }], order: [], ...over });

describe('言葉だけの返事が、メンバーの画面まで届く', () => {
  it('その場の返事: 外を 1 回も呼ばず、描いて測りもしない。文は切れない', async () => {
    const { f, probe, send } = await room(() => new Response('{}', { status: 500 }));
    for (const t of ['テスト', 'あなたは誰？', 'who are you?', '谢谢']) {
      const { req, options } = await send(t);
      expect(req).toMatchObject({ status: 'done' });
      expect(options).toMatchObject({ talk: true, say: say(t) });
      expect(options!.refused).toBeUndefined();
      expect(options!.cards).toEqual(smallTalk(t)!.choices.map((c) => ({ kind: 'choice', ...c })));
    }
    expect(f.calls).toHaveLength(0);
    expect(probe.renders).toHaveLength(0);
  });

  it('混んでいても、その場の返事は待たない', async () => {
    const { send, g, f } = await room((c) => hang(c.signal));
    for (const t of ['青く', '赤く', '黒く']) g.request(t, 'theme');
    expect(await until(() => f.calls.length === 3)).toBe(true);
    expect((await send('テスト')).options).toMatchObject({ talk: true });
  });

  it('読みとり役の talk: 1 回だけ呼んで、すぐ終わる（描かない・見直さない）', async () => {
    const { f, send } = await room((c) => (c.url === ANTHROPIC_URL ? readerOk(talkPlan()) : new Response('{}', { status: 500 })));
    const { req, options } = await send('おなかすいた');
    expect(req.status).toBe('done');
    expect(options).toMatchObject({ talk: true, say: talkPlan().say, cards: [{ kind: 'choice', label: '夜の回転ずし', followText: '夜の回転ずしみたいに' }] });
    expect(f.calls).toHaveLength(1);
  });

  it('例が空でも、うまくいった返事。140 字まで', async () => {
    const { send } = await room(() => readerOk(talkPlan({ say: 'あ'.repeat(200), choices: [] })));
    const { req, options } = await send('ねえねえ');
    expect(req.status).toBe('done');
    expect(options!.cards).toEqual([]);
    expect(options!.say).toBe('あ'.repeat(140));
  });
});

describe('返事の形・台本', () => {
  it('talk を通し、言葉が空なら、もう 1 回たのむ', () => {
    expect((PLAN_SCHEMA.properties as { kind: { enum: string[] } }).kind.enum).toContain('talk');
    expect(checkPlan(JSON.stringify(talkPlan()))).toMatchObject({ complete: true, usable: true, plan: { kind: 'talk' } });
    expect(checkPlan(JSON.stringify(talkPlan({ say: '' })))).toMatchObject({ complete: false, usable: false });
    // 出してはいけない言葉のある文だけを落とす
    expect(checkPlan(JSON.stringify(talkPlan({ say: '私はAIです。見た目を受け持っています。' })))!.plan.say).toBe('見た目を受け持っています。');
  });

  it('AUTO_TALK は AUTO_ADVICE のすぐあと。say は 40 字', () => {
    const s = readerSystem([]);
    expect(s).toContain(`${AUTO_ADVICE}\n\n${AUTO_TALK}\n`);
    expect(s).toContain('one short polite line shown above the cards, ≤ 40 characters: what you made of the wish');
    expect(TEXT_LIMITS).toMatchObject({ say: 40, talk: 140 });
  });

  it('練習用の役: 作らないでと言われたら、言葉だけ', () => {
    const kind = (text: string) => mockPlan({ request: { text, target: 'auto' } }).kind;
    for (const t of ['テスト', '何も作らないで、教えて', 'テスト問題\n何も作らないで、あなたが誰か教えて', '不用生成任何东西，告诉我你是谁', "Don't make anything, just tell me"]) expect(kind(t), t).toBe('talk');
    expect(kind('夜の回転ずしみたいに')).toBe('themes');
    expect(kind('')).toBe('advice');
  });
});

describe('リクエストの言葉（200 字・改行）', () => {
  it('改行は残し、空の行のつづきは詰め、前後を取る', () => {
    expect(REQUEST_TEXT_MAX).toBe(200);
    expect(cleanRequestText('  一行目 \r\n\r\n\r\n\r\n二行目\t終わり\u0007 \n')).toBe('一行目\n\n二行目 終わり');
    expect(cleanRequestText('あ'.repeat(300))).toHaveLength(200);
    // データベースは UTF-16 で数える。絵文字は割らない
    const e = cleanRequestText('😀'.repeat(150) + 'a');
    expect(e).toBe('😀'.repeat(100));
    expect(cleanRequestText(undefined)).toBe('');
    expect(TALK_MAX).toBeGreaterThanOrEqual(Math.max(...['who are you', '誰', '你是谁'].map((t) => say(t)!.length)));
  });

  it('改行のある長い言葉が、そのまま読みとり役に届く', async () => {
    const { f, send } = await room(() => readerOk(talkPlan()));
    const text = `一行目\n\n${'ん'.repeat(150)}`;
    const { req } = await send(text);
    expect(req.text).toBe(text);
    const sent = JSON.parse((f.calls[0]!.body!.messages as { content: { text: string }[] }[])[0]!.content[0]!.text);
    expect(sent.request.text).toBe(text);
  });
});
