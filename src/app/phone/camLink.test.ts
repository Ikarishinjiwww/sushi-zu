import { describe, expect, it } from 'vitest';
import { parseLink } from '../../store/index.ts';
import { camLinkFor } from './camLink.ts';

const link = { roomId: 'a'.repeat(20), firebase: null, key: null, mode: null } as const;
const UID = 'membbbbbbbbbbbb1';

describe('スマホをカメラとしてつなぐリンク', () => {
  it('自分の uid・名前・アイコンが入り、開くと owner が読める', () => {
    const url = camLinkFor({ link, uid: UID, me: { name: 'みどり', avatar: 'ebi' }, fallback: '' }, 'https://example.test/app/');
    const back = parseLink(url.slice(url.indexOf('#')));
    expect(back?.mode).toBe('cam');
    expect(back?.owner).toEqual({ uid: UID, name: 'みどり', avatar: 'ebi' });
    expect(back?.roomId).toBe(link.roomId);
  });
  it('まだ入っていなければ、つなぐ相手を入れない（ふつうの m=cam）', () => {
    const url = camLinkFor({ link, uid: UID, me: null, fallback: '' }, 'https://example.test/app/');
    const back = parseLink(url.slice(url.indexOf('#')));
    expect(back?.mode).toBe('cam');
    expect(back?.owner ?? null).toBeNull();
  });
});
