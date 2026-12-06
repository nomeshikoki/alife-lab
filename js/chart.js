// 世代ごとの統計グラフ（Canvas 自前描画・依存ライブラリなし）
export class StatsChart {
  constructor(canvas, legendEl, maxPoints = 600) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.legend = legendEl;
    this.maxPoints = maxPoints;
    this.normalize = false;
    this.reset([]);
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }
  reset(series) {
    this.series = series.map((s) => ({ ...s, data: [] }));
    this.gens = [];
    this.buildLegend();
    this.dirty = true;
  }
  buildLegend() {
    this.legend.innerHTML = '';
    this.legendVals = this.series.map((s) => {
      const v = document.createElement('b');
      const item = document.createElement('span');
      item.className = 'legend-item';
      item.innerHTML = `<i style="background:${s.color}"></i>${s.label} `;
      item.append(v);
      this.legend.append(item);
      return v;
    });
  }
  push(gen, stats) {
    if (stats.length !== this.series.length || stats.some((s, i) => s.key !== this.series[i].key)) this.reset(stats);
    this.gens.push(gen);
    if (this.gens.length > this.maxPoints) this.gens.shift();
    stats.forEach((s, i) => {
      const d = this.series[i].data;
      d.push(s.value);
      if (d.length > this.maxPoints) d.shift();
    });
    this.dirty = true;
  }
  resize() {
    const dpr = window.devicePixelRatio || 1;
    const r = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(10, Math.round(r.width * dpr));
    this.canvas.height = Math.max(10, Math.round(r.height * dpr));
    this.dpr = dpr;
    this.dirty = true;
    this.draw();
  }
  draw() {
    if (!this.dirty) return;
    this.dirty = false;
    const { ctx, canvas, dpr } = this;
    const W = canvas.width, H = canvas.height;
    const padL = 44 * dpr, padR = 8 * dpr, padT = 8 * dpr, padB = 18 * dpr;
    ctx.clearRect(0, 0, W, H);
    const n = this.gens.length;
    ctx.font = `${10 * dpr}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = 'rgba(148,163,184,0.7)';
    if (!n) {
      ctx.fillText('再生すると、ここに世代ごとの推移が描かれます', padL, H / 2);
      return;
    }
    let max = 0;
    for (const s of this.series) for (const v of s.data) if (v > max) max = v;
    if (max <= 0) max = 1;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    // 目盛り
    ctx.strokeStyle = 'rgba(148,163,184,0.12)';
    ctx.lineWidth = 1;
    for (let k = 0; k <= 4; k++) {
      const y = padT + (plotH * k) / 4;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(W - padR, y);
      ctx.stroke();
      if (!this.normalize) {
        const v = max * (1 - k / 4);
        ctx.fillText(fmt(v), 4 * dpr, y + 3 * dpr);
      }
    }
    if (this.normalize) ctx.fillText('相対値', 4 * dpr, padT + 8 * dpr);
    ctx.fillText(`世代 ${this.gens[0]}`, padL, H - 4 * dpr);
    const last = `${this.gens[n - 1]}`;
    ctx.fillText(last, W - padR - ctx.measureText(last).width, H - 4 * dpr);
    // 系列
    // 最初は 120 世代分の幅で表示し、それを超えたら最大 maxPoints まで広げる
    const span = Math.max(1, Math.min(this.maxPoints, Math.max(n, 120)) - 1);
    this.series.forEach((s, si) => {
      let smax = max, smin = 0;
      if (this.normalize) {
        smax = -Infinity; smin = Infinity;
        for (const v of s.data) { if (v > smax) smax = v; if (v < smin) smin = v; }
        if (smax - smin < 1e-9) { smax = smin + 1; }
      }
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 1.6 * dpr;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      s.data.forEach((v, i) => {
        const x = padL + (plotW * i) / span;
        const y = padT + plotH * (1 - (v - smin) / (smax - smin));
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.stroke();
      this.legendVals[si].textContent = fmt(s.data[s.data.length - 1]);
    });
  }
}

function fmt(v) {
  if (v == null) return '';
  if (Math.abs(v) >= 10000) return (v / 1000).toFixed(v >= 100000 ? 0 : 1) + 'k';
  if (Number.isInteger(v) || Math.abs(v) >= 100) return String(Math.round(v));
  return v.toFixed(2);
}
