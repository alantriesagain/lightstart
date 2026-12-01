/**
 * The tile grid's arithmetic, without a page: a unit square from the width, steps of half a unit
 * (so a short row is one step and a square tile two), dense packing into columns of steps, and
 * fitting a set of tiles into a number of steps by dropping the lowest priorities first.
 */

/**
 * @typedef {{ cols: number, steps: number, priority: number }} TileSpec
 * @typedef {TileSpec & { row: number, col: number }} Placed
 */

/**
 * The unit (a square tile's side), the step (half a unit and half a gap, so two steps and the gap
 * between them make a unit) and how many steps fit, for a grid `width` by `height` px.
 * @param {number} width
 * @param {number} height
 * @param {number} columns
 * @param {number} gap
 * @returns {{ unit: number, step: number, steps: number }}
 */
export const measureGrid = (width, height, columns, gap) => {
  const unit = Math.max(0, (width - (columns - 1) * gap) / columns);
  const step = (unit + gap) / 2;
  const steps = unit > 0 ? Math.max(0, Math.floor((height + gap) / step)) : 0;
  return { unit, step, steps };
};

/**
 * Dense packing, as CSS grid's dense flow does it: each tile takes the first free place scanning
 * rows from the top and columns from the left. A tile wider than the grid is narrowed to it.
 * @template {TileSpec} T
 * @param {T[]} tiles
 * @param {number} columns
 * @returns {(T & { row: number, col: number })[]}
 */
export const packTiles = (tiles, columns) => {
  /** @type {boolean[][]} */
  const filled = [];
  const taken = (/** @type {number} */ row, /** @type {number} */ col) => filled[row] !== undefined && filled[row][col] === true;
  /** @type {(T & { row: number, col: number })[]} */
  const placed = [];
  for (const tile of tiles) {
    const cols = Math.min(Math.max(1, tile.cols), columns);
    const steps = Math.max(1, tile.steps);
    let done = false;
    for (let row = 0; !done; row += 1)
      for (let col = 0; col + cols <= columns && !done; col += 1) {
        let free = true;
        for (let r = row; r < row + steps && free; r += 1)
          for (let c = col; c < col + cols; c += 1) if (taken(r, c)) free = false;
        if (!free) continue;
        for (let r = row; r < row + steps; r += 1) {
          filled[r] = filled[r] ?? [];
          for (let c = col; c < col + cols; c += 1) filled[r][c] = true;
        }
        placed.push({ ...tile, cols, steps, row, col });
        done = true;
      }
  }
  return placed;
};

/**
 * How many steps placed tiles take, from the top to the deepest tile.
 * @param {Placed[]} placed
 * @returns {number}
 */
export const depthOf = (placed) => placed.reduce((deepest, tile) => Math.max(deepest, tile.row + tile.steps), 0);

/**
 * The tiles that fit in `limit` steps: tiles leave from the lowest priority, the last of that
 * priority first, until the rest packs into the limit. Answers the kept tiles in their order.
 * @template {TileSpec} T
 * @param {T[]} tiles
 * @param {number} limit
 * @param {number} columns
 * @returns {T[]}
 */
export const fitTiles = (tiles, limit, columns) => {
  const kept = tiles.slice();
  while (kept.length > 0 && depthOf(packTiles(kept, columns)) > limit) {
    const lowest = Math.min(...kept.map((tile) => tile.priority));
    let last = -1;
    kept.forEach((tile, index) => {
      if (tile.priority === lowest) last = index;
    });
    kept.splice(last, 1);
  }
  return kept;
};
