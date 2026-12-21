import { describe, expect, it } from 'vitest';
import { newRoomId } from '../contracts/room.ts';
import type { RoomLink } from '../contracts/store.ts';
import { bytesToB64url, utf8 } from './b64.ts';
import { formatLink, hostUrl, inviteUrl, isHostKey, newHostKey, parseLink } from './link.ts';
import { newKey } from './seal.ts';

const FB = { apiKey: 'AIzaFakeFakeFakeFakeFake_-123', databaseURL: 'https://example-default-rtdb.example.app', projectId: 'example-proj' };

describe('invite link', () => {
  it('round-trips every combination', () => {
    const roomId = newRoomId();
    const key = newKey();
    for (const firebase of [null, FB]) {
      for (const k of [null, key]) {
        for (const mode of [null, 'cam'] as const) {
          const link: RoomLink = { roomId, firebase, key: k, mode };
          const hash = formatLink(link);
          expect(parseLink(hash)).toEqual(link);
          expect(parseLink(`#${hash}`)).toEqual(link);
        }
      }
    }
  });

  it('inviteUrl replaces any existing hash and keeps the path', () => {
    const link: RoomLink = { roomId: newRoomId(), firebase: FB, key: null, mode: null };
    const url = inviteUrl(link, 'https://x.example/sushi/index.html?q=1#r=old');
    expect(url.startsWith('https://x.example/sushi/index.html?q=1&openExternalBrowser=1#r=')).toBe(true);
    expect(parseLink(new URL(url).hash)).toEqual(link);
  });

  it('garbage gives null or drops the bad field, never throws', () => {
    const roomId = newRoomId();
    const cases = [
      '',
      '#',
      '#r=',
      '#r=short',
      '#r=UPPERCASEUPPERCASEUP',
      '#r=' + 'a'.repeat(41),
      '#%E0%A4%A',
      '#r=' + roomId + '&r=x',
      'x'.repeat(10_000),
      null,
      undefined,
      42,
    ];
    for (const c of cases) expect(() => parseLink(c as string)).not.toThrow();
    expect(parseLink('#r=short')).toBeNull();
    expect(parseLink('x'.repeat(10_000))).toBeNull();
    const bad = (f: string) => parseLink(`#r=${roomId}&f=${f}&k=nope&m=video`);
    for (const f of [
      '!!!',
      bytesToB64url(utf8('not json')),
      bytesToB64url(utf8('{"a":1}')),
      bytesToB64url(utf8('["k"]')),
      bytesToB64url(utf8(JSON.stringify([FB.apiKey, 'http://insecure.example', FB.projectId]))),
      bytesToB64url(utf8(JSON.stringify([FB.apiKey, 'javascript:alert(1)', FB.projectId]))),
      bytesToB64url(utf8(JSON.stringify(['short', FB.databaseURL, FB.projectId]))),
      bytesToB64url(utf8(JSON.stringify([FB.apiKey, FB.databaseURL, 'Bad Project']))),
      bytesToB64url(new Uint8Array([0xff, 0xfe, 0xfd])),
    ]) {
      expect(bad(f)).toEqual({ roomId, firebase: null, key: null, mode: null });
    }
    expect(parseLink(`#r=${roomId}&k=${newKey().slice(0, 40)}`)?.key).toBeNull();
  });
});

describe('進行役の合いことば（h=）', () => {
  it('往復する。無いリンクは今までと同じ形', () => {
    const roomId = newRoomId();
    const host = newHostKey();
    expect(isHostKey(host)).toBe(true);
    for (const firebase of [null, FB]) {
      const link: RoomLink = { roomId, firebase, key: newKey(), mode: null, host };
      expect(parseLink(formatLink(link))).toEqual(link);
      expect(parseLink(`#${formatLink({ ...link, host: null })}`)).toEqual({ roomId, firebase, key: link.key, mode: null });
    }
  });

  it('形のちがう合いことばは、無いものとして読む・書かない', () => {
    const roomId = newRoomId();
    for (const h of ['short', 'a'.repeat(31), 'a'.repeat(33), 'a'.repeat(31) + '-', 'あ'.repeat(32), '']) {
      expect(parseLink(`#r=${roomId}&h=${encodeURIComponent(h)}`)).toEqual({ roomId, firebase: null, key: null, mode: null });
      expect(formatLink({ roomId, firebase: null, key: null, mode: null, host: h })).toBe(`r=${roomId}`);
    }
  });

  it('招待の URL には、渡されても h= を入れない。進行役のリンクには入る', () => {
    const host = newHostKey();
    const link: RoomLink = { roomId: newRoomId(), firebase: FB, key: newKey(), mode: 'cam', host };
    const inv = inviteUrl(link, 'https://x.example/app/?q=1#r=old&h=' + host);
    expect(inv).not.toContain('h=');
    expect(inv).not.toContain(host);
    expect(parseLink(new URL(inv).hash)?.host).toBeUndefined();
    const hu = hostUrl(link, host, 'https://x.example/app/#whatever');
    expect(parseLink(new URL(hu).hash)).toEqual({ ...link, mode: null });
    expect(hostUrl(link, 'bad', 'https://x.example/app/')).not.toContain('h=');
  });

  it('合いことばは毎回ちがい、英数字だけ', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i += 1) {
      const k = newHostKey();
      expect(k).toMatch(/^[A-Za-z0-9]{32}$/);
      seen.add(k);
    }
    expect(seen.size).toBe(200);
  });
});

describe('招待の URL と LINE', () => {
  it('# の前に ?openExternalBrowser=1。# の後ろは今までと同じ。2 回は付けない', () => {
    const link: RoomLink = { roomId: newRoomId(), firebase: FB, key: newKey(), mode: null };
    const url = inviteUrl(link, 'https://x.example/sushi/#r=old');
    expect(url).toBe(`https://x.example/sushi/?openExternalBrowser=1#${formatLink(link)}`);
    expect(inviteUrl(link, 'https://x.example/sushi/?openExternalBrowser=1#x')).toBe(`https://x.example/sushi/?openExternalBrowser=1#${formatLink(link)}`);
    expect(parseLink(new URL(url).hash)).toEqual(link);
    expect(inviteUrl({ ...link, host: newHostKey() }, 'https://x.example/sushi/')).not.toContain('h=');
    expect(hostUrl(link, newHostKey(), 'https://x.example/sushi/')).not.toContain('openExternalBrowser');
  });
});
