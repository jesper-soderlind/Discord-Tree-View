import { findAll } from "@webpack";

import { DM_LIST_ID } from "./discordDom";
import { isDebugEnabled } from "./patchcheck";

/*
 * ---------------------------------------------------------------------------
 * Diagnostics — manual tools for Discord-update triage (see PATCHMAP.txt
 * "MANUAL DIAGNOSTICS"). Nothing here runs unless invoked or armed via
 * window.serverTreeDebug = 1.
 * ---------------------------------------------------------------------------
 */

/*
 * ---------------------------------------------------------------------------
 * Rail diagnostics
 *
 * probeGuildsnavModules enumerates Discord modules containing the
 * string literals our DOM selectors rely on; the fiber probes walk
 * React fibers from live rail rows to map component identities.
 * ---------------------------------------------------------------------------
 */

function logVisibleTooltipOnce() {
    if (!isDebugEnabled() || (window as any).__stLoggedTooltip) return;
    const tips = document.querySelectorAll(
        '[role="tooltip"], [class*="tooltip"], [class*="Tooltip"]',
    );
    for (const tip of tips) {
        if (tip instanceof HTMLElement && tip.offsetParent !== null) {
            (window as any).__stLoggedTooltip = true;
            console.log(
                "[ServerTree] visible tooltip element:",
                tip.className,
                "| html:",
                tip.outerHTML.slice(0, 300),
            );
            return;
        }
    }
}

const PROBE_STRINGS = [
    "data-list-item-id",
    "treeitem",
    "data-list-id",
    "guildsnav___",
    "guild-list-",
    "unread-dms",
    "foreignObject",
    "guildsnav",
    "navId",
] as const;

const FIBER_KEYWORDS = [
    "data-list-item-id",
    "treeitem",
    "guild",
    "channel",
    "recipient",
    "unread",
    "home",
    "mention",
    "private",
] as const;

/*
 * Stable literals that identify the components we need to patch.
 * Minified names change every Discord build — never match on them.
 */
const ANCHOR_STRINGS = [
    "guild-list-unread-dms",
    "guilds_bar",
    "getRecipientId",
    "isCurrentUserInThisDMCall",
    "treeItemProps",
    "data-guilds-bar-home",
    "guild_list_add_server",
    "guild-discover-button",
    "DirectMessageTooltip",
    "data-list-id",
    "renderTreeNode",
    "lurkingGuildIds",
    "conjureRailShown",
    "BUTTON_HOME",
    "transitionToGlobalDiscovery",
    "showPill",
] as const;

const INTERACTIVE_PROPS = [
    "onClick",
    "onContextMenu",
    "treeItemProps",
    "showPill",
] as const;

// Full sources already dumped this session — fibers repeat across rows.
const dumpedSources = new Set<Function>();

function dumpSource(label: string, name: string, src: string) {
    const CHUNK = 1800;
    for (let i = 0; i < src.length; i += CHUNK) {
        console.log(
            `[ServerTree] src ${label} ${name} [${i}/${src.length}]:`,
            src.slice(i, i + CHUNK),
        );
    }
}

function describeExport(m: any): string {
    try {
        if (typeof m === "function") {
            return `fn ${m.displayName ?? m.name ?? "(anon)"}`;
        }
        if (m && typeof m === "object") {
            const keys = Object.keys(m).slice(0, 10).join(",");
            const dn =
                m.displayName ?? m.type?.displayName ?? m.render?.displayName;
            return `obj{${keys}}${dn ? ` dn=${dn}` : ""}`;
        }
        return typeof m;
    } catch {
        return "<throws on inspect>";
    }
}

function probeGuildsnavModules() {
    for (const s of PROBE_STRINGS) {
        try {
            const matches = findAll((m: any) => {
                const test = (v: any) => {
                    try {
                        return (
                            typeof v === "function" &&
                            Function.prototype.toString.call(v).includes(s)
                        );
                    } catch {
                        return false;
                    }
                };
                try {
                    if (test(m)) return true;
                } catch {
                    return false;
                }
                if (m && typeof m === "object") {
                    // Discord exports have getters that can throw —
                    // access each key individually.
                    for (const k in m) {
                        try {
                            if (test(m[k])) return true;
                        } catch {
                            // skip throwing export
                        }
                    }
                }
                return false;
            });
            console.log(`[ServerTree] probe "${s}": ${matches.length} matches`);
            for (const m of matches.slice(0, 4)) {
                console.log(`[ServerTree]   export:`, describeExport(m));
                // Excerpt of module-relevant source around the needle.
                const src =
                    typeof m === "function"
                        ? Function.prototype.toString.call(m)
                        : "";
                const idx = src.indexOf(s);
                if (idx >= 0) {
                    console.log(
                        `[ServerTree]   code:`,
                        src.slice(Math.max(0, idx - 120), idx + 200),
                    );
                }
            }
        } catch (e) {
            console.warn(`[ServerTree] probe "${s}" failed`, e);
        }
    }
}

let probeScheduled = false;

/*
 * Diagnostics: window.serverTreeDiagnose() is always exposed (manual
 * call only — nothing runs at launch). The scheduled auto-probes
 * additionally require window.serverTreeDebug = 1 (Equibop has no
 * window.localStorage; see isDebugEnabled in patchcheck.ts).
 */
function scheduleRailDiagnostics() {
    if (probeScheduled) return;
    probeScheduled = true;
    (window as any).serverTreeDiagnose = () => {
        probeGuildsnavModules();
        probeDmRowFibers();
    };
    if (!isDebugEnabled()) return;
    // Lazy chunks may still be loading — probe again after a delay.
    setTimeout(probeGuildsnavModules, 3000);
    setTimeout(probeGuildsnavModules, 10000);
    setTimeout(probeDmRowFibers, 4000);
    setTimeout(probeDmRowFibers, 11000);
}

/*
 * Walk the React fiber tree upward from a real DM-rail row. For each
 * ancestor component log its displayName and which DM-ish literals its
 * source contains — this maps the exact component chain rendering the
 * rail without guessing webpack finders.
 */
function getFiberOf(el: Element): any {
    const key = Object.keys(el).find(
        k => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"),
    );
    return key ? (el as any)[key] : null;
}

const RAIL_ROW_SEEDS = [
    ["dm", `#${DM_LIST_ID} [data-list-item-id]`],
    ["home", "[data-list-item-id='guildsnav___home']"],
    ["add", "[data-list-item-id='guildsnav___create-join-button']"],
    ["discover", "[data-list-item-id='guildsnav___guild-discover-button']"],
] as const;

function probeRailRowFibers(label: string, selector: string) {
    const row = document.querySelector(selector);
    if (!row) {
        console.log(`[ServerTree] fiber probe ${label}: no row found`);
        return;
    }

    let fiber = getFiberOf(row);
    const seen = new Set<any>();
    let depth = 0;
    console.log(`[ServerTree] fiber probe ${label}:`);
    while (fiber && depth < 30 && !seen.has(fiber)) {
        seen.add(fiber);
        const t = fiber.type ?? fiber.elementType;
        const name =
            (typeof t === "object" && t !== null
                ? t.displayName ?? t.render?.displayName ?? t.type?.displayName
                : null) ??
            (typeof t === "function" ? t.displayName ?? t.name : null) ??
            (typeof t === "string" ? `<${t}>` : typeof t);

        let src = "";
        const fn =
            typeof t === "function"
                ? t
                : typeof t === "object" && t !== null
                  ? (t.render ?? t.type)
                  : null;
        if (typeof fn === "function") {
            try {
                src = Function.prototype.toString.call(fn);
            } catch {}
        }
        const hits = FIBER_KEYWORDS.filter(k => src.includes(k));
        const anchorHits = ANCHOR_STRINGS.filter(k => src.includes(k));
        const props = fiber.memoizedProps;
        const propKeys =
            props && typeof props === "object"
                ? Object.keys(props).slice(0, 14).join(",")
                : "";
        const interactive =
            props &&
            typeof props === "object" &&
            INTERACTIVE_PROPS.some(k => k in props);

        console.log(
            `[ServerTree]   [${depth}] ${name} | kw=[${hits.join(",")}] | anchor=[${anchorHits.join(",")}] | props={${propKeys}}`,
        );

        // Dump full source for components worth patching: anything with
        // an anchor literal, interactive props, or DM-ish keywords.
        const worthDumping =
            typeof fn === "function" &&
            !dumpedSources.has(fn) &&
            src.length > 0 &&
            src.length < 400000 &&
            (anchorHits.length > 0 || interactive || hits.length > 0);
        if (
            typeof fn === "function" &&
            src.length >= 400000 &&
            (anchorHits.length > 0 || interactive)
        ) {
            console.log(
                `[ServerTree] skip dump ${name}: src too big (${src.length})`,
            );
        }
        if (worthDumping) {
            dumpedSources.add(fn);
            dumpSource(label, String(name), src);
        }

        // treeItemProps carries the real row handlers — log its keys.
        const tip =
            props && typeof props === "object"
                ? (props as any).treeItemProps
                : null;
        if (tip && typeof tip === "object") {
            console.log(
                `[ServerTree]   [${depth}] ${name} treeItemProps keys:`,
                Object.keys(tip).join(","),
            );
        }

        fiber = fiber.return;
        depth++;
    }
}

function probeDmRowFibers() {
    for (const [label, selector] of RAIL_ROW_SEEDS) {
        try {
            probeRailRowFibers(label, selector);
        } catch (e) {
            console.warn(`[ServerTree] fiber probe ${label} failed`, e);
        }
    }
}

/*
 * ---------------------------------------------------------------------------
 * Width-write debug monitor
 *
 * window.serverTreeDebug = 1 before load installs wrappers on every CSS
 * write API Discord could use to reset the sidebar vars — setProperty,
 * removeProperty, cssText, CSSStyleSheet.replaceSync/insertRule — and
 * logs each write with a stack trace. window.serverTreeWidthDebug()
 * (always available) dumps the log plus a snapshot of which elements
 * currently carry the vars.
 * ---------------------------------------------------------------------------
 */

const widthDebugLog: string[] = [];
let widthDebugInstalled = false;
let widthVars: readonly string[] = [];

function wdLog(msg: string) {
    widthDebugLog.push(`[${performance.now().toFixed(0)}ms] ${msg}`);
    if (widthDebugLog.length > 200) widthDebugLog.shift();
    if (widthDebugInstalled) console.log(`[ServerTree:widths] ${msg}`);
}

function wdStack(): string {
    return (new Error().stack ?? "")
        .split("\n")
        .slice(2, 9)
        .join("\n");
}

function wdIsWidthVar(name: unknown): boolean {
    return (
        typeof name === "string" &&
        widthVars.includes(name)
    );
}

function wdTextHasWidthVars(text: unknown): boolean {
    return (
        typeof text === "string" &&
        (text.includes("--custom-guild-list-width") ||
            text.includes("--custom-guild-sidebar-width") ||
            text.includes("--custom-app-sidebar-target-width"))
    );
}

function wdDescribeEl(style: CSSStyleDeclaration): string {
    if (style === document.body.style) return "body";
    if (style === document.documentElement.style) return "html";
    return "other-element";
}

function installWidthDebug() {
    if (widthDebugInstalled) return;
    widthDebugInstalled = true;

    const cssTextDesc = Object.getOwnPropertyDescriptor(
        CSSStyleDeclaration.prototype,
        "cssText",
    );
    if (cssTextDesc?.set && cssTextDesc?.get) {
        const origGet = cssTextDesc.get;
        const origSet = cssTextDesc.set;
        Object.defineProperty(CSSStyleDeclaration.prototype, "cssText", {
            configurable: true,
            enumerable: cssTextDesc.enumerable,
            get: origGet,
            set(this: CSSStyleDeclaration, v: string) {
                if (wdTextHasWidthVars(v)) {
                    wdLog(
                        `cssText write on ${wdDescribeEl(this)}:\n${String(v).slice(0, 300)}\n${wdStack()}`,
                    );
                }
                origSet.call(this, v);
            },
        });
    }

    const origSetProperty = CSSStyleDeclaration.prototype.setProperty;
    CSSStyleDeclaration.prototype.setProperty = function (
        this: CSSStyleDeclaration,
        name: string,
        value: string,
        priority?: string,
    ) {
        if (wdIsWidthVar(name)) {
            wdLog(
                `setProperty ${name}=${value} on ${wdDescribeEl(this)}\n${wdStack()}`,
            );
        }
        return origSetProperty.call(this, name, value, priority);
    };

    const origRemoveProperty =
        CSSStyleDeclaration.prototype.removeProperty;
    CSSStyleDeclaration.prototype.removeProperty = function (
        this: CSSStyleDeclaration,
        name: string,
    ) {
        if (wdIsWidthVar(name)) {
            wdLog(`removeProperty ${name} on ${wdDescribeEl(this)}\n${wdStack()}`);
        }
        return origRemoveProperty.call(this, name);
    };

    if (typeof CSSStyleSheet !== "undefined") {
        const proto = CSSStyleSheet.prototype as any;
        if (proto.replaceSync) {
            const orig = proto.replaceSync;
            proto.replaceSync = function (this: CSSStyleSheet, text: string) {
                if (wdTextHasWidthVars(text)) {
                    wdLog(
                        `CSSStyleSheet.replaceSync:\n${String(text).slice(0, 400)}\n${wdStack()}`,
                    );
                }
                return orig.call(this, text);
            };
        }
        if (proto.insertRule) {
            const orig = proto.insertRule;
            proto.insertRule = function (
                this: CSSStyleSheet,
                rule: string,
                index?: number,
            ) {
                if (wdTextHasWidthVars(rule)) {
                    wdLog(
                        `CSSStyleSheet.insertRule: ${String(rule).slice(0, 300)}\n${wdStack()}`,
                    );
                }
                return orig.call(this, rule, index);
            };
        }
    }

    console.log("[ServerTree] width debug installed — window.serverTreeWidthDebug()");
}

function dumpWidthDebug() {
    console.log(
        "=== ServerTree width debug ===\n" +
            (widthDebugLog.length
                ? widthDebugLog.join("\n---\n")
                : "(no width-var writes logged)"),
    );
    const carriers: string[] = [];
    document.querySelectorAll("*").forEach(el => {
        const style = (el as HTMLElement).style;
        const v = style?.getPropertyValue?.("--custom-guild-list-width");
        if (v) {
            carriers.push(
                `${el.tagName.toLowerCase()}.${[...(el.classList ?? [])]
                    .slice(0, 2)
                    .join(".")}=${v}`,
            );
        }
    });
    console.log("var carriers:", carriers.join(" | ") || "none");
    console.log(
        "adoptedStyleSheets:",
        (document as any).adoptedStyleSheets?.length ?? 0,
    );
    console.log(
        "body inline:",
        document.body.style.cssText
            .split(";")
            .filter(p => p.includes("--custom-"))
            .join("; ") || "(none)",
    );
}

function startWidthDebug(vars: readonly string[]) {
    widthVars = vars;
    (window as any).serverTreeWidthDebug = dumpWidthDebug;
    // Always allow arming live from the console — the wrappers are
    // pass-through logging only, safe to install mid-session.
    (window as any).serverTreeWidthDebugInstall = installWidthDebug;
    if (isDebugEnabled()) installWidthDebug();
}

export {
    scheduleRailDiagnostics,
    logVisibleTooltipOnce,
    startWidthDebug,
    wdLog,
};
