import {
    GuildChannelStore,
    ReadStateStore,
    UserGuildSettingsStore,
} from "@webpack/common";

import { collectGuildIdsUnder } from "./state";

/*
 * ---------------------------------------------------------------------------
 * Mention / unread helpers
 * ---------------------------------------------------------------------------
 */

function getGuildMentionCount(guildId: string): number {
    try {
        const channels = GuildChannelStore.getChannels(guildId);
        if (!channels) return 0;

        let total = 0;
        const lists = [channels.SELECTABLE, channels.VOCAL].filter(Boolean);

        for (const list of lists) {
            for (const entry of list) {
                const channelId = entry?.channel?.id ?? (entry as any)?.id;
                if (!channelId) continue;
                total += ReadStateStore.getMentionCount(channelId) || 0;
            }
        }

        return total;
    } catch {
        return 0;
    }
}

/*
 * Discord's guild dot means "some channel has unread messages". Muted
 * guilds and muted channels never light it; mentions are counted
 * separately by getGuildMentionCount (they show the badge instead).
 * ReadStateStore.hasUnread / UserGuildSettingsStore.isMuted are the same
 * stores Discord's own list rows subscribe to.
 */
function hasGuildUnreadDot(guildId: string): boolean {
    try {
        if (UserGuildSettingsStore.isMuted(guildId)) return false;

        const channels = GuildChannelStore.getChannels(guildId);
        if (!channels) return false;

        for (const list of [channels.SELECTABLE, channels.VOCAL]) {
            if (!list) continue;
            for (const entry of list) {
                const channelId = entry?.channel?.id ?? (entry as any)?.id;
                if (!channelId) continue;
                if (UserGuildSettingsStore.isChannelMuted(guildId, channelId)) {
                    continue;
                }
                if (ReadStateStore.hasUnread(channelId)) return true;
            }
        }
    } catch {
        // Stores not ready yet.
    }
    return false;
}

function getFolderMentionCount(folderId: string): number {
    let total = 0;
    for (const guildId of collectGuildIdsUnder(folderId)) {
        total += getGuildMentionCount(guildId);
    }
    return total;
}

/** True when any guild under the folder would show Discord's unread dot. */
function getFolderHasUnread(folderId: string): boolean {
    for (const guildId of collectGuildIdsUnder(folderId)) {
        if (hasGuildUnreadDot(guildId)) return true;
    }
    return false;
}

export {
    getGuildMentionCount,
    hasGuildUnreadDot,
    getFolderMentionCount,
    getFolderHasUnread,
};
