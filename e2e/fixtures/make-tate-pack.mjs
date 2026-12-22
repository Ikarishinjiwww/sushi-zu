/**
 * 試験用の内容包（たて用の差しかえを持つもの）を作る: node e2e/fixtures/make-tate-pack.mjs
 * 公開のダミー（public/packs/dummy.json）を元に、byOrientation.portrait に
 *   - たてに合う形に組み直した図（kekka）: カードの列を広く（630 → 808）。図の幅 2914（紙のたての内側いっぱい）。
 *     行の高さは変えない（カードの中は「1 要素 = 1 行」なので、広くしても行は減らない。低くすると中の文字が縮む。測って確かめた）
 *   - たて用のならべ方（layout）
 * を足して、e2e/fixtures/tate-pack.json に書く。中身の文字は「すしのことば」のまま（変えない）。
 * 公開のダミーは変えない。public/packs/ には置かない。
 */
import { readFileSync, writeFileSync } from 'node:fs';

const ROOT = new URL('../..', import.meta.url).pathname;
const pack = JSON.parse(readFileSync(ROOT + 'public/packs/dummy.json', 'utf8'));
const fig = JSON.parse(JSON.stringify(pack.blocks.kekka));

// 横の写し: 行の札（0〜230）はそのまま。カードの列（630 幅・あいだ 122）を 808 幅にのばす
const COL0 = 230, OLD_W = 630, NEW_W = 808, GAP = 122;
function mapX(x) {
  if (x <= COL0) return x;
  for (let i = 0; i < 3; i += 1) {
    const a = COL0 + i * (OLD_W + GAP);
    const na = COL0 + i * (NEW_W + GAP);
    if (x <= a + OLD_W) return na + ((x - a) * NEW_W) / OLD_W;
    if (x <= a + OLD_W + GAP || i === 2) return na + NEW_W + (x - a - OLD_W);
  }
  return x;
}
// 縦の写し: 行の高さ（いまは元のまま。ここを変えれば行ごとに高さを変えられる）。行のあいだ（線・注の場所）は、そのまま
const ROWS = [
  [72, 422, 350],
  [464, 884, 420],
  [1016, 1436, 420],
];
function mapY(y) {
  let shift = 0;
  for (const [a, b, nh] of ROWS) {
    if (y < a) return y - shift;
    if (y <= b) return a - shift + ((y - a) * nh) / (b - a);
    shift += b - a - nh;
  }
  return y - shift;
}
const R = (v) => Math.round(v);
const rect = (r) => {
  const x = mapX(r.x), y = mapY(r.y);
  return { x: R(x), y: R(y), w: R(mapX(r.x + r.w) - x), h: R(mapY(r.y + r.h) - y) };
};
fig.size = { w: R(mapX(fig.size.w)), h: R(mapY(fig.size.h)) };
for (const h of fig.heads) h.rect = rect(h.rect);
for (const p of fig.places) p.rect = rect(p.rect);
for (const c of fig.cards) c.rect = rect(c.rect);
for (const g of fig.groups) {
  g.rect = rect(g.rect);
  if (g.note) {
    const x = mapX(g.note.at[0]);
    g.note.w = R(mapX(g.note.at[0] + g.note.w) - x);
    g.note.at = [R(x), R(mapY(g.note.at[1]))];
  }
}
for (const r of fig.relations) {
  r.points = r.points.map(([x, y]) => [R(mapX(x)), R(mapY(y))]);
  const x = mapX(r.labelRect.x);
  r.labelRect = { ...r.labelRect, x: R(x), y: R(mapY(r.labelRect.y)), w: R(mapX(r.labelRect.x + r.labelRect.w) - x) };
}
fig.legend.rect = rect(fig.legend.rect);

const layout = {
  id: 'root',
  dir: 'col',
  weights: [1, 1, 1, 1, 1, 1],
  children: [
    { block: 'title' },
    { id: 'top', dir: 'row', weights: [1, 1], children: [{ block: 'toi' }, { block: 'houhou' }] },
    { block: 'kekka' },
    { id: 'matome', dir: 'row', weights: [1292, 1600], children: [{ block: 'dokomade' }, { block: 'chuumoku' }] },
    { id: 'bottom', dir: 'row', weights: [1, 1], children: [{ block: 'kousatsu' }, { id: 'right', dir: 'col', weights: [1, 1], children: [{ block: 'genkai' }, { block: 'anata' }] }] },
    { id: 'foot', dir: 'row', weights: [1892, 1000], children: [{ block: 'refs' }, { block: 'shaji' }] },
  ],
};

const out = {
  ...pack,
  name: '試験（たての差しかえ）',
  byOrientation: { portrait: { blocks: { kekka: fig }, layout: { layout, type: { scale: 1 }, figure: { maxScale: 1 } } } },
};
writeFileSync(ROOT + 'e2e/fixtures/tate-pack.json', JSON.stringify(out, null, 1) + '\n');
console.log('figure', fig.size, 'bytes', JSON.stringify(out).length);
