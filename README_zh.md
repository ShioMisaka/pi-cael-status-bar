# pi-prism-status-bar

为 [pi](https://pi.dev) 编码代理打造的三行状态栏：身份、本轮工具、运行时——自带**十档速度配色的 tokens/s 仪表**。

[![CI](https://github.com/ShioMisaka/pi-prism-status-bar/actions/workflows/ci.yml/badge.svg)](https://github.com/ShioMisaka/pi-prism-status-bar/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/ShioMisaka/pi-prism-status-bar)](https://github.com/ShioMisaka/pi-prism-status-bar/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-3ecf8e.svg)](LICENSE)
[![Node ≥ 22.19](https://img.shields.io/badge/node-%E2%89%A5%2022.19-38bdf8.svg)](package.json)
[![pi ≥ 1.7](https://img.shields.io/badge/pi-%E2%89%A5%201.7-2dd4bf.svg)](https://pi.dev)
[![English](https://img.shields.io/badge/README-English-9b8cff.svg)](README.md)

![深色终端中的 pi-prism-status-bar，流式输出中：第 1 行是彩虹色的 GLM-5.4 (max)、4.5% 的 context 条、目录与分支，tps 仪表贴在右边缘；第 2 行是本轮的工具调用；第 3 行是运行时统计](assets/status-bar-dark.png)

深色主题、色块样式、运行中。

## 特性

- **三行，永不折行** —— 身份、本轮工具、运行时；窄终端下每行按重要度依次丢弃。
- **十档 tps 仪表** —— 最近一条消息的 tokens/s，流式期间实时跳动，带迷你图与全会话 μ / p95；色块底色随速度档位变化，从低速红到 Ultra 渐变。
- **色块取自主题** —— 第 1 行以 powerline 色块绘制，色调来自主题，自动跟随明暗；`"style": "plain"` 回到纯文本。
- **分支旁的工作区状态** —— `(+8 -8·?1)`，后台读取，在 pi 外面改文件也能看到。
- **工具一目了然** —— 本轮调用按名称与成败分组（`✓` / `✗` / `◐` 带耗时）；运行中的工具始终显示。
- **紧凑工具行** —— pi 的内置工具每个在对话里只占一行，行尾是它做了什么（`212 lines`、`+3 −1`、`14 matches`、`exit 1`）与耗时；ctrl+o 或点击该行可在左侧竖轨后展开 pi 自己的完整渲染。自带显示的工具——subagent 卡片、问卷、MCP 工具——保持原样。
- **彩虹 thinking 等级** —— 模型支持的最高档以粗体彩虹绘制。
- **跨平台完成提醒（Attention）** —— 任务停稳时播放纯代码合成提示音（完成 / 出错 / 提问）并在标签页标题前加圆点（`🟢` / `🔴`），后台 subagent 或 workflow 运行期间自动抑制，零外部依赖、零路径配置。
- **提示词增强** —— `Alt+E` 将编辑器草稿就地改写成更清晰的提示词，可附带最近对话作参考；撤销即可恢复原草稿。
- **`/prism`** —— 配置摘要、真实配色的速度分级表、最近一条消息的数字；`on` / `off` / `reload` / `attention ...` / `enhance [status]`。
- **无需 Nerd Font** —— `"icons": "ascii"`。

## 安装

```bash
pi install git:github.com/ShioMisaka/pi-prism-status-bar
```

只想试一次、不写入设置：`pi -e git:github.com/ShioMisaka/pi-prism-status-bar`。

不带 ref 的源跟随默认分支，`pi update --extensions` 会拉到新提交；想钉住某个版本，加上它的 tag：`pi install git:github.com/ShioMisaka/pi-prism-status-bar@v0.4.0`。

需要 pi ≥ 1.7（已在 1.7.0 验证）、Node ≥ 22.19.0、`git` 在 `PATH` 上（安装需要，分支与工作区状态也需要）；默认图标需要 [Nerd Font](https://www.nerdfonts.com/) **v3**（或设置 `"icons": "ascii"`）。不要与其他 footer 扩展（pi-statusline、pi-footer 等）同时启用——后调用 `setFooter` 的生效。

## 显示内容

| 行 | 内容 |
| --- | --- |
| 1 身份 | 模型、thinking 等级（处于当前模型支持的最高档时为粗体彩虹，否则用主题色；不支持推理的模型不显示）、context 进度条 + 百分比（`warn` / `danger` 阈值变色）、目录、git 分支——工作区有改动时后面跟状态 `(+8 -8·?1)`：相对 HEAD 的新增行数（绿）与删除行数（红），暂存与未暂存合计，未跟踪条目数（黄）；为 0 或未知的项不显示；以及贴右边缘的 tps 仪表 |
| 2 工具 | 本轮工具调用按 (名称, 成败) 分组（`✓` / `✗` / `◐` 带耗时）；已完成的分组超过 `maxGroups` 折叠为 `+N`，运行中的工具始终显示；被 Esc 中断的工具不计为失败；后台 subagent 或 workflow 运行时，显示其数量（` 2 agents ·  1 workflow`） |
| 3 运行时 | 运行状态与耗时、上轮 cache 命中率、LLM 回合数、会话时长、会话工具数、会话 tokens，包括 subagent 消耗的部分（pi-subagents ≥ 0.22.1） |

第 1 行以色块绘制，块之间用 powerline 分隔符连接。context、目录、分支三块按其内容的颜色着色——色调取自主题，因此自动跟随明暗主题，并随 context 阈值变色——模型块则使用固定的石板蓝背景（`#283447`，浅色主题下为 `#d0d8e5`），作为整行的锚点。第 2、3 行随之右移一格，使每行的图标都与模型图标对齐。设置 `"style": "plain"` 可回到纯文本（各段贴左，tps 仪表仍贴右）。

工作区状态在后台读取（`git diff --numstat HEAD` 与 `git ls-files --others`，不占渲染路径）：footer 安装时、每次工具调用和运行结束后、分支切换时，以及空闲时每 5 秒一次——在 pi 外面改文件也能看到。未跟踪目录算一条，与 `git status` 一致；尚无提交的仓库只显示未跟踪条目。`git` 调用失败或被终止（30 秒后）时读作未知——那一项不显示，绝不显示为 0。子模块指针变化不算行变更，不显示。

窄终端下每行按重要度依次丢弃（状态先于分支名），永不折行。第 1 行上 tps 仪表先缩短——先去统计、再去柱图——完整与精简的 context 条都让位之后，仪表的最简形态才消失；比它活得更久的只有模型块。

## 图标

| 元素 | Nerd Font | ASCII |
| --- | --- | --- |
| 模型 | `nf-oct-cpu` | — |
| Context | `nf-md-database` | `ctx` |
| 目录 | `nf-md-folder` | — |
| Git 分支 | `nf-dev-git_branch` | `git:` |
| 运行状态 | `nf-md-pulse` | — |
| 会话时长 | `nf-md-clock` | `up` |
| 工具（本轮 / 会话） | `nf-md-tools` | `tools` |
| 会话 tokens | `nf-md-sigma` | `tok` |
| 工具行：read / grep / find / ls | `nf-fa-file_text` / `nf-fa-search` / `nf-fa-folder_open_o` / `nf-fa-folder_o` | — |
| 工具行：edit / write | `nf-fa-pencil_square_o` / `nf-fa-floppy_o` | — |
| 工具行：bash / powershell | `nf-cod-terminal_bash` / `nf-fa-chevron_right` | — |
| 后台 subagent | `nf-fa-users` | — |
| 色块分隔符 | `nf-pl-left_hard_divider` | 色块关闭 |
| 色块端帽 | `nf-pl-right_hard_divider` | 色块关闭 |

## 速度分级

| tps | 档位 | 颜色（dark / light） |
| --- | --- | --- |
| 0–39 | 低速 Slow | `#ff6b57` / `#d8482f` |
| 40–69 | 一般 Moderate | `#f5b944` / `#b6791a` |
| 70–149 | 流畅 Smooth | `#3ecf8e` / `#0f9d6c` |
| 150–199 | 较快 Brisk | `#2dd4bf` / `#087d74` |
| 200–299 | 快速 Fast | `#38bdf8` / `#0875a8` |
| 300–499 | 高速 Rapid | `#6d9fff` / `#405fd0` |
| 500–799 | 极速 Very fast | `#9b8cff` / `#6249c6` |
| 800–999 | 超高速 Extreme | `#bb86fc` / `#8042bd` |
| 1000–1999 | 极高速 Hyper | `#d88cff` / `#9638a8` |
| ≥ 2000 | Ultra | 渐变 `#60a5fa → #a78bfa → #c084fc` / `#3156cb → #6746d2 → #9139bf`，加 `✦`（渐变仅 truecolor，否则为中间色的纯色） |

配色随主题明暗自动切换变体。

## 配置

配置写在 `~/.pi/agent/settings.json`（或项目级 `.pi/settings.json`）的 `piPrism` 下，所有键可选；非法值回退默认，并合并为一条警告提示；未知键静默忽略。成对阈值顺序颠倒（`context.warn` 高于 `danger`、`cache.good` 低于 `ok`）时回退默认一对，并给出警告。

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

| 键 | 默认 | 范围 | 含义 |
| --- | --- | --- | --- |
| `enabled` | `true` | boolean | `false` 恢复 pi 原生 footer（与 `attention.enabled` 相互独立） |
| `icons` | `"nerd"` | `"nerd"` \| `"ascii"` | `ascii` 无需 Nerd Font |
| `style` | `"blocks"` | `"blocks"` \| `"plain"` | 第 1 行为带 powerline 分隔的色块，或纯文本（`ascii` 图标下始终纯文本） |
| `context.warn` / `context.danger` | 50 / 80 | 0–100 | 进度条变色阈值（%，warn ≤ danger） |
| `context.barWidth` | 10 | 3–20 | 进度条格数 |
| `cache.good` / `cache.ok` | 80 / 50 | 0–100 | 命中率变色阈值（%，ok ≤ good） |
| `tools.maxGroups` | 4 | 1–10 | 折叠为 `+N` 前显示的分组数 |
| `tps.enabled` | `true` | boolean | 关闭测量与 tps 段 |
| `tps.sparkline` | 12 | 0–24 | 迷你图格数（`0` = 不显示柱图） |
| `tps.stats` | `"both"` | `"both"` \| `"mu"` \| `"p95"` \| `"none"` | 数字后跟的全会话统计 |
| `display.tools` | `"compact"` | `"compact"` \| `"off"` | pi 内置工具在对话里显示为单行工具行；`off` 恢复 pi 原生渲染（与 `enabled` 相互独立） |
| `display.thinking` | `true` | boolean | 模型流式输出 thinking 时，输入框的工作状态显示为 `Thinking… Ns`（与 `enabled` 相互独立） |
| `attention.enabled` | `true` | boolean | 完成提醒总开关（与 `enabled` 相互独立） |
| `attention.sound` | `true` | boolean | 是否播放完成 / 出错 / 提问提示音 |
| `attention.volume` | 100 | 0–100 | 提示音音量百分比（`0` = 静音） |
| `attention.title` | `true` | boolean | 是否在终端标签页标题前显示 `🟢`（完成）或 `🔴`（出错） |
| `enhance.enabled` | `true` | boolean | 提示词增强总开关（与 `enabled` 相互独立） |
| `enhance.model` | `""` | string | 专用模型的 `provider/modelId`；留空 = 当前会话模型；未知 id 回退当前模型并给出警告 |
| `enhance.thinking` | `"lowest"` | `lowest` 或 pi 的 thinking 档位 | 请求的推理深度；`lowest` 为模型支持的最低档（可关闭推理的模型为 `off`） |
| `enhance.context.enabled` | `true` | boolean | 是否随请求附带最近对话 |
| `enhance.context.turns` | 3 | 1–10 | 可附带的已完成回合数 |
| `enhance.context.maxChars` | 8000 | 1000–20000 | 草稿 + 历史的总字符预算；历史用草稿剩下的额度 |
| `enhance.systemPrompt` | `""` | string | 替换内置的增强提示词 |
| `enhance.promptFile` | `""` | string | 替换内置提示词的文件路径；可读时优先于 `enhance.systemPrompt` |

## 命令

- `/prism` — 配置摘要、真实配色的速度分级表、最近一条消息的 tps / μ / p95（任意键关闭）
- `/prism on` / `/prism off` — 显示 / 恢复 pi 原生 footer（仅当前会话，不写回设置）
- `/prism reload` — 重新读取设置（测速历史、在途测量与后台 subagent 计数都保留；在途的提示词增强会被取消）
- `/prism attention [status]` — 查看提醒开关、音量、当前圆点与运行中的 subagent 数
- `/prism attention on` / `off` — 开启 / 关闭提醒（持久化写入全局 `settings.json`）
- `/prism attention sound on` / `off` — 开启 / 关闭提示音（持久化）
- `/prism attention title on` / `off` — 开启 / 关闭标签页标题圆点（持久化）
- `/prism attention volume [0-100]` — 查询或设置音量（持久化；大于 0 时试听完成音）
- `/prism attention done` / `error` / `question` — 试听对应提示音（`done` / `error` 同时预览圆点）
- `/prism attention clear` — 清除标题圆点并重置 subagent 计数
- `/prism enhance` — 就地改写编辑器草稿（同 `Alt+E`）
- `/prism enhance status` — 一行显示增强设置

<img src="assets/prism-card.png" alt="/prism 卡片：配置摘要、真实配色的十档速度分级表、最近一条消息的数字（此截图里尚无样本）" width="360">

## 完成提醒（Attention）

在终端模式（TUI）下一轮任务停稳时（非 Esc 打断、且没有后台 subagent / workflow 仍在运行），`pi-prism-status-bar` 会播放合成提示音，并在标签页标题前加上 `🟢`（完成）或 `🔴`（出错）。发送下一条消息或关闭会话时标题自动恢复；会话改名后仍会自动补回有效圆点。当 `@juicesharp/rpiv-ask-user-question` 弹出问卷（`rpiv:ask-user:prompt`）时，插件也会按同一音量播放清脆的提问音。

三个提示音（`question`、`done`、`error`）全部由纯 TypeScript 实时合成并惰性缓存到 `os.tmpdir()`——无需 Python，仓库内不存放二进制音频文件，也不会向插件安装目录写入任何文件。各平台使用原生播放后端并共享同一条立方响度曲线：

- **Windows** —— 系统自带 Windows PowerShell + `PresentationCore` `MediaPlayer`
- **macOS** —— `afplay`
- **Linux / WSL** —— 优先 `paplay`（附带 `--latency-msec=250`，避免短音效在 WSLg 休眠唤醒竞态中被吞），找不到时回退到 `pw-play`，仍不可用则退回终端 BEL（`\x07`）

> **配合 `rpiv-ask-user-question` 使用提示**：由于 `rpiv-ask-user-question` 弹窗时自身也会向终端输出一个 BEL，如果你同时听到了终端默认铃声和插件的提问音，可将终端的 `bellStyle` 设为 `"none"` 或 `"window"`（仅闪烁窗口）——完全不再需要在终端里配置 `bellSound` 绝对路径。

## 提示词增强（Enhance）

按下 `Alt+E`，编辑器草稿会被交给模型改写，结果就地写回编辑器——pi 自带的撤销即可恢复原草稿。快捷键固定（没有对应设置），按的是**不带 Shift** 的字母 `e`——`Alt+Shift+E` 是另一个按键，按了没有反应。请求运行期间，输入框自己的上边线换成 `── ⠋ Enhancing prompt… 1.2s (Alt+E to cancel) ───`，布局和颜色都与 pi 工作时的状态完全一致（边框色跟随思考档位）；agent 同时在工作时，上边线留给 pi 的状态，这条横线改画在输入框的下边线上；再按一次 `Alt+E`，或运行 `/prism enhance`，即可取消（`Prompt enhancement cancelled`）。完成时以通知报告 `Prompt enhanced (1.8s)`，附带对话时为 `Prompt enhanced (1.8s · 2 turns, 2.1k chars)`。状态栏自身的开关不影响这里：`piPrism.enhance.enabled` 与 `piPrism.enabled` 相互独立；增强关闭时按 `Alt+E` 会得到一条警告（`Prompt enhancement is off`）。

不属于增强目标的草稿会被拒绝并保持原样，同时给出警告：空草稿（`Nothing to enhance`）、以 `/` 开头的草稿（`Commands are not enhanced`）、超过 20000 字符的草稿（`Draft is too long to enhance (>20000 chars)`）。请求没有落地也是警告：运行期间草稿或会话发生了变化（`Prompt not applied (draft changed)`）、60 秒内没有收到回复（`Prompt enhancement timed out`）、模型出错或拒绝改写（`Prompt enhancement failed (<reason>)`）。

默认请求发给当前会话模型；`enhance.model` 可以指定专用模型，写作 `provider/modelId`——含 `/` 的 id 没问题（`openrouter/moonshotai/kimi-k2.7-code`），裸模型 id 不接受，未知 id 回退当前模型并给出警告（`Enhance model "<id>" not found; using the current model`）。`enhance.thinking: "lowest"`（默认）取模型支持的最低档——能关闭推理的模型为 `off`（发给 provider 时不带 reasoning 选项），否则是其最低档。

`enhance.context.enabled`（默认开）会把当前分支最近完成的回合随请求附上作参考：只有用户文本与助手最终文本——绝无工具调用、工具结果或 thinking——新回合优先、只取完整回合，且只有在 `enhance.context.maxChars` 减去草稿长度后的额度内装得下才取，所以草稿很长时历史很少甚至没有，草稿本身仍会被增强。这段对话发给模型所在的 provider——`enhance.model` 指定了别的模型时，就是那个 provider。

`enhance.systemPrompt`（内联）或 `enhance.promptFile`（文件路径，绝对路径或相对 pi 工作目录的相对路径；不展开 `~`；文件可读时优先生效）会整体替换内置提示词——附带对话时，保持其只作参考的规则仍会追加在后面。pi 折叠显示的大段粘贴（`[paste #N …]`）在改写后会恢复为展开内容——什么都不丢。`/prism enhance status` 一行显示当前生效的设置：`enhance on · model current (provider/id) · thinking lowest · context on, 3 turns, 8000 chars · Alt+E`。macOS 上需在终端开启 *Option as Meta*，否则该快捷键无法发送——可用 `/prism enhance` 代替。

为了把状态画进输入框的边框，扩展会用一个薄薄的子类替换 pi 的输入框（基类 `CustomEditor` 正是 pi 构建默认输入框所用的那个）：内边距、自动补全、按键处理和撤销仍是 pi 的，而且整个会话用的是同一个输入框，所以改写之后 pi 的撤销依旧能恢复原草稿。替换只在 `piPrism.enhance.enabled` 打开时进行，并且不会接管别的扩展已经替换过的输入框——那种情况下状态改为显示在输入框下方的一条横线。如果某个扩展在本扩展启动之后又替换了输入框，边框就归它管：增强照常工作，只是没有状态行。

## 紧凑工具行

`display.tools` 为 `"compact"` 时，pi 的八个内置工具——read、bash、powershell、edit、write、grep、find 和 ls——每个在对话里只占一行。其余一切保持 pi 原样，包括 shell：自带显示的工具（pi-subagents 的 agent 卡片、问卷、to-do 列表、带渲染器的 MCP 工具）和没有自带显示的工具都保留 pi 的渲染。

```
 ✓  read  src/config.ts:10-40                     212 lines · 30ms
 ⠸  bash  sleep 30                                            3.0s
 ✗  bash  npm run build                              exit 1 · 3.1s
           npm ERR! Failed at the prism@0.6.0 build script.
```

行首的标记在调用流式或运行期间是 tps 仪表同款的盲文动画帧，成功后是 `✓`，失败后是 `✗`。工具名用终端默认颜色加粗，`"icons": "nerd"` 下带 Nerd Font 图标（`ascii` 下没有图标）；后面的路径或命令用灰色淡化，让工具行像是回复下面的附属信息，而不是对话的一部分。路径相对工作目录显示，终端支持时带链接。行尾是工具做了什么：读取或写入的行数、编辑的 `+N −M`、匹配数、结果数或条目数、命令的输出行数，失败时还有退出码和说明出错的第一行；pi 截断过的结果会显示 `⚠ truncated`。窄终端下先丢耗时，再丢指标，最后裁剪参数——该行永不折行。

Ctrl+o，或点击该行，会在左侧竖轨后换成 pi 自己的完整渲染，内容与 pi 展开工具时相同。`/export` 使用同一套渲染器，因此导出会带上单行视图和可展开的完整视图。

三件事需要知道。pi 会在每个工具行上方留一个空行，任何扩展都去不掉。`display.tools` 的修改只作用于之后出现的行；已在屏幕上的行等 pi 下次重绘时跟随变化，比如 `/reload` 之后。另外，注册了工具渲染器的其他扩展会与本扩展叠加——删掉其中一个，别让两者同时跑（比如 `~/.pi/agent/extensions/` 里残留的旧 `compact-display.ts`）。

模型流式输出 thinking 时，输入框的状态——pi 显示自带 `Working` spinner 的位置——会显示 `Thinking… 4.2s`，从首个 thinking 增量起计，直到首个文本或 tool-call 增量为止。`display.thinking: false` 不动 pi 的状态，模型不流式输出 thinking 时同样不动。

## 更新与卸载

```bash
pi update --extensions   # 对齐到配置的 ref：main，或你钉住的 tag
pi remove git:github.com/ShioMisaka/pi-prism-status-bar
```

更新后 pi 会把 CHANGELOG 里比你上次看到的版本更新的条目列在 "Extension Updates" 下。

## 常见问题

- **图标显示成方块** —— 终端字体缺这些字形。安装 Nerd Font v3 并在终端里选中它，或设置 `"icons": "ascii"`。
- **footer 不见了，或者被别的状态栏顶掉** —— 另一个 footer 扩展也在调 `setFooter`，后调用的生效。`pi list` 查看已装包，`pi remove <source>` 卸掉一个；`/prism on` 可在当前会话恢复。
- **没有分支或工作区状态** —— 当前目录不在 git 仓库里、`git` 不在 `PATH` 上，或调用失败；未知的项不显示，不会显示成 0。
- **显示 `-- tps`** —— 会话的首个 delta 还没到。若整个仪表都不见，则是 `tps.enabled` 为 `false`。
- **改了设置不生效** —— 运行 `/prism reload` 或重启 pi；非法值回退默认，并合并成一条警告提示。
- **`Alt+E` 没有反应** —— `e` 带上了 Shift（`Alt+Shift+E` 是另一个按键），或 macOS 终端未开启 *Option as Meta*；两种情况都可用 `/prism enhance`。
- **`Prompt not applied (draft changed)`** —— 请求运行期间草稿或会话发生了变化，回复被丢弃而不是覆盖你的修改；再按一次 `Alt+E` 即可。
- **内置工具行没有变紧凑** —— `display.tools` 为 `"off"`，或另一个扩展的工具渲染器叠加在上面（`pi list` 查看已装包；卸掉另一个）。
- **输入框里没有 `Thinking…`** —— 模型没有流式输出 thinking 增量，或 `display.thinking` 为 `false`。
- **Σ 没算上 subagent 的消耗** —— pi-subagents 低于 0.22.1，或会话是恢复的：实时计数从本进程开始。

## tps 测量方式

按每条 assistant 消息、从**首个 delta 到达**起算（排除首 token 延迟），流式期间 text / thinking / tool-call 增量按 `chars / 4` 估算，消息结束时用 provider 的 `usage.output` 校正；短于 0.1 秒的消息不采样；首条 delta 恰在 pi 的事件循环从一次停滞中恢复后到达的消息同样不采样——长时间的阻塞停顿，从 footer 自己的计时器晚到即可看出——它的时间戳说明不了模型的速度，数字回到上一条的读数；以中止（Esc）或出错收尾的消息同样不采样——其 token 数只是 `chars / 4` 的估算，并非 provider 的真实计数，数字回到上一条完成样本的读数。数字为最近一条消息的 tps，流式中实时跳动，消息结束后定格在它的最终值；`μ` 与 `p95` 为全会话。

tps 段是一个色块，与身份块一样从主题取色调，底色随最近一条完成消息的速度档位变化——会话首条消息完成前为 accent 色调，流式期间保持不变；`"plain"` 或 `ascii` 图标下为纯文本。它贴在第 1 行右边缘，身份块在左，中间的空隙吃掉剩余宽度。色块在会话首条消息开始流式时出现，之后一直在；此前第 1 行没有空隙，结束在身份块末尾。块内数字右对齐 3 格，从流式开始到结束、数字进位时块宽都不变（≥ 1000 tps 才自然变宽；唯一的例外是 9.95–10 tps 四舍五入成 `10.0` 的边界）。流式期间迷你图显示 N−1 条历史 + 1 格实时，高度按已完成样本的 min–max 冻结；`sparkline: 1` 时没有历史格，首个 delta 到达后末格恒为 `▄`（此前为暗色 `▁`）。

## 开发

```bash
npm run check   # 类型检查
npm test        # 单元测试 + 事件接线测试
```

`src/tps/` 是 tps 仪表背后的测速模块，也可在 footer 之外复用：`Tps` 采样 → `view()` → `tpsMeter(view, opts, theme, spin)`；`src/tps/index.ts` 为其公共 API。`TpsMeterOptions` 的五个字段：

- `bars` — 迷你图显示最近多少条消息（`0` = 不显示柱图）
- `stats` — 数字后跟哪些全会话统计（μ / p95），按列出顺序
- `head` — spinner / `⣿` 头格
- `block` — 档位着色的 powerline 色块（主题有底色 token 时）
- `numWidth` — 数字右对齐宽度（`0` = 不对齐）

## 贡献

欢迎提 issue 和 PR。本地开发：

```bash
npm ci
npm run lint   # Biome，tab 缩进
npm run check  # 类型检查
npm test
```

用户可见的改动，请在 CHANGELOG 的 `Unreleased` 下加一行。提交贡献即表示你同意这些贡献以 MIT License 授权。

## 更新日志

见 [CHANGELOG.md](CHANGELOG.md) 与 [GitHub Releases](https://github.com/ShioMisaka/pi-prism-status-bar/releases)。

## 致谢

tps 算法参考 [vskrch/pi-tps-meter](https://github.com/vskrch/pi-tps-meter)（MIT）。基于 [pi](https://pi.dev) 的扩展 API 构建。

## 许可

MIT © ShioMisaka，见 [LICENSE](LICENSE)。
