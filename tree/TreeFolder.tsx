import {
    ContextMenuApi,
    FluxDispatcher,
    GuildChannelStore,
    Menu,
    React,
    ReadStateStore,
    UserGuildSettingsStore,
    useStateFromStores,
} from "@webpack/common";

import { makeDragHandlers, useIsDragging } from "../drag";
import { ExpandStore, isFolderExpanded, setFolderExpanded } from "../expand";
import { settings } from "../settings";
import {
    addFolder,
    removeFolder,
    renameFolder,
    TreeStore,
} from "../state";
import type { FolderNode } from "../types";
import { getFolderHasUnread, getFolderMentionCount } from "../unread";
import { childGuideX, folderPadLeft, treeMetrics } from "./metrics";
import { TreeNode } from "./TreeNode";

/*
 * Set before addFolder() emits its change — by the toolbar "+" button
 * or the context menu's "New Folder". The freshly mounted TreeFolder
 * reads it in its useState initializer to start in rename mode, then
 * clears it on mount.
 */
let pendingRenameFolderId: string | null = null;

function queueFolderRename(folderId: string) {
    pendingRenameFolderId = folderId;
}

function TreeFolder({
    node,
    depth,
}: {
    node: FolderNode;
    depth: number;
}) {
    const [editing, setEditing] = React.useState(
        node.id === pendingRenameFolderId,
    );
    const [editName, setEditName] = React.useState(node.name);
    const [folderMenuOpen, setFolderMenuOpen] = React.useState(false);
    const inputRef = React.useRef<HTMLInputElement>(null);

    React.useEffect(() => {
        if (pendingRenameFolderId === node.id) {
            pendingRenameFolderId = null;
        }
    }, [node.id]);

    /*
     * Clear the menu-open highlight on Discord's global context-menu-close
     * event — Menu's onClose prop doesn't fire for every close path
     * (action clicks, trap clicks), but this flux event always does.
     */
    React.useEffect(() => {
        const clear = () => setFolderMenuOpen(false);
        FluxDispatcher.subscribe("CONTEXT_MENU_CLOSE", clear);
        return () => FluxDispatcher.unsubscribe("CONTEXT_MENU_CLOSE", clear);
    }, []);

    const expanded = useStateFromStores([ExpandStore], () => isFolderExpanded(node.id));

    const mentionCount = useStateFromStores(
        [ReadStateStore, GuildChannelStore, TreeStore],
        () => getFolderMentionCount(node.id),
        [node.id],
    );

    const { folderUnreadInheritance, compactMode } = settings.use([
        "folderUnreadInheritance",
        "compactMode",
    ]);

    const metrics = treeMetrics(!compactMode);
    const padLeft = folderPadLeft(depth, metrics);

    const hasUnread = useStateFromStores(
        [ReadStateStore, GuildChannelStore, UserGuildSettingsStore, TreeStore],
        () => folderUnreadInheritance && getFolderHasUnread(node.id),
        [node.id, folderUnreadInheritance],
    );

    // Only show the badge on the folder when it is collapsed and has mentions inside
    const showMentionBadge = !expanded && mentionCount > 0;

    const isDragging = useIsDragging(node.id);

    React.useEffect(() => {
        if (editing) {
            inputRef.current?.focus();
            inputRef.current?.select();
        }
    }, [editing]);

    React.useEffect(() => {
        if (!editing) setEditName(node.name);
    }, [node.name, editing]);

    const finishRename = () => {
        renameFolder(node.id, editName);
        setEditing(false);
    };

    const cancelRename = () => {
        setEditName(node.name);
        setEditing(false);
    };

    const handlers = makeDragHandlers(node.id, !editing);

    /* Shared by the "+" button and the context menu's "Add Folder". */
    const createSubfolder = () => {
        const newId = addFolder(node.id);
        if (newId) {
            pendingRenameFolderId = newId;
            // Reveal the new subfolder — a collapsed parent would hide
            // the rename input.
            if (!expanded) {
                setFolderExpanded(node.id, true);
            }
        }
    };

    const openFolderMenu = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setFolderMenuOpen(true);
        ContextMenuApi.openContextMenu(e, () => (
            <Menu.Menu
                navId="server-tree-folder-menu"
                onClose={() =>
                    FluxDispatcher.dispatch({ type: "CONTEXT_MENU_CLOSE" })
                }
                aria-label="Folder options"
            >
                <Menu.MenuItem
                    id="server-tree-folder-add"
                    label="New Folder"
                    action={createSubfolder}
                />
                <Menu.MenuItem
                    id="server-tree-folder-rename"
                    label="Rename"
                    action={() => {
                        setEditName(node.name);
                        setEditing(true);
                    }}
                />
                <Menu.MenuSeparator />
                <Menu.MenuItem
                    id="server-tree-folder-delete"
                    label="Remove Folder"
                    color="danger"
                    action={() => removeFolder(node.id)}
                />
            </Menu.Menu>
        ));
    };

    const rowClass = [
        "server-tree-row",
        "server-tree-folder-row",
        isDragging && "server-tree-dragging",
        folderMenuOpen && "server-tree-menu-open",
    ]
        .filter(Boolean)
        .join(" ");

    return (
        <div className="server-tree-folder" data-server-tree-folder-id={node.id}>
            <div
                className={rowClass}
                style={
                    {
                        paddingLeft: padLeft,
                        height: metrics.folderRowHeight,
                        "--st-pad": `${padLeft}px`,
                    } as React.CSSProperties
                }
                onContextMenu={openFolderMenu}
                {...handlers}
            >
                {hasUnread && <span className="server-tree-unread-dot" />}
                {node.children.length > 0 && (
                    <button
                        className="server-tree-tree-toggle"
                        onClick={e => {
                            e.stopPropagation();
                            setFolderExpanded(node.id, !expanded);
                        }}
                        aria-label={expanded ? "Collapse folder" : "Expand folder"}
                    >
                        <span className="server-tree-chevron">
                            {expanded ? "▼" : "▶"}
                        </span>
                    </button>
                )}

                <span className="server-tree-folder-icon">
                    📁
                    {showMentionBadge && (
                        <span className="server-tree-mention-badge">
                            {mentionCount > 99 ? "99+" : mentionCount}
                        </span>
                    )}
                </span>

                {editing ? (
                    <input
                        ref={inputRef}
                        className="server-tree-folder-input"
                        value={editName}
                        onChange={e => setEditName(e.target.value)}
                        onKeyDown={e => {
                            if (e.key === "Enter") finishRename();
                            else if (e.key === "Escape") cancelRename();
                        }}
                        onBlur={finishRename}
                        onClick={e => e.stopPropagation()}
                        onDragStart={e => e.preventDefault()}
                    />
                ) : (
                    <span
                        className="server-tree-name"
                        onDoubleClick={() => {
                            setEditName(node.name);
                            setEditing(true);
                        }}
                    >
                        {node.name}
                    </span>
                )}

            </div>

            {expanded && (
                <div
                    className="server-tree-children"
                    style={
                        {
                            // Guide x for this child group: the child
                            // row's pad minus half the indent, minus the
                            // guideNudge, plus the per-mode guideOffset —
                            // lands just left of the parent's chevron.
                            // --st-folder-row-h lets the last-child trunk
                            // truncation track row height.
                            "--st-guide-x": `${
                                childGuideX(depth + 1, metrics)
                            }px`,
                            "--st-folder-row-h": `${metrics.folderRowHeight}px`,
                        } as React.CSSProperties
                    }
                >
                    {node.children.map(id => (
                        <TreeNode key={id} id={id} depth={depth + 1} />
                    ))}
                </div>
            )}
        </div>
    );
}

export { TreeFolder, queueFolderRename };
