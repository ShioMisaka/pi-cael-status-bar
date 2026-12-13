# pi-prism-status-bar

A three-row status bar for the [pi](https://pi.dev) coding agent: identity, this run's tools, and runtime stats — with a self-measured **tokens-per-second meter colored across ten speed tiers**.

[![CI](https://github.com/ShioMisaka/pi-prism-status-bar/actions/workflows/ci.yml/badge.svg)](https://github.com/ShioMisaka/pi-prism-status-bar/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/ShioMisaka/pi-prism-status-bar)](https://github.com/ShioMisaka/pi-prism-status-bar/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-3ecf8e.svg)](LICENSE)
[![Node ≥ 22.19](https://img.shields.io/badge/node-%E2%89%A5%2022.19-38bdf8.svg)](package.json)
[![pi ≥ 1.7](https://img.shields.io/badge/pi-%E2%89%A5%201.7-2dd4bf.svg)](https://pi.dev)
[![简体中文](https://img.shields.io/badge/README-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-9b8cff.svg)](README_zh.md)

![pi-prism-status-bar in a dark terminal while a reply streams: row 1 carries GLM-5.4 (max) in rainbow, the context bar at 4.5%, the directory and branch, and the tps meter at the right edge; row 2 lists this run's tool calls; row 3 the runtime stats](assets/status-bar-dark.png)

Dark theme, blocks style, mid-run.

## Features

- **Three rows, nothing wraps** — identity, this run's tools, runtime stats. On a narrow terminal each row drops its least important segments first.
- **Ten-tier tps meter** — the latest message's tokens/s, live while it streams, with a sparkline and session-wide μ / p95; the block's tint follows the speed tier, from Slow red to the Ultra gradient.
- **Blocks tinted from the theme** — row 1 is drawn as powerline blocks whose tints come from the theme, so they follow light and dark themes; `"style": "plain"` for text only.
- **Working-tree status next to the branch** — `(+8 -8·?1)`, read in the background so edits made outside pi show up too.
- **Tools at a glance** — this run's calls grouped by name and outcome (`✓` / `✗` / `◐` with elapsed); running tools are always listed.
- **Compact tool rows** — pi's built-in tools each take one line in the transcript, ending in what they did (`212 lines`, `+3 −1`, `14 matches`, `exit 1`) and how long they took; ctrl+o or a click shows pi's own full rendering behind a rail. Tools that bring their own display — subagent cards, questionnaires, MCP tools — are left exactly as they are.
- **Rainbow thinking level** — the model's highest level, drawn as a bold rainbow.
- **Cross-platform attention alerts** — synthesized chimes (done / error / question) and tab-title dots (`🟢` / `🔴`) when a run settles, suppressed while background subagents or workflows are running, with zero external dependencies or hard-coded paths.
- **Prompt enhancement** — `Alt+E` rewrites the editor draft into a clearer prompt in place, with the recent conversation as optional reference; undo restores the original draft.
- **`/prism`** — a card with the config, the speed tiers in their real colors and the latest message's numbers; `on` / `off` / `reload` / `attention ...` / `enhance [status]`.
- **No Nerd Font needed** — `"icons": "ascii"`.

## Install

```bash
pi install git:github.com/ShioMisaka/pi-prism-status-bar
```

To try it for one session without saving it: `pi -e git:github.com/ShioMisaka/pi-prism-status-bar`.

The source follows the default branch, so `pi update --extensions` picks up new commits; to pin a release, add its tag: `pi install git:github.com/ShioMisaka/pi-prism-status-bar@v0.4.0`.

Requires pi ≥ 1.7 (verified on 1.7.0) on Node ≥ 22.19.0, `git` on `PATH` (to install, and for the branch and working-tree segments), and a [Nerd Font](https://www.nerdfonts.com/) **v3** for the default icons (or set `"icons": "ascii"`). Do not enable another footer extension at the same time (pi-statusline, pi-footer, …) — the last one to call `setFooter` wins.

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
| Tool row: bash / powershell | `nf-cod-terminal_bash` / `nf-fa-chevron_right` | — |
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

Settings live under `piPrism` in `~/.pi/agent/settings.json` (or a project `.pi/settings.json`). Every key is optional; invalid values fall back to the default and are merged into a single warning notification; unknown keys are ignored silently. Two thresholds given out of order (`context.warn` above `danger`, `cache.good` below `ok`) fall back to the default pair with a warning.

```json
{
  "piPrism": {
    "enabled": true,
    "icons": "nerd",
    "style": "blocks",
    "context": { "warn": 50, "danger": 80, "barWidth": 10 },
    "cache": { "good": 80, "ok": 50 },
    "tools": { "maxGroups": 4 },
    "tps": { "enabled": true, "sparkline": 12, "stats": "both" },
    "display": { "tools": "compact", "thinking": true },
    "attention": { "enabled": true, "sound": true, "volume": 100, "title": true },
    "enhance": {
      "enabled": true,
      "model": "",
      "thinking": "lowest",
      "context": { "enabled": true, "turns": 3, "maxChars": 8000 },
      "systemPrompt": "",
      "promptFile": ""
    }
  }
}
```

| Key | Default | Range | Meaning |
| --- | --- | --- | --- |
| `enabled` | `true` | boolean | `false` restores pi's footer (independent of `attention.enabled`) |
| `icons` | `"nerd"` | `"nerd"` \| `"ascii"` | `ascii` needs no Nerd Font |
| `style` | `"blocks"` | `"blocks"` \| `"plain"` | row 1 as tinted blocks with powerline separators, or text only (always plain with `ascii` icons) |
| `context.warn` / `context.danger` | 50 / 80 | 0–100 | context bar color thresholds (%) (warn ≤ danger) |
| `context.barWidth` | 10 | 3–20 | context bar cells |
| `cache.good` / `cache.ok` | 80 / 50 | 0–100 | cache hit color thresholds (%) (ok ≤ good) |
| `tools.maxGroups` | 4 | 1–10 | groups shown before `+N` |
| `tps.enabled` | `true` | boolean | disables measurement and the tps segment |
| `tps.sparkline` | 12 | 0–24 | sparkline bars (`0` = none) |
| `tps.stats` | `"both"` | `"both"` \| `"mu"` \| `"p95"` \| `"none"` | which of μ / p95 follow the number |
| `display.tools` | `"compact"` | `"compact"` \| `"off"` | pi's built-in tools as one-line rows in the transcript; `off` restores pi's own rendering (independent of `enabled`) |
| `display.thinking` | `true` | boolean | the editor frame's working status reads `Thinking… Ns` while the model streams thinking (independent of `enabled`) |
| `attention.enabled` | `true` | boolean | master switch for sounds and tab-title dots (independent of `enabled`) |
| `attention.sound` | `true` | boolean | play synthesized completion, error and question sounds |
| `attention.volume` | 100 | 0–100 | sound volume percentage (`0` = muted) |
| `attention.title` | `true` | boolean | prefix the terminal tab title with `🟢` (done) or `🔴` (error) |
| `enhance.enabled` | `true` | boolean | master switch for prompt enhancement (independent of `enabled`) |
| `enhance.model` | `""` | string | `provider/modelId` of a dedicated model; empty = the current session model; an unknown id falls back to the current model with a warning |
| `enhance.thinking` | `"lowest"` | `lowest` or a pi thinking level | reasoning depth of the request; `lowest` is the model's lowest supported level (`off` when it can turn thinking off) |
| `enhance.context.enabled` | `true` | boolean | attach the recent conversation to the request |
| `enhance.context.turns` | 3 | 1–10 | completed turns that may be attached |
| `enhance.context.maxChars` | 8000 | 1000–20000 | total budget in characters for draft + history; the history gets what the draft leaves |
| `enhance.systemPrompt` | `""` | string | replaces the built-in enhancement prompt |
| `enhance.promptFile` | `""` | string | path to a file that replaces the built-in prompt; wins over `enhance.systemPrompt` |

## Commands

- `/prism` — config summary, the speed tiers in their real colors, and the latest message's tps / μ / p95 (any key closes)
- `/prism on` / `/prism off` — show / restore pi's footer (current session only; not written back to settings)
- `/prism reload` — re-read settings (the tps history, a measurement in flight, and active subagent tracking are kept; an enhancement in flight is cancelled)
- `/prism attention [status]` — show attention state, active dot, volume and tracked subagents
- `/prism attention on` / `off` — toggle attention (persisted to global `settings.json`)
- `/prism attention sound on` / `off` — toggle sound (persisted)
- `/prism attention title on` / `off` — toggle tab-title dots (persisted)
- `/prism attention volume [0-100]` — query or set volume (persisted; previews `done` when > 0)
- `/prism attention done` / `error` / `question` — preview sounds (and dots for `done` / `error`)
- `/prism attention clear` — clear the title dot and reset tracked subagents
- `/prism enhance` — rewrite the editor draft in place (same as `Alt+E`)
- `/prism enhance status` — show the enhancement settings in one line

<img src="assets/prism-card.png" alt="The /prism card: the config summary, the ten speed tiers in their real colors, and the latest message's numbers (no samples yet in this shot)" width="360">

## Attention

When an agent run settles in TUI mode (not aborted with Esc, and with no background subagent or workflow still running), `pi-prism-status-bar` plays a synthesized chime and prefixes the terminal tab title with `🟢` (done) or `🔴` (error). Starting the next prompt or closing the session restores the title; renaming the session re-applies an active dot. When `@juicesharp/rpiv-ask-user-question` opens a prompt (`rpiv:ask-user:prompt`), it plays the crisp question chime at the same volume.

The three tones (`question`, `done`, `error`) are synthesized directly in TypeScript and cached lazily in `os.tmpdir()` — no Python, no binary audio files in the repository, and no writes inside the package directory. Playback uses the native backend per OS with a shared cubic loudness curve:

- **Windows** — built-in Windows PowerShell + `PresentationCore` `MediaPlayer`
- **macOS** — `afplay`
- **Linux / WSL** — `paplay` (with `--latency-msec=250` to prevent short chimes from dropping on WSLg), falling back to `pw-play` if `paplay` is absent, then terminal BEL (`\x07`)

> **Tip for `rpiv-ask-user-question` users:** because `rpiv-ask-user-question` also writes a terminal BEL when opening a questionnaire, set your terminal's `bellStyle` to `"none"` or `"window"` (flash only) if you hear both the terminal bell and the synthesized question chime together — no `bellSound` file path configuration is needed.

## Prompt enhancement

Pressing `Alt+E` sends the editor draft to the model and writes the rewritten prompt back into the editor in place — pi's own undo restores the original draft. The shortcut is fixed (there is no setting for it) and takes the letter `e` **without Shift** — `Alt+Shift+E` is a different key and does nothing. While the request runs, the editor's top border shows `── ⠋ Enhancing prompt… 1.2s (Alt+E to cancel) ───` in place of pi's plain rule, laid out and coloured exactly like pi's own working status (the frame follows the thinking level); when the agent is working at the same time, pi's status keeps the top border and this one takes the editor's bottom border; pressing `Alt+E` again, or running `/prism enhance`, cancels it with a `Prompt enhancement cancelled` notification. Completion is announced as `Prompt enhanced (1.8s)`, or `Prompt enhanced (1.8s · 2 turns, 2.1k chars)` when conversation was attached. The status bar's own switch does not gate this: `piPrism.enhance.enabled` is independent of `piPrism.enabled`, and with enhancement off `Alt+E` answers with a warning (`Prompt enhancement is off`).

Drafts that are not enhancement targets are refused with a warning and left alone: an empty one (`Nothing to enhance`), one that starts with `/` (`Commands are not enhanced`), and one over 20000 characters (`Draft is too long to enhance (>20000 chars)`). A request that does not land is a warning too: the draft or the session changed while it ran (`Prompt not applied (draft changed)`), no reply arrived within 60 s (`Prompt enhancement timed out`), or the model errored or refused (`Prompt enhancement failed (<reason>)`).

By default the request goes to the current session model; `enhance.model` names a dedicated one as `provider/modelId` — ids containing `/` work (`openrouter/moonshotai/kimi-k2.7-code`), a bare model id does not, and an unknown id falls back to the current model with a warning (`Enhance model "<id>" not found; using the current model`). `enhance.thinking: "lowest"` (the default) is the model's lowest supported level — `off` when the model can turn thinking off (sent to the provider as no reasoning option), otherwise its lowest tier.

With `enhance.context.enabled` (default on), the current branch's most recent completed turns travel with the request as reference: user text and the assistant's final text only — never tool calls, results or thinking — newest first, whole turns only, and only while they fit in `enhance.context.maxChars` minus the draft's length, so a long draft brings little or no history and is still enhanced. The conversation goes to the model's provider — a different one when `enhance.model` names it.

`enhance.systemPrompt` (inline) or `enhance.promptFile` (a file path, absolute or relative to pi's working directory; no `~` expansion; the file wins when it can be read) replaces the built-in prompt entirely — when conversation is attached, the rules that keep it reference-only are still appended. A large paste that pi shows collapsed (`[paste #N …]`) comes back expanded after the rewrite — nothing is lost. `/prism enhance status` shows the effective settings in one line: `enhance on · model current (provider/id) · thinking lowest · context on, 3 turns, 8000 chars · Alt+E`. On macOS, enable *Option as Meta* in the terminal or the shortcut cannot be sent — `/prism enhance` is the alternative.

To draw that status inside the editor's frame, the extension replaces pi's editor with a thin subclass of the class pi builds its own editor from (`CustomEditor`): padding, autocomplete, key handling and undo stay pi's, and the editor is the same one for the whole session, so pi's undo still restores the original draft after a rewrite. The replacement happens only while `piPrism.enhance.enabled` is on, and never when another extension has already replaced the editor — then the status is a rule under the editor instead. An extension that replaces the editor after this one has started takes the frame with it: enhancement still works, only without the status line.

## Compact tool display

pi's eight built-in tools — read, bash, powershell, edit, write, grep, find and ls — each take one line in the transcript while `display.tools` is `"compact"`. Everything else is left exactly as pi draws it, shell included: a tool that brings its own display (pi-subagents' agent cards, questionnaires, to-do lists, MCP tools with a renderer) and a tool without one both keep pi's rendering.

```
 ✓  read  src/config.ts:10-40                     212 lines · 30ms
 ⠸  bash  sleep 30                                            3.0s
 ✗  bash  npm run build                              exit 1 · 3.1s
           npm ERR! Failed at the prism@0.6.0 build script.
```

The mark is the tps meter's own braille frame while the call streams or runs, `✓` once it succeeds and `✗` once it fails. The name is bold in the terminal's own colour and carries a Nerd Font icon under `"icons": "nerd"` (`ascii` has none); the path or command after it is dimmed, so a row reads as furniture under the conversation rather than part of it. Paths are shown relative to the working directory and linked when the terminal supports it. At the right edge is what the tool did: lines read or written, `+N −M` for an edit, matches, results or entries, a command's output lines and, when it failed, its exit code with the first line that says what went wrong; a result pi truncated says `⚠ truncated`. On a narrow terminal the duration goes first, then the metrics, then the arguments are cut — the row never wraps.

Ctrl+o, or a click on the row, replaces it with pi's own full rendering behind a left rail, the same content pi shows for an expanded tool. `/export` uses the same renderers, so an export carries the one-liner with the full view to expand.

Three things to know. pi puts a blank line above every tool row, which no extension can remove. A change to `display.tools` applies to rows that appear afterwards; rows already on screen follow the next time pi redraws them, after `/reload` for instance. And another extension that registers a tool renderer stacks with this one — remove it rather than run both (an old `compact-display.ts` in `~/.pi/agent/extensions/`, for example).

While the model streams thinking, the editor frame's status — where pi shows its own `Working` spinner — reads `Thinking… 4.2s`, counting from the first thinking delta until the first text or tool-call delta. `display.thinking: false` leaves pi's status alone, and so does a model that streams no thinking.

## Update and uninstall

```bash
pi update --extensions   # reconcile to the ref: main, or the tag you pinned
pi remove git:github.com/ShioMisaka/pi-prism-status-bar
```

After an update pi lists the changelog entries newer than the version you last saw under "Extension Updates".

## Troubleshooting

- **Icons show as boxes** — the terminal font lacks the glyphs. Install a Nerd Font v3 and select it, or set `"icons": "ascii"`.
- **The footer is missing, or another status bar wins** — another footer extension also calls `setFooter`; the last one wins. `pi list` shows the packages, `pi remove <source>` drops one, `/prism on` brings this one back for the current session.
- **No branch or working-tree status** — the directory is not inside a git repository, `git` is not on `PATH`, or the call failed; unknown counts are left out rather than shown as zero.
- **`-- tps`** — the session's first delta has not arrived yet. If the whole meter is missing, `tps.enabled` is `false`.
- **Settings changes do not apply** — run `/prism reload` or restart pi; invalid values fall back to the default with a single warning notification.
- **`Alt+E` does nothing** — the `e` came with Shift (`Alt+Shift+E` is a different key), or on macOS the terminal has not enabled *Option as Meta*; `/prism enhance` works either way.
- **`Prompt not applied (draft changed)`** — the draft or the session changed while the request ran, so the reply was dropped instead of overwriting your edit; press `Alt+E` again.
- **Built-in tool rows are not compact** — `display.tools` is `"off"`, or another extension's tool renderer is stacked on top (`pi list` shows the packages; remove the other one).
- **No `Thinking…` in the editor frame** — the model streams no thinking deltas, or `display.thinking` is `false`.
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

See [CHANGELOG.md](CHANGELOG.md) and the [GitHub releases](https://github.com/ShioMisaka/pi-prism-status-bar/releases).

## Acknowledgements

The tokens-per-second algorithm follows [vskrch/pi-tps-meter](https://github.com/vskrch/pi-tps-meter) (MIT). Built on [pi](https://pi.dev)'s extension API.

## License

MIT © ShioMisaka — see [LICENSE](LICENSE).
