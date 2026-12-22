import { describe, expect, it } from 'vitest';
import type { AiOptions, AiRequest } from '../../contracts/ai.ts';
import { TYPE_SCALE } from '../../contracts/design.ts';
import { LAYOUT_PRESETS } from '../../presets/layouts.ts';
import { THEMES } from '../../presets/themes.ts';
import {
  EXPANDED_MAX,
  aboutFits,
  aboutFromDrop,
  expandedIds,
  friendlyError,
  kindOf,
  lookFromCard,
  lookTrialLabel,
  presetTrialLabel,
  TRIAL_LABEL_MAX,
  optionLikeId,
  requestsFor,
  sizeChangeText,
  stepsDown,
  viewOf,
  WORDS,
} from './logic.ts';

const req = (id: string, at: number, target: AiRequest['target'] = 'theme', extra: Partial<AiRequest> = {}): AiRequest => ({ id, by: 'u1', at, text: 'あったかい感じ', target, status: 'queued', ...extra });
const opts = (reqId: string, extra: Partial<AiOptions> = {}): AiOptions => ({
  reqId,
  say: '3つの案',
  at: 1,
  cards: [
    { kind: 'theme', label: 'のれん', hint: 'やわらかく', tokens: THEMES[1]! },
    { kind: 'image', label: 'まぐろ', assetId: 'a1' },
    { kind: 'choice', label: '色を変える', followText: '色をあたたかく' },
  ],
  ...extra,
});

describe('ask: たのみごとの分け方', () => {
  it('種類: theme と それ以外（絵）', () => {
    expect(kindOf('theme')).toBe('theme');
    expect(kindOf('sticker')).toBe('picture');
    expect(kindOf('participant:A')).toBe('picture');
  });
  it('同じ種類だけを、新しい順に', () => {
    const list = [req('a', 1), req('b', 3, 'sticker'), req('c', 2), req('d', 2)];
    expect(requestsFor(list, 'theme').map((r) => r.id)).toEqual(['d', 'c', 'a']);
    expect(requestsFor(list, 'place:self').map((r) => r.id)).toEqual(['b']);
  });
  it('filter があれば、それで選ぶ', () => {
    const list = [req('a', 1), req('b', 3, 'sticker')];
    expect(requestsFor(list, 'theme', (r) => r.target === 'sticker').map((r) => r.id)).toEqual(['b']);
  });
  it('いいねの id', () => {
    expect(optionLikeId('r1', 2)).toBe('opt:r1:2');
  });
});

describe('ask: 1 件の見え方', () => {
  it('動いているあいだは note。無ければやさしいことば', () => {
    expect(viewOf(req('a', 1, 'theme', { status: 'working', note: 'よみとっている' }), undefined, true)).toEqual({ state: 'working', note: 'よみとっている' });
    expect(viewOf(req('a', 1), undefined, true)).toEqual({ state: 'working', note: WORDS.queued });
  });
  it('進行役が受けつけていなければ、止まっていると言う', () => {
    expect(viewOf(req('a', 1), undefined, false).state).toBe('paused');
  });
  it('終わって案があれば done、案がまだなら arriving', () => {
    expect(viewOf(req('a', 1, 'theme', { status: 'done' }), opts('a'), true).state).toBe('done');
    expect(viewOf(req('a', 1, 'theme', { status: 'done' }), undefined, true).state).toBe('arriving');
  });
  it('案が先に届いていたら、状態が遅れていても出す', () => {
    expect(viewOf(req('a', 1, 'theme', { status: 'working' }), opts('a'), true).state).toBe('done');
  });
  it('できないことは refused（エラーではない）', () => {
    expect(viewOf(req('a', 1, 'theme', { status: 'done' }), opts('a', { refused: true }), true).state).toBe('refused');
  });
  it('エラーの文は、英語や長い文をやさしい 1 文にする', () => {
    expect(friendlyError('TypeError: failed to fetch')).toBe(WORDS.error);
    expect(friendlyError('時間がかかりすぎた')).toBe('時間がかかりすぎた');
    expect(friendlyError(undefined)).toBe(WORDS.error);
    expect(viewOf(req('a', 1, 'theme', { status: 'error', error: 'HTTP 500 error' }), undefined, true)).toEqual({ state: 'error', message: WORDS.error });
  });
});

describe('ask: 開いておくもの', () => {
  const ids = ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7', 'n8'];
  it('はじめは新しい 2 件', () => {
    expect([...expandedIds(ids, [], new Set())]).toEqual(['n1', 'n2']);
  });
  it('自分で開いたものが先、閉じたものは開かない', () => {
    expect([...expandedIds(ids, ['n6'], new Set(['n1']))]).toEqual(['n6', 'n2']);
  });
  it('5 件まで', () => {
    const e = expandedIds(ids, ['n8', 'n7', 'n6', 'n5', 'n4', 'n3'], new Set());
    expect(e.size).toBe(EXPANDED_MAX);
    expect(e.has('n1')).toBe(false);
  });
  it('消えたたのみごとは数えない', () => {
    expect([...expandedIds(['n1'], ['gone'], new Set())]).toEqual(['n1']);
  });
});

describe('ask: 引きもどし', () => {
  const options = { r1: opts('r1') };
  it('案のカード → その案について', () => {
    expect(aboutFromDrop('option', 'r1:0', options)).toEqual({ card: { reqId: 'r1', index: 0 }, label: 'この案について' });
  });
  it('絵の案 → その絵について（もとの絵をもとに直す）', () => {
    expect(aboutFromDrop('option', 'r1:1', options)).toEqual({ assetId: 'a1', card: { reqId: 'r1', index: 1 }, label: 'このイラストについて' });
  });
  it('絵 → この絵について', () => {
    expect(aboutFromDrop('asset', 'a9', options)).toEqual({ assetId: 'a9', label: 'このイラストについて' });
  });
  it('おかしな値は受けない', () => {
    expect(aboutFromDrop('option', 'r1:9', options)).toBeNull();
    expect(aboutFromDrop('option', 'nope', options)).toBeNull();
    expect(aboutFromDrop('asset', 'a/b', options)).toBeNull();
  });
  it('ほかの種類の欄で付けた札は、添えない', () => {
    const requests = [req('r1', 1), req('r2', 2, 'sticker')];
    expect(aboutFits({ part: 'heading', label: '' }, 'theme', requests)).toBe(true);
    expect(aboutFits({ part: 'heading', label: '' }, 'sticker', requests)).toBe(false);
    expect(aboutFits({ assetId: 'a1', label: '' }, 'theme', requests)).toBe(false);
    expect(aboutFits({ assetId: 'a1', label: '' }, 'place:self', requests)).toBe(true);
    expect(aboutFits({ card: { reqId: 'r1', index: 0 }, label: '' }, 'theme', requests)).toBe(true);
    expect(aboutFits({ card: { reqId: 'r2', index: 0 }, label: '' }, 'theme', requests)).toBe(false);
    expect(aboutFits(null, 'theme', requests)).toBe(false);
  });
});

describe('ask: 案 → ためす', () => {
  const base = THEMES[0]!;
  it('テーマは sanitizeTheme を通る（読めない色は直る）', () => {
    const bad = { ...THEMES[1]!, palette: { ...THEMES[1]!.palette, ink: THEMES[1]!.palette.paper } };
    const look = lookFromCard({ kind: 'theme', label: 'x', tokens: bad }, base)!;
    expect(look.theme.palette.ink).not.toBe(bad.palette.ink);
  });
  it('大きさは範囲とことに収める。0 や おかしな値は「変えない」', () => {
    expect(lookFromCard({ kind: 'theme', label: 'x', tokens: base, typeScale: 2 }, base)!.typeScale).toBe(TYPE_SCALE.max);
    expect(lookFromCard({ kind: 'theme', label: 'x', tokens: base, typeScale: 0.93 }, base)!.typeScale).toBe(0.95);
    expect(lookFromCard({ kind: 'theme', label: 'x', tokens: base, typeScale: 0 }, base)!.typeScale).toBeUndefined();
    expect(lookFromCard({ kind: 'theme', label: 'x', tokens: base, figureMaxScale: Number.NaN }, base)!.figureMaxScale).toBeUndefined();
  });
  it('theme でないカードは null', () => {
    expect(lookFromCard({ kind: 'choice', label: 'x', followText: 'y' }, base)).toBeNull();
    expect(lookFromCard(undefined, base)).toBeNull();
  });
  it('ためし中のことば: 文字サイズは、いま反映されている大きさとくらべて mm で言う（「段階」は使わない）', () => {
    expect(lookTrialLabel('のれん', 1, 1, true)).toBe('スタイル「のれん」');
    expect(lookTrialLabel('のれん', 1, 0.95, true)).toBe('「のれん」・文字10.6→10.1mm');
    expect(lookTrialLabel('のれん', 0.95, 1, true)).toBe('「のれん」・文字10.1→10.6mm');
    expect(lookTrialLabel('のれん', 1, 0.85, false)).toContain('入りきりません');
    expect(lookTrialLabel('のれん', 1, 1, null, true)).toContain('確認中');
    for (const n of [0, 1, 2, 3]) expect(lookTrialLabel('のれん', 1, 1 - n * 0.05, true)).not.toContain('段階');
    expect(presetTrialLabel('縦・図が中央', 1, 1, true)).toBe('レイアウト「縦・図が中央」');
    expect(presetTrialLabel('縦・図が中央', 1, 0.9, true)).toBe('縦・図が中央（文字10.6→9.5mm）');
    expect(stepsDown(1, 0.9)).toBe(2);
  });
  it('反映したときのお知らせ: 小さくなる・大きくなる・同じなら言わない', () => {
    expect(sizeChangeText(1, 0.95)).toBe('用紙に収まるように、文字サイズを小さくしました（10.6→10.1mm）');
    expect(sizeChangeText(0.95, 1)).toBe('用紙に余裕があるので、文字サイズを大きくしました（10.1→10.6mm）');
    expect(sizeChangeText(1, 1)).toBeNull();
    expect(sizeChangeText(1, 1 + 1e-9)).toBeNull();
  });
  it('ためし中の帯のことばは短い（帯の文字の欄は 16 字ぶん。半角は半分で数える）', () => {
    // 全角 1・半角 0.5（数字・小数点・mm は半角）
    const width = (t: string) => Array.from(t).reduce((w, ch) => w + (/[\x20-\x7e]/.test(ch) ? 0.5 : 1), 0);
    const names = [...THEMES.map((t) => t.name), 'とても長い名前の案ですよね'];
    const cases = [
      [1, 1, true, false],
      [1, 0.85, true, false],
      [0.85, 1.15, true, false],
      [1, 0.85, false, false],
      [1, 1, null, true],
    ] as const;
    for (const n of names) for (const [a, b, f, c] of cases) expect(width(lookTrialLabel(n, a, b, f, c)), lookTrialLabel(n, a, b, f, c)).toBeLessThanOrEqual(TRIAL_LABEL_MAX);
    for (const p of LAYOUT_PRESETS) for (const [a, b, f, c] of cases) expect(width(presetTrialLabel(p.name, a, b, f, c)), presetTrialLabel(p.name, a, b, f, c)).toBeLessThanOrEqual(TRIAL_LABEL_MAX);
    expect(stepsDown(0.9, 1)).toBe(0);
  });
});

describe('失敗の表示', () => {
  it('門番が落とした絵の文（bad-picture）は、そのまま失敗の表示に出る', () => {
    const text = 'イラストをきれいに描けませんでした。もう一度リクエストしてください';
    const v = viewOf(req('r1', 1, 'sticker', { status: 'error', error: text }), undefined, true);
    expect(v).toEqual({ state: 'error', message: text });
  });
});
