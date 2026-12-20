# pi-cael-status-bar

为 [pi](https://pi.dev) 编码代理打造的三行状态栏：身份、本轮工具、运行时——自带**十档速度配色的 tokens/s 仪表**。它是 [Cael](https://github.com/ShioMisaka/pi-cael) 的状态栏那一半，单独也能用。

[![CI](https://github.com/ShioMisaka/pi-cael-status-bar/actions/workflows/ci.yml/badge.svg)](https://github.com/ShioMisaka/pi-cael-status-bar/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/ShioMisaka/pi-cael-status-bar)](https://github.com/ShioMisaka/pi-cael-status-bar/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-3ecf8e.svg)](LICENSE)
[![Node ≥ 22.19](https://img.shields.io/badge/node-%E2%89%A5%2022.19-38bdf8.svg)](package.json)
[![pi ≥ 1.10](https://img.shields.io/badge/pi-%E2%89%A5%201.10-2dd4bf.svg)](https://pi.dev)
[![English](https://img.shields.io/badge/README-English-9b8cff.svg)](README.md)

![深色终端中的 pi-cael-status-bar，流式输出中：第 1 行是彩虹色的 GLM-5.4 (max)、4.5% 的 context 条、目录与分支，tps 仪表贴在右边缘；第 2 行是本轮的工具调用；第 3 行是运行时统计](assets/status-bar-dark.png)

深色主题、色块样式、运行中。

## 特性

- **三行，永不折行** —— 身份、本轮工具、运行时；窄终端下每行按重要度依次丢弃。
- **十档 tps 仪表** —— 最近一条消息的 tokens/s，流式期间实时跳动，带迷你图与全会话 μ / p95；色块底色随速度档位变化，从低速红到 Ultra 渐变。
- **色块取自主题** —— 第 1 行以 powerline 色块绘制，色调来自主题，自动跟随明暗；`"style": "plain"` 回到纯文本。
- **分支旁的工作区状态** —— `(+8 -8·?1)`，后台读取，在 pi 外面改文件也能看到。
- **工具一目了然** —— 本轮调用按名称与成败分组（`✓` / `✗` / `◐` 带耗时）；运行中的工具始终显示。
- **彩虹 thinking 等级** —— 模型支持的最高档以粗体彩虹绘制。
- **`/cael:status-bar`** —— 配置摘要、真实配色的速度分级表、最近一条消息的数字；`on` / `off` / `reload` / `attention ...` / `enhance [status]`。
- **无需 Nerd Font** —— `"icons": "ascii"`。

## 安装

```bash
pi install git:github.com/ShioMisaka/pi-cael-status-bar
```

只想试一次、不写入设置：`pi -e git:github.com/ShioMisaka/pi-cael-status-bar`。

不带 ref 的源跟随默认分支，`pi update --extensions` 会拉到新提交；想钉住某个版本，加上它的 tag：`pi install git:github.com/ShioMisaka/pi-cael-status-bar@v0.4.0`。

需要 pi ≥ 1.10（已在 1.10.0 验证）、Node ≥ 22.19.0、`git` 在 `PATH` 上（安装需要，分支与工作区状态也需要）；默认图标需要 [Nerd Font](https://www.nerdfonts.com/) **v3**（或设置 `"icons": "ascii"`）。不要与其他 footer 扩展（pi-statusline、pi-footer 等）同时启用——后调用 `setFooter` 的生效。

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
| 工具行：bash / powershell | `nf-cod-terminal` / `nf-fa-chevron_right` | — |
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

设置放在 `~/.pi/agent/settings.json` 的 `cael.statusBar` 下；项目受信任后也可以放在项目的 `.pi/settings.json` 里（项目的值优先）。每个键都可省略；非法值回退默认，并合并成一条警告。两对阈值要保持顺序——`context.warn` 不能高于 `context.danger`，`cache.ok` 不能高于 `cache.good`——顺序颠倒时两者都退回默认值。

下面的表格由插件自己的声明表生成；装了 [Cael](https://github.com/ShioMisaka/pi-cael) 时，同一张表驱动它的设置面板，可以在面板里改这些设置。

<!-- settings:zh:start -->
### 状态栏

| 键 | 默认值 | 取值 | 旧键 | 含义 |
| --- | --- | --- | --- | --- |
| `cael.statusBar.enabled` | 开 |  | `piPrism.enabled` | 总开关：关闭后立即把页脚还给 pi。 |
| `cael.statusBar.icons` | nerd | nerd · ascii | `piPrism.icons` | 状态栏用 Nerd Font 字形还是纯 ASCII。 |
| `cael.statusBar.style` | blocks | blocks · plain | `piPrism.style` | 色块还是纯文本；ascii 图标下始终渲染为纯文本。 |
| `cael.statusBar.context.warn` | 50 | 0–100 | `piPrism.context.warn` | 上下文占比达到这一百分比时进度条变为警告色；不得高于 context.danger。 |
| `cael.statusBar.context.danger` | 80 | 0–100 | `piPrism.context.danger` | 上下文占比达到这一百分比时进度条变为危险色。 |
| `cael.statusBar.context.barWidth` | 10 | 3–20 | `piPrism.context.barWidth` | 上下文进度条在第 1 行占的格数。 |
| `cael.statusBar.cache.good` | 80 | 0–100 | `piPrism.cache.good` | 缓存命中率视为良好的百分比；不得低于 cache.ok。 |
| `cael.statusBar.cache.ok` | 50 | 0–100 | `piPrism.cache.ok` | 缓存命中率视为尚可的百分比。 |
| `cael.statusBar.tools.maxGroups` | 4 | 1–10 | `piPrism.tools.maxGroups` | 第 2 行最多列出的工具组数，超出的折叠为计数。 |
| `cael.statusBar.tps.enabled` | 开 |  | `piPrism.tps.enabled` | 第 1 行右侧的每秒 token 数仪表。 |
| `cael.statusBar.tps.sparkline` | 12 | 0–24 | `piPrism.tps.sparkline` | 每秒 token 数迷你图保留的样本数；0 为隐藏。 |
| `cael.statusBar.tps.stats` | both | both · mu · p95 · none | `piPrism.tps.stats` | 仪表标注哪些统计值：均值、p95、两者或都不标。 |
<!-- settings:zh:end -->

0.7.x 读取的 `piPrism.*` 键仍然有效：同一文件里新键优先，新键不存在时旧键照旧算数。`/cael:status-bar migrate` 把旧键复制到用户文件（以及受信任的项目文件）里的新位置，旧键保留；在此之前，每次启动有一条提醒。

## 命令

- `/cael:status-bar` —— 设置摘要、真实配色的速度分级表、最近一条消息的 tps / μ / p95（任意键关闭）
- `/cael:status-bar on` / `off` —— 显示 / 恢复 pi 自己的 footer；写入用户级的 `cael.statusBar.enabled` 并立即生效。被项目级的值压着开不起来时，`on` 会说明是哪个文件。
- `/cael:status-bar reload` —— 重新读取设置（tps 历史、进行中的测量和对 subagent 的跟踪都保留）
- `/cael:status-bar migrate` —— 把旧的 `piPrism.*` 键复制到 `cael.statusBar.*` 的位置，逐个文件，并报告迁移了几项

子命令随输入补全。这条命令始终注册——只装了这个包的用户没有面板可以重新打开状态栏。

## 哪些搬到了 Cael

提示词增强（`Alt+E`、`/enhance`）、紧凑工具行和完成提醒不再在这个包里：它们是 [Cael](https://github.com/ShioMisaka/pi-cael) 的入口，Cael 还带来 `/cael` 设置面板。想要就装 Cael；状态栏不依赖它。

| 以前（0.7.x） | 现在 |
| --- | --- |
| `/prism` | `/cael:status-bar` |
| `/prism on`、`/prism off` | `/cael:status-bar on`、`off`——现在会保存，不再只对本次会话有效 |
| `/prism reload` | `/cael:status-bar reload` |
| `/prism attention …` | Cael 的 `/cael` 里的 `attention` 页 |
| `/prism enhance …` | `Alt+E`、`/enhance`，或 `/cael` 里的 `enhance` 页 |
| `piPrism.display.*`、`piPrism.attention.*`、`piPrism.enhance.*` | `cael.display.*`、`cael.attention.*`、`cael.enhance.*`——由 Cael 读取 |

## 从 `pi-prism-status-bar` 0.7.x 升级

```bash
pi install git:github.com/ShioMisaka/pi-cael-status-bar
pi remove git:github.com/ShioMisaka/pi-prism-status-bar
```

仓库改名之前旧地址一直可用；Cael 的面板在状态栏那一页提供 `Switch address`，替你依次执行上面两条命令。你的 `piPrism.*` 设置继续有效；`/cael:status-bar migrate` 迁移状态栏自己的键，`/cael` 会提出迁移其余的。

## JSON Schema

`schemas/settings.schema.json` 是 pi 自己的设置 schema 加上这个包的键。在编辑器里把它关联到 `~/.pi/agent/settings.json` 和 `.pi/settings.json`，就有补全和校验；不认识的键仍然允许，运行时本来就允许。

## 更新与卸载

```bash
pi update --extensions   # 对齐到配置的 ref：main，或你钉住的 tag
pi remove git:github.com/ShioMisaka/pi-cael-status-bar
```

更新后 pi 会把 CHANGELOG 里比你上次看到的版本更新的条目列在 "Extension Updates" 下。

## 常见问题

- **图标显示成方块** —— 终端字体缺这些字形。安装 Nerd Font v3 并在终端里选中它，或设置 `"icons": "ascii"`。
- **footer 不见了，或者被别的状态栏顶掉** —— 另一个 footer 扩展也在调 `setFooter`，后调用的生效。`pi list` 查看已装包，`pi remove <source>` 卸掉一个；`/cael:status-bar on` 可在当前会话恢复。
- **没有分支或工作区状态** —— 当前目录不在 git 仓库里、`git` 不在 `PATH` 上，或调用失败；未知的项不显示，不会显示成 0。
- **显示 `-- tps`** —— 会话的首个 delta 还没到。若整个仪表都不见，则是 `tps.enabled` 为 `false`。
- **改了设置不生效** —— 运行 `/cael:status-bar reload` 或重启 pi；非法值回退默认，并合并成一条警告提示。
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

见 [CHANGELOG.md](CHANGELOG.md) 与 [GitHub Releases](https://github.com/ShioMisaka/pi-cael-status-bar/releases)。

## 致谢

tps 算法参考 [vskrch/pi-tps-meter](https://github.com/vskrch/pi-tps-meter)（MIT）。基于 [pi](https://pi.dev) 的扩展 API 构建。

## 许可

MIT © ShioMisaka，见 [LICENSE](LICENSE)。
