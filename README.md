# FlowPop

Command-click Mermaid code or an ASCII flowchart in iTerm2 to see the rendered diagram beside your terminal output. FlowPop works with any CLI, including Claude Code, Codex CLI, Gemini CLI, and OpenCode.

**Website** · <https://flowpop.pages.dev/>

![Mermaid source and its rendered diagram side by side in iTerm2](preview.png)

## Install or update

Run this in iTerm2 on macOS with Node.js 20+, npm, and Xcode Command Line Tools installed.

```sh
npx github:yuhan76/FlowPop
```

Allow iTerm2 Python API access when prompted. Diagrams render locally on your Mac.

## Preview a diagram

- **⌘-click** the code or flowchart to open or reopen the preview.
- Press **W** to zoom or **Q** to close the preview.

**Optional for Codex CLI** · For automatic previews, restart Codex and run `/hooks`. Review and trust the `SessionStart` and `Stop` hooks for `mermaid-preview@mermaid-local`. You can also ⌘-click diagrams in sessions reopened with `/resume`.

[Setup, troubleshooting, and uninstall guide (Chinese)](GUIDE.md)
