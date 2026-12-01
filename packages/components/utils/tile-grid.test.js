import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { depthOf, fitTiles, measureGrid, packTiles } from "./tile-grid.js";

describe("measureGrid", () => {
  it("takes a unit from the width and steps of half a unit and half a gap", () => {
    const { unit, step, steps } = measureGrid(328, 600, 4, 6);
    assert.equal(unit, 77.5);
    assert.equal(step, 41.75);
    assert.equal(steps, Math.floor(606 / 41.75));
  });

  it("answers no steps for a grid with no room", () => {
    assert.deepEqual(measureGrid(0, 0, 4, 6).steps, 0);
  });
});

describe("packTiles", () => {
  it("places tiles densely, filling a hole left by a wide tile", () => {
    const placed = packTiles([
      { cols: 2, steps: 4, priority: 1 },
      { cols: 4, steps: 2, priority: 1 },
      { cols: 1, steps: 2, priority: 1 },
    ], 4);
    assert.deepEqual(placed.map((t) => [t.row, t.col]), [[0, 0], [4, 0], [0, 2]]);
    assert.equal(depthOf(placed), 6);
  });

  it("narrows a tile wider than the grid", () => {
    assert.equal(packTiles([{ cols: 6, steps: 1, priority: 0 }], 4)[0].cols, 4);
  });
});

describe("fitTiles", () => {
  const tiles = [
    { id: "a", cols: 4, steps: 4, priority: 9 },
    { id: "b", cols: 4, steps: 2, priority: 5 },
    { id: "c", cols: 4, steps: 2, priority: 2 },
    { id: "d", cols: 4, steps: 2, priority: 2 },
  ];

  it("keeps everything that fits", () => {
    assert.equal(fitTiles(tiles, 10, 4).length, 4);
  });

  it("drops the lowest priority, the last of it first", () => {
    assert.deepEqual(fitTiles(tiles, 8, 4).map((t) => t.id), ["a", "b", "c"]);
    assert.deepEqual(fitTiles(tiles, 6, 4).map((t) => t.id), ["a", "b"]);
    assert.deepEqual(fitTiles(tiles, 3, 4).map((t) => t.id), []);
  });
});
