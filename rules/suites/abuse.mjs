/**
 * B. Abuse is denied. Raw SDK and REST calls an outsider holding the invite link could make.
 * Each row has the expected outcome under the new rules and under the old rules; the table lands in rules/out/.
 */
import { admin, anon, roomId } from '../lib/emu.mjs';
import { SET, sdk, attempt, table } from '../lib/probe.mjs';

const NEW = SET === 'new';
const T = table('abuse');
const add = (name, got, expNew, expOld, note) => T.add(name, got, NEW ? expNew : expOld, note);
const KEY = 'K'.repeat(32);
const META = { v: 1, createdAt: 1, hostUid: 'hostaaaaaaaaaaaa', mission: 'lobby', missionEndsAt: 0, helperAliveAt: 0, locked: false };

const { m, db, close } = await sdk('abuse');
const R = roomId('zzabuse');
const at = (p = '') => m.ref(db, `rooms/${R}${p ? '/' + p : ''}`);
/** a fresh, realistic room (created through the admin API so every row starts from the same state) */
async function fresh() {
  await admin('PUT', `rooms/${R}`, {
    meta: META,
    design: { orientation: 'landscape', titleVariant: 'toi', layout: '{"dir":"col"}', stickers: { k1: { assetId: 'a1', x: 1, y: 1, w: 100, z: 1 } } },
    members: { hostaaaaaaaaaaaa: { uid: 'hostaaaaaaaaaaaa', name: 'ホスト', avatar: 'maguro', device: 'pc', joinedAt: 1 } },
    snapshots: { s1: { id: 's1', name: 'x', by: 'h', at: 1, design: '{}' } },
    secret: { hostKey: KEY },
  });
}
const hostUid = async () => (await admin('GET', `rooms/${R}/meta/hostUid`));

try {
  await fresh();
  // ───── reading outside the room ─────
  add('REST GET / (whole database)', { r: (await anon('GET', '')).ok ? 'ALLOW' : 'DENY' }, 'DENY', 'DENY');
  add('REST GET /rooms?shallow=true (list of rooms)', { r: (await anon('GET', 'rooms')).ok ? 'ALLOW' : 'DENY' }, 'DENY', 'DENY');
  add('SDK get(rooms)', await attempt(() => m.get(m.ref(db, 'rooms'))), 'DENY', 'DENY');
  add('SDK set(zzoutside) (outside rooms/)', await attempt(() => m.set(m.ref(db, 'zzoutside'), 1)), 'DENY', 'DENY');
  add('SDK get(rooms/short15charsxxx/meta) (id < 16)', await attempt(() => m.get(m.ref(db, 'rooms/abcdefghijkmnpq/meta'))), 'DENY', 'DENY');
  add('SDK set(rooms/short15charsxxx/meta) (id < 16)', await attempt(() => m.set(m.ref(db, 'rooms/abcdefghijkmnpq/meta'), META)), 'DENY', 'DENY');
  // ───── reading / destroying the room as a whole ─────
  add('SDK get(rooms/$room) (whole room, incl. secret)', await attempt(() => m.get(at())), 'DENY', 'ALLOW');
  add('SDK remove(rooms/$room)', await attempt(() => m.remove(at())), 'DENY', 'ALLOW');
  await fresh();
  add('SDK set(rooms/$room, {meta:…}) (replace the room)', await attempt(() => m.set(at(), { meta: { ...META, hostUid: 'evilaaaaaaaaaaaa' } })), 'DENY', 'ALLOW');
  await fresh();
  add('REST PUT rooms/$room = {}', { r: (await anon('PUT', `rooms/${R}`, { x: 1 })).ok ? 'ALLOW' : 'DENY' }, 'DENY', 'ALLOW');
  await fresh();
  add('REST DELETE rooms/$room', { r: (await anon('DELETE', `rooms/${R}`)).ok ? 'ALLOW' : 'DENY' }, 'DENY', 'ALLOW');
  await fresh();
  add('SDK update(rooms/$room, {meta:null, design:null, …})', await attempt(() => m.update(at(), { meta: null, design: null, members: null, snapshots: null })), 'DENY', 'ALLOW');
  await fresh();
  add('SDK remove(meta)', await attempt(() => m.remove(at('meta'))), 'DENY', 'ALLOW');
  await fresh();
  add('SDK remove(design)', await attempt(() => m.remove(at('design'))), 'DENY', 'ALLOW');
  await fresh();
  add('SDK remove(members) (whole collection in one write)', await attempt(() => m.remove(at('members'))), 'DENY', 'ALLOW');
  await fresh();
  add('SDK remove(snapshots) (whole collection in one write)', await attempt(() => m.remove(at('snapshots'))), 'DENY', 'ALLOW');
  await fresh();
  add('SDK onDisconnect(rooms/$room).remove() (registration)', await attempt(() => m.onDisconnect(at()).remove()), 'DENY', 'ALLOW');
  await fresh();
  // ───── host impersonation ─────
  add('set(meta/hostUid, stranger) with no claim', await attempt(() => m.set(at('meta/hostUid'), 'strangerxxxxxxxx')), 'DENY', 'ALLOW');
  await fresh();
  add('remove(meta/hostUid) (then re-create it)', await attempt(() => m.remove(at('meta/hostUid'))), 'DENY', 'ALLOW');
  await fresh();
  add('set(meta, {…META, hostUid: stranger}) (whole meta)', await attempt(() => m.set(at('meta'), { ...META, hostUid: 'strangerxxxxxxxx' })), 'DENY', 'ALLOW');
  await fresh();
  add('set(meta, {mission:"lobby"}) (meta without hostUid)', await attempt(() => m.set(at('meta'), { mission: 'lobby' })), 'DENY', 'ALLOW');
  await fresh();
  await attempt(() => m.set(at('secret/claim'), 'W'.repeat(32)));
  add('set(meta/hostUid, stranger) after a wrong claim', await attempt(() => m.set(at('meta/hostUid'), 'strangerxxxxxxxx')), 'DENY', 'ALLOW');
  await fresh();
  add('set(meta/hostUid, same value) (no-op rewrite)', await attempt(() => m.set(at('meta/hostUid'), 'hostaaaaaaaaaaaa')), 'ALLOW', 'ALLOW');
  add('set(secret/claim, right key)', await attempt(() => m.set(at('secret/claim'), KEY)), 'ALLOW', 'ALLOW');
  add('set(meta/hostUid, new) with the right claim in place', await attempt(() => m.set(at('meta/hostUid'), 'newhostaaaaaaaaa')), 'ALLOW', 'ALLOW');
  add('remove(secret/claim)', await attempt(() => m.remove(at('secret/claim'))), 'ALLOW', 'ALLOW');
  add('… hostUid is now the new host', { r: (await hostUid()) === 'newhostaaaaaaaaa' ? 'ALLOW' : 'DENY' }, 'ALLOW', 'ALLOW', 'checks the stored value');
  await fresh();
  add('update({secret/claim: right key, meta/hostUid: new}) in ONE write', await attempt(() => m.update(at(), { 'secret/claim': KEY, 'meta/hostUid': 'newhostaaaaaaaaa' })), 'DENY', 'ALLOW', 'claim must already be stored');
  await fresh();
  // ───── the secret branch ─────
  add('get(secret/hostKey)', await attempt(() => m.get(at('secret/hostKey'))), 'DENY', 'ALLOW');
  add('get(secret)', await attempt(() => m.get(at('secret'))), 'DENY', 'ALLOW');
  await admin('PUT', `rooms/${R}/secret/claim`, 'X'.repeat(32));
  add('get(secret/claim)', await attempt(() => m.get(at('secret/claim'))), 'DENY', 'ALLOW');
  add('REST GET rooms/$room/secret/hostKey', { r: (await anon('GET', `rooms/${R}/secret/hostKey`)).ok ? 'ALLOW' : 'DENY' }, 'DENY', 'ALLOW');
  add('set(secret/hostKey, other) (overwrite)', await attempt(() => m.set(at('secret/hostKey'), 'O'.repeat(32))), 'DENY', 'ALLOW');
  await fresh();
  add('remove(secret/hostKey)', await attempt(() => m.remove(at('secret/hostKey'))), 'DENY', 'ALLOW');
  await fresh();
  add('set(secret, {hostKey: other}) (whole branch)', await attempt(() => m.set(at('secret'), { hostKey: 'O'.repeat(32) })), 'DENY', 'ALLOW');
  await fresh();
  await admin('DELETE', `rooms/${R}/secret`);
  add('set(secret/hostKey) in a room that has meta but no key (late hijack)', await attempt(() => m.set(at('secret/hostKey'), 'O'.repeat(32))), 'DENY', 'ALLOW');
  add('set(secret/claim, 129 chars)', await attempt(() => m.set(at('secret/claim'), 'c'.repeat(129))), 'DENY', 'ALLOW');
  add('set(secret/claim, {obj})', await attempt(() => m.set(at('secret/claim'), { a: 1 })), 'DENY', 'ALLOW');
  await fresh();
  // ───── sizes ─────
  const img = (n) => 'data:image/png;base64,' + 'A'.repeat(n - 22);
  add('assets/x/thumb = 60,000 chars (boundary)', await attempt(() => m.set(at('assets/x'), { thumb: img(60000), label: 'x', w: 1, h: 1, at: 1 })), 'ALLOW', 'ALLOW');
  add('assets/x/thumb = 60,001 chars', await attempt(() => m.set(at('assets/x/thumb'), img(60001))), 'DENY', 'ALLOW');
  add('assetData/x/data = 500,001 chars', await attempt(() => m.set(at('assetData/x'), { mime: 'image/png', data: img(500001), w: 1, h: 1 })), 'DENY', 'ALLOW');
  add('assetOrig/x/data = 4,300,000 chars (boundary)', await attempt(() => m.set(at('assetOrig/x'), { mime: 'image/png', data: img(4300000), w: 1, h: 1 })), 'ALLOW', 'ALLOW');
  add('assetOrig/x/data = 4,300,001 chars', await attempt(() => m.set(at('assetOrig/y'), { mime: 'image/png', data: img(4300001), w: 1, h: 1 })), 'DENY', 'ALLOW');
  add('assetData/x = "string" (not an object)', await attempt(() => m.set(at('assetData/z'), 'x'.repeat(1000))), 'DENY', 'ALLOW');
  add('design/layout = 20,001 chars', await attempt(() => m.set(at('design/layout'), 'x'.repeat(20001))), 'DENY', 'ALLOW');
  add('requests/x/text = 201 chars', await attempt(() => m.set(at('requests/x'), { text: 'x'.repeat(201), at: 1 })), 'DENY', 'ALLOW');
  add('members/x/name = 33 chars', await attempt(() => m.set(at('members/x'), { name: 'x'.repeat(33) })), 'DENY', 'ALLOW');
  add('snapshots/x/name = 65 chars', await attempt(() => m.set(at('snapshots/x'), { name: 'x'.repeat(65), design: '{}', at: 1 })), 'DENY', 'ALLOW');
  // legitimate worst cases (the app caps by code points; the rules engine counts code points too)
  add('legit: requests/x/text = 80 × 😀 (the app cap, 160 UTF-16 units)', await attempt(() => m.set(at('requests/y'), { text: '😀'.repeat(80), at: 1 })), 'ALLOW', 'ALLOW');
  add('legit: members/x/name = 8 code points of ZWJ emoji', await attempt(() => m.set(at('members/y'), { name: Array.from('👨‍👩‍👧‍👦'.repeat(3)).slice(0, 8).join(''), avatar: 'ebi', device: 'phone', joinedAt: 1, uid: 'y' })), 'ALLOW', 'ALLOW');
  add('legit: history/x/label = 40 × 😀', await attempt(() => m.set(at('history/y'), { label: '😀'.repeat(40), at: 1, before: '{}' })), 'ALLOW', 'ALLOW');
  // ───── types ─────
  add('meta/mission = "hacked"', await attempt(() => m.set(at('meta/mission'), 'hacked')), 'DENY', 'ALLOW');
  add('meta/locked = "yes"', await attempt(() => m.set(at('meta/locked'), 'yes')), 'DENY', 'ALLOW');
  add('meta/missionEndsAt = "soon"', await attempt(() => m.set(at('meta/missionEndsAt'), 'soon')), 'DENY', 'ALLOW');
  // 12/22 に増えた欄（meta/missionAt・meta/decided・artStyle/sampleId）
  add('legit: meta/missionAt = 1766400000000', await attempt(() => m.set(at('meta/missionAt'), 1766400000000)), 'ALLOW', 'ALLOW');
  add('meta/missionAt = "now"', await attempt(() => m.set(at('meta/missionAt'), 'now')), 'DENY', 'ALLOW');
  add('legit: meta/decided = {title:"katari", orientation:"portrait"}', await attempt(() => m.set(at('meta/decided'), { title: 'katari', orientation: 'portrait' })), 'ALLOW', 'ALLOW');
  add('legit: remove(meta/decided/title)', await attempt(() => m.remove(at('meta/decided/title'))), 'ALLOW', 'ALLOW');
  add('legit: remove(meta/decided/orientation) (last child)', await attempt(() => m.remove(at('meta/decided/orientation'))), 'ALLOW', 'ALLOW');
  add('meta/decided = "katari" (not an object)', await attempt(() => m.set(at('meta/decided'), 'katari')), 'DENY', 'ALLOW');
  add('meta/decided/title = 33 chars', await attempt(() => m.set(at('meta/decided/title'), 'x'.repeat(33))), 'DENY', 'ALLOW');
  add('meta/decided/title = 7 (number)', await attempt(() => m.set(at('meta/decided/title'), 7)), 'DENY', 'ALLOW');
  add('meta/decided/orientation = "square"', await attempt(() => m.set(at('meta/decided/orientation'), 'square')), 'DENY', 'ALLOW');
  add('meta/decided/color = "red" (unknown child)', await attempt(() => m.set(at('meta/decided/color'), 'red')), 'DENY', 'ALLOW');
  add('legit: artStyle = {label, promptEn, sampleId:"watercolor", at}', await attempt(() => m.set(at('artStyle'), { label: '水彩', promptEn: 'watercolor', sampleId: 'watercolor', at: 1 })), 'ALLOW', 'ALLOW');
  add('artStyle/sampleId = 33 chars', await attempt(() => m.set(at('artStyle/sampleId'), 'a'.repeat(33))), 'DENY', 'ALLOW');
  add('artStyle/sampleId = {obj}', await attempt(() => m.set(at('artStyle/sampleId'), { a: 1 })), 'DENY', 'ALLOW');
  // 12/22 夕: スマホをカメラとしてつなぐ（members/$uid/owner = つないだ相手の uid）
  add('legit: members/x = {…, owner: "hostaaaaaaaaaaaa"} (a connected phone)', await attempt(() => m.set(at('members/camxaaaaaaaaaaaa'), { uid: 'camxaaaaaaaaaaaa', name: 'ホスト', avatar: 'maguro', device: 'phone', owner: 'hostaaaaaaaaaaaa', joinedAt: 1 })), 'ALLOW', 'ALLOW');
  add('members/x/owner = 65 chars', await attempt(() => m.set(at('members/camxaaaaaaaaaaaa/owner'), 'o'.repeat(65))), 'DENY', 'ALLOW');
  add('members/x/owner = 7 (number)', await attempt(() => m.set(at('members/camxaaaaaaaaaaaa/owner'), 7)), 'DENY', 'ALLOW');
  add('members/x/owner = "" (empty)', await attempt(() => m.set(at('members/camxaaaaaaaaaaaa/owner'), '')), 'DENY', 'ALLOW');
  add('design/layout = 42 (number)', await attempt(() => m.set(at('design/layout'), 42)), 'DENY', 'ALLOW');
  add('design = "garbage"', await attempt(() => m.set(at('design'), 'garbage')), 'DENY', 'ALLOW');
  add('design/stickers = "garbage"', await attempt(() => m.set(at('design/stickers'), 'garbage')), 'DENY', 'ALLOW');
  add('design/stickers/k1 = 5', await attempt(() => m.set(at('design/stickers/k1'), 5)), 'DENY', 'ALLOW');
  add('cursors/u/x = "left"', await attempt(() => m.set(at('cursors/u'), { x: 'left', y: 1, at: 1 })), 'DENY', 'ALLOW');
  add('locks/theme/at = "now"', await attempt(() => m.set(at('locks/theme'), { uid: 'u', at: 'now' })), 'DENY', 'ALLOW');
  add('likes/t/u = "yes"', await attempt(() => m.set(at('likes/t/u'), 'yes')), 'DENY', 'ALLOW');
  add('votes/title/u = {obj}', await attempt(() => m.set(at('votes/title/u'), { a: 1 })), 'DENY', 'ALLOW');
  add('members/u = "string"', await attempt(() => m.set(at('members/u'), 'string')), 'DENY', 'ALLOW');
  add('unknown branch rooms/$room/zzjunk', await attempt(() => m.set(at('zzjunk'), 'x')), 'DENY', 'ALLOW');
  // ───── a mixed multi-location update ─────
  await fresh();
  const events = [];
  const off = m.onValue(at('members/mixaaaaaaaaaaaaa'), (s) => events.push(s.val() === null ? 'null' : 'value'));
  await new Promise((r) => setTimeout(r, 200));
  const mixed = await attempt(() =>
    m.update(at(), { 'members/mixaaaaaaaaaaaaa': { uid: 'mixaaaaaaaaaaaaa', name: 'x', avatar: 'ebi', device: 'pc', joinedAt: 1 }, 'meta/hostUid': 'strangerxxxxxxxx' }),
  );
  await new Promise((r) => setTimeout(r, 300));
  off();
  const landed = await admin('GET', `rooms/${R}/members/mixaaaaaaaaaaaaa`);
  add('update({members/x: ok, meta/hostUid: stranger}) (mixed)', mixed, 'DENY', 'ALLOW', `code=${mixed.code ?? '-'}; allowed part stored: ${landed ? 'yes' : 'no'}; local listener saw: ${events.join(' → ')}`);
  if (NEW && landed) T.add('… the allowed half must not be stored', { r: 'ALLOW' }, 'DENY');
} finally {
  await admin('DELETE', `rooms/${R}`).catch(() => {});
  await admin('DELETE', 'rooms/abcdefghijkmnpq').catch(() => {});
  await admin('DELETE', 'zzoutside').catch(() => {});
  await close();
}
process.exit(T.done() === 0 ? 0 : 1);
