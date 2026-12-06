// 共通ユーティリティ：乱数・RLE・色・ルール表記

/** シード付き乱数（mulberry32）。同じシードなら同じ初期配置になる */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomSeed() {
  return Math.floor(Math.random() * 1000000);
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** RGB → Canvas の Uint32 ピクセル（リトルエンディアンで ABGR） */
export function rgb(r, g, b, a = 255) {
  return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** 色の停止点（[位置0-1, '#hex']）から 256 段階のピクセル LUT を作る */
export function buildLUT(stops, n = 256) {
  const lut = new Uint32Array(n);
  const s = stops.map(([p, c]) => [p, hexToRgb(c)]);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    let k = 0;
    while (k < s.length - 2 && t > s[k + 1][0]) k++;
    const [p0, c0] = s[k];
    const [p1, c1] = s[k + 1];
    const u = p1 === p0 ? 0 : clamp((t - p0) / (p1 - p0), 0, 1);
    lut[i] = rgb(
      Math.round(c0[0] + (c1[0] - c0[0]) * u),
      Math.round(c0[1] + (c1[1] - c0[1]) * u),
      Math.round(c0[2] + (c1[2] - c0[2]) * u)
    );
  }
  return lut;
}

/** RLE（Golly などで使われるパターン表記）を読む → {w, h, cells: [[x,y], ...]} */
export function parseRLE(text) {
  const lines = text.split(/\r?\n/).filter((l) => !l.startsWith('#'));
  let body = lines.filter((l) => !/^\s*x\s*=/.test(l)).join('');
  body = body.replace(/\s+/g, '');
  const cells = [];
  let x = 0, y = 0, num = '', w = 0;
  for (const ch of body) {
    if (ch >= '0' && ch <= '9') { num += ch; continue; }
    const n = num === '' ? 1 : parseInt(num, 10);
    num = '';
    if (ch === 'b' || ch === '.') x += n;
    else if (ch === '$') { y += n; x = 0; }
    else if (ch === '!') break;
    else {
      for (let k = 0; k < n; k++) cells.push([x + k, y]);
      x += n;
    }
    if (x > w) w = x;
  }
  const h = cells.length ? Math.max(...cells.map((c) => c[1])) + 1 : 0;
  return { w, h, cells };
}

/** 生存セル（get(x,y) が真）を RLE 文字列にする。範囲は自動でトリミング */
export function encodeRLE(w, h, get) {
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (get(x, y)) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
  if (maxX < 0) return null;
  let out = '';
  let pendingRows = 0;
  for (let y = minY; y <= maxY; y++) {
    let row = '';
    let run = 0, cur = null;
    const flush = () => {
      if (run > 0) row += (run > 1 ? run : '') + cur;
    };
    for (let x = minX; x <= maxX; x++) {
      const c = get(x, y) ? 'o' : 'b';
      if (c === cur) run++;
      else { flush(); cur = c; run = 1; }
    }
    if (cur === 'o') flush(); // 行末の空白は省略
    if (row === '') { pendingRows++; continue; }
    if (out !== '' || pendingRows > 0) {
      const n = pendingRows + (out !== '' ? 1 : 0);
      if (n > 0) out += (n > 1 ? n : '') + '$';
    }
    pendingRows = 0;
    out += row;
  }
  return { x: minX, y: minY, rle: out + '!' };
}

/** "B36/S23" ⇄ ビットマスク */
export function parseRule(str) {
  const s = String(str).toUpperCase().replace(/_/g, '/').replace(/\s/g, '');
  const m = s.match(/^B([0-8]*)\/S([0-8]*)$/) || s.match(/^S([0-8]*)\/B([0-8]*)$/);
  if (!m) return null;
  const isBS = s.startsWith('B');
  const bStr = isBS ? m[1] : m[2];
  const sStr = isBS ? m[2] : m[1];
  let birth = 0, survive = 0;
  for (const c of bStr) birth |= 1 << +c;
  for (const c of sStr) survive |= 1 << +c;
  return { birth, survive };
}

export function formatRule(birth, survive, sep = '/') {
  let b = 'B', s = 'S';
  for (let i = 0; i <= 8; i++) {
    if (birth & (1 << i)) b += i;
    if (survive & (1 << i)) s += i;
  }
  return b + sep + s;
}

export function popcount9(m) {
  let c = 0;
  for (let i = 0; i <= 8; i++) if (m & (1 << i)) c++;
  return c;
}
