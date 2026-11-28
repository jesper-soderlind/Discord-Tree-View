import * as DataStore from "@api/DataStore";
import {
    ContextMenuStore,
    React,
    ReactDOM,
    useStateFromStores,
} from "@webpack/common";

import { startWidthDebug, wdLog } from "./diagnostics";

/*
 * ---------------------------------------------------------------------------
 * Server sidebar width and resize stuff
 * ---------------------------------------------------------------------------
 */

const DEFAULT_TREE_WIDTH = 300;
const MIN_TREE_WIDTH = 180;
const MAX_TREE_WIDTH = 500;

// Fallback only — the real default is Discord's own channel-sidebar
// width, captured by captureDiscordChannelWidth() before we overwrite
// Discord's width vars (see WIDTH-RESTORE-NOTES.txt for the var layout).
const FALLBACK_CHANNEL_WIDTH = 240;
const MIN_CHANNEL_WIDTH = 180;
const MAX_CHANNEL_WIDTH = 420;


let serverTreeWidth = DEFAULT_TREE_WIDTH;
let channelSidebarWidth = FALLBACK_CHANNEL_WIDTH;

/*
 * Discord writes its sidebar widths inline on <body>:
 *   --custom-guild-list-width          Discord's guilds-nav width
 *   --custom-guild-sidebar-width       guilds nav + channel sidebar TOTAL
 * so Discord's channel-sidebar width is the difference. Snapshot it
 * before applySidebarWidths() overwrites the vars — the channel column
 * has no default of ours; it follows whatever the user has in Discord.
 * A width saved in DataStore (outer-handle resize) still wins over this.
 */
function captureDiscordChannelWidth() {
    const style = document.body.style;
    const total = parseFloat(
        style.getPropertyValue("--custom-guild-sidebar-width"),
    );
    const list = parseFloat(
        style.getPropertyValue("--custom-guild-list-width"),
    );
    if (Number.isFinite(total) && Number.isFinite(list) && total > list) {
        channelSidebarWidth = clampChannelWidth(total - list);
    }
}

/*
 * ---------------------------------------------------------------------------
 * Width persistence
 * ---------------------------------------------------------------------------
 */

const WIDTH_STORAGE_KEY = "ServerTreeList.widths";

const clampTreeWidth = (w: number) =>
    Math.max(MIN_TREE_WIDTH, Math.min(MAX_TREE_WIDTH, w));
const clampChannelWidth = (w: number) =>
    Math.max(MIN_CHANNEL_WIDTH, Math.min(MAX_CHANNEL_WIDTH, w));

/*
 * Equibop has no window.localStorage — persistence goes through
 * Vencord's DataStore (same as state.ts). Loading is async, so
 * applySidebarWidths() is re-run once the stored widths resolve.
 */
async function loadWidths() {
    try {
        const data = await DataStore.get<{
            tree?: number;
            channel?: number;
        }>(WIDTH_STORAGE_KEY);
        if (!data) return;
        if (typeof data.tree === "number") {
            serverTreeWidth = clampTreeWidth(data.tree);
        }
        if (typeof data.channel === "number") {
            channelSidebarWidth = clampChannelWidth(data.channel);
        }
        applySidebarWidths();
    } catch {
        // Ignore corrupt stored widths.
    }
}

function saveWidths() {
    void DataStore.set(WIDTH_STORAGE_KEY, {
        tree: serverTreeWidth,
        channel: channelSidebarWidth,
    });
}

/*
 * Width ownership (see WIDTH-RESTORE-NOTES.txt for the full story):
 * Discord's CSS consumes --custom-guild-list-width /
 * --custom-guild-sidebar-width / --custom-app-sidebar-target-width,
 * defaulting them on :root. We pin them two ways: inline writes on
 * <body> for Discord's JS readers, and !important stylesheet rules
 * keyed on our own --server-tree-* vars (also on <body>) for the
 * cascade. Discord never writes these vars on restore — it wipes the
 * entire <html> style attribute instead, which is why --server-tree-*
 * must NOT live on <html>. The rAF poll and focus/resize bursts below
 * re-assert everything if any of it gets clobbered.
 */
function applySidebarWidths() {
    const treeWidth = `${serverTreeWidth}px`;
    const totalSidebarWidth = `${serverTreeWidth + channelSidebarWidth}px`;

    /*
     * --server-tree-* live on <body>, NOT <html>: Discord periodically
     * rewrites the entire <html> style attribute (setAttribute), which
     * would wipe them and drop the !important pins to their 280/520
     * fallbacks for ~100ms — the visible minimize/focus jump. Discord
     * only ever adds properties to <body> via setProperty, never wipes
     * the attribute, so body is safe.
     */
    document.body.style.setProperty("--server-tree-width", treeWidth);
    document.body.style.setProperty("--server-tree-sidebar-width", totalSidebarWidth);

    // Inline writes keep Discord's own JS readers (min window width,
    // layout math) seeing our values; Discord overwrites them on window
    // restore, so the rAF poll + focus/resize bursts below re-assert.
    document.body.style.setProperty("--custom-guild-list-width", treeWidth);
    document.body.style.setProperty("--custom-guild-sidebar-width", totalSidebarWidth);
    document.body.style.setProperty("--custom-app-sidebar-target-width", totalSidebarWidth);

    // The !important pins live in style.css as static rules keyed on
    // our own --server-tree-* vars — no <style> element needed.
}

function setServerTreeWidth(width: number) {
    serverTreeWidth = clampTreeWidth(width);
    applySidebarWidths();
}

function setChannelSidebarWidth(width: number) {
    channelSidebarWidth = clampChannelWidth(width);
    applySidebarWidths();
}

let safetyRaf = 0;

const expectedTreeWidth = () => `${serverTreeWidth}px`;
const expectedTotalWidth = () => `${serverTreeWidth + channelSidebarWidth}px`;

const WIDTH_VARS = [
    "--custom-guild-list-width",
    "--custom-guild-sidebar-width",
    "--custom-app-sidebar-target-width",
    "--server-tree-width",
    "--server-tree-sidebar-width",
] as const;

const expectedWidthFor = (v: string) =>
    v === "--custom-guild-list-width" || v === "--server-tree-width"
        ? expectedTreeWidth()
        : expectedTotalWidth();

/* Body check: ALL five vars must be present with our values — an absent
   var on <body> means the !important pins fell back to 280/520, which
   is always a mismatch. This is the only check the rAF poll needs:
   Discord's sole writer (Nu(), module 253127) targets <body>, so the
   old style-attribute observer — which also covered speculative
   nested carriers — was removed as redundant. */
function bodyWidthsDiffer(): boolean {
    const style = document.body.style;
    return WIDTH_VARS.some(v => style.getPropertyValue(v).trim() !== expectedWidthFor(v));
}

function reapplyOnFocus() {
    applySidebarWidths();
}

/*
 * On window restore Discord resets the sidebar-width CSS vars a beat
 * after visibilitychange — the 800ms safety net is too slow, so focus /
 * visibility / resize events trigger a 1s burst of 50ms reapplies.
 */
let widthBurstInterval: number | null = null;

function onVisibilityRestore() {
    if (document.visibilityState === "visible") burstReapplyWidths();
}

function burstReapplyWidths() {
    reapplyOnFocus();
    if (widthBurstInterval !== null) {
        window.clearInterval(widthBurstInterval);
    }
    let ticks = 0;
    widthBurstInterval = window.setInterval(() => {
        reapplyOnFocus();
        if (++ticks >= 20) {
            window.clearInterval(widthBurstInterval!);
            widthBurstInterval = null;
        }
    }, 50);
}

function startFocusGuards() {
    startWidthDebug(WIDTH_VARS);
    window.addEventListener("focus", burstReapplyWidths);

    document.addEventListener("visibilitychange", onVisibilityRestore);

    window.addEventListener("resize", burstReapplyWidths);

    /*
     * Primary guard against Discord's width-var resets. Runs on rAF so
     * a missed reset is corrected before the next paint — the wrong
     * width is never actually displayed. Pauses automatically while
     * the window is hidden; gated on an actual mismatch so it costs
     * three property reads per frame and nothing else. This replaced
     * the old style-attribute MutationObserver, which was redundant:
     * Discord's only writer targets <body>, which this check covers.
     */
    const pollWidths = () => {
        safetyRaf = requestAnimationFrame(pollWidths);
        if (document.visibilityState !== "visible") return;
        if (bodyWidthsDiffer()) {
            wdLog("rAF poll re-pin (no DOM mutation seen)");
            applySidebarWidths();
        }
    };
    safetyRaf = requestAnimationFrame(pollWidths);
}

function stopFocusGuards() {
    document.body.classList.remove("server-tree-resizing");
    window.removeEventListener("focus", burstReapplyWidths);
    document.removeEventListener("visibilitychange", onVisibilityRestore);
    window.removeEventListener("resize", burstReapplyWidths);

    if (widthBurstInterval !== null) {
        window.clearInterval(widthBurstInterval);
        widthBurstInterval = null;
    }

    cancelAnimationFrame(safetyRaf);
    safetyRaf = 0;
}

/*
 * ---------------------------------------------------------------------------
 * Resize handles
 * ---------------------------------------------------------------------------
 */

function ServerTreeResizeHandle() {
    const menuOpen = useStateFromStores([ContextMenuStore], () =>
        ContextMenuStore.isOpen(),
    );

    const startResize = React.useCallback((event: React.PointerEvent) => {
        event.preventDefault();
        event.stopPropagation();

        const startX = event.clientX;
        const startWidth = serverTreeWidth;

        const onPointerMove = (e: PointerEvent) => {
            setServerTreeWidth(startWidth + (e.clientX - startX));
        };

        const onPointerUp = () => {
            document.removeEventListener("pointermove", onPointerMove);
            document.removeEventListener("pointerup", onPointerUp);
            document.body.classList.remove("server-tree-resizing");
            saveWidths();
        };

        document.addEventListener("pointermove", onPointerMove);
        document.addEventListener("pointerup", onPointerUp);
        document.body.classList.add("server-tree-resizing");
    }, []);

    return (
        <div
            className={
                menuOpen
                    ? "server-tree-resize-handle server-tree-menu-open"
                    : "server-tree-resize-handle"
            }
            onPointerDown={startResize}
        />
    );
}

function ServerTreeOuterResizeHandle() {
    const menuOpen = useStateFromStores([ContextMenuStore], () =>
        ContextMenuStore.isOpen(),
    );

    const startResize = React.useCallback((event: React.PointerEvent) => {
        event.preventDefault();
        event.stopPropagation();

        const startX = event.clientX;
        const startChannelWidth = channelSidebarWidth;

        const onPointerMove = (e: PointerEvent) => {
            const delta = e.clientX - startX;
            setChannelSidebarWidth(startChannelWidth + delta);
        };

        const onPointerUp = () => {
            document.removeEventListener("pointermove", onPointerMove);
            document.removeEventListener("pointerup", onPointerUp);
            document.body.classList.remove("server-tree-resizing");
            saveWidths();
        };

        document.addEventListener("pointermove", onPointerMove);
        document.addEventListener("pointerup", onPointerUp);
        document.body.classList.add("server-tree-resizing");
    }, []);

    return ReactDOM.createPortal(
        <div
            className={
                menuOpen
                    ? "server-tree-outer-resize-handle server-tree-menu-open"
                    : "server-tree-outer-resize-handle"
            }
            onPointerDown={startResize}
        />,
        document.body,
    );
}

export {
    applySidebarWidths,
    captureDiscordChannelWidth,
    loadWidths,
    startFocusGuards,
    stopFocusGuards,
    ServerTreeResizeHandle,
    ServerTreeOuterResizeHandle,
};
