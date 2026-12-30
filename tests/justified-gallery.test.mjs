import test from "node:test";
import assert from "node:assert/strict";
import { artworkRatio, justifiedRows } from "../modules/justified-gallery.js";

test("as linhas completas ocupam a largura mantendo a razão e sem sobrepor", () => {
  const ratios = [1.55, 0.75, 1, 1.8, 0.71, 1.2, 0.75, 1.3, 0.8];
  const width = 1100;
  const rows = justifiedRows(ratios, width);
  assert.ok(rows.length > 1);
  for (const [index, row] of rows.entries()) {
    const count = row.end - row.start;
    const filled = ratios.slice(row.start, row.end).reduce((sum, ratio) => sum + ratio * row.height, 0) + (count - 1) * 6;
    if (index < rows.length - 1) assert.ok(Math.abs(filled - width) < 0.01);
    else assert.ok(filled <= width + 0.01 && row.height <= 205);
    if (index) assert.equal(row.top, rows[index - 1].top + rows[index - 1].height + 6);
  }
  assert.equal(rows.at(-1).end, ratios.length);
});

test("uma imagem sozinha não é esticada na última linha", () => {
  assert.deepEqual(justifiedRows([0.75], 1500), [{start: 0, end: 1, top: 0, height: 205}]);
  assert.deepEqual(justifiedRows([], 1500), []);
});

test("usa dimensões de mídia e rejeita proporções ausentes ou inválidas", () => {
  assert.equal(artworkRatio({ width: 1200, height: 600 }), 2);
  assert.equal(artworkRatio({ mediaWidth: 300, mediaHeight: 600 }), 0.5);
  assert.equal(artworkRatio({ width: 10, height: -1 }), 0);
  assert.equal(artworkRatio({ width: Infinity, height: 1 }), 0);
});
