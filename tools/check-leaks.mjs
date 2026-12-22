#!/usr/bin/env node
/**
 * 公開してはいけないものが、リポジトリ（とビルド結果）に入っていないかを調べる。
 *
 *   node tools/check-leaks.mjs --private <非公開フォルダ> [--dir <調べるフォルダ> ...]
 *
 * 非公開フォルダ（リポジトリの外）にあるもの:
 *   content.real.json   本物の内容包（この中の文が 1 か所でも入っていたら止める）
 *   sensitive.txt       入っていてはいけないことば（1 行に 1 つ。名前など）
 *   keys.env            API の鍵（値そのもの）
 *   firebase.json       Firebase の設定（プロジェクトの名前など）
 *
 * 調べるもの: git が追っているファイルと、まだ追っていないが無視されていないファイル。--dir で足せる（dist など）。
 * 1 つでも見つかれば、場所を出して終了コード 1 で終わる。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const args = process.argv.slice(2);
let privateDir = '';
const extraDirs = [];
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--private') privateDir = args[++i];
  else if (args[i] === '--dir') extraDirs.push(args[++i]);
}
if (!privateDir || !existsSync(privateDir)) {
  console.error('非公開フォルダが見つからない。--private <フォルダ> を付ける。');
  process.exit(2);
}

const root = process.cwd();
const needles = new Map(); // 探す文字列 → 種類

// 1. 本物の内容包の文
const CJK_MIN = 5;
const CJK_WINDOW = 8;
const LATIN_WINDOW = 14;
/** どのポスターにも出てくる、内容とは言えないことば（ここに足すのは一般的な語だけ） */
// 「どう見えるか」は、道具の文言としてふつうに出てくる言い回し（区切りの前のことばと合わせて初めて内容になる）
const ALLOW = new Set(['インタビュー', '引用文献', '限界と今後の課題', 'どう見えるか']);

function collectStrings(value, key, out) {
  if (typeof value === 'string') {
    if (!['kind', 'id', 't', 'place', 'by', 'from', 'to', 'line', 'emphasis', 'align', 'dir', 'form', 'tone', 'headTone', 'sushi', 'letter'].includes(key)) out.push(value);
  } else if (Array.isArray(value)) {
    value.forEach((v) => collectStrings(v, key, out));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) collectStrings(v, k, out);
  }
}

const packPath = join(privateDir, 'content.real.json');
if (existsSync(packPath)) {
  const strings = [];
  collectStrings(JSON.parse(readFileSync(packPath, 'utf8')), '', strings);
  for (const raw of strings) {
    const s = raw.replace(/\{[ABC](?:さん)?\}|\*\*|_/g, '');
    // かな・漢字だけが続くところ（句読点やかっこで区切られたひとかたまり）ごとに見る。
    // 短いかたまり（5〜8 文字。見出しやカテゴリー名）は、かたまり全体を探す。
    // 長いかたまり（文）は、8 文字ずつずらして探す。一般的な言い回しの切れはしで止まらないようにするため。
    for (const run of s.match(/[\u3041-\u3096\u30a1-\u30fa\u30fc\u3400-\u9fff\u3005]+/g) ?? []) {
      const chars = [...run];
      if (chars.length < CJK_MIN) continue;
      if (chars.length <= CJK_WINDOW) {
        if (!ALLOW.has(run)) needles.set(run, '内容包のことば');
        continue;
      }
      for (let i = 0; i + CJK_WINDOW <= chars.length; i += 1) {
        const w = chars.slice(i, i + CJK_WINDOW).join('');
        if (!ALLOW.has(w)) needles.set(w, '内容包の文');
      }
    }
    // 英字が続くところを 14 文字ずつ
    for (const run of s.match(/[A-Za-z][A-Za-z ,.'’&:-]+[A-Za-z]/g) ?? []) {
      for (let i = 0; i + LATIN_WINDOW <= run.length; i += 1) needles.set(run.slice(i, i + LATIN_WINDOW), '内容包の文（英字）');
    }
  }
}

// 2. 入っていてはいけないことば
const sensitivePath = join(privateDir, 'sensitive.txt');
if (existsSync(sensitivePath)) {
  for (const line of readFileSync(sensitivePath, 'utf8').split('\n')) {
    const w = line.trim();
    if (w && !w.startsWith('#')) needles.set(w, '名前など');
  }
}

// 3. 鍵と設定の値そのもの
const keysPath = join(privateDir, 'keys.env');
if (existsSync(keysPath)) {
  for (const line of readFileSync(keysPath, 'utf8').split('\n')) {
    const v = line.split('=').slice(1).join('=').trim();
    if (v.length >= 12) needles.set(v, 'API の鍵');
  }
}
const fbPath = join(privateDir, 'firebase.json');
if (existsSync(fbPath)) {
  const fb = JSON.parse(readFileSync(fbPath, 'utf8'));
  for (const k of ['apiKey', 'projectId', 'appId', 'messagingSenderId']) {
    if (typeof fb[k] === 'string' && fb[k].length >= 8) needles.set(fb[k], 'Firebase の設定');
  }
}

// 4. 鍵の形をしたもの
const PATTERNS = [
  [/sk-ant-[A-Za-z0-9_-]{16,}/, 'Anthropic の鍵の形'],
  [/sk-proj-[A-Za-z0-9_-]{16,}/, 'OpenAI の鍵の形'],
  [/\bsk-[A-Za-z0-9]{32,}/, '鍵の形'],
  [/AIza[0-9A-Za-z_-]{30,}/, 'Google の鍵の形'],
];

// 調べるファイル
const files = new Set();
try {
  const out = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  out.split('\0').filter(Boolean).forEach((f) => files.add(resolve(root, f)));
} catch {
  console.error('git が使えない。リポジトリの根で実行する。');
  process.exit(2);
}
function addDir(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) {
      if (name !== 'node_modules' && name !== '.git') addDir(p);
    } else files.add(p);
  }
}
extraDirs.forEach((d) => addDir(resolve(root, d)));

const SKIP_EXT = /\.(png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|pdf|zip|gz|mp4|webm)$/i;
let hits = 0;
let scanned = 0;
const needleList = [...needles.entries()];

for (const file of files) {
  if (SKIP_EXT.test(file) || !existsSync(file)) continue;
  const st = statSync(file);
  if (!st.isFile() || st.size > 8 * 1024 * 1024) continue;
  const rel = relative(root, file);
  if (rel === 'package-lock.json') continue;
  const text = readFileSync(file, 'utf8');
  scanned += 1;
  const lines = text.split('\n');
  const report = (kind, needle) => {
    const lineNo = lines.findIndex((l) => l.includes(needle)) + 1;
    hits += 1;
    if (hits <= 60) console.error(`✗ ${rel}:${lineNo}  ${kind}  「${kind === 'API の鍵' ? needle.slice(0, 8) + '…' : needle}」`);
  };
  for (const [needle, kind] of needleList) {
    if (text.includes(needle)) report(kind, needle);
  }
  for (const [re, kind] of PATTERNS) {
    const m = text.match(re);
    if (m) report(kind, m[0].slice(0, 10) + '…');
  }
}

if (hits > 0) {
  console.error(`\n${hits} か所で見つかった（${scanned} ファイルを調べた）。このままでは公開できない。`);
  process.exit(1);
}
console.log(`もれは見つからなかった（${scanned} ファイル、${needleList.length} 種類の文字列を調べた）。`);
