/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ContentPack } from '../contracts/content.ts';
import { BLOCK_MIN_W, blockMinWidth } from '../contracts/design.ts';
import { LAYOUT_PRESETS, PACK_PRESET_ID, packPreset, presetByIdFor, presetFor, presetsFor } from '../presets/layouts.ts';
import { hasOrientationOverride, packFor } from './orientation.ts';
import { PACK_BYTES_MAX, validatePack } from './validate.ts';

const read = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
/** もとの図の見本（差しかえなし） */
const DUMMY = read('./fixtures/dummy-kj.json');
/** いま公開している見本（場面の図。縦は図とならべ方、横はならべ方だけを差しかえる） */
const NOW = read('../../public/packs/dummy.json');
const TATE = read('../../e2e/fixtures/tate-pack.json');
const clone = (v: unknown) => JSON.parse(JSON.stringify(v));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

function valid(p: unknown): ContentPack {
  const r = validatePack(p);
  if (!r.ok) throw new Error(r.reason);
  return r.pack;
}

describe('validatePack: 向きごとの差しかえ（byOrientation）', () => {
  it('古い内容包（差しかえなし）は、今までどおり', () => {
    const p = valid(clone(DUMMY));
    expect(p.byOrientation).toBeUndefined();
    expect(p).toEqual(DUMMY);
  });

  it('試験用の内容包（たての図とならべ方）は、そのまま通る', () => {
    const p = valid(clone(TATE));
    expect(p.byOrientation?.portrait?.blocks?.kekka?.size.w).toBe(TATE.byOrientation.portrait.blocks.kekka.size.w);
    expect(p.byOrientation?.portrait?.layout?.type?.scale).toBe(1);
    expect(p).toEqual(TATE);
  });

  it('いまの見本（横と縦で図がちがう）は、そのまま通る', () => {
    expect(valid(clone(NOW))).toEqual(NOW);
  });

  type Mut = [string, (p: Any) => void, RegExp];
  const muts: Mut[] = [
    ['知らない向き', (p) => (p.byOrientation.naname = {}), /byOrientation のキー/],
    ['知らない欄', (p) => (p.byOrientation.portrait.extra = 1), /使えない項目/],
    ['差しかえの図がこわれている', (p) => (p.byOrientation.portrait.blocks.kekka.size.w = 'x'), /byOrientation\.portrait\.blocks\.kekka\.size\.w/],
    ['差しかえの文が長すぎる', (p) => (p.byOrientation.portrait.blocks.toi = { ...clone(DUMMY.blocks.toi), label: 'あ'.repeat(81) }), /byOrientation\.portrait\.blocks\.toi\.label/],
    ['差しかえの id がちがう', (p) => (p.byOrientation.portrait.blocks.toi = clone(DUMMY.blocks.houhou)), /toi\.id/],
    ['タイトルを null', (p) => (p.byOrientation.portrait.blocks.title = null), /null にできません/],
    ['知らないブロック', (p) => (p.byOrientation.portrait.blocks.zzz = null), /使えないブロック/],
    ['ならべ方に同じブロックが 2 回', (p) => { const l = p.byOrientation.portrait.layout.layout; l.children.push({ block: 'toi' }); l.weights.push(1); }, /2回使われて/],
    ['ならべ方にブロックが足りない', (p) => { const l = p.byOrientation.portrait.layout.layout; l.children.pop(); l.weights.pop(); }, /refs」がありません|shaji」がありません/],
    ['ならべ方の外側が row', (p) => (p.byOrientation.portrait.layout.layout.dir = 'row'), /一番外側/],
    ['幅の比の数がちがう', (p) => p.byOrientation.portrait.layout.layout.children[1].weights.push(1), /weights/],
    ['枝の id が重複', (p) => (p.byOrientation.portrait.layout.layout.children[3].id = 'top'), /重複/],
    ['文字の倍率が範囲の外', (p) => (p.byOrientation.portrait.layout.type.scale = 0.5), /type\.scale/],
    ['図の倍率が範囲の外', (p) => (p.byOrientation.portrait.layout.figure.maxScale = 3), /figure\.maxScale/],
  ];
  for (const [name, mut, re] of muts) {
    it(`読み込まない: ${name}`, () => {
      const p = clone(TATE);
      mut(p);
      const r = validatePack(p);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toMatch(re);
    });
  }

  it('その向きで描かないブロック（null）は、ならべ方に無くてよい', () => {
    const p = clone(TATE);
    p.byOrientation.portrait.blocks.anata = null;
    const right = p.byOrientation.portrait.layout.layout.children[4].children[1];
    p.byOrientation.portrait.layout.layout.children[4].children[1] = right.children[0];
    expect(validatePack(p).ok).toBe(true);
  });

  it('大きさの上限は 1.5MB（2 つぶん入る）', () => {
    expect(PACK_BYTES_MAX).toBe(1_500_000);
    const p = clone(TATE);
    p.byOrientation.landscape = { blocks: { kekka: clone(TATE.byOrientation.portrait.blocks.kekka) } };
    expect(validatePack(p).ok).toBe(true);
  });
});

describe('packFor（その向きで描く内容）', () => {
  it('差しかえが無ければ、同じ参照', () => {
    const p = valid(clone(DUMMY));
    expect(packFor(p, 'portrait')).toBe(p);
    expect(packFor(p, 'landscape')).toBe(p);
    expect(hasOrientationOverride(p, 'portrait')).toBe(false);
  });

  it('その向きだけ入れかわる。同じ内容包・同じ向きには同じ参照', () => {
    const p = valid(clone(TATE));
    const t = packFor(p, 'portrait');
    expect(t).not.toBe(p);
    expect(t.blocks.kekka?.size.w).toBe(TATE.byOrientation.portrait.blocks.kekka.size.w);
    expect(t.blocks.toi).toBe(p.blocks.toi);
    expect(t.byOrientation).toBeUndefined();
    expect(packFor(p, 'portrait')).toBe(t);
    expect(packFor(p, 'landscape')).toBe(p);
    expect(packFor(p, 'landscape').blocks.kekka?.size.w).toBe(2380);
    expect(hasOrientationOverride(p, 'portrait')).toBe(true);
    expect(hasOrientationOverride(p, 'landscape')).toBe(false);
  });

  it('いまの見本: 縦では縦用の図と文に替わり、ほかは同じ。横は同じ参照（横はならべ方だけの差しかえ）', () => {
    const p = valid(clone(NOW));
    const t = packFor(p, 'portrait');
    expect(t.blocks.kekka).toBe(p.byOrientation!.portrait!.blocks!.kekka);
    expect(t.blocks.kekka!.size).not.toEqual(p.blocks.kekka!.size);
    // 縦用の文を持つブロックは替わり、持たないブロックは、もとのまま（どのブロックが縦用を持つかは、見本を作り直すと変わるので、見本から読む）
    const over = p.byOrientation!.portrait!.blocks!;
    const ids = ['toi', 'houhou', 'kousatsu', 'genkai', 'anata', 'refs', 'shaji'] as const;
    expect(ids.some((id) => over[id] !== undefined)).toBe(true);
    for (const id of ids) {
      if (over[id] !== undefined) {
        expect(t.blocks[id], id).toBe(over[id]);
        expect(t.blocks[id], id).not.toEqual(p.blocks[id]);
      } else {
        expect(t.blocks[id], id).toBe(p.blocks[id]);
      }
    }
    expect(packFor(p, 'landscape')).toBe(p);
    expect([hasOrientationOverride(p, 'landscape'), hasOrientationOverride(p, 'portrait')]).toEqual([true, true]);
  });

  it('null は、その向きでは描かない（タイトルは消えない）', () => {
    const raw = clone(TATE);
    raw.byOrientation.portrait.blocks.anata = null;
    const p = { ...raw, byOrientation: { portrait: { blocks: { anata: null, title: null } } } } as ContentPack;
    const t = packFor(p, 'portrait');
    expect(t.blocks.anata).toBeUndefined();
    expect(t.blocks.title).toBeTruthy();
  });

  it('こわれた入力でも例外を投げない', () => {
    expect(() => packFor(null as unknown as ContentPack, 'portrait')).not.toThrow();
    expect(() => packFor({ ...DUMMY, byOrientation: { portrait: { blocks: 5 } } } as Any, 'portrait')).not.toThrow();
  });
});

describe('presetFor（その向きで当てるならべ方）', () => {
  it('内容包が持っていなければ、道具のその向きの最初の 1 つ', () => {
    const p = valid(clone(DUMMY));
    expect(presetFor(p, 'portrait')).toBe(LAYOUT_PRESETS.find((x) => x.orientation === 'portrait'));
    expect(presetFor(p, 'landscape')).toBe(LAYOUT_PRESETS.find((x) => x.orientation === 'landscape'));
    expect(presetFor(null, 'portrait').orientation).toBe('portrait');
    // 横のもの → 縦のもの、の順
    expect(presetsFor(p)).toEqual((['landscape', 'portrait'] as const).flatMap((o) => LAYOUT_PRESETS.filter((x) => x.orientation === o)));
  });

  it('内容包が持っていれば、それ（id pack-tate、文字・図の始まりの値も）', () => {
    const p = valid(clone(TATE));
    const pp = presetFor(p, 'portrait');
    expect(pp.id).toBe(PACK_PRESET_ID.portrait);
    expect(pp.orientation).toBe('portrait');
    expect(pp.type?.scale).toBe(1);
    expect(pp.figure?.maxScale).toBe(1);
    expect(JSON.stringify(pp.layout)).toContain('"genkai"');
    expect(packPreset(p, 'portrait')).toBe(pp);
    expect(presetFor(p, 'landscape').id).toBe('yoko-3dan');
    // 一覧では、その向きの先頭
    const list = presetsFor(p);
    expect(list.find((x) => x.orientation === 'portrait')).toBe(pp);
    expect(presetByIdFor(p, 'pack-tate')).toBe(pp);
    expect(presetByIdFor(p, 'tate-zu-chuo')?.id).toBe('tate-zu-chuo');
  });
});

describe('presetFor: いまの見本', () => {
  it('横も縦も、内容包のならべ方が先頭。その向きで描くブロックが、ぜんぶ入っている', () => {
    const p = valid(clone(NOW));
    for (const o of ['landscape', 'portrait'] as const) {
      const pp = presetFor(p, o);
      expect(pp.id).toBe(PACK_PRESET_ID[o]);
      expect(presetsFor(p).find((x) => x.orientation === o)).toBe(pp);
      for (const id of Object.keys(packFor(p, o).blocks)) expect(JSON.stringify(pp.layout)).toContain(`{"block":"${id}"}`);
    }
  });
});

describe('blockMinWidth（図の幅の下限は、内容包の図の幅から）', () => {
  it('もとの図の見本では、決め打ちの値と同じ', () => {
    expect(blockMinWidth('kekka', DUMMY)).toBe(BLOCK_MIN_W.kekka);
    expect(blockMinWidth('toi', DUMMY)).toBe(BLOCK_MIN_W.toi);
    expect(blockMinWidth('kekka', null)).toBe(BLOCK_MIN_W.kekka);
  });
  it('向きごとの図では、その図の幅 × 0.95（いまの見本は横も縦も）', () => {
    for (const t of [packFor(valid(clone(TATE)), 'portrait'), packFor(valid(clone(NOW)), 'portrait'), packFor(valid(clone(NOW)), 'landscape')]) {
      expect(blockMinWidth('kekka', t)).toBe(Math.round(t.blocks.kekka!.size.w * 0.95));
    }
  });
});

describe('配るときの封（sealed）でも、差しかえが残る', () => {
  it('封をして開くと、同じ内容包（byOrientation ごと）', async () => {
    const { newKey, openPack, sealPack } = await import('../store/seal.ts');
    const p = valid(clone(TATE));
    const key = newKey();
    const opened = await openPack(await sealPack(p, key), key);
    expect(opened).toEqual(p);
    expect(packFor(opened!, 'portrait').blocks.kekka?.size.w).toBe(p.byOrientation!.portrait!.blocks!.kekka!.size.w);
  });
});
