export type FolderNode = {
    type: "folder";
    id: string;
    name: string;
    children: string[];
};

export type GuildNode = {
    type: "guild";
    id: string;
};

export type TreeNode = FolderNode | GuildNode;

export type TreeState = {
    root: string[];
    nodes: Record<string, TreeNode>;
};

export type NativeGuildFolder = {
    folderId?: number | string;
    guildIds?: string[];
    name?: string;
    folderName?: string;
};

export type DropPosition = "before" | "after" | "inside";

export type DragState = {
    draggingId: string | null;
    dropTargetId: string | null;
    dropPosition: DropPosition | null;
};
