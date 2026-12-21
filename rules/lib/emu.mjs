/**
 * Local Realtime Database emulator for the rules harness.
 * Starts the emulator jar (downloaded by `firebase setup:emulators:database`) on 127.0.0.1:9100,
 * loads a rules file through the emulator's admin REST endpoint, and stops only the process it started.
 * Nothing here talks to a real database.
 */
import { spawn } from 'node:child_process';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export const PORT = Number(process.env.RULES_EMU_PORT || 9100);
export const NS = 'demo-sushi';
export const HOST = `http://127.0.0.1:${PORT}`;
/** URL the web SDK accepts: http + ?ns= makes it talk to the emulator without TLS */
export const DB_URL = `${HOST}/?ns=${NS}`;
/** Config object in the shape the app's FirebaseAdapter takes */
export const FB_CONFIG = { apiKey: 'demo-key', databaseURL: DB_URL, projectId: NS };

export const RULES_DIR = new URL('..', import.meta.url).pathname;
export const NEW_RULES = join(RULES_DIR, 'database.rules.json');
export const OLD_RULES = join(RULES_DIR, 'old.rules.json');

function findJar() {
  if (process.env.RULES_EMU_JAR) return process.env.RULES_EMU_JAR;
  const dir = join(homedir(), '.cache/firebase/emulators');
  const jars = existsSync(dir) ? readdirSync(dir).filter((f) => /^firebase-database-emulator-v.*\.jar$/.test(f)).sort() : [];
  if (jars.length === 0) throw new Error(`no database emulator jar in ${dir}; run: firebase setup:emulators:database`);
  return join(dir, jars.at(-1));
}

async function up() {
  try {
    const r = await fetch(`${HOST}/.json?ns=${NS}&shallow=true`, { headers: { Authorization: 'Bearer owner' } });
    return r.ok;
  } catch {
    return false;
  }
}

/** Start the emulator (fails if something already listens on the port: we never reuse a process we did not start). */
export async function startEmulator(rulesPath = NEW_RULES) {
  if (await up()) throw new Error(`port ${PORT} is already in use; refusing to reuse a process this harness did not start`);
  const jar = findJar();
  const child = spawn('java', ['-jar', jar, '--host', '127.0.0.1', '--port', String(PORT)], { stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 120 && !(await up()); i += 1) {
    if (child.exitCode !== null) throw new Error('emulator exited\n' + log);
    await sleep(250);
  }
  if (!(await up())) {
    child.kill('SIGKILL');
    throw new Error('emulator did not start\n' + log);
  }
  await loadRules(rulesPath);
  return {
    pid: child.pid,
    log: () => log,
    stop: async () => {
      if (child.exitCode !== null) return;
      child.kill('SIGTERM');
      await new Promise((r) => {
        const t = setTimeout(() => {
          child.kill('SIGKILL');
          r();
        }, 5000);
        child.once('exit', () => {
          clearTimeout(t);
          r();
        });
      });
    },
  };
}

/** Replace the rules of the running emulator (admin endpoint; the emulator re-parses and reports errors) */
export async function loadRules(rulesPath) {
  const body = readFileSync(rulesPath, 'utf8');
  const r = await fetch(`${HOST}/.settings/rules.json?ns=${NS}`, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body });
  const text = await r.text();
  if (!r.ok) throw new Error(`rules rejected by the emulator (${r.status}): ${text}`);
  return text;
}

/** Admin read/write (bypasses rules; for setup, cleanup and checking what landed) */
export async function admin(method, path, value) {
  const r = await fetch(`${HOST}/${path.replace(/^\/+/, '')}.json?ns=${NS}`, {
    method,
    headers: { Authorization: 'Bearer owner' },
    body: value === undefined ? undefined : JSON.stringify(value),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`admin ${method} ${path}: ${r.status} ${t}`);
  return t ? JSON.parse(t) : null;
}

/** Unauthenticated REST call, as an anonymous client would make it. Returns { ok, status, body } */
export async function anon(method, path, value) {
  const r = await fetch(`${HOST}/${path.replace(/^\/+/, '')}.json?ns=${NS}`, {
    method,
    body: value === undefined ? undefined : JSON.stringify(value),
  });
  const t = await r.text();
  let body = t;
  try {
    body = JSON.parse(t);
  } catch {
    /* text */
  }
  return { ok: r.ok, status: r.status, body };
}

export function roomId(prefix = 'zzrules') {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789';
  let s = prefix;
  while (s.length < 22) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}
