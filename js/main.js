// アプリ本体：モード切替・描画ループ・ツール操作・URL共有
import { ClassicMode } from './modes/classic.js';
import { EcosystemMode } from './modes/ecosystem.js';
import { ContinuousMode } from './modes/continuous.js';
import { StatsChart } from './chart.js';
import { mulberry32, randomSeed } from './util.js';
import { el } from './ui.js';
import { strokeLine } from './brush.js';

const $ = (id) => document.getElementById(id);
const SPEEDS = [1, 2, 4, 8, 15, 30, 60, 120, 240, 480]; // 目標の世代/秒

const world = $('world');
const overlay = $('overlay');
const ctx = world.getContext('2d');
const octx = overlay.getContext('2d');
const chart = new StatsChart($('chart'), $('legend'));

const app = {
  modes: { classic: new ClassicMode(), eco: new EcosystemMode(), cont: new ContinuousMode() },
  mode: null,
  running: false,
  speedIdx: 5,
  seed: randomSeed(),
  rng: Math.random,
  tool: null,
  brush: 3,
  hover: null,
  painting: false,
  last: null,
  needsRender: true,
  panels: {},

  // ---- モード ----
  setMode(id) {
    const m = this.modes[id] || this.modes.classic;
    this.mode = m;
    document.querySelectorAll('#modeTabs button').forEach((b) => b.classList.toggle('on', b.dataset.mode === m.id));
    // パネルはモードごとに一度だけ作って使い回す（設定を保持するため）
    for (const p of Object.values(this.panels)) p.hidden = true;
    if (!this.panels[m.id]) {
      const p = el('div');
      m.buildPanel(p, this);
      $('modePanel').append(p);
      this.panels[m.id] = p;
    }
    this.panels[m.id].hidden = false;
    this.buildTools();
    chart.normalize = !!m.normalizeChart;
    $('normChart').checked = chart.normalize;
    this.syncShape();
    if (!m.initialized) {
      m.initialized = true;
      this.randomize(this.seed);
    } else {
      chart.reset(m.getStats());
      this.paramsChanged();
    }
  },
  /** グリッドの大きさや境界の種類が変わったとき（連続値モードのサブ切替など） */
  modeShapeChanged() {
    this.buildTools();
    this.syncShape();
    this.randomize(this.seed);
  },
  syncShape() {
    const m = this.mode;
    const sel = $('size');
    sel.innerHTML = '';
    for (const n of m.sizes) sel.append(el('option', { value: n, text: `${n} × ${n}`, selected: n === m.size }));
    document.querySelectorAll('#edgeSeg button').forEach((b) => {
      const isTorus = b.dataset.edge === 'torus';
      b.classList.toggle('on', isTorus === m.torus);
      b.disabled = !isTorus && !m.supportsWall;
      b.title = b.disabled ? 'このシミュレーションはトーラス固定です' : isTorus ? '右端と左端、上端と下端がつながっている' : '画面の外は常に「死」';
    });
    this.resizeCanvas();
  },
  buildTools() {
    const box = $('tools');
    box.innerHTML = '';
    const m = this.mode;
    if (!m.tools.some((t) => t.id === this.tool)) this.tool = m.defaultTool;
    m.tools.forEach((t, i) => {
      box.append(el('button', {
        type: 'button', class: 'tool' + (t.id === this.tool ? ' on' : ''), 'data-tool': t.id,
        title: `${t.hint || t.label}（${i + 1}）`,
        onclick: () => this.selectTool(t.id),
      }, [el('span', { class: 'tool-icon', text: t.icon }), el('span', { text: t.label })]));
    });
  },
  selectTool(id) {
    this.tool = id;
    document.querySelectorAll('#tools .tool').forEach((b) => b.classList.toggle('on', b.dataset.tool === id));
    this.needsRender = true;
  },

  // ---- シミュレーション ----
  randomize(seed) {
    this.seed = seed;
    $('seed').value = seed;
    this.mode.randomize(mulberry32(seed));
    // 繁殖や移動などの確率的な処理もシードから決める（介入しなければ毎回同じ展開になる）
    this.rng = mulberry32((seed * 2654435761) ^ 0x5bd1e995);
    chart.reset(this.mode.getStats());
    chart.push(this.mode.generation, this.mode.getStats());
    this.needsRender = true;
    this.paramsChanged();
  },
  restart() {
    this.randomize(this.seed);
  },
  step() {
    this.mode.step(this.rng);
    chart.push(this.mode.generation, this.mode.getStats());
  },
  setRunning(on) {
    this.running = on;
    $('playBtn').textContent = on ? '⏸ 一時停止' : '▶ 再生';
    $('playBtn').classList.toggle('active', on);
  },

  // ---- 描画 ----
  resizeCanvas() {
    const m = this.mode;
    world.width = overlay.width = m.width;
    world.height = overlay.height = m.height;
    this.image = ctx.createImageData(m.width, m.height);
    this.buf = new Uint32Array(this.image.data.buffer);
    this.needsRender = true;
  },
  render() {
    const m = this.mode;
    m.render(this.buf);
    ctx.putImageData(this.image, 0, 0);
    octx.clearRect(0, 0, overlay.width, overlay.height);
    if (this.hover) m.drawOverlay(octx, this.hover[0], this.hover[1], this.tool, this.brush);
    $('hudGen').textContent = `世代 ${m.generation.toLocaleString()}`;
    $('hudPop').textContent = m.hudText();
  },
  updateBadge() {
    const s = this.mode.status;
    const b = $('badge');
    b.className = 'badge kind-' + s.kind;
    $('badgeText').textContent = s.text;
  },

  // ---- URL ----
  buildUrl(withState) {
    const m = this.mode;
    const q = new URLSearchParams();
    q.set('mode', m.id);
    for (const [k, v] of Object.entries(m.getParams())) q.set(k, v);
    q.set('size', m.size);
    q.set('edge', m.torus ? 'torus' : 'wall');
    q.set('seed', this.seed);
    if (withState && m.encodeState) {
      const s = m.encodeState();
      if (s) q.set('s', s);
    }
    return location.origin + location.pathname + '?' + q.toString();
  },
  paramsChanged() {
    clearTimeout(this._urlTimer);
    this._urlTimer = setTimeout(() => {
      const url = this.buildUrl(false);
      history.replaceState(null, '', url);
      $('urlBox').value = url;
    }, 250);
  },
  loadFromUrl() {
    const q = Object.fromEntries(new URLSearchParams(location.search));
    if (!q.mode) return false;
    const m = this.modes[q.mode];
    if (!m) return false;
    m.setParams(q);
    const n = parseInt(q.size, 10);
    if (m.sizes.includes(n)) m.setSize(n);
    if (q.edge) m.setEdge(q.edge !== 'wall' || !m.supportsWall);
    const seed = parseInt(q.seed, 10);
    if (!Number.isNaN(seed)) this.seed = seed;
    this.setMode(m.id);
    if (q.s && m.decodeState) {
      m.decodeState(q.s);
      chart.reset(m.getStats());
      this.needsRender = true;
    }
    return true;
  },
};

// ---- タブ ----
for (const m of Object.values(app.modes)) {
  $('modeTabs').append(el('button', {
    type: 'button', 'data-mode': m.id, onclick: () => { app.setMode(m.id); window.scrollTo({ top: 0 }); },
  }, [el('b', { text: m.label }), el('small', { text: m.sub })]));
}

// ---- 操作パネル ----
$('playBtn').onclick = () => app.setRunning(!app.running);
$('stepBtn').onclick = () => { app.setRunning(false); app.step(); app.needsRender = true; };
$('randomBtn').onclick = () => app.randomize(parseInt($('seed').value, 10) || 0);
$('newSeedBtn').onclick = () => app.randomize(randomSeed());
$('clearBtn').onclick = () => {
  app.mode.clear();
  chart.reset(app.mode.getStats());
  app.needsRender = true;
};
$('seed').onchange = () => app.randomize(parseInt($('seed').value, 10) || 0);
$('speed').oninput = () => {
  app.speedIdx = +$('speed').value;
  $('speedVal').textContent = `${SPEEDS[app.speedIdx]} 世代/秒${app.speedIdx >= 7 ? '（上限）' : ''}`;
};
$('speed').oninput();
$('size').onchange = () => {
  app.mode.setSize(parseInt($('size').value, 10));
  app.resizeCanvas();
  app.randomize(app.seed);
};
document.querySelectorAll('#edgeSeg button').forEach((b) => {
  b.onclick = () => {
    app.mode.setEdge(b.dataset.edge === 'torus');
    app.syncShape();
    app.paramsChanged();
  };
});
$('brushSize').oninput = () => {
  app.brush = +$('brushSize').value;
  $('brushVal').textContent = app.brush;
  app.needsRender = true;
};
$('normChart').onchange = () => {
  chart.normalize = $('normChart').checked;
  chart.dirty = true;
};

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 1800);
}
async function copy(text) {
  $('urlBox').value = text;
  try {
    await navigator.clipboard.writeText(text);
    toast('URLをコピーしました');
  } catch {
    $('urlBox').select();
    toast('URLを選択しました。コピーしてください');
  }
}
$('copyUrlBtn').onclick = () => copy(app.buildUrl(false));
$('copyStateBtn').onclick = () => {
  if (!app.mode.encodeState) {
    toast('盤面の保存はクラシックモードのみ対応です。シードで再現できます');
    copy(app.buildUrl(false));
    return;
  }
  const url = app.buildUrl(true);
  if (url.length > 8000) toast('盤面が大きいためURLが長くなっています');
  copy(url);
};

// ---- キャンバス上のツール操作 ----
function toGrid(e) {
  const r = world.getBoundingClientRect();
  const m = app.mode;
  const x = Math.floor(((e.clientX - r.left) / r.width) * m.width);
  const y = Math.floor(((e.clientY - r.top) / r.height) * m.height);
  return [Math.max(0, Math.min(m.width - 1, x)), Math.max(0, Math.min(m.height - 1, y))];
}
const toolInfo = () => app.mode.tools.find((t) => t.id === app.tool) || {};
const paintAt = (x, y) => app.mode.paint(app.tool, x, y, app.brush, app.rng);

world.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  world.setPointerCapture(e.pointerId);
  const [x, y] = toGrid(e);
  app.hover = [x, y];
  paintAt(x, y);
  if (!toolInfo().oneShot) {
    app.painting = true;
    app.last = [x, y];
  }
  app.needsRender = true;
});
world.addEventListener('pointermove', (e) => {
  const [x, y] = toGrid(e);
  app.hover = [x, y];
  if (app.painting) {
    strokeLine(app.last[0], app.last[1], x, y, paintAt);
    app.last = [x, y];
  }
  app.needsRender = true;
});
const endPaint = () => { app.painting = false; };
world.addEventListener('pointerup', endPaint);
world.addEventListener('pointercancel', endPaint);
world.addEventListener('pointerleave', () => {
  if (!app.painting) app.hover = null;
  app.needsRender = true;
});

// ---- キーボード ----
window.addEventListener('keydown', (e) => {
  if (e.target.matches('input[type=text], input[type=number], input:not([type]), select, textarea') || e.metaKey || e.ctrlKey) return;
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); app.setRunning(!app.running); }
  else if (k === 'n') $('stepBtn').click();
  else if (k === 'c') $('clearBtn').click();
  else if (/^[1-9]$/.test(k)) {
    const t = app.mode.tools[+k - 1];
    if (t) app.selectTool(t.id);
  } else if (app.mode.onKey?.(k)) {
    if (k === 'r' || k === 'f') app.selectTool('stamp');
    app.needsRender = true;
  }
});

// ---- メインループ ----
let acc = 0, lastT = performance.now(), stepsThisSec = 0, secT = lastT, frame = 0;
function loop(t) {
  const dt = Math.min(100, t - lastT);
  lastT = t;
  if (app.running) {
    acc += (dt * SPEEDS[app.speedIdx]) / 1000;
    const t0 = performance.now();
    let done = 0;
    // 時間予算（約12ms）の範囲で、目標の世代数だけ進める
    while (acc >= 1 && performance.now() - t0 < 12) {
      app.step();
      acc -= 1;
      done++;
    }
    if (acc > 2) acc = 0; // 計算が追いつかないときは捨てる
    if (done) {
      app.needsRender = true;
      stepsThisSec += done;
    }
  }
  if (app.needsRender) {
    app.render();
    app.needsRender = false;
  }
  if (frame++ % 2 === 0) {
    chart.draw();
    app.updateBadge();
  }
  if (t - secT > 1000) {
    $('hudFps').textContent = app.running ? `${Math.round((stepsThisSec * 1000) / (t - secT))} 世代/秒` : '停止中';
    stepsThisSec = 0;
    secT = t;
  }
  requestAnimationFrame(loop);
}

// ---- 起動 ----
if (!app.loadFromUrl()) app.setMode('classic');
app.setRunning(true);
requestAnimationFrame(loop);
window.app = app; // デバッグ用
