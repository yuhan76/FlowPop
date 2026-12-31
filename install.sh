#!/bin/bash
set -euo pipefail
cd -P "$(dirname "$0")"
fail() { echo "$1" >&2; exit 1; }
for tool in node npm; do
  command -v "$tool" >/dev/null || fail "Missing $tool. Install Node.js 20 or newer with npm."
done
node -e 'process.exit(+process.versions.node.split(".")[0] < 20 ? 1 : 0)' || fail 'FlowPop requires Node.js 20 or newer.'
codex_bin=$(/bin/bash ./find-codex.sh 2>/dev/null || true)
if [[ -n "$codex_bin" ]] && ! { "$codex_bin" plugin add --help && "$codex_bin" plugin marketplace add --help; } >/dev/null 2>&1; then
  echo 'Codex plugins are unavailable. Command-click previews still work in iTerm2.' >&2
  codex_bin=''
fi
/usr/bin/xcrun --find swiftc >/dev/null || fail 'Install Xcode Command Line Tools with xcode-select --install.'
/usr/bin/python3 -IB -c 'import sys, pip; sys.exit(sys.version_info < (3, 9))' ||
  fail 'Update Xcode Command Line Tools. FlowPop needs /usr/bin/python3 (3.9 or newer) with pip.'
/usr/bin/python3 -IB plugins/mermaid-preview/hooks/iterm_bridge.py --check

# npx 已解压到临时目录。源码和 ZIP 安装也单独构建，避免 npm ci 清空旧版。
plugin=plugins/mermaid-preview
if [[ ${1:-} == --npx ]]; then
  base=$(cd -P "$HOME/.local/share" && pwd)
  [[ "$PWD" == "$base"/.flowpop-??????/FlowPop ]] || fail 'Run ./install.sh without arguments.'
  stage=$PWD
  dest=$base/FlowPop
else
  stage=$(mktemp -d "$PWD/.flowpop-build.XXXXXX")
  trap 'rm -rf "$stage"' EXIT
  dest=$PWD
  mkdir -p "$stage/$plugin"
  cp "$plugin"/package{,-lock}.json "$stage/$plugin/"
fi
build=$stage/$plugin
/usr/bin/xcrun swiftc "$plugin/WebKit.swift" -o "$build/webkit-renderer"
npm ci --prefix "$build" --ignore-scripts --no-audit --no-fund --prefer-offline
/usr/bin/python3 -m pip install --disable-pip-version-check --no-compile --no-user --upgrade \
  --target "$build/python" iterm2==2.33 'websockets==15.0.1' 'protobuf==6.33.6'
/usr/bin/python3 -IB -c 'import sys; sys.path.insert(0, sys.argv[1]); import iterm2' "$build/python"
if [[ "$dest" == "$PWD" ]]; then
  rm "$build"/package{,-lock}.json
fi
# 只在切换文件和注册时持锁。进程退出后由系统释放。
/usr/bin/python3 -IB - "$codex_bin" "$stage" "$dest" <<'PY'
import fcntl, os, sys
from pathlib import Path
home = Path.home() / 'Library/Application Support/FlowPop'
home.mkdir(parents=True, exist_ok=True)
lock = (home / '.flowpop-install.lock').open('a')
try:
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
except BlockingIOError:
    sys.exit('Another FlowPop installation is running. Please retry when it finishes.')
os.set_inheritable(lock.fileno(), True)
os.execvp('node', ['node', 'register.mjs', *sys.argv[1:]])
PY
if [[ -n "$codex_bin" ]]; then
  echo "For automatic previews in Codex, restart Codex and run /hooks to review and trust FlowPop's SessionStart and Stop hooks."
fi
