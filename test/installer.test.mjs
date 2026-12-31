import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, realpathSync, writeFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('npm 入口与下载包版本一致，安装时不覆盖同名目录', t => {
  const cwd = new URL('../', import.meta.url);
  const { version } = JSON.parse(readFileSync(new URL('package.json', cwd)));
  const home = mkdtempSync(join(tmpdir(), 'flowpop-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const target = join(home, '.local/share/FlowPop');
  mkdirSync(target, { recursive: true });
  const options = { cwd, env: { ...process.env, HOME: home }, encoding: 'utf8' };
  assert.equal(execFileSync(process.execPath, ['flowpop.mjs', '--version'], options).trim(), version);
  const zip = 'site/FlowPop.zip';
  for (const file of ['install.sh', 'find-codex.sh', 'codex-mermaid', 'register.mjs', 'iterm-integration.sh', 'plugins/mermaid-preview/hooks/iterm_bridge.py', 'plugins/mermaid-preview/hooks/screen.mjs', 'resume.mjs', 'watch.py']) {
    assert.equal(execFileSync('unzip', ['-p', zip, 'FlowPop/' + file], options), readFileSync(new URL(file, cwd), 'utf8'));
  }
  const blocked = spawnSync(process.execPath, ['flowpop.mjs'], options);
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /目录已被占用/);
  assert.deepEqual(readdirSync(target), []);
});

test('Node.js 版本过低时，npx 预检失败且不覆盖旧文件', t => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'FlowPop 旧版本 ')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const base = join(home, '.local/share');
  const root = join(base, 'FlowPop');
  const manifest = join(root, 'plugins/mermaid-preview/.codex-plugin');
  mkdirSync(manifest, { recursive: true });
  writeFileSync(join(manifest, 'plugin.json'), '{}');
  writeFileSync(join(root, 'install.sh'), 'previous');
  writeFileSync(join(home, 'node'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const result = spawnSync(process.execPath, ['flowpop.mjs'], {
    cwd: new URL('../', import.meta.url), encoding: 'utf8',
    env: { ...process.env, HOME: home, CODEX_HOME: join(home, '.codex'), PATH: home + ':' + process.env.PATH }
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Node.js 20/);
  assert.equal(readFileSync(join(root, 'install.sh'), 'utf8'), 'previous');
  assert.deepEqual(readdirSync(base), ['FlowPop']);
});

test('官网和 README 用同一条命令安装默认分支，只在安装指南提供下载', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const command = 'npx github:yuhan76/FlowPop';
  const page = read('site/index.html');
  assert.ok(read('README.md').split('\n').includes(command));
  assert.ok(page.includes('<code>' + command + '</code>'));
  assert.equal(page.match(/<a[^>]+href="FlowPop\.zip" download/g)?.length, 1);
  assert.doesNotMatch(page.match(/<main>[^]*?<\/main>/)[0], /FlowPop\.zip/);
  assert.match(page.match(/<dialog id="install"[^]*?<\/dialog>/)[0], /href="FlowPop\.zip" download/);
  assert.doesNotMatch(page, /复制命令|在 iTerm2 中安装/);
  assert.ok(JSON.parse(read('package.json')).files.includes('site/FlowPop.zip'));
});

test('安装和启动共用 Codex 路径，优先 PATH，再找用户目录和独立安装包', t => {
  const cwd = new URL('../', import.meta.url);
  const home = mkdtempSync(join(tmpdir(), 'FlowPop 安装 '));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { ...process.env, HOME: home, CODEX_HOME: join(home, 'state'), PATH: join(home, 'bin') };
  for (const dir of ['state/packages/standalone/current/bin', '.local/bin', 'bin']) {
    const cli = join(home, dir, 'codex');
    mkdirSync(join(home, dir), { recursive: true });
    writeFileSync(cli, '#!/bin/sh\nprintf "%s" "$0"\n', { mode: 0o755 });
    const options = { cwd, env, encoding: 'utf8' };
    assert.equal(execFileSync('/bin/bash', ['find-codex.sh'], options).trim(), cli);
    assert.equal(execFileSync('./codex-mermaid', ['--version'], options), cli);
  }
});

test('没有 Codex 时仅注册通用监听，不运行其他 CLI 或写入 .codex', t => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'FlowPop 无 Codex ')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const stage = join(home, 'stage'), dest = join(home, 'FlowPop');
  mkdirSync(stage);
  cpSync(new URL('../register.mjs', import.meta.url), join(stage, 'register.mjs'));
  writeFileSync(join(stage, 'iterm-integration.sh'), '#!/bin/sh\npwd > enabled\n', { mode: 0o755 });
  const result = spawnSync(process.execPath, ['register.mjs', '', stage, dest],
    { cwd: stage, env: { HOME: home, PATH: home }, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(join(dest, 'enabled'), 'utf8').trim(), dest);
  assert.deepEqual(readdirSync(home), ['FlowPop']);
});

test('本地市场迁移保留旧目录，重装幂等，失败回滚，拒绝替换共享市场', t => {
  if (spawnSync('codex', ['--version']).error?.code === 'ENOENT') return t.skip('需本机 Codex CLI');
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'flowpop-test-')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { ...process.env, HOME: home, CODEX_HOME: join(home, 'state') };
  mkdirSync(env.CODEX_HOME);
  const old = join(home, '源码 目录');
  const root = join(home, 'FlowPop');
  const manifest = '.agents/plugins/marketplace.json';
  for (const dir of [old, root]) {
    for (const item of [manifest, 'plugins/mermaid-preview/.codex-plugin', 'plugins/mermaid-preview/hooks', 'register.mjs']) {
      cpSync(new URL('../' + item, import.meta.url), join(dir, item), { recursive: true });
    }
    writeFileSync(join(dir, 'iterm-integration.sh'), '#!/bin/sh\nprintf "%s" "$1" > previous\n', { mode: 0o755 });
  }
  const install = cwd => spawnSync(process.execPath, ['register.mjs'], { cwd, env, encoding: 'utf8' });
  const current = () => JSON.parse(execFileSync('codex', ['plugin', 'list', '-m', 'mermaid-local', '--json'], { cwd: home, env })).installed[0].marketplaceSource.source;
  for (const [cwd, previous] of [[old, ''], [root, old], [root, '']]) {
    const result = install(cwd);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(current(), cwd);
    assert.equal(readFileSync(join(cwd, 'previous'), 'utf8'), previous);
  }
  // 模拟已更新插件但监听安装失败，检查旧版文件、依赖和注册信息。
  const stage = join(home, 'stage');
  cpSync(root, stage, { recursive: true });
  const dependency = 'plugins/mermaid-preview/node_modules';
  for (const dir of [root, stage]) {
    mkdirSync(join(dir, dependency), { recursive: true });
    writeFileSync(join(dir, dependency, 'marker'), dir);
  }
  writeFileSync(join(root, 'custom'), 'keep');
  writeFileSync(join(stage, 'iterm-integration.sh'), '#!/bin/sh\nexit 23\n');
  const update = () => spawnSync(process.execPath, ['register.mjs', 'codex', stage, root],
    { cwd: stage, env, encoding: 'utf8' });
  assert.notEqual(update().status, 0);
  assert.equal(readFileSync(join(root, dependency, 'marker'), 'utf8'), root);
  assert.equal(readFileSync(join(root, 'custom'), 'utf8'), 'keep');
  assert.equal(current(), root);
  assert.equal(readdirSync(home).some(name => name.startsWith('.flowpop-backup-')), false);
  assert.equal(install(root).status, 0);
  writeFileSync(join(stage, 'iterm-integration.sh'), '#!/bin/sh\nexit 0\n');
  const retry = update();
  assert.equal(retry.status, 0, retry.stderr);
  assert.equal(readFileSync(join(root, dependency, 'marker'), 'utf8'), stage);
  assert.equal(readFileSync(join(root, 'custom'), 'utf8'), 'keep');
  const file = join(old, manifest);
  const data = JSON.parse(readFileSync(file));
  writeFileSync(file, JSON.stringify({ ...data, name: 'mermaid-local', plugins: [] }));
  assert.notEqual(install(old).status, 0);
  assert.equal(current(), root);
  data.plugins.push({ ...data.plugins[0], name: 'another-plugin' });
  writeFileSync(join(root, manifest), JSON.stringify(data));
  assert.match(install(old).stderr, /已保留原配置/);
  assert.equal(current(), root);
});

test('非默认目录的 iTerm2 缺少 it2 或不支持会话列表时，改用 Python API', t => {
  const dir = mkdtempSync(join(tmpdir(), 'FlowPop 旧版 '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const script = join(dir, 'hooks/iterm_bridge.py');
  cpSync(new URL('../plugins/mermaid-preview/hooks/iterm_bridge.py', import.meta.url), script);
  const app = join(dir, 'iTerm2.app');
  const utilities = join(app, 'Contents/Resources/utilities');
  mkdirSync(utilities, { recursive: true });
  mkdirSync(join(dir, 'python'));
  writeFileSync(join(dir, 'python/iterm2.py'), `
from types import SimpleNamespace as Obj
import asyncio, json
def run_until_complete(main):
    asyncio.run(main(None))
async def async_get_app(connection):
    return Obj(windows=[Obj(tabs=[Obj(tab_id='1',sessions=[Obj(session_id='pane')])])])
async def async_variable(connection, sid, gets):
    variables = {'tty':'/dev/ttys001','user.mermaidThread':'thread','jobName':'codex','terminalWindowName':'项目 | 任务'}
    return Obj(variable_response=Obj(values=[json.dumps(variables.get(k)) for k in gets]))
rpc = Obj(async_variable=async_variable)
`);
  const run = mode => execFileSync('/usr/bin/python3', ['-IB', '-c', `
import sys, subprocess, runpy
app = sys.argv[1]
check = subprocess.check_output
subprocess.check_output = lambda cmd, **kw: app if cmd[0] == '/usr/bin/osascript' else check(cmd, **kw)
sys.argv = sys.argv[2:]
runpy.run_path(sys.argv[0], run_name='__main__')
`, app, script, mode], { encoding: 'utf8' });
  run('--check');
  const expected = [{ id: 'pane', tab_id: '1', tty: '/dev/ttys001', formatted: '||thread|codex|项目 | 任务' }];
  assert.deepEqual(JSON.parse(run('--list')), expected);
  writeFileSync(join(utilities, 'it2'), '#!/bin/sh\necho "[{}]"\n', { mode: 0o755 });
  assert.deepEqual(JSON.parse(run('--list')), expected);
});
