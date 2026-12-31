"""Install Mermaid actions in one live iTerm2 session only."""
import json
from pathlib import Path
import plistlib
import shlex
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'python'))
import iterm2

sys.path.insert(0, str(Path(__file__).resolve().parent))
from iterm_bridge import resources

MARKER = 'codex-mermaid-preview:click'


async def install(connection):
    app = await iterm2.async_get_app(connection)
    pane = app.get_session_by_id(sys.argv[1])
    if not pane:
        return
    await apply_rules(pane, sys.argv[2:], json.load(sys.stdin))


async def apply_rules(pane, args, entries):
    original = (await pane.async_get_profile()).smart_selection_rules
    if original is None:
        try:
            with (resources() / 'SmartSelectionRules.plist').open('rb') as plist:
                original = plistlib.load(plist)['Rules']
        except (RuntimeError, OSError, plistlib.InvalidFileException, KeyError):
            # 无法读取系统默认规则时保留原配置，交给常驻监听处理点击。
            await pane.async_set_variable('user.mermaidClickThread', args[-2] if args else '')
            return
    rules = [rule for rule in original if rule.get('notes') != MARKER]
    for pattern, digest in entries:
        # iTerm2 会在运行 shell 前展开反斜杠占位符，不允许路径触发替换。
        command = shlex.join([*args, digest])
        if '\\' in command or '\n' in command:
            raise ValueError('Unsupported command path')
        rules.append(dict(notes=MARKER, regex=pattern, precision='very_high',
                          actions=[dict(action=2, title='预览 Mermaid 图', parameter=command)]))
    await pane.async_set_variable('user.mermaidClickThread', args[-2] if args else '')
    if rules != original:
        changes = iterm2.LocalWriteOnlyProfile()
        changes.set_smart_selection_rules(rules)
        await pane.async_set_profile_properties(changes)


if __name__ == '__main__':
    iterm2.run_until_complete(install)
