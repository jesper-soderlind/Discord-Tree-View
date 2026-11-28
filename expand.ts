import * as DataStore from "@api/DataStore";

import { getFolderPathToGuild } from "./state";

/*
 * ---------------------------------------------------------------------------
 * Expanded-folder state (shared so we can expand path programmatically)
 * ---------------------------------------------------------------------------
 */

const expandedFolders = new Map<string, boolean>();

const EXPANDED_STORAGE_KEY = "ServerTreeList.expandedFolders";

async function loadExpandedFolders() {
    const stored = await DataStore.get<Record<string, boolean>>(
        EXPANDED_STORAGE_KEY,
    );

    if (stored && typeof stored === "object") {
        for (const [id, expanded] of Object.entries(stored)) {
            expandedFolders.set(id, expanded);
        }
    }
}

function persistExpandedFolders() {
    void DataStore.set(
        EXPANDED_STORAGE_KEY,
        Object.fromEntries(expandedFolders),
    );
}

const ExpandStore = {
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

function isFolderExpanded(folderId: string): boolean {
    // Default to collapsed
    return expandedFolders.get(folderId) ?? false;
}

function setFolderExpanded(folderId: string, expanded: boolean) {
    expandedFolders.set(folderId, expanded);
    ExpandStore.emitChange();
    persistExpandedFolders();
}

function expandPathToGuild(guildId: string) {
    const path = getFolderPathToGuild(guildId);
    let changed = false;
    for (const folderId of path) {
        if (!isFolderExpanded(folderId)) {
            expandedFolders.set(folderId, true);
            changed = true;
        }
    }
    if (changed) {
        ExpandStore.emitChange();
        persistExpandedFolders();
    }
}

function clearExpandedFolders() {
    expandedFolders.clear();
    ExpandStore.emitChange();
    persistExpandedFolders();
}

export {
    ExpandStore,
    isFolderExpanded,
    setFolderExpanded,
    expandPathToGuild,
    loadExpandedFolders,
    clearExpandedFolders,
};
