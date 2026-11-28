import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";

import { ResetFoldersSetting } from "./resetFolders";

export const settings = definePluginSettings({
    compactMode: {
        type: OptionType.BOOLEAN,
        default: false,
        displayName: "Compact Mode",
        description:
            "Compact text-only server list — hides server icons and tightens row spacing.",
    },
    showTreeLines: {
        type: OptionType.BOOLEAN,
        default: true,
        description: "Draw connector lines between folders and servers.",
    },
    folderUnreadInheritance: {
        type: OptionType.BOOLEAN,
        default: false,
        description:
            "Show the unread dot on folders that contain guilds with new messages.",
    },
    resetFolders: {
        type: OptionType.COMPONENT,
        component: ResetFoldersSetting,
    },
});
