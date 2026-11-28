import {
    GuildChannelStore,
    GuildStore,
    React,
    ReadStateStore,
    SelectedGuildStore,
    UserGuildSettingsStore,
    useStateFromStores,
} from "@webpack/common";

import { makeDragHandlers, useIsDragging } from "../drag";
import { openGuildContextMenu } from "../discordDom";
import { navigatePreservingTreeScroll } from "../scroll";
import { settings } from "../settings";
import { TreeStore } from "../state";
import { getGuildMentionCount, hasGuildUnreadDot } from "../unread";
import { guildPadLeft, treeMetrics } from "./metrics";

function TreeGuild({
    guildId,
    depth,
}: {
    guildId: string;
    depth: number;
}) {
    const guild = useStateFromStores(
        [GuildStore],
        () => GuildStore.getGuild(guildId),
        [guildId],
    );

    const selectedGuildId = useStateFromStores(
        [SelectedGuildStore],
        () => SelectedGuildStore.getGuildId(),
    );

    const mentionCount = useStateFromStores(
        [ReadStateStore, GuildChannelStore],
        () => getGuildMentionCount(guildId),
        [guildId],
    );

    const hasUnread = useStateFromStores(
        [ReadStateStore, GuildChannelStore, UserGuildSettingsStore, TreeStore],
        () => hasGuildUnreadDot(guildId),
        [guildId],
    );

    const isDragging = useIsDragging(guildId);

    const { compactMode } = settings.use(["compactMode"]);
    const iconMode = !compactMode;

    const metrics = treeMetrics(iconMode);

    if (!guild) return null;

    const isSelected = selectedGuildId === guild.id;

    const selectGuild = () => {
        navigatePreservingTreeScroll(`/channels/${guild.id}`);
    };

    const handlers = makeDragHandlers(guildId);

    const padLeft = guildPadLeft(depth, metrics);

    /* Text mode replaces the slot+icon footprint with a single gap span
       whose width is the serverGap metric. Root servers keep their own
       fixed offset — the serverGap slider doesn't apply to them. */
    const serverGapPx = depth === 0 ? 32 : metrics.serverGap;

    const rowClass = [
        "server-tree-row",
        "server-tree-guild-row",
        isSelected && "server-tree-selected",
        isDragging && "server-tree-dragging",
    ]
        .filter(Boolean)
        .join(" ");

    return (
        <div
            className={rowClass}
            style={
                {
                    paddingLeft: padLeft,
                    height: metrics.serverRowHeight,
                    "--st-pad": `${padLeft}px`,
                } as React.CSSProperties
            }
            role="button"
            tabIndex={-1}
            onClick={selectGuild}
            onContextMenu={e => openGuildContextMenu(guild.id, e)}
            title={guild.name}
            data-server-tree-guild-id={guild.id}
            {...handlers}
        >
            {hasUnread && <span className="server-tree-unread-dot" />}

            {iconMode ? (
                <>
                    {/* Root servers shift 10px left — no folder icons or
                        guide lines above them to align under. */}
                    <span
                        className="server-tree-tree-slot"
                        style={depth === 0 ? { marginLeft: -10 } : undefined}
                    />
                    <div className="server-tree-guild-icon">
                        {guild.icon ? (
                            <img
                                draggable={false}
                                src={`https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=64`}
                                alt=""
                            />
                        ) : (
                            <span>{guild.name.slice(0, 1).toUpperCase()}</span>
                        )}
                        {mentionCount > 0 && (
                            <span className="server-tree-mention-badge">
                                {mentionCount > 99 ? "99+" : mentionCount}
                            </span>
                        )}
                    </div>
                </>
            ) : (
                /* Text mode: the gap span holds the mention badge at its
                   right edge — the same spot it occupied on the icon. */
                <span
                    className="server-tree-server-gap"
                    style={{ width: `${serverGapPx}px` }}
                >
                    {mentionCount > 0 && (
                        <span className="server-tree-mention-badge server-tree-mention-badge-text">
                            {mentionCount > 99 ? "99+" : mentionCount}
                        </span>
                    )}
                </span>
            )}

            <span className="server-tree-name">{guild.name}</span>
        </div>
    );
}

export { TreeGuild };
