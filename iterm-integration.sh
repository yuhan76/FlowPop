#!/bin/bash
set -euo pipefail
cd -P "$(dirname "$0")"
target="$HOME/Library/Application Support/iTerm2/Scripts/AutoLaunch/Codex Mermaid Preview.scpt"
home="${CODEX_HOME:-$HOME/.codex}"
pidfile="$HOME/Library/Application Support/FlowPop/watch.pid"
legacy="$home/plugins/data/mermaid-preview-mermaid-local/watch.pid"

watching() {
  [[ "$1" =~ ^[1-9][0-9]*$ ]] && [[ "$(ps -ww -p "$1" -o command=)" == *" -IB $2/watch.py "* ]]
}

stop_watcher() {
  local pid
  [[ -s "$pidfile" ]] || return 0
  pid=$(cat "$pidfile")
  if watching "$pid" "$PWD" || { [[ "${1:-}" = /* ]] && watching "$pid" "$1"; }; then
    kill "$pid" 2>/dev/null || true
    for _ in {1..30}; do
      kill -0 "$pid" 2>/dev/null || return 0
      sleep 0.1
    done
    echo 'Could not stop the previous FlowPop watcher. Restart iTerm2 and try again.' >&2
    return 1
  fi
}
if [[ "${1:-}" == --remove ]]; then
  pidfile="$legacy" stop_watcher
  stop_watcher
  rm -f "$target" "$pidfile"
  exit 0
fi

mkdir -p "$(dirname "$target")"
tmp=$(mktemp -d "$(dirname "$target")/.flowpop.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
# iTerm2 从 Finder 启动时可能找不到用户的 Node.js。
/usr/bin/python3 -I - "$home" "$PWD/watch.py" "$(command -v node)" <<'PY' | /usr/bin/osacompile -o "$tmp/start.scpt"
import json, shlex, sys
home, script, node = sys.argv[1:]
command = shlex.join(['/usr/bin/env', 'CODEX_HOME=' + home, '/usr/bin/python3', '-IB', script, node])
print('do shell script ' + json.dumps(command + ' </dev/null >/dev/null 2>&1 &', ensure_ascii=False))
PY
running=$(/usr/bin/osascript -e 'application id "com.googlecode.iterm2" is running')
pidfile="$legacy" stop_watcher "${1:-}"
stop_watcher "${1:-}"
if [[ "$running" == true ]]; then
  /usr/bin/osascript "$tmp/start.scpt"
  for _ in {1..60}; do
    if [[ -s "$pidfile" ]] && watching "$(cat "$pidfile")" "$PWD"; then
      mv -f "$tmp/start.scpt" "$target"
      echo 'Cmd-click a Mermaid diagram in any CLI to preview it in iTerm2.'
      exit 0
    fi
    sleep 0.25
  done
  echo 'Allow Python API access in iTerm2, then restart iTerm2 to enable Cmd-click previews.' >&2
fi
mv -f "$tmp/start.scpt" "$target"
