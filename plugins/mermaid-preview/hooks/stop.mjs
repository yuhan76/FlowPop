import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { open } from 'node:fs/promises';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { marked } from 'marked';
import { replyPane } from './terminal.mjs';
import { imageCache } from '../cache.mjs';
import { diagramAt, diagramIndex, digest, installClicks, smartMatch } from './clicks.mjs';

export function diagrams(markdown) {
  if (typeof markdown !== 'string' || !/mermaid/i.test(markdown)) return [];
  const blocks = [];
  marked.walkTokens(marked.lexer(markdown), token => {
    if (token.type === 'code' && /^mermaid(?:\s|$)/i.test(token.lang) && token.text.trim()) {
      blocks.push(token.text);
    }
  });
  return blocks;
}

function assistantBlocks(row, claudeId) {
  if (claudeId) {
    if (row?.type !== 'assistant' || row.sessionId !== claudeId || row.message?.role !== 'assistant' ||
        !Array.isArray(row.message.content)) return [];
    return diagrams(row.message.content.filter(c => c.type === 'text').map(c => c.text).join('\n'));
  }
  const p = row?.payload;
  if (row?.type !== 'response_item' || p?.type !== 'message' || p.role !== 'assistant' || !Array.isArray(p.content)) return [];
  return diagrams(p.content.filter(c => c?.type === 'output_text').map(c => c.text).join(''));
}

// 索引只记录含图回复的字节范围和回滚位置，不在磁盘复制对话。
async function history(path, sessionId, data, claudeId) {
  const file = await open(path, 'r');
  try {
    const { dev, ino, size, mtimeMs } = await file.stat();
    if (!size) return [];
    const index = data && sessionId && join(data, 'index-v1', digest(JSON.stringify([path, sessionId])) + '.json');
    async function read(start, length) {
      if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(length) || length < 0 || start + length > size) throw Error('索引范围错误');
      const bytes = Buffer.alloc(length);
      const result = await file.read(bytes, 0, length, start);
      if (result.bytesRead !== length) throw Error('会话文件已改变');
      return bytes;
    }
    const tail = async end => digest(await read(Math.max(0, end - 512), Math.min(end, 512)));
    let messages = [], ranges = [], turns = [], start = 0;
    if (index) {
      try {
        const old = JSON.parse(readFileSync(index, 'utf8'));
        if (old.dev === dev && old.ino === ino && old.size <= size && Array.isArray(old.turns)
            && (old.size < size || old.mtimeMs === mtimeMs) && old.tail === await tail(old.size)) {
          for (const [offset, length] of old.ranges) {
            messages.push(assistantBlocks(JSON.parse(await read(offset, length)), claudeId));
          }
          if (old.size === size) return messages.reverse().flat();
          ({ ranges, turns, size: start } = old);
        }
      } catch { messages = []; } // 缺失、损坏或被截断时从头扫描。
    }
    let offset = start;
    const lines = file.createReadStream({ start, end: size - 1, autoClose: false, encoding: 'utf8' });
    let partial = '';
    function parse(line) {
      const length = Buffer.byteLength(line);
      const pos = offset;
      offset += length + 1;
      if (!/mermaid|task_started|thread_rolled_back|session_meta/i.test(line)) return;
      let row;
      try { row = JSON.parse(line); } catch { return; }
      const p = row?.payload;
      if (!p && !(claudeId && row?.type === 'assistant')) return;
      if (row.type === 'session_meta' && sessionId && (p.id ?? p.session_id) !== sessionId) return false;
      if (row.type === 'event_msg' && p?.type === 'task_started') turns.push(messages.length);
      if (row.type === 'event_msg' && p?.type === 'thread_rolled_back' && p.num_turns > 0) {
        const keep = Math.max(0, turns.length - p.num_turns);
        ranges.length = messages.length = turns[keep] ?? 0;
        turns.length = keep;
      }
      const blocks = assistantBlocks(row, claudeId);
      if (blocks.length) {
        ranges.push([pos, length]);
        messages.push(blocks);
      }
    }
    for await (const chunk of lines) {
      const rows = chunk.split('\n');
      rows[0] = partial + rows[0];
      partial = rows.pop();
      for (const line of rows) if (parse(line) === false) return [];
    }
    if (partial && parse(partial) === false) return [];
    // 未写完的末行留到下次再读，不能把半条 JSON 的结尾当作新起点。
    if (index && !partial && offset === size) {
      try {
        mkdirSync(join(data, 'index-v1'), { recursive: true, mode: 0o700 });
        const tmp = index + '.' + randomUUID();
        writeFileSync(tmp, JSON.stringify({ dev, ino, size, mtimeMs, tail: await tail(size), ranges, turns }), { mode: 0o600 });
        renameSync(tmp, index);
      } catch { /* 索引不可写时仍然展示本次结果。 */ }
    }
    return messages.reverse().flat();
  } finally {
    await file.close();
  }
}

export async function collect(event, data) {
  const current = diagrams(event.last_assistant_message);
  if (!current.length && event.hook_event_name !== 'SessionStart') return [];
  if (!event.transcript_path) return current;
  try {
    const previous = await history(event.transcript_path, event.session_id, data, event.claude && event.session_id);
    return [...new Set([...current, ...previous])];
  } catch (error) {
    if (!current.length) throw error;
    return current;
  }
}

// Codex 0.180 将标题里的 UUID 截成 29 个字符加省略号。
export function threadPrefix(title) {
  return /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{5,12})(?:\.\.\.|…| \||$)/i.exec(title)?.[1];
}

export function matchingPane(sessions, threadId, original, message, home) {
  const matches = sessions.filter(s => {
    const title = s.formatted ?? '';
    const prefix = title.startsWith('codex|') && (s.thread || threadPrefix(title.slice(6)));
    return prefix && threadId.startsWith(prefix);
  });
  if (matches.length === 1) return matches[0].id;
  if (matches.some(s => s.id === original)) return original;
  if (matches.length) return;
  // 普通 codex 的标题没有会话 ID，后台继承的分屏即使仍存在也可能属于其他会话。
  if (message) {
    const native = sessions.filter(s => s.formatted?.startsWith('codex|') && !threadPrefix(s.formatted.slice(6)));
    return replyPane(native, message, home);
  }
  const pane = sessions.find(s => s.id === original);
  if (pane?.formatted?.startsWith('codex|') && !pane.thread && !threadPrefix(pane.formatted.slice(6))) return original;
}

function livePanes() {
  const bridge = fileURLToPath(new URL('iterm_bridge.py', import.meta.url));
  const list = execFileSync('/usr/bin/python3', ['-IB', bridge, '--list'], { encoding: 'utf8', timeout: 7000 });
  return JSON.parse(list).map(pane => {
    const [clickThread, target, thread, ...title] = pane.formatted.split('|');
    return { ...pane, clickThread, target: target || 'pending', thread, formatted: title.join('|') };
  });
}

function viewerTarget(panes, id) {
  const source = panes.find(s => s.id === id);
  return source && panes.find(s => s.tab_id === source.tab_id && s.formatted?.startsWith(id + 'node|'))?.target;
}

export async function openDiagram([id, data, session_id, transcript_path, hash], click) {
  let target = click?.target;
  if (target) {
    const prefix = click.prefix || threadPrefix(click.title);
    if (prefix && !session_id.startsWith(prefix)) return;
  } else {
    const panes = livePanes();
    const pane = panes.find(s => s.id === id && s.formatted?.startsWith('codex|'));
    if (!pane || ((click || pane.clickThread) && pane.clickThread !== session_id)) return;
    const prefix = pane.thread || threadPrefix(pane.formatted.slice(6));
    if (prefix && !session_id.startsWith(prefix)) return;
    target = viewerTarget(panes, id);
  }
  const blocks = await collect({ hook_event_name: 'SessionStart', session_id, transcript_path }, data);
  const index = click ? diagramAt(blocks, click.lines, click.row) : diagramIndex(blocks, hash);
  if (index < 0) return false;
  if (!click?.native || !smartMatch(blocks, index, click)) await present(id, data, blocks[index], target);
  return true;
}

export async function preview(event, env = process.env) {
  let id = env.ITERM_SESSION_ID?.split(':').at(-1);
  if (env.TERM_PROGRAM !== 'iTerm.app' || env.TMUX || !/^[a-f0-9-]{36}$/i.test(id)) return;
  const blocks = await collect(event, env.PLUGIN_DATA);
  if (!blocks.length && !event.switching) return 0;
  let target;
  // 常驻 app-server 可能仍在使用首次启动时的 iTerm2 会话 ID。
  if (!event.switching && event.session_id && blocks.length) {
    const panes = livePanes();
    id = await matchingPane(panes, event.session_id, id, event.last_assistant_message, env.CODEX_HOME);
    if (!id) return;
    target = viewerTarget(panes, id);
  }

  const count = await present(id, env.PLUGIN_DATA, blocks[0], target);
  if (count || event.switching) installClicks(id, event, env.PLUGIN_DATA, blocks);
  return count;
}

export async function present(id, data, source, target) {
  const blocks = source ? [source] : [];
  const dir = join(data, id);
  if (!blocks.length && !existsSync(dir)) return 0;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  // iTerm2 为撤销关闭保留旧进程。每个新预览独占一个收件文件。
  const token = randomUUID();
  const file = join(dir, token + '.json');
  const cache = !target && blocks.length && imageCache(data);
  const warming = cache && !cache.get(source);
  const warmUntil = warming ? Date.now() + 1200 : 0;
  writeFileSync(file, JSON.stringify({ blocks, warmUntil }), { mode: 0o600 });
  try {
    if (!target) {
      if (warming) cache.fill(source).catch(() => {}); // 超时或失败由预览重试。
      const script = fileURLToPath(new URL('split.applescript', import.meta.url));
      const viewer = fileURLToPath(new URL('../viewer.mjs', import.meta.url));
      const args = [process.execPath, viewer, file].map(arg => JSON.stringify(arg));
      const { stdout } = await promisify(execFile)('/usr/bin/osascript',
        [script, id, blocks.length ? args.join(' ') : '', token], { timeout: 8000 });
      target = stdout.trim();
    }
    if (!/^(?:pending|[a-f0-9-]{36})$/i.test(target)) return;
    if (target !== token) renameSync(file, join(dir, target + '.json'));
    return blocks.length;
  } finally {
    if (target !== token) rmSync(file, { force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] === '--open') await openDiagram(process.argv.slice(3));
    else await preview(JSON.parse(readFileSync(0, 'utf8')));
  } catch (error) {
    console.error('FlowPop:', error.message);
  }
  console.log('{}');
}
