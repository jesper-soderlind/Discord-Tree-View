import { React, ReactDOM, ReadStateStore } from "@webpack/common";

import { ExpandStore } from "../expand";
import {
    cancelScrollAnimation,
    findOffscreenMentionGuilds,
    findTreeScrollContainer,
    scrollToGuildInTree,
} from "../scroll";
import { TreeStore } from "../state";

/*
 * ---------------------------------------------------------------------------
 * Unread-mentions indicator bars
 * ---------------------------------------------------------------------------
 */

/**
 * New bars are rendered through a portal into document.body and use
 * position:fixed.
 *
 * This is intentional. Rendering them as children of ServerListRenderPosition.In
 * means they otherwise participate in Discord's server-list scrolling.
 * A fixed portal gives the indicator a genuinely static hit target while the
 * underlying rows move underneath it.
 */

function UnreadMentionsBars({
    scrollerRef,
    wrapperRef,
}: {
    scrollerRef: React.RefObject<HTMLDivElement | null>;
    wrapperRef: React.RefObject<HTMLDivElement | null>;
}) {
    const [aboveId, setAboveId] = React.useState<string | null>(null);
    const [belowId, setBelowId] = React.useState<string | null>(null);
    const [viewport, setViewport] = React.useState<{
        top: number;
        bottom: number;
        left: number;
        right: number;
    } | null>(null);

    const frameRef = React.useRef<number | null>(null);
    const aboveRef = React.useRef<string | null>(null);
    const belowRef = React.useRef<string | null>(null);

    const recompute = React.useCallback(() => {
        frameRef.current = null;

        const treeRoot = scrollerRef.current;
        const wrapper = wrapperRef.current;

        if (!treeRoot || !wrapper) return;

        const result = findOffscreenMentionGuilds(treeRoot, wrapper);

        if (result.above !== aboveRef.current) {
            aboveRef.current = result.above;
            setAboveId(result.above);
        }

        if (result.below !== belowRef.current) {
            belowRef.current = result.below;
            setBelowId(result.below);
        }

        setViewport(previous => {
            const next = result.viewport;

            if (
                previous?.top === next?.top &&
                previous?.bottom === next?.bottom &&
                previous?.left === next?.left &&
                previous?.right === next?.right
            ) {
                return previous;
            }

            return next;
        });
    }, [scrollerRef, wrapperRef]);

    const schedule = React.useCallback(() => {
        if (frameRef.current !== null) return;
        frameRef.current = requestAnimationFrame(recompute);
    }, [recompute]);

    const jumpTo = React.useCallback(
        (guildId: string) => {
            const treeRoot = scrollerRef.current;
            if (!treeRoot) return;

            scrollToGuildInTree(guildId, treeRoot);
        },
        [scrollerRef],
    );

    /*
     * The bars use z-index: var(--server-tree-overlay-z) — one below
     * Discord's layerContainer tier so popouts/modals paint over them.
     * Discord hardcodes that z-index (no CSS var exposes it), so we read
     * the computed value and derive ours — survives Discord renumbering
     * their layers. layerContainer mounts with the app shell, but retry
     * on rAF in case it appears late; 1001 is the fallback.
     */
    React.useEffect(() => {
        let raf = 0;
        let tries = 0;
        const sync = () => {
            let max = 0;
            document
                .querySelectorAll('[class*="layerContainer_"]')
                .forEach(el => {
                    const z = parseInt(getComputedStyle(el).zIndex, 10);
                    if (!Number.isNaN(z)) max = Math.max(max, z);
                });
            if (max > 0) {
                document.body.style.setProperty(
                    "--server-tree-overlay-z",
                    `${max - 1}px`,
                );
                return true;
            }
            return false;
        };
        const attempt = () => {
            if (!sync() && ++tries < 600) {
                raf = requestAnimationFrame(attempt);
            }
        };
        attempt();
        return () => cancelAnimationFrame(raf);
    }, []);

    React.useEffect(() => {
        const treeRoot = scrollerRef.current;
        const wrapper = wrapperRef.current;

        if (!treeRoot || !wrapper) return;

        const onScroll = () => schedule();
        const onResize = () => schedule();

        const scroller = findTreeScrollContainer(treeRoot);
        scroller.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("resize", onResize, { passive: true });

        const resizeObserver = new ResizeObserver(schedule);
        resizeObserver.observe(wrapper);
        resizeObserver.observe(treeRoot);

        // The ancestor viewport can change size without changing the tree.
        let ancestor: HTMLElement | null = wrapper.parentElement;
        while (ancestor) {
            resizeObserver.observe(ancestor);

            if (ancestor === document.body) break;
            ancestor = ancestor.parentElement;
        }

        const mutationObserver = new MutationObserver(schedule);
        mutationObserver.observe(treeRoot, {
            childList: true,
            subtree: true,
        });

        const onTreeChanged = () => schedule();
        TreeStore.addReactChangeListener(onTreeChanged);
        ExpandStore.addReactChangeListener(onTreeChanged);

        const readStore = ReadStateStore as any;
        const subscribe =
            typeof readStore.addChangeListener === "function"
                ? readStore.addChangeListener
                : readStore.addReactChangeListener;
        const unsubscribe =
            typeof readStore.removeChangeListener === "function"
                ? readStore.removeChangeListener
                : readStore.removeReactChangeListener;

        if (typeof subscribe === "function") {
            subscribe.call(readStore, onTreeChanged);
        }

        schedule();

        return () => {
            scroller.removeEventListener("scroll", onScroll);
            window.removeEventListener("resize", onResize);
            resizeObserver.disconnect();
            mutationObserver.disconnect();

            TreeStore.removeReactChangeListener(onTreeChanged);
            ExpandStore.removeReactChangeListener(onTreeChanged);

            if (typeof unsubscribe === "function") {
                unsubscribe.call(readStore, onTreeChanged);
            }

            if (frameRef.current !== null) {
                cancelAnimationFrame(frameRef.current);
                frameRef.current = null;
            }

            cancelScrollAnimation();
        };
    }, [recompute, schedule, scrollerRef, wrapperRef]);

    if (!viewport || (!aboveId && !belowId)) {
        return null;
    }

    const barStyle: React.CSSProperties = {
        left: viewport.left + 8,
        width: Math.max(0, viewport.right - viewport.left - 16),
    };

    const content = (
        <>
            {aboveId && (
                <button
                    type="button"
                    className="server-tree-unread-bar server-tree-unread-bar-top"
                    style={{
                        ...barStyle,
                        top: viewport.top + 6,
                    }}
                    onMouseDown={event => event.preventDefault()}
                    onClick={event => {
                        event.preventDefault();
                        event.stopPropagation();
                        jumpTo(aboveId);
                    }}
                    aria-label="Scroll to new server notification above"
                >
                    New
                </button>
            )}

            {belowId && (
                <button
                    type="button"
                    className="server-tree-unread-bar server-tree-unread-bar-bottom"
                    style={{
                        ...barStyle,
                        top: viewport.bottom - 30,
                    }}
                    onMouseDown={event => event.preventDefault()}
                    onClick={event => {
                        event.preventDefault();
                        event.stopPropagation();
                        jumpTo(belowId);
                    }}
                    aria-label="Scroll to new server notification below"
                >
                    New
                </button>
            )}
        </>
    );

    return ReactDOM.createPortal(content, document.body);
}

export { UnreadMentionsBars };
