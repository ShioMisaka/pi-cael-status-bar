# AGENTS.md

Rules a fresh session needs before touching this repo. Everything here is something no tool checks for you; what Biome, `tsc` and the tests already enforce is not repeated. Run `npm run format && npm run lint && npm run check && npm test` before every commit.

## Code

- `erasableSyntaxOnly` is on, so an enum is a `const` object plus a union type — `TpsStatsSetting` in `src/config.ts` is the shape to copy.
- No runtime dependencies. The package has only peer dependencies; keep it that way.
- `!` non-null assertions and nested ternaries are allowed (Biome and pi-lens both turn those rules off). So are the optional-property spread `...(x ? { x } : {})` and five-parameter signatures such as `fit()` and `row1()`; and `unknown` plus `typeof` is how `loadConfig` and the session readers decode what they are handed — `.pi-lens.json` turns those pi-lens rules off (the decoding ones only for those modules), along with `large-class`, which flags every class that has a method. Do not refactor any of these away to satisfy a linter.
- `src/core/` is a verbatim copy of pi-cael's core, made only by `node /home/shioarch/workspace/pi-cael/scripts/sync-core.mjs --source /home/shioarch/workspace/pi-cael/src/core --target <this repo>` and verified against `src/core/sync-manifest.json` by `test/core-sync.test.ts`. Never hand-edit a file under `src/core/`: change the source in pi-cael and re-run the sync, or the hash test fails and the two repositories part ways silently.
- Shared runtime helpers (`createAgentTracker`, `SYSTEM_TIMERS`, the segments/theme/text painters) come from `./src/core/index.ts`, never from a core internal — `test/boundaries.test.ts` enforces the facade, as pi-cael's own guard does.
- Side effects go through injection: `prism(pi, deps = {})` in `index.ts` accepts `Partial<PrismDeps>` (`timers`, `git`, each defaulting to its `SYSTEM_*` implementation), and tests pass fakes through `test/support/harness.ts`. `createStatusbar` takes the same injected `timers`/`git` plus `agents`/`getCtx`/`getConfig`. A new boundary follows that shape.
- The status bar's one subsystem (`src/tps/`) exposes a facade (`index.ts`), and nothing outside it imports its internal files directly; `src/statusbar.ts` (the footer runtime) is imported directly by `index.ts`.
- Stateful runtime belongs in a controller (`src/statusbar.ts`), not `index.ts`; `index.ts` only loads config, forwards host events and dispatches `/prism`.
- Comments explain *why* — the pi quirk, the bug a line prevents, the invariant a cache keys on — in full sentences, never what the code does. `index.ts` is the model.

## Tests

- `node:test` and `node:assert/strict`, run by `npm test`. Not Vitest, not Jest. Fake clocks are `t.mock.timers`.
- A test name is a sentence stating the contract, prefixed by its category (`wiring:`, `pack:`, `core-sync:`). See `test/entry.test.ts`.
- Entry wiring is tested through `harness()` in `test/support/harness.ts`; SGR output is asserted with `test/support/cells.ts` and `test/support/theme.ts`, never by eye.

## Changes that touch more than one place

- **A new setting**: `RANGES`, `DEFAULTS` and `loadConfig` in `src/config.ts` → the Configure table in `README.md` → the same table in `README_zh.md` → a line under `[Unreleased]` in `CHANGELOG.md` → `test/config.test.ts`. Only the first is compiler-checked. (Both READMEs move to generated tables in Cael's Task 8.)
- **Any `README.md` change**: make it in `README_zh.md` too. Nothing tests that the two agree.
- **A new file that must ship**: add it to `files` in `package.json`. `.ts` files under `src/` are enumerated by `test/pack.test.ts`; anything else is not.
- **New session state in `index.ts` or `src/statusbar.ts`**: `reset()` runs on `session_start`; `/prism reload` keeps running state (such as tps history, active subagents, measurements in flight) unless explicitly cancelled or synced on the reload path (e.g. `statusbar.installFooter()`). Footer timers, session stats caching, the tps heartbeat and git polling live in `src/statusbar.ts`; its footer factory must compare the instance before clearing shared state on `dispose()`.
- **Anything a user can see**: a line under `[Unreleased]` in `CHANGELOG.md`.

## Commits, branches, releases

- `feat:` `fix:` `docs:` `test:` `refactor:` `ci:` `style:` `chore:` then a present-tense sentence as the subject; long is fine. No body unless the cause is not obvious from the subject — then `Cause` / `Fix` / `Tests` paragraphs (`git show 47714ad`).
- Everything committed is English: comments, commits, changelog, both READMEs.
- During 0.x, changes land on `main` directly — no branch, no PR. Only a large new feature gets its own branch.
- Releasing means `.agents/skills/release/SKILL.md`: present what the release contains and why, wait for the user's yes on that version, then tag and publish. Never tag or create a GitHub Release outside it.
