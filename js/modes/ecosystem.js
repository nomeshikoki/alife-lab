// 多状態・生態系モード（草 → ウサギ → キツネ）
import { rgb, hexToRgb } from '../util.js';
import { forEachInCircle, drawBrushPreview } from '../brush.js';
import { el, slider, section } from '../ui.js';

const RABBIT = 1, FOX = 2;

export const ECO_DEFAULTS = {
  grassGrow: 0.12,   // 草の回復速度（隣に草があるとさらに広がりやすい）
  rabbitBirth: 0.2,  // ウサギの繁殖確率（1世代あたり）
  rabbitStarve: 18,  // ウサギが何も食べずに生きられる世代数
  rabbitSeek: 0.8,   // ウサギが草のある方へ移動する優先度
  foxBirth: 0.12,
  foxStarve: 28,
  foxSeek: 0.9,
  initGrass: 0.5,
  initRabbit: 0.05,
  initFox: 0.01,
};

export const ECO_PRESETS = [
  { name: '周期的な共存', desc: '個体数が「草 → ウサギ → キツネ」の順に波打つ、ロトカ＝ヴォルテラ型の変動。', p: {} },
  { name: 'キツネが強すぎる', desc: 'キツネが飢えに強く、繁殖も速い。ウサギを食べ尽くして共倒れしやすい。', p: { foxBirth: 0.3, foxStarve: 60, foxSeek: 1 } },
  { name: '草が育たない', desc: '草の回復が遅い世界。全体の個体数が減り、少ない資源をぎりぎりで分け合う。', p: { grassGrow: 0.03 } },
  { name: '天敵なし', desc: 'キツネのいない世界。ウサギが草を食べ尽くす寸前で、振動のない平衡状態に落ち着く。天敵が「波」を生んでいたとわかる。', p: { initFox: 0 } },
];

const COL = {
  soil: rgb(...hexToRgb('#15110c')),
  grassA: rgb(...hexToRgb('#166534')),
  grassB: rgb(...hexToRgb('#15803d')),
  rabbit: rgb(...hexToRgb('#f1f5f9')),
  rabbitHungry: rgb(...hexToRgb('#94a3b8')),
  fox: rgb(...hexToRgb('#fb923c')),
  foxHungry: rgb(...hexToRgb('#9a3412')),
  wall: rgb(92, 100, 118),
};

export class EcoEngine {
  constructor(w, h) {
    this.torus = true;
    this.p = { ...ECO_DEFAULTS };
    this.resize(w, h);
  }
  resize(w, h) {
    this.w = w;
    this.h = h;
    const n = w * h;
    this.grass = new Uint8Array(n);
    this.animal = new Uint8Array(n);
    this.hunger = new Uint16Array(n);
    this.wall = new Uint8Array(n);
    this.moved = new Uint32Array(n);
    this.order = new Int32Array(n);
    for (let i = 0; i < n; i++) this.order[i] = i;
    this.buf1 = new Int32Array(8);
    this.buf2 = new Int32Array(8);
    this.generation = 0;
    this.buildNeighbors();
    this.count();
  }
  buildNeighbors() {
    const { w, h } = this;
    this.nb = new Int32Array(w * h * 8);
    let k = 0;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            let nx = x + dx, ny = y + dy;
            if (this.torus) {
              nx = (nx + w) % w;
              ny = (ny + h) % h;
              this.nb[k++] = ny * w + nx;
            } else this.nb[k++] = nx < 0 || ny < 0 || nx >= w || ny >= h ? -1 : ny * w + nx;
          }
  }
  setTorus(t) {
    this.torus = t;
    this.buildNeighbors();
  }
  clear() {
    this.grass.fill(0);
    this.animal.fill(0);
    this.hunger.fill(0);
    this.wall.fill(0);
    this.generation = 0;
    this.count();
  }
  randomize(rng) {
    const p = this.p;
    this.grass.fill(0);
    this.animal.fill(0);
    this.hunger.fill(0);
    for (let i = 0; i < this.grass.length; i++) {
      if (this.wall[i]) continue;
      if (rng() < p.initGrass) this.grass[i] = 1;
      const r = rng();
      if (r < p.initFox) {
        this.animal[i] = FOX;
        this.hunger[i] = Math.floor(rng() * p.foxStarve * 0.5);
      } else if (r < p.initFox + p.initRabbit) {
        this.animal[i] = RABBIT;
        this.hunger[i] = Math.floor(rng() * p.rabbitStarve * 0.5);
      }
    }
    this.generation = 0;
    this.count();
  }
  count() {
    let g = 0, r = 0, f = 0;
    for (let i = 0; i < this.grass.length; i++) {
      g += this.grass[i];
      const a = this.animal[i];
      if (a === RABBIT) r++;
      else if (a === FOX) f++;
    }
    this.nGrass = g;
    this.nRabbit = r;
    this.nFox = f;
  }
  step(rng) {
    const { w, h, grass, animal, hunger, wall, moved, order, nb, p } = this;
    const n = w * h;
    const stamp = ++this.generation;
    // 行動順をランダムに入れ替える（偏りをなくす）
    for (let i = n - 1; i > 0; i--) {
      const j = (rng() * (i + 1)) | 0;
      const t = order[i];
      order[i] = order[j];
      order[j] = t;
    }
    const food = this.buf1, free = this.buf2;
    for (let k = 0; k < n; k++) {
      const i = order[k];
      const a = animal[i];
      if (!a || moved[i] === stamp) continue;
      const isRabbit = a === RABBIT;
      const starve = isRabbit ? p.rabbitStarve : p.foxStarve;
      let hg = hunger[i] + 1;
      if (isRabbit && grass[i]) { grass[i] = 0; hg = 0; } // 足元の草を食べる
      if (hg > starve) { animal[i] = 0; continue; }       // 餓死
      let nf = 0, ne = 0;
      const base = i * 8;
      for (let d = 0; d < 8; d++) {
        const j = nb[base + d];
        if (j < 0 || wall[j]) continue;
        const b = animal[j];
        if (isRabbit) {
          if (b) continue;
          if (grass[j]) food[nf++] = j; else free[ne++] = j;
        } else {
          if (b === FOX) continue;
          if (b === RABBIT) food[nf++] = j; else free[ne++] = j;
        }
      }
      let target = -1;
      const seek = isRabbit ? p.rabbitSeek : p.foxSeek;
      if (nf && rng() < seek) target = food[(rng() * nf) | 0];
      else if (nf + ne) {
        const r = (rng() * (nf + ne)) | 0;
        target = r < nf ? food[r] : free[r - nf];
      }
      if (target < 0) { hunger[i] = hg; continue; } // 動けない
      if (isRabbit && grass[target]) { grass[target] = 0; hg = 0; }
      if (!isRabbit && animal[target] === RABBIT) hg = 0; // ウサギを捕食
      animal[target] = a;
      hunger[target] = hg;
      moved[target] = stamp;
      const birth = isRabbit ? p.rabbitBirth : p.foxBirth;
      if (hg < starve * 0.5 && rng() < birth) {
        // 元いた場所に子どもを残す。蓄え（starve - hg）を親子で半分ずつ分け合う
        const share = starve - Math.ceil((starve - hg) / 2);
        hunger[target] = share;
        animal[i] = a;
        hunger[i] = share;
        moved[i] = stamp;
      } else animal[i] = 0;
    }
    // 草の成長：隣の草が多いほど広がりやすい
    const gg = p.grassGrow;
    for (let i = 0; i < n; i++) {
      if (grass[i] || wall[i]) continue;
      let c = 0;
      const base = i * 8;
      for (let d = 0; d < 8; d++) {
        const j = nb[base + d];
        if (j >= 0) c += grass[j];
      }
      // 種が飛んでくる分（gg × 0.3）＋ 隣の草から広がる分
      if (rng() < gg * (0.3 + (0.7 * c) / 8)) grass[i] = 1;
    }
    this.count();
  }
}

export class EcosystemMode {
  constructor() {
    this.id = 'eco';
    this.label = '生態系';
    this.sub = '草・ウサギ・キツネ';
    this.sizes = [100, 160, 240, 320];
    this.size = 160;
    this.supportsWall = true;
    this.normalizeChart = true;
    this.engine = new EcoEngine(this.size, this.size);
    this.tools = [
      { id: 'grass', label: '草を撒く', icon: '🌿' },
      { id: 'rabbit', label: 'ウサギを放つ', icon: '🐇' },
      { id: 'fox', label: 'キツネを放つ', icon: '🦊' },
      { id: 'wall', label: '壁', icon: '🧱', hint: '動物が通れない障害物' },
      { id: 'erase', label: '消す', icon: '🧽' },
      { id: 'meteor', label: '隕石', icon: '☄️', oneShot: true },
    ];
    this.defaultTool = 'rabbit';
    this.resetAnalysis();
  }
  get width() { return this.engine.w; }
  get height() { return this.engine.h; }
  get generation() { return this.engine.generation; }
  get torus() { return this.engine.torus; }
  setEdge(t) { this.engine.setTorus(t); }
  setSize(n) {
    this.size = n;
    const t = this.engine.torus, p = this.engine.p;
    this.engine = new EcoEngine(n, n);
    this.engine.p = p;
    this.engine.setTorus(t);
    this.resetAnalysis();
  }
  randomize(rng) {
    this.engine.randomize(rng);
    this.resetAnalysis();
  }
  clear() {
    this.engine.clear();
    this.resetAnalysis();
  }
  step(rng) {
    this.engine.step(rng);
    this.analyze();
  }
  resetAnalysis() {
    this.hist = [];
    this.status = { kind: 'idle', text: '観察待ち' };
  }
  analyze() {
    const e = this.engine;
    this.hist.push(e.nRabbit);
    if (this.hist.length > 800) this.hist.shift();
    if (!e.nRabbit && !e.nFox) this.status = { kind: 'dead', text: '動物が全滅：草原だけが残りました' };
    else if (!e.nRabbit) this.status = { kind: 'decay', text: 'ウサギが絶滅：キツネもやがて飢え死にします' };
    else if (!e.nFox) this.status = { kind: 'grow', text: 'キツネが絶滅：ウサギと草だけの世界です' };
    else {
      const period = estimatePeriod(this.hist);
      this.status = period
        ? { kind: 'osc', text: `共存中：個体数がおよそ ${period} 世代周期で振動しています` }
        : { kind: 'chaos', text: '共存中：個体数の変動を観察しています…' };
    }
  }
  getStats() {
    const e = this.engine;
    return [
      { key: 'grass', label: '草', color: '#22c55e', value: e.nGrass },
      { key: 'rabbit', label: 'ウサギ', color: '#e2e8f0', value: e.nRabbit },
      { key: 'fox', label: 'キツネ', color: '#fb923c', value: e.nFox },
    ];
  }
  hudText() {
    const e = this.engine;
    return `草 ${e.nGrass.toLocaleString()} ／ ウサギ ${e.nRabbit.toLocaleString()} ／ キツネ ${e.nFox.toLocaleString()}`;
  }
  render(buf) {
    const { grass, animal, hunger, wall, p } = this.engine;
    const rh = p.rabbitStarve * 0.6, fh = p.foxStarve * 0.6;
    // 草の色むら（セルごとに固定のランダム値）
    if (!this.noise || this.noise.length !== grass.length) {
      this.noise = new Uint8Array(grass.length);
      for (let i = 0; i < grass.length; i++) this.noise[i] = Math.random() < 0.5 ? 1 : 0;
    }
    const noise = this.noise;
    for (let i = 0; i < grass.length; i++) {
      const a = animal[i];
      if (a === RABBIT) buf[i] = hunger[i] > rh ? COL.rabbitHungry : COL.rabbit;
      else if (a === FOX) buf[i] = hunger[i] > fh ? COL.foxHungry : COL.fox;
      else if (wall[i]) buf[i] = COL.wall;
      else if (grass[i]) buf[i] = noise[i] ? COL.grassA : COL.grassB;
      else buf[i] = COL.soil;
    }
  }
  paint(tool, cx, cy, size, rng) {
    const e = this.engine;
    const each = (r, fn) => forEachInCircle(cx, cy, r, e.w, e.h, e.torus, (x, y) => fn(y * e.w + x));
    switch (tool) {
      case 'grass': each(size + 1, (i) => { if (!e.wall[i] && rng() < 0.6) e.grass[i] = 1; }); break;
      case 'rabbit': each(size, (i) => { if (!e.wall[i] && !e.animal[i] && rng() < 0.25) { e.animal[i] = RABBIT; e.hunger[i] = 0; } }); break;
      case 'fox': each(size, (i) => { if (!e.wall[i] && !e.animal[i] && rng() < 0.15) { e.animal[i] = FOX; e.hunger[i] = 0; } }); break;
      case 'wall': each(size - 1, (i) => { e.wall[i] = 1; e.animal[i] = 0; e.grass[i] = 0; }); break;
      case 'erase': each(size, (i) => { e.wall[i] = 0; e.animal[i] = 0; e.grass[i] = 0; }); break;
      case 'meteor': each(size * 3 + 4, (i) => { e.wall[i] = 0; e.animal[i] = 0; e.grass[i] = 0; }); break;
    }
    e.count();
  }
  drawOverlay(octx, cx, cy, tool, size) {
    const e = this.engine;
    const r = { grass: size + 1, wall: size - 1, meteor: size * 3 + 4 }[tool] ?? size;
    const color = tool === 'meteor' ? 'rgba(251,146,60,0.35)' : tool === 'erase' ? 'rgba(248,113,113,0.35)' : 'rgba(255,255,255,0.25)';
    drawBrushPreview(octx, cx, cy, r, e.w, e.h, e.torus, color);
  }
  getParams() {
    const p = this.engine.p, d = ECO_DEFAULTS, out = {};
    for (const k of Object.keys(d)) if (p[k] !== d[k]) out['e_' + k] = String(p[k]);
    return out;
  }
  setParams(q) {
    for (const k of Object.keys(ECO_DEFAULTS)) {
      const v = parseFloat(q['e_' + k]);
      if (!Number.isNaN(v)) this.engine.p[k] = v;
    }
    this.refreshSliders?.();
  }
  buildPanel(root, app) {
    const p = this.engine.p;
    const pct = (v) => Math.round(v * 100) + '%';
    const sliders = {};
    const S = (key, label, min, max, step, format, hint) => {
      sliders[key] = slider({
        label, min, max, step, value: p[key], format, hint,
        onInput: (v) => { p[key] = v; app.paramsChanged(); },
      });
      return sliders[key];
    };
    const gen = (v) => v + ' 世代';
    this.refreshSliders = () => {
      for (const [k, s] of Object.entries(sliders)) s.set(this.engine.p[k]);
    };
    const desc = el('p', { class: 'preset-desc', text: ECO_PRESETS[0].desc });
    const presetBtns = ECO_PRESETS.map((pr, idx) =>
      el('button', {
        type: 'button', class: 'chip' + (idx === 0 ? ' on' : ''), text: pr.name, title: pr.desc,
        onclick: () => {
          Object.assign(this.engine.p, ECO_DEFAULTS, pr.p);
          this.refreshSliders();
          presetBtns.forEach((b) => b.classList.remove('on'));
          presetBtns[idx].classList.add('on');
          desc.textContent = pr.desc;
          app.restart();
        },
      })
    );
    root.append(
      section('シナリオ', [el('div', { class: 'chips' }, presetBtns), desc]),
      section('🌿 草', [S('grassGrow', '回復速度', 0.01, 0.5, 0.01, pct, '空き地に草が生える速さ。隣に草があるとさらに生えやすい')]),
      section('🐇 ウサギ（草食）', [
        S('rabbitBirth', '繁殖確率', 0, 0.6, 0.01, pct),
        S('rabbitStarve', '空腹による寿命', 3, 80, 1, gen, '何も食べずに生きられる世代数'),
        S('rabbitSeek', '草へ向かう優先度', 0, 1, 0.05, pct, '0ならランダムに歩き、1なら必ず草のある方へ進む'),
      ]),
      section('🦊 キツネ（肉食）', [
        S('foxBirth', '繁殖確率', 0, 0.6, 0.01, pct),
        S('foxStarve', '空腹による寿命', 3, 150, 1, gen),
        S('foxSeek', '獲物へ向かう優先度', 0, 1, 0.05, pct),
      ]),
      section('初期配置（ランダム初期化で反映）', [
        S('initGrass', '草', 0, 1, 0.01, pct),
        S('initRabbit', 'ウサギ', 0, 0.3, 0.005, pct),
        S('initFox', 'キツネ', 0, 0.1, 0.002, (v) => (v * 100).toFixed(1) + '%'),
      ]),
      el('p', { class: 'note', text: '色が暗くなった動物は空腹です。グラフは系列ごとに正規化しているので、ピークのずれ（位相差）に注目してください。' })
    );
  }
}

/** 移動平均したあとの山と山の間隔から周期を推定する */
export function estimatePeriod(hist) {
  if (hist.length < 200) return 0;
  const sm = [];
  const k = 6;
  for (let i = k; i < hist.length - k; i++) {
    let s = 0;
    for (let j = -k; j <= k; j++) s += hist[i + j];
    sm.push(s / (2 * k + 1));
  }
  const mean = sm.reduce((a, b) => a + b, 0) / sm.length;
  const max = Math.max(...sm), min = Math.min(...sm);
  if (max - min < mean * 0.15) return 0; // 振幅が小さい
  const peaks = [];
  const win = 12;
  for (let i = win; i < sm.length - win; i++) {
    if (sm[i] < mean) continue;
    let isPeak = true;
    for (let j = i - win; j <= i + win; j++) if (sm[j] > sm[i]) { isPeak = false; break; }
    if (isPeak && (!peaks.length || i - peaks[peaks.length - 1] > win)) peaks.push(i);
  }
  if (peaks.length < 3) return 0;
  const d = [];
  for (let i = 1; i < peaks.length; i++) d.push(peaks[i] - peaks[i - 1]);
  return Math.round(d.reduce((a, b) => a + b, 0) / d.length);
}
