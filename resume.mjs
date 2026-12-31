import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transcript } from './history.mjs';
import { collect, openDiagram, threadPrefix } from './plugins/mermaid-preview/hooks/stop.mjs';
import { imageCache } from './plugins/mermaid-preview/cache.mjs';
import { clickRules } from './plugins/mermaid-preview/hooks/clicks.mjs';

const uuid = '[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}';
const resume = new RegExp('^(?:\\S*/)?codex\\s+resume\\s+(' + uuid + ')(?:\\s|$)', 'im');

export function resolveThread(home, title, commands, now = Date.now(), bound) {
  const direct = resume.exec(commands)?.[1];
  const prefix = threadPrefix(title);
  if (prefix) return prefix;
  const names = new Map();
  try {
    for (const line of readFileSync(join(home, 'session_index.jsonl'), 'utf8').split('\n')) {
      try {
        const { id, thread_name } = JSON.parse(line);
        if (threadPrefix(id) === id && id?.length === 36 && thread_name) names.set(id, thread_name);
      } catch { /* 索引末行可能还没写完。 */ }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const matches = [...names].filter(([, name]) => title === name || title.startsWith(name + ' | '));
  // /resume 切换后 ps 中仍是启动时的 UUID。同名会话以刚刚恢复的本地标记复核。
  const recent = matches.filter(([id]) =>
    [join(home, 'tui-thread-reference-capabilities', id), join(home, 'thread-writer-locks', id + '.lock')]
      .some(path => Math.abs(now - statSync(path, { throwIfNoEntry: false })?.mtimeMs) < 12000));
  if (recent.length === 1) return recent[0][0];
  if (direct && matches.some(([id]) => id === direct)) return direct;
  // 升级后重新绑定仍在运行的会话，要求当前标题和旧绑定同时指向同一条记录。
  if (matches.length === 1 && matches[0][0] === bound) return bound;
  if (direct && !names.has(direct) && title.includes(' | ')) return direct;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [pane, tty, title, bound] = process.argv.slice(2);
  if (!/^[a-f0-9-]{36}$/i.test(pane)) process.exit(1);
  const home = process.env.CODEX_HOME || join(homedir(), '.codex');
  const data = join(home, 'plugins/data/mermaid-preview-mermaid-local');
  if (tty === '--at') {
    if (!new RegExp('^' + uuid + '$', 'i').test(title)) process.exit(1);
    const click = JSON.parse(readFileSync(0, 'utf8'));
    const dir = join(home, 'sessions');
    const path = click.path?.startsWith(dir + '/') && !click.path.includes('/../') && click.path.endsWith('-' + title + '.jsonl')
      && statSync(click.path, { throwIfNoEntry: false })?.isFile() ? click.path : transcript(dir, title)?.transcript_path;
    if (path) await openDiagram([pane, data, title, path], click);
  } else {
    if (!/^\/dev\/ttys\d+$/.test(tty)) process.exit(1);
    const commands = execFileSync('/bin/ps', ['-ww', '-t', tty.slice(5), '-o', 'args='], { encoding: 'utf8' });
    const prefix = resolveThread(home, title, commands, Date.now(), bound);
    const event = prefix && transcript(join(home, 'sessions'), prefix);
    if (event) {
      const blocks = await collect({ hook_event_name: 'SessionStart', ...event }, data);
      const hook = fileURLToPath(new URL('plugins/mermaid-preview/hooks/stop.mjs', import.meta.url));
      console.log(JSON.stringify({ thread: event.session_id, rules: clickRules(blocks), command: blocks.length ? [process.execPath, hook, '--open', pane, data,
        event.session_id, event.transcript_path] : [] }));
      if (blocks.length) await imageCache(data).preload(blocks).catch(() => {});
    }
  }
}
