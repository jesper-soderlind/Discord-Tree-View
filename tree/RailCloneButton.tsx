import { React, ReactDOM } from "@webpack/common";

import { clickDiscordListItem } from "../discordDom";

/*
 * Clone of a Discord guildsnav button (Add a Server / Discover) rendered
 * inside .server-tree so it scrolls with the tree under the pin layout.
 * Discord's real row is hidden but stays functional — clicks invoke its
 * React onClick prop, and its SVG is cloned for the icon.
 */
function RailCloneButton({
    itemId,
    label,
}: {
    itemId: string;
    label: string;
}) {
    const ref = React.useRef<HTMLButtonElement>(null);
    const [tipPos, setTipPos] = React.useState<{
        x: number;
        y: number;
    } | null>(null);

    React.useEffect(() => {
        const btn = ref.current;
        if (!btn || btn.querySelector("svg")) return;
        // Our guildbar patch tags its rows with data-server-tree-rail —
        // clone the icon from our own React-rendered row, not Discord's
        // data-list-item-id DOM contract.
        const row = document.querySelector(`[data-server-tree-rail='${itemId}']`);
        const svg = row?.querySelector("svg");
        if (!svg) return;
        const clone = svg.cloneNode(true) as SVGElement;
        clone.removeAttribute("width");
        clone.removeAttribute("height");
        btn.appendChild(clone);
    });

    const showTip = () => {
        const rect = ref.current?.getBoundingClientRect();
        if (rect) {
            setTipPos({
                x: rect.right + 8,
                y: rect.top + rect.height / 2,
            });
        }
    };

    return (
        <>
            <button
                ref={ref}
                type="button"
                className="server-tree-rail-clone"
                aria-label={label}
                onMouseEnter={showTip}
                onMouseLeave={() => setTipPos(null)}
                onClick={e => clickDiscordListItem(itemId, e)}
            />
            {tipPos &&
                ReactDOM.createPortal(
                    <div
                        className="server-tree-rail-tooltip"
                        style={{ left: tipPos.x, top: tipPos.y }}
                    >
                        {label}
                    </div>,
                    document.body,
                )}
        </>
    );
}

export { RailCloneButton };
