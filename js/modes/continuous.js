// 連続値・滑らかな人工生命モード（Lenia ／ グレイ＝スコット反応拡散）
import { buildLUT, clamp } from '../util.js';
import { forEachInCircle, drawBrushPreview } from '../brush.js';
import { el, slider, section, segmented } from '../ui.js';
import { CREATURE } from '../lenia-creature.js';

/**
 * Lenia：セルは 0.0〜1.0 の連続値。リング状のカーネルで周囲を重み付き平均し、
 * 成長関数 G(u) に従って少しずつ値を変える。サイズは 2 の累乗（端の折り返しをビット演算で行う）
 */
export class LeniaEngine {
  constructor(n) {
    this.R = 13;
    this.mu = 0.15;
    this.sigma = 0.015;
    this.dt = 0.1;
    this.seedMode = 'creatures';
    this.resize(n);
  }
  resize(n) {
    this.N = n;
    this.mask = n - 1;
    this.A = new Float32Array(n * n);
    this.U = new Float32Array(n * n);
    this.generation = 0;
    this.mass = 0;
    this.change = 0;
    this.buildKernel();
  }
  buildKernel() {
    const R = Math.round(this.R);
    const dx = [], dy = [], w = [];
    let sum = 0;
    for (let y = -R; y <= R; y++)
      for (let x = -R; x <= R; x++) {
        const r = Math.sqrt(x * x + y * y) / R;
        if (r <= 0 || r >= 1) continue;
        const v = Math.exp(4 - 1 / (r * (1 - r))); // r=0.5 で最大になる滑らかなリング
        if (v < 1e-4) continue;
        dx.push(x); dy.push(y); w.push(v);
        sum += v;
      }
    this.kdx = Int32Array.from(dx);
    this.kdy = Int32Array.from(dy);
    this.kw = Float32Array.from(w.map((v) => v / sum));
    this.kernelImage = { R, dx, dy, w: w.map((v) => v / Math.max(...w)) };
  }
  clear() {
    this.A.fill(0);
    this.generation = 0;
    this.mass = 0;
  }
  randomize(rng) {
    this.clear();
    const { N, R } = this;
    if (this.seedMode === 'blobs') {
      const blobs = Math.max(2, Math.round((N * N) / (R * R * 28)));
      for (let b = 0; b < blobs; b++) this.addBlob(Math.floor(rng() * N), Math.floor(rng() * N), Math.round(R * 1.1), rng);
    } else {
      // 生き物を、互いに離れた位置へ同じ向きで配置する（衝突させたいときはツールで追加）
      const count = Math.max(1, Math.round((N * N) / ((R * 5.5) ** 2)));
      const rot = Math.floor(rng() * 4), flip = rng() < 0.5;
      const placed = [];
      for (let t = 0; t < count * 30 && placed.length < count; t++) {
        const x = Math.floor(rng() * N), y = Math.floor(rng() * N);
        const far = placed.every(([px, py]) => {
          const dx = Math.min(Math.abs(px - x), N - Math.abs(px - x));
          const dy = Math.min(Math.abs(py - y), N - Math.abs(py - y));
          return dx * dx + dy * dy > (R * 3) ** 2;
        });
        if (!far) continue;
        placed.push([x, y]);
        this.addCreature(x, y, rot, flip);
      }
    }
    this.measure(0);
  }
  /** 生き物をカーネル半径 R に合わせて拡大縮小し、回転・反転して置く */
  addCreature(cx, cy, rot = 0, flip = false) {
    const { N, mask, A } = this;
    const sc = this.R / CREATURE.R;
    const W = Math.round(CREATURE.w * sc), H = Math.round(CREATURE.h * sc);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const sx = Math.min(CREATURE.w - 1, Math.floor(x / sc));
        const sy = Math.min(CREATURE.h - 1, Math.floor(y / sc));
        const v = CREATURE.cells[sy * CREATURE.w + (flip ? CREATURE.w - 1 - sx : sx)] / 100;
        if (!v) continue;
        let ox = x - (W >> 1), oy = y - (H >> 1);
        for (let k = 0; k < rot; k++) [ox, oy] = [-oy, ox];
        const i = ((cy + oy) & mask) * N + ((cx + ox) & mask);
        A[i] = Math.max(A[i], v);
      }
  }
  addBlob(cx, cy, r, rng) {
    const { N, mask, A } = this;
    for (let y = -r; y <= r; y++)
      for (let x = -r; x <= r; x++) {
        if (x * x + y * y > r * r) continue;
        A[((cy + y) & mask) * N + ((cx + x) & mask)] = rng() * 0.9 + 0.1 * rng();
      }
  }
  step() {
    const { N, mask, A, U, kdx, kdy, kw, mu, sigma, dt } = this;
    U.fill(0);
    for (let k = 0; k < kw.length; k++) {
      const dx = kdx[k], dy = kdy[k], wk = kw[k];
      for (let y = 0; y < N; y++) {
        const src = ((y + dy) & mask) * N, dst = y * N;
        for (let x = 0; x < N; x++) U[dst + x] += wk * A[src + ((x + dx) & mask)];
      }
    }
    const inv = 1 / (2 * sigma * sigma);
    let change = 0;
    for (let i = 0; i < A.length; i++) {
      const d = U[i] - mu;
      const g = 2 * Math.exp(-d * d * inv) - 1; // 成長関数：-1〜+1
      let a = A[i] + dt * g;
      a = a < 0 ? 0 : a > 1 ? 1 : a;
      change += Math.abs(a - A[i]);
      A[i] = a;
    }
    this.generation++;
    this.measure(change);
  }
  measure(change) {
    let m = 0;
    for (let i = 0; i < this.A.length; i++) m += this.A[i];
    this.mass = m / this.A.length;
    this.change = change / this.A.length;
  }
}

/** グレイ＝スコット反応拡散：2種類の化学物質 A, B が反応しながら拡散する */
export class GrayScottEngine {
  constructor(n) {
    this.f = 0.0367;
    this.k = 0.0649;
    this.substeps = 10;
    this.torus = true;
    this.resize(n);
  }
  resize(n) {
    this.N = n;
    const s = n * n;
    this.A = new Float32Array(s).fill(1);
    this.B = new Float32Array(s);
    this.A2 = new Float32Array(s);
    this.B2 = new Float32Array(s);
    this.generation = 0;
    this.mass = 0;
    this.change = 0;
  }
  clear() {
    this.A.fill(1);
    this.B.fill(0);
    this.generation = 0;
    this.mass = 0;
  }
  randomize(rng) {
    this.clear();
    const N = this.N;
    const seeds = Math.max(3, Math.round((N * N) / 2500));
    for (let s = 0; s < seeds; s++) this.drop(Math.floor(rng() * N), Math.floor(rng() * N), 3 + Math.floor(rng() * 5), rng);
    this.measure(0);
  }
  drop(cx, cy, r, rng) {
    const N = this.N;
    for (let y = -r; y <= r; y++)
      for (let x = -r; x <= r; x++) {
        const px = (cx + x + N) % N, py = (cy + y + N) % N;
        const i = py * N + px;
        this.B[i] = 0.9 + 0.1 * rng();
        this.A[i] = 0.1;
      }
  }
  iterate() {
    const { N, f, k } = this;
    const A = this.A, B = this.B, A2 = this.A2, B2 = this.B2;
    const Da = 1.0, Db = 0.5, kf = k + f;
    const t = this.torus;
    for (let y = 0; y < N; y++) {
      const ym = (y > 0 ? y - 1 : t ? N - 1 : 0) * N;
      const yp = (y < N - 1 ? y + 1 : t ? 0 : N - 1) * N;
      const yc = y * N;
      for (let x = 0; x < N; x++) {
        const xm = x > 0 ? x - 1 : t ? N - 1 : 0;
        const xp = x < N - 1 ? x + 1 : t ? 0 : N - 1;
        const i = yc + x;
        const a = A[i], b = B[i];
        const lapA = -a + 0.2 * (A[ym + x] + A[yp + x] + A[yc + xm] + A[yc + xp]) +
          0.05 * (A[ym + xm] + A[ym + xp] + A[yp + xm] + A[yp + xp]);
        const lapB = -b + 0.2 * (B[ym + x] + B[yp + x] + B[yc + xm] + B[yc + xp]) +
          0.05 * (B[ym + xm] + B[ym + xp] + B[yp + xm] + B[yp + xp]);
        const abb = a * b * b;
        let na = a + Da * lapA - abb + f * (1 - a);
        let nb = b + Db * lapB + abb - kf * b;
        A2[i] = na < 0 ? 0 : na > 1 ? 1 : na;
        B2[i] = nb < 0 ? 0 : nb > 1 ? 1 : nb;
      }
    }
    this.A = A2; this.A2 = A;
    this.B = B2; this.B2 = B;
  }
  step() {
    const before = this.B.slice();
    for (let s = 0; s < this.substeps; s++) this.iterate();
    let ch = 0;
    for (let i = 0; i < before.length; i++) ch += Math.abs(this.B[i] - before[i]);
    this.generation++;
    this.measure(ch);
  }
  measure(ch) {
    let m = 0;
    for (let i = 0; i < this.B.length; i++) m += this.B[i];
    this.mass = m / this.B.length;
    this.change = ch / this.B.length;
  }
}

export const LENIA_PRESETS = [
  { name: 'オービウム型', desc: '標準的なLenia。丸い「生き物」が形を保ったまま滑るように泳ぐ。ぶつかると何が起きる？', p: { R: 13, mu: 0.15, sigma: 0.015, dt: 0.1, seedMode: 'creatures' } },
  { name: 'ふくよかな個体', desc: '成長の幅 σ を少し広げた世界。生き物はひと回り大きくなるが、まだ形を保てる。', p: { R: 13, mu: 0.15, sigma: 0.019, dt: 0.1, seedMode: 'creatures' } },
  { name: '増殖する細胞', desc: 'σ が臨界値を超えた世界。生き物が分裂をくり返し、やがて世界を組織で覆い尽くす。', p: { R: 13, mu: 0.14, sigma: 0.022, dt: 0.1, seedMode: 'creatures' } },
  { name: '消えゆく世界', desc: 'σ をわずかに狭めただけで、同じ生き物が形を保てずに溶けていく。これも相転移。', p: { R: 13, mu: 0.15, sigma: 0.013, dt: 0.1, seedMode: 'creatures' } },
  { name: '膜とうねり', desc: '大きなカーネルとランダムな塊から始める世界。膜のような組織が広がってうねる。', p: { R: 18, mu: 0.17, sigma: 0.03, dt: 0.1, seedMode: 'blobs' } },
];

export const GS_PRESETS = [
  { name: '細胞分裂', desc: '点が増えては分裂していく。顕微鏡で見る細胞のよう。', p: { f: 0.0367, k: 0.0649 } },
  { name: 'サンゴ', desc: '枝分かれしながら成長するサンゴ状の模様。', p: { f: 0.0545, k: 0.062 } },
  { name: '迷路・指紋', desc: '指紋や脳のしわのような縞模様が広がる。', p: { f: 0.029, k: 0.057 } },
  { name: 'ミミズ', desc: '細長いミミズのような線が伸びて、互いを避ける。', p: { f: 0.078, k: 0.061 } },
  { name: '穴あき', desc: '一面に広がった物質に、穴がぽつぽつと開いていく。', p: { f: 0.039, k: 0.058 } },
  { name: 'カオス', desc: '波が生まれては壊れ、いつまでも落ち着かない。', p: { f: 0.026, k: 0.051 } },
];

const LENIA_LUT = buildLUT([
  [0, '#04050b'],
  [0.15, '#0b1d4a'],
  [0.4, '#0e7490'],
  [0.65, '#2dd4bf'],
  [0.85, '#fde68a'],
  [1, '#fff7ed'],
]);
const GS_LUT = buildLUT([
  [0, '#06080f'],
  [0.25, '#3b0764'],
  [0.5, '#be185d'],
  [0.75, '#fb923c'],
  [1, '#fef3c7'],
]);

export class ContinuousMode {
  constructor() {
    this.id = 'cont';
    this.label = '連続値';
    this.sub = 'Lenia・反応拡散';
    this.kind = 'lenia';
    this.lenia = new LeniaEngine(128);
    this.gs = new GrayScottEngine(256);
    this.normalizeChart = true;
    this.allTools = [
      { id: 'creature', label: '生き物を置く', icon: '🦠', hint: 'Lenia：泳ぐ生き物を1体置く（向きはランダム）', oneShot: true },
      { id: 'add', label: '生命を注ぐ', icon: '💧', hint: 'Lenia：ランダムな塊を置く／反応拡散：物質Bを垂らす' },
      { id: 'erase', label: '消す', icon: '🧽' },
      { id: 'meteor', label: '隕石', icon: '☄️', oneShot: true },
    ];
    this.resetAnalysis();
  }
  get engine() { return this.kind === 'lenia' ? this.lenia : this.gs; }
  get tools() { return this.kind === 'lenia' ? this.allTools : this.allTools.filter((t) => t.id !== 'creature'); }
  get defaultTool() { return this.kind === 'lenia' ? 'creature' : 'add'; }
  get sizes() { return this.kind === 'lenia' ? [64, 128, 256] : [128, 256, 384]; }
  get size() { return this.engine.N; }
  get supportsWall() { return this.kind === 'gs'; }
  get width() { return this.engine.N; }
  get height() { return this.engine.N; }
  get generation() { return this.engine.generation; }
  get torus() { return this.kind === 'lenia' ? true : this.gs.torus; }
  setEdge(t) { this.gs.torus = t; }
  setSize(n) {
    if (!this.sizes.includes(n)) return;
    this.engine.resize(n);
    this.resetAnalysis();
  }
  setKind(k, app) {
    this.kind = k;
    this.resetAnalysis();
    this.refreshPanel?.();
    app?.modeShapeChanged();
  }
  randomize(rng) {
    this.engine.randomize(rng);
    this.resetAnalysis();
  }
  clear() {
    this.engine.clear();
    this.resetAnalysis();
  }
  step() {
    this.engine.step();
    this.analyze();
  }
  resetAnalysis() {
    this.calm = 0;
    this.status = { kind: 'idle', text: '観察待ち' };
  }
  analyze() {
    const e = this.engine;
    if (e.mass < 1e-4) { this.status = { kind: 'dead', text: '消滅：生命はすべて消え去りました' }; return; }
    if (e.mass > (this.kind === 'lenia' ? 0.6 : 0.45)) { this.status = { kind: 'grow', text: '飽和：世界全体が埋め尽くされました' }; return; }
    const still = e.change < (this.kind === 'lenia' ? 2e-5 : 2e-6);
    this.calm = still ? this.calm + 1 : 0;
    if (this.calm > 20) this.status = { kind: 'still', text: '定常状態：模様が固定されました' };
    else this.status = { kind: 'chaos', text: this.kind === 'lenia' ? '活動中：生命体が動いています' : '活動中：模様が成長・変化しています' };
  }
  getStats() {
    const e = this.engine;
    return [
      { key: 'mass', label: this.kind === 'lenia' ? '総質量' : '物質Bの量', color: '#2dd4bf', value: +(e.mass * 100).toFixed(3) },
      { key: 'change', label: '変化の激しさ', color: '#fb923c', value: +(e.change * (this.kind === 'lenia' ? 1000 : 10000)).toFixed(3) },
    ];
  }
  hudText() {
    const e = this.engine;
    return `${this.kind === 'lenia' ? '総質量' : '物質B'} ${(e.mass * 100).toFixed(2)}%`;
  }
  render(buf) {
    if (this.kind === 'lenia') {
      const A = this.lenia.A;
      for (let i = 0; i < A.length; i++) buf[i] = LENIA_LUT[(A[i] * 255) | 0];
    } else {
      const B = this.gs.B;
      for (let i = 0; i < B.length; i++) {
        const v = B[i] * 3.2;
        buf[i] = GS_LUT[v >= 1 ? 255 : (v * 255) | 0];
      }
    }
  }
  paint(tool, cx, cy, size, rng) {
    const N = this.engine.N;
    const r = tool === 'meteor' ? size * 3 + 4 : tool === 'add' || tool === 'creature' ? size + 2 : size + 1;
    if (this.kind === 'lenia') {
      const L = this.lenia;
      if (tool === 'creature') L.addCreature(cx, cy, Math.floor(rng() * 4), rng() < 0.5);
      else if (tool === 'add') L.addBlob(cx, cy, Math.max(r, Math.round(L.R * 0.8)), rng);
      else forEachInCircle(cx, cy, r, N, N, true, (x, y) => { L.A[y * N + x] = 0; });
    } else {
      const G = this.gs;
      forEachInCircle(cx, cy, r, N, N, G.torus, (x, y) => {
        const i = y * N + x;
        if (tool === 'add' || tool === 'creature') { G.B[i] = 0.9; G.A[i] = 0.2; }
        else { G.B[i] = 0; G.A[i] = 1; }
      });
    }
    this.resetAnalysis();
  }
  drawOverlay(octx, cx, cy, tool, size) {
    const N = this.engine.N;
    let r = tool === 'meteor' ? size * 3 + 4 : tool === 'add' ? size + 2 : size + 1;
    if (this.kind === 'lenia' && tool === 'add') r = Math.max(r, Math.round(this.lenia.R * 0.8));
    if (this.kind === 'lenia' && tool === 'creature') r = Math.round(this.lenia.R * 0.75);
    const color = tool === 'meteor' ? 'rgba(251,146,60,0.35)' : tool === 'erase' ? 'rgba(248,113,113,0.35)' : 'rgba(255,255,255,0.22)';
    drawBrushPreview(octx, cx, cy, r, N, N, this.torus, color);
  }
  getParams() {
    if (this.kind === 'lenia') {
      const L = this.lenia;
      return { sub: 'lenia', R: String(L.R), mu: String(L.mu), sigma: String(L.sigma), dt: String(L.dt), init: L.seedMode };
    }
    return { sub: 'gs', f: String(this.gs.f), k: String(this.gs.k) };
  }
  setParams(q) {
    if (q.sub === 'gs' || q.sub === 'lenia') this.kind = q.sub;
    const L = this.lenia, G = this.gs, num = (v) => parseFloat(v);
    if (!Number.isNaN(num(q.R))) { L.R = clamp(Math.round(num(q.R)), 5, 30); L.buildKernel(); }
    if (!Number.isNaN(num(q.mu))) L.mu = num(q.mu);
    if (!Number.isNaN(num(q.sigma))) L.sigma = num(q.sigma);
    if (!Number.isNaN(num(q.dt))) L.dt = num(q.dt);
    if (q.init === 'blobs' || q.init === 'creatures') L.seedMode = q.init;
    if (!Number.isNaN(num(q.f))) G.f = num(q.f);
    if (!Number.isNaN(num(q.k))) G.k = num(q.k);
    this.refreshPanel?.();
  }

  buildPanel(root, app) {
    const L = this.lenia, G = this.gs;
    const leniaBox = el('div');
    const gsBox = el('div');
    const kernelCanvas = el('canvas', { class: 'kernel', width: 120, height: 120, title: 'カーネル（周囲をどう重み付けして見るか）' });
    const growthCanvas = el('canvas', { class: 'kernel', width: 160, height: 120, title: '成長関数 G(u)' });

    const drawKernel = () => {
      const ctx = kernelCanvas.getContext('2d');
      const { R, dx, dy, w } = L.kernelImage;
      const s = 120 / (2 * R + 1);
      ctx.fillStyle = '#04050b';
      ctx.fillRect(0, 0, 120, 120);
      for (let i = 0; i < w.length; i++) {
        ctx.fillStyle = `rgba(45, 212, 191, ${w[i]})`;
        ctx.fillRect((dx[i] + R) * s, (dy[i] + R) * s, Math.ceil(s), Math.ceil(s));
      }
    };
    const drawGrowth = () => {
      const ctx = growthCanvas.getContext('2d');
      const W = 160, H = 120;
      ctx.fillStyle = '#04050b';
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(255,255,255,0.15)';
      ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.stroke();
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      const umax = 0.5;
      for (let px = 0; px <= W; px++) {
        const u = (px / W) * umax;
        const g = 2 * Math.exp(-((u - L.mu) ** 2) / (2 * L.sigma ** 2)) - 1;
        const py = H / 2 - g * (H / 2 - 6);
        px ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.font = '10px ui-monospace, monospace';
      ctx.fillText('成長 +1', 4, 12);
      ctx.fillText('衰退 −1', 4, H - 4);
      ctx.fillText('u →', W - 26, H / 2 - 4);
    };

    const ls = {};
    const LS = (key, label, min, max, step, fmt, hint, after) => {
      ls[key] = slider({
        label, min, max, step, value: L[key], format: fmt, hint,
        onInput: (v) => { L[key] = v; after?.(); drawGrowth(); app.paramsChanged(); },
      });
      return ls[key];
    };
    const gsl = {};
    const GSl = (key, label, min, max, step) => {
      gsl[key] = slider({
        label, min, max, step, value: G[key], format: (v) => v.toFixed(4),
        onInput: (v) => { G[key] = v; app.paramsChanged(); },
      });
      return gsl[key];
    };

    const lDesc = el('p', { class: 'preset-desc', text: LENIA_PRESETS[0].desc });
    const lBtns = LENIA_PRESETS.map((pr) => el('button', {
      type: 'button', class: 'chip', text: pr.name, title: pr.desc,
      onclick: () => {
        Object.assign(L, pr.p);
        L.buildKernel();
        lDesc.textContent = pr.desc;
        this.refreshPanel();
        app.restart();
      },
    }));
    const gDesc = el('p', { class: 'preset-desc', text: GS_PRESETS[0].desc });
    const gBtns = GS_PRESETS.map((pr) => el('button', {
      type: 'button', class: 'chip', text: pr.name, title: pr.desc,
      onclick: () => {
        Object.assign(G, pr.p);
        gDesc.textContent = pr.desc;
        this.refreshPanel();
        app.restart();
      },
    }));

    leniaBox.append(
      section('Lenia のプリセット', [el('div', { class: 'chips' }, lBtns), lDesc]),
      section('カーネルと成長関数', [
        el('div', { class: 'kernel-row' }, [kernelCanvas, growthCanvas]),
        el('p', { class: 'note', text: '各セルは左のリング状の重みで周囲の濃度 u を測り、右の成長関数に従って濃くなったり薄くなったりします。' }),
        LS('R', 'カーネル半径 R', 5, 25, 1, (v) => v + ' マス', '大きいほど広い範囲を見る（計算も重くなる）', () => { L.buildKernel(); drawKernel(); }),
        LS('mu', '成長の中心 μ', 0.05, 0.4, 0.001, (v) => v.toFixed(3), '周囲の濃度 u がこの値に近いと成長する'),
        LS('sigma', '成長の幅 σ', 0.003, 0.06, 0.001, (v) => v.toFixed(3), '小さいほど成長条件が厳しくなる'),
        LS('dt', '時間刻み Δt', 0.02, 0.3, 0.01, (v) => v.toFixed(2)),
      ])
    );
    gsBox.append(
      section('反応拡散のプリセット', [el('div', { class: 'chips' }, gBtns), gDesc]),
      section('反応パラメータ', [
        GSl('f', '供給率 f（Aを補充する速さ）', 0.01, 0.1, 0.0001),
        GSl('k', '除去率 k（Bが消える速さ）', 0.04, 0.075, 0.0001),
        el('p', { class: 'note', text: 'A + 2B → 3B の反応で B が増え、拡散で広がります。f と k のわずかな違いで、点・縞・迷路・カオスと模様ががらりと変わります。' }),
      ])
    );

    const kindSeg = segmented(
      [
        { value: 'lenia', label: 'Lenia', hint: '連続値のライフゲーム' },
        { value: 'gs', label: 'グレイ＝スコット', hint: '反応拡散系' },
      ],
      this.kind,
      (v) => this.setKind(v, app)
    );

    this.refreshPanel = () => {
      kindSeg.set(this.kind);
      leniaBox.hidden = this.kind !== 'lenia';
      gsBox.hidden = this.kind !== 'gs';
      for (const [k, s] of Object.entries(ls)) s.set(L[k]);
      for (const [k, s] of Object.entries(gsl)) s.set(G[k]);
      lBtns.forEach((b, i) => b.classList.toggle('on', Object.entries(LENIA_PRESETS[i].p).every(([k, v]) => (typeof v === 'string' ? L[k] === v : Math.abs(L[k] - v) < 1e-9))));
      gBtns.forEach((b, i) => b.classList.toggle('on', Object.entries(GS_PRESETS[i].p).every(([k, v]) => Math.abs(G[k] - v) < 1e-9)));
      drawKernel();
      drawGrowth();
    };
    root.append(section('シミュレーションの種類', [kindSeg]), leniaBox, gsBox);
    this.refreshPanel();
  }
}
