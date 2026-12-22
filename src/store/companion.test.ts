/**
 * スマホをカメラとしてつなぐ: 自分のパソコンに出た QR で開いたスマホは、別のメンバーにならず、持ち主のカメラになる。
 * リンク（o=・on=・oa=）と、店（Member.owner・members・companions・投票と♡・イラストの by）。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { newRoomId } from '../contracts/room.ts';
import type { RoomLink } from '../contracts/store.ts';
import { formatLink, inviteUrl, hostUrl, parseLink } from './link.ts';
import { readMember } from './sanitize.ts';
import { party, tinyImages } from './testkit.ts';
import type { Party } from './testkit.ts';

const OWNER = { uid: 'u0xxxxxxxxxxxxxx', name: 'みどり', avatar: 'ebi' as const };

describe('リンク: つなぐ相手（m=cam のとき o=・on=・oa=）', () => {
  it('行って戻る（名前は日本語でも、記号でも）', () => {
    const roomId = newRoomId();
    for (const name of ['みどり', 'A&B=1#', 'すし 好き']) {
      const link: RoomLink = { roomId, firebase: null, key: null, mode: 'cam', owner: { ...OWNER, name } };
      const back = parseLink(formatLink(link));
      expect(back?.owner).toEqual({ ...OWNER, name });
      expect(back?.mode).toBe('cam');
    }
  });
  it('カメラのリンクでないとき・ホスト用・形のおかしい値は、相手を入れない', () => {
    const roomId = newRoomId();
    expect(formatLink({ roomId, firebase: null, key: null, mode: null, owner: OWNER })).not.toContain('o=');
    expect(hostUrl({ roomId, firebase: null, key: null, mode: 'cam', owner: OWNER }, 'A'.repeat(32), 'https://x.example/')).not.toContain('o=');
    const base = `r=${roomId}&m=cam`;
    expect(parseLink(`${base}&o=${OWNER.uid}&on=x&oa=ebi`)?.owner).toEqual({ ...OWNER, name: 'x' });
    for (const bad of [
      `${base}&o=UPPERCASEXXXXXXX&on=x&oa=ebi`,
      `${base}&o=short&on=x&oa=ebi`,
      `${base}&o=${OWNER.uid}&on=&oa=ebi`,
      `${base}&o=${OWNER.uid}&on=%20%20&oa=ebi`,
      `${base}&o=${OWNER.uid}&on=x&oa=pizza`,
      `${base}&o=${OWNER.uid}&oa=ebi`,
      `r=${roomId}&o=${OWNER.uid}&on=x&oa=ebi`,
    ]) {
      const l = parseLink(bad);
      expect(l).not.toBeNull();
      expect(l?.owner ?? null).toBeNull();
    }
    // 長い名前は 8 字まで
    expect(parseLink(`${base}&o=${OWNER.uid}&on=${encodeURIComponent('あいうえおかきくけこ')}&oa=ebi`)?.owner?.name).toBe('あいうえおかきく');
  });
  it('招待の URL は、カメラのリンクなら相手を入れる（スマホの QR）。合いことばは入れない', () => {
    const roomId = newRoomId();
    const u = inviteUrl({ roomId, firebase: null, key: null, mode: 'cam', owner: OWNER, host: 'A'.repeat(32) }, 'https://x.example/app/');
    expect(u).toContain(`o=${OWNER.uid}`);
    expect(u).not.toContain('h=');
    expect(parseLink(u.slice(u.indexOf('#')))?.owner).toEqual(OWNER);
  });
});

describe('店: つないだスマホ', () => {
  let parties: Party[] = [];
  afterEach(() => {
    for (const p of parties) {
      for (const s of p.all) expect(s.lastError.value).toBeNull();
      p.destroy();
    }
    parties = [];
  });

  it('readMember: owner は uid の形で、自分でないときだけ', () => {
    expect(readMember('u1xxxxxxxxxxxxxx', { name: 'a', avatar: 'ebi', owner: 'u0xxxxxxxxxxxxxx' })?.owner).toBe('u0xxxxxxxxxxxxxx');
    expect(readMember('u1xxxxxxxxxxxxxx', { name: 'a', avatar: 'ebi', owner: 'u1xxxxxxxxxxxxxx' })?.owner).toBeUndefined();
    expect(readMember('u1xxxxxxxxxxxxxx', { name: 'a', avatar: 'ebi', owner: 'BAD' })?.owner).toBeUndefined();
    expect(readMember('u1xxxxxxxxxxxxxx', { name: 'a', avatar: 'ebi', owner: 5 })?.owner).toBeUndefined();
  });

  it('members に入らず companions に入る。同じアイコンでも、だれのアイコンも変わらない。投票・♡ は何もしない。イラストの by は持ち主', async () => {
    const p = await party(2, { join: false });
    parties.push(p);
    const [host, pc, phone] = p.all;
    await host.join({ name: 'あお', avatar: 'maguro', device: 'pc' });
    await pc.join({ name: 'みどり', avatar: 'ebi', device: 'pc' });
    await p.settle();
    await phone.join({ name: 'みどり', avatar: 'ebi', device: 'phone', owner: pc.uid });
    await p.settle();
    for (const s of p.all) {
      expect(s.members.value.map((m) => m.uid)).toEqual([host.uid, pc.uid]);
      expect(s.companions.value.map((m) => [m.uid, m.owner])).toEqual([[phone.uid, pc.uid]]);
    }
    expect(phone.me.value?.owner).toBe(pc.uid);
    expect(pc.me.value?.avatar).toBe('ebi');
    // 投票・♡ は何もしない
    phone.vote('title', 'toi');
    phone.toggleLike('theme:mint');
    await p.settle();
    expect(host.votes.value.title?.[phone.uid]).toBeUndefined();
    expect(host.likes.value['theme:mint'] ?? []).not.toContain(phone.uid);
    pc.vote('title', 'toi');
    await p.settle();
    expect(host.votes.value.title?.[pc.uid]).toBe('toi');
    // スマホで撮ったイラストは、持ち主が追加したもの
    const id = await phone.addAsset({ kind: 'drawing', label: 'え', mock: false }, tinyImages());
    await p.settle();
    expect(host.assets.value.find((a) => a.id === id)?.by).toBe(pc.uid);
    // 名前やアイコンを変えても、持ち主は残る（読みこみ直しの書き直しでも）
    phone.updateProfile({ name: 'みどり2' });
    await p.settle();
    expect(host.companions.value[0]?.owner).toBe(pc.uid);
  });

  it('自分を指す owner・形のおかしい owner は、ふつうのメンバーとして入る（スマホだけで参加する人）', async () => {
    const p = await party(2, { join: false });
    parties.push(p);
    const [host, a, b] = p.all;
    await host.join({ name: 'あお', avatar: 'maguro', device: 'pc' });
    await a.join({ name: 'き', avatar: 'tamago', device: 'phone', owner: a.uid });
    // @ts-expect-error 形のおかしい値も受ける（無視する）
    await b.join({ name: 'く', avatar: 'ikura', device: 'phone', owner: 42 });
    await p.settle();
    expect(host.members.value.map((m) => m.uid)).toEqual([host.uid, a.uid, b.uid]);
    expect(host.companions.value).toEqual([]);
    a.vote('title', 'katari');
    await p.settle();
    expect(host.votes.value.title?.[a.uid]).toBe('katari');
  });
});
