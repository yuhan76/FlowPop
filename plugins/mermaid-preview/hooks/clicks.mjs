import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const digest = block => createHash('sha256').update(block).digest('hex');

export function diagramIndex(blocks, hash) {
  return blocks.findIndex(block => digest(block) === hash);
}

const normalize = line => line.replace(/[\s\0]+/gu, ' ').trim();
const compact = line => line.replace(/[\s\0]+/gu, '');
const frame = /[─│←↑→↓◀▶┆┊┃━┌┐└┘├┤┬┴┼╭╮╯╰╪▲▼►◄]/u;

function nodeLabels(block) {
  const labels = new Set();
  for (const node of block.matchAll(/\b[\w-]+(?:\[([^\]\n]+)\]|\{([^}\n]+)\}|\(([^)\n]+)\))/g)) {
    labels.add(normalize(node[0]));
    for (const part of (node[1] ?? node[2] ?? node[3]).split(/<br\s*\/?\s*>/i)) {
      labels.add(normalize(part).replace(/^["'`]+|["'`]+$/g, ''));
    }
  }
  return labels;
}

// iTerm2 会在空单元格处截断智能选择。用完整行和相邻行复核源码或字符框。
export function diagramAt(blocks, lines, row) {
  const rows = lines.map(normalize);
  const line = rows[row];
  if (line == null) return -1;
  let best = 0, index = -1;
  function consider(i, score) {
    if (score > best) {
      best = score;
      index = i;
    } else if (score === best && index !== i) index = -1;
  }
  // 空行只能在同一张图的内部，不能把上下两张图拼起来。
  const border = i => frame.test(rows[i]) && !/^─{4,}$|-->|==>|-\.->/.test(rows[i]);
  const inBox = i => border(i) || (rows[i] === '' && border(i - 1) && border(i + 1)
    && /[│┤├┼]/.test(rows[i - 1]) && /[│┤├┼]/.test(rows[i + 1]));
  if (inBox(row)) {
    let start = row, end = row;
    while (inBox(start - 1)) start--;
    while (inBox(end + 1)) end++;
    const parts = new Set();
    let previous = '';
    for (const r of rows.slice(start, end + 1)) {
      const words = r.split(frame).map(compact).filter(Boolean);
      for (const word of words) parts.add(word);
      // 同一个框里的长节点可能在中文或英文单词中间折行。
      previous = words.length === 1 ? previous + words[0] : '';
      if (previous) parts.add(previous);
    }
    blocks.forEach((block, i) => {
      const labels = new Set([...nodeLabels(block)].map(compact));
      consider(i, [...parts].filter(part => labels.has(part)).length);
    });
    if (best) return index;
  }
  const warning = line.startsWith('This Mermaid diagram');
  if (warning && blocks.length === 1) return 0;
  const screen = rows.map(compact);
  let at = warning ? row + 1 : row;
  while (screen[at] === '') at++;
  if (!screen[at]) return -1;
  // 以点击行对齐源码，再向两边扩展。终端折行和源码换行无需一一对应。
  blocks.forEach((block, i) => {
    const src = block.split('\n').map(compact).filter(Boolean);
    const text = src.join('');
    const anchor = screen[at];
    if (!text.includes(anchor)) return;
    let offset = 0;
    const ends = new Map([[0, 0]]);
    src.forEach((part, j) => ends.set(offset += part.length, j + 1));
    for (let pos = text.indexOf(anchor); pos >= 0; pos = text.indexOf(anchor, pos + 1)) {
      let left = pos, right = pos + anchor.length;
      for (let k = at - 1; k >= 0 && left && text.endsWith(screen[k], left); k--) {
        left -= screen[k].length;
      }
      if (!warning && at > row && left === pos) continue;
      for (let k = at + 1; k < screen.length && right < text.length && text.startsWith(screen[k], right); k++) {
        right += screen[k].length;
      }
      const first = ends.get(left), last = ends.get(right);
      if (first == null || last == null) continue;
      if (last - first >= 2 || /-->|==>|-\.->|^(?:graph|flowchart)(?:TD|TB|BT|LR|RL)|^style/.test(src[first])) {
        consider(i, right - left);
      }
    }
  });
  return index;
}

export function clickRules(blocks) {
  const lines = blocks.map(block => {
    const group = new Set([...block.split('\n').map(normalize), ...nodeLabels(block)]);
    if (blocks.length === 1) group.add('This Mermaid diagram');
    return group;
  });
  const text = blocks.map(normalize);
  const owners = new Map();
  for (const group of lines) {
    for (const line of group) owners.set(line, owners.has(line) ? null : group);
  }
  const rules = [];
  for (const [index, group] of lines.entries()) {
    const patterns = [...group]
      .filter(line => line.length >= 4 && owners.get(line) === group && !/^(?:else|loop|note|break|class)$/i.test(line))
      // “Reward” 也可能是另一张图的 “Reward 计算” 被空单元格截断后的片段。
      .filter(line => !text.some((other, i) => i !== index && other.includes(line)))
      .sort((a, b) => b.length - a.length)
      .map(line => line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll(' ', '\\s+'));
    if (patterns.length) rules.push([patterns.join('|'), digest(blocks[index])]);
  }
  return rules;
}

export function installClicks(id, event, data, blocks) {
  if (blocks.length && (!event.transcript_path || !event.session_id)) return;
  const script = fileURLToPath(new URL('clicks.py', import.meta.url));
  const hook = fileURLToPath(new URL('stop.mjs', import.meta.url));
  try {
    execFileSync('/usr/bin/python3', ['-IB', script, id, process.execPath, hook, '--open', id, data,
      blocks.length ? event.session_id : '', event.transcript_path ?? ''], {
      input: JSON.stringify(clickRules(blocks)), timeout: 8000, stdio: ['pipe', 'ignore', 'pipe']
    });
  } catch {
    console.error('FlowPop: 无法注册 ⌘ 点击，请检查 iTerm2 API 权限和插件依赖。');
  }
}

// 已由 Smart Selection 命中的字符沿用原动作，避免打开两次。
export function smartMatch(blocks, index, { lines, row, column }) {
  const chars = Array.from(lines[row]);
  if (!chars[column] || chars[column] === '\0') return false;
  const before = chars.slice(0, column).join('').split('\0').at(-1);
  const text = before + chars.slice(column).join('').split('\0')[0];
  const hash = digest(blocks[index]);
  const rule = clickRules(blocks).find(([, key]) => key === hash);
  if (!rule) return false;
  return [...text.matchAll(new RegExp(rule[0], 'g'))].some(m =>
    m.index <= before.length && before.length < m.index + m[0].length);
}
