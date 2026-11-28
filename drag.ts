import { React, useStateFromStores } from "@webpack/common";

import { getTreeScroller } from "./discordDom";
import { isDescendantOf, moveNode, tree } from "./state";
import type { DragState, DropPosition } from "./types";

/*
 * ---------------------------------------------------------------------------
 * Drag state (module-level so all components share it)
 * ---------------------------------------------------------------------------
 */

let dragState: DragState = {
    draggingId: null,
    dropTargetId: null,
    dropPosition: null,
};

/*
 * Pointer-based drag state. HTML5 drag events hit-test against the lagged
 * drag image during fast movement, which made the drop indicator stick on
 * stale rows. Pointer events fire every frame with true cursor coords, so
 * we drive the whole drag ourselves (like dnd-kit / DevExtreme do).
 */
interface PendingDrag {
    id: string;
    pointerId: number;
    startX: number;
    startY: number;
    active: boolean;
}

let pendingDrag: PendingDrag | null = null;
let suppressClickUntil = 0;
let lastPointerX = 0;
let lastPointerY = 0;
let pointerOverTree = false;
let pointerOverRow = false;
let dragTrackRaf = 0;
let autoScrollSpeed = 0;
const DragStore = {
    _listeners: new Set<() => void>(),

    addReactChangeListener(listener: () => void) {
        this._listeners.add(listener);
    },

    removeReactChangeListener(listener: () => void) {
        this._listeners.delete(listener);
    },

    emitChange() {
        this._listeners.forEach(listener => listener());
    },
};

function setDragState(partial: Partial<DragState>) {
    dragState = { ...dragState, ...partial };
    DragStore.emitChange();
}

function clearDragState() {
    // No-op when nothing is in flight.
    if (
        !dragState.draggingId &&
        !dragState.dropTargetId &&
        !dragState.dropPosition
    ) {
        return;
    }
    dragState = {
        draggingId: null,
        dropTargetId: null,
        dropPosition: null,
    };
    clearDropIndicatorDom();
    DragStore.emitChange();
}

/*
 * ---------------------------------------------------------------------------
 * Drag & drop
 * ---------------------------------------------------------------------------
 */

function useIsDragging(id: string) {
    return useStateFromStores(
        [DragStore],
        () => dragState.draggingId === id,
    );
}

/*
 * The drop indicator is applied imperatively on our own row elements —
 * React store notifications can't keep up with per-frame hit-testing
 * mid-drag (the painted class froze on stale targets). These are our
 * own DOM nodes, not Discord's, so direct class writes are fine.
 */
let indicatorRow: HTMLElement | null = null;
let indicatorClass: string | null = null;

const DROP_CLASS_FOR: Record<DropPosition, string> = {
    before: "server-tree-drop-before",
    after: "server-tree-drop-after",
    inside: "server-tree-drop-inside",
};

function clearDropIndicatorDom() {
    if (indicatorRow) {
        indicatorRow.classList.remove(
            "server-tree-drop-before",
            "server-tree-drop-after",
            "server-tree-drop-inside",
        );
        indicatorRow = null;
        indicatorClass = null;
    }
}

function applyDropIndicator(
    rowEl: HTMLElement | null,
    position: DropPosition | null,
) {
    const cls = position ? DROP_CLASS_FOR[position] : null;
    if (indicatorRow === rowEl && indicatorClass === cls) {
        // A React re-render resets className — re-assert if it was wiped.
        if (!cls || rowEl!.classList.contains(cls)) return;
    }
    clearDropIndicatorDom();
    if (rowEl && cls) {
        rowEl.classList.add(cls);
        indicatorRow = rowEl;
        indicatorClass = cls;
    }
}

/* dropTargetId/dropPosition are read imperatively at drop time, so they
 * don't need store notifications — mutating avoids a re-render storm. */
function setDropTarget(id: string | null, position: DropPosition | null) {
    dragState.dropTargetId = id;
    dragState.dropPosition = position;
}

function computeDropPositionAt(
    rowEl: HTMLElement,
    clientY: number,
    isFolder: boolean,
): DropPosition {
    const rect = rowEl.getBoundingClientRect();
    const ratio = (clientY - rect.top) / rect.height;

    if (isFolder) {
        // Top 25% = before, bottom 25% = after, middle = inside
        if (ratio < 0.25) return "before";
        if (ratio > 0.75) return "after";
        return "inside";
    }

    // Guilds only accept before / after
    return ratio < 0.5 ? "before" : "after";
}
function updateDropTargetAt(x: number, y: number) {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    pointerOverTree = !!el?.closest?.(".server-tree");

    const rowEl = el?.closest?.(
        "[data-server-tree-guild-id], [data-server-tree-folder-id]",
    ) as HTMLElement | null;
    pointerOverRow = !!rowEl;

    const draggingId = dragState.draggingId;
    if (!draggingId) return;

    const isFolder = !!rowEl?.hasAttribute("data-server-tree-folder-id");
    let id = rowEl
        ? isFolder
            ? rowEl.getAttribute("data-server-tree-folder-id")
            : rowEl.getAttribute("data-server-tree-guild-id")
        : null;
    // For folders the data attribute sits on the .server-tree-folder
    // wrapper — the indicator class must land on the inner row element
    // for the .server-tree-row.server-tree-drop-* CSS to match.
    let indicatorEl: HTMLElement | null = isFolder
        ? ((rowEl?.querySelector(".server-tree-folder-row") as HTMLElement | null) ?? rowEl)
        : rowEl;
    let bgFolderDrop = false;

    // Empty space inside a folder's container (padding, gaps between
    // children) resolves no row — treat it as dropping into that folder
    // rather than falling through to the root-append path.
    if (!id && pointerOverTree) {
        const wrap = el?.closest?.(".server-tree-folder") as HTMLElement | null;
        const folderId = wrap?.getAttribute("data-server-tree-folder-id");
        if (folderId) {
            id = folderId;
            indicatorEl = wrap!.querySelector(
                ".server-tree-folder-row",
            ) as HTMLElement | null;
            bgFolderDrop = true;
        }
    }

    const clear = () => {
        if (dragState.dropTargetId !== null || dragState.dropPosition !== null) {
            setDropTarget(null, null);
        }
        applyDropIndicator(null, null);
    };

    if (!id || id === draggingId) {
        clear();
        return;
    }

    // Cannot drop a folder into itself or any of its descendants.
    if (
        tree.nodes[draggingId]?.type === "folder" &&
        isDescendantOf(id, draggingId)
    ) {
        clear();
        return;
    }

    const position = bgFolderDrop
        ? "inside"
        : computeDropPositionAt(rowEl!, y, isFolder);
    setDropTarget(id, position);
    applyDropIndicator(indicatorEl, position);
}

/*
 * Edge autoscroll — while the pointer is near the top/bottom of the
 * scroller, keep scrolling on a rAF loop and recompute the drop target
 * each frame so the indicator follows rows moving under a stationary
 * cursor.
 */
const AUTOSCROLL_EDGE = 48;
const AUTOSCROLL_MAX_SPEED = 16;

function updateAutoScroll(clientY: number) {
    const scroller = getTreeScroller();
    if (!scroller) {
        autoScrollSpeed = 0;
        return;
    }
    const rect = scroller.getBoundingClientRect();
    let speed = 0;
    if (clientY < rect.top + AUTOSCROLL_EDGE) {
        speed =
            -AUTOSCROLL_MAX_SPEED *
            (1 - Math.max(0, clientY - rect.top) / AUTOSCROLL_EDGE);
    } else if (clientY > rect.bottom - AUTOSCROLL_EDGE) {
        speed =
            AUTOSCROLL_MAX_SPEED *
            (1 - Math.max(0, rect.bottom - clientY) / AUTOSCROLL_EDGE);
    }
    autoScrollSpeed = speed;
}

/*
 * Per-frame drag tracking — hit detection and autoscroll run every frame
 * for the whole drag, independent of pointermove frequency. Scroll first
 * so rows that moved under a stationary cursor are hit-tested correctly.
 */
function dragTrackTick() {
    dragTrackRaf = 0;
    const drag = pendingDrag;
    if (!drag?.active) return;

    if (autoScrollSpeed !== 0) {
        const scroller = getTreeScroller();
        if (scroller) scroller.scrollTop += autoScrollSpeed;
    }
    updateDropTargetAt(lastPointerX, lastPointerY);
    dragTrackRaf = requestAnimationFrame(dragTrackTick);
}

function stopDragTracking() {
    autoScrollSpeed = 0;
    if (dragTrackRaf) {
        cancelAnimationFrame(dragTrackRaf);
        dragTrackRaf = 0;
    }
}

const DRAG_THRESHOLD = 6;

function onPotentialDragMove(event: PointerEvent) {
    const drag = pendingDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (!(event.buttons & 1)) {
        // Button released without a pointerup reaching us — abort.
        finishPotentialDrag(false);
        return;
    }

    lastPointerX = event.clientX;
    lastPointerY = event.clientY;

    if (!drag.active) {
        const dist = Math.hypot(
            event.clientX - drag.startX,
            event.clientY - drag.startY,
        );
        if (dist < DRAG_THRESHOLD) return;
        drag.active = true;
        setDragState({ draggingId: drag.id });
        document.body.classList.add("server-tree-pdragging");
        if (!dragTrackRaf) dragTrackRaf = requestAnimationFrame(dragTrackTick);
    }

    // Prevent text selection / native image drag once we're dragging.
    event.preventDefault();
    updateAutoScroll(event.clientY);
}

function finishPotentialDrag(commit: boolean, x = 0, y = 0) {
    const drag = pendingDrag;
    if (!drag) return;
    window.removeEventListener("pointermove", onPotentialDragMove, true);
    window.removeEventListener("pointerup", onPotentialDragEnd, true);
    window.removeEventListener("pointercancel", onPotentialDragCancel, true);
    pendingDrag = null;
    stopDragTracking();
    document.body.classList.remove("server-tree-pdragging");

    if (drag.active) {
        // Swallow the click the browser fires right after pointerup.
        suppressClickUntil = Date.now() + 400;
    }

    if (drag.active && commit) {
        // Re-hit-test at the release point — a fast exit could leave a
        // stale target from the last pointermove.
        updateDropTargetAt(x, y);
        const { dropTargetId, dropPosition } = dragState;
        if (dropTargetId && dropTargetId !== drag.id) {
            moveNode(drag.id, dropTargetId, dropPosition ?? "before");
        } else if (
            !dropTargetId &&
            pointerOverTree &&
            !pointerOverRow
        ) {
            // Dropped on tree background — append to root, matching the
            // old HTML5 root-drop behavior.
            moveNode(drag.id, null, "after");
        }
    }
    clearDragState();
}

function onPotentialDragEnd(event: PointerEvent) {
    if (pendingDrag?.pointerId === event.pointerId) {
        finishPotentialDrag(true, event.clientX, event.clientY);
    }
}

function onPotentialDragCancel(event: PointerEvent) {
    if (pendingDrag?.pointerId === event.pointerId) {
        finishPotentialDrag(false);
    }
}

/* Releasing outside the window can swallow pointerup — abort on blur. */
function onWindowBlurAbortDrag() {
    if (pendingDrag) finishPotentialDrag(false);
}

function makeDragHandlers(id: string, enabled = true) {
    return {
        onPointerDown: (event: React.PointerEvent) => {
            if (!enabled || event.button !== 0 || pendingDrag) return;
            pendingDrag = {
                id,
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                active: false,
            };
            // Capture phase — Discord may stopPropagation pointer events
            // before they reach a bubble-phase window listener.
            window.addEventListener("pointermove", onPotentialDragMove, true);
            window.addEventListener("pointerup", onPotentialDragEnd, true);
            window.addEventListener("pointercancel", onPotentialDragCancel, true);
        },
        onClickCapture: (event: React.MouseEvent) => {
            if (Date.now() < suppressClickUntil) {
                event.stopPropagation();
                event.preventDefault();
            }
        },
    };
}

export {
    dragState,
    DragStore,
    useIsDragging,
    makeDragHandlers,
    clearDragState,
    onWindowBlurAbortDrag,
};
