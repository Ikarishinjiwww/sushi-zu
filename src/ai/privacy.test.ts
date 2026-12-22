/**
 * もらさないことの確かめ。
 *  (a) 送る中身に、内容包の文字が入らない。内容包への道は 1 本（HelperDeps.pack → work.ts の packNow）だけで、
 *      外へ出るのは、マスクした絵・数字・決まった名前だけ（どの頼み方でも出ないことは edits.test.ts）
 *  (b) 部屋への書きこみに、鍵が入らない
 *  (c) console に鍵が出ない
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HelperHost } from '../contracts/ai.ts';
import { party, sleep, tinyImages } from '../store/testkit.ts';
import type { Party } from '../store/testkit.ts';
import { createHelperHost } from './index.ts';
import { mockPicture } from './mock.ts';
import { READER } from './prompts.ts';
import { ANTHROPIC_URL, OPENAI_URL } from './services.ts';
import { SETTINGS_KEY } from './vault.ts';
import { artPlan, fakeCutout, fakeFetch, fakeProbe, job, memoryStorage, painterOk, readerOk, respond, themesPlan, until } from './testing.ts';

/** にせの鍵（鍵の形の文字列をファイルに書かないよう、動かすときに組み立てる） */
const AK = ['sk', 'ant', 'fake'].join('-') + 'R'.repeat(40);
const OK = ['sk', 'proj', 'fake'].join('-') + 'P'.repeat(40);

/** ダミーの内容包の、文字の欄（id や kind のような決まった語は除く） */
function packStrings(): string[] {
  const pack = JSON.parse(readFileSync(new URL('../../public/packs/dummy.json', import.meta.url), 'utf8')) as unknown;
  const out = new Set<string>();
  const skip = new Set(['id', 'kind', 'v', 'letter', 'sushi', 'no', 'icon', 'shape', 'dir', 'style', 'variant', 't']);
  const walk = (v: unknown, key: string) => {
    if (typeof v === 'string') {
      if (!skip.has(key) && Array.from(v).length >= 5 && !/^[A-Za-z0-9_:.#-]+$/.test(v)) out.add(v);
      return;
    }
    if (Array.isArray(v)) v.forEach((x) => walk(x, key));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk(pack, '');
  return [...out];
}

const open: { p: Party; h: HelperHost }[] = [];
afterEach(() => {
  for (const o of open.splice(0)) {
    o.h.destroy();
    o.p.destroy();
  }
  vi.restoreAllMocks();
});

describe('もらさない', () => {
  it('(a) 送る中身のどこにも、内容包の文字が無い（見た目・絵 4 種・見直し・自己診断）', async () => {
    const strings = packStrings();
    expect(strings.length).toBeGreaterThan(50);
    // 「アプリのどこかで内容包が読みこまれている」状態: 文字を手元に持っておく
    const loadedElsewhere = { pack: JSON.parse(readFileSync(new URL('../../public/packs/dummy.json', import.meta.url), 'utf8')) };
    const p = await party(1);
    const pic = await mockPicture('x #112233', 64);
    let rn = 0;
    const f = fakeFetch((call) => {
      if (call.url === ANTHROPIC_URL) {
        rn += 1;
        const text = JSON.stringify(call.body);
        if (text.includes('"ART"')) return readerOk(themesPlan(3));
        if (rn <= 2) return readerOk(themesPlan(3));
        return readerOk(text.includes('\\"assetId\\"') ? artPlan([job({ job: 'EDIT' }), job({ job: 'FINISH' })]) : artPlan([job({ job: 'NEW' }), job({ job: 'COMPANION' })]));
      }
      if (call.url === OPENAI_URL) return painterOk(pic);
      if (call.url.includes('anthropic')) return respond({ data: [{ id: READER.model }] });
      return respond({ data: [{ id: 'gpt-6.3-astra' }] });
    });
    const storage = memoryStorage();
    storage.setItem(SETTINGS_KEY, JSON.stringify({ anthropicKey: AK, openaiKey: OK }));
    const h = createHelperHost({ store: p.host, cutout: fakeCutout(), probe: fakeProbe(), pack: () => loadedElsewhere.pack, storage, fetch: f.fn, tuning: { backoffMs: 1, mockSpeed: 0.01, pointedWaitMs: 30 } });
    open.push({ p, h });
    // 絵・場所・ステッカー・ふんいきの入ったデザイン
    const a1 = await p.host.addAsset({ kind: 'drawing', label: 'まぐろ', mock: false }, tinyImages());
    const a2 = await p.host.addAsset({ kind: 'upload', label: 'のれん', mock: false }, tinyImages());
    p.host.setSlot('participant:A', a1);
    p.host.addSticker({ assetId: a2, anchor: 'toi', x: 100, y: 100, w: 300 });
    p.host.setArtStyle({ label: 'ふでの線', promptEn: 'brush', anchorAssetId: a1 });
    await p.settle();
    h.start();
    const look = p.guests[0].request('もっとあったかい感じにして', 'theme', { about: { part: 'voice' } });
    expect(await until(() => p.host.requests.value.find((r) => r.id === look)?.status === 'done', 4000)).toBe(true);
    const art = p.guests[0].request('しあげて', 'sticker', { about: { assetId: a2 } });
    expect(await until(() => p.host.requests.value.find((r) => r.id === art)?.status === 'done', 4000)).toBe(true);
    const art2 = p.guests[0].request('えびとたまご', 'sticker');
    expect(await until(() => p.host.requests.value.find((r) => r.id === art2)?.status === 'done', 4000)).toBe(true);
    await h.selfTest();
    const kinds = new Set(f.calls.map((c) => (c.url === ANTHROPIC_URL ? (c.raw.includes('"assistant"') ? 'review' : 'reader') : c.url === OPENAI_URL ? 'painter' : 'models')));
    expect([...kinds].sort()).toEqual(['models', 'painter', 'reader', 'review']);
    const painterKinds = f.calls.filter((c) => c.url === OPENAI_URL).map((c) => ((c.body!.input as { content: { text?: string }[] }[])[0].content[0].text ?? '').split('.')[0]);
    expect(painterKinds.sort()).toEqual(['COMPANION', 'EDIT', 'FINISH', 'NEW']);
    const everything = f.calls.map((c) => c.url + '\n' + c.raw).join('\n');
    const leaks = strings.filter((s) => everything.includes(s));
    expect(leaks).toEqual([]);
    expect(loadedElsewhere.pack).toBeTruthy();
  });

  it('(a) 内容包の置き場を読まない。内容包にさわるのは 3 つのファイルだけで、入口は 1 つ', () => {
    const dir = new URL('.', import.meta.url).pathname;
    /** 内容包にさわってよいファイルと、content から読みこんでよいもの（どちらも純粋な処理。置き場ではない） */
    const allowed: Record<string, string[]> = { 'index.ts': [], 'mask.ts': ['validate.ts'], 'work.ts': ['orientation.ts'] };
    for (const name of readdirSync(dir)) {
      if (!/\.(ts|tsx)$/.test(name) || /\.test\.ts$/.test(name) || name === 'testing.ts' || name === 'demo.tsx') continue;
      // 説明の文（コメント）は除いて、コードだけを見る
      const src = readFileSync(join(dir, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      // 置き場（この端末に保存した本物）・ダミーのファイルへは、どこからも届かない
      expect(src, name).not.toMatch(/packs\/dummy\.json|PackStore|packStore|basePack|textEdits/);
      expect([...src.matchAll(/from ['"]\.\.\/content\/([^'"]*)['"]/g)].map((m) => m[1]), name).toEqual(allowed[name] ?? []);
      if (!(name in allowed)) expect(src, name).not.toMatch(/ContentPack/);
    }
    const work = readFileSync(join(dir, 'work.ts'), 'utf8');
    // 渡された内容包を読むのは packNow の 1 か所だけ
    expect(work.match(/\.pack\?\.\(\)/g)).toHaveLength(1);
    // 送る形を組む・送るファイルは、内容包を知らない（上の確かめ）。本物（packs.real・real）で絵を作る描き方が無い
    const renders = [...work.matchAll(/await render\(ctx, .*, (true|false|wantPng), ([\w.]+)\)/g)].map((m) => `${m[1]}:${m[2]}`);
    expect(renders.length).toBe(work.match(/await render\(/g)!.length);
    for (const r of renders) if (!r.startsWith('false:')) expect(['true:packs.out', 'wantPng:pack']).toContain(r);
    // wantPng:pack は shapeLook。呼ぶ側は、いつも packs.out（マスクしたもの）を渡す
    const looks = [...work.matchAll(/await shapeLook\((.*)\)/g)].map((m) => m[1]!);
    expect(looks.length).toBeGreaterThan(0);
    for (const l of looks) expect(l).toMatch(/, packs\.out\)*$/);
  });

  it('(b)(c) 部屋への書きこみにも、console にも、鍵が出ない（失敗のときも）', async () => {
    const logged: string[] = [];
    for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, m).mockImplementation((...args: unknown[]) => {
        logged.push(args.map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
      });
    }
    const p = await party(1);
    // 書きこみをすべて値ごと覚える
    const written: string[] = [];
    for (const ad of p.adapters) {
      const set = ad.set.bind(ad);
      const update = ad.update.bind(ad);
      ad.set = (path: string, value: unknown) => {
        written.push(path + JSON.stringify(value));
        return set(path, value);
      };
      ad.update = (path: string, patch: Record<string, unknown>) => {
        written.push(path + JSON.stringify(patch));
        return update(path, patch);
      };
    }
    const pic = await mockPicture('x #112233', 64);
    let n = 0;
    const f = fakeFetch((call) => {
      n += 1;
      // 外の返事が鍵の一部を返してきても、どこにも出さない
      if (n % 3 === 0) return respond({ error: { message: `Incorrect API key provided: ${AK}` } }, 401);
      if (call.url === OPENAI_URL) return painterOk(pic);
      return readerOk(n % 2 ? themesPlan(3) : artPlan([job()]));
    });
    const storage = memoryStorage();
    const h = createHelperHost({ store: p.host, cutout: fakeCutout(), storage, fetch: f.fn, tuning: { backoffMs: 1, pointedWaitMs: 30 } });
    open.push({ p, h });
    h.saveSettings({ anthropicKey: ` ${AK} `, openaiKey: OK });
    h.start();
    const ids = [p.guests[0].request('あかるく', 'theme'), p.guests[0].request('まぐろ', 'sticker'), p.guests[0].request('しずかに', 'theme'), p.guests[0].request('えび', 'sticker')];
    expect(await until(() => ids.every((id) => ['done', 'error'].includes(p.host.requests.value.find((r) => r.id === id)?.status ?? '')), 4000)).toBe(true);
    await h.selfTest();
    await sleep(20);
    const all = written.join('\n');
    expect(written.length).toBeGreaterThan(10);
    for (const key of [AK, OK]) {
      expect(all.includes(key)).toBe(false);
      expect(all.includes(key.slice(8, 24))).toBe(false);
      expect(logged.join('\n').includes(key.slice(8, 24))).toBe(false);
    }
    // 鍵は端末の置き場にだけ（前後の空白は落とす）
    expect(storage.getItem(SETTINGS_KEY)).toContain(AK);
    expect(JSON.parse(storage.getItem(SETTINGS_KEY)!).anthropicKey).toBe(AK);
    // 鍵が送られるのは、決まったヘッダーだけ
    for (const c of f.calls) {
      expect(c.raw.includes(AK) || c.raw.includes(OK)).toBe(false);
      expect(c.url.includes(AK) || c.url.includes(OK)).toBe(false);
    }
  });
});
