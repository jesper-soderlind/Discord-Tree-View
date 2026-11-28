import * as DataStore from "@api/DataStore";
import { GuildStore, SortedGuildStore } from "@webpack/common";

import type {
    DropPosition,
    FolderNode,
    NativeGuildFolder,
    TreeState,
} from "./types";

/*
 * ---------------------------------------------------------------------------
 * Tree persistence
 * ---------------------------------------------------------------------------
 *
 * The tree is completely owned by this plugin.
 *
 * Discord's native folder structure is consulted exactly once, on first run.
 * After that, Discord folder changes and plugin tree changes are independent.
 */

const TREE_STORAGE_KEY = "ServerTreeList.tree.v2";

let tree: TreeState = { root: [], nodes: {} };
let treeInitialized = false;

const TreeStore = {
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

let treeVersion = 0;

function notifyTreeChanged() {
    // Never persist (or even render) mutations that happen before the tree
    // has finished loading — they'd overwrite real stored data with an
    // empty/partial tree.
    if (!treeInitialized) return;

    treeVersion++;
    TreeStore.emitChange();
    void DataStore.set(TREE_STORAGE_KEY, tree);
}

function createFolderId() {
    return `folder-${crypto.randomUUID()}`;
}

/*
 * ---------------------------------------------------------------------------
 * First-run native Discord folder import
 * ---------------------------------------------------------------------------
 */

function importNativeFolders(): TreeState {
    const result: TreeState = {
        root: [],
        nodes: {},
    };

    const guilds = GuildStore.getGuilds();
    const nativeFolders = SortedGuildStore.getGuildFolders() as NativeGuildFolder[];
    const guildsInsideNativeFolders = new Set<string>();

    for (const nativeFolder of nativeFolders) {
        // Discord returns a pseudo-folder for ungrouped servers. It has no
        // folderId, and its guilds belong at the root of our tree.
        if (nativeFolder.folderId == null) continue;

        const guildIds = Array.isArray(nativeFolder.guildIds) ? nativeFolder.guildIds : [];
        if (guildIds.length === 0) continue;

        const folderId = createFolderId();
        const children: string[] = [];

        for (const guildId of guildIds) {
            if (!guilds[guildId]) continue;
            guildsInsideNativeFolders.add(guildId);
            result.nodes[guildId] = { type: "guild", id: guildId };
            children.push(guildId);
        }

        if (children.length === 0) continue;

        const folderName = nativeFolder.name ?? nativeFolder.folderName;

        result.nodes[folderId] = {
            type: "folder",
            id: folderId,
            name:
                typeof folderName === "string" && folderName.trim().length > 0
                    ? folderName
                    : "Folder",
            children,
        };

        result.root.push(folderId);
    }

    for (const guild of Object.values(guilds)) {
        if (guildsInsideNativeFolders.has(guild.id)) continue;
        result.nodes[guild.id] = { type: "guild", id: guild.id };
        result.root.push(guild.id);
    }

    return result;
}

function sleep(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// Guild/user data only exists after login completes, which can be well
// after the plugin starts (login screen, 2FA, etc). Wait until Discord's
// guild store actually populates rather than importing an empty tree.
async function waitForGuildData() {
    while (Object.keys(GuildStore.getGuilds()).length === 0) {
        await sleep(250);
    }

    // Guilds can arrive a beat before folder/user-settings data, which
    // importNativeFolders depends on. Give getGuildFolders() a short
    // window to populate too (it returns at least Discord's pseudo-folder
    // once loaded, so an empty array means "not ready").
    const folderDeadline = Date.now() + 2000;
    while (
        (SortedGuildStore.getGuildFolders() as unknown[]).length === 0 &&
        Date.now() < folderDeadline
    ) {
        await sleep(250);
    }
}

async function loadTree() {
    const storedPromise = DataStore.get<TreeState>(TREE_STORAGE_KEY);

    await waitForGuildData();
    const stored = await storedPromise;

    // An empty stored tree is only trustworthy if Discord genuinely has no
    // guilds yet — otherwise it was probably saved before guild data loaded
    // (e.g. during login/2FA) and we should re-import instead.
    const storedIsEmpty =
        stored &&
        Array.isArray(stored.root) &&
        stored.root.length === 0 &&
        stored.nodes &&
        Object.keys(stored.nodes).length === 0;

    if (
        stored &&
        !storedIsEmpty &&
        Array.isArray(stored.root) &&
        stored.nodes &&
        typeof stored.nodes === "object"
    ) {
        tree = stored;
        treeInitialized = true;
        reconcileGuildNodes();
        // emitChange alone doesn't re-render subscribers — the
        // useStateFromStores selector reads treeVersion, so it must change.
        treeVersion++;
        TreeStore.emitChange();
        return;
    }

    tree = importNativeFolders();
    treeInitialized = true;
    await DataStore.set(TREE_STORAGE_KEY, tree);
    treeVersion++;
    TreeStore.emitChange();
}

/*
 * Reset the stored tree and re-import Discord's native folders — the
 * "factory reset" for desynced/lost-node states. Used by the settings
 * reset button (resetFolders.tsx).
 */
async function resetTree() {
    if (!treeInitialized) return;

    await DataStore.del(TREE_STORAGE_KEY);
    tree = importNativeFolders();
    await DataStore.set(TREE_STORAGE_KEY, tree);
    treeVersion++;
    TreeStore.emitChange();
}

/*
 * ---------------------------------------------------------------------------
 * Guild reconciliation
 * ---------------------------------------------------------------------------
 */

function getGuildNodeIds() {
    const result = new Set<string>();
    for (const node of Object.values(tree.nodes)) {
        if (node.type === "guild") result.add(node.id);
    }
    return result;
}

function removeGuildFromAllParents(guildId: string) {
    tree.root = tree.root.filter(id => id !== guildId);
    for (const node of Object.values(tree.nodes)) {
        if (node.type !== "folder") continue;
        node.children = node.children.filter(id => id !== guildId);
    }
}

function reconcileGuildNodes(): boolean {
    if (!treeInitialized) return false;

    const guilds = GuildStore.getGuilds();

    // An empty guild store almost always means Discord hasn't finished
    // populating yet (e.g. still on the login screen) — reconciling against
    // it would delete every guild node in the tree.
    if (Object.keys(guilds).length === 0) return false;

    const actualGuildIds = new Set(Object.keys(guilds));
    let changed = false;

    for (const [nodeId, node] of Object.entries(tree.nodes)) {
        if (node.type === "guild" && !actualGuildIds.has(node.id)) {
            removeGuildFromAllParents(node.id);
            delete tree.nodes[nodeId];
            changed = true;
        }
    }

    const existingGuildIds = getGuildNodeIds();

    for (const guild of Object.values(guilds)) {
        if (existingGuildIds.has(guild.id)) continue;
        tree.nodes[guild.id] = { type: "guild", id: guild.id };
        tree.root.push(guild.id);
        changed = true;
    }

    if (changed) {
        treeVersion++;
        void DataStore.set(TREE_STORAGE_KEY, tree);
    }

    return changed;
}

/*
 * ---------------------------------------------------------------------------
 * Tree helpers
 * ---------------------------------------------------------------------------
 */

function getFolder(folderId: string): FolderNode | null {
    const node = tree.nodes[folderId];
    if (!node || node.type !== "folder") return null;
    return node;
}

function getParentFolder(childId: string): FolderNode | null {
    for (const node of Object.values(tree.nodes)) {
        if (node.type === "folder" && node.children.includes(childId)) {
            return node;
        }
    }
    return null;
}

function getSiblingList(nodeId: string): string[] {
    const parent = getParentFolder(nodeId);
    return parent ? parent.children : tree.root;
}

function isDescendantOf(nodeId: string, potentialAncestorId: string): boolean {
    let current: string | null = nodeId;
    const visited = new Set<string>();

    while (current) {
        if (current === potentialAncestorId) return true;
        if (visited.has(current)) return false;
        visited.add(current);

        const parent = getParentFolder(current);
        current = parent ? parent.id : null;
    }

    return false;
}

/** Collect every guild id under a folder (recursive). */
function collectGuildIdsUnder(folderId: string): string[] {
    const folder = getFolder(folderId);
    if (!folder) return [];

    const result: string[] = [];
    for (const childId of folder.children) {
        const child = tree.nodes[childId];
        if (!child) continue;
        if (child.type === "guild") {
            result.push(child.id);
        } else {
            result.push(...collectGuildIdsUnder(child.id));
        }
    }
    return result;
}

/** Walk from a guild up to the root, returning folder ids that need expanding. */
function getFolderPathToGuild(guildId: string): string[] {
    const path: string[] = [];
    let current: string | null = guildId;

    while (current) {
        const parent = getParentFolder(current);
        if (!parent) break;
        path.unshift(parent.id);
        current = parent.id;
    }

    return path;
}
/*
 * ---------------------------------------------------------------------------
 * Folder operations
 * ---------------------------------------------------------------------------
 */

function addFolder(parentId: string | null = null, name = "New Folder") {
    if (!treeInitialized) return null;

    const folderId = createFolderId();

    const folder: FolderNode = {
        type: "folder",
        id: folderId,
        name,
        children: [],
    };

    tree.nodes[folderId] = folder;

    if (parentId === null) {
        tree.root.unshift(folderId);
    } else {
        const parent = getFolder(parentId);
        if (!parent) {
            delete tree.nodes[folderId];
            return null;
        }
        // New folders go to the top, matching moveNode's "inside" drops.
        parent.children.unshift(folderId);
    }

    notifyTreeChanged();
    return folderId;
}

function removeFolder(folderId: string) {
    if (!treeInitialized) return;

    const folder = getFolder(folderId);
    if (!folder) return;

    const parent = getParentFolder(folderId);
    const destination = parent ? parent.children : tree.root;
    const index = destination.indexOf(folderId);
    if (index === -1) return;

    // Promote children into the parent's list in place of the folder.
    destination.splice(index, 1, ...folder.children);
    delete tree.nodes[folderId];
    notifyTreeChanged();
}

function renameFolder(folderId: string, name: string) {
    if (!treeInitialized) return;

    const folder = getFolder(folderId);
    if (!folder) return;

    const trimmed = name.trim();
    if (!trimmed) return;

    folder.name = trimmed;
    notifyTreeChanged();
}

/*
 * ---------------------------------------------------------------------------
 * Drag & drop move logic
 * ---------------------------------------------------------------------------
 */

function removeNodeFromParent(nodeId: string) {
    const parent = getParentFolder(nodeId);
    if (parent) {
        parent.children = parent.children.filter(id => id !== nodeId);
    } else {
        tree.root = tree.root.filter(id => id !== nodeId);
    }
}

function moveNode(
    nodeId: string,
    targetId: string | null,
    position: DropPosition,
) {
    if (!treeInitialized) return;
    if (!tree.nodes[nodeId]) return;
    if (nodeId === targetId) return;

    // Cannot drop a folder into itself or any of its descendants.
    if (
        targetId &&
        tree.nodes[nodeId]?.type === "folder" &&
        isDescendantOf(targetId, nodeId)
    ) {
        return;
    }

    // Cannot drop inside a guild.
    if (position === "inside") {
        const target = targetId ? tree.nodes[targetId] : null;
        if (!target || target.type !== "folder") return;
    }

    removeNodeFromParent(nodeId);

    if (position === "inside" && targetId) {
        const folder = getFolder(targetId);
        if (!folder) return;
        // Avoid duplicate if somehow still present.
        folder.children = folder.children.filter(id => id !== nodeId);
        // New arrivals go to the top of the folder's child list.
        folder.children.unshift(nodeId);
    } else if (targetId) {
        const siblings = getSiblingList(targetId);
        // After removal the list no longer contains nodeId.
        let index = siblings.indexOf(targetId);
        if (index === -1) {
            // Fallback: append to root
            tree.root.push(nodeId);
        } else {
            if (position === "after") index += 1;
            siblings.splice(index, 0, nodeId);
        }
    } else {
        // Drop on empty root area
        tree.root.push(nodeId);
    }

    notifyTreeChanged();
}

export {
    tree,
    TreeStore,
    treeVersion,
    loadTree,
    resetTree,
    reconcileGuildNodes,
    isDescendantOf,
    collectGuildIdsUnder,
    getFolderPathToGuild,
    addFolder,
    removeFolder,
    renameFolder,
    moveNode,
};
