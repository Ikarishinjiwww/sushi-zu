/**
 * 全部の確かめを、1 回で走らせる道具（公開の前に、統括が自分で走らせる）。
 *
 *   node e2e/run-all.mjs                    いつもの一式（下の ALL の順）
 *   node e2e/run-all.mjs class app          名前で絞る（名前の一部でよい。flows で flows-* のぜんぶ）
 *   node e2e/run-all.mjs --failed           前回の報告（shots/p3/run-all-last.json）で落ちたものだけ、もう一度
 *   node e2e/run-all.mjs --list             走らせるものの一覧だけ出す
 *   node e2e/run-all.mjs --firebase         本物のデータベースを使うレビュー（e2e/review の一部）も入れる
 *   node e2e/run-all.mjs --no-snap          写しを取り直さない（直前の写しを使う）
 *
 * やること（機械の決まり: CPU 2 つ・メモリ 8GB）:
 *  1. 作業ツリーの tsc が緑かを見る（赤なら 1 分おいて、もう 1 回。それでも赤なら止める）。
 *  2. 写し（snap）を取る: 作業ツリーを scratchpad/run-all/snap に写し、node_modules はリンク。
 *     ほかの人が書きかえている途中の作業ツリーで、e2e が読みこみ直されないため。
 *  3. 台本を 1 つずつ、重い列（with-lock.sh）に通して走らせる。1 つは 18 分まで（timeout で止める）。
 *     1 つ落ちても、最後まで続ける。
 *  4. 台本ごとに「通った / 落ちた / 出口の番号 / かかった秒」と、落ちた行（✗ の行）を
 *     /home/claude/sushi-studio/shots/p3/run-all-<時刻>.md に書く（全文の記録は同じ名前の -logs/ に）。
 *  5. 台本ごとに、写しの中で立ったプロセス（vite・chrome・java のエミュレーター）が残っていないかを見る。
 *     残っていたら、その pid を止めて、報告に書く（写しの道の名前を含むものだけ。共有の 5300 とほかの人のものは止めない）。
 *
 * ポートは E2E_PORT（既定 5369）。台本が自分でサーバーを立てるときだけ使う。
 */
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const SCRATCH = process.env.RUN_ALL_DIR || '/tmp/claude-0/s/440084586635/scratchpad/run-all';
const SNAP = join(SCRATCH, 'snap');
const LOCK = process.env.RUN_ALL_LOCK || '/tmp/claude-0/s/440084586635/scratchpad/fix/with-lock.sh';
const PORT = process.env.E2E_PORT || '5369';
const LIMIT_S = 18 * 60; // 重い列の 1 回は 18 分まで（鍵は 20 分で外れる作り）
const OUT_DIR = join(ROOT, 'shots/p3');

/**
 * 走らせるもの。kind: e2e = node の台本 / vitest / rules / tsc / build。
 * firebase: true は、本物のデータベースの設定が要るもの（--firebase のときだけ）。
 * args は台本に渡す引数。why は、一覧に出す 1 行。
 */
const ALL = [
  { name: 'tsc', kind: 'tsc', why: '型（作業ツリーではなく写しで）' },
  { name: 'vitest', kind: 'vitest', why: '単体の全部（npx vitest run）' },
  { name: 'rules', kind: 'rules', why: 'データベースの規則（new・old・canary。Java のエミュレーター）' },
  { name: 'build', kind: 'build', why: '公開するもの（dist）を作る（警告も数える。subpath がこれを使う）' },
  { name: 'sync', file: 'e2e/sync.e2e.mjs', why: '2 人の同期' },
  { name: 'subpath', file: 'e2e/subpath.e2e.mjs', why: '下の階層（/sushi-zu/）に置いたとき' },
  { name: 'ui', file: 'e2e/ui.e2e.mjs', why: '部品の一式' },
  { name: 'poster', file: 'e2e/poster.e2e.mjs', why: 'ポスターのエンジン（16 スタイル）' },
  { name: 'editor', file: 'e2e/editor.e2e.mjs', why: 'エディタ（ドラッグ・つまみ）' },
  { name: 'cutout', file: 'e2e/cutout.e2e.mjs', why: '撮影・切り抜き' },
  { name: 'compat', file: 'e2e/compat.e2e.mjs', why: '古いルーム・古いブラウザ' },
  { name: 'ai', file: 'e2e/ai.e2e.mjs', why: '言葉でリクエスト（練習用の描き役）・門番' },
  { name: 'steps123', file: 'e2e/steps123.e2e.mjs', why: '集合・タイトル・レイアウトのパネル' },
  { name: 'guide', file: 'e2e/guide.e2e.mjs', why: '「いまやること」の案内' },
  { name: 'look', file: 'e2e/look.e2e.mjs', why: 'スタイルのパネル' },
  { name: 'lookaxes', file: 'e2e/lookaxes.e2e.mjs', why: '色・フォントの軸' },
  { name: 'art', file: 'e2e/art.e2e.mjs', why: 'イラスト・仕上げのパネル' },
  { name: 'app', file: 'e2e/app.e2e.mjs', why: '1〜2 人の細かい操作' },
  { name: 'class', file: 'e2e/class.e2e.mjs', args: ['--local'], why: '授業 1 回分の通し（5 画面）' },
  { name: 'engine2-shots', file: 'e2e/engine2-shots.mjs', why: 'エンジンの絵（16 スタイル × よこ・たて）' },
  { name: 'portrait-shots', file: 'e2e/portrait-shots.mjs', why: 'たて向き・向きごとの内容・PDF' },
  { name: 'flows', glob: /^flows-.*\.e2e\.mjs$/, why: '道具の流れ（役 I2）' },
  { name: 'soak', file: 'e2e/soak.e2e.mjs', why: '長く使ったときのメモリ（役 I2）' },
  { name: 'review-fuzz', kind: 'vitest-review', file: 'e2e/review/fuzz.review.test.ts', why: '3〜4 人のでたらめな同時操作（MemoryHub）' },
  { name: 'review-scenarios', kind: 'vitest-review', file: 'e2e/review/scenarios.review.test.ts', why: '決まった順の同時操作（MemoryHub）' },
  { name: 'review-input', file: 'e2e/review/input.review.mjs', why: 'ホイール・キーボードだけで使えるか' },
  { name: 'review-sizes', file: 'e2e/review/sizes.review.mjs', why: 'Windows の小さい画面（拡大率 1.25・1.5）とスマホで、はみ出し・切れたボタン' },
  { name: 'review-rules', file: 'e2e/review/rules.review.mjs', firebase: true, why: '本物のデータベースに貼った規則（新しい規則を貼ったあとは 0 落ちた）' },
  { name: 'review-multi', file: 'e2e/review/multi.review.mjs', firebase: true, why: '本物のデータベースで 4 人のでたらめな操作' },
  { name: 'review-askflow', file: 'e2e/review/askflow.review.mjs', firebase: true, why: '本物のデータベースで言葉でリクエスト' },
  { name: 'review-hostile', file: 'e2e/review/hostile.review.mjs', firebase: true, why: 'こわれた値を直接書かれても落ちない' },
  { name: 'review-hostloss', file: 'e2e/review/hostloss.review.mjs', firebase: true, why: 'ホストの端末が使えなくなったとき' },
  { name: 'review-interrupt', file: 'e2e/review/interrupt.review.mjs', firebase: true, why: 'ドラッグの途中で割りこまれたとき' },
  { name: 'review-stale-undo', file: 'e2e/review/stale-undo.review.mjs', firebase: true, why: '切れていた人の「元に戻す」' },
  { name: 'review-perf', file: 'e2e/review/perf.review.mjs', firebase: true, why: '遅いパソコンでの重さ' },
];

// ───── 引数 ─────
const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith('--')));
const names = argv.filter((a) => !a.startsWith('--'));
const LAST = join(OUT_DIR, 'run-all-last.json');

function expand(list) {
  const out = [];
  for (const t of list) {
    if (!t.glob) {
      out.push(t);
      continue;
    }
    const files = existsSync(join(ROOT, 'e2e')) ? readdirSync(join(ROOT, 'e2e')).filter((f) => t.glob.test(f)).sort() : [];
    for (const f of files) out.push({ name: f.replace(/\.e2e\.mjs$/, ''), file: `e2e/${f}`, why: t.why });
  }
  return out;
}

let plan = expand(ALL).filter((t) => !t.firebase || flags.has('--firebase'));
// 台本が無いもの（まだ書かれていない・消したもの）は、一覧から外して、そう書く
const missing = plan.filter((t) => t.file && !existsSync(join(ROOT, t.file)));
plan = plan.filter((t) => !missing.includes(t));
if (flags.has('--failed')) {
  const last = existsSync(LAST) ? JSON.parse(readFileSync(LAST, 'utf8')) : { failed: [] };
  plan = plan.filter((t) => last.failed.includes(t.name));
} else if (names.length) {
  plan = plan.filter((t) => names.some((n) => t.name.includes(n)));
}

if (flags.has('--list')) {
  for (const t of plan) console.log(`${t.name.padEnd(20)} ${t.why}`);
  if (missing.length) console.log(`\n（台本が無いので外した: ${missing.map((t) => t.name).join(', ')}）`);
  process.exit(0);
}
if (plan.length === 0) {
  console.log('走らせるものがありません（名前を確かめてください。--list で一覧）');
  process.exit(2);
}

// ───── 道具 ─────
/** いま走っている子（止められたとき、子のプロセスの組ごと止めるため） */
let current = null;
let stopping = false;
const stopCurrent = (sig) => {
  if (!current?.pid) return;
  try {
    process.kill(-current.pid, sig); // 子は自分の組（detached）。順番待ち・timeout・台本・vite・ブラウザをまとめて止める
  } catch {
    /* もう無い */
  }
};
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => {
    console.log(`\n[run-all] ${sig} を受けた。走っている台本を止めて終わる`);
    stopping = true;
    stopCurrent('SIGTERM');
    setTimeout(() => {
      stopCurrent('SIGKILL');
      process.exit(130);
    }, 3000);
  });
}

const sh = (cmd, args, opts = {}) =>
  new Promise((resolve) => {
    const t0 = Date.now();
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], detached: true, ...opts });
    current = child;
    let out = '';
    const take = (d) => {
      const s = String(d);
      out += s;
      if (out.length > 4_000_000) out = out.slice(-2_000_000);
      if (process.env.RUN_ALL_ECHO) process.stdout.write(s);
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.on('exit', (code, signal) => {
      if (current === child) current = null;
      resolve({ code: code ?? (signal ? 128 : 1), signal, out, secs: Math.round((Date.now() - t0) / 1000) });
    });
  });

const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
};

/** 写しの中で立ったプロセス（コマンドの行に写しの道を含むもの）の pid */
function leftovers() {
  try {
    const ps = execFileSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8' });
    return ps
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && l.includes(SNAP) && !l.includes('run-all.mjs') && !/\bps -eo\b/.test(l))
      .map((l) => ({ pid: Number(l.split(/\s+/)[0]), cmd: l.replace(/^\d+\s+/, '').slice(0, 140) }))
      .filter((p) => p.pid !== process.pid);
  } catch {
    return [];
  }
}

/** 親のいない（ppid 1）ブラウザの pid。だれのものか言い切れないので、止めずに報告だけする */
function orphanBrowsers() {
  try {
    const ps = execFileSync('ps', ['-eo', 'pid=,ppid=,args='], { encoding: 'utf8' });
    return ps
      .split('\n')
      .map((l) => l.trim().split(/\s+/))
      .filter((p) => p.length > 2 && p[1] === '1' && /chrom|headless_shell/.test(p.slice(2).join(' ')))
      .map((p) => Number(p[0]));
  } catch {
    return [];
  }
}
const orphansBefore = new Set(orphanBrowsers());

async function tscGreen(cwd) {
  const r = await sh(process.execPath, [join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.app.json', '--noEmit'], { cwd });
  return r;
}

async function takeSnap() {
  rmSync(SNAP, { recursive: true, force: true });
  mkdirSync(SNAP, { recursive: true });
  const r = await sh('bash', ['-c', `cd "${ROOT}" && tar cf - --exclude=./node_modules --exclude=./dist --exclude=./shots --exclude=./.git . | (cd "${SNAP}" && tar xf -)`]);
  if (r.code !== 0) throw new Error(`写しが取れなかった: ${r.out.slice(-400)}`);
  symlinkSync(join(ROOT, 'node_modules'), join(SNAP, 'node_modules'));
}

/** 台本の出力から「N 通った / M 落ちた」と ✗ の行を読む（vitest と rules の形も読む） */
function summarize(t, out) {
  const plain = out.replace(/\x1b\[[0-9;]*m/g, '');
  let pass = null;
  let fail = null;
  const m = [...plain.matchAll(/(\d+) 通った \/ (\d+) 落ちた/g)].at(-1);
  if (m) {
    pass = Number(m[1]);
    fail = Number(m[2]);
  }
  const v = [...plain.matchAll(/Tests\s+(?:(\d+) failed \| )?(\d+) passed/g)];
  if (v.length && pass === null) {
    pass = v.reduce((a, x) => a + Number(x[2]), 0);
    fail = v.reduce((a, x) => a + Number(x[1] ?? 0), 0);
  }
  if (t.kind === 'rules') {
    // 数えるのは、最後のまとめ（[harness] summary の下）の行だけ（canary の中の vitest の FAIL は、落ちるのが正しい）
    const tail = plain.includes('[harness] summary') ? plain.slice(plain.lastIndexOf('[harness] summary')) : '';
    const rows = [...tail.matchAll(/^\s+(PASS|FAIL)\s+(.+)$/gm)];
    if (rows.length) {
      pass = rows.filter((r) => r[1] === 'PASS').length;
      fail = rows.filter((r) => r[1] === 'FAIL').length;
    }
  }
  const lines = t.kind === 'rules' ? plain.slice(Math.max(0, plain.lastIndexOf('[harness] summary'))) : plain;
  const bad = lines
    .split('\n')
    .filter((l) => /^\s*✗ |^\s*(×|FAIL)\s|AssertionError|^\s+FAIL\s|error TS\d+|Error: |timed out/.test(l))
    .map((l) => l.trim().slice(0, 300));
  return { pass, fail, bad: [...new Set(bad)].slice(0, 40) };
}

function commandFor(t) {
  const node = process.execPath;
  if (t.kind === 'tsc') return [node, [join(SNAP, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.app.json', '--noEmit']];
  if (t.kind === 'vitest') return [node, [join(SNAP, 'node_modules/vitest/vitest.mjs'), 'run']];
  if (t.kind === 'vitest-review') return [node, [join(SNAP, 'node_modules/vitest/vitest.mjs'), 'run', '--config', 'e2e/review/vitest.review.config.mjs', t.file]];
  if (t.kind === 'rules') return [node, [join(SNAP, 'rules/run.mjs')]];
  if (t.kind === 'build') return ['npm', ['run', 'build']];
  return [node, [join(SNAP, t.file), ...(t.args ?? [])]];
}

// ───── 走らせる ─────
mkdirSync(OUT_DIR, { recursive: true });
const when = stamp();
const REPORT = join(OUT_DIR, `run-all-${when}.md`);
const LOGS = join(OUT_DIR, `run-all-${when}-logs`);
mkdirSync(LOGS, { recursive: true });
const rows = [];
const killed = [];
const t0 = Date.now();

function write(final = false) {
  const head = [
    `# run-all（${when}）${final ? '' : ' — 途中'}`,
    '',
    `写し: \`${SNAP}\`　全文の記録: \`${LOGS}/\`　かかった時間: ${Math.round((Date.now() - t0) / 60000)} 分`,
    missing.length ? `\n台本が無いので外した: ${missing.map((t) => t.name).join(', ')}` : '',
    flags.has('--firebase') ? '' : '\n本物のデータベースを使うレビュー（review-multi など 8 つ）は入れていない（`--firebase` で入る）。',
    '',
    '| 台本 | 結果 | 通った | 落ちた | 出口 | 秒 | 順番待ちの秒 |',
    '|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.name} | ${r.ok ? '通った' : '**落ちた**'} | ${r.pass ?? '-'} | ${r.fail ?? '-'} | ${r.code}${r.timedOut ? '（時間切れ）' : ''} | ${r.secs} | ${r.waited} |`),
    '',
  ];
  const body = rows
    .filter((r) => !r.ok)
    .map((r) => [`## ${r.name}（落ちた）`, '', ...(r.bad.length ? r.bad.map((l) => `- ${l.replace(/\|/g, '｜')}`) : ['- （✗ の行が無い。全文の記録を見る）']), ''].join('\n'));
  const orphans = orphanBrowsers().filter((p) => !orphansBefore.has(p));
  const tail0 = orphans.length ? [`親のいないブラウザが ${orphans.length} 個ある（走らせる前には無かった。止めていない。\`ps\` で見て、自分のものなら pid で止める）: ${orphans.join(' ')}`, ''] : [];
  const tail = killed.length ? ['## 残っていたプロセス（止めた）', '', ...killed.map((k) => `- ${k.after}: pid ${k.pid} ${k.cmd}`), ''] : ['残っていたプロセス: 0', ''];
  writeFileSync(REPORT, [...head, ...body, ...tail0, ...tail].join('\n'));
}

// 1. 作業ツリーの tsc
if (!flags.has('--no-snap')) {
  let r = await tscGreen(ROOT);
  if (r.code !== 0) {
    console.log('[run-all] 作業ツリーの tsc が赤い。1 分待って、もう一度');
    await new Promise((res) => setTimeout(res, 60_000));
    r = await tscGreen(ROOT);
  }
  if (r.code !== 0) {
    console.log(`[run-all] tsc が赤いまま。写しを取らずに止める\n${r.out.slice(-2000)}`);
    process.exit(3);
  }
  // 2. 写し
  await takeSnap();
  console.log(`[run-all] 写しを取った: ${SNAP}`);
} else if (!existsSync(join(SNAP, 'package.json'))) {
  console.log('[run-all] --no-snap だが、写しが無い');
  process.exit(3);
}

// 3. 1 つずつ
for (const t of plan) {
  if (stopping) break;
  const [cmd, args] = commandFor(t);
  console.log(`[run-all] ▶ ${t.name}（${t.why}）`);
  // tsc は軽いので、順番待ちを通さない（COMMON の決まり）。ほかは重い列へ
  const wrap = t.kind === 'tsc' ? ['timeout', '-k', '10', String(LIMIT_S), cmd, ...args] : [LOCK, 'timeout', '-k', '10', String(LIMIT_S), cmd, ...args];
  const r = await sh(t.kind === 'tsc' ? wrap[0] : 'bash', t.kind === 'tsc' ? wrap.slice(1) : wrap, {
    cwd: SNAP,
    env: { ...process.env, E2E_PORT: PORT, FORCE_COLOR: '0', NO_COLOR: '1' },
  });
  writeFileSync(join(LOGS, `${t.name}.log`), r.out);
  const s = summarize(t, r.out);
  // 秒は、順番待ちの時間を引いたもの（待った秒は with-lock.sh が書く）
  const waited = Number(/\[with-lock\] (\d+) 秒待った/.exec(r.out)?.[1] ?? 0);
  const timedOut = r.code === 124 || r.code === 137;
  // ビルドは、警告（[XXX] の行・(!) の行）が 1 つでもあれば落ちた扱い
  if (t.kind === 'build') {
    const warn = r.out.split('\n').filter((l) => /^\[[A-Z_]+\]|^\(!\)|warning/i.test(l.trim()));
    s.fail = warn.length;
    s.bad = warn.slice(0, 10);
  }
  const ok = r.code === 0 && (s.fail ?? 0) === 0;
  rows.push({ name: t.name, ok, code: r.code, secs: Math.max(0, r.secs - waited), waited, timedOut, ...s });
  // 5. 残ったプロセス
  await new Promise((res) => setTimeout(res, 1500));
  for (const p of leftovers()) {
    try {
      process.kill(p.pid, 'SIGTERM');
      killed.push({ ...p, after: t.name });
    } catch {
      /* もう無い */
    }
  }
  console.log(`[run-all]   ${ok ? '通った' : '落ちた'}  ${s.pass ?? '-'} / ${s.fail ?? '-'}  出口 ${r.code}  ${Math.max(0, r.secs - waited)} 秒（順番待ち ${waited} 秒）`);
  write(false);
}

write(true);
writeFileSync(LAST, JSON.stringify({ when, failed: rows.filter((r) => !r.ok).map((r) => r.name), rows: rows.map(({ bad, ...r }) => r) }, null, 2));
await new Promise((res) => setTimeout(res, 3000));
const still = leftovers();
for (const p of still) {
  try {
    process.kill(p.pid, 'SIGKILL');
  } catch {
    /* もう無い */
  }
}
console.log(`\n[run-all] 報告: ${REPORT}`);
console.log(`[run-all] 通った ${rows.filter((r) => r.ok).length} / 落ちた ${rows.filter((r) => !r.ok).length}（${rows.filter((r) => !r.ok).map((r) => r.name).join(', ') || 'なし'}）`);
console.log(`[run-all] 残っていたプロセス: 台本のあと ${killed.length} 個・最後 ${still.length} 個（止めた）`);
process.exit(rows.every((r) => r.ok) ? 0 : 1);
