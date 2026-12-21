# Host hand-over and rule-set detection — what the client must do

Everything below was observed in the local Realtime Database emulator (firebase-database-emulator v4.11.2) with
`rules/database.rules.json` ("new", identical to `docs/firebase-rules.json`) and `rules/old.rules.json` ("old",
identical to `docs/firebase-rules-old.json`), through the app's own `FirebaseAdapter` (`ax` below; paths are relative
to `rooms/{roomId}`). Reproduce with `node rules/run.mjs --only=protocol` (results land in `rules/out/protocol-*.json`).

The client must work under both rule sets, because the owner pastes the rules by hand and may roll back.

## 1. Which rule set is installed (no side effects)

```ts
const r = await withTimeout(ax.get('secret/hostKey'), 8000);
```

| outcome | meaning |
|---|---|
| promise **rejects**, `String(e.message)` matches `/permission/i` (message is `Permission denied`; `e.code` is **undefined** for reads) | **new** rules |
| promise **resolves** (a string, or `null` if the room has no key) | **old** rules |
| timeout / any other error | unknown — do not act on it |

Equivalent signal with a listener: `ax.onValue('secret/hostKey', cb, onCancel)` → under the new rules `onCancel` is called
with `permission_denied at /rooms/<id>/secret/hostKey: Client doesn't have permission to access the desired data.`
and `cb` is never called; under the old rules `cb` receives the value. Prefer `get` (no listener to clean up).

Under the new rules a room **with** a key and a room **without** a key give the same answer (denied): the client cannot
tell them apart, so it must not promise a hand-over for rooms created without a key.

## 2. Creating a room with its key

The key must be written **in the same update that creates `meta`** (or before `meta` exists). The new rules accept
`secret/hostKey` only while `meta` does not exist yet and only once.

```ts
ax.update('', { meta: newMeta, design: storedDesign(BASE), 'secret/hostKey': hostKey })   // new: ALLOW, old: ALLOW
```

| write | new | old |
|---|---|---|
| `update('', {meta, design, 'secret/hostKey': key})` | ALLOW | ALLOW |
| `set('secret/hostKey', other)` afterwards (overwrite) | **DENY** `PERMISSION_DENIED` | ALLOW |
| `update('', {meta, design})`, then `set('secret/hostKey', key)` as a second write | **DENY** | ALLOW |
| `set('secret/hostKey', key)` before `meta` exists, then `update('', {meta, design})` | ALLOW, ALLOW | ALLOW, ALLOW |
| `set('secret', {hostKey})` / `update('', {secret: {...}})` (whole branch) | **DENY** (no write permission on `secret` itself) | ALLOW |

Write the key as the path `'secret/hostKey'`, never as an object under `secret`. The key is a string of 16–128 chars
(`HOST_KEY_LEN` = 32 fits). Because the store's `write()` helper retries once and then marks the status offline,
a mistake here (a separate write after `meta`) shows up as `lastError` / status `offline` right after creation —
`rules/suites/app.rules.test.ts` fails on that.

## 3. `claimHost(key)` — the algorithm to implement literally

Call the adapter directly and await each step. **Do not** use the store's `wSet` / `wUpdate` / `write()`:
they retry after 800 ms and set `writeFailed` (status `offline`) and `lastError` on a denied write, which is the
*expected* outcome of a wrong key.

```ts
async claimHost(key) {
  if (isHost.peek()) return true;                                   // already host: no writes
  if (typeof key !== 'string' || key.length < 16 || key.length > 128) return false;
  // 1. detect (section 1)
  let rules: 'new' | 'old';
  try {
    const stored = await withTimeout(ax.get('secret/hostKey'), 8000);
    if (stored !== key) return false;                               // old rules: compare here; null (no key) → false. No writes.
    rules = 'old';
  } catch (e) {
    if (!/permission/i.test(String((e as Error)?.message))) return false;   // offline / timeout: no writes
    rules = 'new';                                                  // the server will compare
  }
  // 2. put the claim
  try { await ax.set('secret/claim', key); } catch { return false; }
  // 3. take the host seat and remove the claim, atomically
  try {
    await ax.update('', { 'meta/hostUid': uid, 'secret/claim': null });
    return true;
  } catch {
    // new rules, wrong key (or no key in this room): rejected with code 'PERMISSION_DENIED'
    await ax.remove('secret/claim').catch(() => undefined);
    return false;
  }
}
```

Observed outcomes of each step:

| step | new rules | old rules |
|---|---|---|
| 1 `get('secret/hostKey')` | rejects `Permission denied` | resolves the key |
| 2 `set('secret/claim', key)` (right or wrong key) | ALLOW | ALLOW |
| 3 `update('', {'meta/hostUid': me, 'secret/claim': null})`, right key | ALLOW (hostUid = me, claim gone) | ALLOW |
| 3 same, **wrong** key | **DENY**: rejects, `e.code === 'PERMISSION_DENIED'`, message `PERMISSION_DENIED: Permission denied`; nothing stored | ALLOW (that is why step 1 compares under the old rules) |
| 4 `remove('secret/claim')` | ALLOW | ALLOW |
| sending 2 and 3 back to back without awaiting 2 | ALLOW, ALLOW (one connection applies its writes in order) | ALLOW, ALLOW |
| **don't**: claim and hostUid in ONE update `update('', {'secret/claim': key, 'meta/hostUid': me})` | **DENY** even with the right key — the rule reads the claim from `root` (the data *before* the write) | ALLOW |
| the three separate writes of the contract header: `set(claim)`, `set('meta/hostUid', me)`, `remove(claim)` | ALLOW ×3 with the right key; the middle one DENY with a wrong key | ALLOW ×3 |
| old host writes `meta/hostUid` back without a claim | DENY | ALLOW |
| room created without a key: claim + `set('meta/hostUid')` | DENY (no hand-over possible) | ALLOW |

Steps 2+3 merged (as above) is preferred over the contract's three writes: the claim never stays behind if the
browser closes between step 2 and step 3 of the three-write form. While a correct claim is stored, *anyone* may change
`meta/hostUid`, so the window must be as short as possible, and a failed step 3 must still remove the claim.

### The optimistic flash

The SDK applies a write locally before the server answers. With a wrong key under the new rules, the claimer's own
`meta` listener saw `hostUid: host → me → host` (the revert comes with the rejection, about one round trip later),
so `isHost` is briefly `true` on the claimer's screen. Two ways to handle it:

- keep a `claiming` flag in the store and do not let `isHost` turn true (or do not run host-only effects) until
  step 3 has resolved; or
- add an adapter method that writes with `runTransaction(ref(db, 'rooms/<id>/meta/hostUid'), () => uid, { applyLocally: false })`.
  Observed: under the new rules it rejects with message `permission_denied` (no `code`), and the listener saw only
  `host` (no flash). It cannot also remove the claim atomically, so `remove('secret/claim')` follows it in both cases.

## 4. What a denied write looks like (any path)

- `set` / `update` / `remove`: the promise rejects with `e.code === 'PERMISSION_DENIED'`; the SDK also logs
  `FIREBASE WARNING: set at /rooms/... failed: permission_denied` (console.log/warn level).
- A multi-location `update` that mixes an allowed and a denied location is rejected **as a whole**: nothing is stored
  (checked with an admin read), and local listeners on the allowed location see `null → value → null`
  (optimistic value, then revert).
- `get`: rejects, `message` `Permission denied`, no `code`.
- `onValue` / `onChild`: the cancel callback, `permission_denied at /<path>: Client doesn't have permission ...`.
- `onDisconnect(ref).remove()` on a path you may not write: the registration promise rejects (it is checked when it is
  registered, e.g. `onDisconnect(rooms/$room).remove()` is denied under the new rules).

## 5. The rules' hostUid expression

```
meta/hostUid .validate:
  newData.isString() && newData.val().length >= 1 && newData.val().length <= 64 &&
  ( !data.exists()                                   // first write (room creation)
    || newData.val() === data.val()                  // rewrite to the same value
    || ( root.child('rooms/'+$room+'/secret/claim').isString()
         && root.child('rooms/'+$room+'/secret/claim').val() === root.child('rooms/'+$room+'/secret/hostKey').val() ) )
meta .validate: newData.hasChild('hostUid')          // stops "delete hostUid, then create it" (validate is skipped for deletes)
```

- `data` = the value stored at `meta/hostUid` before this write; `newData` = the value after the whole write (for a
  multi-location update, after *all* of its locations are applied); `root` = the database *before* the write.
- Single writes: the claim must be stored by an earlier write; `root` sees it.
- Multi-location updates: each written location is checked with the merged `newData`, but `root` is still the
  pre-write state. So a claim written in the same update does not count (attackers cannot bring their own claim),
  while removing the claim in the same update as the hostUid change is fine (the old `root` still has the claim).
- `.isString()` on the claim also rules out `null === null` in a room without key and without claim.
- `secret/hostKey` `.write`: `!data.exists() && !root.child('rooms/'+$room+'/meta').exists()` — write-once, and only
  before (or together with) the room's creation, so nobody can add a key to an existing keyless room and take it over.

## 6. The "check the room's rules" button

`rules/selftest-core.mjs` exports `checkRoomRules(databaseURL, prefix, { apiKey, projectId })` (plain JS, modular SDK;
modules can be injected as `firebaseApp` / `firebaseDatabase`). It creates a throw-away room `<prefix><random>`,
detects the rule set as in section 1, performs the essential writes (join, onDisconnect, cursor, lock, an update
rooted at the room, a meta update, removing last children) and, under the new rules, checks the three protections.
Returns `{ ruleSet: 'new'|'old'|'unknown'|'unreachable', essentialsOk, protectedOk, roomId, checks }`.
Under the new rules about 300 bytes (meta, design, key) stay behind per run; they cannot be deleted by a client.
CLI: `node rules/selftest.mjs <databaseURL> [prefix]`.
