#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { version } = JSON.parse(readFileSync(new URL('package.json', import.meta.url)));
const args = process.argv.slice(2);
if (args.length === 1 && args[0] === '--version') {
  console.log(version);
} else if (args.length && (args.length !== 1 || args[0] !== 'install')) {
  console.log('用法：flowpop [install] | --version | --help');
  if (args.length !== 1 || args[0] !== '--help') process.exitCode = 1;
} else {
  // iTerm2 会在重启时重新运行 watch.py，不能引用 npx 的临时目录。
  const base = join(homedir(), '.local', 'share');
  const root = join(base, 'FlowPop');
  const archive = fileURLToPath(new URL('site/FlowPop.zip', import.meta.url));
  const existing = lstatSync(root, { throwIfNoEntry: false });
  if (existing && (!existing.isDirectory() || existsSync(join(root, '.git')) ||
      !existsSync(join(root, 'plugins/mermaid-preview/.codex-plugin/plugin.json')))) {
    console.error('目录已被占用，无法安装到 ' + root);
    process.exit(1);
  }
  let tmp;
  try {
    mkdirSync(base, { recursive: true });
    tmp = mkdtempSync(join(base, '.flowpop-'));
    execFileSync('/usr/bin/ditto', ['-x', '-k', archive, tmp], { stdio: 'inherit' });
    execFileSync('/bin/bash', ['install.sh', '--npx'], { cwd: join(tmp, 'FlowPop'), stdio: 'inherit' });
  } catch (error) {
    console.error('FlowPop 安装失败，请检查上方的错误信息。');
    if (!error.status) console.error(error.message);
    process.exitCode = error.status || 1;
  } finally {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  }
}
