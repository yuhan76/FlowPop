"""Resolve Command-clicks in any iTerm2 pane and bind Codex history on resume."""
import asyncio
import fcntl
import json
import os
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / 'plugins/mermaid-preview/hooks'))
from clicks import apply_rules, iterm2

if os.getpgrp() != os.getpid():
    os.setsid()
node = sys.argv[1]
data = Path.home() / 'Library/Application Support/FlowPop'
data.mkdir(mode=0o700, parents=True, exist_ok=True)
lock = (data / 'watch.pid').open('a+')
try:
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
except BlockingIOError:
    sys.exit(0)
lock.truncate(0)


async def main(connection):
    app = await iterm2.async_get_app(connection)
    seen = {}
    pending = {}
    paths = {}

    async def update(sid):
        pane = app.get_session_by_id(sid)
        if not pane:
            seen.pop(sid, None)
            return
        if await pane.async_get_variable('jobName') != 'codex':
            if seen.pop(sid, None) is not None:
                await apply_rules(pane, [], [])
                await pane.async_set_variable('user.mermaidThread', '')
            return
        title = await pane.async_get_variable('terminalWindowName') or ''
        title = re.sub(r'^[\u2800-\u28ff]\s*', '', title)
        if seen.get(sid) == title:
            return
        tty = await pane.async_get_variable('tty')
        if not tty:
            return
        previous = seen.get(sid)
        seen[sid] = title
        bound = await pane.async_get_variable('user.mermaidClickThread') if previous is None else ''
        proc = await asyncio.create_subprocess_exec(
            node, str(ROOT / 'resume.mjs'), sid, tty, title, bound or '',
            stdout=asyncio.subprocess.PIPE, limit=8 * 1024 * 1024)
        # 首行是点击规则，后台预渲染完成前就可以点击。
        out = await proc.stdout.readline()
        if out:
            asyncio.create_task(proc.wait())
        elif await proc.wait():
            return
        if seen.get(sid) != title:
            return
        if not out and previous is None and not await pane.async_get_variable('user.mermaidThread'):
            return
        result = json.loads(out) if out else {'thread': '', 'rules': [], 'command': []}
        if await pane.async_get_variable('jobName') == 'codex':
            await pane.async_set_variable('user.mermaidThread', result['thread'])
            if result['command']:
                paths[result['thread']] = result['command'][-1]
            await apply_rules(pane, result['command'], result['rules'])

    def schedule(sid):
        if sid in pending:
            pending[sid].cancel()

        def start():
            pending.pop(sid, None)
            asyncio.create_task(update(sid))

        pending[sid] = asyncio.get_running_loop().call_later(0.20, start)

    async def changed(_, message):
        schedule(message.identifier)

    async def click(sid, x, y, effects):
        pane = app.get_session_by_id(sid)
        if not pane or await pane.async_get_variable('user.mermaidSource'):
            return
        job = await pane.async_get_variable('jobName')
        thread = await pane.async_get_variable('user.mermaidClickThread') if job == 'codex' else None
        if not thread or not re.fullmatch(r'[a-f0-9-]{36}', thread):
            thread = None
        # mouseInfo 的行号包含已丢弃的历史行数，不含现存滚动区。
        async with iterm2.Transaction(connection):
            info = await pane.async_get_line_info()
            row = info.scrollback_buffer_height + y
            if y == info.overflow and info.first_visible_line_number < row:
                return
            stop = info.overflow + info.scrollback_buffer_height + info.mutable_area_height
            if not info.overflow <= row < stop or x < 0:
                return
            start = max(info.overflow, row - 160)
            lines = await pane.async_get_contents(start, min(stop, row + 161) - start)
        offset = row - start
        if offset >= len(lines):
            return
        line = lines[offset]
        column = 0
        if line.string.strip(' \0'):
            try:
                column = sum(len(line.string_at(i)) for i in range(x))
            except IndexError:
                column = len(line.string)
        context = dict(path=paths.get(thread), lines=[s.string for s in lines], row=offset,
                       wrapped=[not s.hard_eol for s in lines], column=column, native=bool(effects & 4))
        if job == 'claude':
            context['tty'] = await pane.async_get_variable('tty')
        # 已连接 iTerm2，复用同标签页的预览时不再启动 it2 枚举全部窗口。
        if pane.tab:
            for other in pane.tab.sessions:
                if other == pane or await other.async_get_variable('user.mermaidSource') != sid:
                    continue
                if await other.async_get_variable('jobName') == 'node':
                    context['target'] = await other.async_get_variable('user.mermaidTarget')
                    context['prefix'] = await pane.async_get_variable('user.mermaidThread')
                    context['title'] = await pane.async_get_variable('terminalWindowName')
                    break
        if thread and await pane.async_get_variable('user.mermaidClickThread') != thread:
            return
        proc = await asyncio.create_subprocess_exec(
            node, str(ROOT / 'resume.mjs'), sid, '--at', thread or '', stdin=asyncio.subprocess.PIPE)
        await proc.communicate(json.dumps(context).encode())

    # mouseInfo 依次给出列、行、按钮、次数、修饰键、动作掩码、按键状态。
    async def clicked(_, message):
        event = json.loads(message.json_new_value)
        if (isinstance(event, list) and len(event) == 7
                and event[2:5] == [0, 1, [iterm2.Modifier.COMMAND.value]] and event[6] == 0
                and not event[5] & 128):  # 跳过拖动。
            asyncio.create_task(click(message.identifier, event[0], event[1], event[5]))

    await iterm2.notifications.async_subscribe_to_variable_change_notification(
        connection, clicked, iterm2.VariableScopes.SESSION.value, 'mouseInfo', 'all')
    for key in ('jobName', 'terminalWindowName'):
        await iterm2.notifications.async_subscribe_to_variable_change_notification(
            connection, changed, iterm2.VariableScopes.SESSION.value, key, 'all')
    lock.write(str(os.getpid()))
    lock.flush()
    for window in app.windows:
        for tab in window.tabs:
            for pane in tab.sessions:
                schedule(pane.session_id)


iterm2.run_forever(main)
