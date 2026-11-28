import { Button } from "@components/Button";
import { Flex } from "@components/Flex";
import { Heading } from "@components/Heading";
import { Margins } from "@components/margins";
import { Paragraph } from "@components/Paragraph";
import { Modal, openModal } from "@webpack/common";
import type { RenderModalProps } from "@vencord/discord-types";

import { clearExpandedFolders } from "./expand";
import { resetTree } from "./state";

/*
 * Settings → "Reset Tree Data" button + confirm modal.
 *
 * resetTree() deletes the stored tree and re-imports Discord's native
 * folder layout (same as first run). clearExpandedFolders() drops the
 * persisted expanded-state so stale folder ids don't linger. Both are
 * needed because folder ids are regenerated on import — old expanded
 * entries would just be dead weight.
 */
export function ResetFoldersSetting() {
    return (
        <section className={Margins.top8}>
            <Heading tag="h4">Tree Data</Heading>
            <Paragraph size="sm" className={Margins.top8}>
                Reset the saved folder layout and re-import Discord's native
                folders. Use this if servers go missing or the layout gets
                stuck after an update. Only the tree layout is reset — your
                servers and channels are not affected.
            </Paragraph>
            <Flex className={Margins.top8}>
                <Button
                    variant="dangerPrimary"
                    size="small"
                    onClick={() =>
                        openModal(props => <ResetFoldersConfirmModal {...props} />)
                    }
                >
                    Reset Tree Data
                </Button>
            </Flex>
        </section>
    );
}

function ResetFoldersConfirmModal(modalProps: RenderModalProps) {
    return (
        <Modal
            {...modalProps}
            size="sm"
            title="Reset server tree data?"
            actions={[
                {
                    text: "Cancel",
                    variant: "secondary",
                    onClick: modalProps.onClose,
                },
                {
                    text: "Reset",
                    variant: "danger-primary",
                    onClick: async () => {
                        await resetTree();
                        clearExpandedFolders();
                        modalProps.onClose();
                    },
                },
            ]}
        >
            <Paragraph>
                This resets your custom folder layout and restores Discord's
                native folders. Only the tree layout is reset — your servers,
                channels, and messages are not affected. This cannot be undone.
            </Paragraph>
        </Modal>
    );
}
