import { wreq } from "@webpack";
import { SYM_ORIGINAL_FACTORY } from "@webpack/patcher";

import { serverTreePatches } from "./patches";

/*
 * Patch health check.
 *
 * After a Discord update, minified identifiers and code shape change —
 * patches silently stop matching. This walks every loaded webpack module,
 * reads Discord's ORIGINAL (pre-patch) factory source via
 * SYM_ORIGINAL_FACTORY, and verifies each registered patch's find+match
 * still applies. Manual-only — call it any time:
 *
 *   window.serverTreePatchCheck()
 *
 * Output: one `[ServerTree] patch ...: OK|STALE` line per replacement.
 *
 * Diagnostics: window.serverTreePatchCheck() / window.serverTreeDiagnose()
 * are always exposed (they only work when called — nothing runs at
 * launch). Optional auto-probes additionally require
 * window.serverTreeDebug = 1 or localStorage.serverTreeDebug="1"
 * (Equibop has no window.localStorage, so the global is the reliable
 * flag there).
 */

export function isDebugEnabled(): boolean {
    try {
        if (localStorage?.getItem("serverTreeDebug") === "1") return true;
    } catch {
        // localStorage may be unavailable (Equibop)
    }
    try {
        return (globalThis as any).serverTreeDebug === 1 ||
            (globalThis as any).serverTreeDebug === "1" ||
            (globalThis as any).serverTreeDebug === true;
    } catch {
        return false;
    }
}

interface PatchCheck {
    label: string;
    find: string | RegExp;
    match: string | RegExp;
    state: "pending" | "ok" | "match-miss" | "find-miss";
    findSeen: boolean;
}

function flattenPatches(): PatchCheck[] {
    const out: PatchCheck[] = [];
    serverTreePatches.forEach((p, pi) => {
        const reps = Array.isArray(p.replacement)
            ? p.replacement
            : [p.replacement];
        reps.forEach((r, ri) => {
            out.push({
                label: `patch[${pi}].replacement[${ri}]`,
                find: p.find,
                match: r.match,
                state: "pending",
                findSeen: false,
            });
        });
    });
    return out;
}

function originalFactorySource(id: PropertyKey): string | null {
    try {
        const factory: any = (wreq.m as any)[id];
        if (!factory) return null;
        const original = factory[SYM_ORIGINAL_FACTORY] ?? factory;
        return typeof original === "function"
            ? Function.prototype.toString.call(original)
            : null;
    } catch {
        return null;
    }
}

function testSource(src: string, needle: string | RegExp): boolean {
    if (typeof needle === "string") return src.includes(needle);
    /*
     * The real patcher canonicalizes \i to an identifier wildcard
     * before matching; the raw regex would only match a literal "i",
     * so modules using a different minified name false-negative here.
     */
    const canonical = String(needle.source).replace(
        /\\i/g,
        "(?:[A-Za-z_$][\\w$]*)",
    );
    return new RegExp(canonical, needle.flags).test(src);
}

let lastReport = "";

export function checkPatchHealth() {
    if (!wreq?.m) {
        console.warn("[ServerTree] patch check: webpack not ready");
        return;
    }
    const checks = flattenPatches();
    for (const id in wreq.m) {
        const src = originalFactorySource(id);
        if (!src) continue;
        for (const c of checks) {
            if (c.state === "ok") continue;
            if (!testSource(src, c.find)) continue;
            c.findSeen = true;
            if (testSource(src, c.match)) c.state = "ok";
        }
    }
    for (const c of checks) {
        if (c.state === "pending") {
            c.state = c.findSeen ? "match-miss" : "find-miss";
        }
    }

    const lines = checks.map(
        c =>
            `[ServerTree] patch ${c.label} (${String(c.find).slice(0, 40)}): ${c.state.toUpperCase()}`,
    );
    const report = lines.join("\n");
    if (report !== lastReport) {
        lastReport = report;
        console.log(report);
    }
}
