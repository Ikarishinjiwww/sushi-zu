/** スタンプ（reqId が「stamp:」で始まる素材）の上限と、スタンプを作るリクエスト・シャッフルの履歴の文 */
import { expect, it } from 'vitest';
import { madeStampTag, parseMadeStamp } from '../contracts/ai.ts';
import { ASSET_LIMITS } from '../contracts/assets.ts';
import { lookHistoryKind, lookHistoryLabel } from './lookLabel.ts';
import { STAMP_ASSETS_MAX } from './room.ts';
import { party, tinyImages } from './testkit.ts';

const add = (s: Awaited<ReturnType<typeof party>>['host'], n: number, reqId?: (i: number) => string) =>
  Promise.all(Array.from({ length: n }, (_, i) => s.addAsset({ kind: 'request', label: 'え', mock: true, ...(reqId ? { reqId: reqId(i) } : {}) }, tinyImages())));
const tag = (i: number) => madeStampTag('-P9RPeOFL4KPuG6B13T5', i, 'white');

it("request(text, 'stamp') が、target のまま全員に届く", async () => {
  const p = await party(1);
  const [h, g] = p.all;
  g.request('電球', 'stamp');
  await p.settle();
  expect(h.requests.value[0]).toMatchObject({ text: '電球', target: 'stamp', status: 'queued' });
  p.destroy();
});

it('スタンプは 90 個・イラストは 80 個まで、別々に数える。こえたときの文も別。書き出して新しいルームで開いても、1 つも落ちない', async () => {
  const p = await party(0);
  expect(STAMP_ASSETS_MAX).toBe(90);
  await add(p.host, STAMP_ASSETS_MAX, tag);
  await p.settle();
  await expect(p.host.addAsset({ kind: 'request', label: 'x', mock: true, reqId: tag(99) }, tinyImages())).rejects.toThrow('スタンプは90個までです。使わないスタンプを削除してから作ってください');
  await add(p.host, ASSET_LIMITS.maxAssets);
  await p.settle();
  await expect(p.host.addAsset({ kind: 'upload', label: 'x', mock: true }, tinyImages())).rejects.toThrow('イラストは80個までです');
  // 印は、データベースを通っても読める形のまま
  expect(parseMadeStamp(p.host.assets.value.find((a) => a.reqId === tag(3))?.reqId ?? '')).toMatchObject({ n: 3, color: 'white' });
  const file = await p.host.exportProject();
  const q = await party(0);
  expect(await q.host.importProject(JSON.parse(JSON.stringify(file)))).toMatchObject({ ok: true, assets: 170, skipped: 0 });
  p.destroy();
  q.destroy();
});

it('シャッフルの文は、そのまま履歴になる', () => {
  const l = 'シャッフル（ゆうやけ／ミント色／モダン）';
  expect(lookHistoryLabel('style', l)).toBe(l);
  expect(lookHistoryKind(l)).toBe('style');
});
