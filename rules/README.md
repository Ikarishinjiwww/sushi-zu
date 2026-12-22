# Database rules — files, harness, notes

- `database.rules.json` — the new rules. `docs/firebase-rules.json` is a byte-identical copy (what the owner pastes;
  `run.mjs` refuses to run if the two differ). `old.rules.json` = `docs/firebase-rules-old.json` = the rules before
  (paste it back to roll back).
- `run.mjs` — starts the emulator jar on 127.0.0.1:9100 (namespace `demo-sushi`, no UI), loads each rule set through the
  emulator's admin endpoint, runs the suites, stops the process it started. `node rules/run.mjs` runs everything
  (new, old, and the canary: new rules with one deliberately wrong limit, under which the app suite must fail).
  Options: `--rules=new,old,canary`, `--only=app,conformance,raw,abuse,review,protocol,selftest`, `--grep=<test name>`.
- `suites/app.rules.test.ts` — A: the app's `openRoom` + `FirebaseAdapter`, three clients, every RoomStore mutator
  (12/22: `decide` for title / orientation incl. removal, `missionAt` on a step change, `setArtStyle` with `sampleId`,
  and an orientation change that moves page stickers in the same write, then one undo).
- 12/22 shape checks in the new rules: `meta/missionAt` (number), `meta/decided` (children only; `title` 1–32 chars,
  `orientation` landscape|portrait, any other child denied), `artStyle/sampleId` (1–32 chars). Rows for each are in `abuse`.
  Fails on any `permission_denied` in the SDK log, any store `lastError`, any `[room]`/`[sync]` warning.
- `suites/conformance.rules.test.ts` — A: `src/store/adapters/conformance.ts` on the emulator. It writes scratch paths
  `t/...`; under the new rules they are moved under `options/zzconformance/` (raw run: old rules only — under the new
  rules 13 of its 15 tests are denied at `t/`, as they should be).
- `suites/abuse.mjs` (B), `suites/review.mjs` (C), `suites/protocol.mjs` (D), `suites/selftest.mjs` — tables in `out/`.
- `selftest-core.mjs` / `selftest.mjs` — the "check the room's rules" function and its CLI.
- `PROTOCOL.md` — what the client must do for detection and host hand-over, with the observed outcomes.
- `firebase.json` — emulator config for `firebase emulators:start --only database --project demo-sushi --config rules/firebase.json`.
  firebase-tools 16 refuses to start emulators on Java < 25, so the harness runs the jar (`firebase setup:emulators:database`)
  directly with Java 21. Set `RULES_EMU_JAR` to use another jar.

Prerequisites: the jar in `~/.cache/firebase/emulators/` (`npx firebase-tools setup:emulators:database`), Java, and the
project's `node_modules` (firebase, vitest). Nothing in the harness talks to the real database.

Engine facts the rules rely on (all checked in the emulator):
- `.write` cascades down and cannot be revoked by a child, so protected fields (`meta/hostUid`) are guarded by `.validate`.
- A write at a path needs `.write` at that path or above; children's `.write` do not count. Collections therefore grant
  `.write` per child (`members/$uid`), which also makes "remove the last child" work (the parent's newData would be null).
- `.validate` is skipped when the new value is null, but an ancestor's `.validate` still runs when a child is deleted
  (that is how `meta: hasChild('hostUid')` stops deleting `hostUid`).
- In a multi-location update each location is checked against its own rules with the merged `newData`; `root` and `data`
  are the state before the write; one denied location rejects the whole update.
- String `.length` counts Unicode code points (`😀` × 100 passes a 100 limit), like the app's own `Array.from` caps.
