const $ = (selector, root = document) => root.querySelector(selector);
const terminal = $('#terminal');
const graph = $('.graph');
const prefersStill = matchMedia('(prefers-reduced-motion: reduce)');
function animate(node, frames, duration) {
  if (!prefersStill.matches) node.animate(frames, { duration, easing: 'ease-out' });
}

for (const button of document.querySelectorAll('[aria-haspopup="dialog"]')) {
  const dialog = document.getElementById(button.getAttribute('aria-controls'));
  button.onclick = () => {
    dialog.showModal();
    syncPlayback();
    dialog.querySelector('form + div').scrollTop = 0;
  };
  dialog.onclose = syncPlayback;
  dialog.onclick = event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
  };
}
$('#install-command').append($('.demo .snippet').cloneNode(true));
for (const snippet of document.querySelectorAll('.snippet')) {
  const code = $('code', snippet);
  const status = $('.copy-status', snippet);
  let timeout;
  $('button', snippet).onclick = async () => {
    try {
      await navigator.clipboard.writeText(code.textContent);
      status.textContent = '已复制';
    } catch {
      getSelection().selectAllChildren(code);
      status.textContent = document.execCommand('copy') ? '已复制' : '已选中，请手动复制';
    }
    clearTimeout(timeout);
    timeout = setTimeout(() => status.textContent = '', 2000);
  };
}

function openPreview(open) {
  terminal.classList.toggle('closed', !open);
  graph.classList.remove('zoom');
  graph.scrollTo(0, 0);
  $('#zoom').setAttribute('aria-pressed', 'false');
  if (open) animate(graph, [{ opacity: 0, transform: 'translateY(9px)' }, { opacity: 1 }], 320);
}
function zoom() {
  const on = graph.classList.toggle('zoom');
  $('#zoom').setAttribute('aria-pressed', String(on));
  graph.scrollTo(on ? (graph.scrollWidth - graph.clientWidth) / 2 : 0, 0);
}
$('.mobile-open').onclick = $('.code').onclick = () => {
  stopDemo();
  openPreview(true);
};
$('#hide').onclick = () => { stopDemo(); openPreview(false); $('.code').focus({preventScroll:true}); };
$('#zoom').onclick = () => { stopDemo(); zoom(); };

document.addEventListener('keydown', e => {
  if ($('dialog[open]')) return;
  if (e.target === terminal && e.code === 'Space') {
    e.preventDefault();
    if (e.repeat) return;
    if (!sequence.length) return playScene('raw');
    playing = !playing;
    return syncPlayback();
  }
  if (!terminal.contains(document.activeElement) || e.metaKey || e.ctrlKey || e.altKey || terminal.classList.contains('closed')) return;
  if (e.key.toLowerCase() === 'w') $('#zoom').click();
  if (e.key.toLowerCase() === 'q') $('#hide').click();
});
const source = $('.source');
const result = $('.result');
const pointer = $('.pointer');
const lines = [...document.querySelectorAll('code.raw > span')];
let sequence = [];
let playing = false;

function syncPlayback() {
  const paused = !playing || document.hidden || $('dialog[open]');
  for (const animation of sequence) {
    if (animation.playState === 'finished') continue;
    if (paused) animation.pause();
    else if (animation.playState === 'paused') animation.play();
  }
}

function stopDemo() {
  for (const animation of sequence) {
    animation.onfinish = null;
    animation.cancel();
  }
  sequence = [];
  playing = false;
  terminal.classList.remove('sequence');
  syncPlayback();
}

// 每一轮只保留当前案例的动画。共用浏览器时间线，切换标签页或打开弹窗时一同暂停。
function playScene(mode) {
  stopDemo();
  terminal.dataset.case = mode;
  source.scrollTop = 0;
  terminal.classList.remove('closed');
  terminal.classList.add('sequence');
  graph.classList.remove('zoom');
  graph.scrollTo(0, 0);
  $('#zoom').setAttribute('aria-pressed', 'false');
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
    {backgroundColor:'#fa7b2a26',borderColor:'#ff803a'}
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
  playing = true;
  syncPlayback();
}

document.addEventListener('visibilitychange', syncPlayback);
prefersStill.addEventListener('change', () => prefersStill.matches ? stopDemo() : playScene('raw'));
if (!prefersStill.matches) playScene('raw');

// 让远山、杉树和太阳始终落在分屏两侧，按视口宽度调整像素大小。
const landscape = $('#land');
function drawLandscape() {
  let seed = 3864;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const size = innerWidth < 640 ? 2 : Math.max(2.3, Math.round(innerWidth / 500 * 2) / 2);
  const w = landscape.width = Math.round(landscape.clientWidth / size);
  const h = landscape.height = Math.round(landscape.clientHeight / size);
  const ctx = landscape.getContext('2d');
  const rect = (x,y,a,b,c) => {
    ctx.fillStyle=c;
    ctx.fillRect(Math.round(x),Math.round(y),Math.round(a),Math.round(b));
  };
  // 天际的霞光
  const sky = ctx.createLinearGradient(0,h*.12,0,h*.73);
  sky.addColorStop(0,'#fffbf400');
  sky.addColorStop(.42,'#fff2dd');
  sky.addColorStop(1,'#ffb982');
  rect(0,0,w,h,sky);
  const mobile = innerWidth <= 640;
  const sunX = w*(mobile ? .78 : .866), sunY=h*(mobile ? .243 : .216);
  const r=Math.round(Math.min(w*.041,h*.078));
  for(let y=-r;y<=r;y++){
    if(y>r*.15 && (y%4===0 || (y>r*.6 && y%4===1))) continue;
    const x=Math.round(Math.sqrt(r*r-y*y));
    rect(sunX-x,sunY+y,x*2,1,y<0?'#ff7a35':'#ff9046');
  }
  function cloud(x,y,n) {
    for(let i=0;i<10;i++){
      const x0 = random()*n*.8;
      const height = Math.max(1, Math.round(Math.min(x0,n*.82-x0)*random()*.32));
      rect(x+x0,y-height,random()*n*.24+1,height,'#ffe5c6');
    }
    rect(x,y,n,1,'#ffe5c6');
    rect(x+n*.4,y+3,n*.72,1,'#ffe6ca');
  }
  if (!mobile) {
  cloud(-8,h*.232,w*.127);
  cloud(w*.147,h*.314,w*.067);
  cloud(w*.919,h*.19,w*.097);
  cloud(w*.753,h*.354,w*.101);
  cloud(-5,h*.369,w*.154);
  }
  function bird(x,y,scale,c) {
    for (const [dx,dy,len] of [[-4,-2,2],[-2,-1,2],[0,0,1],[1,-1,1],[2,-2,2]]) rect(x+dx*scale,y+dy*scale,len*scale,scale,c);
  }
  if(mobile) {
    bird(w*.25,h*.338,1,'#e87e43');
    bird(w*.33,h*.384,1,'#f29c58');
  } else {
  bird(w*.116,h*.186,1,'#e87e43');
  bird(w*.14,h*.16,1,'#f29c58');
  bird(w*.158,h*.222,1,'#e87e43');
  }
  function tree(x,y,height,c) {
    const width = height*(.12+random()*.1);
    rect(x,y-height,1,height+1,c);
    for(let j=2;j<height*.93;j++){
      const tier = (j % Math.max(3, Math.round(height / 7))) / Math.max(3, Math.round(height / 7));
      let half = width*(j/height)*(.28 + tier*.85 + random()*.23);
      rect(x-half,y-height+j,half*2+1,1,c);
      if(half>2) for(const sign of [-1,1]) {
        rect(x+sign*half,y-height+j+1,1,1,c);
        if(random()<.26) rect(x+sign*(half+1),y-height+j+2,1,1,c);
      }
    }
  }
  function ridge(points,c,trees=0,shade) {
    const heights=[];
    function slope(x,y,x2,y2,rough) {
      if(x2-x<2){heights[x]=Math.round(y);return;}
      const mid = Math.floor((x+x2)/2);
      const ym=(y+y2)/2+(random()-.5)*Math.min(rough,25);
      slope(x,y,mid,ym,rough*.62);
      slope(mid,ym,x2,y2,rough*.62);
    }
    for(let i=1;i<points.length;i++){
      const [x1,y1]=points[i-1], [x2,y2]=points[i];
      slope(Math.round(x1*w),(mobile ? .235+y1*.65 : y1)*h,Math.round(x2*w),(mobile ? .235+y2*.65 : y2)*h,(x2-x1)*w*.23);
    }
    heights.forEach((y,x)=>{
      rect(x,y,1,h-y,c);
      if(shade && x>0 && heights[x-1]<y){
        for(let i=0;i<random()*20;i++) rect(x-i,y+i,1,1,shade);
      }
    });
    if(trees) for(let x=0;x<w;x+=1+Math.floor(random()*trees*.17)) {
      tree(x,heights[x]+1,Math.round((.3+random()*.7)*trees),c);
    }
    return heights;
  }
  ridge([[0,.33],[.055,.404],[.17,.303],[.35,.55],[.66,.55],[.796,.364],[.84,.416],[.947,.293],[1,.37]],'#ffdab1',0,'#ffe8c7');
  ridge([[0,.42],[.09,.337],[.175,.454],[.24,.39],[.52,.64],[.75,.43],[.85,.49],[.91,.427],[1,.37]],'#ffbf87',0,'#ffcc9e');
  ridge([[0,.365],[.115,.51],[.22,.448],[.46,.71],[.66,.55],[.855,.503],[.966,.405],[1,.43]],'#ffa76c',4);
  ridge([[0,.5],[.063,.462],[.192,.626],[.49,.75],[.76,.65],[.86,.555],[.92,.6],[1,.476]],'#ff8749',7);
  ridge([[0,.53],[.105,.675],[.248,.687],[.56,.86],[.828,.72],[.936,.57],[1,.605]],'#ee6731',12);
  ridge([[0,.65],[.06,.7],[.21,.782],[.48,.88],[.835,.762],[.946,.698],[1,.59]],'#c94a21',20);
  const ground=ridge([[0,.734],[.067,.793],[.183,.886],[.59,.96],[.867,.83],[.967,.717],[1,.695]],'#90381e',27);
  for (const [x,a] of [[.013,.26],[.055,.19],[.074,.135],[.118,.24],[.872,.21],[.926,.24],[.967,.18],[.995,.285]]) {
    tree(Math.round(x*w),ground[Math.round(x*w)]+6,Math.round(h*a),'#90381e');
  }
  ridge([[0,.87],[.084,.9],[.21,.97],[.75,1],[.938,.886],[1,.84]],'#672d1e',10);
}
new ResizeObserver(drawLandscape).observe(landscape);
