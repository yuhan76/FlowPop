window.renderDiagram = async text => {
  const tags = (text.match(/^[ \t]*(?:subgraph|end)\b/gim) ?? []).map(tag => tag.trim().toLowerCase());
  const grouped = tags.includes('subgraph');
  const nested = tags.some((tag, i) => tag === 'subgraph' && tags[i + 1] === 'subgraph');
  const horizontal = /^(\s*(?:graph|flowchart)\s+)(LR|RL)\b/m;
  const lineHeight = 26; // 20px × 1.28，向上取整
  const config = {
    startOnLoad: false, securityLevel: 'strict', theme: 'base',
    themeCSS: '.nodeLabel, .nodeLabel p, .cluster-label p { word-break: keep-all; overflow-wrap: anywhere; text-wrap: balance; font-weight: 550; line-height: 1.28; } .flowchart-link { stroke-width: 1.6px; }',
    themeVariables: {
      darkMode: true, background: '#10161f', fontFamily: 'PingFang SC, sans-serif',
      fontSize: '20px', primaryColor: '#1d354e', primaryBorderColor: '#709ecc',
      primaryTextColor: '#eef6ff', lineColor: '#b1c8df', edgeLabelBackground: '#10161f',
      clusterBkg: '#142132', clusterBorder: '#456487', titleColor: '#d9ebff',
      actorTextColor: '#eef6ff', signalTextColor: '#eef6ff', signalColor: '#b1c8df'
    },
    flowchart: { useMaxWidth: false, nodeSpacing: 18, padding: 8, wrappingWidth: 265, rankSpacing: 24 }
  };
  const main = document.querySelector('main');
  async function draw(code, titleHeight = lineHeight) {
    if (grouped) {
      // Dagre 在嵌套分组之间只分配半个层间距。
      const gap = nested ? 2 * (titleHeight + 10) : titleHeight + 12;
      config.flowchart.rankSpacing = gap;
      config.flowchart.nodeSpacing = horizontal.test(code) ? gap : 18;
      config.flowchart.subGraphTitleMargin = { top: 5, bottom: titleHeight - 4 };
    }
    mermaid.initialize(config);
    main.replaceChildren();
    const { svg } = await mermaid.render('diagram', code);
    main.innerHTML = svg;
    const node = main.querySelector('svg');
    // 只有多行分组标题需要按实际高度重新排版。
    if (grouped && titleHeight === lineHeight) {
      const heights = [...node.querySelectorAll('.cluster-label')].map(el => el.getBBox().height);
      const tallest = Math.ceil(Math.max(0, ...heights));
      if (tallest > titleHeight) return draw(code, tallest);
    }
    const { width, height } = node.viewBox.baseVal;
    node.setAttribute('width', Math.ceil(width));
    node.setAttribute('height', Math.ceil(height));
    return { width, height };
  }
  let { width, height } = await draw(text);
  // 为窄分屏试排紧凑版本，仅在确实省宽且未超出截图限制时采用。
  if (width > 600 && /^\s*(?:graph|flowchart)\b/m.test(text)) {
    const original = main.firstElementChild;
    const code = horizontal.test(text) && width > height
      ? text.replace(horizontal, (_, prefix, dir) => prefix + (dir === 'LR' ? 'TD' : 'BT')) : text;
    config.flowchart.wrappingWidth = 162;
    config.flowchart.nodeSpacing = 14;
    const compact = await draw(code).catch(() => null);
    if (compact && compact.width < width && compact.height <= 7500 && compact.width * compact.height <= 6000000) {
      ({ width, height } = compact);
    } else {
      main.replaceChildren(original);
    }
  }
  // 2× 截图前限制画布，避免异常图表耗尽内存。
  if (!(width > 0 && height > 0) || Math.max(width, height) > 7500 || width * height > 6000000) {
    throw Error('Invalid diagram dimensions');
  }
  // style 和 classDef 可以只改填色，标签仍然继承暗色主题的白字。
  for (const group of main.querySelectorAll('g.node, g.cluster')) {
    const shape = group.querySelector('rect, polygon, circle, ellipse, path');
    const rgb = shape && /^rgb\((\d+), (\d+), (\d+)\)$/.exec(getComputedStyle(shape).fill);
    if (!rgb) continue;
    const [r, g, b] = rgb.slice(1).map(n => {
      const v = n / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    const light = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18;
    const title = group.querySelector(':scope > .cluster-label');
    if (title) {
      const { fill, stroke } = getComputedStyle(shape);
      if (light) {
        const accent = stroke === 'none' ? fill : stroke;
        shape.style.setProperty('fill', `color-mix(in srgb, #10161f 83%, ${accent})`, 'important');
      }
      shape.setAttribute('rx', 8);
      shape.setAttribute('ry', 8);
      // 让标题遮住穿过文字的连线，保留其上下的箭头。
      const div = title.querySelector('div');
      if (div && group.parentElement.matches('.clusters')) {
        div.style.backgroundColor = getComputedStyle(shape).fill;
        group.parentElement.parentElement.append(title);
      }
    }
    const color = light && !title ? '#0a1324' : '#f5f9ff';
    for (const label of (title ?? group).querySelectorAll('.nodeLabel, .nodeLabel *, .cluster-label span, .cluster-label p, text, tspan')) {
      label.style.setProperty('color', color, 'important');
      label.style.setProperty('fill', color, 'important');
    }
  }
  await document.fonts.ready;
  return [main.offsetWidth, main.offsetHeight];
};
