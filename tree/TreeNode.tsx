import { tree } from "../state";
import { TreeFolder } from "./TreeFolder";
import { TreeGuild } from "./TreeGuild";

/*
 * ---------------------------------------------------------------------------
 * Generic node router
 * ---------------------------------------------------------------------------
 */

function TreeNode({
    id,
    depth,
}: {
    id: string;
    depth: number;
}) {
    const node = tree.nodes[id];
    if (!node) return null;

    if (node.type === "guild") {
        return <TreeGuild guildId={node.id} depth={depth} />;
    }

    return <TreeFolder node={node} depth={depth} />;
}

export { TreeNode };
