/**
 * 1 つの操作で紙からはみ出したら、その人に、はみ出しの量と直し方の一手を知らせる（結合で見つかったこと:
 * 呼び名をすしにすると、いくつかの文が長くなって、だまってはみ出していた）。
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { CutoutApi } from '../../contracts/assets.ts';
import type { ContentPack } from '../../contracts/content.ts';
import type { PosterMetrics } from '../../contracts/poster.ts';
import { createPackStore } from '../../content/index.ts';
import { party, sleep, type Party } from '../../store/testkit.ts';
import { createAppContext, type AppContextX } from '../context.ts';
import { actionPhrase, nudgeText, watchOverflow } from './overflow.ts';
import { fakeProbe } from '../../ai/testing.ts';

async function until(fn: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(10);
  }
  return fn();
}
import { readFileSync } from 'node:fs';

const DUMMY: ContentPack = JSON.parse(readFileSync(new URL('../../../public/packs/dummy.json', import.meta.url), 'utf8'));
const packStore = () =>
  createPackStore({ kv: null, fetch: (async () => new Response(JSON.stringify(DUMMY), { status: 200 })) as unknown as typeof fetch, dummyUrl: 'http://x/packs/dummy.json' });
const metrics = (overflowY: number): PosterMetrics => ({ blocks: {}, splits: {}, overflowY, tooNarrow: [], figureScale: 1, fit: { shrunk: 0, broken: 0 }, minBodyMm: 10.6, minTextMm: 9.5, minTextAt: 'block', fontsReady: true });

describe('はみ出しの知らせ', () => {
  let p: Party | null = null;
  const stops: (() => void)[] = [];
  const ctxs: AppContextX[] = [];
  afterEach(() => {
    for (const s of stops.splice(0)) s();
    for (const c of ctxs.splice(0)) c.dispose();
    p?.destroy();
    p = null;
  });

  async function setup() {
    p = await party(1);
    const link = { roomId: p.roomId, firebase: null, key: null, mode: null };
    const host = createAppContext({ store: p.host, packs: packStore(), link, cutout: {} as CutoutApi });
    const guest = createAppContext({ store: p.guests[0]!, packs: packStore(), link, cutout: {} as CutoutApi });
    ctxs.push(host, guest);
    stops.push(watchOverflow(host), watchOverflow(guest));
    await sleep(20);
    return { host, guest };
  }

  it('ことば', () => {
    expect(actionPhrase('協力者の呼び方をすしの名前に変更')).toBe('協力者の呼び方をすしの名前に変更したため');
    expect(actionPhrase('文字サイズを変更')).toBe('文字サイズを変更したため');
    expect(actionPhrase('「問い」の文をもとに戻す')).toBe('「問い」の文をもとに戻したため');
    // 12/22 より前のルームの説明も読みかえる
    expect(actionPhrase('呼び名をすしにした')).toBe('協力者の呼び方をすしの名前に変更したため');
    expect(actionPhrase('文字の大きさを変えた')).toBe('文字サイズを変更したため');
    expect(nudgeText('協力者の呼び方をすしの名前に変更', 79.4)).toBe('協力者の呼び方をすしの名前に変更したため、用紙から2.1cmはみ出しています');
  });

  it('ブロックを大きくしてはみ出したら、した本人に〔紙におさめる〕つきで知らせ、押すと測った答えを 1 回で当てる', async () => {
    const { host, guest } = await setup();
    // 測る係の代わり: 文字の倍率 0.9 より大きいと はみ出す
    (host.probe as unknown as { value: unknown }).value = fakeProbe({ overflow: (d) => (d.type.scale > 0.9 + 1e-6 ? 120 : -30) });
    host.setMetrics(metrics(-20));
    guest.setMetrics(metrics(-20));
    host.store.setBlockScale('toi', 1.2);
    await sleep(20);
    host.setMetrics(metrics(79.4));
    guest.setMetrics(metrics(79.4));
    const t = host.toasts.value.find((x) => x.text.includes('はみ出しています'));
    expect(t?.text).toBe('「問い」の大きさを変更したため、用紙から2.1cmはみ出しています');
    expect(t?.action?.label).toBe('はみ出しを自動調整');
    expect(guest.toasts.value.some((x) => x.text.includes('はみ出しています'))).toBe(false);
    const hist = host.store.history.value.length;
    t!.action!.run();
    expect(await until(() => host.store.design.value.type.scale === 0.9)).toBe(true);
    // 1 回で当たる（履歴は 1 件だけ増える）
    expect(host.store.history.value.length).toBe(hist + 1);
  });

  it('目もりでは道がないときは、押すと「ならべる」が開く', async () => {
    const { host } = await setup();
    (host.probe as unknown as { value: unknown }).value = fakeProbe({ overflow: () => 500 });
    host.setMetrics(metrics(-20));
    host.store.setTypeScale(1.05);
    await sleep(20);
    host.setMetrics(metrics(500));
    const t = host.toasts.value.find((x) => x.text.includes('はみ出しています'));
    expect(t?.action?.label).toBe('はみ出しを自動調整');
    const before = JSON.stringify(host.store.design.value);
    t!.action!.run();
    expect(await until(() => host.panel.value === 'narabe')).toBe(true);
    expect(JSON.stringify(host.store.design.value)).toBe(before);
  });

  it('自動調整では収まらないと分かったら、自分の変更のお知らせのボタンは〔元に戻す〕になり、押すと戻る', async () => {
    const { host } = await setup();
    (host.probe as unknown as { value: unknown }).value = fakeProbe({ overflow: () => 500 });
    host.setMetrics(metrics(-20));
    const before = JSON.stringify(host.store.design.value);
    host.store.setTypeScale(1.05);
    await sleep(20);
    host.setMetrics(metrics(500));
    const find = () => host.toasts.value.find((x) => x.text.includes('はみ出しています'));
    expect(await until(() => find()?.action?.label === '元に戻す')).toBe(true);
    find()!.action!.run();
    expect(await until(() => JSON.stringify(host.store.design.value) === before)).toBe(true);
  });

  it('同じ操作で 2 回は言わない。もともとはみ出していたら言わない。ためし中は見ない', async () => {
    const { host } = await setup();
    host.setMetrics(metrics(-20));
    host.store.setTypeScale(1.05);
    await sleep(20);
    host.setMetrics(metrics(30));
    host.setMetrics(metrics(-5));
    host.setMetrics(metrics(40));
    expect(host.toasts.value.filter((x) => x.text.includes('はみ出しています')).length).toBe(1);
    // ためし中
    host.setMetrics(metrics(-5));
    host.tryOut({ label: 'x', patch: { type: { scale: 1.1 } }, apply: () => undefined });
    host.store.setFigureMaxScale(1.0);
    await sleep(20);
    host.setMetrics(metrics(90));
    expect(host.toasts.value.filter((x) => x.text.includes('図のサイズ')).some((x) => x.text.includes('はみ出しています'))).toBe(false);
  });
});

import { undoneEntry, undoText } from './events.ts';
import { HISTORY_KEEP } from '../../contracts/room.ts';
describe('元に戻すの説明', () => {
  it('何を戻すか（戻るのは自分の変更だけなので、名前は付けない）', () => {
    // 古いルームの説明（「ならべかえた」）は、今の言い方に読みかえる
    expect(undoText({ label: 'ならべかえた' })).toBe('元に戻す：ブロックを移動');
    expect(undoText({ label: 'スタイルを「ミント」に変更' })).toBe('元に戻す：スタイルを「ミント」に変更');
    expect(undoText(null)).toBeUndefined();
  });
  it('元に戻されて消えた 1 件を見つける。押し出された古いものは数えない', () => {
    const e = (id: string, at: number) => ({ id, at, kind: 'layout' as const, label: 'x', by: 'u', before: '{}' });
    expect(undoneEntry([e('b', 2), e('a', 1)], [e('b', 2)])?.id).toBe('a');
    expect(undoneEntry([e('a', 1)], [])?.id).toBe('a');
    const full = Array.from({ length: HISTORY_KEEP }, (_, i) => e(`h${i}`, HISTORY_KEEP - i));
    expect(undoneEntry(full, [e('new', 999), ...full.slice(0, -1)])).toBeNull();
  });
});
