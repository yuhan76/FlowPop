import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transcript } from './history.mjs';
import { collect, openDiagram, present, threadPrefix } from './plugins/mermaid-preview/hooks/stop.mjs';
import { imageCache } from './plugins/mermaid-preview/cache.mjs';
import { screenDiagram } from './plugins/mermaid-preview/hooks/screen.mjs';
import { clickRules, diagramAt } from './plugins/mermaid-preview/hooks/clicks.mjs';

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

// Claude Code may keep its current JSONL open. Only accept one project transcript
// belonging to the clicked tty, never the most recent file in another session.
export function claudeTranscript(files, tty, home) {
  const prefix = join(home, 'projects') + '/';
  const paths = new Set();
  const project = new RegExp('^[^/]+/' + uuid + '\\.jsonl$', 'i');
  for (const entry of files.split(/^p\d+$/m)) {
    if (!entry.includes('\nf0\nn' + tty + '\n')) continue;
    for (const name of entry.split('\n')) {
      if (name.startsWith('n' + prefix) && project.test(name.slice(prefix.length + 1))) {
        paths.add(name.slice(1));
      }
    }
  }
  if (paths.size === 1) return [...paths][0];
}

async function claudeSource(click) {
  if (!/^\/dev\/ttys\d+$/.test(click.tty) || !/[│┌╭┬─]/.test(click.lines[click.row])) return;
  try {
    const files = execFileSync('/usr/sbin/lsof', ['-nP', '-a', '-c', '/^claude$/', '-Fpn'], { encoding: 'utf8', timeout: 1500 });
    const path = claudeTranscript(files, click.tty, join(homedir(), '.claude'));
    if (!path) return;
    const blocks = await collect({ hook_event_name: 'SessionStart', transcript_path: path,
      session_id: path.slice(-42, -6), claude: true });
    return blocks[diagramAt(blocks, click.lines, click.row)];
  } catch { /* 没有唯一的活动记录时只使用屏幕内容。 */ }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [pane, tty, title, bound] = process.argv.slice(2);
  if (!/^[a-f0-9-]{36}$/i.test(pane)) process.exit(1);
  const home = process.env.CODEX_HOME || join(homedir(), '.codex');
  const data = join(home, 'plugins/data/mermaid-preview-mermaid-local');
  if (tty === '--at') {
    const click = JSON.parse(readFileSync(0, 'utf8'));
    let handled = false;
    if (title && new RegExp('^' + uuid + '$', 'i').test(title)) {
      const dir = join(home, 'sessions');
      try {
        const path = click.path?.startsWith(dir + '/') && !click.path.includes('/../') && click.path.endsWith('-' + title + '.jsonl')
          && statSync(click.path, { throwIfNoEntry: false })?.isFile() ? click.path : transcript(dir, title)?.transcript_path;
        if (path) handled = await openDiagram([pane, data, title, path], click);
      } catch { /* 历史文件不可用时，仍可直接点击当前输出。 */ }
    }
    if (!handled) {
      const source = await claudeSource(click) || screenDiagram(click);
      if (source) {
        const store = statSync(data, { throwIfNoEntry: false })?.isDirectory() ? data : join(homedir(), 'Library/Application Support/FlowPop');
        await present(pane, store, source, click.target);
      }
    }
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
