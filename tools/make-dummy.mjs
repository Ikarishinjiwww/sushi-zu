#!/usr/bin/env node
/**
 * 本物の内容包から、同じ「形」のダミーの内容包を作る。
 *
 *   node tools/make-dummy.mjs <本物の内容包.json> <出力先.json>
 *
 * - 文字はすべて、すしのことばに置きかえる（漢字→漢字、ひらがな→ひらがな、カタカナ→カタカナ、英字→英字、数字→数字）。
 *   文字数と字の種類が同じなので、行の長さ・ブロックの大きさは本物とほぼ同じになる。
 * - 句読点・かっこ・太字の印（**）・呼び名の印（{A} {Aさん}）・図の座標はそのまま残す。
 * - カードの枚数などの数字は、けた数が同じ別の数字にする。
 * - どのポスターにもある見出し（問い・方法・結果・考察・引用文献・謝辞 など）だけは、そのまま残す。
 * 同じ入力からは、いつも同じ出力になる。
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const [, , inPath, outPath] = process.argv;
if (!inPath || !outPath) {
  console.error('使い方: node tools/make-dummy.mjs <本物の内容包.json> <出力先.json>');
  process.exit(2);
}

/** そのまま残すことば（どのポスターにもある一般的な見出しだけ） */
const KEEP = new Set(['問い', '方法', '結果', '考察', '引用文献', '謝辞', '図の見方', '問いかけ', '結論', '語り']);
/** 値を変えないキー（構造を表すもの） */
const STRUCT_KEYS = new Set(['kind', 'id', 't', 'place', 'by', 'from', 'to', 'line', 'emphasis', 'align', 'dir', 'v', 'no', 'form', 'tone', 'headTone', 'block']);

const HIRA = ['すし', 'のり', 'わさび', 'がり', 'しゃり', 'あがり', 'むらさき', 'おあいそ', 'にぎり', 'ちらし', 'いなり', 'まきす', 'てっか', 'かっぱ', 'つめ', 'なみだ', 'ぎょく', 'げそ', 'えんがわ', 'ひかりもの', 'あなご', 'うに', 'いくら', 'たまご', 'まぐろ', 'えび', 'いか', 'たこ', 'ほたて', 'あじ', 'さば', 'ぶり', 'たい', 'ひらめ', 'かんぴょう', 'ゆのみ', 'おてしょ', 'とろ', 'こはだ', 'さより'];
const KATA = ['サーモン', 'ネギトロ', 'マグロ', 'エビ', 'イクラ', 'ウニ', 'アナゴ', 'タマゴ', 'ガリ', 'ワサビ', 'シャリ', 'ノリ', 'カッパ', 'テッカ', 'トロ', 'ホタテ', 'イカ', 'タコ', 'アジ', 'サバ', 'カウンター', 'レーン'];
const KANJI = [...'寿司鮪鯛鰤鯵鯖鮭鰹鮃鰻穴子海老烏賊蛸帆立雲丹玉海苔山葵生姜醤油酢飯握巻軍艦茶碗蒸湯呑板前暖簾皿箸卓席旬魚貝炙漬'];
const LATIN = ['maguro', 'ebi', 'tamago', 'ikura', 'uni', 'anago', 'nori', 'wasabi', 'gari', 'shari', 'toro', 'hotate', 'saba', 'aji', 'tai', 'buri', 'kappa', 'tekka', 'inari', 'chirashi', 'nigiri', 'gunkan', 'agari', 'sake', 'ika', 'tako'];

// 決まった種から始まる乱数（mulberry32）
let seed = 0x5e51;
function rnd() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (list) => list[Math.floor(rnd() * list.length)];

function fill(n, pool, joinChars) {
  let s = '';
  while ([...s].length < n) s += joinChars ? pick(pool) : pick(pool);
  return [...s].slice(0, n).join('');
}

const isHira = (c) => /[\u3041-\u3096\u309d\u309e]/.test(c);
const isKata = (c) => /[\u30a1-\u30fa\u30fc-\u30fe]/.test(c);
const isKanji = (c) => /[\u3400-\u9fff\u3005\u3007]/.test(c);
const isUpper = (c) => /[A-Z]/.test(c);
const isLower = (c) => /[a-z]/.test(c);
const isDigit = (c) => /[0-9]/.test(c);
const isFullDigit = (c) => /[\uff10-\uff19]/.test(c);

function classOf(c) {
  if (isHira(c)) return 'h';
  if (isKata(c)) return 'k';
  if (isKanji(c)) return 'j';
  if (isUpper(c) || isLower(c)) return 'l';
  if (isDigit(c)) return 'd';
  if (isFullDigit(c)) return 'D';
  return 'x';
}

function fakeRun(run, cls) {
  const chars = [...run];
  const n = chars.length;
  if (cls === 'h') return fill(n, HIRA);
  if (cls === 'k') {
    // 長音で始まらないようにする
    let s = fill(n, KATA);
    if (s.startsWith('ー')) s = 'ト' + s.slice(1);
    return s;
  }
  if (cls === 'j') return fill(n, KANJI);
  if (cls === 'l') {
    const base = fill(n, LATIN);
    return [...base].map((c, i) => (isUpper(chars[i]) ? c.toUpperCase() : c)).join('');
  }
  if (cls === 'd') return chars.map((_, i) => String(i === 0 ? 1 + Math.floor(rnd() * 9) : Math.floor(rnd() * 10))).join('');
  if (cls === 'D') return chars.map(() => String.fromCharCode(0xff10 + Math.floor(rnd() * 10))).join('');
  return run;
}

/** 印（{A} {Aさん} ** _）を残して、文字だけ置きかえる */
function fakeText(text) {
  if (KEEP.has(text)) return text;
  const parts = text.split(/(\{[ABC](?:さん)?\}|\*\*|_)/);
  return parts
    .map((part) => {
      if (/^(\{[ABC](?:さん)?\}|\*\*|_)$/.test(part)) return part;
      if (KEEP.has(part)) return part;
      let out = '';
      let run = '';
      let cls = '';
      for (const c of part) {
        const k = classOf(c);
        if (k !== cls) {
          out += fakeRun(run, cls);
          run = '';
          cls = k;
        }
        run += c;
      }
      return out + fakeRun(run, cls);
    })
    .join('');
}

function fakeCount(n) {
  const digits = String(Math.abs(Math.trunc(n))).length;
  const lo = digits === 1 ? 1 : 10 ** (digits - 1);
  const hi = 10 ** digits - 1;
  return lo + Math.floor(rnd() * (hi - lo + 1));
}

function walk(value, key, path) {
  if (typeof value === 'string') return STRUCT_KEYS.has(key) ? value : fakeText(value);
  if (Array.isArray(value)) return value.map((v) => walk(v, key, path));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === 'counts' && v && typeof v === 'object') {
        out[k] = Object.fromEntries(Object.entries(v).map(([who, n]) => [who, fakeCount(Number(n))]));
      } else if (k === 'participants' && path === '') {
        out[k] = v; // 呼び名（A・B・C と、すしの名前）は内容ではないので残す
      } else {
        out[k] = walk(v, k, `${path}/${k}`);
      }
    }
    return out;
  }
  return value; // 数字（座標・倍率）と真偽はそのまま
}

const real = JSON.parse(readFileSync(inPath, 'utf8'));
const dummy = walk(real, '', '');
dummy.kind = 'dummy';
dummy.name = 'ダミー（すしのことば）';
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(dummy, null, 2) + '\n');
console.log(`ダミーを書いた: ${outPath}`);
