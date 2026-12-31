// Parse only the diagram under the click. Never evaluate commands or Mermaid actions.
const fence = /^(\x60{3,}|~{3,})\s*([\w-]*)\s*$/;
const flow = /^(?:flowchart|graph)\s+(?:LR|RL|TB|TD|BT)\b/i;
const header = /^(?:sequenceDiagram|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|journey|gantt|pie|quadrantChart|requirementDiagram|gitGraph|C4(?:Context|Container|Component|Dynamic|Deployment)|mindmap|timeline|zenuml|sankey-beta|xychart-beta|block-beta|packet-beta|architecture-beta|kanban|radar-beta|treemap-beta)\b/i;
const starts = line => flow.test(line) || header.test(line);

// Claude Code and other TUIs may draw a response marker, a gutter or line numbers.
function clean(line) {
  return line.replace(/^(?:\s*(?:[●⏺⎿•✦◆▌❯]\s?|[│┃║]\s))?(?:\s*\d{1,5}(?:\s*[│┃║|→:]\s?|\s{2}))?/u, '')
    .replace(/\s+[│┃║]\s*$/u, '').trimEnd();
}

function mermaid(lines, row) {
  const original = lines.map(clean);
  const text = original.map(s => s.trimStart());
  for (let i = 0; i < text.length; i++) {
    const match = fence.exec(text[i]);
    if (!match || !match[2]) continue;
    let end = i + 1;
    while (end < text.length && text[end] !== match[1] && !fence.test(text[end])) end++;
    if (i <= row && row <= end && text[end] === match[1]) {
      const code = original.slice(i + 1, end).join('\n').trim();
      if (/^(mermaid|mmd)$/i.test(match[2]) && code) return code;
      if (!/^(md|markdown|text|txt|ascii)$/i.test(match[2])) return null;
    }
    if (end <= row && text[end] === match[1]) i = end;
  }
  let start = row;
  if (/^This Mermaid diagram/.test(text[row])) start++;
  while (start >= 0 && !starts(text[start])) start--;
  if (start < 0) return;
  const graph = flow.test(text[start]);
  let end = start + 1;
  for (; end < text.length; end++) {
    const line = text[end];
    if (starts(line) || fence.test(line) || /^[❯›$#➜]|^%(?!%)|^[-─━]{4,}/.test(lines[end].trim())) break;
    if (!line) {
      if (!graph) break;
      continue;
    }
    if (graph && !/^(?:%%|subgraph\b|end\b|direction\b|class(?:Def)?\s|(?:linkStyle|style|click)\s)|--|==|-\.-|~~~|---|^[\p{L}\d_-]+\s*[\[({>@]/u.test(line)) break;
    if (!graph && !/^\s/.test(lines[end]) && !/[:{}]|->|--|^%%|^(?:participant|actor|loop|opt|alt|else|and|end|section|title|dateFormat|gantt|note|class|state)\b/i.test(line)) break;
  }
  while (end > start && !text[end - 1]) end--;
  if (row >= end || (row < start && !/^This Mermaid diagram/.test(text[row]))) return;
  if (end === start + 1 && !/--|==|-\.-/.test(text[start])) return;
  return original.slice(start, end).join('\n').trim();
}

function build(labels, edges) {
  if (!edges.size || labels.length > 80) return;
  const nodes = labels.map((label, i) => 'N' + i + '["' + label.replace(/[#"<>]/g, c => '#' + c.charCodeAt(0) + ';') + '"]');
  return ['flowchart TD', ...nodes, ...edges].join('\n');
}

function chain(lines, row) {
  const down = i => /^\s*(?:↓|▼|\|?v)\s*$/.test(lines[i]);
  let start = down(row) ? row - 1 : row;
  while (down(start - 1)) start -= 2;
  if (start >= 0 && down(start + 1)) {
    const labels = [], edges = new Set();
    for (let i = start; i < lines.length; i += 2) {
      const name = clean(lines[i]).trim();
      if (!name || name.length > 72 || /[│─╭╮┌┐└┘┬┴|$;{}]/.test(name)) return;
      labels.push(name);
      if (!down(i + 1)) return build(labels, edges);
      edges.add('N' + (labels.length - 1) + ' --> N' + labels.length);
    }
    return;
  }
  const split = i => {
    if (!lines[i]) return;
    const value = clean(lines[i]).trim();
    const parts = value.split(/\s*(?:-+>|=+>|→|⟶|─+►|─+▶)\s*/u);
    if (parts.length < 2 || parts.some(s => !s || s.length > 72 || /[{};\\$]|https?:|[│┌┘]/.test(s))) return;
    if (parts.length === 2 && !/-->|→|\[.*\]| -> /.test(value)) return;
    return parts.map(s => s.replace(/^\[(.*)\]$/, '$1'));
  };
  if (!split(row)) return;
  // Merge adjacent chains only when a repeated label actually links them.
  let first = row;
  while (split(first - 1)) first--;
  const labels = [], edges = new Set();
  for (let i = first; ; i++) {
    const parts = split(i);
    if (!parts || (labels.length && !parts.some(label => labels.includes(label)))) {
      if (i > row) break;
      labels.length = 0;
      edges.clear();
    }
    let prev;
    for (const label of parts) {
      if (!labels.includes(label)) labels.push(label);
      const id = labels.indexOf(label);
      if (prev !== undefined) edges.add('N' + prev + ' --> N' + id);
      prev = id;
    }
    if (labels.length > 80) return;
  }
  return build(labels, edges);
}

// Trace box strokes on a terminal-cell grid. A crossing is not a junction.
// Directions are up, right, down, left. Only explicit arrowheads create edges.
const links = { '│':'02', '|':'02', '─':'13', '-':'13', '┌':'12', '┐':'23', '└':'01', '┘':'03',
  '╭':'12', '╮':'23', '╰':'01', '╯':'03', '├':'012', '┤':'023', '┬':'123', '┴':'013', '+':'0123', '┼':'0123' };
const arrows = ['↑▲^', '→▶►>', '↓▼v', '←◀◄<'];
const dx = [0,1,0,-1], dy = [-1,0,1,0];

function boxes(lines, row) {
  const part = i => /[│─┌┐└┘╭╮╰╯┬┴├┤┼↑↓←→▼▲▶◀►◄|+]|^\s*[v^]\s*$/.test(lines[i]);
  let top = row, bottom = row;
  if (!part(row)) return;
  while (part(top - 1)) top--;
  while (part(bottom + 1)) bottom++;
  if (bottom - top < 2) return;
  const grid = lines.slice(top, bottom + 1).map(line =>
    Array.from(line, c => /[\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff01-\uff60]/u.test(c) ? c + '\0' : c).join(''));
  const labels = [], rects = [];
  for (let y = 0; y < grid.length; y++) {
    for (const m of grid[y].matchAll(/[┌╭+][─┴┬-]+[┐╮+]/g)) {
      const a = m.index, b = a + m[0].length - 1;
      const words = [];
      for (let z = y + 1; z < grid.length; z++) {
        const line = grid[z].slice(a, b + 1);
        if (words.length && /^[└╰+][─┬┴-]+[┘╯+]$/.test(line)) {
          const label = words.filter(Boolean).join(' ');
          if (label) {
            labels.push(label);
            rects.push({ a, b, y, z });
          }
          break;
        }
        if (!/^[│|├┤].*[│|├┤]$/.test(line)) break;
        words.push(line.slice(1,-1).replaceAll('\0','').trim());
      }
    }
  }
  if (rects.length < 2 || rects.length > 80 || row - top < rects[0].y ||
      row - top > Math.max(...rects.map(r => r.z))) return;
  const edges = new Set();
  const at = (x,y) => rects.findIndex(r => x >= r.a && x <= r.b && y >= r.y && y <= r.z);
  for (const [id, r] of rects.entries()) {
    const queue = [], visited = new Set();
    for (let x = r.a + 1; x < r.b; x++) queue.push([x, r.y-1, 0], [x, r.z+1, 2]);
    for (let y = r.y + 1; y < r.z; y++) queue.push([r.b+1,y,1], [r.a-1,y,3]);
    while (queue.length) {
      const [x,y,d] = queue.pop();
      const c = grid[y]?.[x];
      if (!c || at(x,y) !== -1) continue;
      if (arrows[d].includes(c)) {
        const to = at(x+dx[d],y+dy[d]);
        if (to >= 0 && to !== id) edges.add('N' + id + ' --> N' + to);
        continue;
      }
      const back = (d+2)%4, key = (y*65536+x)*4+d;
      if (!links[c]?.includes(back) || visited.has(key)) continue;
      visited.add(key);
      for (const out of links[c]) {
        const next = Number(out);
        if (next === back || (c === '┼' && next !== d)) continue;
        queue.push([x+dx[next],y+dy[next],next]);
      }
    }
  }
  if (labels.some((_, i) => ![...edges].some(e => e.startsWith('N'+i+' ') || e.endsWith(' N'+i)))) return;
  return build(labels, edges);
}

export function screenDiagram({ lines, row, wrapped = [] }) {
  if (!Number.isInteger(row) || row < 0 || row >= lines.length) return;
  const logical = [];
  let selected;
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i].replaceAll('\0',' ').replace(/\x1b\[[0-9;]*m/g,'');
    if (i && wrapped[i-1]) logical[logical.length-1] += s;
    else logical.push(s);
    if (i === row) selected = logical.length - 1;
  }
  const code = mermaid(logical, selected);
  if (code === null) return;
  const source = code || boxes(logical, selected) || chain(logical, selected);
  if (source && source.length <= 50000) return source;
}
