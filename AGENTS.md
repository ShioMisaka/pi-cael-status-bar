# AGENTS.md

Rules a fresh session needs before touching this repo. Everything here is something no tool checks for you; what Biome, `tsc` and the tests already enforce is not repeated. Run `npm run format && npm run lint && npm run check && npm test` before every commit.

## Code

- `erasableSyntaxOnly` is on, so an enum is a `const` object plus a union type — the table's `oneOf` rows hand the unions out (`StatusBarConfig["tps"]["stats"]` is the shape to copy), and no `enum`, `namespace` or constructor parameter property appears anywhere.
- No npm runtime dependencies, and `@earendil-works/pi-ai` is never imported (N1). `dependencies` stays empty; `peerDependencies` is only the two pi packages at `"*"`; they are installed as devDependencies too so `npm test` resolves them.
- The settings exist once, in `STATUS_BAR_TABLE` (`src/status-bar/settings.ts`): defaults, ranges, legacy `piPrism.*` paths and the two pair constraints are rows of that table, and everything else — validation, the resolved config, the defaults constant — is derived from it. Do not hand-copy a default or a range anywhere.
- Settings are read only through `handle.config()`; nothing under `src/` opens the settings files itself except `src/status-bar/command.ts`, which opens its own store per invocation (the host's store lives inside `runFeature` and is not reachable from there).
- The entry (`index.ts`) is a `guardedEntry` around a dynamic import of the feature, like `pi-cael`'s `entries/*.ts`: a module that throws while evaluating is the guard's to catch, because pi exits when an extension throws while loading (F3).
- `src/core/` is a verbatim copy of pi-cael's core, made only by `node /home/shioarch/workspace/pi-cael/scripts/sync-core.mjs --source /home/shioarch/workspace/pi-cael/src/core --target <this repo>` and verified against `src/core/sync-manifest.json` by `test/core-sync.test.ts`. Never hand-edit a file under `src/core/`: change the source in pi-cael and re-run the sync, or the hash test fails and the two repositories part ways silently.
- Shared runtime helpers (`createAgentTracker`, `SYSTEM_TIMERS`, the segments/theme/text painters, the settings engine) come from `./src/core/index.ts`, never from a core internal — `test/boundaries.test.ts` enforces the facade on both sides of the sync.
- Side effects go through injection: `statusBar(pi, deps = {})` accepts `Partial<StatusBarDeps>` (`timers`, `git`, `agents`, `noticeMs`, each defaulting to its `SYSTEM_*` or derived value), and tests pass fakes through `test/support/harness.ts`. `createStatusbar` takes the same injected `timers`/`git` plus `agents`, `getCtx` and `getConfig`; the controller owns the context cell, because `start` runs inside session_start before the entry points are registered.
- Two subsystems expose a facade (`index.ts`) and nothing outside them imports their internal files directly: `src/tps/` and `src/status-bar/` — `test/boundaries.test.ts` enforces the doors. `src/statusbar.ts` (the footer runtime) and `src/card.ts` sit outside the subsystems and are imported directly.
- Stateful runtime belongs in a controller (`src/statusbar.ts` runtime, `src/status-bar/controller.ts` feature runtime), never in `index.ts` or the feature spec.
- Comments explain *why* — the pi quirk, the bug a line prevents, the invariant a cache keys on — in full sentences, never what the code does.

- The README setting table and `schemas/settings.schema.json` are generated from `STATUS_BAR_TABLE` (`npm run gen`); `npm run gen:check` fails when one drifted.

## Tests

- `node:test` and `node:assert/strict`, run by `npm test`. Not Vitest, not Jest. Fake clocks are `t.mock.timers`; feature timers are the manual `Timers` of the harness.
- A test name is a sentence stating the contract, prefixed by its category (`wiring:`, `pack:`, `core-sync:`, `table:`). See `test/entry.test.ts` and `test/status-bar/`.
- Entry wiring is tested through `harness()` in `test/support/harness.ts`, which points `PI_CODING_AGENT_DIR` at a temporary directory and writes settings files there — a test never touches the real settings file. A settings closure given to the harness stands in for pi's merged settings and is written to the user file at every `session_start`; otherwise tests write the files with `writeUser` / `writeProject`. SGR output is asserted with `test/support/cells.ts` and `test/support/theme.ts`, never by eye.
- The protocol is asserted through the harness's `emit` (incoming) and `sent` (outgoing): a decoder-checked answer, not a shape guessed from the emit.

## Changes that touch more than one place

- **A new setting**: a row in `STATUS_BAR_TABLE` → a line under `[Unreleased]` in `CHANGELOG.md` → the README tables and JSON Schema once they are generated from the table (Cael's Task 8). Only the first is compiler-checked.
- **Any `README.md` change**: make it in `README_zh.md` too. Nothing tests that the two agree.
- **A new file that must ship**: add it to `files` in `package.json`. `.ts` files under `src/` are enumerated by `test/pack.test.ts`; anything else is not.
- **New session state in `src/statusbar.ts`**: `reset()` runs on the runtime's `start` (a session that has the bar on, and every off → on); `update` (a reload or an apply) keeps running state such as tps history, active subagents and measurements in flight. Footer timers, session stats caching, the tps heartbeat and git polling live in `src/statusbar.ts`; its footer factory must compare the instance before clearing shared state on `dispose()`.
- **Anything a user can see**: a line under `[Unreleased]` in `CHANGELOG.md`.

## Commits, branches, releases

- `feat:` `fix:` `docs:` `test:` `refactor:` `ci:` `style:` `chore:` then a present-tense sentence as the subject; long is fine. No body unless the cause is not obvious from the subject — then `Cause` / `Fix` / `Tests` paragraphs (`git show 47714ad`).
- Everything committed is English: comments, commits, changelog, both READMEs.
- During 0.x, changes land on `main` directly — no branch, no PR. Only a large new feature gets its own branch.
- Releasing means `.agents/skills/release/SKILL.md`: present what the release contains and why, wait for the user's yes on that version, then tag and publish. Never tag or create a GitHub Release outside it. The next release is 0.8.0, set once, together with Cael 0.1.0.
