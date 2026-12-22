/**
 * @lightstart/components/utils/message-scroll
 *
 * The scroll arithmetic behind `lc-message-list`: where the end is, whether
 * the reader is at it or near the top, and where the scroll position lands
 * when content is prepended above the message the reader is looking at. Pure
 * functions of numbers, so `node --test` can ask them directly.
 */

/**
 * The scrollTop that shows the end of the content.
 * @param {number} clientHeight
 * @param {number} scrollHeight
 * @returns {number}
 */
export const endTop = (clientHeight, scrollHeight) => Math.max(0, scrollHeight - clientHeight);

/**
 * Whether the scroll position counts as the end, within `threshold` px.
 * @param {number} scrollTop
 * @param {number} clientHeight
 * @param {number} scrollHeight
 * @param {number} [threshold]
 * @returns {boolean}
 */
export const isAtEnd = (scrollTop, clientHeight, scrollHeight, threshold = 48) =>
  scrollHeight - scrollTop - clientHeight <= Math.max(0, threshold);

/**
 * Whether the scroll position counts as near the top, within `threshold` px.
 * @param {number} scrollTop
 * @param {number} [threshold]
 * @returns {boolean}
 */
export const nearTop = (scrollTop, threshold = 48) => scrollTop <= Math.max(0, threshold);

/**
 * The scrollTop that keeps an anchor at the offset it sat at before content
 * above it changed height, clamped to the scrollable range.
 * @param {number} scrollTop
 * @param {number} beforeOffset - anchor's top relative to the viewport before
 * @param {number} afterOffset - anchor's top relative to the viewport after
 * @param {number} clientHeight
 * @param {number} scrollHeight
 * @returns {number}
 */
export const scrollTopForAnchor = (scrollTop, beforeOffset, afterOffset, clientHeight, scrollHeight) => {
  const next = scrollTop + afterOffset - beforeOffset;
  return Math.max(0, Math.min(endTop(clientHeight, scrollHeight), next));
};
