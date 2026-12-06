// エンジンの自動テスト： node tests/engine.test.mjs
import assert from 'node:assert/strict';
import { ClassicMode, LifeEngine } from '../js/modes/classic.js';
import { EcoEngine } from '../js/modes/ecosystem.js';
import { LeniaEngine, GrayScottEngine } from '../js/modes/continuous.js';
import { parseRLE, encodeRLE, parseRule, formatRule, mulberry32 } from '../js/util.js';
import { getPattern } from '../js/patterns.js';

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log('✓', name);
};

function place(mode, id, x, y) {
  mode.patternId = id;
  mode.rot = 0;
  mode.flip = false;
  mode.placeStamp(x, y);
  mode.resetAnalysis();
}
function run(mode, n) {
  for (let i = 0; i < n; i++) mode.step();
}

test('ルール表記の変換', () => {
  const r = parseRule('B36/S23');
  assert.equal(formatRule(r.birth, r.survive), 'B36/S23');
  assert.equal(formatRule(...Object.values(parseRule('b3678_s34678'))), 'B3678/S34678');
  assert.equal(formatRule(...Object.values(parseRule('B2/S'))), 'B2/S');
  assert.equal(parseRule('hello'), null);
});

test('RLE の往復変換', () => {
  const p = parseRLE(getPattern('gun').rle);
  assert.equal(p.cells.length, 36);
  const set = new Set(p.cells.map(([x, y]) => x + ',' + y));
  const enc = encodeRLE(p.w, p.h, (x, y) => set.has(x + ',' + y));
  const back = parseRLE(enc.rle);
  assert.deepEqual(new Set(back.cells.map(([x, y]) => x + enc.x + ',' + (y + enc.y))), set);
});

test('ブリンカーは周期2と判定される', () => {
  const m = new ClassicMode();
  m.setSize(100);
  m.clear();
  place(m, 'blinker', 50, 50);
  run(m, 6);
  assert.equal(m.status.text, '周期 2 の振動状態に入りました');
});

test('パルサーは周期3', () => {
  const m = new ClassicMode();
  m.setSize(100);
  m.clear();
  place(m, 'pulsar', 50, 50);
  run(m, 9); // 周期の倍数で初期状態（48セル）に戻る
  assert.match(m.status.text, /周期 3/);
  assert.equal(m.engine.population, 48);
});

test('ブロックは静止と判定される', () => {
  const m = new ClassicMode();
  m.setSize(100);
  m.clear();
  place(m, 'block', 20, 20);
  run(m, 3);
  assert.match(m.status.text, /静止/);
});

test('グライダーは周期4の移動体と判定される', () => {
  const m = new ClassicMode();
  m.setSize(100);
  m.clear();
  place(m, 'glider', 50, 50);
  run(m, 10);
  assert.equal(m.status.text, '周期 4 で平行移動する移動体です');
  assert.equal(m.engine.population, 5);
});

test('グライダーはトーラスで一周して元に戻る', () => {
  const m = new ClassicMode();
  m.setSize(100);
  m.clear();
  place(m, 'glider', 50, 50);
  const before = m.encodeState();
  run(m, 400); // 4世代で1マス進むので、100マス × 4 = 400 世代で一周
  assert.equal(m.encodeState(), before);
});

test('壁モードではグライダーが端で壊れる', () => {
  const m = new ClassicMode();
  m.setSize(100);
  m.setEdge(false);
  m.clear();
  place(m, 'glider', 50, 50);
  run(m, 400);
  assert.notEqual(m.engine.population, 5);
});

test('ゴスパーのグライダー銃は30世代ごとにグライダーを撃つ', () => {
  const m = new ClassicMode();
  m.setSize(200);
  m.setEdge(false);
  m.clear();
  place(m, 'gun', 40, 40);
  const p0 = m.engine.population;
  run(m, 120);
  // 銃本体（周期30）＋ 放出された4機のグライダー
  assert.equal(m.engine.population, p0 + 4 * 5);
});

test('ダイハードは130世代で消滅する', () => {
  const m = new ClassicMode();
  m.setSize(100);
  m.clear();
  place(m, 'diehard', 50, 50);
  run(m, 129);
  assert.ok(m.engine.population > 0);
  run(m, 1);
  assert.equal(m.engine.population, 0);
  assert.match(m.status.text, /絶滅/);
});

test('ハイライフではレプリケーターが自己複製する', () => {
  const m = new ClassicMode();
  m.setSize(200);
  m.setEdge(false);
  m.setRule('B36/S23');
  m.clear();
  place(m, 'replicator', 100, 100);
  run(m, 12);
  const p12 = m.engine.population;
  run(m, 12 * 6);
  assert.ok(m.engine.population > p12 * 2, `増えていない: ${p12} → ${m.engine.population}`);
  // 同じ配置はコンウェイのルールでは複製しない
  const c = new ClassicMode();
  c.setSize(200);
  c.clear();
  place(c, 'replicator', 100, 100);
  run(c, 84);
  assert.ok(c.engine.population < m.engine.population);
});

test('盤面のURLエンコードと復元', () => {
  const m = new ClassicMode();
  m.setSize(100);
  m.randomize(mulberry32(42));
  const s = m.encodeState();
  const pop = m.engine.population;
  const m2 = new ClassicMode();
  m2.setSize(100);
  m2.decodeState(s);
  assert.equal(m2.engine.population, pop);
  assert.equal(m2.encodeState(), s);
});

test('同じシードなら同じ初期配置', () => {
  const a = new ClassicMode(), b = new ClassicMode();
  a.randomize(mulberry32(10492));
  b.randomize(mulberry32(10492));
  assert.equal(a.encodeState(), b.encodeState());
});

test('生態系：デフォルト設定で3種が1000世代共存する', () => {
  for (const seed of [1, 2, 3]) {
    const e = new EcoEngine(160, 160);
    const rng = mulberry32(seed);
    e.randomize(rng);
    for (let g = 0; g < 1000; g++) e.step(rng);
    assert.ok(e.nGrass > 0 && e.nRabbit > 0 && e.nFox > 0, `seed ${seed}: ${e.nGrass}/${e.nRabbit}/${e.nFox}`);
  }
});

test('Lenia：生き物が形を保って泳ぐ', () => {
  const L = new LeniaEngine(64);
  L.addCreature(32, 32, 1, true);
  L.measure(0);
  const m0 = L.mass;
  for (let g = 0; g < 300; g++) L.step();
  assert.ok(Math.abs(L.mass - m0) / m0 < 0.05, `質量が変化: ${m0} → ${L.mass}`);
});

test('グレイ＝スコット：模様が成長する', () => {
  const G = new GrayScottEngine(128);
  G.randomize(mulberry32(3));
  const m0 = G.mass;
  for (let g = 0; g < 100; g++) G.step();
  assert.ok(G.mass > m0);
});

console.log(`\n${passed} 件のテストに合格しました`);
