#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
target="$HOME/Library/Application Support/iTerm2/Scripts/AutoLaunch/Codex Mermaid Preview.scpt"
home="${CODEX_HOME:-$HOME/.codex}"
pidfile="$home/plugins/data/mermaid-preview-mermaid-local/watch.pid"
if [[ -f "$pidfile" ]]; then
  pid=$(cat "$pidfile")
  if [[ "$pid" =~ ^[1-9][0-9]*$ ]]; then
    command_line=$(ps -ww -p "$pid" -o command= || true)
    if [[ "$command_line" == *" -IB $PWD/watch.py "* ]] ||
       [[ "${1:-}" = /* && "$command_line" == *" -IB $1/watch.py "* ]]; then
      kill "$pid"
      sleep 0.2
    fi
  fi
fi
if [[ "${1:-}" == --remove ]]; then
  rm -f "$target" "$pidfile"
  exit 0
fi

mkdir -p "$(dirname "$target")"
# iTerm2 从 Finder 启动时可能找不到用户的 Node.js。
/usr/bin/python3 -I - "$home" "$PWD/watch.py" "$(command -v node)" <<'PY' | /usr/bin/osacompile -o "$target"
import json, shlex, sys
home, script, node = sys.argv[1:]
command = shlex.join(['/usr/bin/env', 'CODEX_HOME=' + home, '/usr/bin/python3', '-IB', script, node])
print('do shell script ' + json.dumps(command + ' </dev/null >/dev/null 2>&1 &', ensure_ascii=False))
PY
if [[ "$(/usr/bin/osascript -e 'application id "com.googlecode.iterm2" is running')" == true ]]; then
  /usr/bin/osascript "$target"
  for _ in {1..40}; do
    if [[ -s "$pidfile" ]]; then
      pid=$(cat "$pidfile")
      if [[ "$pid" =~ ^[0-9]+$ ]] && [[ "$(ps -ww -p "$pid" -o command=)" == *" -IB $PWD/watch.py "* ]]; then
        echo 'You can now Cmd-click Mermaid diagrams in past Codex sessions to preview them in iTerm2.'
        exit 0
      fi
    fi
    sleep 0.25
  done
  echo 'iTerm2 监听尚未就绪，请检查 Python API 授权。' >&2
  exit 1
fi
