import assert from "node:assert/strict";
import test from "node:test";
import { endTop, isAtEnd, nearTop, scrollTopForAnchor } from "./message-scroll.js";

test("the end is the scrollTop that leaves no room below the fold", () => {
  assert.equal(endTop(200, 900), 700);
  assert.equal(endTop(400, 300), 0);
});

test("at the end counts anything within the threshold, and a threshold below zero behaves as zero", () => {
  assert.equal(isAtEnd(700, 200, 900), true);
  assert.equal(isAtEnd(660, 200, 900), true);
  assert.equal(isAtEnd(640, 200, 900), false);
  assert.equal(isAtEnd(700, 200, 900, 0), true);
  assert.equal(isAtEnd(699, 200, 900, 0), false);
  assert.equal(isAtEnd(10, 200, 900, -5), false);
});

test("near the top is measured from zero", () => {
  assert.equal(nearTop(0, 40), true);
  assert.equal(nearTop(40, 40), true);
  assert.equal(nearTop(41, 40), false);
  assert.equal(nearTop(10, -1), false);
});

test("keeping an anchor in place shifts by how far content above moved it", () => {
  assert.equal(scrollTopForAnchor(300, 20, 120, 400, 1400), 400);
  assert.equal(scrollTopForAnchor(300, -20, 30, 400, 1400), 350);
});

test("keeping an anchor in place stays inside the scrollable range", () => {
  assert.equal(scrollTopForAnchor(10, 0, -100, 400, 500), 0);
  assert.equal(scrollTopForAnchor(90, 0, 900, 400, 500), 100);
});
