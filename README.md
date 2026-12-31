# FlowPop · Codex CLI 的 Mermaid 分屏预览

在 macOS 的 iTerm2 里运行 Codex CLI。插件在右侧分屏展示当前会话的 Mermaid 图。生成新图时自动更新同一个分屏，可以点击历史图重新查看。普通回复保留上一次的图。左侧 Codex 原文和宽度提示不变。

![Codex CLI 与 iTerm2 实测，左侧为本地模拟回复，右侧为插件预览](preview.png)

## 一次安装

需要 Node.js 20+、npm、支持本地插件及 SessionStart 和 Stop 钩子的 Codex CLI、默认安装路径的 iTerm2，以及包含 Swift 编译器和 Python 3 的 Xcode 命令行工具。渲染使用 macOS 自带的 WebKit，无需 Chrome。请直接在 iTerm2 中使用，暂不支持 tmux、SSH 远端和其他终端。

在 iTerm2 中运行以下命令，安装或更新到 GitHub 默认分支上的最新代码。

```sh
npx github:yuhan76/FlowPop
```

安装目录为 `~/.local/share/FlowPop`。也可以在下载的 ZIP 解压目录或 Git 仓库里运行 `./install.sh`，这种方式请保留原目录，并把下文中的安装路径替换成该目录。同一台机器只需选择一种安装方式。

安装脚本会编译 Swift 渲染器，将 iTerm2 Python 库及依赖装在插件目录内，在当前 Codex 配置下注册本地插件市场并安装插件。

在 iTerm2 中新开 Codex 会话，输入 `/hooks`，查看并信任 `mermaid-preview@mermaid-local` 的 SessionStart 和 Stop 命令。首次使用时，如果 macOS 询问是否允许控制 iTerm2，需允许自动化操作。可让 Codex 在最终回复中用 Mermaid 代码块画出一个流程图。

安装脚本同时将 `Codex Mermaid Preview.scpt` 放入 iTerm2 的 `Scripts/AutoLaunch` 目录，并在 iTerm2 已运行时立即启动。无需手动配置 Smart Selection 或修改 `~/.zshrc`。首次出现 iTerm2 API 的授权提示时，请核对来源是插件的 `watch.py` 或 `clicks.py`。重新运行安装脚本会替换本插件的监听进程。

## 点击历史图

直接运行 `codex resume <会话ID>`，也可在 Codex 里用 `/resume`。加载完成后，按住 **⌘** 单击 Mermaid 源码中的文字、箭头、缩进或行内空格。Codex 已画成字符图时，也可以点方框边线、框内文字、空白和连线。源码和节点文字折行时会结合相邻行匹配。右侧分屏关闭时会重开，已打开时跳转至对应图表。也可以右键点击可唯一匹配的文字，选择「预览 Mermaid 图」。不需要先发消息。

- 对多张图共用的标题、节点和短行，插件结合附近的源码或同一字符图中的其他节点定位。如果上下文也完全相同，插件会跳过，避免打开错误的图。此时可点有区别的节点。
- 本地监听随 iTerm2 启停，订阅分屏的前台程序名和窗口标题变化。对 Codex 分屏核对该终端的启动命令、会话标题索引和恢复时间，匹配后从对应 JSONL 提取图表。只对已绑定图表的 Codex 分屏处理 ⌘ 单击。插件会在本机读取点击位置上下各至多 160 行，用于匹配当前会话的 Mermaid，不保存这些终端行，不监听键盘输入。监听依赖本地记录、默认标题格式和 iTerm2 Python API。
- 点击规则合并到来源分屏，保留已有规则。规则包含用于匹配的源码片段。点击命令只使用固定的程序路径、会话信息和图表摘要，不执行被点击的文本。
- 如果想在恢复时自动打开分屏，可以继续用 `~/.local/share/FlowPop/codex-mermaid resume <会话ID>`。这个可选启动器会在本次 Codex 标题里加上线程 ID，退出时结束标题监听。

## 普通 Codex 会话里手动查看历史图

部分 Codex CLI 环境在恢复会话后首次发送消息时才会触发 SessionStart。此时插件会读取当前会话已有的助手回复。只打开历史会话时，可直接在 **Codex 输入框** 中执行以下命令，开头的 `!` 不能省略。这条命令不调用模型，也可以在关闭预览后重新打开。

```text
!~/.local/share/FlowPop/history.mjs
```

如果项目移到了其他位置，请改成对应的绝对路径。命令按当前 `CODEX_THREAD_ID` 定位本地 JSONL 文件，不读取其他会话内容。当前会话没有本地记录时无法回看。如果后台保留的 iTerm2 分屏 ID 已失效，手动命令和 SessionStart 可能无法找到分屏，可以使用上面的启动器。

## 使用

- 右侧只显示一张图。自动预览默认展示最新含图回复的第一张图。要查看其他图，在左侧按住 `⌘` 点击对应的字符图或源码。
- 默认完整显示。长图按分屏行列数估算，整图显示会让 20px 标签缩到约 14px 以下，且按宽度能放大时，自动按宽度显示。实际字号受字体、分屏宽度和图表布局影响。`w` 可手动切换这两种模式。放大后上下滚动只会看到当前图。缩放、切图和调整分屏大小时会清空预览分屏的旧画面，左侧 Codex 滚动历史不受影响。
- `q` 关闭预览。下次有图会重新打开。
- 流程图的纯色节点根据底色自动使用深色或浅色文字，覆盖源码指定的字色。预览会加粗文字并对较长的标签换行。
- 分组标题会按文字高度留白。预览会将浅色分组背景调暗，保留彩色边框，方便看清穿过分组的连线。
- 宽流程图会尝试缩短节点行宽、调整留白，横向流程图也会尝试纵向排版。只使用能缩小画布宽度的重排结果，不修改源码。图表语法错误或过大时会在右侧提示。

## 工作方式

插件在恢复或派生会话的 SessionStart 事件，以及最终回复含图的 Stop 事件中，按钩子提供的 transcript_path 读取助手消息。只提取 Mermaid 代码块，跳过用户消息、工具输出和重复的完成事件。插件通过 iTerm2 的 AppleScript 接口定位启动 Codex 的会话。缺少有效的会话 ID 时会跳过，不会改用当前前台窗口。

Stop 钩子优先用启动器标题中的会话 ID 定位。普通 `codex` 的标题通常没有 ID，多个窗口也可能同名。此时插件用系统的 `lsof` 和 iTerm2 的 `it2` 将 Codex 进程对应到分屏，并在本机核对本次回复与终端收到的文字。它只检查这些进程打开的、最近 15 秒内更新的 `$CODEX_HOME/log/tui` 日志，每个最多读取末尾 1 MiB，不保存日志内容。仅在唯一匹配时发送预览。如果终端日志关闭、格式变化、回复过长或多个分屏同时收到相同内容，可能跳过预览。

图表源码在 `PLUGIN_DATA` 下按 iTerm2 会话临时存放，预览进程读取后删除。异常中断可能留下临时文件。预览使用本地 Mermaid、非持久化 WebKit 页面和 iTerm2 内联图片协议。页面禁用外部资源加载，不向在线渲染服务发送图表。

每个预览分屏使用独立的临时文件，避免关闭后仍在运行的旧进程拿走新图。首次打开未缓存的图时，插件并行启动渲染器和创建分屏。恢复会话后，监听脚本优先注册点击规则，在后台预渲染最近 3 张图中尚未缓存的部分。已打开的分屏会复用自己的 WebKit 进程，空闲 30 秒后释放。

`PLUGIN_DATA/index-v1` 的本地索引仅保存含图回复的字节位置、回滚位置和文件校验信息。读取时从原文取出已索引的含图回复，另外扫描新增内容。遇到文件替换、截短或索引不可读，重新建索引。删除索引目录不影响会话原文。

已渲染的 PNG 保存在 `PLUGIN_DATA/png-v1`，仅当前用户可读，最多保留 8 张、合计 32 MiB。启动预览或写入缓存时清理超过 1 小时的图片。关闭分屏不立即删除缓存。如需立即清除，可删除插件数据目录中的 `png-v1` 文件夹。

## 验证

安装依赖后，可以在项目目录运行测试。测试会启动本地 WebKit 渲染器，不会打开分屏。

```sh
node --test test/*.test.mjs
```

也可以直接在 iTerm2 的普通 Shell 中运行下面的命令，用示例验证分屏，无需调用模型。再次执行可验证复用。

```sh
PLUGIN_DATA="$PWD/.scratch/demo" node --input-type=module -e '
  import fs from "node:fs";
  import { preview } from "./plugins/mermaid-preview/hooks/stop.mjs";
  console.log(await preview({ last_assistant_message: fs.readFileSync("test/example.md", "utf8") }));
'
```

如果手动预览正常但 Codex 没有触发，请检查 `/hooks` 的信任状态，以及启动 Codex 的 Shell 中能否执行 `node -v`。插件安装后使用 Codex 缓存的副本，用 npx 安装时，重新运行上方安装命令即可更新。用源码安装时，先更新安装目录中的文件，再运行 `./install.sh`。更新后请在新会话检查 `/hooks`。

## 卸载

先关闭预览分屏，再在本目录执行以下命令。第一条命令停止监听并移除本插件的 iTerm2 启动项。

```sh
./iterm-integration.sh --remove
codex plugin remove mermaid-preview@mermaid-local
codex plugin marketplace remove mermaid-local
```

## 卸载

关闭预览分屏后，在安装目录执行以下命令。

```sh
./iterm-integration.sh --remove
codex plugin remove mermaid-preview@mermaid-local
codex plugin marketplace remove mermaid-local
```
