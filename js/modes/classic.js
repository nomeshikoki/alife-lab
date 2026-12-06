// クラシック・ルール改変モード（2状態：生／死）
import { buildLUT, rgb, parseRLE, encodeRLE, parseRule, formatRule, popcount9 } from '../util.js';
import { PATTERNS, getPattern } from '../patterns.js';
import { forEachInCircle, drawBrushPreview, transformCells } from '../brush.js';
import { el, slider, section } from '../ui.js';

export const RULE_PRESETS = [
  { name: 'コンウェイ', rule: 'B3/S23', desc: '標準のライフゲーム。グライダーや振動子が生まれる「秩序と混沌の縁」。' },
  { name: 'ハイライフ', rule: 'B36/S23', desc: 'ライフにB6を足しただけ。自己複製するレプリケーターが存在する。' },
  { name: 'デイ＆ナイト', rule: 'B3678/S34678', desc: '生と死を入れ替えても同じルールになる、完全に対称な世界。' },
  { name: 'シーズ', rule: 'B2/S', desc: '生きたセルは必ず1世代で死ぬ。それでも爆発的に広がる。' },
  { name: '迷路', rule: 'B3/S12345', desc: '細い通路が伸びて、迷路のような構造が育つ。' },
  { name: 'メイズクトリック', rule: 'B3/S1234', desc: '迷路ルールの変種。通路がより長くまっすぐになる。' },
  { name: '死なない生命', rule: 'B3/S012345678', desc: '一度生まれたら死なない。インクの染みのように成長する。' },
  { name: '2×2', rule: 'B36/S125', desc: '2×2のブロック単位でふるまう不思議な世界。' },
  { name: 'ダイアモーバ', rule: 'B35678/S5678', desc: 'アメーバのような巨大な塊がうごめく。' },
  { name: 'モーリー', rule: 'B368/S245', desc: '複雑な宇宙船（移動体）が多いルール。' },
  { name: 'アニール', rule: 'B4678/S35678', desc: '周囲の多数決で境界がなめらかになり、領域が粗大化する。' },
  { name: 'コーラル', rule: 'B3/S45678', desc: 'サンゴのようにゆっくり外へ成長する。' },
  { name: 'レプリケーター', rule: 'B1357/S1357', desc: 'どんなパターンも自分のコピーを作り続ける。' },
  { name: 'アモーバ', rule: 'B357/S1358', desc: '混沌とした海に、アメーバ状の領域が漂う。' },
];

/** 端の処理を簡単にするため、上下左右に1マスの余白を持つ1次元配列で盤面を表す */
export class LifeEngine {
  constructor(w, h) {
    this.torus = true;
    this.birth = 1 << 3;
    this.survive = (1 << 2) | (1 << 3);
    this.resize(w, h);
  }
  resize(w, h) {
    this.w = w;
    this.h = h;
    this.pw = w + 2;
    const n = (w + 2) * (h + 2);
    this.cur = new Uint8Array(n);
    this.next = new Uint8Array(n);
    this.wall = new Uint8Array(n);
    this.age = new Uint8Array(n);
    this.fade = new Uint8Array(n);
    this.generation = 0;
    this.population = 0;
    this.births = 0;
    this.deaths = 0;
    this.key = '';
    this.tkey = '';
  }
  idx(x, y) {
    return (y + 1) * this.pw + x + 1;
  }
  get(x, y) {
    return this.cur[this.idx(x, y)];
  }
  set(x, y, v) {
    const i = this.idx(x, y);
    if (this.wall[i]) return;
    if (v && !this.cur[i]) {
      this.cur[i] = 1;
      this.age[i] = 1;
      this.fade[i] = 0;
      this.population++;
    } else if (!v && this.cur[i]) {
      this.cur[i] = 0;
      this.fade[i] = 160;
      this.population--;
    }
  }
  setWall(x, y, v) {
    const i = this.idx(x, y);
    if (v && this.cur[i]) this.population--;
    this.wall[i] = v ? 1 : 0;
    if (v) {
      this.cur[i] = 0;
      this.fade[i] = 0;
    }
  }
  clear(keepWalls = true) {
    this.cur.fill(0);
    this.age.fill(0);
    this.fade.fill(0);
    if (!keepWalls) this.wall.fill(0);
    this.generation = 0;
    this.population = 0;
  }
  randomize(rng, density) {
    this.clear(true);
    let p = 0;
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const i = this.idx(x, y);
        if (this.wall[i]) continue;
        if (rng() < density) {
          this.cur[i] = 1;
          this.age[i] = 1;
          p++;
        }
      }
    this.population = p;
  }
  fillBorder() {
    const { w, h, pw, cur } = this;
    const bottom = (h + 1) * pw;
    if (this.torus) {
      for (let x = 1; x <= w; x++) {
        cur[x] = cur[h * pw + x];
        cur[bottom + x] = cur[pw + x];
      }
      for (let y = 0; y <= h + 1; y++) {
        cur[y * pw] = cur[y * pw + w];
        cur[y * pw + w + 1] = cur[y * pw + 1];
      }
    } else {
      for (let x = 0; x < pw; x++) {
        cur[x] = 0;
        cur[bottom + x] = 0;
      }
      for (let y = 0; y <= h + 1; y++) {
        cur[y * pw] = 0;
        cur[y * pw + w + 1] = 0;
      }
    }
  }
  step() {
    this.fillBorder();
    const { w, h, pw, cur, next, wall, age, fade } = this;
    const B = this.birth, S = this.survive;
    let pop = 0, births = 0, deaths = 0;
    // 盤面のハッシュ（周期判定用）。h1,h2 は絶対位置、t は平行移動に不変な相対位置
    let h1 = 0x811c9dc5 | 0, h2 = 0, t1 = 0x811c9dc5 | 0, first = -1;
    for (let y = 1; y <= h; y++) {
      const row = y * pw;
      for (let x = 1; x <= w; x++) {
        const i = row + x;
        if (wall[i]) {
          next[i] = 0;
          continue;
        }
        const n =
          cur[i - pw - 1] + cur[i - pw] + cur[i - pw + 1] +
          cur[i - 1] + cur[i + 1] +
          cur[i + pw - 1] + cur[i + pw] + cur[i + pw + 1];
        const a = cur[i];
        const v = a ? (S >> n) & 1 : (B >> n) & 1;
        next[i] = v;
        if (v) {
          pop++;
          if (first < 0) first = i;
          h1 = Math.imul(h1 ^ i, 16777619);
          h2 = (h2 + Math.imul(i, 0x9e3779b1)) | 0;
          t1 = Math.imul(t1 ^ (i - first), 16777619);
          if (a) {
            if (age[i] < 255) age[i]++;
          } else {
            age[i] = 1;
            fade[i] = 0;
            births++;
          }
        } else if (a) {
          deaths++;
          age[i] = 0;
          fade[i] = 160;
        } else if (fade[i]) {
          fade[i] = fade[i] > 10 ? fade[i] - 10 : 0;
        }
      }
    }
    this.cur = next;
    this.next = cur;
    this.generation++;
    this.population = pop;
    this.births = births;
    this.deaths = deaths;
    this.key = h1 + ':' + h2 + ':' + pop;
    this.tkey = t1 + ':' + pop;
  }
}

const AGE_LUT = buildLUT([
  [0, '#ffffff'],
  [0.04, '#a5f3fc'],
  [0.25, '#22d3ee'],
  [0.6, '#3b82f6'],
  [1, '#6366f1'],
]);
const FADE_LUT = buildLUT([
  [0, '#070a12'],
  [0.4, '#1a1440'],
  [1, '#4c1d95'],
]);
const WALL = rgb(92, 100, 118);

export class ClassicMode {
  constructor() {
    this.id = 'classic';
    this.label = 'クラシック';
    this.sub = '2状態・ルール改変';
    this.sizes = [100, 200, 300, 400];
    this.size = 200;
    this.supportsWall = true;
    this.engine = new LifeEngine(this.size, this.size);
    this.density = 0.25;
    this.patternId = 'glider';
    this.rot = 0;
    this.flip = false;
    this.tools = [
      { id: 'draw', label: '描く', icon: '✏️', hint: 'ドラッグで生きたセルを描く' },
      { id: 'erase', label: '消す', icon: '🧽', hint: 'セルと壁を消す' },
      { id: 'sow', label: '生命を撒く', icon: '🌱', hint: 'ランダムに生命をばら撒く' },
      { id: 'stamp', label: 'スタンプ', icon: '🧩', hint: 'パターンをクリックで配置（Rキーで回転）', oneShot: true },
      { id: 'wall', label: '壁', icon: '🧱', hint: '何も生まれない障害物を描く' },
      { id: 'meteor', label: '隕石', icon: '☄️', hint: 'クリックした場所を広範囲に消し飛ばす', oneShot: true },
    ];
    this.defaultTool = 'draw';
    this.resetAnalysis();
  }

  get width() { return this.engine.w; }
  get height() { return this.engine.h; }
  get generation() { return this.engine.generation; }
  get torus() { return this.engine.torus; }

  setEdge(torus) {
    this.engine.torus = torus;
    this.resetAnalysis();
  }
  setSize(n) {
    this.size = n;
    const torus = this.engine.torus, b = this.engine.birth, s = this.engine.survive;
    this.engine.resize(n, n);
    Object.assign(this.engine, { torus, birth: b, survive: s });
    this.resetAnalysis();
  }
  randomize(rng) {
    this.engine.randomize(rng, this.density);
    this.resetAnalysis();
  }
  clear() {
    this.engine.clear(false);
    this.resetAnalysis();
  }

  // ---- ルール ----
  get rule() { return formatRule(this.engine.birth, this.engine.survive); }
  setRule(str) {
    const r = typeof str === 'string' ? parseRule(str) : str;
    if (!r) return false;
    this.engine.birth = r.birth;
    this.engine.survive = r.survive;
    this.resetAnalysis();
    this.refreshRuleUI?.();
    return true;
  }
  /** ラングトンのλに相当する指標：全18通りの遷移のうち「生」になる割合 */
  get lambda() {
    return (popcount9(this.engine.birth) + popcount9(this.engine.survive)) / 18;
  }

  // ---- 周期・カオス判定 ----
  resetAnalysis() {
    this.seen = new Map();
    this.seenT = new Map();
    this.queue = [];
    this.popHist = [];
    this.status = { kind: 'idle', text: '観察待ち' };
  }
  analyze() {
    const e = this.engine, g = e.generation;
    const remember = (map, key) => {
      map.set(key, g);
      this.queue.push([map, key, g]);
    };
    this.popHist.push(e.population);
    if (this.popHist.length > 120) this.popHist.shift();

    if (e.population === 0) {
      this.status = { kind: 'dead', text: '絶滅：すべてのセルが死滅しました' };
    } else if (this.seen.has(e.key)) {
      const p = g - this.seen.get(e.key);
      this.status = p === 1
        ? { kind: 'still', text: '完全に静止しました（固定状態）' }
        : { kind: 'osc', text: `周期 ${p} の振動状態に入りました` };
    } else if (this.seenT.has(e.tkey)) {
      const p = g - this.seenT.get(e.tkey);
      this.status = { kind: 'osc', text: `周期 ${p} で平行移動する移動体です` };
    } else {
      const h = this.popHist, n = h.length;
      if (n < 40) this.status = { kind: 'idle', text: '観察中…' };
      else {
        const avg = (a, b) => h.slice(a, b).reduce((s, v) => s + v, 0) / (b - a);
        const recent = avg(n - 20, n), before = avg(n - 40, n - 20);
        const ratio = recent / Math.max(1, before);
        const fill = e.population / (e.w * e.h);
        if (fill > 0.55 && ratio > 0.98) this.status = { kind: 'grow', text: '飽和：世界がほぼ生命で埋め尽くされています' };
        else if (ratio > 1.15) this.status = { kind: 'grow', text: '爆発的に増殖しています' };
        else if (ratio < 0.85) this.status = { kind: 'decay', text: '減衰中：絶滅に向かっている可能性があります' };
        else this.status = { kind: 'chaos', text: 'カオス状態です（周期性なし）' };
      }
    }
    remember(this.seen, e.key);
    remember(this.seenT, e.tkey);
    while (this.queue.length > 1200) {
      const [map, key, gen] = this.queue.shift();
      if (map.get(key) === gen) map.delete(key);
    }
  }

  step() {
    this.engine.step();
    this.analyze();
  }

  getStats() {
    const e = this.engine;
    return [
      { key: 'pop', label: '生存セル', color: '#22d3ee', value: e.population },
      { key: 'birth', label: '誕生', color: '#a3e635', value: e.births },
      { key: 'death', label: '死亡', color: '#f472b6', value: e.deaths },
    ];
  }
  hudText() {
    const e = this.engine;
    return `生存 ${e.population.toLocaleString()}（${((e.population / (e.w * e.h)) * 100).toFixed(1)}%）`;
  }

  render(buf) {
    const { w, h, pw, cur, wall, age, fade } = this.engine;
    let o = 0;
    for (let y = 1; y <= h; y++) {
      const row = y * pw;
      for (let x = 1; x <= w; x++) {
        const i = row + x;
        if (cur[i]) buf[o] = AGE_LUT[age[i] > 63 ? 252 : age[i] * 4];
        else if (wall[i]) buf[o] = WALL;
        else buf[o] = FADE_LUT[fade[i]];
        o++;
      }
    }
  }

  // ---- ツール ----
  stampShape() {
    const p = getPattern(this.patternId);
    const r = parseRLE(p.rle);
    return transformCells(r.cells, r.w, r.h, this.rot, this.flip);
  }
  placeStamp(cx, cy) {
    const s = this.stampShape();
    const ox = cx - Math.floor(s.w / 2), oy = cy - Math.floor(s.h / 2);
    for (const [x, y] of s.cells) this.putCell(ox + x, oy + y, 1);
  }
  putCell(x, y, v) {
    const { w, h, torus } = this.engine;
    if (torus) {
      x = ((x % w) + w) % w;
      y = ((y % h) + h) % h;
    } else if (x < 0 || y < 0 || x >= w || y >= h) return;
    this.engine.set(x, y, v);
  }
  paint(tool, cx, cy, size, rng) {
    const e = this.engine;
    const each = (r, fn) => forEachInCircle(cx, cy, r, e.w, e.h, e.torus, fn);
    switch (tool) {
      case 'draw': each(size - 1, (x, y) => e.set(x, y, 1)); break;
      case 'erase': each(size, (x, y) => { e.setWall(x, y, 0); e.set(x, y, 0); }); break;
      case 'sow': each(size + 2, (x, y) => { if (rng() < 0.3) e.set(x, y, 1); }); break;
      case 'wall': each(size - 1, (x, y) => e.setWall(x, y, 1)); break;
      case 'meteor':
        each(size * 3 + 4, (x, y) => {
          e.setWall(x, y, 0);
          e.set(x, y, 0);
          e.fade[e.idx(x, y)] = 255;
        });
        break;
      case 'stamp': this.placeStamp(cx, cy); break;
    }
    this.resetAnalysis();
  }
  drawOverlay(octx, cx, cy, tool, size) {
    const e = this.engine;
    if (tool === 'stamp') {
      const s = this.stampShape();
      const ox = cx - Math.floor(s.w / 2), oy = cy - Math.floor(s.h / 2);
      octx.fillStyle = 'rgba(250, 204, 21, 0.18)';
      octx.fillRect(ox - 1, oy - 1, s.w + 2, s.h + 2);
      octx.fillStyle = 'rgba(250, 204, 21, 0.95)';
      for (const [x, y] of s.cells) octx.fillRect(ox + x, oy + y, 1, 1);
      return;
    }
    const r = { draw: size - 1, erase: size, sow: size + 2, wall: size - 1, meteor: size * 3 + 4 }[tool] ?? size;
    const color = tool === 'meteor' ? 'rgba(251,146,60,0.35)' : tool === 'erase' ? 'rgba(248,113,113,0.35)' : 'rgba(255,255,255,0.28)';
    drawBrushPreview(octx, cx, cy, r, e.w, e.h, e.torus, color);
  }
  onKey(k) {
    if (k === 'r') { this.rot = (this.rot + 1) % 4; return true; }
    if (k === 'f') { this.flip = !this.flip; return true; }
    return false;
  }

  // ---- URL 共有 ----
  getParams() {
    return { rule: formatRule(this.engine.birth, this.engine.survive, '_'), density: String(this.density) };
  }
  setParams(p) {
    if (p.rule) this.setRule(p.rule);
    if (p.density) this.density = Math.min(1, Math.max(0, parseFloat(p.density) || 0.25));
  }
  encodeState() {
    const e = this.engine;
    const r = encodeRLE(e.w, e.h, (x, y) => e.get(x, y));
    return r ? `${r.x}.${r.y}.${r.rle}` : null;
  }
  decodeState(s) {
    const m = s.match(/^(\d+)\.(\d+)\.(.*)$/);
    if (!m) return;
    this.engine.clear(false);
    const { cells } = parseRLE(m[3]);
    for (const [x, y] of cells) this.putCell(+m[1] + x, +m[2] + y, 1);
    this.resetAnalysis();
  }

  // ---- パネル UI ----
  buildPanel(root, app) {
    const ruleInput = el('input', { class: 'rule-input', value: this.rule, spellcheck: 'false', 'aria-label': 'ルール表記' });
    const lambdaBar = el('div', { class: 'meter-fill' });
    const lambdaText = el('span', { class: 'mono' });
    const desc = el('p', { class: 'preset-desc' });
    const bRow = el('div', { class: 'bits' });
    const sRow = el('div', { class: 'bits' });
    const bits = { b: [], s: [] };

    const apply = (r) => {
      this.setRule(r);
      app.paramsChanged();
    };
    const mkBits = (row, kind) => {
      row.append(el('span', { class: 'bits-label', text: kind === 'b' ? '誕生 B' : '生存 S' }));
      for (let i = 0; i <= 8; i++) {
        const b = el('button', {
          type: 'button', class: 'bit ' + kind, text: i,
          title: kind === 'b' ? `周囲に${i}個の生きたセルがあれば誕生` : `周囲に${i}個の生きたセルがあれば生き残る`,
          onclick: () => {
            const e = this.engine;
            if (kind === 'b') e.birth ^= 1 << i; else e.survive ^= 1 << i;
            apply({ birth: e.birth, survive: e.survive });
            desc.textContent = 'カスタムルール。ルールを1つ変えるだけで世界のふるまいが劇的に変わります。';
          },
        });
        bits[kind].push(b);
        row.append(b);
      }
    };
    mkBits(bRow, 'b');
    mkBits(sRow, 's');

    this.refreshRuleUI = () => {
      const e = this.engine;
      ruleInput.value = this.rule;
      bits.b.forEach((b, i) => b.classList.toggle('on', !!(e.birth & (1 << i))));
      bits.s.forEach((b, i) => b.classList.toggle('on', !!(e.survive & (1 << i))));
      const l = this.lambda;
      lambdaBar.style.width = (l * 100).toFixed(0) + '%';
      lambdaText.textContent = `λ = ${l.toFixed(2)}`;
      const p = RULE_PRESETS.find((p) => p.rule === this.rule);
      presetBtns.forEach((b) => b.classList.toggle('on', b.dataset.rule === this.rule));
      if (p) desc.textContent = `${p.name}：${p.desc}`;
    };

    ruleInput.addEventListener('change', () => {
      if (!this.setRule(ruleInput.value)) {
        ruleInput.classList.add('bad');
        setTimeout(() => ruleInput.classList.remove('bad'), 600);
        ruleInput.value = this.rule;
      } else app.paramsChanged();
    });

    const presetBtns = RULE_PRESETS.map((p) =>
      el('button', {
        type: 'button', class: 'chip', text: p.name, title: `${p.rule}\n${p.desc}`, 'data-rule': p.rule,
        onclick: () => apply(p.rule),
      })
    );

    const randomRule = () => {
      let b, s;
      do {
        b = (Math.random() * 512) & 0b111111110; // B0 は全面点滅になりやすいので除外
        s = (Math.random() * 512) | 0;
      } while (!b);
      apply({ birth: b, survive: s });
      desc.textContent = 'ランダムに生成したルール。面白い世界が出たら「URLをコピー」で保存しよう。';
    };
    const mutate = () => {
      const e = this.engine;
      const k = 1 + Math.floor(Math.random() * 17); // B1〜B8, S0〜S8
      if (k <= 8) e.birth ^= 1 << k; else e.survive ^= 1 << (k - 9);
      apply({ birth: e.birth, survive: e.survive });
      desc.textContent = '1ビットだけ変異させました。相転移（世界の性質が急に変わる瞬間）を探してみよう。';
    };

    // スタンプ
    const stampDesc = el('p', { class: 'preset-desc' });
    const stampBtns = PATTERNS.map((p) =>
      el('button', {
        type: 'button', class: 'chip', text: p.name, title: p.desc,
        onclick: () => {
          this.patternId = p.id;
          stampBtns.forEach((b) => b.classList.remove('on'));
          stampBtns[PATTERNS.indexOf(p)].classList.add('on');
          stampDesc.textContent = p.desc;
          app.selectTool('stamp');
        },
      })
    );
    stampBtns[PATTERNS.findIndex((p) => p.id === this.patternId)].classList.add('on');
    stampDesc.textContent = getPattern(this.patternId).desc;

    root.append(
      section('世界のルール', [
        el('div', { class: 'rule-row' }, [ruleInput, el('div', { class: 'lambda' }, [el('div', { class: 'meter' }, [lambdaBar]), lambdaText])]),
        bRow,
        sRow,
        el('div', { class: 'row-btns' }, [
          el('button', { type: 'button', class: 'btn small', text: '🎲 ランダムルール', onclick: randomRule }),
          el('button', { type: 'button', class: 'btn small', text: '🧬 1ビット変異', onclick: mutate }),
        ]),
        el('p', { class: 'note', text: 'λ は「生」になる遷移の割合。小さすぎると砂漠、大きすぎると爆発、その中間で複雑な生命が生まれやすくなります。' }),
      ]),
      section('ルールのプリセット', [el('div', { class: 'chips' }, presetBtns), desc]),
      section('初期化', [
        slider({
          label: 'ランダム初期化の密度', min: 0.02, max: 0.9, step: 0.01, value: this.density,
          format: (v) => Math.round(v * 100) + '%',
          onInput: (v) => { this.density = v; app.paramsChanged(); },
        }),
      ]),
      section('パターン・スタンプ', [
        el('div', { class: 'chips' }, stampBtns),
        stampDesc,
        el('div', { class: 'row-btns' }, [
          el('button', { type: 'button', class: 'btn small', text: '↻ 回転 (R)', onclick: () => { this.onKey('r'); app.selectTool('stamp'); } }),
          el('button', { type: 'button', class: 'btn small', text: '⇋ 反転 (F)', onclick: () => { this.onKey('f'); app.selectTool('stamp'); } }),
        ]),
      ])
    );
    this.refreshRuleUI();
  }
}
