import { signal } from '@preact/signals';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppContext, TryState } from '../../contracts/app.ts';
import type { PosterMetrics } from '../../contracts/poster.ts';
import type { HistoryEntry, Member, Snapshot } from '../../contracts/room.ts';
import { LAYOUT_PRESETS } from '../../presets/layouts.ts';
import { THEMES } from '../../presets/themes.ts';
import { party, tinyImages } from '../../store/testkit.ts';
import type { Party } from '../../store/testkit.ts';
import { decidedName } from '../room/events.ts';
import {
  blocksMovedFrom,
  lookTweakedFrom,
  namesChosenFrom,
  onlyFitsFrom,
  orientationDecidedNow,
  stepSince,
  titleDecidedNow,
  orientationDecidedFrom,
  orientationDecidedName,
  readFacts,
  sharedMetrics,
  stepStartMark,
  styleAppliedFrom,
  styleCandidates,
  titleDecidedFrom,
} from './facts.ts';
import { createGuideLocal } from './local.ts';
import type { KeyValue } from './local.ts';
import { tasksFor } from './tasks.ts';

// ───── 小さな作り手 ─────

const snap = (p: Partial<Snapshot> & { name: string; at: number }): Snapshot => ({ id: `s${p.at}`, by: 'host', design: '{}', auto: true, ...p });
const hist = (p: Partial<HistoryEntry> & { kind: HistoryEntry['kind']; at: number }): HistoryEntry => ({ id: `h${p.at}`, label: 'x', by: 'u1', before: '{}', ...p });
const member = (uid: string, device: 'pc' | 'phone' = 'pc'): Member => ({ uid, name: uid, avatar: 'maguro', device, joinedAt: 0 });
const metrics = (overflowY: number, fontsReady = true): PosterMetrics => ({
  blocks: {},
  splits: {},
  overflowY,
  tooNarrow: [],
  figureScale: 1,
  fit: { shrunk: 0, broken: 0 },
  minBodyMm: 10,
  minTextMm: 9,
  fontsReady,
});

describe('ステップの始まりの目じるし', () => {
  it('いちばん新しい「の終わり」の自動保存。手で保存したもの・ほかの自動保存は見ない', () => {
    const list = [
      snap({ name: '「ならべる」のおわり', at: 100 }),
      snap({ name: '「レイアウト」の終わり', at: 300 }),
      snap({ name: 'もどす前の形', at: 400 }),
      snap({ name: '「スタイル」のおわり', at: 500, auto: false }),
    ];
    expect(stepStartMark(list)?.at).toBe(300);
    expect(stepStartMark([])).toBeNull();
  });
});

describe('タイトルが決まった', () => {
  const decided = (titleVariant: string, at = 10, name = decidedName('問いかけ')) => snap({ name, at, design: JSON.stringify({ titleVariant }) });

  it('ホストの決定の自動保存があり、その案がいまポスターに出ている', () => {
    expect(titleDecidedFrom([decided('toi')], { titleVariant: 'toi' })).toBe(true);
    // 決めたあとで、だれかが別の案を反映した → 決まった案は出ていない
    expect(titleDecidedFrom([decided('toi')], { titleVariant: 'katari' })).toBe(false);
  });

  it('決定が無ければ、票がいちばん多い案と同じでも ✓ にしない（最初から出ている案に 1 票入っただけで決まったことにしない）', () => {
    expect(titleDecidedFrom([], { titleVariant: 'toi' })).toBe(false);
    // 手で保存した同じ名前の形は決定ではない
    expect(titleDecidedFrom([{ ...decided('toi'), auto: false }], { titleVariant: 'toi' })).toBe(false);
  });

  it('決め直したら、新しいほうを見る', () => {
    const list = [decided('toi', 10), decided('katari', 20, decidedName('語り'))];
    expect(titleDecidedFrom(list, { titleVariant: 'katari' })).toBe(true);
    expect(titleDecidedFrom(list, { titleVariant: 'toi' })).toBe(false);
  });

  it('保存した形が読めなければ、名前の案で比べる（読めなければ ✓ にしない）', () => {
    const s = snap({ name: decidedName('結論'), at: 5, design: '{こわれた' });
    expect(titleDecidedFrom([s], { titleVariant: 'ketsuron' }, (l) => (l === '結論' ? 'ketsuron' : null))).toBe(true);
    expect(titleDecidedFrom([s], { titleVariant: 'ketsuron' })).toBe(false);
  });
});

describe('meta.decided・meta.missionAt を先に見る', () => {
  const old = (titleVariant: string) => snap({ name: decidedName('問いかけ'), at: 10, design: JSON.stringify({ titleVariant }) });

  it('タイトル: decided があれば、それといまの案が同じあいだだけ ✓（古い保存の名前は見ない）', () => {
    expect(titleDecidedNow({ meta: { decided: { title: 'katari' } }, design: { titleVariant: 'katari' }, snapshots: [] })).toBe(true);
    expect(titleDecidedNow({ meta: { decided: { title: 'katari' } }, design: { titleVariant: 'toi' }, snapshots: [old('toi')] })).toBe(false);
    expect(titleDecidedNow({ meta: { decided: { orientation: 'landscape' } }, design: { titleVariant: 'toi' }, snapshots: [old('toi')] })).toBe(false);
  });

  it('タイトル: decided が無い古いルームは、今までの読み方', () => {
    expect(titleDecidedNow({ meta: {}, design: { titleVariant: 'toi' }, snapshots: [old('toi')] })).toBe(true);
    expect(titleDecidedNow({ meta: null, design: { titleVariant: 'toi' }, snapshots: [] })).toBe(false);
  });

  it('向き: decided があれば、それだけを見る（票が全員一致でも、ホストが決めるまで決まらない）', () => {
    const five = ['a', 'b', 'c', 'd', 'e'].map((u) => member(u));
    const votes = Object.fromEntries(five.map((m) => [m.uid, 'landscape']));
    const base = { votes, members: five, snapshots: [] as Snapshot[], history: [] as HistoryEntry[], since: null };
    expect(orientationDecidedNow({ ...base, meta: { decided: { orientation: 'portrait' } }, orientation: 'portrait' })).toBe(true);
    // 決めたあと「向きを変更」「元に戻す」で向きが変わっても、決まったまま
    expect(orientationDecidedNow({ ...base, meta: { decided: { orientation: 'portrait' } }, orientation: 'landscape' })).toBe(true);
    expect(orientationDecidedNow({ ...base, meta: { decided: { title: 'toi' } }, orientation: 'landscape' })).toBe(false);
    expect(orientationDecidedNow({ ...base, meta: {}, orientation: 'landscape' })).toBe(true);
  });

  it('このステップの始まり: missionAt が先。無ければステップの終わりの自動保存', () => {
    const mark = snap({ name: '「タイトル」の終わり', at: 50 });
    expect(stepSince({ missionAt: 120 }, [mark])).toBe(120);
    expect(stepSince({}, [mark])).toBe(50);
    expect(stepSince(null, [])).toBe(null);
  });

  it('収まる向きが 1 つだけ: もう片方が over と測れていて、いまの向きが over でないときだけ', () => {
    expect(onlyFitsFrom({ landscape: 'fits', portrait: 'over' }, 'landscape')).toBe('landscape');
    expect(onlyFitsFrom({ landscape: 'tight', portrait: 'over' }, 'landscape')).toBe('landscape');
    expect(onlyFitsFrom({ landscape: 'over', portrait: 'fits' }, 'portrait')).toBe('portrait');
    expect(onlyFitsFrom({ landscape: 'fits', portrait: 'over' }, 'portrait')).toBe(null);
    expect(onlyFitsFrom({ landscape: 'unknown', portrait: 'unknown' }, 'landscape')).toBe(null);
    expect(onlyFitsFrom({ landscape: 'fits', portrait: 'unknown' }, 'landscape')).toBe(null);
    expect(onlyFitsFrom({ landscape: 'over', portrait: 'over' }, 'landscape')).toBe(null);
  });

  it('色・フォント・部分を替えた: このステップの、スタイルをまるごと替えた以外のスタイルの履歴', () => {
    expect(lookTweakedFrom([hist({ kind: 'theme', at: 10, label: '色を「いちご」に変更' })], null)).toBe(true);
    expect(lookTweakedFrom([hist({ kind: 'theme', at: 10, label: 'フォントを「明朝」に変更' })], 5)).toBe(true);
    expect(lookTweakedFrom([hist({ kind: 'theme', at: 10, label: 'タイトルの色を変更' })], null)).toBe(true);
    expect(lookTweakedFrom([hist({ kind: 'theme', at: 10, label: 'フォントを「明朝」に変更' })], 20)).toBe(false);
    expect(lookTweakedFrom([hist({ kind: 'theme', at: 10, label: 'スタイルを「ミント」に変更' })], null)).toBe(false);
    expect(lookTweakedFrom([hist({ kind: 'layout', at: 10, label: '色を「いちご」に変更' })], null)).toBe(false);
  });
});

describe('向きが決まった', () => {
  const base = { snapshots: [] as Snapshot[], history: [] as HistoryEntry[], since: null as number | null };
  const five = ['a', 'b', 'c', 'd', 'e'].map((u) => member(u));

  it('票が無ければ決まっていない', () => {
    expect(orientationDecidedFrom({ ...base, votes: {}, members: five, orientation: 'landscape' })).toBe(false);
  });

  it('最初から出ている向きに 1 票入っただけでは決まらない（残りの人でひっくり返せる）', () => {
    expect(orientationDecidedFrom({ ...base, votes: { a: 'landscape' }, members: five, orientation: 'landscape' })).toBe(false);
  });

  it('全員が投票して、いちばん多い向きがいまの向きなら決まった', () => {
    const votes = { a: 'landscape', b: 'landscape', c: 'landscape', d: 'portrait', e: 'portrait' };
    expect(orientationDecidedFrom({ ...base, votes, members: five, orientation: 'landscape' })).toBe(true);
    expect(orientationDecidedFrom({ ...base, votes, members: five, orientation: 'portrait' })).toBe(false);
  });

  it('残りの人が全員反対しても結果が同じなら、全員を待たずに決まった', () => {
    const votes = { a: 'portrait', b: 'portrait', c: 'portrait' };
    expect(orientationDecidedFrom({ ...base, votes, members: five, orientation: 'portrait' })).toBe(true);
  });

  it('抜けた人の票は数えない。スマホだけの人は待たない', () => {
    // 抜けた x と y が縦に入れていても、いる人は全員横
    const members = [member('a'), member('b'), member('p', 'phone')];
    const votes = { a: 'landscape', b: 'landscape', x: 'portrait', y: 'portrait' };
    expect(orientationDecidedFrom({ ...base, votes, members, orientation: 'landscape' })).toBe(true);
  });

  it('同数のときは、ホストがこのステップで向きを変えた（ならびを当てた）ときだけ決まった', () => {
    const members = [member('a'), member('b')];
    const votes = { a: 'landscape', b: 'portrait' };
    expect(orientationDecidedFrom({ ...base, votes, members, orientation: 'portrait' })).toBe(false);
    const h = hist({ kind: 'layout', at: 50, scope: ['orientation', 'layout'] });
    expect(orientationDecidedFrom({ ...base, votes, members, orientation: 'portrait', history: [h], since: 40 })).toBe(true);
    // ステップの始まりより前の操作は数えない
    expect(orientationDecidedFrom({ ...base, votes, members, orientation: 'portrait', history: [h], since: 60 })).toBe(false);
    // ブロックを動かしただけ（向きを変えない）は数えない
    const drag = hist({ kind: 'layout', at: 50, scope: ['layout'] });
    expect(orientationDecidedFrom({ ...base, votes, members, orientation: 'portrait', history: [drag], since: 40 })).toBe(false);
  });

  it('決めた印の自動保存があれば、票を待たない', () => {
    const s = snap({ name: orientationDecidedName('portrait'), at: 5, design: JSON.stringify({ orientation: 'portrait' }) });
    expect(orientationDecidedFrom({ ...base, votes: {}, members: five, orientation: 'portrait', snapshots: [s] })).toBe(true);
    expect(orientationDecidedFrom({ ...base, votes: {}, members: five, orientation: 'landscape', snapshots: [s] })).toBe(false);
  });
});

describe('スタイルが変わった（このステップになってから）', () => {
  const t0 = THEMES[0]!;
  const t1 = THEMES[1]!;
  const mark = snap({ name: '「ならべる」のおわり', at: 100, design: JSON.stringify({ theme: t0 }) });

  it('ステップの始まりより新しい kind theme の履歴', () => {
    expect(styleAppliedFrom([hist({ kind: 'theme', at: 150 })], mark, t1)).toBe(true);
    // 前のステップでの反映は数えない（スタイルも始まりと同じ）
    expect(styleAppliedFrom([hist({ kind: 'theme', at: 50 })], mark, t0)).toBe(false);
    expect(styleAppliedFrom([], mark, t0)).toBe(false);
  });

  it('履歴が押し出されても、始まりとスタイルがちがえば ✓ のまま', () => {
    expect(styleAppliedFrom([], mark, t1)).toBe(true);
  });

  it('すき間（自動調整）だけのちがいは反映ではない。キーの順番がちがっても同じ', () => {
    const shuffled = Object.fromEntries(Object.entries(t0).reverse()) as typeof t0;
    expect(styleAppliedFrom([], mark, { ...shuffled, density: t0.density + 0.1 })).toBe(false);
  });

  it('反映を元に戻した（履歴が消え、スタイルも始まりにもどった）ら ✓ を外す', () => {
    expect(styleAppliedFrom([], mark, t0)).toBe(false);
  });

  it('目じるしが無ければ、時刻を問わず kind theme の履歴で決める', () => {
    expect(styleAppliedFrom([hist({ kind: 'theme', at: 1 })], null, t0)).toBe(true);
    expect(styleAppliedFrom([hist({ kind: 'size', at: 1 })], null, t0)).toBe(false);
  });
});

describe('ブロックを動かした・協力者の呼び方', () => {
  it('ブロックは、向きを変えない layout の履歴だけ', () => {
    expect(blocksMovedFrom([hist({ kind: 'layout', at: 10, scope: ['layout'] })], 5)).toBe(true);
    expect(blocksMovedFrom([hist({ kind: 'layout', at: 10, scope: ['orientation', 'layout'] })], 5)).toBe(false);
    expect(blocksMovedFrom([hist({ kind: 'layout', at: 1, scope: ['layout'] })], 5)).toBe(false);
  });

  it('呼び方: すしの名前になっている、または呼び方を変えた履歴がある', () => {
    expect(namesChosenFrom([], { flags: { anata: true, participantNames: 'sushi' } })).toBe(true);
    expect(namesChosenFrom([], { flags: { anata: true, participantNames: 'letter' } })).toBe(false);
    const back = hist({
      kind: 'flag',
      at: 1,
      before: JSON.stringify({ flags: { anata: true, participantNames: 'sushi' } }),
      after: JSON.stringify({ flags: { anata: true, participantNames: 'letter' } }),
    });
    expect(namesChosenFrom([back], { flags: { anata: true, participantNames: 'letter' } })).toBe(true);
    // シールの欄を変えただけは、呼び方を選んだことにしない
    const anata = hist({
      kind: 'flag',
      at: 1,
      before: JSON.stringify({ flags: { anata: true, participantNames: 'letter' } }),
      after: JSON.stringify({ flags: { anata: false, participantNames: 'letter' } }),
    });
    expect(namesChosenFrom([anata], { flags: { anata: false, participantNames: 'letter' } })).toBe(false);
  });
});

describe('スタイルの候補', () => {
  it('用意したスタイル + 言葉でリクエストして返ってきたスタイルの案（イラストの案は入れない）', () => {
    const c = styleCandidates({
      r2: { reqId: 'r2', at: 20, cards: [{ kind: 'theme', label: 'ミント' }, { kind: 'image', label: 'のれん' }] },
      r1: { reqId: 'r1', at: 10, cards: [{ kind: 'choice', label: 'どっち' }, { kind: 'theme', label: '' }] },
    });
    expect(c.length).toBe(THEMES.length + 2);
    expect(c[0]).toEqual({ id: `theme:${THEMES[0]!.id}`, label: THEMES[0]!.name });
    expect(c.slice(-2)).toEqual([
      { id: 'opt:r1:1', label: 'リクエストの案' },
      { id: 'opt:r2:0', label: 'ミント' },
    ]);
  });
});

describe('みんなに見えているポスターの測りもの（プレビュー中）', () => {
  it('プレビュー中はプレビュー前の値。プレビューをやめた直後の古い値は使わない', () => {
    const design = signal({ a: 1 });
    const m = signal<PosterMetrics | null>(null);
    const trying = signal<TryState | null>(null);
    const ctx = { metrics: m, trying, store: { design } } as unknown as AppContext;
    expect(sharedMetrics(ctx)).toBeNull();
    const fits = metrics(-10);
    m.value = fits;
    expect(sharedMetrics(ctx)).toBe(fits);
    // プレビュー（縦向きにすると、はみ出す）
    trying.value = { label: 'x', patch: {}, apply: () => undefined };
    m.value = metrics(300);
    expect(sharedMetrics(ctx)).toBe(fits);
    // やめた直後: 舞台はまだプレビューの値を持っている → 前の値
    trying.value = null;
    expect(sharedMetrics(ctx)).toBe(fits);
    // 測り直しが届いた
    const fresh = metrics(-12);
    m.value = fresh;
    expect(sharedMetrics(ctx)).toBe(fresh);
    // プレビュー中に、ほかの人がデザインを変えた → 分からない（null）
    trying.value = { label: 'y', patch: {}, apply: () => undefined };
    design.value = { a: 2 };
    expect(sharedMetrics(ctx)).toBeNull();
  });
});

// ───── 本物の部屋（store）で ─────

const PACK = {
  kind: 'dummy',
  blocks: {
    title: {
      variants: [
        { id: 'toi', label: '問いかけ' },
        { id: 'ketsuron', label: '結論' },
        { id: 'katari', label: '語り' },
      ],
    },
  },
};

function memoryKV(): KeyValue & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

function fakeCtx(store: Party['host']) {
  return {
    store,
    packs: { source: signal<'dummy' | 'file' | 'shared'>('dummy'), pack: signal(PACK) },
    link: { roomId: store.roomId, firebase: null, key: null, mode: null },
    metrics: signal<PosterMetrics | null>(null),
    trying: signal<TryState | null>(null),
    distance: signal('fit'),
    tool: signal('view'),
    pickedPart: signal(null),
    panel: signal('lobby'),
  } as unknown as AppContext & { metrics: ReturnType<typeof signal<PosterMetrics | null>> };
}

let parties: Party[] = [];
async function room(guests: number): Promise<Party> {
  const p = await party(guests);
  parties.push(p);
  return p;
}
afterEach(() => {
  for (const p of parties) p.destroy();
  parties = [];
});

describe('readFacts（本物の部屋で）', () => {
  it('人数は、いまいる PC のメンバーだけ。スマホだけの人と抜けた人は数えない。ホストも 1 人に数える', async () => {
    const p = await room(3);
    // u3 はスマホで入り直す
    p.all[3]!.updateProfile({ device: 'phone' });
    await p.settle();
    const ctx = fakeCtx(p.guests[0]!);
    const local = createGuideLocal(p.roomId, { session: memoryKV(), local: memoryKV() });
    let f = readFacts(ctx, local);
    expect(f.pcCount).toBe(3);
    expect(f.othersCount).toBe(3);
    // 投票: ホスト・u1・スマホの u3
    p.host.vote('title', 'toi');
    p.guests[0]!.vote('title', 'katari');
    p.all[3]!.vote('title', 'toi');
    await p.settle();
    f = readFacts(ctx, local);
    expect(f.titleVotedPc).toBe(2);
    expect(f.myTitleVote).toBe('katari');
    expect(tasksFor('daimoku', f)[1]!.sub).toBe('2/3人が投票済み');
    // ホストが抜けた（票は部屋に残っているが、数えない）
    p.host.leave();
    await p.settle();
    f = readFacts(ctx, local);
    expect(f.pcCount).toBe(2);
    expect(f.titleVotedPc).toBe(1);
    expect(tasksFor('daimoku', f)[1]!.sub).toBe('1/2人が投票済み');
  });

  it('タイトル: 決定はあとから入った人・読みこみ直した人にも ✓。メンバーの「全員に反映」は決定ではない', async () => {
    const p = await room(1);
    const guest = p.guests[0]!;
    await p.host.setMission('daimoku');
    // メンバーがプレビューを全員に反映（kind 'title' の履歴が残る）
    guest.setTitleVariant('katari');
    await p.settle();
    const ctx = fakeCtx(guest);
    const local = createGuideLocal(p.roomId, { session: memoryKV(), local: memoryKV() });
    expect(readFacts(ctx, local).titleDecided).toBe(false);
    // ホストが決定する（パネルの decide と同じ: 案を当てて、決定の自動保存）
    p.host.setTitleVariant('ketsuron');
    p.host.saveSnapshot(decidedName('結論'), true);
    await p.settle();
    expect(readFacts(ctx, local).titleDecided).toBe(true);
    // ホストだけ本番の文章（ラベルがちがう）でも、メンバーの画面で ✓
    const ctx2 = fakeCtx(guest);
    (ctx2.packs.pack as ReturnType<typeof signal>).value = { blocks: { title: { variants: [{ id: 'toi', label: 'A' }, { id: 'ketsuron', label: 'B' }, { id: 'katari', label: 'C' }] } } };
    expect(readFacts(ctx2, local).titleDecided).toBe(true);
    // あとから入った人
    const late = await (async () => {
      const { openRoom } = await import('../../store/room.ts');
      const { CountingAdapter } = await import('../../store/testkit.ts');
      const s = openRoom({ adapter: new CountingAdapter({ hub: p.hub }), roomId: p.roomId, uid: 'u9'.padEnd(16, 'x') });
      p.all.push(s);
      await p.settle();
      await s.join({ name: '遅れた', avatar: 'ika', device: 'pc' });
      await p.settle();
      return s;
    })();
    const lateFacts = readFacts(fakeCtx(late), createGuideLocal(p.roomId, { session: memoryKV(), local: memoryKV() }));
    expect(lateFacts.titleDecided).toBe(true);
    // 決定のあとに来た人にも、見比べる・投票を「いま」にしない（もう決まったことを、やれと言わない）
    expect(tasksFor('daimoku', lateFacts).map((t) => t.state)).toEqual(['done', 'done', 'done']);
  });

  it('スタイル: このステップになってからの反映だけ。元に戻すと外れる', async () => {
    const p = await room(1);
    const guest = p.guests[0]!;
    await p.host.setMission('daimoku');
    // レイアウトのステップのうちに、ホストがスタイルを変えていた
    await p.host.setMission('narabe');
    p.host.applyTheme(THEMES[2]!);
    await p.settle();
    await p.host.setMission('funiki');
    await p.settle();
    const ctx = fakeCtx(guest);
    const local = createGuideLocal(p.roomId, { session: memoryKV(), local: memoryKV() });
    expect(readFacts(ctx, local).styleApplied).toBe(false);
    guest.applyTheme(THEMES[3]!);
    await p.settle();
    expect(readFacts(ctx, local).styleApplied).toBe(true);
    expect(readFacts(fakeCtx(p.host), local).styleApplied).toBe(true);
    // 自分の反映は、プレビューした行も ✓ にする
    expect(readFacts(ctx, local).themePreviewed).toBe(true);
    expect(guest.undo()).toBe(true);
    await p.settle();
    expect(readFacts(ctx, local).styleApplied).toBe(false);
  });

  it('スタイル: ♡は、いる人の♡だけを数え、上位を出す', async () => {
    const p = await room(2);
    const [a, b] = p.guests as [Party['host'], Party['host']];
    const k1 = `theme:${THEMES[1]!.id}`;
    const k2 = `theme:${THEMES[2]!.id}`;
    p.host.toggleLike(k1);
    a.toggleLike(k1);
    a.toggleLike(k2);
    b.toggleLike(k2);
    b.toggleLike(k1);
    // イラストの案への♡は、スタイルの♡に数えない
    p.host.toggleLike('opt:zzz:0');
    await p.settle();
    const ctx = fakeCtx(p.host);
    const local = createGuideLocal(p.roomId, { session: memoryKV(), local: memoryKV() });
    let f = readFacts(ctx, local);
    expect(f.styleLikedPc).toBe(3);
    expect(f.myStyleLike).toBe(true);
    expect(f.topStyles.map((x) => [x.id, x.count])).toEqual([
      [k1, 3],
      [k2, 2],
    ]);
    b.leave();
    await p.settle();
    f = readFacts(ctx, local);
    expect(f.styleLikedPc).toBe(2);
    // 同数（1・1… ではなく 2・1）。b が抜けたので k1=2, k2=1
    expect(f.topStyles.map((x) => x.count)).toEqual([2, 1]);
  });

  it('レイアウト: 用紙に収まるかは、測れるまで「確認中」。プレビュー中の値で決めない', async () => {
    const p = await room(0);
    await p.host.setMission('narabe');
    const ctx = fakeCtx(p.host);
    const local = createGuideLocal(p.roomId, { session: memoryKV(), local: memoryKV() });
    expect(readFacts(ctx, local).overflowY).toBeNull();
    ctx.metrics.value = metrics(-5, false);
    expect(readFacts(ctx, local).overflowY).toBeNull(); // 書体の読みこみ前は測りなおしになる
    ctx.metrics.value = metrics(-5);
    expect(readFacts(ctx, local).overflowY).toBe(-5);
    (ctx.trying as ReturnType<typeof signal>).value = { label: '縦', patch: { orientation: 'portrait' }, apply: () => undefined };
    ctx.metrics.value = metrics(400);
    expect(readFacts(ctx, local).overflowY).toBe(-5);
  });

  it('レイアウト: 向きは、全員の票がそろうか、ホストが当てるまで決まらない', async () => {
    const p = await room(2);
    await p.host.setMission('daimoku');
    await p.host.setMission('narabe');
    const ctx = fakeCtx(p.guests[0]!);
    const local = createGuideLocal(p.roomId, { session: memoryKV(), local: memoryKV() });
    const cur = p.host.design.value.orientation;
    const other = cur === 'landscape' ? 'portrait' : 'landscape';
    p.host.vote('orientation', cur);
    await p.settle();
    expect(readFacts(ctx, local).orientationDecided).toBe(false);
    p.guests[0]!.vote('orientation', other);
    p.guests[1]!.vote('orientation', other);
    await p.settle();
    // 票は other が多いが、ポスターはまだ cur
    expect(readFacts(ctx, local).orientationDecided).toBe(false);
    const preset = LAYOUT_PRESETS.find((x) => x.orientation === other)!;
    p.host.applyPreset(preset);
    await p.settle();
    const f = readFacts(ctx, local);
    expect(f.orientationDecided).toBe(true);
    expect(f.orientationVotedPc).toBe(3);
  });

  it('イラスト: レーンの数と、置いた数', async () => {
    const p = await room(1);
    const ctx = fakeCtx(p.guests[0]!);
    const local = createGuideLocal(p.roomId, { session: memoryKV(), local: memoryKV() });
    expect(readFacts(ctx, local).assetCount).toBe(0);
    const id = await p.host.addAsset({ kind: 'drawing', label: 'まぐろ', mock: false }, tinyImages());
    await p.settle();
    expect(readFacts(ctx, local).assetCount).toBe(1);
    expect(readFacts(ctx, local).placedCount).toBe(0);
    p.host.addSticker({ assetId: id, anchor: 'page', x: 10, y: 10, w: 200 });
    await p.settle();
    expect(readFacts(ctx, local).placedCount).toBe(1);
    p.host.removeAsset(id);
    await p.settle();
    const f = readFacts(ctx, local);
    expect(f.assetCount).toBe(0);
    expect(f.placedCount).toBe(0);
  });

  it('仕上げ: チェックはサンプルの文章を数えない。測れていなければ null。ロックで完成', async () => {
    const p = await room(1);
    const ctx = fakeCtx(p.guests[0]!);
    const local = createGuideLocal(p.roomId, { session: memoryKV(), local: memoryKV() });
    expect(readFacts(ctx, local).checksLeft).toBe(1); // タイトルが決まっていない（ほかは測っている途中）
    p.host.saveSnapshot(decidedName('問いかけ'), true);
    await p.settle();
    expect(readFacts(ctx, local).checksLeft).toBeNull();
    ctx.metrics.value = metrics(-5);
    expect(readFacts(ctx, local).checksLeft).toBe(0);
    ctx.metrics.value = metrics(30);
    expect(readFacts(ctx, local).checksLeft).toBe(1);
    p.host.setLocked(true);
    await p.settle();
    expect(readFacts(ctx, local).locked).toBe(true);
  });

  it('入室前でも落ちない（名前は null、自分の票は無い）', async () => {
    const p = await party(1, { join: false });
    parties.push(p);
    const f = readFacts(fakeCtx(p.guests[0]!), createGuideLocal(p.roomId, { session: null, local: null }));
    expect(f.me).toBeNull();
    expect(f.pcCount).toBe(0);
    expect(f.step).toBe('lobby');
    expect(tasksFor('lobby', f)[0]!.state).toBe('now');
  });

  it('読みこみ直し: 手元の印は同じタブの sessionStorage から読みもどす', async () => {
    const p = await room(0);
    const session = memoryKV();
    const a = createGuideLocal(p.roomId, { session, local: memoryKV() });
    a.markTitleSeen('ketsuron');
    a.markTitleSeen('katari');
    const b = createGuideLocal(p.roomId, { session, local: memoryKV() });
    const f = readFacts(fakeCtx(p.host), b);
    expect(f.titlesSeen.sort()).toEqual(['katari', 'ketsuron', 'toi']);
    expect(tasksFor('daimoku', f)[0]!.state).toBe('done');
  });
});
