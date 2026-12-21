/**
 * Rules harness: starts the local Realtime Database emulator (127.0.0.1:9100, ns demo-sushi), and for each rule set
 * loads the rules file and runs the suites, then stops the emulator it started.
 *
 *   node rules/run.mjs                       # both rule sets, every suite
 *   node rules/run.mjs --rules=new --only=app,abuse
 *
 * Suites:
 *   app          A. the app's RoomStore + FirebaseAdapter, every mutator, 3 clients     (vitest)
 *   conformance  A. the adapter conformance suite (mapped into an app branch)           (vitest)
 *   raw          A. the conformance suite with its own scratch paths (old rules only)  (vitest)
 *   abuse        B. attacks with raw SDK and REST calls                                 (node)
 *   review       C. the review's script, adapted to the emulator                        (node)
 *   protocol     D. host hand-over and rule-set detection, as the client will do them   (node)
 *   selftest     the "check the room's rules" function                                  (node)
 * The rules files: rules/database.rules.json (new, == docs/firebase-rules.json) and rules/old.rules.json.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startEmulator, loadRules, NEW_RULES, OLD_RULES, DB_URL } from './lib/emu.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const sets = (args.rules ?? 'new,old,canary').split(',').map((s) => s.trim());
const only = args.only ? new Set(args.only.split(',')) : null;
const want = (s) => !only || only.has(s);
const ROOT = new URL('..', import.meta.url).pathname;

// docs/firebase-rules.json must be exactly what was tested
const docs = readFileSync(join(ROOT, 'docs/firebase-rules.json'), 'utf8');
if (docs !== readFileSync(NEW_RULES, 'utf8')) {
  console.error('docs/firebase-rules.json differs from rules/database.rules.json — copy it over first');
  process.exit(2);
}

function run(cmd, argv, env) {
  return new Promise((resolve) => {
    const child = spawn(cmd, argv, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...env } });
    child.on('exit', (code) => resolve(code ?? 1));
  });
}
const vitest = (file, env) =>
  run(process.execPath, [join(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', '--config', 'rules/vitest.rules.config.mjs', file, ...(args.grep ? ['-t', args.grep] : [])], env);

/**
 * Negative control ("canary"): the new rules with ONE deliberately wrong limit (members/$uid/name ≤ 1 char, while the
 * app writes 2-char names). The app suite must FAIL under it — proof that the runner notices a denied write.
 */
function canaryRules() {
  const r = JSON.parse(readFileSync(NEW_RULES, 'utf8'));
  r.rules.rooms.$room.members.$uid.name['.validate'] = 'newData.isString() && newData.val().length <= 1';
  const out = join(ROOT, 'rules/out/canary.rules.json');
  mkdirSync(join(ROOT, 'rules/out'), { recursive: true });
  writeFileSync(out, JSON.stringify(r, null, 2));
  return out;
}

const results = [];
const emu = await startEmulator(NEW_RULES);
console.log(`[harness] emulator pid ${emu.pid} on ${DB_URL}`);
try {
  for (const set of sets) {
    await loadRules(set === 'old' ? OLD_RULES : set === 'canary' ? canaryRules() : NEW_RULES);
    console.log(`\n[harness] ===== ${set} rules loaded =====`);
    const env = { RULES_SET: set, RULES_DB_URL: DB_URL };
    if (set === 'canary') {
      const code = await vitest('rules/suites/app.rules.test.ts', { ...env, RULES_CANARY: '1' });
      results.push([set, 'app must FAIL (negative control)', code === 0 ? 1 : 0]);
      continue;
    }
    if (want('app')) results.push([set, 'app', await vitest('rules/suites/app.rules.test.ts', env)]);
    if (want('conformance')) results.push([set, 'conformance (mapped)', await vitest('rules/suites/conformance.rules.test.ts', { ...env, RULES_CONFORMANCE_MAP: 'mapped' })]);
    if (want('raw') && set === 'old') results.push([set, 'conformance (raw)', await vitest('rules/suites/conformance.rules.test.ts', { ...env, RULES_CONFORMANCE_MAP: 'raw' })]);
    for (const s of ['abuse', 'review', 'protocol', 'selftest']) {
      if (want(s)) results.push([set, s, await run(process.execPath, [join(ROOT, `rules/suites/${s}.mjs`)], env)]);
    }
  }
} finally {
  await emu.stop();
  console.log(`[harness] emulator pid ${emu.pid} stopped`);
}
console.log('\n[harness] summary');
for (const [set, s, code] of results) console.log(`  ${code === 0 ? 'PASS' : 'FAIL'}  ${set.padEnd(4)} ${s}`);
process.exit(results.every((r) => r[2] === 0) ? 0 : 1);
