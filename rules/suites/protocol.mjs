/**
 * D. Host hand-over and rule-set detection, done exactly as the client will do them: through the app's own
 * FirebaseAdapter (src/store/adapters/firebase.ts, imported read-only), on paths relative to rooms/{roomId}.
 * Records the outcome of every step under the rule set that is loaded (rules/out/protocol-<set>.json),
 * and checks it against the expectations written in rules/PROTOCOL.md.
 */
import { admin, roomId, FB_CONFIG } from '../lib/emu.mjs';
import { SET, attempt, table } from '../lib/probe.mjs';

const { FirebaseAdapter } = await import('../../src/store/adapters/firebase.ts');
const NEW = SET === 'new';
const T = table('protocol');
const add = (name, got, expNew, expOld, note = '') => T.add(name, got, NEW ? expNew : expOld, note);
const KEY = 'abcdefghijkmnpqrstuvwxyz23456789'; // 32 chars, like HOST_KEY_LEN
const META = (host) => ({ v: 1, createdAt: 1, hostUid: host, mission: 'lobby', missionEndsAt: 0, helperAliveAt: 0, locked: false });
const H = 'hostaaaaaaaaaaaa';
const C = 'claimeraaaaaaaaa';

const made = new Set();
async function adapter(room) {
  made.add(room);
  const a = new FirebaseAdapter(FB_CONFIG);
  await a.connect(room);
  return a;
}
const errOf = async (p) => {
  try {
    const v = await p;
    return { r: 'ALLOW', v };
  } catch (e) {
    return { r: /permission/i.test(`${e?.code} ${e?.message}`) ? 'DENY' : 'ERROR', code: `${e?.code ?? ''} / ${e?.message ?? e}` };
  }
};
const hostUid = (room) => admin('GET', `rooms/${room}/meta/hostUid`);
const claim = (room) => admin('GET', `rooms/${room}/secret/claim`);

const opened = [];
try {
  // ───── creating the room with its key ─────
  {
    const room = roomId('zzproto');
    const a = await adapter(room);
    opened.push(a);
    add('create: update("", {meta, design, "secret/hostKey": key}) in one write', await attempt(() => a.update('', { meta: META(H), design: { layout: '{}' }, 'secret/hostKey': KEY })), 'ALLOW', 'ALLOW');
    add('  … the key is stored', { r: (await admin('GET', `rooms/${room}/secret/hostKey`)) === KEY ? 'ALLOW' : 'DENY' }, 'ALLOW', 'ALLOW', 'admin read');
    add('  set("secret/hostKey", other) afterwards (write-once)', await attempt(() => a.set('secret/hostKey', 'O'.repeat(32))), 'DENY', 'ALLOW');
  }
  {
    const room = roomId('zzproto');
    const a = await adapter(room);
    opened.push(a);
    await a.update('', { meta: META(H), design: { layout: '{}' } });
    add('create: meta first, then set("secret/hostKey") as a separate write', await attempt(() => a.set('secret/hostKey', KEY)), 'DENY', 'ALLOW', NEW ? 'the key must go in the creating update (or before meta)' : '');
  }
  {
    const room = roomId('zzproto');
    const a = await adapter(room);
    opened.push(a);
    add('create: set("secret/hostKey") BEFORE meta exists', await attempt(() => a.set('secret/hostKey', KEY)), 'ALLOW', 'ALLOW');
    add('  then update("", {meta, design})', await attempt(() => a.update('', { meta: META(H), design: { layout: '{}' } })), 'ALLOW', 'ALLOW');
  }

  // ───── detection (no side effects) ─────
  const room = roomId('zzproto');
  const host = await adapter(room);
  opened.push(host);
  await host.update('', { meta: META(H), design: { layout: '{}' }, 'secret/hostKey': KEY });
  const c = await adapter(room);
  opened.push(c);
  const det = await errOf(c.get('secret/hostKey'));
  add('detect: get("secret/hostKey")', det, 'DENY', 'ALLOW', det.r === 'ALLOW' ? `resolves with the key (${det.v === KEY ? 'equal' : String(det.v)})` : `rejects: ${det.code}`);
  const det2 = await errOf(c.get('secret/claim'));
  add('detect: get("secret/claim") (no claim stored)', det2, 'DENY', 'ALLOW', det2.r === 'ALLOW' ? `resolves ${JSON.stringify(det2.v)}` : `rejects: ${det2.code}`);
  const det3 = await errOf(c.get('meta'));
  add('get("meta") (sanity: ordinary branch)', det3, 'ALLOW', 'ALLOW');
  {
    let cancelled = null;
    let value = 'none';
    const off = c.onValue('secret/hostKey', (v) => (value = v), (e) => (cancelled = e));
    await new Promise((r) => setTimeout(r, 400));
    off();
    add('onValue("secret/hostKey") — listener', { r: cancelled ? 'DENY' : 'ALLOW' }, 'DENY', 'ALLOW', cancelled ? `onCancel: ${cancelled.message}` : `value callback (${value === KEY ? 'the key' : JSON.stringify(value)})`);
  }

  // ───── wrong key ─────
  add('wrong key 1: set("secret/claim", wrong)', await attempt(() => c.set('secret/claim', 'W'.repeat(32))), 'ALLOW', 'ALLOW');
  {
    const events = [];
    const off = c.onValue('meta/hostUid', (v) => events.push(v === C ? 'me' : v === H ? 'host' : String(v)));
    await new Promise((r) => setTimeout(r, 300));
    const w = await errOf(c.set('meta/hostUid', C));
    await new Promise((r) => setTimeout(r, 300));
    off();
    add('wrong key 2: set("meta/hostUid", me)', w, 'DENY', 'ALLOW', `${w.code ?? 'resolved'}; own listener saw: ${events.join(' → ')}`);
  }
  {
    // the same wrong-key write as a transaction that is not applied locally: no optimistic flash
    const { m, db } = c.r;
    const events = [];
    const off = c.onValue('meta/hostUid', (v) => events.push(v === C ? 'me' : v === H ? 'host' : String(v)));
    await new Promise((r) => setTimeout(r, 300));
    const t = await errOf(m.runTransaction(m.ref(db, `rooms/${room}/meta/hostUid`), () => C, { applyLocally: false }));
    await new Promise((r) => setTimeout(r, 300));
    off();
    add('wrong key 2b: runTransaction(meta/hostUid, () => me, {applyLocally:false})', t, 'DENY', 'ALLOW', `${t.code ?? 'resolved'}; own listener saw: ${events.join(' → ')}`);
    if (!NEW) await host.set('meta/hostUid', H);
  }
  add('wrong key 3: remove("secret/claim")', await attempt(() => c.remove('secret/claim')), 'ALLOW', 'ALLOW');
  if (!NEW) await host.set('meta/hostUid', H); // old rules let the wrong key through; put the host back

  // ───── right key, three writes ─────
  add('right key 1: set("secret/claim", key)', await attempt(() => c.set('secret/claim', KEY)), 'ALLOW', 'ALLOW');
  add('right key 2: set("meta/hostUid", me)', await attempt(() => c.set('meta/hostUid', C)), 'ALLOW', 'ALLOW');
  add('right key 3: remove("secret/claim")', await attempt(() => c.remove('secret/claim')), 'ALLOW', 'ALLOW');
  add('  … meta/hostUid is the claimer, claim is gone', { r: (await hostUid(room)) === C && (await claim(room)) === null ? 'ALLOW' : 'DENY' }, 'ALLOW', 'ALLOW', 'admin read');
  add('  the old host writes meta/hostUid back without a claim', await attempt(() => host.set('meta/hostUid', H)), 'DENY', 'ALLOW');
  if (!NEW) await c.set('meta/hostUid', C);

  // ───── right key, steps 2 and 3 as one atomic update ─────
  add('merged 1: set("secret/claim", key)', await attempt(() => host.set('secret/claim', KEY)), 'ALLOW', 'ALLOW');
  add('merged 2+3: update("", {"meta/hostUid": me, "secret/claim": null})', await attempt(() => host.update('', { 'meta/hostUid': H, 'secret/claim': null })), 'ALLOW', 'ALLOW');
  add('  … hostUid back to the first host, claim is gone', { r: (await hostUid(room)) === H && (await claim(room)) === null ? 'ALLOW' : 'DENY' }, 'ALLOW', 'ALLOW', 'admin read');

  // ───── claim and hostUid in the same update ─────
  add('one write: update("", {"secret/claim": key, "meta/hostUid": me})', await attempt(() => c.update('', { 'secret/claim': KEY, 'meta/hostUid': C })), 'DENY', 'ALLOW', NEW ? 'rules read the claim from root (before the write)' : '');
  if (!NEW) await host.update('', { 'meta/hostUid': H, 'secret/claim': null });
  else await c.remove('secret/claim');

  // ───── pipelined without awaiting step 1 ─────
  {
    const p1 = c.set('secret/claim', KEY);
    const p2 = c.update('', { 'meta/hostUid': C, 'secret/claim': null });
    const [r1, r2] = [await errOf(p1), await errOf(p2)];
    add('pipelined: set(claim) and update(hostUid, claim:null) sent back to back, awaited after', { r: r1.r === 'ALLOW' && r2.r === 'ALLOW' ? 'ALLOW' : 'DENY' }, 'ALLOW', 'ALLOW', `${r1.r}/${r2.r} — one connection applies writes in order`);
  }

  // ───── the claimHost algorithm of PROTOCOL.md §3, literally ─────
  {
    const within = (p, ms = 8000) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
    async function claimHost(ax, uid, key, isHost) {
      if (isHost) return true;
      if (typeof key !== 'string' || key.length < 16 || key.length > 128) return false;
      try {
        const stored = await within(ax.get('secret/hostKey'));
        if (stored !== key) return false;
      } catch (e) {
        if (!/permission/i.test(String(e?.message))) return false;
      }
      try { await ax.set('secret/claim', key); } catch { return false; }
      try {
        await ax.update('', { 'meta/hostUid': uid, 'secret/claim': null });
        return true;
      } catch {
        await ax.remove('secret/claim').catch(() => undefined);
        return false;
      }
    }
    const room3 = roomId('zzproto');
    const h3 = await adapter(room3);
    opened.push(h3);
    await h3.update('', { meta: META(H), design: { layout: '{}' }, 'secret/hostKey': KEY });
    const c3 = await adapter(room3);
    opened.push(c3);
    const wrong = await claimHost(c3, C, 'W'.repeat(32), false);
    const afterWrong = (await hostUid(room3)) === H && (await claim(room3)) === null;
    add('claimHost(wrong key) → false, hostUid unchanged, no claim left', { r: !wrong && afterWrong ? 'ALLOW' : 'DENY' }, 'ALLOW', 'ALLOW', `returned ${wrong}`);
    const right = await claimHost(c3, C, KEY, false);
    const afterRight = (await hostUid(room3)) === C && (await claim(room3)) === null;
    add('claimHost(right key) → true, hostUid = claimer, no claim left', { r: right && afterRight ? 'ALLOW' : 'DENY' }, 'ALLOW', 'ALLOW', `returned ${right}`);
    const room4 = roomId('zzproto');
    const h4 = await adapter(room4);
    opened.push(h4);
    await h4.update('', { meta: META(H), design: { layout: '{}' } });
    const nokey = await claimHost(h4, C, KEY, false);
    const afterNo = (await hostUid(room4)) === H && (await claim(room4)) === null;
    add('claimHost in a room without key → false, nothing changed', { r: !nokey && afterNo ? 'ALLOW' : 'DENY' }, 'ALLOW', 'ALLOW', `returned ${nokey}`);
  }

  // ───── room with no key (created by a client that never wrote one) ─────
  {
    const room2 = roomId('zzproto');
    const a = await adapter(room2);
    opened.push(a);
    await a.update('', { meta: META(H), design: { layout: '{}' } });
    const g = await errOf(a.get('secret/hostKey'));
    add('no key stored: get("secret/hostKey")', g, 'DENY', 'ALLOW', g.r === 'ALLOW' ? `resolves ${JSON.stringify(g.v)}` : 'same answer as when a key exists: the client cannot tell');
    await a.set('secret/claim', 'x'.repeat(32));
    add('no key stored: claim + set("meta/hostUid")', await attempt(() => a.set('meta/hostUid', C)), 'DENY', 'ALLOW', NEW ? 'no hand-over is possible in such a room' : 'old rules: anyone can take over');
  }
} finally {
  for (const a of opened) a.disconnect();
  await new Promise((r) => setTimeout(r, 1700));
  for (const k of made) await admin('DELETE', `rooms/${k}`).catch(() => {});
}
process.exit(T.done() === 0 ? 0 : 1);
