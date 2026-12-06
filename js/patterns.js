// スタンプ用パターン集（RLE 表記）
export const PATTERNS = [
  { id: 'glider', name: 'グライダー', rle: 'bo$2bo$3o!', desc: '4世代ごとに斜めへ1マス進む移動体' },
  { id: 'lwss', name: '軽量級宇宙船', rle: 'bo2bo$o$o3bo$b4o!', desc: '横方向へ進む宇宙船（周期4）' },
  { id: 'blinker', name: 'ブリンカー', rle: '3o!', desc: '周期2の最小の振動子' },
  { id: 'toad', name: 'ヒキガエル', rle: 'b3o$3o!', desc: '周期2の振動子' },
  { id: 'pulsar', name: 'パルサー', rle: '2b3o3b3o2$o4bobo4bo$o4bobo4bo$o4bobo4bo$2b3o3b3o2$2b3o3b3o$o4bobo4bo$o4bobo4bo$o4bobo4bo2$2b3o3b3o!', desc: '周期3の対称な振動子' },
  { id: 'pentadecathlon', name: 'ペンタデカスロン', rle: '2bo4bo$2ob4ob2o$2bo4bo!', desc: '周期15の振動子' },
  { id: 'gun', name: 'グライダー銃', rle: '24bo$22bobo$12b2o6b2o12b2o$11bo3bo4b2o12b2o$2o8bo5bo3b2o$2o8bo3bob2o4bobo$10bo5bo7bo$11bo3bo$12b2o!', desc: 'ゴスパーのグライダー銃。30世代ごとにグライダーを撃ち出す' },
  { id: 'rpent', name: 'R-ペントミノ', rle: 'b2o$2o$bo!', desc: '5セルなのに1103世代も混沌が続くメトセラ' },
  { id: 'acorn', name: 'どんぐり', rle: 'bo$3bo$2o2b3o!', desc: '7セルから5206世代かけて大きく育つメトセラ' },
  { id: 'diehard', name: 'ダイハード', rle: '6bo$2o$bo3b3o!', desc: '130世代後に完全に消滅する' },
  { id: 'replicator', name: 'レプリケーター', rle: '2b3o$bo2bo$o3bo$o2bo$3o!', desc: 'ハイライフ（B36/S23）で自分自身を複製する' },
  { id: 'block', name: 'ブロック', rle: '2o$2o!', desc: '最も単純な静物' },
];

export function getPattern(id) {
  return PATTERNS.find((p) => p.id === id) || PATTERNS[0];
}
