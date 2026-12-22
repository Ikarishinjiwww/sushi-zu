import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ContentPack } from '../../contracts/content.ts';
import { validatePack } from '../../content/index.ts';
import { editedPackFile, editedPackName, editedPackText, lostEdits } from './textFile.ts';

const pack = JSON.parse(readFileSync('public/packs/dummy.json', 'utf8')) as ContentPack;
const now = new Date(2026, 11, 23, 9, 5);

describe('直した文章のファイル', () => {
  it('名前の後ろに、直した版と日時を付ける。二重に付けず、上限をこえない', () => {
    expect(editedPackName('見本', now)).toBe('見本（道具で直した版 12/23 9:05）'.replace(' 9:', ' 09:'));
    expect(editedPackName(editedPackName('見本', new Date(2026, 11, 22, 1, 1)), now)).toBe(editedPackName('見本', now));
    expect([...editedPackName('あ'.repeat(60), now)].length).toBeLessThanOrEqual(60);
    expect(editedPackFile(now)).toBe('直した文章-1223-0905.json');
  });
  it('もう一度読み込める形で出す。だめな形なら null（中身は出さない）', () => {
    expect(validatePack(JSON.parse(editedPackText(pack, now)!)).ok).toBe(true);
    expect(editedPackText({ ...pack, blocks: 'x' } as never, now)).toBe(null);
  });
});

// ───── 場面の図（form: 'scene'。横と縦で図がちがう内容包） ─────
import { checkText, editKey, editOrientation, mergeTexts, textFields, textHash } from '../../content/edits.ts';
import { packFor } from '../../content/index.ts';
import type { Orientation } from '../../contracts/design.ts';
import type { TextEdits, TextValue } from '../../contracts/edits.ts';

const kj = JSON.parse(readFileSync('src/content/fixtures/dummy-kj.json', 'utf8')) as ContentPack;
/** 店（commitTexts）と同じ決まりで、直しを 1 件作る */
const edit = (p: ContentPack, o: Orientation, path: string, value: TextValue): TextEdits => {
  const r = checkText(p, o, path, value);
  if (!r.ok) throw new Error(`${path}: ${r.reason}`);
  const side = editOrientation(p, path, o);
  return { [editKey(path, side)]: { path, value: r.value, base: textHash(r.original), o: side, by: 'u', at: 1 } };
};
const figure = (p: ContentPack, o: Orientation) => textFields(p, null, o, 'kekka');
const text = (p: ContentPack, o: Orientation, path: string) => figure(p, o).find((f) => f.path === path)?.value;
const mark = (v: TextValue): TextValue => (typeof v === 'string' ? `${v}直` : v.map((s, i) => (i === 0 ? `${s}直` : s)));

describe('場面の図の直しと、文章のファイル', () => {
  it('図の直せる欄は、横でも縦でも、1 つずつ直してファイルにでき、その欄だけに入って、読み込み直せる', () => {
    let fields = 0;
    for (const o of ['landscape', 'portrait'] as const) {
      const other = o === 'landscape' ? 'portrait' : 'landscape';
      for (const f of figure(pack, o).filter((x) => !x.voice && !x.voiceLines.includes(0) && x.value.length > 0)) {
        const edits = edit(pack, o, f.path, mark(f.value));
        const m = mergeTexts(pack, edits);
        expect([f.path, m.applied, m.stale]).toEqual([f.path, 1, []]);
        const saved = editedPackText(m.pack, now);
        expect(saved, f.path).not.toBeNull();
        const back = validatePack(JSON.parse(saved!));
        if (!back.ok) throw new Error(f.path);
        expect(text(back.pack, o, f.path)).toEqual(mark(f.value));
        // もう片方の向きは、同じ文だったときだけ、いっしょに直る
        const was = text(pack, other, f.path);
        const both = Object.values(edits)[0]!.o === 'both';
        expect(text(back.pack, other, f.path)).toEqual(both && was !== undefined ? mark(was) : was);
        fields += 1;
      }
    }
    expect(fields).toBeGreaterThan(20);
  });
  it('横だけ・縦だけの直しを両方入れて保存しても、混ざらない', () => {
    const differs = figure(pack, 'landscape').find((f) => !f.voice && f.value.length > 0 && editOrientation(pack, f.path, 'landscape') !== 'both' && text(pack, 'portrait', f.path)?.length);
    expect(differs).toBeDefined();
    const { path } = differs!;
    const yoko = mark(text(pack, 'landscape', path)!);
    const tate = mark(text(pack, 'portrait', path)!);
    const m = mergeTexts(pack, { ...edit(pack, 'landscape', path, yoko), ...edit(pack, 'portrait', path, tate) });
    expect(m.applied).toBe(2);
    const back = JSON.parse(editedPackText(m.pack, now)!) as ContentPack;
    expect([text(back, 'landscape', path), text(back, 'portrait', path)]).toEqual([yoko, tate]);
    expect(back.byOrientation?.portrait?.layout).toEqual(pack.byOrientation?.portrait?.layout);
  });
  it('保存したファイルを読み込み直したときは、もう入っている直しを「合わなくなった」に数えない', () => {
    const label = figure(pack, 'portrait').find((f) => /\/kinds\/.+\/name$/.test(f.path))!;
    const all = { ...edit(pack, 'landscape', 'kekka/label', '直した小見出し'), ...edit(pack, 'portrait', label.path, mark(label.value)) };
    const back = JSON.parse(editedPackText(mergeTexts(pack, all).pack, now)!) as ContentPack;
    const m = mergeTexts(back, all);
    expect([m.applied, m.stale.length]).toEqual([0, 2]);
    expect(lostEdits(back, all, m.stale)).toEqual([]);
    // 別の文章ファイルなら、合わなくなった直しのまま
    expect(lostEdits(kj, all, mergeTexts(kj, all).stale).some((k) => k.startsWith(label.path))).toBe(true);
  });
  it('もとの図 ⇔ 場面の図に読みかえると、図の直しだけが「合わなくなった直し」になり、文字のブロックの直しは引き継がれる', () => {
    for (const [from, to, inFigure] of [
      [kj, pack, /^kekka\/cards\/.+\/name$/],
      [pack, kj, /^kekka\/kinds\/.+\/name$/],
    ] as const) {
      const f = figure(from, 'landscape').find((x) => inFigure.test(x.path))!;
      // 両方の内容包で同じ文の、文字のブロックの欄
      const t = textFields(from, null, 'landscape', 'toi').find((x) => !x.voice && typeof x.value === 'string' && textFields(to, null, 'landscape', 'toi').some((y) => y.path === x.path && y.value === x.value))!;
      const m = mergeTexts(to, { ...edit(from, 'landscape', f.path, mark(f.value)), ...edit(from, 'landscape', t.path, mark(t.value)) });
      expect(m.applied).toBe(1);
      expect(m.stale).toHaveLength(1);
      expect(m.stale[0]).toContain(f.path);
      expect(textFields(m.pack, null, 'landscape', 'toi').find((x) => x.path === t.path)!.value).toBe(mark(t.value));
      expect(packFor(m.pack, 'landscape').blocks.kekka).toEqual(packFor(to, 'landscape').blocks.kekka);
    }
  });
});
