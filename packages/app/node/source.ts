/**
 * @file The extension of the running module. A checkout runs `.ts` sources, so the code app
 * writes into a project and the content collector it resolves name `.ts`; an installed package
 * runs the `.js` the stage wrote, so they name `.js` instead.
 */

/**
 * The extension the running module was loaded from: `.ts` in a checkout, `.js` when installed.
 * @returns {".ts" | ".js"}
 */
export const sourceExtension = () => import.meta.url.endsWith(".ts") ? ".ts" : ".js";
