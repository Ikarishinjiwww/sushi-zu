import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AiOptions } from '../../contracts/ai.ts';
import { packFor } from '../../content/orientation.ts';
import { isSceneFigure, type ContentPack } from '../../contracts/content.ts';
import type { DesignState, Sticker } from '../../contracts/design.ts';
import { GESTURE, decide, resolveDrop, type ElementLike } from './gesture.ts';
import { centreSticker, describeUses, findStyleCard, participantNames, rotateBy, scaleAboutCentre, slotLabels, usesOf } from './model.ts';

const read = (u: string): ContentPack => JSON.parse(readFileSync(new URL(u, import.meta.url), 'utf8'));
/** もとの図の見本 */
const DUMMY = read('../../content/fixtures/dummy-kj.json');
/** 場面の図の見本（公開しているもの。横と縦で図がちがう） */
const SCENE = read('../../../public/packs/dummy.json');

describe('引っぱる・スクロールの見分け', () => {
  it('マウスは 5px 動いたら引っぱる', () => {
    expect(decide('mouse', 2, 2, 10)).toBe('pending');
    expect(decide('mouse', 6, 0, 10)).toBe('drag');
    expect(decide('mouse', 0, -6, 10)).toBe('drag');
  });
  it('指: 横に動いたらレーンのスクロール（引っぱらない）', () => {
    expect(decide('touch', 12, 2, 40)).toBe('scroll');
    expect(decide('touch', -20, 6, 40)).toBe('scroll');
    // 斜めも、縦がはっきりでなければスクロール
    expect(decide('touch', 10, 10, 40)).toBe('scroll');
  });
  it('指: はっきり縦に引き出したら、すぐ持ち上がる（上でも下でも）', () => {
    expect(decide('touch', 2, -GESTURE.pullMin, 30)).toBe('drag');
    expect(decide('touch', 3, 20, 30)).toBe('drag');
    expect(decide('pen', 1, -16, 30)).toBe('drag');
  });
  it('指: 動かさずに押さえていると持ち上がる。短ければタップのまま', () => {
    expect(decide('touch', 0, 0, GESTURE.holdMs - 1)).toBe('pending');
    expect(decide('touch', 2, 3, GESTURE.holdMs)).toBe('drag');
  });
  it('指: 縦に少しだけ（まだ決まらない）', () => {
    expect(decide('touch', 1, 8, 40)).toBe('pending');
    expect(decide('touch', 3, 10, 40)).toBe('pending');
  });
  it('縦にスクロールする一覧では、横に引き出すと持ち上がり、縦はスクロール', () => {
    expect(decide('touch', -18, 2, 30, 'y')).toBe('drag');
    expect(decide('touch', 2, 14, 30, 'y')).toBe('scroll');
  });
});

function el(attrs: Record<string, string>, parent: ElementLike | null = null): ElementLike {
  const self: ElementLike = {
    getAttribute: (n) => attrs[n] ?? null,
    closest(sel) {
      const parts = sel.split(',').map((x) => x.trim());
      for (const p of parts) {
        const m = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(p);
        if (m && attrs[m[1]!] !== undefined && (m[2] === undefined || attrs[m[1]!] === m[2])) return self;
      }
      return parent ? parent.closest(sel) : null;
    },
  };
  return self;
}

describe('落とす先', () => {
  const stage = el({ 'data-testid': 'stage' });
  const inStage = el({}, stage);
  const slot = el({ 'data-drop-slot': 'participant:B' });
  const inSlot = el({ class: 'img' }, slot);
  const ask = el({ 'data-ask-drop': '' });
  it('場所・ことばの欄・舞台・なし', () => {
    expect(resolveDrop(inSlot)).toMatchObject({ kind: 'slot', slot: 'participant:B' });
    expect(resolveDrop(el({}, ask))).toMatchObject({ kind: 'ask' });
    expect(resolveDrop(inStage)).toMatchObject({ kind: 'stage' });
    expect(resolveDrop(el({}))).toBeNull();
    expect(resolveDrop(null)).toBeNull();
  });
  it('知らない場所の名前は受けない', () => {
    expect(resolveDrop(el({ 'data-drop-slot': 'participant:Z' }))).toBeNull();
  });
  it('内側の印が先（舞台の中の場所のタイルなど）', () => {
    const tileInStage = el({ 'data-drop-slot': 'group' }, stage);
    expect(resolveDrop(tileInStage)).toMatchObject({ kind: 'slot', slot: 'group' });
  });
});

describe('場所の名前', () => {
  const rowName = (id: string) => DUMMY.blocks.kekka!.places.find((p) => p.id === id)!.name.join('');
  it('協力者はすしの呼び名、図の行は行の名前、グループとタイトルの横', () => {
    const l = slotLabels(DUMMY);
    expect(l['participant:A'].label).toBe(`${DUMMY.participants.A.sushi}さんのマーク`);
    expect(l['participant:A'].sub).toBe('協力者');
    expect(l['place:self'].label).toBe(`図の「${rowName('self')}」`);
    expect(l['place:beyond'].label).toBe(`図の「${rowName('beyond')}」`);
    expect(l.group.label).toBe('グループのマーク');
    expect(l.hero.label).toBe('タイトルの横');
  });
  it('道具の中で呼び名を替えると、場所の名前も替わる（替えていない人はそのまま）', () => {
    const l = slotLabels(DUMMY, { sushiNames: { A: 'salmon' } });
    expect(l['participant:A'].label).toBe('サーモンさんのマーク');
    expect(l['participant:B'].label).toBe(`${DUMMY.participants.B.sushi}さんのマーク`);
  });
  it('図が無い・名前が無いときは「図の行 1〜3」、すし名が無ければ初めの 3 つ（まぐろ・えび・たまご）', () => {
    const pack = { ...DUMMY, participants: { A: { letter: 'A', sushi: '' }, B: { letter: '', sushi: '' }, C: DUMMY.participants.C }, blocks: { title: DUMMY.blocks.title } } as ContentPack;
    const l = slotLabels(pack);
    expect(l['place:self'].label).toBe('図の行1');
    expect(l['place:screen'].label).toBe('図の行2');
    expect(l['place:beyond'].label).toBe('図の行3');
    expect(l['participant:A'].label).toBe('まぐろさんのマーク');
    expect(l['participant:B'].label).toBe('えびさんのマーク');
    // 印（A・B・C）は、空でも出せる
    expect(participantNames(pack, null).map((n) => n.letter)).toEqual(['A', 'B', DUMMY.participants.C.letter]);
    expect(slotLabels(null).group.label).toBe('グループのマーク');
  });
});

describe('場所の名前（場面の図）', () => {
  const placesOf = (o: 'landscape' | 'portrait') => {
    const k = packFor(SCENE, o).blocks.kekka;
    if (!isSceneFigure(k)) throw new Error('場面の図ではない');
    return k.places;
  };
  const IDS = { self: 'place:self', screen: 'place:screen', beyond: 'place:beyond' } as const;
  it('「図の行」ではなく、いまの向きの図の場所の名前で言う', () => {
    for (const o of ['landscape', 'portrait'] as const) {
      const l = slotLabels(SCENE, { orientation: o });
      for (const p of placesOf(o)) expect(l[IDS[p.id]].label).toBe(`図の「${p.name.join('')}」の横`);
      expect([l['place:self'].sub, l['place:screen'].sub, l['place:beyond'].sub]).toEqual(['図の左', '図の中央', '図の右']);
      expect(JSON.stringify(l)).not.toContain('図の行');
    }
  });
  it('名前が空なら左・中央・右で言う。絵の置き場が無い場所には none が付く（一覧に出さない）', () => {
    const pack = structuredClone(SCENE);
    delete pack.byOrientation;
    const k = pack.blocks.kekka;
    if (!isSceneFigure(k)) throw new Error('場面の図ではない');
    k.places[0]!.name = [];
    delete k.places[1]!.art;
    const l = slotLabels(pack, { orientation: 'landscape' });
    expect(l[IDS[k.places[0]!.id]].label).toBe('図の左');
    expect(l[IDS[k.places[0]!.id]].none).toBeUndefined();
    expect(l[IDS[k.places[1]!.id]].none).toBe(true);
  });
});

const st = (id: string, assetId: string, extra: Partial<Sticker> = {}): Sticker => ({ id, assetId, anchor: 'page', x: 100, y: 100, w: 400, rot: 0, layer: 'front', z: 1, by: 'u', ...extra });

describe('使っているところ', () => {
  const d = { orientation: 'landscape', slots: { 'participant:A': 'a1', group: 'a1', 'place:self': 'a2' }, stickers: { k1: st('k1', 'a1'), k2: st('k2', 'a1'), k3: st('k3', 'a3') } } as unknown as DesignState;
  it('置いた絵と場所を数える', () => {
    const u = usesOf(d, 'a1');
    expect(u.stickers.sort()).toEqual(['k1', 'k2']);
    expect(u.slots).toEqual(['participant:A', 'group']);
    expect(usesOf(d, 'zz')).toEqual({ stickers: [], slots: [] });
  });
  it('けす前の文は、場所を名ざす', () => {
    const t = describeUses(usesOf(d, 'a1'), slotLabels(DUMMY))!;
    expect(t).toBe(`ポスター上の2か所、${DUMMY.participants.A.sushi}さんのマーク、グループのマークで使用中です。削除すると、そこからも消えます`);
    expect(describeUses(usesOf(d, 'zz'), slotLabels(DUMMY))).toBeNull();
    expect(describeUses(usesOf(d, 'a2'), slotLabels(DUMMY))).toContain(slotLabels(DUMMY)['place:self'].label);
  });
});

describe('選んだ絵の操作', () => {
  it('大きく・小さく: まんなかは動かない', () => {
    const s0 = { x: 100, y: 200, w: 400 };
    const n = scaleAboutCentre(s0, 0.5, 1.1)!;
    expect(n.w).toBe(440);
    expect(n.x + n.w / 2).toBeCloseTo(s0.x + s0.w / 2, 0);
    expect(n.y + (n.w * 0.5) / 2).toBeCloseTo(s0.y + (s0.w * 0.5) / 2, 0);
  });
  it('上限・下限で止まる（変わらなければ null）', () => {
    expect(scaleAboutCentre({ x: 0, y: 0, w: 2400 }, 1, 1.1)).toBeNull();
    expect(scaleAboutCentre({ x: 0, y: 0, w: 60 }, 1, 1 / 1.1)).toBeNull();
    expect(scaleAboutCentre({ x: 0, y: 0, w: 2300 }, 1, 1.1)!.w).toBe(2400);
  });
  it('回す: -180..180 にそろう', () => {
    expect(rotateBy(0, 15)).toBe(15);
    expect(rotateBy(175, 15)).toBe(-170);
    expect(rotateBy(-170, -15)).toBe(175);
    expect(rotateBy(165, 15)).toBe(180);
    expect(rotateBy(Number.NaN, -15)).toBe(-15);
  });
  it('紙のまんなかに置く形（縦長の絵は細く、ずらして重ねない）', () => {
    const a = centreSticker('landscape', { id: 'a', w: 600, h: 600 });
    expect(a.anchor).toBe('page');
    expect(a.x + a.w / 2).toBeCloseTo(4494 / 2, -1);
    expect(a.y + a.w / 2).toBeCloseTo(3179 / 2, -1);
    const tall = centreSticker('landscape', { id: 'b', w: 300, h: 900 });
    expect(tall.w).toBeLessThan(a.w);
    const b = centreSticker('landscape', { id: 'a', w: 600, h: 600 }, 1);
    expect(b.x).toBeGreaterThan(a.x);
  });
});

describe('絵のふんいき（最初に使った絵で決まる）', () => {
  const opts: Record<string, AiOptions> = {
    r1: { reqId: 'r1', say: '', at: 1, cards: [{ kind: 'theme', label: 't', tokens: {} as never }, { kind: 'image', label: 'のれん', assetId: 'x1', style: { label: 'ふでの線', promptEn: 'brush' } }] },
    r2: { reqId: 'r2', say: '', at: 2, cards: [{ kind: 'image', label: '湯のみ', assetId: 'x2' }] },
  };
  it('ふんいきつきのカードから来た絵だけ', () => {
    expect(findStyleCard(opts, 'x1')?.style?.label).toBe('ふでの線');
    expect(findStyleCard(opts, 'x2')).toBeNull();
    expect(findStyleCard(opts, 'zz')).toBeNull();
    expect(findStyleCard(null, 'x1')).toBeNull();
  });
});
