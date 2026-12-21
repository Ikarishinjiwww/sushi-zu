/** Small helpers shared by the node suites (abuse / review / protocol). */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FB_CONFIG, RULES_DIR } from './emu.mjs';

export const SET = process.env.RULES_SET ?? 'new';

export async function sdk(name = 'probe') {
  const { initializeApp, deleteApp } = await import('firebase/app');
  const m = await import('firebase/database');
  const app = initializeApp(FB_CONFIG, `${name}-${Math.random().toString(36).slice(2, 8)}`);
  const db = m.getDatabase(app);
  return { m, db, app, close: () => deleteApp(app) };
}

/** Run fn; returns 'ALLOW' or 'DENY' (and the error code) */
export async function attempt(fn) {
  try {
    await fn();
    return { r: 'ALLOW' };
  } catch (e) {
    const code = e?.code ?? '';
    return { r: /permission/i.test(code + ' ' + e?.message) ? 'DENY' : 'ERROR', code: code || e?.message };
  }
}

/** Collects rows and writes rules/out/<suite>-<set>.json */
export function table(suite) {
  const rows = [];
  let failed = 0;
  return {
    rows,
    add(name, got, expect, note = '') {
      const ok = expect === undefined || got.r === expect;
      if (!ok) failed += 1;
      rows.push({ name, got: got.r, expect: expect ?? '-', ok, note: note || got.code || '' });
      console.log(`${ok ? 'ok  ' : 'FAIL'}  ${got.r.padEnd(5)} ${name}${expect && !ok ? `   (expected ${expect})` : ''}${note ? `   [${note}]` : ''}`);
    },
    done() {
      const dir = join(RULES_DIR, 'out');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${suite}-${SET}.json`), JSON.stringify(rows, null, 1));
      console.log(`[${suite}] ${SET} rules: ${rows.length - failed}/${rows.length} as expected`);
      return failed;
    },
  };
}

// keep the SDK's own permission warnings out of the log noise (they are expected here)
const log = console.log;
console.log = (...a) => {
  if (typeof a[1] === 'string' && /FIREBASE WARNING/.test(String(a[0]) + a[1])) return;
  if (typeof a[0] === 'string' && /FIREBASE WARNING/.test(a[0])) return;
  log(...a);
};
const warn = console.warn;
console.warn = (...a) => {
  if (a.some((x) => typeof x === 'string' && /FIREBASE WARNING/.test(x))) return;
  warn(...a);
};
