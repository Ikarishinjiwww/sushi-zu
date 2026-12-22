/** 協力者の呼び名（いつもすしの名前。8 種類から選び直せる。3 人は必ずちがう） */
import { afterEach, expect, it } from 'vitest';
import type { ContentPack } from '../contracts/content.ts';
import { normalizeDesign, normalizeSushiNames, participantSushi } from '../contracts/design.ts';
import type { ParticipantSushi } from '../contracts/design.ts';
import { defaultDesign } from './room.ts';
import { party } from './testkit.ts';
import type { Party } from './testkit.ts';

let p: Party | null = null;
afterEach(() => {
  for (const s of p?.all ?? []) expect(s.lastError.value).toBeNull();
  p?.destroy();
  p = null;
});
const START = { A: 'maguro', B: 'ebi', C: 'tamago' };
const packOf = (A: string, B: string, C: string) => ({ participants: { A: { letter: 'A', sushi: A }, B: { letter: 'B', sushi: B }, C: { letter: 'C', sushi: C } } }) as Pick<ContentPack, 'participants'>;

it('読み方: 選んだもの → 内容包 → まぐろ・えび・たまご。どう組み合わせても、3 人はちがうすし', () => {
  expect(participantSushi({}, null)).toEqual(START);
  expect(participantSushi({}, packOf('いか', 'えび', 'しらない'))).toEqual({ A: 'ika', B: 'ebi', C: 'tamago' });
  // B の初めの値を A が選んでいる（2 人が同時に選んだときなど）
  expect(new Set(Object.values(participantSushi({ sushiNames: { A: 'ebi' } }, null))).size).toBe(3);
  expect(normalizeSushiNames({ A: 'salmon', B: 'salmon', C: 'shari', D: 'ika' })).toEqual({ A: 'salmon' });
  const all = ['maguro', 'ebi', 'tamago', 'ikura', undefined] as (ParticipantSushi | undefined)[];
  for (const A of all) for (const B of all) for (const C of all) expect(new Set(Object.values(participantSushi({ sushiNames: { A, B, C } }, packOf('えび', 'えび', 'いくら')))).size).toBe(3);
});

it("古いルームの 'letter' も 'sushi' で開く。'letter' には変えられない", async () => {
  const d = defaultDesign();
  expect(d.flags.participantNames).toBe('sushi');
  expect(normalizeDesign({ ...d, flags: { ...d.flags, participantNames: 'letter' } }, d).flags.participantNames).toBe('sushi');
  p = await party(1);
  p.host.setFlag('participantNames', 'letter');
  p.hub.poke(p.roomId, 'design/flags/participantNames', 'letter');
  await p.settle();
  expect(p.guests[0].design.value.flags.participantNames).toBe('sushi');
  expect(p.host.history.value).toHaveLength(0);
});

it('替える → 全員に届く・履歴 1 件・元に戻す・使用中は断る・保存と書き出しに入る・ロック中は何もしない', async () => {
  p = await party(1);
  const [h, g] = p.all;
  expect(g.setParticipantSushi('A', 'ebi')).toBe(false);
  expect(g.setParticipantSushi('A', 'shari' as ParticipantSushi)).toBe(false);
  expect(g.setParticipantSushi('A', 'maguro')).toBe(true);
  expect(h.history.value).toHaveLength(0);
  expect(g.setParticipantSushi('A', 'salmon')).toBe(true);
  await p.settle();
  expect(participantSushi(h.design.value)).toEqual({ ...START, A: 'salmon' });
  expect(h.history.value.map((x) => x.label)).toEqual(['協力者Aさんの呼び名を「サーモン」に変更']);
  // あいた「まぐろ」は、ほかの人が使える
  expect(h.setParticipantSushi('B', 'maguro')).toBe(true);
  await p.settle();
  const file = await h.exportProject();
  const snap = h.saveSnapshot('いま');
  await p.settle();
  expect(h.undo()).toBe(true);
  await p.settle(30);
  expect(participantSushi(g.design.value)).toEqual({ ...START, A: 'salmon' });
  expect(g.undo()).toBe(true);
  await p.settle(30);
  expect(participantSushi(g.design.value)).toEqual(START);
  h.restoreSnapshot(snap);
  await p.settle(30);
  expect(participantSushi(g.design.value)).toEqual({ A: 'salmon', B: 'maguro', C: 'tamago' });
  const q = await party(0);
  expect((await q.host.importProject(JSON.parse(JSON.stringify(file)))).ok).toBe(true);
  expect(participantSushi(q.host.design.value)).toEqual({ A: 'salmon', B: 'maguro', C: 'tamago' });
  q.destroy();
  h.setLocked(true);
  await p.settle();
  expect(g.setParticipantSushi('C', 'ika')).toBe(false);
});
