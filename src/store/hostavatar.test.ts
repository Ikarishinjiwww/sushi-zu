/**
 * ホストだけのアバター 'shari' と、協力者の表し方（いつも A・B・C）。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { normalizeDesign } from '../contracts/design.ts';
import { HOST_AVATAR, SUSHI_AVATARS, SUSHI_LABEL, newRoomId } from '../contracts/room.ts';
import { formatLink, parseLink } from './link.ts';
import { defaultDesign, openRoom } from './room.ts';
import { readOptions, readProfile } from './sanitize.ts';
import { CountingAdapter, party } from './testkit.ts';
import type { Party } from './testkit.ts';

let parties: Party[] = [];
async function room(guests: number): Promise<Party> {
  const p = await party(guests, { join: false });
  parties.push(p);
  return p;
}
afterEach(() => {
  for (const p of parties) {
    for (const s of p.all) expect(s.lastError.value).toBeNull();
    p.destroy();
  }
  parties = [];
});

describe("ホストだけのアバター 'shari'", () => {
  it('選ぶ 8 つの列には入っていない。名前は「シャリ」。リンクと、覚えた名前は通す', () => {
    expect(SUSHI_AVATARS).not.toContain(HOST_AVATAR);
    expect(SUSHI_LABEL.shari).toBe('シャリ');
    expect(readProfile({ name: 'あお', avatar: 'shari', device: 'pc' })?.avatar).toBe('shari');
    const owner = { uid: 'u0xxxxxxxxxxxxxx', name: 'あお', avatar: HOST_AVATAR };
    expect(parseLink(formatLink({ roomId: newRoomId(), firebase: null, key: null, mode: 'cam', owner }))?.owner).toEqual(owner);
  });

  it('ホストは使える。ほかの人は、入るときも変えるときも使えない（空いているものになる・いまのまま）', async () => {
    const p = await room(1);
    const [h, g] = p.all;
    await h.join({ name: 'あお', avatar: 'shari', device: 'pc' });
    await p.settle();
    await g.join({ name: 'き', avatar: 'shari', device: 'pc' });
    await p.settle();
    expect(g.members.value.map((m) => m.avatar)).toEqual(['shari', 'maguro']);
    g.updateProfile({ avatar: 'ebi' });
    g.updateProfile({ avatar: 'shari' });
    await p.settle();
    expect(h.members.value.map((m) => m.avatar)).toEqual(['shari', 'ebi']);
  });

  it('ルームの情報が届く前に join しても（読みこみ直し）、ホストは shari のまま。ほかの人は、届いてから替わる', async () => {
    const p = await room(1);
    const [h, g] = p.all;
    await h.join({ name: 'あお', avatar: 'maguro', device: 'pc' });
    await p.settle();
    // 同じ部屋を、同じ uid で開き直して、待たずに join する
    const again = (uid: string) => {
      const s = openRoom({ adapter: new CountingAdapter({ hub: p.hub }), roomId: p.roomId, uid });
      p.all.push(s);
      expect(s.meta.value).toBeNull();
      void s.join({ name: 'もう一度', avatar: 'shari', device: 'pc' });
      expect(s.me.value?.avatar).toBe('shari');
      return s;
    };
    const h2 = again(h.uid);
    await p.settle(30);
    expect(h2.isHost.value).toBe(true);
    expect(h2.me.value?.avatar).toBe('shari');
    const g2 = again(g.uid);
    await p.settle(30);
    expect(g2.isHost.value).toBe(false);
    expect(g2.me.value?.avatar).toBe('maguro');
    expect(h.members.value.map((m) => m.avatar)).toEqual(['shari', 'maguro']);
  });

  it('ホストのつないだスマホは shari のまま。ほかの人のスマホは使えない', async () => {
    const p = await room(3);
    const [h, g, hp, gp] = p.all;
    await h.join({ name: 'あお', avatar: 'shari', device: 'pc' });
    await g.join({ name: 'き', avatar: 'ebi', device: 'pc' });
    await p.settle();
    await hp.join({ name: 'あお', avatar: 'shari', device: 'phone', owner: h.uid });
    await gp.join({ name: 'き', avatar: 'shari', device: 'phone', owner: g.uid });
    await p.settle();
    expect(hp.me.value?.avatar).toBe('shari');
    expect(gp.me.value?.avatar).not.toBe('shari');
  });

  it('ホストがほかの人に移ったら、前のホストの shari は空いているものに替わる', async () => {
    const p = await room(1);
    const [h, g] = p.all;
    await h.join({ name: 'あお', avatar: 'shari', device: 'pc' });
    await g.join({ name: 'き', avatar: 'maguro', device: 'pc' });
    await p.settle();
    p.hub.poke(p.roomId, 'meta/hostUid', g.uid);
    await p.settle(30);
    expect(g.isHost.value).toBe(true);
    expect(h.me.value?.avatar).toBe('ebi');
    g.updateProfile({ avatar: 'shari' });
    await p.settle();
    expect(h.members.value.map((m) => m.avatar).sort()).toEqual(['ebi', 'shari']);
  });
});

describe('協力者の表し方は、いつも A・B・C', () => {
  it("normalizeDesign は必ず 'letter'。setFlag('participantNames') は何もしない。前のルームの 'sushi' も A・B・C で開く", async () => {
    const d = defaultDesign();
    const old = { ...d, flags: { ...d.flags, participantNames: 'sushi' as const } };
    expect(normalizeDesign(old, old).flags.participantNames).toBe('letter');
    const p = await room(1);
    const [h, g] = p.all;
    await h.join({ name: 'あお', avatar: 'maguro', device: 'pc' });
    const n = h.history.value.length;
    h.setFlag('participantNames', 'sushi');
    p.hub.poke(p.roomId, 'design/flags/participantNames', 'sushi');
    await p.settle();
    expect(g.design.value.flags.participantNames).toBe('letter');
    expect(h.history.value.length).toBe(n);
    h.setFlag('anata', !d.flags.anata);
    await p.settle();
    expect(g.design.value.flags.anata).toBe(!d.flags.anata);
    expect(h.history.value.length).toBe(n + 1);
  });
});

describe('配置の案: 空の blockScale はデータベースで消えるので、{}（全部ふつう）として読む', () => {
  it('typeScale だけが残っていても {} が付く。何も変えない案は落とす', () => {
    const o = readOptions('r1', { say: '', cards: [{ kind: 'arrange', label: '案', typeScale: 0.95 }, { kind: 'arrange', label: '空' }] });
    expect(o?.cards).toEqual([{ kind: 'arrange', label: '案', typeScale: 0.95, blockScale: {} }]);
  });
});
