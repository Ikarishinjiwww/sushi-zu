/**
 * "Check the room's rules" — harmless checks in a throw-away room of whatever database it is pointed at.
 * Plain JavaScript on the modular Firebase SDK, so the same function can run in node (rules/selftest.mjs)
 * and later in the browser (the host's "check the rules" button).
 *
 *   const report = await checkRoomRules(databaseURL, 'zzcheck', { apiKey, projectId });
 *   report.ruleSet      'new' | 'old' | 'unknown' | 'unreachable'
 *   report.essentialsOk true when every write the application needs went through
 *   report.protectedOk  true when the new rules' protections hold (always false under the old rules)
 *   report.checks       [{ name, ok, detail }]
 *
 * What it writes: one room `<prefix><random>` (≥ 20 chars) with a tiny meta, design and secret/hostKey, and a member,
 * cursor and lock that it removes again. Under the new rules meta, design and secret/hostKey cannot be deleted by
 * anyone (that is the point), so about 300 bytes stay behind per run; under the old rules the whole room is removed.
 * It never touches any other room.
 */

const TIMEOUT_MS = 8000;

function within(p, ms = TIMEOUT_MS) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}
async function outcome(fn) {
  try {
    const v = await within(fn());
    return { r: 'allowed', v };
  } catch (e) {
    const s = `${e?.code ?? ''} ${e?.message ?? e}`;
    return { r: /permission/i.test(s) ? 'denied' : /timeout/.test(s) ? 'timeout' : 'error', error: s.trim() };
  }
}
function randomId(n) {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789';
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return Array.from(b, (x) => chars[x % chars.length]).join('');
}

/**
 * @param {string} databaseURL  e.g. https://<project>-default-rtdb.<region>.firebasedatabase.app or http://127.0.0.1:9100/?ns=demo-sushi
 * @param {string} prefix       lowercase letters/digits, at most 12 chars (the room id is prefix + random, 20+ chars)
 * @param {{ apiKey?: string, projectId?: string, firebaseApp?: object, firebaseDatabase?: object }} [opts]
 *        firebaseApp / firebaseDatabase: the modules, if the caller already has them (otherwise imported here)
 */
export async function checkRoomRules(databaseURL, prefix = 'zzcheck', opts = {}) {
  if (!/^[a-z0-9]{0,12}$/.test(prefix)) throw new Error('prefix: up to 12 lowercase letters or digits');
  const appMod = opts.firebaseApp ?? (await import('firebase/app'));
  const m = opts.firebaseDatabase ?? (await import('firebase/database'));
  const roomId = prefix + randomId(Math.max(8, 20 - prefix.length));
  const uid = 'check' + randomId(11);
  const hostKey = randomId(32);
  const histId = 'h' + randomId(12);
  const app = appMod.initializeApp({ databaseURL, apiKey: opts.apiKey ?? 'check', projectId: opts.projectId ?? 'check' }, `rules-check-${randomId(6)}`);
  const db = m.getDatabase(app);
  const at = (p) => m.ref(db, `rooms/${roomId}/${p}`);
  const checks = [];
  const add = (name, ok, detail = '') => checks.push({ name, ok, detail });
  let ruleSet = 'unknown';
  try {
    // 0. reachable at all (a read the old and the new rules both allow, of a room that does not exist yet)
    const reach = await outcome(() => m.get(at('meta')));
    add('database reachable (read meta of an empty room)', reach.r === 'allowed', reach.error ?? '');
    if (reach.r !== 'allowed') return { ruleSet: reach.r === 'timeout' ? 'unreachable' : 'unknown', essentialsOk: false, protectedOk: false, roomId, checks };

    // 1. create the room the way the app does (meta + design + key in one update)
    const meta = { v: 1, createdAt: Date.now(), hostUid: uid, mission: 'lobby', missionEndsAt: 0, helperAliveAt: 0, locked: false };
    const create = await outcome(() => m.update(m.ref(db, `rooms/${roomId}`), { meta, design: { orientation: 'landscape', layout: '{"dir":"col"}' }, 'secret/hostKey': hostKey }));
    add('create a room (meta, design, secret/hostKey in one update)', create.r === 'allowed', create.error ?? '');

    // 2. which rule set: reading our own room's secret/hostKey is denied only by the new rules
    const probe = await outcome(() => m.get(at('secret/hostKey')));
    if (probe.r === 'denied') ruleSet = 'new';
    else if (probe.r === 'allowed' && probe.v?.val() === hostKey) ruleSet = 'old';
    add(`rule set: ${ruleSet} (read secret/hostKey → ${probe.r})`, ruleSet !== 'unknown', probe.error ?? '');

    // 3. essentials the application needs
    const member = { uid, name: 'check', avatar: 'maguro', device: 'pc', joinedAt: Date.now() };
    const steps = [
      ['join: set members/<uid>', () => m.set(at(`members/${uid}`), member)],
      ['presence: onDisconnect(members/<uid>).remove()', () => m.onDisconnect(at(`members/${uid}`)).remove()],
      ['cursor: set cursors/<uid>', () => m.set(at(`cursors/${uid}`), { x: 1, y: 2, at: Date.now() })],
      ['lock: set locks/theme', () => m.set(at('locks/theme'), { uid, at: Date.now() })],
      ['design: atomic update rooted at the room', () => m.update(m.ref(db, `rooms/${roomId}`), { 'design/layout': '{"dir":"col","children":[]}', [`history/${histId}`]: { label: 'check', at: Date.now(), before: '{}' } })],
      ['mission: update meta', () => m.update(at('meta'), { mission: 'daimoku', missionEndsAt: Date.now() + 60000 })],
      ['read design', () => m.get(at('design'))],
      ['unlock: remove locks/theme (last lock)', () => m.remove(at('locks/theme'))],
      ['remove cursors/<uid> (last cursor)', () => m.remove(at(`cursors/${uid}`))],
      ['leave: remove members/<uid> (last member)', () => m.remove(at(`members/${uid}`))],
      ['remove history/<id> (last entry)', () => m.remove(at(`history/${histId}`))],
    ];
    for (const [name, fn] of steps) {
      const o = await outcome(fn);
      add(name, o.r === 'allowed', o.error ?? '');
    }
    const essentialsOk = checks.every((c) => c.ok);

    // 4. protections (expected to hold only under the new rules)
    let protectedOk = false;
    if (ruleSet === 'new') {
      const hijack = await outcome(() => m.set(at('meta/hostUid'), 'stranger' + randomId(8)));
      const wipe = await outcome(() => m.remove(m.ref(db, `rooms/${roomId}`)));
      const garbage = await outcome(() => m.set(at('design/stickers'), 'garbage'));
      protectedOk = hijack.r === 'denied' && wipe.r === 'denied' && garbage.r === 'denied';
      add('protected: meta/hostUid cannot be taken without the key', hijack.r === 'denied', hijack.r);
      add('protected: the room cannot be deleted in one write', wipe.r === 'denied', wipe.r);
      add('protected: shapes are checked (design/stickers = "garbage")', garbage.r === 'denied', garbage.r);
    }
    return { ruleSet, essentialsOk, protectedOk, roomId, checks };
  } finally {
    // clean up what can be cleaned up (under the old rules: the whole room)
    if (ruleSet === 'old') await outcome(() => m.remove(m.ref(db, `rooms/${roomId}`)));
    else await outcome(() => m.update(m.ref(db, `rooms/${roomId}`), { [`members/${uid}`]: null, [`cursors/${uid}`]: null, 'locks/theme': null, [`history/${histId}`]: null }).catch(() => undefined));
    try {
      await appMod.deleteApp(app);
    } catch {
      /* closed */
    }
  }
}
