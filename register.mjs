import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';

const [, , cli = 'codex', stage, root = process.cwd()] = process.argv;
const market = 'mermaid-local';
const id = 'mermaid-preview@mermaid-local';
const run = (dir, ...args) => execFileSync(cli, ['plugin', ...args], { cwd: dir, stdio: 'inherit' });
const codex = (...args) => run(root, ...args);

function checkOwner(dir) {
  const read = file => JSON.parse(readFileSync(join(dir, file), 'utf8'));
  try {
    const manifest = read('.agents/plugins/marketplace.json');
    const plugin = manifest.plugins?.[0];
    if (manifest.name === market && manifest.plugins?.length === 1 && plugin.name === 'mermaid-preview' &&
        plugin.source?.source === 'local' && plugin.source.path === './plugins/mermaid-preview' &&
        read('plugins/mermaid-preview/.codex-plugin/plugin.json').interface?.displayName === 'FlowPop') return;
  } catch { /* 旧目录可能已被删除或移动。 */ }
  throw Error('无法确认该目录是 FlowPop 独占的本地市场，已保留原配置。请检查：' + dir);
}

function previousRoot() {
  const list = spawnSync(cli, ['plugin', 'marketplace', 'list', '--json'], { encoding: 'utf8' });
  // 旧 CLI 不支持 JSON 时只尝试添加，绝不自动移除已有市场。
  if (list.status !== 0) return null;
  const entry = JSON.parse(list.stdout).marketplaces.find(m => m.name === market);
  if (!entry) return;
  if (entry.marketplaceSource?.sourceType !== 'local') throw Error('同名市场不是本地市场，已保留原配置。');
  checkOwner(entry.root);
  const plugins = execFileSync(cli, ['plugin', 'list', '-m', market, '--json'], { encoding: 'utf8' });
  const installed = JSON.parse(plugins).installed.find(p => p.pluginId === id && p.installed);
  return { dir: realpathSync(entry.root), installed };
}

// 保留用户添加的文件。只替换发行包中的文件和生成的依赖目录。
function activate(from, to, backup, undo) {
  const current = lstatSync(to, { throwIfNoEntry: false });
  if (current?.isDirectory() && lstatSync(from).isDirectory() &&
      !['node_modules', 'python'].includes(basename(from))) {
    for (const name of readdirSync(from)) activate(join(from, name), join(to, name), backup, undo);
    return;
  }
  if (current) {
    if (current.isSymbolicLink() || current.isDirectory() !== lstatSync(from).isDirectory()) {
      throw Error('Refusing to replace an unexpected file or link: ' + to);
    }
    const saved = join(backup, relative(root, to));
    mkdirSync(dirname(saved), { recursive: true });
    renameSync(to, saved);
    undo.push(() => renameSync(saved, to));
  }
  renameSync(from, to);
  undo.push(() => renameSync(to, from));
}

function install() {
  if (stage === root) throw Error('Build directory cannot be the installation directory.');
  const npx = stage === process.cwd();
  if (npx && existsSync(root)) checkOwner(root);
  const previous = cli ? previousRoot() : undefined;
  const migrating = previous && (!existsSync(root) || previous.dir !== realpathSync(root));
  const undo = [];
  let registering = false;
  const backup = stage && mkdtempSync(join(npx ? dirname(root) : root, '.flowpop-backup-'));
  try {
    if (stage) activate(stage, root, backup, undo);
    if (cli) {
      registering = true;
      if (migrating) {
        codex('marketplace', 'remove', market);
        undo.push(() => run(previous.dir, 'marketplace', 'add', previous.dir));
      }
      codex('marketplace', 'add', root);
      if (previous === undefined || migrating) undo.push(() => codex('marketplace', 'remove', market));
      codex('add', id);
      if (previous !== null && !previous?.installed) undo.push(() => codex('remove', id));
    }
    execFileSync('./iterm-integration.sh', migrating ? [previous.dir] : [], { cwd: root, stdio: 'inherit' });
  } catch (error) {
    let failed = false;
    const restore = fn => {
      try { fn(); } catch (e) { failed = true; console.error(e.message); }
    };
    for (const action of undo.reverse()) restore(action);
    if (previous?.installed?.enabled && registering) restore(() => run(previous.dir, 'add', id));
    if (failed && backup) console.error('Recovery incomplete. Backup: ' + backup);
    else if (backup) rmSync(backup, { recursive: true, force: true });
    throw error;
  }
  if (backup) rmSync(backup, { recursive: true, force: true });
}

try {
  install();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
