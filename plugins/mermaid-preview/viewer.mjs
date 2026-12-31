import { watch, readFileSync, renameSync, unlinkSync } from 'node:fs';
import { dirname, basename } from 'node:path';
import { stdin, stdout } from 'node:process';
import { renderer } from './render.mjs';
import { imageCache } from './cache.mjs';

const file = process.argv[2];
const cache = imageCache(dirname(dirname(file)));
const worker = renderer();
let source, image, busy = false, fullWidth;
// iTerm2 清屏会把旧图推入回滚区，必须先清屏，再清理预览分屏的历史。
const clear = '\x1b[2J\x1b[3J\x1b[H';
function readingWidth() {
  if (fullWidth !== undefined) return fullWidth;
  if (!image || image.length < 24) return false;
  const width = image.readUInt32BE(16), height = image.readUInt32BE(20);
  // shortcut: 以约 1:2 的终端字格估算。能直接获取格子像素大小时改用实测值。
  const rows = Math.max(1, stdout.rows - 3);
  const columns = Math.max(1, stdout.columns - 1);
  const readableHeight = rows * 18 * 2 * 20 / 14; // 18px 行高，2× 截图，20px 标签目标至少 14px
  return height > readableHeight && height * columns > width * rows * 2;
}

function draw() {
  if (!source || image === undefined) return;
  stdout.write(clear + '\x1b[1;36mFlowPop\x1b[0m  w 缩放  q 退出\n');
  if (!image) return console.log('无法渲染，请检查 Mermaid 语法和图表大小。');
  const width = Math.max(1, stdout.columns - 1);
  const height = readingWidth() ? 'auto' : Math.max(1, stdout.rows - 3);
  stdout.write('\x1b]1337;File=inline=1;preserveAspectRatio=1;width=' + width + ';height=' + height +
    ';size=' + image.length + ':' + image.toString('base64') + '\x07\n');
}

let retry, startup;
function update() {
  let data;
  try {
    const current = file + '.reading';
    renameSync(file, current);
    data = readFileSync(current, 'utf8');
    unlinkSync(current);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  clearTimeout(startup);
  clearTimeout(retry);
  const pending = JSON.parse(data);
  source = (pending.blocks ?? pending)[pending.index ?? 0];
  if (!source) {
    image = null;
    stdout.write(clear + '当前会话暂无 Mermaid 图。按 q 退出。\n');
    return;
  }
  fullWidth = undefined;
  show(pending.warmUntil);
}

function show(warmUntil) {
  clearTimeout(retry);
  image = cache.get(source);
  if (image) return draw();
  if (Date.now() < warmUntil) {
    retry = setTimeout(() => show(warmUntil), 35);
    return;
  }
  stdout.write(clear + 'FlowPop · 正在渲染…\n');
  if (!busy) void fill(source);
}

async function fill(requested) {
  busy = true;
  try {
    const png = await cache.fill(requested, worker);
    if (source === requested) {
      image = png;
      draw();
    }
  } catch {
    if (source === requested && image === undefined) {
      image = null;
      console.log('无法启动渲染器，请重新运行插件的 install.sh。');
    }
  } finally {
    busy = false;
    if (source && image === undefined) show();
  }
}

stdout.write('\x1b]0;FlowPop\x07\x1b[?25lFlowPop · 正在渲染…\n');
process.on('exit', () => stdout.write('\x1b[?25h'));
stdin.setRawMode(true);
stdin.on('data', chunk => {
  const key = chunk.toString();
  if (key === 'q' || key === '\x03') process.exit();
  if (key === 'w' && source) {
    fullWidth = !readingWidth();
    draw();
  }
});
stdout.on('resize', draw);
watch(dirname(file), (_, name) => {
  if (!name || name === basename(file)) update();
});
startup = setTimeout(() => {
  stdout.write(clear + '未收到图表，请重新 ⌘ 点击原文。按 q 退出。\n');
  update();
}, 2000);
update();
