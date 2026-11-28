import { NavigationRouter } from "@webpack/common";

import { expandPathToGuild } from "./expand";
import { getFolderPathToGuild, tree } from "./state";
import { getGuildMentionCount } from "./unread";

/*
 * ---------------------------------------------------------------------------
 * Scroll math
 * ---------------------------------------------------------------------------
 */

/** Ease-in-out cubic — soft accel at start, soft decel at end. */
function easeInOutCubic(t: number): number {
    return t < 0.5
        ? 4 * t * t * t
        : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Return the row which visually represents a guild.
 *
 * If the guild is currently rendered, that is the target. If one of its
 * ancestors is collapsed, the nearest rendered folder row represents the
 * hidden guild for purposes of the New indicator.
 */
function resolveMentionTargetEl(
    root: HTMLElement,
    guildId: string,
): HTMLElement | null {
    const guildEl = root.querySelector(
        `[data-server-tree-guild-id="${guildId}"]`,
    ) as HTMLElement | null;

    if (guildEl) return guildEl;

    const path = getFolderPathToGuild(guildId);

    for (let i = path.length - 1; i >= 0; i--) {
        const folderEl = root.querySelector(
            `[data-server-tree-folder-id="${path[i]}"]`,
        ) as HTMLElement | null;

        if (!folderEl) continue;

        return (
            folderEl.querySelector(
                ":scope > .server-tree-folder-row",
            ) as HTMLElement | null
        );
    }

    return null;
}

/**
 * Find the element that actually scrolls the custom tree.
 *
 * ServerListRenderPosition.In renders our component inside Discord's server
 * list. Depending on the Discord build/CSS, either our `.server-tree` or an
 * ancestor can own the scrolling. We must use the element that actually
 * changes the row's position when the user scrolls.
 */
function findTreeScrollContainer(
    tree: HTMLElement,
): HTMLElement {
    if (tree.scrollHeight > tree.clientHeight + 1) {
        return tree;
    }

    let node = tree.parentElement;

    while (node && node !== document.body) {
        const style = window.getComputedStyle(node);
        const overflowY = style.overflowY;

        if (
            (overflowY === "auto" ||
                overflowY === "scroll" ||
                overflowY === "overlay") &&
            node.scrollHeight > node.clientHeight + 1
        ) {
            return node;
        }

        node = node.parentElement;
    }

    return tree;
}

/**
 * The important distinction from the previous implementation:
 *
 * `.server-tree` is NOT the viewport.
 *
 * ServerListRenderPosition.In places the plugin inside Discord's own server
 * list. The parent of our tree can therefore be the thing that clips/scrolls
 * the entire server-list item. If we compare rows against `.server-tree` (or
 * against the wrapper), the "viewport" moves with the content and an
 * off-screen row can look permanently visible.
 *
 * We therefore calculate the visible region from ancestors OUTSIDE the
 * scrolling tree. Those ancestor rectangles are stable while their contents
 * scroll. The result is also used to position the fixed New bars.
 */
function getExternalTreeViewport(
    wrapper: HTMLElement,
    tree: HTMLElement,
): {
    top: number;
    bottom: number;
    left: number;
    right: number;
} | null {
    let top = 0;
    let bottom = window.innerHeight;
    let left = 0;
    let right = window.innerWidth;

    let node = wrapper.parentElement;

    while (node) {
        // Do not use the wrapper/tree themselves as the viewport.
        if (node !== tree && node !== wrapper) {
            const rect = node.getBoundingClientRect();

            top = Math.max(top, rect.top);
            bottom = Math.min(bottom, rect.bottom);
            left = Math.max(left, rect.left);
            right = Math.min(right, rect.right);
        }

        if (node === document.body) break;
        node = node.parentElement;
    }

    if (bottom <= top || right <= left) {
        return null;
    }

    return { top, bottom, left, right };
}

function findOffscreenMentionGuilds(
    treeRoot: HTMLElement,
    wrapper: HTMLElement,
): {
    above: string | null;
    below: string | null;
    viewport: {
        top: number;
        bottom: number;
        left: number;
        right: number;
    } | null;
} {
    const viewport = getExternalTreeViewport(wrapper, treeRoot);

    if (!viewport || viewport.bottom - viewport.top < 8) {
        return { above: null, below: null, viewport };
    }

    let above: { id: string; bottom: number } | null = null;
    let below: { id: string; top: number } | null = null;

    const considerGuild = (guildId: string) => {
        if (getGuildMentionCount(guildId) <= 0) return;

        const target = resolveMentionTargetEl(treeRoot, guildId);
        if (!target) return;

        const rect = target.getBoundingClientRect();

        if (rect.bottom <= viewport.top) {
            if (!above || rect.bottom > above.bottom) {
                above = { id: guildId, bottom: rect.bottom };
            }
            return;
        }

        if (rect.top >= viewport.bottom) {
            if (!below || rect.top < below.top) {
                below = { id: guildId, top: rect.top };
            }
        }
    };

    const walk = (ids: string[]) => {
        for (const id of ids) {
            const node = tree.nodes[id];
            if (!node) continue;

            if (node.type === "guild") {
                considerGuild(node.id);
            } else {
                walk(node.children);
            }
        }
    };

    try {
        walk(tree.root);
    } catch {
        return { above: null, below: null, viewport };
    }

    return {
        above: (above as { id: string } | null)?.id ?? null,
        below: (below as { id: string } | null)?.id ?? null,
        viewport,
    };
}

/**
 * A single module-level animation is retained, but it only ever changes the
 * chosen scroll container's scrollTop. It never invokes focus(), scrollIntoView
 * or Discord navigation.
 */
let scrollAnimFrame: number | null = null;

function cancelScrollAnimation() {
    if (scrollAnimFrame !== null) {
        cancelAnimationFrame(scrollAnimFrame);
        scrollAnimFrame = null;
    }
}

function animateScrollTop(
    scroller: HTMLElement,
    targetTop: number,
    durationMs = 650,
) {
    cancelScrollAnimation();

    const startTop = scroller.scrollTop;
    const maxTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const destination = Math.max(0, Math.min(maxTop, targetTop));
    const delta = destination - startTop;

    if (Math.abs(delta) < 1) return;

    const startTime = performance.now();

    const frame = (now: number) => {
        const t = Math.min(1, (now - startTime) / durationMs);

        scroller.scrollTop = startTop + delta * easeInOutCubic(t);

        if (t < 1) {
            scrollAnimFrame = requestAnimationFrame(frame);
        } else {
            scrollAnimFrame = null;
        }
    };

    scrollAnimFrame = requestAnimationFrame(frame);
}

/**
 * Scroll whichever element actually owns the server-list scroll.
 *
 * Importantly, this does not call NavigationRouter. The New bar is a scroll
 * affordance, not a navigation affordance. Navigating to a guild from here
 * would make Discord's own sidebar selection/focus logic compete with our
 * custom scroll and is the source of the feedback-loop class of bugs.
 */
function scrollToGuildInTree(
    guildId: string,
    treeRoot: HTMLElement,
) {
    expandPathToGuild(guildId);

    const attempt = (attemptsLeft: number) => {
        const scroller = findTreeScrollContainer(treeRoot);

        let target = treeRoot.querySelector(
            `[data-server-tree-guild-id="${guildId}"]`,
        ) as HTMLElement | null;

        if (!target) {
            for (const folderId of getFolderPathToGuild(guildId).reverse()) {
                const folderEl = treeRoot.querySelector(
                    `[data-server-tree-folder-id="${folderId}"]`,
                ) as HTMLElement | null;

                if (!folderEl) continue;

                target =
                    folderEl.querySelector(
                        ":scope > .server-tree-folder-row",
                    ) as HTMLElement | null;

                if (target) break;
            }
        }

        if (!target) {
            if (attemptsLeft > 0) {
                requestAnimationFrame(() => attempt(attemptsLeft - 1));
            }
            return;
        }

        const scrollerRect = scroller.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();

        const targetTop =
            targetRect.top -
            scrollerRect.top +
            scroller.scrollTop -
            (scroller.clientHeight - targetRect.height) / 2;

        animateScrollTop(scroller, targetTop);
    };

    requestAnimationFrame(() => {
        requestAnimationFrame(() => attempt(6));
    });
}

/**
 * Discord's virtualized guild list scrolls the selected row into view on
 * every selection change. Because hideNativeGuildNode renders every native
 * row at zero height, that math collapses and the shared scroll container
 * jumps to the top — dragging our whole tree with it.
 *
 * Snapshot every scrollable ancestor's scrollTop before navigating and
 * restore it once Discord's auto-scroll has landed.
 */
function snapshotTreeScrollPositions(): { element: HTMLElement; top: number }[] {
    const tree = document.querySelector<HTMLElement>(".server-tree");
    if (!tree) return [];

    const positions: { element: HTMLElement; top: number }[] = [];
    let node: HTMLElement | null = tree;

    while (node && node !== document.body) {
        if (node.scrollHeight > node.clientHeight + 1) {
            positions.push({ element: node, top: node.scrollTop });
        }
        node = node.parentElement;
    }

    return positions;
}

function restoreTreeScrollPositions(
    positions: { element: HTMLElement; top: number }[],
) {
    for (const { element, top } of positions) {
        if (element.isConnected && Math.abs(element.scrollTop - top) > 1) {
            element.scrollTop = top;
        }
    }
}

function navigatePreservingTreeScroll(path: string) {
    const positions = snapshotTreeScrollPositions();
    const guards: { element: HTMLElement; listener: () => void }[] = [];

    // Revert any scroll Discord applies while its scroll-into-view logic runs.
    // Scroll events are dispatched before the frame paints, so resetting
    // scrollTop here means the wrong position is never rendered.
    for (const { element, top } of positions) {
        const listener = () => {
            if (Math.abs(element.scrollTop - top) > 1) {
                element.scrollTop = top;
            }
        };
        element.addEventListener("scroll", listener, { passive: true });
        guards.push({ element, listener });
    }

    NavigationRouter.transitionTo(path);

    setTimeout(() => {
        for (const { element, listener } of guards) {
            element.removeEventListener("scroll", listener);
        }
        restoreTreeScrollPositions(positions);
    }, 150);
}

export {
    findTreeScrollContainer,
    findOffscreenMentionGuilds,
    scrollToGuildInTree,
    navigatePreservingTreeScroll,
    cancelScrollAnimation,
};
