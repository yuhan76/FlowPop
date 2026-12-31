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
  const zip = 'site/FlowPop-' + version + '.zip';
  assert.equal(execFileSync('unzip', ['-p', zip, 'FlowPop/install.sh'], options), readFileSync(new URL('install.sh', cwd), 'utf8'));
  const blocked = spawnSync(process.execPath, ['flowpop.mjs'], options);
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /目录已被占用/);
  assert.deepEqual(readdirSync(target), []);
});
