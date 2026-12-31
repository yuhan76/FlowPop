import { execFileSync } from 'node:child_process';
import { open } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

// shortcut: 依赖 Codex 0.180 的 push_delta 格式，钩子提供客户端 TTY 后直接改用它。
async function endsWithReply(path, reply, time) {
  const file = await open(path, 'r');
  try {
    const { size, mtimeMs } = await file.stat();
    if (Math.abs(mtimeMs - time) > 15000) return false;
    const tail = Buffer.alloc(Math.min(size, 1024 * 1024));
    await file.read(tail, 0, tail.length, size - tail.length);
    const parts = [];
    let length = 0;
    for (const line of tail.toString().split('\n').reverse()) {
      const chunk = / TRACE push_delta: (".*")$/.exec(line);
      if (!chunk) continue;
      const delta = JSON.parse(chunk[1]);
      const text = length ? delta : delta.trimEnd();
      parts.push(text);
      length += text.length;
      if (length >= reply.length) break;
    }
    return parts.reverse().join('').endsWith(reply);
  } finally {
    await file.close();
  }
}

export async function replyPane(sessions, message, home = join(homedir(), '.codex'), files) {
  const reply = message.trim();
  if (!reply || !sessions.length) return;
  files ??= execFileSync('/usr/sbin/lsof', ['-nP', '-a', '-c', '/^codex$/', '-Fpn'],
    { encoding: 'utf8', timeout: 3000 });
  const time = Date.now();
  const logDir = join(home, 'log/tui') + '/';
  const matches = new Set();
  for (const processFiles of files.split(/^p\d+$/m)) {
    const tty = /^f0\nn(\/dev\/ttys\d+)$/m.exec(processFiles)?.[1];
    if (!tty) continue;
    const pane = sessions.find(s => s.tty === tty);
    if (!pane) continue;
    for (const line of processFiles.split('\n')) {
      if (!line.startsWith('n' + logDir) || !/^[\da-f-]+\.\d+\.log$/i.test(line.slice(logDir.length + 1))) continue;
      try {
        if (await endsWithReply(line.slice(1), reply, time)) matches.add(pane.id);
      } catch {
        // 日志轮转、未写完或格式变化时不猜测目标。
      }
    }
  }
  if (matches.size === 1) return [...matches][0];
}
