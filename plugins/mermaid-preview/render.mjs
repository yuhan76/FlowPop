import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const binary = fileURLToPath(new URL('webkit-renderer', import.meta.url));

// 一个分屏串行请求截图。短命的钩子和预渲染任务在批次结束后直接退出。
export function renderer(idleMs = 30000) {
  let child, lines, idle;
  function close() {
    clearTimeout(idle);
    child?.stdin.end();
    child = undefined;
  }
  async function next(source) {
    clearTimeout(idle);
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      child = spawn(binary, [], { stdio: ['pipe', 'pipe', 'ignore'] });
      const current = child;
      current.once('error', () => current.stdout.destroy());
      current.stdin.on('error', () => current.kill());
      lines = createInterface({ input: current.stdout })[Symbol.asyncIterator]();
    }
    const timer = setTimeout(() => child.kill('SIGKILL'), 15000);
    try {
      child.stdin.write(JSON.stringify(source) + '\n');
      const { value, done } = await lines.next();
      if (done) throw Error('WebKit 渲染失败');
      idle = setTimeout(close, idleMs);
      return value === '-' ? null : Buffer.from(value, 'base64');
    } catch (error) {
      close();
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  return { next, close };
}

export async function render(sources, onImage) {
  const worker = renderer();
  const images = [];
  try {
    for (const source of sources) {
      const png = await worker.next(source);
      onImage?.(source, png);
      images.push(png);
    }
    return images;
  } finally {
    worker.close();
  }
}
