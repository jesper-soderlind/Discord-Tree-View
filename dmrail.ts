import {
    logVisibleTooltipOnce,
    scheduleRailDiagnostics,
} from "./diagnostics";

/*
 * The guildbar patches render home/add/discover as .server-tree-dm-row
 * elements, but Discord's fancy-list sizes those items to the 40px
 * circle (listItemWrapper + SPAN shrink-wrap). Walk each patched row's
 * ancestors and tag every still-narrow one with server-tree-native-wide
 * (width:100%), stopping at the first ancestor already spanning the
 * rail — the listItem is ~280px while every wrapper above our row is
 * ~40px, so the width threshold self-bounds the walk for both the
 * add/discover rows (shallow chain) and the home row (deep chain).
 */
const PATCHED_RAIL_ROW = ".server-tree-rail-btn";

function widenPatchedRailRows() {
    const pinActive = isPinLayoutActive();
    const treeview = document.querySelector("[data-list-id='guildsnav']");
    document.querySelectorAll(PATCHED_RAIL_ROW).forEach(row => {
        /*
         * Discord sizes these items to the 40px circle: every ancestor
         * between our row and the shared list container is a single-child
         * shrink-wrap (listItemWrapper > SPAN > ... > listItem). Climb
         * that chain adding server-tree-native-wide, and stop at the
         * item root — the ancestor whose parent has siblings. Structure,
         * not width: a width threshold can run away and tag the whole
         * nav/scroller when the tree is resized wider than Discord's
         * list items.
         */
        let el = row.parentElement;
        let itemRoot: HTMLElement | null = null;
        for (let depth = 0; el && depth < 8; depth++) {
            const parent = el.parentElement;
            if (!parent || parent.children.length !== 1) {
                itemRoot = el;
                break;
            }
            el.classList.add("server-tree-native-wide");
            el = parent;
        }
        /*
         * Add/Discover: under pin layout the clones inside .server-tree
         * replace Discord's rows, so hide the whole native item. Guard:
         * only hide inside the guildsnav treeview and never an element
         * containing our own tree.
         */
        if (!itemRoot || !row.classList.contains("server-tree-rail-btn")) {
            return;
        }
        const inTreeview = treeview
            ? treeview.contains(itemRoot)
            : !!itemRoot.closest("nav");
        if (
            inTreeview &&
            !itemRoot.querySelector(".server-tree")
        ) {
            itemRoot.classList.toggle("server-tree-pin-hide", pinActive);
        }
    });
}

function cleanupDmRail() {
    document
        .querySelectorAll(
            ".server-tree-dm-row, .server-tree-native-wide, .server-tree-pin-hide",
        )
        .forEach(el =>
            el.classList.remove(
                "server-tree-dm-row",
                "server-tree-native-wide",
                "server-tree-pin-hide",
            ),
        );
}

/*
 * Tooltip suppression while hovering DM rows is pure CSS now
 * (html:has(.server-tree-dm-row:hover) in style.css) — the old
 * mouseover listener + server-tree-dm-hover class are gone.
 */

let dmRailObserver: MutationObserver | null = null;
let dmRailScheduled = false;

function scheduleDmRailSync() {
    if (dmRailScheduled) return;
    dmRailScheduled = true;
    requestAnimationFrame(() => {
        dmRailScheduled = false;
        try {
            widenPatchedRailRows();
        } catch (e) {
            console.error("[ServerTree] rail row widen failed", e);
        }
        logVisibleTooltipOnce();
    });
}

function startDmRailSync() {
    scheduleDmRailSync();
    scheduleRailDiagnostics();
    dmRailObserver = new MutationObserver(scheduleDmRailSync);
    /*
     * Only Discord's re-mounting of rail rows matters — scope the
     * observer to <nav> (guildsnav + DM rail) instead of the whole
     * document so unrelated DOM churn doesn't schedule syncs.
     * characterData is unneeded: our classes only need re-applying
     * when nodes are replaced, which childList catches.
     */
    const railRoot = document.querySelector("nav") ?? document.body;
    dmRailObserver.observe(railRoot, {
        childList: true,
        subtree: true,
    });
}

/*
 * Pin layout is pure CSS now (style.css :has() rules keyed on
 * [data-list-id="guildsnav"] + .server-tree) — no classes are written
 * to Discord's scroller or its wrappers, so React re-renders can't wipe
 * them. isPinLayoutActive() mirrors the CSS scroller selector for the
 * few places that still need to know whether the layout engaged.
 */
const PIN_SCROLLER_SELECTOR =
    "[data-list-id='guildsnav'] > *:has(.server-tree), nav > div > *:has(.server-tree)";

function isPinLayoutActive(): boolean {
    try {
        return !!document.querySelector(PIN_SCROLLER_SELECTOR);
    } catch {
        return false;
    }
}

export {
    startDmRailSync,
    cleanupDmRail,
    scheduleDmRailSync,
};

export function stopDmRailSync() {
    dmRailObserver?.disconnect();
    dmRailObserver = null;
}
