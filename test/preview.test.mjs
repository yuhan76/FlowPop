import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import childProcess, { spawnSync } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { fileURLToPath } from 'node:url';
import { collect, diagrams, preview, threadPrefix, matchingPane } from '../plugins/mermaid-preview/hooks/stop.mjs';
import { clickRules, diagramAt, diagramIndex, smartMatch } from '../plugins/mermaid-preview/hooks/clicks.mjs';
import { imageCache } from '../plugins/mermaid-preview/cache.mjs';
import { render, renderer } from '../plugins/mermaid-preview/render.mjs';
import { replyPane } from '../plugins/mermaid-preview/hooks/terminal.mjs';
import { transcript } from '../history.mjs';
import { resolveThread } from '../resume.mjs';

const markdown = readFileSync(new URL('example.md', import.meta.url), 'utf8');
const session = { TERM_PROGRAM: 'iTerm.app', ITERM_SESSION_ID: 'w1t0p0:00000000-0000-0000-0000-000000000000' };

test('只提取 Mermaid 代码块，保留顺序和中文，忽略外层示例代码', () => {
  const sample = '~~~~markdown\n' + markdown + '\n~~~~\n\n';
  const blocks = diagrams(sample + markdown + '\n> ~~~Mermaid\n> graph TD\n> A-->B\n> ~~~\n');
  assert.equal(blocks.length, 2);
  assert.match(blocks[0], /发现问题与风险/);
  assert.equal(blocks[1], 'graph TD\nA-->B');
});

test('普通回复、非 iTerm2、tmux 和无效会话不创建分屏', async () => {
  const event = { last_assistant_message: markdown };
  assert.equal(await preview({ last_assistant_message: '讨论 Mermaid，无代码块' }, session), 0);
  assert.equal(await preview({ last_assistant_message: null }, session), 0);
  assert.equal(await preview(event, { ...session, TERM_PROGRAM: 'other' }), undefined);
  assert.equal(await preview(event, { ...session, TMUX: 'tmux' }), undefined);
  assert.equal(await preview(event, { ...session, ITERM_SESSION_ID: '../bad' }), undefined);
});

test('恢复当前会话时倒序读取助手消息，跳过回滚、重复、用户和工具内容', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'mermaid-history-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'history.jsonl');
  const event = { hook_event_name: 'SessionStart', session_id: 'one', transcript_path: file };
  const code = name => '~~~mermaid\ngraph TD\n' + name + '\n~~~';
  const reply = (text, role = 'assistant', type = 'message') => ({
    type: 'response_item', payload: { type, role, content: [{ type: 'output_text', text }] }
  });
  const start = { type: 'event_msg', payload: { type: 'task_started' } };
  const lines = [
    { type: 'session_meta', payload: { id: 'one' } },
    start, reply(code('old')), reply(code('ignored'), 'user'),
    reply(code('ignored'), 'assistant', 'function_call_output'),
    start, reply(code('new') + '\n' + code('second')), reply(code('new')),
    start, reply(code('removed')),
    { type: 'event_msg', payload: { type: 'thread_rolled_back', num_turns: 1 } }
  ];
  writeFileSync(file, lines.map(item => JSON.stringify(item)).join('\n') + '\n{"mermaid":');
  const expected = ['graph TD\nnew', 'graph TD\nsecond', 'graph TD\nold'];
  assert.deepEqual(await collect(event), expected);
  assert.deepEqual(await collect({ ...event, session_id: 'other' }), []);
  const stop = { ...event, hook_event_name: 'Stop', last_assistant_message: code('current') };
  assert.deepEqual(await collect(stop), ['graph TD\ncurrent', ...expected]);
  assert.deepEqual(await collect({ ...stop, last_assistant_message: '无图' }), []);
  assert.deepEqual(await collect({ ...stop, transcript_path: file + '.missing' }), ['graph TD\ncurrent']);
});

test('Stop 命令对无图回复只返回空 JSON', () => {
  const path = fileURLToPath(new URL('../plugins/mermaid-preview/hooks/stop.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [path], {
    env: session, input: JSON.stringify({ last_assistant_message: '普通回复' }), encoding: 'utf8'
  });
  assert.equal(result.status, 0);
  assert.deepEqual(JSON.parse(result.stdout), {});
});

test('超宽原图纵向排版，单张语法错误不影响下一张时序图', async () => {
  const delivered = [];
  const [flow, broken, sequence] = await render([
    ...diagrams(markdown), 'graph TD\nA[', 'sequenceDiagram\n用户->>Codex: 预览'
  ], (_, image) => delivered.push(image));
  assert.deepEqual(delivered, [flow, broken, sequence]);
  assert.equal(flow.toString('ascii', 1, 4), 'PNG');
  assert.ok(flow.readUInt32BE(16) < flow.readUInt32BE(20));
  assert.equal(broken, null);
  assert.equal(sequence.toString('ascii', 1, 4), 'PNG');
});

test('标题截断时只接受唯一的本地记录，多个匹配时跳过', t => {
  const dir = mkdtempSync(join(tmpdir(), 'mermaid-title-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const id = '12345678-1234-1234-1234-123456789abc';
  const prefix = threadPrefix(id.slice(0, 29) + '... | 项目');
  assert.equal(prefix, id.slice(0, 29));
  assert.equal(threadPrefix('标题 ' + id), undefined);
  assert.equal(threadPrefix(id + ' | 项目'), id);
  const path = join(dir, 'rollout-2026-' + id + '.jsonl');
  writeFileSync(path, '');
  assert.deepEqual(transcript(dir, prefix), { session_id: id, transcript_path: path });
  writeFileSync(join(dir, 'rollout-2026-' + id.slice(0, -1) + 'd.jsonl'), '');
  assert.equal(transcript(dir, prefix), undefined);
  assert.equal(transcript(dir, '*'), undefined);
});

test('后台 iTerm2 ID 过期时匹配当前会话，不把图送到其他 Codex 分屏', () => {
  const id = '12345678-1234-1234-1234-123456789abc';
  const origin = { id: 'a', formatted: 'codex|00000000-0000-0000-0000-00000... | 其他' };
  const current = { id: 'b', formatted: 'codex|' + id.slice(0, 29) + '... | 当前' };
  assert.equal(matchingPane([origin, current], id, 'a'), 'b');
  assert.equal(matchingPane([origin], id, 'a'), undefined);
  assert.equal(matchingPane([current, { ...current, id: 'c' }], id, 'a'), undefined);
  const ordinary = { id: 'a', formatted: 'codex|普通标题' };
  assert.equal(matchingPane([ordinary], id, 'a'), 'a');
  assert.equal(matchingPane([ordinary, { ...ordinary, id: 'b', thread: id }], id, 'a'), 'b');
  assert.equal(matchingPane([{ ...ordinary, thread: 'other' }], id, 'a'), undefined);
});

test('原生 Codex 同名分屏按本次回复和 TTY 定位，跳过歧义、旧日志和不完整回复', async t => {
  const home = mkdtempSync(join(tmpdir(), 'mermaid-tui-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const dir = join(home, 'log/tui');
  mkdirSync(dir, { recursive: true });
  const sessions = ['a', 'b'].map((id, i) => ({ id, tty: '/dev/ttys00' + i, formatted: 'codex|同名项目' }));
  const files = sessions.map(({ id, tty }, i) => 'p' + (100 + i) + '\nf0\nn' + tty + '\nf16\nn' + join(dir, id + '.1.log')).join('\n');
  const delta = text => '2026-12-29T09:50:30Z TRACE push_delta: ' + JSON.stringify(text) + '\n';
  const reply = '中文 "图"\n' + markdown;
  const log = delta(reply.slice(0, 2)) + delta(reply.slice(2)) + 'DEBUG ConsolidateAgentMessage\n';
  const lookup = () => replyPane(sessions, reply, home, files);
  const a = join(dir, 'a.1.log'), b = join(dir, 'b.1.log');
  writeFileSync(a, log + delta('另一个回复'));
  writeFileSync(b, log);
  assert.equal(await lookup(), 'b');
  writeFileSync(a, log);
  assert.equal(await lookup(), undefined);
  utimesSync(a, 1, 1);
  assert.equal(await lookup(), 'b');
  writeFileSync(b, delta(markdown));
  assert.equal(await lookup(), undefined);
});

test('点击独有的源码行或换行前的节点，重复标题不匹配，历史顺序改变后仍指向同一张图', () => {
  const first = 'flowchart LR\nA[中文 (1) + $] --> B[共享节点]';
  const second = 'flowchart LR\nA[另一个节点] --> B[共享节点]';
  const rules = clickRules([first, second]);
  const matches = text => rules.filter(([pattern]) => new RegExp(pattern).test(text)).map(([, hash]) => hash);
  assert.equal(matches('flowchart LR').length, 0);
  assert.equal(matches('B[共享节点]').length, 0);
  assert.equal(matches('This Mermaid diagram').length, 0);
  assert.equal(matches(' A[中文 (1) + $] --> B[').length, 1);
  const [key] = matches('A[另一个节点]   --> B[共享节点]');
  assert.equal(diagramIndex([first, second], key), 1);
  assert.equal(diagramIndex([second, first], key), 0);
  assert.equal(diagramIndex([first], key), -1);
  assert.match("This Mermaid diagram doesn't fit", new RegExp(clickRules([first])[0][0]));
});

test('重开时复用私有图片缓存，淘汰旧图并限制文件数', t => {
  const dir = mkdtempSync(join(tmpdir(), 'mermaid-cache-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cache = imageCache(dir);
  const bytes = Buffer.from('test');
  cache.put('one', bytes);
  assert.deepEqual(imageCache(dir).get('one'), bytes);
  assert.equal(cache.get('other'), undefined);
  const folder = join(dir, 'png-v1');
  const file = join(folder, readdirSync(folder)[0]);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  utimesSync(file, 1, 1);
  assert.equal(imageCache(dir).get('one'), undefined);
  for (let i = 0; i < 12; i++) cache.put(String(i), bytes);
  assert.equal(readdirSync(folder).length, 8);
});

test('Codex 已绘制字符框时点击节点文字，多图共用文字不跳错页', () => {
  const blocks = ['flowchart LR\nA[真实 Trace<br/>代码和文档] --> B{是否有效提升}\nB --> C[共享步骤]',
    'flowchart TB\nF[验证评测规则] --> G[执行评测]\nG --> H[共享步骤]'];
  const match = line => clickRules(blocks).filter(([expr]) => new RegExp(expr).test(line))
    .map(([, hash]) => diagramIndex(blocks, hash));
  assert.deepEqual(match('│ 执行评测     │'), [1]);
  assert.deepEqual(match('│ 代码和文档 │'), [0]);
  assert.deepEqual(match('│ 是否有效提升 │'), [0]);
  assert.deepEqual(match('│ 共享步骤 │'), []);
  assert.deepEqual(match('F --> G[执行评测]'), [1]);
});

test('原生 resume 使用完整 UUID，切换后校验标题和恢复时间，不把 /new 当作旧会话', t => {
  const home = mkdtempSync(join(tmpdir(), 'mermaid-resume-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const first = '11111111-1111-1111-1111-111111111111';
  const next = '22222222-2222-2222-2222-222222222222';
  const title = '同名会话 | work';
  const cmd = 'codex resume ' + first;
  const dir = join(home, 'tui-thread-reference-capabilities');
  mkdirSync(dir);
  writeFileSync(join(home, 'session_index.jsonl'), [first, next].map(id =>
    JSON.stringify({ id, thread_name: '同名会话' })).join('\n') + '\n{');
  assert.equal(resolveThread(home, title, 'codex'), undefined);
  assert.equal(resolveThread(home, title, 'codex', Date.now(), next), undefined);
  assert.equal(resolveThread(home, title, cmd), first);
  assert.equal(resolveThread(home, 'work', cmd), undefined);
  writeFileSync(join(dir, next), '');
  assert.equal(resolveThread(home, title, 'codex'), next);
  assert.equal(resolveThread(home, title, cmd), next);
  assert.equal(resolveThread(home, '其他项目 | work', cmd), undefined);
  assert.equal(resolveThread(home, title, 'codex', Date.now() + 30000), undefined);
  writeFileSync(join(dir, first), '');
  assert.equal(resolveThread(home, title, 'codex'), undefined);
});

test('浅色节点不会继承白字，深色节点也不会被指定成黑字', async () => {
  const graph = 'flowchart TD\nA[预训练 Pre-training] --> B[模型评测]\n';
  const [auto, readable, lowContrast] = await render([
    graph + 'style A fill:#dbeafe',
    graph + 'style A fill:#dbeafe,color:#0a1324\nstyle B color:#f5f9ff',
    graph + 'style A fill:#dbeafe,color:#fff\nstyle B color:#000'
  ]);
  assert.ok(auto?.length);
  assert.ok(auto.equals(readable) && auto.equals(lowContrast));
});

test('快速重开时新旧预览各自收图，复用时只更新当前分屏', async t => {
  const data = mkdtempSync(join(tmpdir(), 'mermaid-reopen-'));
  const env = { ...session, PLUGIN_DATA: data };
  const dir = join(data, session.ITERM_SESSION_ID.split(':')[1]);
  const blocks = diagrams(markdown);
  imageCache(data).put(blocks[0], Buffer.from('cached'));
  const original = childProcess.execFile;
  t.after(() => {
    childProcess.execFile = original;
    syncBuiltinESMExports();
    rmSync(data, { recursive: true, force: true });
  });
  let target;
  childProcess.execFile = (cmd, [, , command, token], options, done) => {
    assert.equal(cmd, '/usr/bin/osascript');
    assert.ok(command.includes(join(dir, token + '.json')));
    done(null, { stdout: target ?? token });
  };
  syncBuiltinESMExports();
  const send = () => preview({ last_assistant_message: markdown + '\n~~~mermaid\ngraph TD\nX-->Y\n~~~' }, env);
  assert.equal(await send(), 1);
  const [old] = readdirSync(dir);
  await send();
  const current = readdirSync(dir).find(name => name !== old);
  assert.ok(current);
  target = current.slice(0, -5);
  rmSync(join(dir, current));
  await send();
  for (const name of [old, current]) {
    assert.deepEqual(JSON.parse(readFileSync(join(dir, name))).blocks, blocks);
  }
  target = '../bad';
  assert.equal(await send(), undefined);
  assert.equal(readdirSync(dir).length, 2);
});

test('分组按标题行数留白，嵌套分组增加间距，普通流程图不受影响', async () => {
  const flow = 'flowchart TD\nA[输入] --> B\n';
  const group = 'subgraph G[预训练]\nB[训练数据] --> C[基础模型]\nend\n';
  const style = 'style G fill:#eff6ff,stroke:#2563eb';
  const plain = flow + 'B --> C';
  const [before, single, multi, nested, after] = await render([
    plain, flow + group + style, flow + group.replace('预训练', '预训练<br/>Pre-training') + style,
    flow + 'subgraph outer[总体流程]\n' + group + 'C --> D\nend', plain
  ]);
  const height = png => png.readUInt32BE(20);
  assert.ok(height(multi) >= height(single) + 2 * 25);
  assert.ok(height(nested) > height(single));
  assert.equal(height(before), height(after));
});

test('放大、还原和调整宽度时先清除旧图的滚动历史，左右键不翻页', t => {
  const data = mkdtempSync(join(tmpdir(), 'mermaid-scroll-'));
  t.after(() => rmSync(data, { recursive: true, force: true }));
  const dir = join(data, 'view');
  mkdirSync(dir);
  const file = join(dir, 'preview.json');
  writeFileSync(file, JSON.stringify({ blocks: ['first', 'second'], index: 1 }));
  const cache = imageCache(data);
  cache.put('first', Buffer.from('A'));
  cache.put('second', Buffer.from('B'));
  const viewer = new URL('../plugins/mermaid-preview/viewer.mjs', import.meta.url);
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    process.stdin.setRawMode = () => {};
    process.stdout.columns = 80;
    process.stdout.rows = 25;
    await import(${JSON.stringify(viewer.href)});
    for (const key of ['w', '\\x1b[D', '\\x1b[C', 'w']) process.stdin.emit('data', key);
    process.stdout.emit('resize');
    process.stdin.emit('data', 'q');
  `, 'viewer', file], { encoding: 'utf8', timeout: 3000 });
  assert.equal(result.status, 0, result.stderr);
  const frames = result.stdout.split('\x1b[2J\x1b[3J\x1b[H').slice(1);
  assert.deepEqual(frames.map(frame => frame.match(/height=(\w+);/)?.[1]), ['22', 'auto', '22', '22']);
  for (const frame of frames) {
    assert.ok(frame.includes(';size=1:Qg=='));
    assert.doesNotMatch(frame, /←|→|2\/2/);
  }
});

test('点击重复标题、缩进、箭头、空白单元格和跨图同名词时按整段源码定位', () => {
  const first = 'flowchart LR\nA[训练题目] --> B[当前模型]\nB --> C3[回答 3]\n\nC1 --> D[Reward 计算]\nC3 --> D\nF --> B';
  const second = 'flowchart LR\nA[训练题目] --> B[Agent 执行任务]\nB --> D[Reward]\nF --> B';
  const blocks = [second, first];
  const lines = first.split('\n').map(line => '  ' + line.replaceAll(' ', '\0'));
  for (const [row, line] of lines.entries()) {
    assert.equal(diagramAt(blocks, lines, row), 1);
    for (let column = 0; column < line.length; column++) {
      assert.equal(smartMatch(blocks, 0, { lines, row, column }), false);
    }
  }
  assert.equal(diagramAt(blocks, ['flowchart LR'], 0), -1);
  assert.equal(diagramAt(blocks, ['普通回复', '', 'F --> B'], 1), -1);
  assert.equal(smartMatch(blocks, 1, { lines: ['C3 --> D'], row: 0, column: 4 }), true);
});

test('字符框的边线、空白和重复训练题目跟随同一组节点，不能串到相邻图表', () => {
  const blocks = ['flowchart TD\nA[训练题目] --> B[当前模型]', 'flowchart TD\nA[训练题目] --> B[Agent 执行任务]'];
  const rows = ['┌───────────────┐', '│ 训练题目      │', '└───────────────┘──┐',
    '                  │', '┌───────────────┐  │', '│ Agent\0执行任务├◄─┘', '└───────────────┘'];
  const context = ['│ 当前模型 │', '正文', ...rows, '', '│ 当前模型 │'];
  rows.forEach((_, i) => assert.equal(diagramAt(blocks, context, i + 2), 1));
  assert.equal(diagramAt(blocks, rows.slice(0, 3), 0), -1);
  assert.equal(diagramAt(blocks, context, 1), -1);
});

test('增量索引只保存偏移，追加中文、回滚、半条记录、替换文件和损坏的索引均可恢复', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'mermaid-index-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'session.jsonl');
  const event = { hook_event_name: 'SessionStart', session_id: 'one', transcript_path: file };
  const get = () => collect(event, dir);
  const meta = JSON.stringify({ type: 'session_meta', payload: { id: 'one' } }) + '\r\n';
  const start = '{"type":"event_msg","payload":{"type":"task_started"}}\n';
  const reply = name => JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'assistant',
    content: [{ type: 'output_text', text: '~~~mermaid\ngraph TD\n' + name + '\n~~~' }] } }) + '\n';
  const append = text => writeFileSync(file, text, { flag: 'a' });
  writeFileSync(file, meta + start + reply('私有中文😀'));
  const first = 'graph TD\n私有中文😀';
  assert.deepEqual(await get(), [first]);
  const folder = join(dir, 'index-v1');
  const index = join(folder, readdirSync(folder)[0]);
  assert.equal(statSync(index).mode & 0o777, 0o600);
  assert.doesNotMatch(readFileSync(index, 'utf8'), /私有中文|graph/);
  append(start + reply('新图').slice(0, -5));
  assert.deepEqual(await get(), [first]);
  append(reply('新图').slice(-5));
  assert.deepEqual(await get(), ['graph TD\n新图', first]);
  assert.deepEqual(await get(), ['graph TD\n新图', first]);
  append('{"type":"event_msg","payload":{"type":"thread_rolled_back","num_turns":1}}\n');
  assert.deepEqual(await get(), [first]);
  writeFileSync(index, '{');
  assert.deepEqual(await get(), [first]);
  writeFileSync(file, meta + start + reply('替换'));
  assert.deepEqual(await get(), ['graph TD\n替换']);
  writeFileSync(file, '');
  assert.deepEqual(await get(), []);
});

test('源码跨行、空白、重复标题和边界只命中所在区域', () => {
  const blocks = ['flowchart TD\nA[执行任务] --> B[模型一]\nB --> C', 'flowchart TD\nA[执行任务] --> B[模型二]\nB --> C'];
  const rows = ['前言', 'This Mermaid diagram does not fit', 'flowchart TD', 'A[执', '行任务] --', '> B[模型', '二]', '', '', 'B --> C', '', '正文', ...blocks[0].split('\n')];
  for (let i = 1; i <= 9; i++) assert.equal(diagramAt(blocks, rows, i), 1, '行 ' + i);
  for (const i of [0, 10, 11]) assert.equal(diagramAt(blocks, rows, i), -1);
  assert.equal(diagramAt(blocks, rows, 12), 0);
  assert.equal(diagramAt(blocks, ['A[执行任务] --> B[模型'], 0), -1);
});

test('长字符图、跨行节点和框内空白都可以定位，同名框不猜测', () => {
  const blocks = ['graph TD\nA[训练题目] --> B[Agent 执行任务]', 'graph TD\nA[训练题目] --> C[评分]'];
  const rows = ['┌─────┐', '│ 训练题目 │', '└──┬──┘', ...Array(85).fill('   │'), '   ↓',
    '┌─────┐', '│ Agent 执 │', '│ 行任务 ├◄─┘', '', '│     │', '└─────┘'];
  for (const i of [0, 1, 45, 88, 91, 92, 93, 94]) assert.equal(diagramAt(blocks, rows, i), 0);
  assert.equal(diagramAt(blocks, rows.slice(0, 85), 1), -1);
});

test('恢复只预渲染最近三张，已有缓存不覆盖，语法错误不影响其余图', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'mermaid-warm-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cache = imageCache(dir);
  const blocks = ['graph TD\nA-->B', 'graph TD\nA[', 'graph TD\nB-->C', 'graph TD\nC-->D'];
  cache.put(blocks[0], Buffer.from('already'));
  await cache.preload(blocks);
  assert.equal(cache.get(blocks[0]).toString(), 'already');
  assert.equal(cache.get(blocks[1]), undefined);
  assert.equal(cache.get(blocks[2]).toString('ascii', 1, 4), 'PNG');
  assert.equal(cache.get(blocks[3]), undefined);
});

test('长图默认按宽度，宽高改变自动重算，手动 w 优先', t => {
  const dir = mkdtempSync(join(tmpdir(), 'mermaid-size-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'pane'));
  const file = join(dir, 'pane', 'preview.json');
  writeFileSync(file, JSON.stringify({ blocks: ['tall'] }));
  const png = Buffer.alloc(24);
  png.writeUInt32BE(900, 16);
  png.writeUInt32BE(2600, 20);
  imageCache(dir).put('tall', png);
  const viewer = new URL('../plugins/mermaid-preview/viewer.mjs', import.meta.url);
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    process.stdin.setRawMode = () => {};
    process.stdout.columns = 80;
    process.stdout.rows = 25;
    await import(${JSON.stringify(viewer.href)});
    for (const rows of [80, 30]) {
      process.stdout.rows = rows;
      process.stdout.emit('resize');
    }
    process.stdin.emit('data', 'w');
    process.stdout.emit('resize');
    process.stdin.emit('data', 'q');
  `, 'viewer', file], { encoding: 'utf8', timeout: 3000 });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual([...result.stdout.matchAll(/height=(\w+);/g)].map(m => m[1]), ['auto', '77', 'auto', '27', '27']);
});

test('同一分屏复用 WebKit，空闲释放后可以再次出图', async t => {
  const original = childProcess.spawn;
  const children = [];
  childProcess.spawn = (...args) => {
    const child = original(...args);
    children.push(child);
    return child;
  };
  syncBuiltinESMExports();
  const worker = renderer(60);
  t.after(() => {
    worker.close();
    childProcess.spawn = original;
    syncBuiltinESMExports();
  });
  assert.ok(await worker.next('flowchart TD\nA-->B'));
  assert.ok(await worker.next('flowchart TD\nC-->D'));
  assert.equal(children.length, 1);
  await new Promise(resolve => children[0].once('close', resolve));
  assert.ok(await worker.next('flowchart TD\nB-->A'));
  assert.equal(children.length, 2);
});
