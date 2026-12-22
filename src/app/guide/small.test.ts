/**
 * みんなの♡・初回ヒント・ステップの表のテスト（どれも小さい純粋な処理）
 */
import { describe, expect, it } from 'vitest';
import { HINTS, hintDef, nextHint } from './hints.ts';
import type { HintEvent, HintId } from './hints.ts';
import { likesLine, likesOfMembers, topLiked } from './likes.ts';
import { DONE_HOST, DONE_MEMBER, STEPS, doneLine, doneWithNote, nextStep, stepCard, stepCounter, stepInfo, timerText } from './steps.ts';

describe('みんなの♡', () => {
  const C = [
    { id: 'theme:mint', label: 'ミント' },
    { id: 'theme:cobalt', label: 'コバルト' },
    { id: 'theme:sumi', label: 'すみ' },
    { id: 'opt:r1:0', label: '落ち着いた案' },
  ];

  it('♡の多い順。0 は出さない。3 つまで', () => {
    const likes = { 'theme:cobalt': ['a', 'b'], 'theme:mint': ['a', 'b', 'c'], 'opt:r1:0': ['d'], 'theme:sumi': [] };
    expect(topLiked(likes, C)).toEqual([
      { id: 'theme:mint', label: 'ミント', count: 3 },
      { id: 'theme:cobalt', label: 'コバルト', count: 2 },
      { id: 'opt:r1:0', label: '落ち着いた案', count: 1 },
    ]);
    expect(topLiked(likes, C, 1).map((x) => x.id)).toEqual(['theme:mint']);
    expect(topLiked({}, C)).toEqual([]);
  });

  it('同じ数なら候補の元の順（だれの画面でも同じ並び。数が同じなら入れかわらない）', () => {
    const likes = { 'opt:r1:0': ['a'], 'theme:sumi': ['b'], 'theme:mint': ['c'] };
    expect(topLiked(likes, C).map((x) => x.label)).toEqual(['ミント', 'すみ', '落ち着いた案']);
  });

  it('候補にないもの（イラストの案など）は数えない。同じ人の重なりは 1 つ', () => {
    expect(topLiked({ 'asset:x': ['a', 'b'], 'theme:mint': ['a', 'a'] }, C)).toEqual([{ id: 'theme:mint', label: 'ミント', count: 1 }]);
  });

  it('いる人の♡だけにする', () => {
    const likes = likesOfMembers({ 'theme:mint': ['a', 'gone', 'a'], 'theme:cobalt': ['gone'] }, ['a', 'b']);
    expect(likes).toEqual({ 'theme:mint': ['a'] });
  });

  it('添え書きは上位 2 つ。無ければ出さない', () => {
    expect(likesLine(topLiked({ 'theme:mint': ['a', 'b', 'c'], 'theme:cobalt': ['a', 'b'], 'theme:sumi': ['x'] }, C))).toBe('ミント ♡3・コバルト ♡2');
    expect(likesLine(topLiked({ 'theme:mint': ['a'] }, C))).toBe('ミント ♡1');
    expect(likesLine([])).toBeNull();
  });
});

describe('初回ヒント', () => {
  it('文と指す場所（設計の表のとおり）', () => {
    expect(Object.values(HINTS).map((h) => [h.id, h.target, h.text])).toEqual([
      ['preview', 'apply-all', 'プレビュー中です（自分の画面だけ）'],
      ['undo', 'undo', '変更は、ここからいつでも元に戻せます'],
      ['like', 'theme-cards', 'カードにカーソルを合わせると、自分の画面だけで試せます。クリックすると、全員のポスターに反映されます'],
      ['lane', 'stamps', 'スタンプやイラストは、ポスターの上でドラッグして動かせます'],
      ['parts', 'poster', 'ポスターの変えたい部分を選ぶと、その部分だけ調整できます'],
      ['distance', 'zoom', '3m離れて見たときの大きさです'],
    ]);
  });

  it('きっかけで出る。見たものは出さない。プレビュー・部分ごと・離れて見るでは出さない', () => {
    expect(nextHint('applied', [], null)).toBe('undo');
    expect(nextHint('applied', ['undo'], null)).toBeNull();
    for (const e of ['preview-shown', 'parts-opened', 'distance-opened'] as const) expect(nextHint(e, [], null)).toBeNull();
  });

  it('何か操作したら消える。「×」でも消える', () => {
    expect(nextHint('action', ['preview'], 'preview')).toBeNull();
    expect(nextHint('close', ['preview'], 'preview')).toBeNull();
  });

  it('同時に 1 つ: 操作がきっかけなら入れかえ、操作でないきっかけは待つ', () => {
    // プレビューの帯のヒントが出ているときに反映した → 元に戻すのヒントへ
    expect(nextHint('applied', ['preview'], 'preview')).toBe('undo');
    // ヒントが出ているときに♡が見えた → 今のまま
    expect(nextHint('like-visible', ['preview'], 'preview')).toBe('preview');
    expect(nextHint('lane-filled', ['undo'], 'undo')).toBe('undo');
    // 何も出ていなければ出す
    expect(nextHint('like-visible', [], null)).toBe('like');
    // 見たものの操作がきっかけ: 出ているヒントは、その操作で消える
    expect(nextHint('distance-opened', ['distance', 'like'], 'like')).toBeNull();
    // 見たものの、操作でないきっかけ: 出ているものはそのまま
    expect(nextHint('like-visible', ['like', 'lane'], 'lane')).toBe('lane');
  });

  it('同じきっかけがくり返し来ても、出ているものは同じ', () => {
    expect(nextHint('lane-filled', ['lane'], 'lane')).toBe('lane');
    expect(nextHint('applied', ['undo'], 'undo')).toBe('undo');
  });

  it('どんな順でできごとが来ても、出すのは 1 つまで、見たものは 2 度出ない', () => {
    const events: HintEvent[] = ['preview-shown', 'applied', 'like-visible', 'lane-filled', 'parts-opened', 'distance-opened', 'action', 'close'];
    // 決まった並びの乱数（くり返せるように）
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let run = 0; run < 200; run += 1) {
      const seen = new Set<string>();
      let showing: HintId | null = null;
      const shownTimes = new Map<string, number>();
      for (let i = 0; i < 30; i += 1) {
        const e = events[Math.floor(rnd() * events.length)]!;
        const next = nextHint(e, seen, showing);
        if (next && next !== showing) {
          expect(seen.has(next)).toBe(false);
          seen.add(next);
          shownTimes.set(next, (shownTimes.get(next) ?? 0) + 1);
        }
        showing = next;
      }
      for (const n of shownTimes.values()) expect(n).toBe(1);
    }
  });

  it('hintDef', () => {
    expect(hintDef('undo')?.target).toBe('undo');
    expect(hintDef(null)).toBeNull();
    expect(hintDef('nope' as HintId)).toBeNull();
  });
});

describe('ステップの表', () => {
  it('設計の 2 章のとおり', () => {
    expect(STEPS.map((s) => [s.id, s.no, s.name, s.minutes, s.heading, s.line, s.who])).toEqual([
      ['lobby', 1, '集合', 2, 'メンバーの集合を待つ', 'メンバーがそろうのを待ちます', null],
      ['daimoku', 2, 'タイトル', 4, 'タイトルを決める', 'ポスターのタイトルを、3つの案から選びます', '投票で選び、ホストが決定します'],
      ['narabe', 3, 'レイアウト', 8, 'レイアウトを決める', '用紙の向きと、ブロックの並びを決めます', '向きは投票で決めます'],
      ['funiki', 4, 'スタイル', 10, 'スタイルを決める', '色やフォントなど、全体のスタイルを決めます', '「全員に反映」はだれでも押せます'],
      ['sushi', 5, 'イラスト', 10, 'イラストを置く', 'イラストを用意して、ポスターに置きます', 'だれでも追加・配置できます'],
      ['shiage', 6, '仕上げ', 5, '仕上げる', '離れて見て確認し、保存します', '保存とPDFはホストが行います'],
    ]);
  });

  it('見出しの札・切りかわりのカード', () => {
    const s = stepInfo('funiki');
    expect(stepCounter(s)).toBe('ステップ4/6');
    expect(stepCard(s)).toEqual({ kicker: 'ステップ4', name: 'スタイル', line: '色やフォントなど、全体のスタイルを決めます', minutes: '目安10分' });
    expect(stepInfo('nope')).toBe(STEPS[0]);
    expect(stepInfo(null).id).toBe('lobby');
    expect(nextStep('sushi')?.id).toBe('shiage');
    expect(nextStep('shiage')).toBeNull();
  });

  it('タイマー: 残り m:ss。過ぎたら超過の分（切り上げ）。計っていなければ null', () => {
    const end = 1_000_000;
    expect(timerText(end, end - 597_000)).toEqual({ text: '残り9:57', over: false });
    expect(timerText(end, end - 500)).toEqual({ text: '残り0:01', over: false });
    expect(timerText(end, end - 600_000)).toEqual({ text: '残り10:00', over: false });
    expect(timerText(end, end)).toEqual({ text: '目安を1分超過', over: true });
    expect(timerText(end, end + 10_000)).toEqual({ text: '目安を1分超過', over: true });
    expect(timerText(end, end + 120_000)).toEqual({ text: '目安を2分超過', over: true });
    expect(timerText(0, end)).toBeNull();
    expect(timerText(Number.NaN, end)).toBeNull();
  });

  it('完了の 1 行', () => {
    expect(doneLine(false)).toEqual({ text: DONE_MEMBER });
    expect(DONE_MEMBER).toBe('このステップは完了です。ホストが次のステップへ進めます');
    expect(doneLine(true)).toEqual({ text: DONE_HOST, action: { id: 'next-step', label: '次のステップへ' }, guide: 'next-step' });
    expect(DONE_HOST).toBe('準備ができました');
  });
});

describe('たたんだ 1 行に残す 1 文', () => {
  it('収まる向きが 1 つだけのときだけ、文のあとに続ける', () => {
    expect(doneWithNote({ text: '準備ができました' }, 'landscape').text).toBe('準備ができました（この文章量では、横向きだけが収まります）');
    expect(doneWithNote({ text: 'このステップは完了です。ホストが次のステップへ進めます' }, 'portrait').text).toContain('縦向きだけが収まります');
    const line = { text: '準備ができました', action: { id: 'next-step', label: '次のステップへ' } };
    expect(doneWithNote(line, null)).toBe(line);
    expect(doneWithNote(line, 'landscape').action).toEqual(line.action);
  });
});
