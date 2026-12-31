import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from './render.mjs';
import { digest } from './hooks/clicks.mjs';

export function imageCache(root) {
  const dir = join(root, 'png-v1');
  const path = source => join(dir, digest('theme4\0' + source) + '.png');
  function prune() {
    const files = readdirSync(dir).filter(name => /^[a-f0-9]{64}\.png$/.test(name))
      .map(name => join(dir, name))
      .map(file => ({ file, stat: statSync(file, { throwIfNoEntry: false }) }))
      .filter(f => f.stat).sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);
    let bytes = 0;
    files.forEach(({ file, stat }, i) => {
      bytes += stat.size;
      if (i >= 8 || bytes > 32 * 1024 * 1024 || Date.now() - stat.mtimeMs > 3600000) rmSync(file, { force: true });
    });
  }
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    prune();
  } catch { /* 缓存不可写时仍然可以渲染。 */ }
  return {
    get(source) {
      try { return readFileSync(path(source)); } catch { return undefined; }
    },
    async preload(blocks) {
      const missing = blocks.slice(0, 3).filter(source => !this.get(source));
      if (missing.length) await render(missing, (source, png) => {
        if (png) this.put(source, png);
      });
    },
    async fill(source, worker) {
      const png = worker ? await worker.next(source) : (await render([source]))[0];
      if (png) this.put(source, png);
      return png;
    },
    put(source, image) {
      const tmp = join(dir, process.pid + '.tmp');
      try {
        writeFileSync(tmp, image, { mode: 0o600 });
        renameSync(tmp, path(source));
        prune();
      } catch { /* 图片仍可直接显示。 */ }
    }
  };
}
