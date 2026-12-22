import { afterEach, describe, expect, it } from 'vitest';
import type { HelperHost } from '../contracts/ai.ts';
import { party } from '../store/testkit.ts';
import { STALE_SAY, SAY } from './errors.ts';
import { createHelperHost } from './index.ts';
import { PAINTER, READER } from './prompts.ts';
import { ANTHROPIC_URL } from './services.ts';
import { fakeCutout, fakeFetch, memoryStorage, respond, until } from './testing.ts';

let done: (() => void)[] = [];
afterEach(() => {
  done.splice(0).forEach((f) => f());
});

/** 読みとり役は、放すまで返事をせず、放すと 401 を返す */
async function setup() {
  const p = await party(1);
  let release = () => {};
  const gate = new Promise<void>((r) => (release = r));
  const f = fakeFetch(async (call) => {
    if (call.url === ANTHROPIC_URL) {
      await gate;
      return respond({ error: { type: 'authentication_error' } }, 401);
    }
    return respond({ data: [{ id: READER.model }, { id: PAINTER.model }], has_more: false });
  });
  const helper: HelperHost = createHelperHost({ store: p.host, cutout: fakeCutout(), storage: memoryStorage(), fetch: f.fn, tuning: { backoffMs: 5 } });
  done.push(() => {
    helper.destroy();
    p.destroy();
  });
  helper.saveSettings({ anthropicKey: 'ak-old-0000', openaiKey: 'ok-old-0000', enabled: true });
  helper.start();
  const id = p.guests[0]!.request('えび', 'sticker');
  const get = () => p.host.requests.value.find((r) => r.id === id);
  expect(await until(() => get()?.status === 'working' && f.calls.length > 0)).toBe(true);
  return { helper, release, get };
}

describe('前のキーで始めたリクエストの失敗', () => {
  it('キーを入れ直して確認が通ったあとは、状態を落とさず、そのリクエストだけ失敗にする', async () => {
    const { helper, release, get } = await setup();
    helper.saveSettings({ anthropicKey: 'ak-new-0000' });
    const r = await helper.selfTest();
    expect(r.reader.ok && r.painter.ok).toBe(true);
    release();
    expect(await until(() => get()?.status === 'error')).toBe(true);
    expect(get()?.error).toBe(STALE_SAY);
    expect(await until(() => helper.state.value === 'ready')).toBe(true);
  });

  it('キーがそのままなら、今までどおり「接続できません」になる', async () => {
    const { helper, release, get } = await setup();
    release();
    expect(await until(() => get()?.status === 'error')).toBe(true);
    expect(get()?.error).toBe(SAY.auth);
    expect(await until(() => helper.state.value === 'error')).toBe(true);
  });
});
