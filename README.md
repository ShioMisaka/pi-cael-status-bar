# pi-cael-status-bar

A three-row status bar for the [pi](https://pi.dev) coding agent: identity, this run's tools, and runtime stats — with a self-measured **tokens-per-second meter colored across ten speed tiers**. It is the status bar half of [Cael](https://github.com/ShioMisaka/pi-cael) and works on its own.

[![CI](https://github.com/ShioMisaka/pi-cael-status-bar/actions/workflows/ci.yml/badge.svg)](https://github.com/ShioMisaka/pi-cael-status-bar/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/ShioMisaka/pi-cael-status-bar)](https://github.com/ShioMisaka/pi-cael-status-bar/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-3ecf8e.svg)](LICENSE)
[![Node ≥ 22.19](https://img.shields.io/badge/node-%E2%89%A5%2022.19-38bdf8.svg)](package.json)
[![pi ≥ 1.10](https://img.shields.io/badge/pi-%E2%89%A5%201.10-2dd4bf.svg)](https://pi.dev)
[![简体中文](https://img.shields.io/badge/README-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-9b8cff.svg)](README_zh.md)

![pi-cael-status-bar in a dark terminal while a reply streams: row 1 carries GLM-5.4 (max) in rainbow, the context bar at 4.5%, the directory and branch, and the tps meter at the right edge; row 2 lists this run's tool calls; row 3 the runtime stats](assets/status-bar-dark.png)

Dark theme, blocks style, mid-run.

## Features

- **Three rows, nothing wraps** — identity, this run's tools, runtime stats. On a narrow terminal each row drops its least important segments first.
- **Ten-tier tps meter** — the latest message's tokens/s, live while it streams, with a sparkline and session-wide μ / p95; the block's tint follows the speed tier, from Slow red to the Ultra gradient.
- **Blocks tinted from the theme** — row 1 is drawn as powerline blocks whose tints come from the theme, so they follow light and dark themes; `"style": "plain"` for text only.
- **Working-tree status next to the branch** — `(+8 -8·?1)`, read in the background so edits made outside pi show up too.
- **Tools at a glance** — this run's calls grouped by name and outcome (`✓` / `✗` / `◐` with elapsed); running tools are always listed.
- **Rainbow thinking level** — the model's highest level, drawn as a bold rainbow.
- **`/cael:status-bar`** — a card with the config, the speed tiers in their real colors and the latest message's numbers; `on` / `off` / `reload` / `attention ...` / `enhance [status]`.
- **No Nerd Font needed** — `"icons": "ascii"`.

## Install

```bash
pi install git:github.com/ShioMisaka/pi-cael-status-bar
```

To try it for one session without saving it: `pi -e git:github.com/ShioMisaka/pi-cael-status-bar`.

The source follows the default branch, so `pi update --extensions` picks up new commits; to pin a release, add its tag: `pi install git:github.com/ShioMisaka/pi-cael-status-bar@v0.4.0`.

Requires pi ≥ 1.10 (verified on 1.10.0) on Node ≥ 22.19.0, `git` on `PATH` (to install, and for the branch and working-tree segments), and a [Nerd Font](https://www.nerdfonts.com/) **v3** for the default icons (or set `"icons": "ascii"`). Do not enable another footer extension at the same time (pi-statusline, pi-footer, …) — the last one to call `setFooter` wins.

## What it shows

| Row | Contents |
| --- | --- |
| 1 Identity | model, thinking level (a bold rainbow on the model's highest level, otherwise the theme color; hidden on models without reasoning), context bar + % (accent → warning → error at `warn` / `danger`), working directory, git branch and — while the tree is dirty — its status `(+8 -8·?1)`: lines added in green and lines deleted in red against HEAD (staged and unstaged together), untracked entries in yellow; zero and unknown counts are left out; and the tps meter, anchored at the row's right edge |
| 2 Tools | this run's tool calls grouped by name and outcome (`✓` / `✗` / `◐` with elapsed); finished groups fold into `+N` beyond `maxGroups`, running tools are always listed; a tool cut short by Esc is not counted as a failure; while subagents or workflows run in the background, their count (` 2 agents ·  1 workflow`) |
| 3 Runtime | run status and elapsed, last-turn cache hit rate, LLM turns, session duration, session tool calls, session tokens, including what subagents spend (pi-subagents ≥ 0.22.1) |

Row 1 is drawn as blocks joined by powerline separators. The context, directory and branch blocks are tinted with the color of what they show — the tints come from the theme, so they follow light and dark themes and change with the context threshold — while the model block sits on a fixed slate (`#283447`; `#d0d8e5` under light themes) so it anchors the row. Rows 2 and 3 start one cell in, so every row's icon lines up with the model's. Set `"style": "plain"` for text only — the segments flush left, the tps meter still flush right.

The working-tree status is read in the background — `git diff --numstat HEAD` and `git ls-files --others`, never on the render path — when the footer installs, after every tool call and run, on a branch switch, and every 5 s while idle, so edits made outside pi show up too. An untracked directory counts as one entry, like `git status`; a repository without commits shows untracked entries only. A `git` call that fails or is killed (after 30 s) reads as unknown — that count is left out, never shown as zero. Submodule pointer changes are not line changes and are not shown.

On narrow terminals each row drops its least important segments first — the status goes before the branch name does — and nothing ever wraps. On row 1 the tps meter shortens first — its statistics, then its sparkline — and the context bar gives way before the meter's last form does; the model block is the only thing that outlasts it.

## Icons

| Element | Nerd Font | ASCII |
| --- | --- | --- |
| Model | `nf-oct-cpu` | — |
| Context | `nf-md-database` | `ctx` |
| Directory | `nf-md-folder` | — |
| Git branch | `nf-dev-git_branch` | `git:` |
| Run status | `nf-md-pulse` | — |
| Session duration | `nf-md-clock` | `up` |
| Tools (this run / session) | `nf-md-tools` | `tools` |
| Session tokens | `nf-md-sigma` | `tok` |
| Tool row: read / grep / find / ls | `nf-fa-file_text` / `nf-fa-search` / `nf-fa-folder_open_o` / `nf-fa-folder_o` | — |
| Tool row: edit / write | `nf-fa-pencil_square_o` / `nf-fa-floppy_o` | — |
| Tool row: bash / powershell | `nf-cod-terminal` / `nf-fa-chevron_right` | — |
| Background subagents | `nf-fa-users` | — |
| Block separator | `nf-pl-left_hard_divider` | blocks are off |
| Block cap | `nf-pl-right_hard_divider` | blocks are off |

## Speed tiers

| tps | Tier | Color (dark / light) |
| --- | --- | --- |
| 0–39 | Slow | `#ff6b57` / `#d8482f` |
| 40–69 | Moderate | `#f5b944` / `#b6791a` |
| 70–149 | Smooth | `#3ecf8e` / `#0f9d6c` |
| 150–199 | Brisk | `#2dd4bf` / `#087d74` |
| 200–299 | Fast | `#38bdf8` / `#0875a8` |
| 300–499 | Rapid | `#6d9fff` / `#405fd0` |
| 500–799 | Very fast | `#9b8cff` / `#6249c6` |
| 800–999 | Extreme | `#bb86fc` / `#8042bd` |
| 1000–1999 | Hyper | `#d88cff` / `#9638a8` |
| ≥ 2000 | Ultra | gradient `#60a5fa → #a78bfa → #c084fc` / `#3156cb → #6746d2 → #9139bf`, with `✦` (gradient in truecolor only; the middle stop as a solid color otherwise) |

The variant follows the theme's appearance, so colors stay readable on light backgrounds.

## Configure

Settings live under `cael.statusBar` in `~/.pi/agent/settings.json`, or in a project's `.pi/settings.json` once the project is trusted (the project's value wins). Every key is optional; an invalid value falls back to the default and is reported in one warning. Two pairs must stay in order — `context.warn` not above `context.danger`, `cache.ok` not above `cache.good` — and an out-of-order pair falls back to both defaults.

The table is generated from the plugin's own declaration table; the same table drives the settings panel of [Cael](https://github.com/ShioMisaka/pi-cael), which edits these settings when both are installed.

<!-- settings:en:start -->
### Status bar

| Key | Default | Values | Old key | Meaning |
| --- | --- | --- | --- | --- |
| `cael.statusBar.enabled` | on |  | `piPrism.enabled` | The master switch: off hands the footer straight back to pi. |
| `cael.statusBar.icons` | nerd | nerd · ascii | `piPrism.icons` | Nerd Font glyphs or plain ASCII across the bar. |
| `cael.statusBar.style` | blocks | blocks · plain | `piPrism.style` | Tinted blocks or plain text; ascii icons always render plain. |
| `cael.statusBar.context.warn` | 50 | 0–100 | `piPrism.context.warn` | Percent where the context bar takes the warning color; at most context.danger. |
| `cael.statusBar.context.danger` | 80 | 0–100 | `piPrism.context.danger` | Percent where the context bar takes the danger color. |
| `cael.statusBar.context.barWidth` | 10 | 3–20 | `piPrism.context.barWidth` | Cells the context bar takes on row 1. |
| `cael.statusBar.cache.good` | 80 | 0–100 | `piPrism.cache.good` | Percent where the cache rate is drawn as good; at least cache.ok. |
| `cael.statusBar.cache.ok` | 50 | 0–100 | `piPrism.cache.ok` | Percent where the cache rate is still drawn as ok. |
| `cael.statusBar.tools.maxGroups` | 4 | 1–10 | `piPrism.tools.maxGroups` | Tool groups row 2 lists before it folds into a count. |
| `cael.statusBar.tps.enabled` | on |  | `piPrism.tps.enabled` | The tokens-per-second meter on row 1. |
| `cael.statusBar.tps.sparkline` | 12 | 0–24 | `piPrism.tps.sparkline` | Samples the tps sparkline keeps; 0 hides it. |
| `cael.statusBar.tps.stats` | both | both · mu · p95 · none | `piPrism.tps.stats` | Which tps statistics the meter labels: mean, p95, both or none. |
<!-- settings:en:end -->

The `piPrism.*` keys the 0.7.x releases read are still honoured: a new key wins over its old one in the same file, and an old key still counts when the new one is absent. `/cael:status-bar migrate` copies the old keys to their new places in the user file (and in a trusted project's file) and leaves the old keys in place; until you do, a notice at startup reminds you.

## Commands

- `/cael:status-bar` — settings summary, the speed tiers in their real colors, and the latest message's tps / μ / p95 (any key closes)
- `/cael:status-bar on` / `off` — show / restore pi's footer; written to the user's `cael.statusBar.enabled` and applied at once. `on` under a Project value that keeps the bar off names that file.
- `/cael:status-bar reload` — re-read the settings (the tps history, a measurement in flight, and active subagent tracking are kept)
- `/cael:status-bar migrate` — copy the old `piPrism.*` keys to their `cael.statusBar.*` places, file by file, and report how many moved

The subcommands complete as you type. The command is always registered — a user with only this package has no panel to switch the bar back on with.

## What moved to Cael

Prompt enhance (`Alt+E`, `/enhance`), compact tool rows and attention alerts are no longer in this package: they are entries of [Cael](https://github.com/ShioMisaka/pi-cael), which also brings the `/cael` settings panel. Install Cael to get them back; the status bar needs neither.

| Before (0.7.x) | Now |
| --- | --- |
| `/prism` | `/cael:status-bar` |
| `/prism on`, `/prism off` | `/cael:status-bar on`, `off` — now saved, not just for the session |
| `/prism reload` | `/cael:status-bar reload` |
| `/prism attention …` | the `attention` page of Cael's `/cael` |
| `/prism enhance …` | `Alt+E`, `/enhance`, or the `enhance` page of `/cael` |
| `piPrism.display.*`, `piPrism.attention.*`, `piPrism.enhance.*` | `cael.display.*`, `cael.attention.*`, `cael.enhance.*` — read by Cael |

## Upgrading from `pi-prism-status-bar` 0.7.x

```bash
pi install git:github.com/ShioMisaka/pi-cael-status-bar
pi remove git:github.com/ShioMisaka/pi-prism-status-bar
```

The old address keeps working until the repository is renamed; Cael's panel offers `Switch address` on the status bar's page, which runs the two commands above. Your `piPrism.*` settings stay valid; `/cael:status-bar migrate` moves the status bar's own keys, and `/cael` offers to move the rest.

## JSON Schema

`schemas/settings.schema.json` is pi's own settings schema with this package's keys added. Associate it with `~/.pi/agent/settings.json` and `.pi/settings.json` in your editor for completion and validation; unknown keys stay allowed, as the runtime allows them.

## Update and uninstall

```bash
pi update --extensions   # reconcile to the ref: main, or the tag you pinned
pi remove git:github.com/ShioMisaka/pi-cael-status-bar
```

After an update pi lists the changelog entries newer than the version you last saw under "Extension Updates".

## Troubleshooting

- **Icons show as boxes** — the terminal font lacks the glyphs. Install a Nerd Font v3 and select it, or set `"icons": "ascii"`.
- **The footer is missing, or another status bar wins** — another footer extension also calls `setFooter`; the last one wins. `pi list` shows the packages, `pi remove <source>` drops one, `/cael:status-bar on` brings this one back for the current session.
- **No branch or working-tree status** — the directory is not inside a git repository, `git` is not on `PATH`, or the call failed; unknown counts are left out rather than shown as zero.
- **`-- tps`** — the session's first delta has not arrived yet. If the whole meter is missing, `tps.enabled` is `false`.
- **Settings changes do not apply** — run `/cael:status-bar reload` or restart pi; invalid values fall back to the default with a single warning notification.
- **Σ leaves out what subagents spent** — pi-subagents is older than 0.22.1, or the session was resumed: the live count starts with this process.

## How tps is measured

Per assistant message, from the **first streamed delta** (so time-to-first-token does not count), text, thinking and tool-call deltas are counted as `chars / 4` tokens while streaming, and the provider's `usage.output` replaces the estimate when the message ends. Messages shorter than 0.1 s are not sampled. A message whose first delta lands right after pi's event loop resumes from a stall — a long blocking pause, seen from the footer's own timers arriving late — is not a sample either: its timestamps say nothing about the model, and the number falls back to the previous one. A message that ends aborted (Esc) or in error is not sampled either — its token count would be a `chars / 4` guess, not the provider's — and the number falls back to the previous completed sample. The number is the latest message's tps, live while it streams and frozen at its final value once it ends; `μ` and `p95` are session-wide.

The tps segment is a block tinted from the theme like the identity blocks', following the speed tier of the latest completed message — the accent color until the session's first message completes, constant while a message streams; text only under `"plain"` or `ascii` icons. It sits at the right edge of row 1, with the identity blocks at the left and the gap between them taking the rest of the width. The block appears when the session's first message starts streaming and stays from then on; until then row 1 has no gap and ends where the identity blocks do. Numbers inside the block are right-aligned to three cells, so the width holds from stream start to end and when a digit carries (only ≥ 1000 tps widens it naturally, plus the rounding corner where 9.95–10 tps prints `10.0`). While streaming the sparkline shows N−1 completed samples plus one live cell against the completed samples' min–max; at `sparkline: 1` there is no history cell and the single bar is `▄` once a delta arrives (a dim `▁` before it).

## Develop

```bash
npm run check   # type-check
npm test        # unit + wiring tests
```

`src/tps/` is the tps module behind the meter, reusable outside the footer: the `Tps` sampler → `view()` → `tpsMeter(view, opts, theme, spin)`; `src/tps/index.ts` is its public API. `TpsMeterOptions`:

- `bars` — how many recent messages the sparkline shows (`0` = no bars)
- `stats` — which of μ / p95 follow the number, in that order
- `head` — the spinner / `⣿` head cell
- `block` — a tier-tinted powerline block (when the theme has the surface color)
- `numWidth` — right-align width for the numbers (`0` = none)

## Contributing

Issues and pull requests are welcome. To work on it:

```bash
npm ci
npm run lint   # Biome, tabs
npm run check  # type-check
npm test
```

Add a line under `Unreleased` in the changelog for anything a user can see. By contributing you agree that your contributions are licensed under the MIT License.

## Changelog

See [CHANGELOG.md](CHANGELOG.md) and the [GitHub releases](https://github.com/ShioMisaka/pi-cael-status-bar/releases).

## Acknowledgements

The tokens-per-second algorithm follows [vskrch/pi-tps-meter](https://github.com/vskrch/pi-tps-meter) (MIT). Built on [pi](https://pi.dev)'s extension API.

## License

MIT © ShioMisaka — see [LICENSE](LICENSE).
