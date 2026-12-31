import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const market = 'mermaid-local';
const cli = process.argv[2] || 'codex';
const codex = (...args) => execFileSync(cli, ['plugin', ...args], { stdio: 'inherit' });

function previousRoot() {
  const list = spawnSync(cli, ['plugin', 'marketplace', 'list', '--json'], { encoding: 'utf8' });
  // 旧版 CLI 或其他市场损坏时只尝试正常添加，交由 Codex 拒绝冲突。
  if (list.status !== 0) return;
  const entry = JSON.parse(list.stdout).marketplaces.find(m => m.name === market);
  if (!entry || realpathSync(entry.root) === root) return;

  // 只切换 FlowPop 独占的本地市场。同名的 Git 市场或共享市场必须保留。
  const read = file => JSON.parse(readFileSync(join(entry.root, file), 'utf8'));
  const manifest = read('.agents/plugins/marketplace.json');
  const plugin = manifest.plugins?.[0];
  if (entry.marketplaceSource?.sourceType !== 'local' || manifest.name !== market ||
      manifest.plugins?.length !== 1 || plugin?.name !== 'mermaid-preview' ||
      plugin.source?.source !== 'local' || plugin.source.path !== './plugins/mermaid-preview' ||
      read('plugins/mermaid-preview/.codex-plugin/plugin.json').interface?.displayName !== 'FlowPop') {
    throw new Error('同名市场不属于独立的本地 FlowPop 安装，已保留原配置。');
  }
  return entry.root;
}

const previous = previousRoot();
if (previous) {
  console.log('迁移 FlowPop 安装目录：' + previous + ' → ' + root);
  codex('marketplace', 'remove', market);
}
let added = false;
try {
  codex('marketplace', 'add', root);
  added = true;
  codex('add', 'mermaid-preview@mermaid-local');
} catch (error) {
  if (previous) {
    if (added) codex('marketplace', 'remove', market);
    codex('marketplace', 'add', previous);
  }
  throw error;
}
execFileSync('./iterm-integration.sh', previous ? [previous] : [], { stdio: 'inherit' });
