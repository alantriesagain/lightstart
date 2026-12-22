/** @file A picture zoomed in its box: `x` and `y` are how far its middle moved from the box's, in px. Pure. */

/** @typedef {{ scale: number, x: number, y: number }} Zoom */
/** @typedef {{ width: number, height: number }} Size */

export const MOST = 5;

/** @type {Zoom} */
export const WHOLE = { scale: 1, x: 0, y: 0 };

/** @param {number} value @param {number} most either side of 0 */
const held = (value, most) => Math.min(most, Math.max(-most, value)) || 0;

/**
 * Keep the picture over its box: no smaller than whole, and never dragged past its own edge.
 * @param {Zoom} zoom
 * @param {Size} picture as it is drawn when whole
 * @param {Size} box
 * @returns {Zoom}
 */
export const kept = (zoom, picture, box) => {
  const scale = Math.min(MOST, Math.max(1, zoom.scale));
  return {
    scale,
    x: held(zoom.x, Math.max(0, (picture.width * scale - box.width) / 2)),
    y: held(zoom.y, Math.max(0, (picture.height * scale - box.height) / 2)),
  };
};

/**
 * Change the scale so that what is under a point stays under it.
 * @param {Zoom} zoom
 * @param {number} scale
 * @param {{ x: number, y: number }} point from the middle of the box
 * @returns {Zoom}
 */
export const about = (zoom, scale, point) => {
  const next = Math.min(MOST, Math.max(1, scale));
  const by = next / zoom.scale;
  return { scale: next, x: point.x - (point.x - zoom.x) * by, y: point.y - (point.y - zoom.y) * by };
};
