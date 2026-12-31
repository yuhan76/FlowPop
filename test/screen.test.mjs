import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { screenDiagram } from '../plugins/mermaid-preview/hooks/screen.mjs';
import { claudeTranscript } from '../resume.mjs';
import { collect } from '../plugins/mermaid-preview/hooks/stop.mjs';
import { render } from '../plugins/mermaid-preview/render.mjs';

const click = (lines, row) => screenDiagram({lines, row});
const id = '12345678-1234-1234-1234-123456789000';
const code = 'flowchart LR\nA[输入] --> B[输出]';
const fence = '\x60\x60\x60';

test('不依赖进程名，定位代码块、行号、软折行和相邻图', () => {
  const lines = ['● ' + fence + 'mermaid', '│ 1 │ flowchart LR │', '│ 2 │ A[输入] --> B[输出] │', fence,
    'unrelated text', '✦ sequenceDiagram', 'Alice->>Bob: Ping', 'Bob-->>Alice: Pong', '$ exit'];
  for (let i=0;i<4;i++) assert.equal(click(lines,i),code);
  assert.equal(click(lines,4),undefined);
  for (let i=5;i<8;i++) assert.equal(click(lines,i),'sequenceDiagram\nAlice->>Bob: Ping\nBob-->>Alice: Pong');
  assert.equal(click(lines,8),undefined);
  const wrapped = ['flowchart LR','A[输','入] --> B[输出]'];
  for (const row of [0,1,2]) assert.equal(screenDiagram({lines:wrapped,wrapped:[false,true,false],row}),code);
  const tree = 'mindmap\n  root\n    child';
  assert.equal(click([fence+'mermaid',...tree.split('\n'),fence],2), tree);
});

test('普通链接、命令、其他语言和断开的字符图不触发预览', () => {
  for (const [text, row] of [['https://example.com/path',0],['ls -l | grep name',0],
    [fence+'js\nx --> y\n'+fence,1],['┌───┐   ┌───┐\n│ A │   │ B │\n└───┘   └───┘',1],
    ['flowchart LR\nA --> B\n\n$ git status',2],['flowchart TD',0]]) {
    assert.equal(click(text.split('\n'),row), undefined);
  }
});

test('Unicode 分支、横向 ASCII 方框和箭头链实际渲染',async () => {
  const branch = ['    ┌───┐','    │ A │','    └─┬─┘','  ┌───┴───┐','  ↓       ↓','┌────┐  ┌────┐','│保存│  │退出│','└────┘  └────┘'];
  const boxes = click(branch,3);
  for (const row of branch.keys()) assert.equal(click(branch,row),boxes);
  assert.match(boxes,/N0 --> N1/);
  assert.match(boxes,/N0 --> N2/);
  assert.match(boxes,/保存/);
  const ascii = click(['+---+   +---+','| A |-->| B |','+---+   +---+'],1);
  const vertical = click(['Input','↓','Reply','↓','End'],1);
  const inline = click(['[Input] -> [Reply] -> [End]'],0);
  assert.equal(vertical,inline);
  const steps = ['Input -> Reply','Reply -> End','Other -> Block'];
  assert.equal(click(steps,1),vertical);
  assert.equal(click(steps,2),click(steps.slice(2),0));
  assert.match(ascii,/N0 --> N1/);
  for (const png of await render([boxes, ascii, inline])) assert.ok(png?.length > 100);
});

test('Claude Code 只采用当前终端唯一打开的会话，只读助手文本', async t => {
  const home = mkdtempSync(join(tmpdir(),'claude-test-'));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const path = join(home,'projects','sample',id+'.jsonl');
  const files = 'p9\nf0\nn/dev/ttys002\nf9\nn'+path+'\n';
  assert.equal(claudeTranscript(files,'/dev/ttys002',home),path);
  assert.equal(claudeTranscript(files,'/dev/ttys003',home),undefined);
  assert.equal(claudeTranscript(files+files.replace('sample','other'),'/dev/ttys002',home),undefined);
  const source = join(home,id+'.jsonl');
  const row = (role, type, sessionId=id) => JSON.stringify({type:role,sessionId,message:{role,content:[{type,text:fence+'mermaid\n'+code+'\n'+fence}]}});
  writeFileSync(source,[row('user','text'),row('assistant','tool_use'),row('assistant','text','other')].join('\n'));
  const event={hook_event_name:'SessionStart',transcript_path:source,session_id:id,claude:true};
  assert.deepEqual(await collect(event),[]);
  writeFileSync(source,row('assistant','text'));
  assert.deepEqual(await collect(event),[code]);
});

test('通用点击通过 stdin 只传递选中图给现有分屏，不创建 Codex 配置', t => {
  const home = mkdtempSync(join(tmpdir(),'screen-test-'));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const target = '11111111-1111-1111-1111-111111111111';
  execFileSync(process.execPath,['resume.mjs',id,'--at',''],{cwd:new URL('../',import.meta.url),
    env:{HOME:home,PATH:process.env.PATH},input:JSON.stringify({lines:['private',...code.split('\n'),'$ done'],row:2,target})});
  const result=JSON.parse(readFileSync(join(home,'Library/Application Support/FlowPop',id,target+'.json')));
  assert.deepEqual(result.blocks,[code]);
});
