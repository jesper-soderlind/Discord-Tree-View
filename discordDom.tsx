import { findByPropsLazy } from "@webpack";
import {
    ExpandedGuildFolderStore,
    React,
    SortedGuildStore,
} from "@webpack/common";

import type { NativeGuildFolder } from "./types";

/*
 * ---------------------------------------------------------------------------
 * DOM helpers
 * ---------------------------------------------------------------------------
 */

export const DM_LIST_ID = "guild-list-unread-dms";

/*
 * Find the element that actually scrolls the tree — .server-tree only
 * scrolls if it overflows; otherwise the outer Discord navbar scroller
 * handles it. Walk up to the first scrollable ancestor.
 */
function getTreeScroller(): HTMLElement | null {
    const tree = document.querySelector(".server-tree") as HTMLElement | null;
    if (!tree) return null;
    // .server-tree only scrolls if it actually overflows — otherwise the
    // outer Discord navbar scroller handles it. Find the real scroller.
    let el: HTMLElement | null = tree;
    while (el) {
        const oy = getComputedStyle(el).overflowY;
        if (
            (oy === "auto" || oy === "scroll") &&
            el.scrollHeight > el.clientHeight + 1
        ) {
            return el;
        }
        el = el.parentElement;
    }
    return tree;
}
const FolderUtils = findByPropsLazy("move", "toggleGuildFolderExpand");

function getGuildsNavScope(): Element {
    return (
        document.querySelector("[data-list-id='guildsnav']") ?? document.body
    );
}

/**
 * hideNativeGuildNode keeps every native guild row mounted (display:none)
 * so Discord's own context-menu handler is still attached to it. Right-
 * clicking a tree row finds that hidden row by its data-list-item-id and
 * invokes the row's React onContextMenu prop — Discord's own handler —
 * which makes Discord open its real guild menu, including anything
 * Equicord plugins add to "guild-context".
 */
function findHiddenGuildRow(guildId: string): Element | null {
    const scope = getGuildsNavScope();

    for (const wrapper of scope.querySelectorAll<HTMLElement>(
        "div[style*='display: none']",
    )) {
        // Discord stamps each native row with data-list-item-id like
        // "guildsnav___<guildId>" on the same element that owns the real
        // onContextMenu handler. querySelector doesn't match the wrapper
        // itself, so check it explicitly too.
        const row = wrapper.matches("[data-list-item-id]")
            ? wrapper
            : wrapper.querySelector("[data-list-item-id]");
        const itemId = row?.getAttribute("data-list-item-id") ?? "";

        if (itemId.endsWith(guildId)) return row ?? wrapper;
    }

    return null;
}

/*
 * React stores the props of every host element under a "__reactProps$…"
 * key. Walking up from a row finds Discord's own handler prop (e.g.
 * onContextMenu / onClick) — invoking it directly is equivalent to the
 * real DOM event, minus the synthetic event dispatch.
 */
function findReactPropHandler(
    el: Element | null,
    propName: string,
): ((event: any) => void) | null {
    let node: Element | null = el;
    while (node && node !== document.body) {
        const propsKey = Object.keys(node).find(k =>
            k.startsWith("__reactProps$"),
        );
        const props = propsKey ? (node as any)[propsKey] : null;
        if (typeof props?.[propName] === "function") {
            return props[propName];
        }
        node = node.parentElement;
    }
    return null;
}

function buildFakeMouseEvent(
    el: Element,
    init: {
        clientX: number;
        clientY: number;
        button: number;
        type: string;
        nativeEvent?: any;
    },
) {
    return {
        preventDefault() {},
        stopPropagation() {},
        clientX: init.clientX,
        clientY: init.clientY,
        pageX: init.clientX + window.scrollX,
        pageY: init.clientY + window.scrollY,
        button: init.button,
        buttons: init.button === 2 ? 2 : 1,
        type: init.type,
        target: el,
        currentTarget: el,
        nativeEvent: init.nativeEvent,
    };
}

/*
 * Find the nearest React prop handler (onClick / onContextMenu / …)
 * walking up from el and invoke it with an event-shaped object.
 * Returns false when no handler exists.
 */
function invokeDiscordProp(
    el: Element | null,
    propName: string,
    init: {
        clientX: number;
        clientY: number;
        button: number;
        type: string;
        nativeEvent?: any;
    },
) {
    if (!el) return false;
    const handler = findReactPropHandler(el, propName);
    if (!handler) return false;
    handler(buildFakeMouseEvent(el, init));
    return true;
}

function callContextMenuHandler(
    handler: (event: any) => void,
    target: Element,
    event: React.MouseEvent,
) {
    handler({
        preventDefault() {},
        stopPropagation() {},
        clientX: event.clientX,
        clientY: event.clientY,
        pageX: event.clientX + window.scrollX,
        pageY: event.clientY + window.scrollY,
        button: 2,
        buttons: 2,
        type: "contextmenu",
        target,
        currentTarget: target,
        nativeEvent: event.nativeEvent,
    });
}

async function openGuildContextMenu(
    guildId: string,
    event: React.MouseEvent,
) {
    event.preventDefault();
    event.stopPropagation();

    let target = findHiddenGuildRow(guildId);
    let expandedFolderId: number | null = null;

    if (!target) {
        // Guilds inside a collapsed native Discord folder never get a row
        // rendered at all. Temporarily expand the folder — the native list
        // is invisible anyway — then look again.
        const folder = (
            SortedGuildStore.getGuildFolders() as NativeGuildFolder[]
        ).find(
            f =>
                f.folderId != null &&
                Array.isArray(f.guildIds) &&
                f.guildIds.includes(guildId),
        );
        const folderId =
            folder?.folderId != null ? Number(folder.folderId) : NaN;

        if (
            !Number.isNaN(folderId) &&
            typeof FolderUtils?.toggleGuildFolderExpand === "function" &&
            !ExpandedGuildFolderStore.isFolderExpanded(folderId)
        ) {
            FolderUtils.toggleGuildFolderExpand(folderId);
            await new Promise(resolve => setTimeout(resolve, 200));
            target = findHiddenGuildRow(guildId);
            expandedFolderId = folderId;
        }
    }

    const handler = findReactPropHandler(target, "onContextMenu");
    if (target && handler) {
        callContextMenuHandler(handler, target, event);

        const fid = expandedFolderId;
        if (fid != null) {
            // Restore Discord's collapsed state; the menu is already open.
            setTimeout(() => FolderUtils.toggleGuildFolderExpand(fid), 500);
        }
        return;
    }

    // Last resort: nothing mounted to borrow a handler from.
    if (expandedFolderId != null) {
        FolderUtils.toggleGuildFolderExpand(expandedFolderId);
    }
}

/*
 * The rail clones ("Add a Server" / "Discover") stand in for Discord's
 * own guildsnav buttons. Clicking one invokes the real row's React
 * onClick prop — Discord's own handler — instead of dispatching a
 * synthetic MouseEvent.
 */
function clickDiscordListItem(itemId: string, event: React.MouseEvent) {
    const target = getGuildsNavScope().querySelector(
        `[data-list-item-id='${itemId}']`,
    );
    const handler = findReactPropHandler(target, "onClick");
    if (!target || !handler) return;

    handler({
        preventDefault() {},
        stopPropagation() {},
        clientX: event.clientX,
        clientY: event.clientY,
        pageX: event.clientX + window.scrollX,
        pageY: event.clientY + window.scrollY,
        button: 0,
        buttons: 1,
        type: "click",
        target,
        currentTarget: target,
        nativeEvent: event.nativeEvent,
    });
}

export {
    getTreeScroller,
    getGuildsNavScope,
    openGuildContextMenu,
    clickDiscordListItem,
    invokeDiscordProp,
};
