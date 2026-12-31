import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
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
  assert.equal(execFileSync('unzip', ['-p', zip, 'FlowPop/install.sh'], options), readFileSync(new URL('install.sh', cwd), 'utf8'));
  const blocked = spawnSync(process.execPath, ['flowpop.mjs'], options);
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /目录已被占用/);
  assert.deepEqual(readdirSync(target), []);
});

test('官网和 README 用同一条命令安装默认分支，只在命令旁提供下载', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const command = 'npx github:yuhan76/FlowPop';
  const page = read('site/index.html');
  assert.ok(read('README.md').split('\n').includes(command));
  assert.ok(page.includes('<code>' + command + '</code>'));
  assert.equal(page.match(/<a[^>]+href="FlowPop\.zip" download/g)?.length, 1);
  assert.match(page, /class="quick-install">\s*<a [^>]+href="FlowPop\.zip" download/);
  assert.match(page, /<a class="download"[^>]*aria-label="下载[^"]+"[^>]*>\s*<svg[^]*?<\/svg>\s*<\/a>/);
  assert.doesNotMatch(page, /复制命令|在 iTerm2 中安装/);
  assert.ok(JSON.parse(read('package.json')).files.includes('site/FlowPop.zip'));
});
