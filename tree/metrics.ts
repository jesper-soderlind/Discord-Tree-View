/*
 * ---------------------------------------------------------------------------
 * Spacing metrics — final tuned values, one set per mode (icon vs
 * text). guideNudge/guideOffset position the folder guide trunks;
 * serverGap is the text-mode leading space before server names and the
 * row heights only apply in text mode (icon mode keeps the CSS
 * defaults, which these values reproduce).
 * ---------------------------------------------------------------------------
 */

interface TreeMetrics {
    indent: number;
    base: number;
    serverIndent: number;
    serverBase: number;
    serverDeepBase: number;
    rootPad: number;
    serverGap: number;
    serverRowHeight: number;
    folderRowHeight: number;
    guideNudge: number;
    /* Per-mode trunk nudge on top of guideNudge: icon mode sits 1px
       right of the computed spot, text mode 4px left. */
    guideOffset: number;
}

const ICON_METRICS: TreeMetrics = {
    indent: 19.5,
    base: 12.13,
    serverIndent: 24.18,
    serverBase: 0,
    serverDeepBase: 8.76,
    rootPad: 0,
    serverGap: 56,
    serverRowHeight: 34,
    folderRowHeight: 32,
    guideNudge: 0.84,
    guideOffset: 1,
};

const TEXT_METRICS: TreeMetrics = {
    indent: 23.9,
    base: 7.43,
    serverIndent: 23.42,
    serverBase: 9.4,
    serverDeepBase: 9.14,
    rootPad: 0,
    serverGap: 18.23,
    serverRowHeight: 29.07,
    folderRowHeight: 28.27,
    guideNudge: 0.84,
    guideOffset: -4,
};

const treeMetrics = (iconMode?: boolean): TreeMetrics =>
    iconMode ? ICON_METRICS : TEXT_METRICS;

const folderPadLeft = (depth: number, m: TreeMetrics) =>
    m.base + depth * m.indent;

/* Servers at depth 1 (directly inside root folders) are the first level
   where guide trunks appear, so they get their own base padding split
   from deeper levels. */
const guildPadLeft = (depth: number, m: TreeMetrics) => {
    if (depth === 0) return m.rootPad;
    const base = depth === 1 ? m.serverBase : m.serverDeepBase;
    return base + depth * m.serverIndent;
};

/* Guide x = the child row's pad minus half the indent gap minus the
   nudge — lands just left of the parent folder's chevron. */
const childGuideX = (childDepth: number, m: TreeMetrics) =>
    folderPadLeft(childDepth, m) -
    m.indent / 2 -
    m.guideNudge +
    m.guideOffset;

export {
    TreeMetrics,
    treeMetrics,
    folderPadLeft,
    guildPadLeft,
    childGuideX,
};
