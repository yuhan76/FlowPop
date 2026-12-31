#!/bin/bash
# Keep the user's selected CLI when it is visible to the installer.
type -P codex && exit 0

find_cli() {
  local file
  for file in "$@"; do
    if [[ -f "$file" && -x "$file" ]]; then
      printf '%s\n' "$file"
      exit 0
    fi
  done
}

home=${CODEX_HOME:-"$HOME/.codex"}
find_cli "$HOME/.local/bin/codex" "$home/bin/codex" "$home/packages/standalone/current/bin/codex" \
  /opt/homebrew/bin/codex /usr/local/bin/codex "$HOME/.volta/bin/codex" "$HOME/Library/pnpm/codex"
prefix=$(npm prefix -g 2>/dev/null) && [[ -n "$prefix" ]] && find_cli "$prefix/bin/codex"

app=$(/usr/bin/osascript -l JavaScript -e '
  ObjC.import("AppKit")
  const url = $.NSWorkspace.sharedWorkspace.URLForApplicationWithBundleIdentifier("com.openai.codex")
  url ? ObjC.unwrap(url.path) : ""
' 2>/dev/null)
if [[ -n "$app" ]]; then
  find_cli "$app/Contents/Resources/codex-cli/bin/codex" "$app/Contents/Resources/codex"
fi

echo 'Could not find Codex CLI. Make sure codex --version works in iTerm2, then try again.' >&2
exit 1
