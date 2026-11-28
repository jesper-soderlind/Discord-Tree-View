import { addServerListElement, removeServerListElement, ServerListRenderPosition } from "@api/ServerList";
import definePlugin from "@utils/types";
import { GuildStore, NavigationRouter, React } from "@webpack/common";

import { renderServerTree } from "./tree/ServerTree";
import { invokeDiscordProp } from "./discordDom";
import {
    clearDragState,
    onWindowBlurAbortDrag,
} from "./drag";
import {
    cleanupDmRail,
    startDmRailSync,
    stopDmRailSync,
} from "./dmrail";
import { loadExpandedFolders } from "./expand";
import { checkPatchHealth, isDebugEnabled } from "./patchcheck";
import { serverTreePatches } from "./patches";
import { settings } from "./settings";
import { loadTree, tree } from "./state";
import {
    applySidebarWidths,
    captureDiscordChannelWidth,
    loadWidths,
    startFocusGuards,
    stopFocusGuards,
} from "./widths";

/*
 * ---------------------------------------------------------------------------
 * Plugin
 * ---------------------------------------------------------------------------
 */

export default definePlugin({
    name: "Server Tree View",

    settings,

    description:
        "Replaces Discord's flat server list with an arbitrarily nested tree with drag-and-drop.",

    authors: [
        {
            name: "O_Circles",
            id: 153710276938694657n,
        },
    ],

    dependencies: ["ServerListAPI"],

    start() {
        // Must run before applySidebarWidths() overwrites Discord's vars.
        captureDiscordChannelWidth();
        void loadWidths();
        applySidebarWidths();
        startFocusGuards();

        addServerListElement(
            ServerListRenderPosition.In,
            renderServerTree,
        );

        // Safety net: any dragend/drop that escapes our React handlers
        // (e.g. dropped on the resize handles or Discord UI) still clears
        // the drag state so rows can't get stuck in the dragging style.
        document.addEventListener("dragend", clearDragState);
        document.addEventListener("drop", clearDragState);
        window.addEventListener("blur", onWindowBlurAbortDrag);
        startDmRailSync();

        void (async () => {
            try {
                await loadExpandedFolders();
            } catch (e) {
                console.error("[ServerTree] failed to load expanded state", e);
            }
            try {
                await loadTree();
                if (isDebugEnabled()) {
                    console.log(
                        "[ServerTree] tree loaded, root items:",
                        tree.root.length,
                        "| guilds in store:",
                        Object.keys(GuildStore.getGuilds()).length,
                    );
                }
            } catch (e) {
                console.error("[ServerTree] failed to load tree", e);
            }
        })();

        // Patch health check — exposed but never run automatically.
        // The patcher already warns on match failure; this is a manual
        // rediscovery tool (see PATCHMAP.txt).
        (window as any).serverTreePatchCheck = checkPatchHealth;
    },

    stop() {
        removeServerListElement(
            ServerListRenderPosition.In,
            renderServerTree,
        );

        stopFocusGuards();

        document.removeEventListener("dragend", clearDragState);
        document.removeEventListener("drop", clearDragState);
        window.removeEventListener("blur", onWindowBlurAbortDrag);
        stopDmRailSync();
        cleanupDmRail();

        document.body.style.removeProperty("--server-tree-width");
        document.body.style.removeProperty("--server-tree-sidebar-width");
        document.body.style.removeProperty("--custom-guild-list-width");
        document.body.style.removeProperty("--custom-guild-sidebar-width");
        document.body.style.removeProperty("--custom-app-sidebar-target-width");
        document.body.style.removeProperty("--server-tree-overlay-z");
    },

    /*
     * Hide Discord's native guild/folder nodes; the ServerListAPI element
     * above replaces them visually. This has nothing to do with our tree state.
     */
    patches: serverTreePatches,

    hideNativeGuildNode(
        node: any,
        originalComponent: () => React.ReactNode,
    ) {
        if (node?.type === "guild" || node?.type === "folder") {
            return (
                <div style={{ display: "none" }}>
                    {originalComponent()}
                </div>
            );
        }
        return originalComponent();
    },

    /*
     * The nB patch renders our wide home row and keeps Discord's
     * original button tree inside .server-tree-home-ghost. Activating
     * the row invokes the ghost's real React onClick prop — Discord's
     * own navigation handler plus the 15-click easter egg — falling
     * back to a direct route transition if no handler is found.
     */
    activateServerTreeHome(
        row: HTMLElement,
        path: string,
        clientX = 0,
        clientY = 0,
        nativeEvent?: any,
    ) {
        const ghost = row.querySelector(".server-tree-home-ghost");
        // The logo svg sits deepest inside Discord's button — walking
        // up from it finds the element carrying the real onClick prop.
        const target =
            ghost?.querySelector("svg") ??
            ghost?.querySelector("a") ??
            ghost?.firstElementChild ??
            null;
        const handled = invokeDiscordProp(target, "onClick", {
            clientX,
            clientY,
            button: 0,
            type: "click",
            nativeEvent,
        });
        if (!handled && path) {
            NavigationRouter.transitionTo(path);
        }
    },
});
