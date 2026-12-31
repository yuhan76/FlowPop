#!/usr/bin/env node
import { execFileSync, spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { preview, threadPrefix } from './plugins/mermaid-preview/hooks/stop.mjs';

const home = process.env.CODEX_HOME || join(homedir(), '.codex');
const env = { ...process.env, PLUGIN_DATA: join(home, 'plugins/data/mermaid-preview-mermaid-local') };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function transcript(dir, prefix) {
  if (!prefix || threadPrefix(prefix) !== prefix) return;
  const files = execFileSync('/usr/bin/find', [dir, '-type', 'f', '-name', '*-' + prefix + '*.jsonl', '-print0'],
    { encoding: 'utf8' }).split('\0').filter(Boolean);
  if (files.length !== 1) return;
  const id = files[0].slice(-42, -6);
  if (!uuid.test(id) || !id.startsWith(prefix)) return;
  return { session_id: id, transcript_path: files[0] };
}

async function show(prefix, automatic) {
  const match = transcript(join(home, 'sessions'), prefix);
  if (!match && !automatic) throw Error('无法唯一定位当前会话的本地记录。');
  return preview({ hook_event_name: 'SessionStart', ...match, switching: automatic }, env);
}

async function watch() {
  const script = fileURLToPath(new URL('plugins/mermaid-preview/hooks/iterm_bridge.py', import.meta.url));
  const monitor = spawn('/usr/bin/python3', ['-IB', script, '--watch', env.ITERM_SESSION_ID.split(':').at(-1)]);
  const stop = () => { monitor.kill(); process.exit(); };
  process.on('SIGTERM', stop);
  process.on('SIGHUP', stop);
  let last;
  for await (const line of createInterface({ input: monitor.stdout })) {
    if (!line.startsWith('"')) continue;
    const title = JSON.parse(line);
    const prefix = title && threadPrefix(title);
    if (!prefix || prefix === last) continue;
    last = prefix;
    try { await show(prefix, true); } catch (error) { console.error(error.message); }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] === '--watch') {
      await watch();
    } else {
      if (!uuid.test(env.CODEX_THREAD_ID)) throw Error('请在 Codex CLI 里用 ! 运行此命令。');
      const count = await show(env.CODEX_THREAD_ID, false);
      if (count === undefined) throw Error('找不到对应的 iTerm2 分屏。');
      console.log(count ? '已发送 ' + count + ' 张图到预览分屏。' : '当前会话的助手回复中没有 Mermaid 代码块。');
    }
  } catch (error) {
    console.error('FlowPop:', error.message);
    process.exitCode = 1;
  }
}
