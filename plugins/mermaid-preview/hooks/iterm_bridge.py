"""Locate iTerm2 by bundle ID and handle releases without the bundled it2 CLI."""
from functools import lru_cache
import json
import os
from pathlib import Path
import subprocess
import sys

LOCATE = """
ObjC.import('AppKit')
const id = 'com.googlecode.iterm2'
const apps = $.NSRunningApplication.runningApplicationsWithBundleIdentifier(id)
const url = apps.count ? apps.firstObject.bundleURL : $.NSWorkspace.sharedWorkspace.URLForApplicationWithBundleIdentifier(id)
url ? ObjC.unwrap(url.path) : ''
"""


@lru_cache(maxsize=1)
def resources():
    try:
        path = subprocess.check_output(['/usr/bin/osascript', '-l', 'JavaScript', '-e', LOCATE],
                                       text=True, timeout=4).strip()
    except (OSError, subprocess.SubprocessError) as error:
        raise RuntimeError(f'无法定位 iTerm2，请检查 macOS 自动化权限。{error}') from error
    if not path or not Path(path).is_dir():
        raise RuntimeError('未找到 iTerm2。请安装并打开 iTerm2，再运行安装命令。')
    return Path(path) / 'Contents/Resources'


def list_native(tool):
    if not os.access(tool, os.X_OK):
        return False
    fmt = (r'\(user.mermaidClickThread)|\(user.mermaidTarget)|\(user.mermaidThread)|'
           r'\(user.mermaidSource)\(session.jobName)|\(session.terminalWindowName)')
    try:
        output = subprocess.check_output([tool, 'session', 'list', '--json', '--format', fmt],
                                         stderr=subprocess.DEVNULL, timeout=2)
        rows = json.loads(output)
        if not isinstance(rows, list) or any(
                not isinstance(row, dict) or not {'id', 'tty', 'tab_id'} <= row.keys()
                or not isinstance(row.get('formatted'), str) or row['formatted'].count('|') < 4
                or row['formatted'] == fmt for row in rows):
            return False
    except (OSError, subprocess.SubprocessError, ValueError):
        return False
    sys.stdout.buffer.write(output)
    return True


async def list_panes(connection):
    app = await iterm2.async_get_app(connection)
    names = ['tty', 'user.mermaidClickThread', 'user.mermaidTarget', 'user.mermaidThread',
             'user.mermaidSource', 'jobName', 'terminalWindowName']

    async def fetch(tab, pane):
        reply = await iterm2.rpc.async_variable(connection, pane.session_id, gets=names)
        values = reply.variable_response.values
        if len(values) != len(names):
            return None  # 查询期间分屏可能已关闭。
        tty, click, target, thread, source, job, title = [json.loads(v) or '' for v in values]
        return dict(id=pane.session_id, tab_id=tab.tab_id, tty=tty,
                    formatted='|'.join([click, target, thread, source + job, title]))

    rows = await asyncio.gather(*(fetch(t, p) for w in app.windows for t in w.tabs for p in t.sessions))
    print(json.dumps([row for row in rows if row]))


async def watch_title(connection):
    app = await iterm2.async_get_app(connection)
    pane = app.get_session_by_id(sys.argv[2])
    if not pane:
        return
    name = 'terminalWindowName'
    async with iterm2.VariableMonitor(connection, iterm2.VariableScopes.SESSION, name, pane.session_id) as monitor:
        print(json.dumps(await pane.async_get_variable(name) or ''), flush=True)
        while True:
            print(json.dumps(await monitor.async_get() or ''), flush=True)


if __name__ == '__main__':
    if sys.argv[1] in ('--check', '--list'):
        try:
            directory = resources()
        except RuntimeError as error:
            sys.exit(str(error))
        if sys.argv[1] == '--check' or list_native(directory / 'utilities/it2'):
            sys.exit(0)
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'python'))
    import asyncio
    import iterm2

    iterm2.run_until_complete(watch_title if sys.argv[1] == '--watch' else list_panes)
