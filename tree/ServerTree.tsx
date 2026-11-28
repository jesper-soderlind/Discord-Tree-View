import "../style.css";

import { GuildStore, React, useStateFromStores } from "@webpack/common";

import { DragStore, dragState } from "../drag";
import { settings } from "../settings";
import {
    addFolder,
    reconcileGuildNodes,
    tree,
    TreeStore,
    treeVersion,
} from "../state";
import {
    ServerTreeOuterResizeHandle,
    ServerTreeResizeHandle,
} from "../widths";
import { RailCloneButton } from "./RailCloneButton";
import { queueFolderRename } from "./TreeFolder";
import { TreeNode } from "./TreeNode";
import { UnreadMentionsBars } from "./UnreadMentionsBars";

function ServerTree() {
    const scrollerRef = React.useRef<HTMLDivElement>(null);
    const wrapperRef = React.useRef<HTMLDivElement>(null);

    // Subscribe for re-renders only — never mutate inside the selector.
    useStateFromStores([GuildStore, TreeStore], () => treeVersion);
    useStateFromStores([DragStore], () => dragState.draggingId);
    const { showTreeLines } = settings.use(["showTreeLines"]);

    // Reconcile guild membership as a side effect of store changes, not during render.
    React.useEffect(() => {
        const onGuildsChanged = () => {
            if (reconcileGuildNodes()) {
                TreeStore.emitChange();
            }
        };
        const guildStore = GuildStore as any;
        if (typeof guildStore.addChangeListener === "function") {
            guildStore.addChangeListener(onGuildsChanged);
        } else if (typeof guildStore.addReactChangeListener === "function") {
            guildStore.addReactChangeListener(onGuildsChanged);
        }
        // Run once on mount in case guilds arrived before the tree finished loading
        onGuildsChanged();
        return () => {
            if (typeof guildStore.removeChangeListener === "function") {
                guildStore.removeChangeListener(onGuildsChanged);
            } else if (typeof guildStore.removeReactChangeListener === "function") {
                guildStore.removeReactChangeListener(onGuildsChanged);
            }
        };
    }, []);

    return (
        <div className="server-tree-wrapper" ref={wrapperRef}>
            <div
                className={
                    showTreeLines
                        ? "server-tree"
                        : "server-tree server-tree-no-lines"
                }
                ref={scrollerRef}
            >
                <div className="server-tree-toolbar">
                    <button
                        className="server-tree-add-folder"
                        onClick={() => {
                            const id = addFolder(null);
                            if (id) queueFolderRename(id);
                        }}
                    >
                        <span>+</span>
                        <span>New Folder</span>
                    </button>
                </div>

                <div className="server-tree-root">
                    {tree.root.map(id => (
                        <TreeNode key={id} id={id} depth={0} />
                    ))}
                </div>

                <div className="server-tree-rail-clones">
                    <RailCloneButton
                        itemId="guildsnav___create-join-button"
                        label="Add a Server"
                    />
                    <RailCloneButton
                        itemId="guildsnav___guild-discover-button"
                        label="Discover"
                    />
                </div>
            </div>

            <UnreadMentionsBars
                scrollerRef={scrollerRef}
                wrapperRef={wrapperRef}
            />
        </div>
    );
}

function ServerTreeContainer() {
    return (
        <>
            <ServerTree />
            <ServerTreeResizeHandle />
            <ServerTreeOuterResizeHandle />
        </>
    );
}

function renderServerTree() {
    return <ServerTreeContainer />;
}

export { renderServerTree };
