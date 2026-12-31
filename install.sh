#!/bin/bash
set -euo pipefail
cd -P "$(dirname "$0")"
for tool in node npm swiftc; do
  command -v "$tool" >/dev/null || { echo "找不到 $tool" >&2; exit 1; }
done
codex_bin=$(/bin/bash ./find-codex.sh)
node -e 'if (+process.versions.node.split(".")[0] < 20) throw Error("需要 Node.js 20 或更高版本")'
/usr/bin/python3 -IB plugins/mermaid-preview/hooks/iterm_bridge.py --check
swiftc plugins/mermaid-preview/WebKit.swift -o plugins/mermaid-preview/webkit-renderer

npm ci --prefix plugins/mermaid-preview --ignore-scripts --no-audit --no-fund --prefer-offline
/usr/bin/python3 -m pip install --disable-pip-version-check --no-compile --upgrade \
  --target plugins/mermaid-preview/python iterm2==2.33 'websockets==15.0.1' 'protobuf==6.33.6'
node register.mjs "$codex_bin"
echo "Restart Codex in iTerm2 and run /hooks to review and trust FlowPop's SessionStart and Stop hooks."
