# Changelog

## [Unreleased]

### Added

- The `/cael:status-bar` command with subcommands `on | off | reload | migrate`, argument completion for them, and the info card when it is called with no argument.
- Settings under `cael.statusBar.*`, declared in one table with both threshold pairs (`context.warn ≤ context.danger`, `cache.ok ≤ cache.good`) as constraints. The old `piPrism.*` keys are still read wherever the new key is unset, and `/cael:status-bar migrate` copies them per file — the user file always, the project file only when the project is trusted — keeping the old keys.
- A startup notice while a legacy `piPrism.*` value is still in effect, pointing at `/cael:status-bar migrate`. It stays silent when a Cael panel answers on the bus, because the panel sends its own notice pointing at `/cael` then.

### Changed

- Both READMEs describe the status bar alone, with a generated settings table and the old `piPrism.*` keys beside it, and `schemas/settings.schema.json` wraps pi's own settings schema with this package's keys.

- `/cael:status-bar on` and `off` write `cael.statusBar.enabled` to the user settings file and apply at once; they used to flip a session-only flag that a restart forgot. When a trusted project file keeps the effective value against what was just saved, the notice names that file.

### Removed

- Prompt enhance, compact tool rows and attention alerts: they moved to Cael (the panel and its components), so this package is the status bar only.
- `/prism enhance`, `/prism attention` and the `Alt+E` shortcut went with them; `/prism` itself is replaced by `/cael:status-bar` (see Added).

### Fixed

- The tps stall guard tracks each heartbeat timer separately, so a late 1 s tick can no longer mask a blocked 200 ms tick and let a compressed sample into the history.
- Compact tool rows flatten and strip ANSI/control characters from tool arguments and error notes, and a narrow row no longer loses its sticky right-aligned segment.
- The `/prism` card renders nothing below two columns instead of overflowing, and tier swatches derive their sample speeds from the tier table.
- A filesystem root as the working directory shows `/` in row 1 and the tab title instead of an empty segment.
- Synthesized chime cache directories under the system temp directory are created and validated component by component (owner-only, rejecting symlinks); an unsafe cache falls back to the terminal bell.

## [0.7.0] - 2026-12-14

### Added

- Compact tool rows (`src/display/`): pi's eight built-in tools each render as one line in the transcript with what they did and how long they took, and expand to pi's own rendering behind a left rail; every other tool is left exactly as pi draws it. `piPrism.display.tools` (`"compact"` / `"off"`) turns it on or off, and adds a `display` row to the `/prism` card.
- `piPrism.display.thinking`: while the model streams thinking, the editor frame's working status reads `Thinking… Ns`.
- Row 2 lists the subagents and workflows running in the background (` 2 agents ·  1 workflow`), and the session token total includes what they spend (pi-subagents ≥ 0.22.1).

### Fixed

- A message whose first delta lands right after pi's event loop resumes from a stall is no longer a tps sample, so a subagent starting in-process no longer reads as thousands of tokens per second.

## [0.6.0] - 2026-12-13

### Added

- Prompt enhancement (`src/enhance/`): `Alt+E` rewrites the editor draft in place — the request's status laid into the editor's top border like pi's own working status (in the bottom border while the agent is working) — pi's editor is replaced by a thin `CustomEditor` subclass while enhancement is on, and under another extension's editor the status is a rule under the editor instead — cancel with a second `Alt+E`, and a guarded write-back that never overwrites a draft (or session) that changed while the request ran; pi's undo restores the original draft.
- `piPrism.enhance` settings (`enabled`, `model`, `thinking`, `context.enabled` / `context.turns` / `context.maxChars`, `systemPrompt`, `promptFile` — enabled with the recent-conversation context on by default, independent of `piPrism.enabled`) and an `enhance` row in the `/prism` card.
- `/prism enhance [status]` — run the same rewrite as `Alt+E`, or show the enhancement settings in one line.

### Fixed

- An enhancement is no longer refused with `Prompt not applied (draft changed)` when only the branch tip moved mid-request (the agent settling, a compaction, `/tree` navigation): only a changed draft or session drops the write-back now.
- The 60 s enhancement timeout settles the request itself — aborting it, clearing the progress line and reporting `Prompt enhancement timed out` even when the provider's reply never arrives after the abort — instead of leaving a frozen line.
- A rejected model call names its message (`Prompt enhancement failed (<message>)`, cleaned and capped) instead of a bare `(error)`; a message-less rejection keeps the fallback.
- A whitespace-only `piPrism.enhance.model` is normalized at config load so model resolution, `/prism enhance status` and the `/prism` card all treat it as unset (`current`), without the not-found warning.
- Persisted `/prism attention` changes now survive `/new` and `/resume` (`session_start`) within the same pi process while still honoring project `.pi/settings.json` overrides.
- `EnhanceEditor` is no longer reconstructed on `/prism on`, `/prism off`, `/prism reload` or repeated `session_start` (preserving undo history and cursor position), is released back to pi when `piPrism.enhance.enabled` is turned off, and dynamically falls back to the below-editor rule when another extension replaces the editor after session start.

## [0.5.0] - 2026-12-12

### Added

- Cross-platform attention alerts (`src/attention/`): pure-TypeScript synthesized chimes (`done`, `error`, `question` via `rpiv:ask-user:prompt`) cached in `os.tmpdir()` and terminal tab-title status dots (green for done, red for error) on `agent_settled`, suppressed during active background subagents/workflows, with native playback across Windows (`MediaPlayer`), macOS (`afplay`), and Linux/WSL (`paplay` → `pw-play` → BEL).
- `piPrism.attention` settings (`enabled`, `sound`, `volume`, `title` — enabled by default, independent of `piPrism.enabled`) and an `attn` summary row in the `/prism` info card.
- `/prism attention` subcommands (`on`, `off`, `sound on|off`, `title on|off`, `volume [0-100]`, `done`, `error`, `question`, `clear`, `status`) that persist settings atomically to global `settings.json`.

### Changed

- The tps block at row 1's right edge no longer closes with a powerline cap: it ends on its padding, flush with the terminal's right edge.

## [0.4.0] - 2026-12-03

### Added

- The tps segment is a block tinted by the speed tier of the latest completed message (plain under `style: "plain"` or `ascii` icons).
- `piPrism.tps.stats` (`both` / `mu` / `p95` / `none`).
- `piPrism.tps.sparkline` accepts `0` (no bars).
- `src/tps/` — the sampler, the tier painters and `tpsMeter` behind one facade, for reuse outside the footer.
- README: screenshots, badges, a language switch and the git install instructions for the GitHub release; `assets/` is packed so the images render on npm too.

### Changed

- `git` calls are killed after 30 s, so a wedged `git` can no longer pin the working-tree reader busy for the rest of the session.
- When `git ls-files --others` fails, the untracked count is unknown (`null`, left out) rather than zero.
- `gitReader.clear()` bumps the generation like `stop()`: a read in flight when the footer finds itself outside a repository lands nowhere.
- While a reply streams the sparkline stays and only its last cell is live (the horizontal gauge is gone).
- The number next to the sparkline is the latest message's tps instead of a 60 s rolling average.
- `/prism reload` keeps the tps history and the measurement in flight.
- The tps meter sits at the right edge of row 1 — the identity blocks stay left and the gap between them takes the rest of the width — and row 3 no longer carries it. On narrow terminals the meter shortens first and its last form outlives the context bar.

### Removed

- `piPrism.tps.gauge`.

### Fixed

- `/prism reload` while a message is streaming keeps the spinner turning and the message still lands its tps sample (the sampler is left alone, so the history and the measurement in flight both survive).
- A message that ends aborted (Esc) or in error is no longer recorded as a speed sample: its tokens were a `chars / 4` guess, not the provider's count.
- A run that ended leaves no running tool in row 2, whatever the event order.
- Inverted threshold pairs (`context.warn` above `danger`, `cache.good` below `ok`) fall back to the default pair with a warning instead of silently disabling the middle colour band.
- `bar()` with a zero-width bar no longer throws (latent).
- The `/prism` card honours the overlay width pi hands it, so a terminal narrower than 46 columns keeps its right border instead of losing it.
- A directory whose files are all ignored — a tool's scratch directory with its own `.gitignore`, a `build/` of `*.log` — no longer counts as an untracked entry: `git ls-files` now runs with `--no-empty-directory`, so the count matches `git status`, which leaves such a directory out where `--directory` alone lists it.

### Internal

- `rainbow()` takes a `color` painter instead of a `Brush`, removing the type-level cycle between `theme.ts` and `thinking.ts`.
- The test harness carries the agent's abort `signal` and records `ctx.ui.custom` calls; new wiring tests cover `/prism reload` mid-stream, aborted/errored messages, Esc-cut tools, `session_shutdown`, the bare `/prism` card, and a read in flight across `/prism off → on`.

## [0.3.0] - 2026-12-02

### Added

- The git branch shows its working-tree status while the tree is dirty: `main (+8 -8·?1)` — lines added in `success` green and lines deleted in `error` red against HEAD (staged and unstaged together), untracked entries in `warning` yellow, punctuation dim. Zero and unknown counts are left out, so a clean tree shows the bare branch and a repository without commits shows untracked entries only.
- The status is read in the background (`git diff --numstat HEAD`, falling back to the empty tree on an unborn HEAD; `git ls-files --others --exclude-standard --directory -- :/`, so a `cwd` inside the repository still covers the whole tree) and refreshed when the footer installs, after every tool call and run, on a branch switch, and every 5 s while idle. Under a narrow width the status goes before the branch name does.

### Changed

- Two cells between the model icon and the model name; the other icons keep one.

### Internal

- The working-tree read is a small state machine of its own (`gitReader`): one read in flight, requests during a read coalesced into one follow-up, a read that lands after the footer is disposed dropped by generation.
- The event-wiring harness scripts git (`GitRunner` is injectable) and pi's branch watcher; the status parser and reader are unit-tested against `git`'s real output shapes.

## [0.2.0] - 2026-12-02

### Added

- Row 1 as blocks joined by powerline separators (`piPrism.style: "blocks"`, the default), tinted from the theme except the model block, which sits on a fixed slate (`#283447`; `#d0d8e5` under light themes) and anchors the row. Rows 2 and 3 start one cell in, so every icon lines up with the model's. `"plain"` keeps text-only rows flush left; `ascii` icons are always plain.
- The model's highest supported thinking level is drawn as a bold rainbow. `xhigh` and `max` count only when the model maps them, like pi's own level picker.
- A git branch icon.
- CI: type-check and tests on Node 22 and 24.

### Changed

- Model icon `nf-oct-cpu` replaces `fa-venus` (a wrong code point); the session-tokens icon `nf-md-sigma` replaces `md-format_text`.
- Row 2 always lists running tools; only finished groups fold into `+N`.
- The `/prism` card shows the row style and says "any key to close".

### Fixed

- Models without reasoning no longer show `(off)`.
- The context bar shows one filled cell for any non-zero usage.
- Zero-width segments no longer leave stray separators.
- A failing host read degrades the footer to one line instead of throwing on every frame.
- Tool and model names are stripped of bidi overrides and zero-width characters.
- `/prism` card lines truncate instead of breaking the frame.

### Internal

- Icons are written as named code points with a range test, so they are reviewable on GitHub.
- The test theme mirrors pi's (`fg()` closes with SGR 39), and an integration test renders row 1 under pi's real themes.
- The event wiring is under test: timers are injectable and a fake `ExtensionAPI` drives a run end to end.
- Drop priorities live in one table; every setting is covered by a validation test; the version is checked against `package.json`.
- `package.json` now lists the published files; p95 is cached between renders.

## [0.1.0] - 2026-12-01

- Initial release: three-row footer (identity / tools / runtime), ten-tier tps meter with live gauge and sparkline, `/prism` info card, scalar settings under `piPrism`.
