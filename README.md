# FlowPop

让终端里的流程图清晰可读。在 iTerm2 里，按住 ⌘ 单击任意 CLI 输出的 Mermaid 源码，右侧分屏立即预览。

![FlowPop 在 iTerm2 中的分屏预览](preview.png)

## 安装或更新

在 macOS 的 iTerm2 中运行（[环境要求](GUIDE.md#安装与授权)）。

```sh
npx github:yuhan76/FlowPop
```

按提示允许 iTerm2 的 Python API 访问。Claude Code、Codex CLI、Gemini CLI、OpenCode 等都可以直接点击预览。

**可选** · Codex 用户想自动预览时，重启 Codex，输入 `/hooks`，核对并信任 `mermaid-preview@mermaid-local` 的 SessionStart 和 Stop。

## 看图

- **⌘ + 单击** Mermaid 源码或带箭头的字符流程图，打开对应预览。Codex 的 `/resume` 恢复会话也能用。
- 在预览中按 **W** 缩放，按 **Q** 关闭。

[历史图打不开？](GUIDE.md#手动打开历史图) · [本地渲染与缓存](GUIDE.md#工作方式) · [卸载](GUIDE.md#卸载)
