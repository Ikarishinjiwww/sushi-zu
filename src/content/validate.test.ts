/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PLACEHOLDER_PACK } from './packStore.ts';
import { validatePack } from './validate.ts';

/** もとの図（form なし）の見本。欄ごとの検査はこれで。場面の図の欄は scene.test.ts */
const DUMMY = JSON.parse(readFileSync(new URL('./fixtures/dummy-kj.json', import.meta.url), 'utf8'));
/** いま公開している見本（場面の図） */
const NOW = JSON.parse(readFileSync(new URL('../../public/packs/dummy.json', import.meta.url), 'utf8'));
const clone = () => JSON.parse(JSON.stringify(DUMMY));

describe('validatePack', () => {
  it('accepts the dummy packs (current and the old figure) unchanged, and the placeholder', () => {
    for (const d of [DUMMY, NOW]) {
      const r = validatePack(JSON.parse(JSON.stringify(d)));
      expect(r.ok, r.ok ? '' : r.reason).toBe(true);
      if (r.ok) expect(r.pack).toEqual(d);
    }
    expect(validatePack(PLACEHOLDER_PACK).ok).toBe(true);
  });

  it('drops unknown fields and accepts packs without optional blocks', () => {
    const p = clone();
    p.extra = 1;
    p.blocks.toi.secret = 'x';
    delete p.blocks.kekka;
    delete p.blocks.anata;
    const r = validatePack(p);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect('extra' in r.pack).toBe(false);
      expect('secret' in (r.pack.blocks.toi as object)).toBe(false);
      expect(r.pack.blocks.kekka).toBeUndefined();
    }
  });

  type Mut = [string, (p: any) => void]; // eslint-disable-line @typescript-eslint/no-explicit-any
  const muts: Mut[] = [
    ['not an object', (p) => Object.keys(p).forEach((k) => delete p[k])],
    ['wrong version', (p) => (p.v = 2)],
    ['unknown kind', (p) => (p.kind = 'secret')],
    ['empty name', (p) => (p.name = '')],
    ['participants missing', (p) => delete p.participants],
    ['participant B missing', (p) => delete p.participants.B],
    ['participant letter not string', (p) => (p.participants.A.letter = 3)],
    ['blocks not object', (p) => (p.blocks = [])],
    ['unknown block', (p) => (p.blocks.extra = { kind: 'text' })],
    ['title missing', (p) => delete p.blocks.title],
    ['title kind wrong', (p) => (p.blocks.title.kind = 'text')],
    ['no title variants', (p) => (p.blocks.title.variants = [])],
    ['four title variants', (p) => p.blocks.title.variants.push(p.blocks.title.variants[0])],
    ['duplicate variant ids', (p) => (p.blocks.title.variants[1].id = 'toi')],
    ['unknown variant id', (p) => (p.blocks.title.variants[0].id = 'other')],
    ['h1 not array', (p) => (p.blocks.title.variants[0].h1 = 'text')],
    ['h1 contains number', (p) => (p.blocks.title.variants[0].h1[0] = 5)],
    ['h1Scale NaN-ish', (p) => (p.blocks.title.variants[0].h1Scale = 'big')],
    ['h1Scale out of range', (p) => (p.blocks.title.variants[0].h1Scale = 50)],
    ['identity not strings', (p) => (p.blocks.title.identity = [{}])],
    ['text block id mismatch', (p) => (p.blocks.toi.id = 'houhou')],
    ['text block kind wrong', (p) => (p.blocks.toi.kind = 'figure')],
    ['headingLevel 5', (p) => (p.blocks.toi.headingLevel = 5)],
    ['heading not array', (p) => (p.blocks.toi.heading = 'x')],
    ['items not array', (p) => (p.blocks.toi.items = {})],
    ['unknown item type', (p) => (p.blocks.toi.items[0] = { t: 'video', src: 'x' })],
    ['paragraph without text', (p) => delete p.blocks.toi.items[0].text],
    ['huge string', (p) => (p.blocks.toi.items[0].text = 'あ'.repeat(2001))],
    ['rows row without key', (p) => delete p.blocks.houhou.items[0].rows[0].key],
    ['pair without b', (p) => delete p.blocks.kousatsu.items[0].b],
    ['cols label number', (p) => (p.blocks.chuumoku.items[0].cols[0].label = 1)],
    ['boxes without labels', (p) => (p.blocks.anata.items[0].labels = [])],
    ['refs cols not nested', (p) => (p.blocks.refs.items[0].cols = ['a'])],
    ['optional not boolean', (p) => (p.blocks.anata.optional = 'yes')],
    ['figure size zero', (p) => (p.blocks.kekka.size.w = 0)],
    ['rect negative', (p) => (p.blocks.kekka.cards[0].rect.x = -5)],
    ['rect infinite (as string)', (p) => (p.blocks.kekka.cards[0].rect.h = 'Infinity')],
    ['rect missing', (p) => delete p.blocks.kekka.heads[0].rect],
    ['duplicate card id', (p) => (p.blocks.kekka.cards[1].id = p.blocks.kekka.cards[0].id)],
    ['card place unknown', (p) => (p.blocks.kekka.cards[0].place = 'moon')],
    ['card emphasis unknown', (p) => (p.blocks.kekka.cards[0].emphasis = 'loud')],
    ['card voice by unknown', (p) => (p.blocks.kekka.cards[0].voice.by = 'D')],
    ['card counts negative', (p) => (p.blocks.kekka.cards[0].counts = { A: -1 })],
    ['card counts bad key', (p) => (p.blocks.kekka.cards[0].counts = { Z: 1 })],
    ['relation to missing card', (p) => (p.blocks.kekka.relations[0].to = 'nope')],
    ['relation from missing card', (p) => (p.blocks.kekka.relations[0].from = 'nope')],
    ['relation point not a pair', (p) => (p.blocks.kekka.relations[0].points[0] = [1])],
    ['relation no points', (p) => (p.blocks.kekka.relations[0].points = [])],
    ['relation align unknown', (p) => (p.blocks.kekka.relations[0].labelRect.align = 'right')],
    ['relation arrow not boolean', (p) => (p.blocks.kekka.relations[0].arrow = 1)],
    ['duplicate place id', (p) => (p.blocks.kekka.places[1].id = p.blocks.kekka.places[0].id)],
    ['group note at bad', (p) => (p.blocks.kekka.groups[0].note.at = 'here')],
    ['legend missing', (p) => delete p.blocks.kekka.legend],
    ['figure id wrong', (p) => (p.blocks.kekka.id = 'zu')],
    [
      'whole pack too big',
      (p) => {
        for (const id of ['toi', 'houhou', 'genkai', 'kousatsu', 'dokomade', 'shaji']) {
          p.blocks[id].items = Array.from({ length: 60 }, () => ({ t: 'p', text: 'あ'.repeat(2000) }));
        }
      },
    ],
  ];

  it.each(muts)('rejects: %s', (_name, mut) => {
    const p = clone();
    expect(validatePack(p).ok).toBe(true); // もとは通る（落ちるのは、下で変えた所のせい）
    mut(p);
    const r = validatePack(p);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toMatch(/[ぁ-んァ-ン一-龥]/);
      expect(r.reason.length).toBeLessThan(200);
      expect(r.reason).not.toMatch(/。$/); // 文言の決まり: 1 文のお知らせに句点を付けない
    }
  });

  it('rejects non-objects and cyclic input without throwing', () => {
    for (const v of [null, undefined, 1, 'x', [], true]) expect(validatePack(v).ok).toBe(false);
    const cyc: Record<string, unknown> = { ...clone() };
    cyc.self = cyc;
    expect(validatePack(cyc).ok).toBe(false);
  });

  it('says where the problem is', () => {
    const p = clone();
    p.blocks.toi.items[2].text = 7;
    const r = validatePack(p);
    expect(!r.ok && r.reason).toContain('blocks.toi.items[2].text');
  });
});
