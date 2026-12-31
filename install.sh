#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
for tool in node npm codex swiftc; do
  command -v "$tool" >/dev/null || { echo "找不到 $tool" >&2; exit 1; }
done
node -e 'if (+process.versions.node.split(".")[0] < 20) throw Error("需要 Node.js 20 或更高版本")'
[[ -x /Applications/iTerm.app/Contents/Resources/utilities/it2 ]] || { echo "找不到 iTerm2 自带的 it2" >&2; exit 1; }
swiftc plugins/mermaid-preview/WebKit.swift -o plugins/mermaid-preview/webkit-renderer

npm ci --prefix plugins/mermaid-preview --ignore-scripts --no-audit --no-fund --prefer-offline
/usr/bin/python3 -m pip install --disable-pip-version-check --no-compile --upgrade \
  --target plugins/mermaid-preview/python iterm2==2.33 'websockets==15.0.1' 'protobuf==6.33.6'
codex plugin marketplace add "$PWD"
codex plugin add mermaid-preview@mermaid-local
./iterm-integration.sh
echo '请在 iTerm2 中重新启动 Codex，输入 /hooks，检查并信任 FlowPop 的 SessionStart 和 Stop 钩子。'
