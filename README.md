# FlowPop

让 Codex CLI 的流程图清晰可读。左边继续对话，右边自动预览 Mermaid 图。

![FlowPop 在 iTerm2 中的分屏预览](preview.png)

## 安装或更新

在 macOS 的 iTerm2 中运行（[环境要求](GUIDE.md#安装与授权)）。

```sh
npx github:yuhan76/FlowPop
```

首次安装后，重启 Codex，输入 `/hooks`，核对并信任 `mermaid-preview@mermaid-local` 的 SessionStart 和 Stop。按提示授权 iTerm2 控制和 Python API 访问。

## 看图

- **⌘ + 单击** Mermaid 源码或字符图，打开对应预览。`/resume` 恢复的会话也能用。
- 在预览中按 **W** 缩放，按 **Q** 关闭。

[历史图打不开？](GUIDE.md#手动打开历史图) · [本地渲染与缓存](GUIDE.md#工作方式) · [卸载](GUIDE.md#卸载)
