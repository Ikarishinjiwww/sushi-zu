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
    expect(aboutFromDrop('option', 'r1:0', options)).toEqual({ card: { reqId: 'r1', index: 0 }, label: 'この案 について' });
  });
  it('絵の案 → その絵について（もとの絵をもとに直す）', () => {
    expect(aboutFromDrop('option', 'r1:1', options)).toEqual({ assetId: 'a1', card: { reqId: 'r1', index: 1 }, label: 'この絵 について' });
  });
  it('絵 → この絵について', () => {
    expect(aboutFromDrop('asset', 'a9', options)).toEqual({ assetId: 'a9', label: 'この絵 について' });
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
  it('ためし中のことば', () => {
    expect(lookTrialLabel('のれん', 0, true)).toBe('ふんいき「のれん」');
    expect(lookTrialLabel('のれん', 1, true)).toContain('1段小さく');
    expect(lookTrialLabel('のれん', 3, false)).toContain('はみ出す');
    expect(stepsDown(1, 0.9)).toBe(2);
  });
  it('ためし中の帯のことばは短い（舞台の右下の道具にかぶらない）', () => {
    const names = [...THEMES.map((t) => t.name), 'とても長い名前の案ですよね'];
    for (const n of names) for (const [l, f, c] of [[0, true, false], [3, true, false], [0, false, false], [0, null, true]] as const) expect(Array.from(lookTrialLabel(n, l, f, c)).length).toBeLessThanOrEqual(TRIAL_LABEL_MAX);
    for (const p of LAYOUT_PRESETS) for (const [l, f, c] of [[0, true, false], [3, true, false], [0, false, false], [0, null, true]] as const) expect(Array.from(presetTrialLabel(p.name, l, f, c)).length).toBeLessThanOrEqual(TRIAL_LABEL_MAX);
    expect(stepsDown(0.9, 1)).toBe(0);
  });
});
