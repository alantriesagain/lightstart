import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MOST, WHOLE, about, kept } from "./zoom.js";

const box = { width: 400, height: 800 };
const picture = { width: 400, height: 300 };

describe("a picture zoomed in its box", () => {
  it("keeps what is under the point there", () => {
    const zoom = about(WHOLE, 2, { x: 100, y: -50 });
    assert.deepEqual(zoom, { scale: 2, x: -100, y: 50 });
    assert.deepEqual(about(zoom, 1, { x: 100, y: -50 }), WHOLE);
  });

  it("goes no further than its edges, and stays in the middle where it is smaller than the box", () => {
    assert.deepEqual(kept({ scale: 2, x: 900, y: 40 }, picture, box), { scale: 2, x: 200, y: 0 });
    assert.deepEqual(kept({ scale: 4, x: -900, y: -900 }, picture, box), { scale: 4, x: -600, y: -200 });
  });

  it("is never smaller than whole nor larger than the most", () => {
    assert.deepEqual(kept({ scale: 0.4, x: 30, y: 30 }, picture, box), WHOLE);
    assert.equal(about(WHOLE, 90, { x: 0, y: 0 }).scale, MOST);
  });
});
