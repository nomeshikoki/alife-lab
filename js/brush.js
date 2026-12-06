// ブラシ（円形範囲）とスタンプのプレビュー描画

/** 中心 (cx,cy)、半径 r の円内のセルに fn(x,y) を呼ぶ。torus なら端で折り返す */
export function forEachInCircle(cx, cy, r, w, h, torus, fn) {
  const r2 = (r + 0.5) * (r + 0.5);
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r2) continue;
      let x = cx + dx, y = cy + dy;
      if (torus) {
        x = ((x % w) + w) % w;
        y = ((y % h) + h) % h;
      } else if (x < 0 || y < 0 || x >= w || y >= h) continue;
      fn(x, y);
    }
  }
}

/** 2点間を補間してブラシを連続的に塗る（ドラッグが速くても途切れない） */
export function strokeLine(x0, y0, x1, y1, fn) {
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
  const steps = Math.max(dx, dy, 1);
  for (let i = 0; i <= steps; i++) {
    fn(Math.round(x0 + ((x1 - x0) * i) / steps), Math.round(y0 + ((y1 - y0) * i) / steps));
  }
}

/** オーバーレイにブラシ範囲を半透明で描く */
export function drawBrushPreview(octx, cx, cy, r, w, h, torus, color) {
  octx.fillStyle = color;
  forEachInCircle(cx, cy, r, w, h, torus, (x, y) => octx.fillRect(x, y, 1, 1));
}

/** パターン座標を回転・反転する */
export function transformCells(cells, pw, ph, rot, flip) {
  let out = cells.map(([x, y]) => [flip ? pw - 1 - x : x, y]);
  let w = pw, h = ph;
  for (let k = 0; k < rot; k++) {
    out = out.map(([x, y]) => [h - 1 - y, x]);
    [w, h] = [h, w];
  }
  return { cells: out, w, h };
}
