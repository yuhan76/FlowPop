const $ = (selector, root = document) => root.querySelector(selector);
const terminal = $('#terminal');
const prefersStill = window.matchMedia?.('(prefers-reduced-motion: reduce)');
const prefersLight = window.matchMedia?.('(prefers-color-scheme: light)');
const theme = $('#theme');
function setLightTheme(light) {
  terminal.classList.toggle('light', light);
  theme.setAttribute('aria-pressed', String(light));
}
setLightTheme(prefersLight?.matches === true);
prefersLight?.addEventListener?.('change', event => setLightTheme(event.matches));
theme.onclick = () => setLightTheme(!terminal.classList.contains('light'));

for (const button of document.querySelectorAll('[aria-haspopup="dialog"]')) {
  const dialog = document.getElementById(button.getAttribute('aria-controls'));
  button.onclick = () => {
    dialog.showModal();
    dialog.querySelector('form + div').scrollTop = 0;
  };
  dialog.onclick = event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
  };
}
$('#install-command').append($('.demo .snippet').cloneNode(true));
const translations = [];
for (const element of document.querySelectorAll('[data-en]')) {
  // 只切换文本，保留标题下划线和演示动画所在的节点。
  const text = element.firstChild;
  translations.push({ target: text, zh: text.data, en: element.dataset.en });
}
for (const [key, attr] of [['label', 'aria-label'], ['title', 'title'], ['content', 'content']]) {
  for (const element of document.querySelectorAll(`[data-en-${key}]`)) {
    const target = element.getAttributeNode(attr);
    translations.push({ target, zh: target.value, en: element.getAttribute(`data-en-${key}`) });
  }
}

const languageKey = 'flowpop.language';
function setLanguage(lang) {
  document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
  for (const entry of translations) entry.target.nodeValue = entry[lang];
  for (const status of document.querySelectorAll('.copy-status')) status.textContent = '';
}

const url = new URL(location.href);
let initial = url.searchParams.get('lang');
if (!initial) {
  try { initial = localStorage.getItem(languageKey); } catch { /* 隐私模式可能禁用存储 */ }
}
if (initial === 'en') setLanguage('en');
$('#language').onclick = () => {
  const lang = document.documentElement.lang === 'en' ? 'zh' : 'en';
  setLanguage(lang);
  try { localStorage.setItem(languageKey, lang); } catch { /* 当前页仍可切换 */ }
  if (location.protocol !== 'file:') {
    url.hash = location.hash;
    url.searchParams.set('lang', lang);
    history.replaceState(null, '', url);
  }
};

for (const snippet of document.querySelectorAll('.snippet')) {
  const code = $('code', snippet);
  const status = $('.copy-status', snippet);
  let timeout;
  $('button', snippet).onclick = async () => {
    let copied = true;
    try {
      await navigator.clipboard.writeText(code.textContent);
    } catch {
      getSelection().selectAllChildren(code);
      copied = document.execCommand('copy');
    }
    status.textContent = document.documentElement.lang === 'en'
      ? (copied ? 'Copied' : 'Selected. Copy manually.')
      : (copied ? '已复制' : '已选中，请手动复制');
    clearTimeout(timeout);
    timeout = setTimeout(() => status.textContent = '', 2000);
  };
}

const source = $('.source');
const result = $('.result');
const pointer = $('.pointer');
const lines = [...document.querySelectorAll('code.raw > span')];
let sequence = [];

function stopDemo() {
  for (const animation of sequence) {
    animation.onfinish = null;
    animation.cancel();
  }
  sequence = [];
  terminal.classList.remove('sequence');
}

// 每一轮只保留当前案例的动画。
function playScene(mode) {
  stopDemo();
  terminal.dataset.case = mode;
  terminal.classList.add('sequence');
  const raw = mode === 'raw';
  const duration = 8800;
  const at = ms => ms / duration;
  function track(element, frames, options = {}) {
    const animation = element.animate(frames, { duration, fill: 'both', ...options });
    sequence.push(animation);
    return animation;
  }
  function write(element, delay, length) {
    track(element, [{clipPath:'inset(0 100% 0 0)'}, {clipPath:'inset(0)'}],
      {delay, duration:length, easing:'steps(' + element.textContent.trim().length + ', jump-none)'});
  }
  if (raw) {
    lines.forEach((line, i) => write(line, 160 + i * 195, 175));
  } else {
    write($('.answer'), 80, 540);
    track($('.tangled'), [
      {clipPath:'inset(0 100% 72% 0)'},
      {clipPath:'inset(0 0 72% 0)', offset:.3, easing:'steps(23, jump-none)'},
      {clipPath:'inset(0)'}
    ], {delay:650, duration:1850});
  }
  const move = 'translate(min(24vw, 250px), min(9dvh, 80px))';
  track(pointer, [
    {opacity:0, transform:move, offset:0},
    {opacity:0, transform:move, offset:at(2750), easing:'ease-out'},
    {opacity:1, transform:'translate(0)', offset:at(3470)},
    {transform:'scale(.8)', offset:at(3590)},
    {transform:'scale(1)', offset:at(3720)},
    {opacity:1, offset:at(4180)},
    {opacity:0, offset:at(4580)}, {opacity:0,offset:1}
  ]);
  track($('.ripple'), [
    {opacity:0,transform:'scale(.1)'}, {opacity:1,offset:.18}, {opacity:0,transform:'scale(1.8)'}
  ], {delay:3550,duration:510,easing:'ease-out'});
  if (raw) track($('.active'), [
    {backgroundColor:'transparent',borderColor:'transparent'},
    {backgroundColor:'#649fff38',borderColor:'#80b7ff'}
  ], {delay:3340,duration:240});
  const split = [
    {offset:at(3790),easing:'cubic-bezier(.2,.8,.2,1)'},
    {offset:at(4380)}, {offset:at(8310),easing:'ease-in-out'}, {offset:1}
  ];
  function reveal(element, from, to) {
    track(element, [from, {...from,...split[0]}, {...to,...split[1]}, {...to,...split[2]}, {...from,...split[3]}]);
  }
  reveal(source, {width:'100%'}, {width:'var(--left)'});
  reveal(result, {transform:'translateX(100%)',visibility:'hidden'}, {transform:'translateX(0)',visibility:'visible'});
  const scene = track($('.code'), [{opacity:1,offset:at(8410)}, {opacity:0}]);
  scene.onfinish = () => playScene(raw ? 'ascii' : 'raw');
}

prefersStill?.addEventListener?.('change', () => prefersStill.matches ? stopDemo() : playScene('raw'));
if (!prefersStill?.matches) playScene('raw');
