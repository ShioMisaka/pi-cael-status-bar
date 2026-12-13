# AGENTS.md

Rules a fresh session needs before touching this repo. Everything here is something no tool checks for you; what Biome, `tsc` and the tests already enforce is not repeated. Run `npm run format && npm run lint && npm run check && npm test` before every commit.

## Code

- `erasableSyntaxOnly` is on, so an enum is a `const` object plus a union type — `TpsStatsSetting` in `src/config.ts` is the shape to copy.
- No runtime dependencies. The package has only peer dependencies; keep it that way.
- `!` non-null assertions and nested ternaries are allowed (Biome and pi-lens both turn those rules off). So are the optional-property spread `...(x ? { x } : {})` and five-parameter signatures such as `prism()`'s injection seam; and `unknown` plus `typeof` is how `loadConfig`, the attention persistence and the session readers decode what they are handed — `.pi-lens.json` turns those pi-lens rules off (the decoding ones only for those modules), along with `large-class`, which flags every class that has a method. Do not refactor any of these away to satisfy a linter.
- Side effects go through injection: `prism(pi, timers = SYSTEM_TIMERS, git = SYSTEM_GIT)` in `index.ts` — the real implementation is the default, tests pass fakes through `test/support/harness.ts`. A new one follows that shape.
- Everything outside `src/tps/` imports it only through `src/tps/index.ts`; inside, it leans on the shared `theme.ts` and `text.ts` helpers.
- Comments explain *why* — the pi quirk, the bug a line prevents, the invariant a cache keys on — in full sentences, never what the code does. `index.ts` is the model.

## Tests

- `node:test` and `node:assert/strict`, run by `npm test`. Not Vitest, not Jest. Fake clocks are `t.mock.timers`.
- A test name is a sentence stating the contract, prefixed by its category (`wiring:`, `pack:`, `version:`). See `test/entry.test.ts`.
- Entry wiring is tested through `harness()` in `test/support/harness.ts`; SGR output is asserted with `test/support/cells.ts` and `test/support/theme.ts`, never by eye.

## Changes that touch more than one place

- **A new setting**: `RANGES`, `DEFAULTS` and `loadConfig` in `src/config.ts` → the Configure table in `README.md` → the same table in `README_zh.md` → a line under `[Unreleased]` in `CHANGELOG.md` → `test/config.test.ts`. Only the first is compiler-checked.
- **Any `README.md` change**: make it in `README_zh.md` too. Nothing tests that the two agree.
- **A new file that must ship**: add it to `files` in `package.json`. `.ts` files under `src/` are enumerated by `test/pack.test.ts`; anything else is not.
- **New session state in `index.ts`**: decide whether it survives `/prism reload` (the tps history and a measurement in flight do); if it should not, `reset()` is where it goes.
- **Anything a user can see**: a line under `[Unreleased]` in `CHANGELOG.md`.

## Commits, branches, releases

- `feat:` `fix:` `docs:` `test:` `refactor:` `ci:` `style:` `chore:` then a present-tense sentence as the subject; long is fine. No body unless the cause is not obvious from the subject — then `Cause` / `Fix` / `Tests` paragraphs (`git show 47714ad`).
- Everything committed is English: comments, commits, changelog, both READMEs.
- Design docs for past work live in `docs/superpowers/specs/` — local only (`docs/` is gitignored), in Chinese. When present, read the newest before changing observable behavior.
- During 0.x, changes land on `main` directly — no branch, no PR. Only a large new feature gets its own branch.
- Releasing means `.agents/skills/release/SKILL.md`: present what the release contains and why, wait for the user's yes on that version, then tag and publish. Never tag or create a GitHub Release outside it.
