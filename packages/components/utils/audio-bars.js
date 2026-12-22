/** The bars and the times an audio player draws. Pure: numbers in, numbers and text out. */

const LOWEST = 0.12;

/**
 * `count` bars between 0.12 and 1 for levels of any range and number: each bar is the loudest of
 * the levels it covers, against the loudest of all. No levels give level bars.
 * @param {readonly number[]} levels
 * @param {number} count
 * @returns {number[]}
 */
export const barsOf = (levels, count) => {
  const known = levels.map((level) => (Number.isFinite(level) && level > 0 ? level : 0));
  const top = Math.max(0, ...known);
  return Array.from({ length: count }, (_, i) => {
    if (top === 0) return LOWEST;
    const from = Math.floor((i * known.length) / count);
    const to = Math.max(from + 1, Math.floor(((i + 1) * known.length) / count));
    return Math.round(Math.max(LOWEST, Math.max(...known.slice(from, to)) / top) * 100) / 100;
  });
};

/**
 * Seconds as a clock says them: 0:07, 12:30, 1:02:03.
 * @param {number} seconds
 * @returns {string}
 */
export const spoken = (seconds) => {
  const whole = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = String(whole % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
};
