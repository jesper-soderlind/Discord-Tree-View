# Server Tree View (serverTree2)

Equicord/Equibop userplugin that replaces Discord's flat server list with an
arbitrarily nested folder tree, drag-and-drop, unread/mention badges, and a
restyled native DM rail.

## Layout

This directory (`serverTree2/`) is the source of truth. Changes must be copied
to `../Equicord/src/userplugins/serverTree/` before building (the Equicord tree
is the build root; there is no symlink).

| File | Responsibility |
|---|---|
| `index.tsx` | `definePlugin` def, `start()`/`stop()` wiring, `hideNativeGuildNode` method |
| `patches.ts` | **All** Discord-code patches (single source of truth — also read by patchcheck) |
| `patchcheck.ts` | Patch health check (manual-only): verifies every find/match against original module source; `window.serverTreePatchCheck()` |
| `PATCHMAP.txt` | Guildsnav component map + patch rediscovery procedure — **read after Discord updates** |
| `types.ts` | `FolderNode`/`GuildNode`/`TreeState`/`DragState`/`DropPosition` |
| `settings.ts` | `definePluginSettings` — `compactMode` (text mode when on), `showTreeLines`, `folderUnreadInheritance`, `resetFolders` (component). Spacing values are baked constants in `tree/metrics.ts` (`ICON_METRICS`/`TEXT_METRICS`) — the settings sliders were removed once tuning was final |
| `resetFolders.tsx` | Settings "Reset Tree Data" button + confirm modal → `resetTree()`/`clearExpandedFolders()` |
| `state.ts` | Tree model: `tree` + `TreeStore` + `treeVersion`, DataStore persistence, CRUD (`addFolder`, `moveNode`, …), queries, native-folder import/reconcile |
| `unread.ts` | Mention counts, `hasGuildUnreadDot` (mirrors Discord's own dot element via the guild store — do NOT reimplement detection), folder unread aggregation |
| `expand.ts` | Expanded-folder persistence + `ExpandStore` |
| `widths.tsx` | Sidebar width CSS vars, `!important` pin stylesheet, focus guards, both resize-handle components |
| `discordDom.tsx` | Scroller/nav-scope DOM lookup, hidden native guild rows, React-prop handler invocation (`invokeDiscordProp`, `openGuildContextMenu`, `clickDiscordListItem`) |
| `drag.ts` | Pointer-based drag state (`DragStore`), drop targets, drop indicator, `makeDragHandlers`/`useIsDragging` |
| `scroll.ts` | Scroll math: mention targeting, offscreen-guild detection, animated scroll, scroll-position snapshot/restore around navigation |
| `diagnostics.ts` | All manual diagnostics: rail module/fiber probes (`window.serverTreeDiagnose()`), width-write monitor (`window.serverTreeWidthDebug()`) — nothing runs unless debug-armed |
| `dmrail.ts` | DM-rail residual work only (~150 lines): patched rows stretched to full width by tagging ancestors; one MutationObserver re-applies those classes after Discord re-renders; pin-layout check |
| `tree/` | All tree React: `ServerTree.tsx` (`renderServerTree` entry), `TreeFolder.tsx`/`TreeGuild.tsx`/`TreeNode.tsx`, `UnreadMentionsBars.tsx`, `RailCloneButton.tsx`, `metrics.ts` (baked `ICON_METRICS`/`TEXT_METRICS` + pad/guide math) |
| `style.css` | All `server-tree-*` styles; imported once by `tree/ServerTree.tsx` |
| `WIDTH-RESTORE-NOTES.txt` | Hard-won notes on Discord's sidebar-width reset behavior — **read before touching `widths.tsx`** |

## Dependency rules (keep the graph acyclic)

```
index → tree/ServerTree, discordDom, drag, dmrail, expand, patchcheck, patches, settings, state, widths
tree/ServerTree → drag, settings, state, widths + tree/*
tree/TreeFolder → drag, expand, metrics, settings, state, types, unread + TreeNode
tree/TreeGuild → drag, discordDom, metrics, scroll, settings, state, unread
tree/TreeNode → state + TreeFolder, TreeGuild
tree/UnreadMentionsBars → expand, scroll, state
tree/RailCloneButton → discordDom
tree/metrics → nothing
dmrail → diagnostics
diagnostics → discordDom, patchcheck
drag → discordDom, state, types
scroll → expand, state, unread
unread → state
expand → state
patchcheck → patches
state, discordDom, patches → types only (patches has no local imports)
settings → resetFolders
widths → diagnostics
types → nothing local
resetFolders → expand, state
```

- `state.ts` is the bottom of the food chain — nothing in it may import upward.
- `dmrail.ts`, `discordDom.tsx` and `diagnostics.ts` are DOM-escape-hatch
  modules; React code under `tree/` may call into them, never the reverse.
- `tree/TreeFolder` ↔ `tree/TreeNode` import each other (folder renders
  children via the router, router renders folders) — a render-time cycle
  that is safe because both are only referenced inside component bodies.
- ESM live bindings tolerate deferred cross-calls, but **do not reintroduce
  other import cycles** — the old `pin.ts`↔`dmrail.ts` cycle was removed by merging.

## Build & verify

```sh
# from Equicord/
mkdir -p src/userplugins/serverTree/tree
cp ../serverTree2/{index,diagnostics,discordDom,dmrail,drag,expand,patchcheck,patches,scroll,settings,state,types,unread,widths}.ts* \
   ../serverTree2/resetFolders.tsx ../serverTree2/style.css src/userplugins/serverTree/
cp ../serverTree2/tree/*.ts* src/userplugins/serverTree/tree/
pnpm build --dev   # → dist/equibop/
pnpm testTsc       # tsc --noEmit (esbuild does NOT typecheck)
```

- Toolchain (as of 2026-11): **Node v26.13.1 via nvm-windows** (default),
  **npm 12.2.3**, **pnpm via corepack** — `pnpm` on PATH resolves to
  `%AppData%\npm\pnpm.cmd`, a corepack shim that auto-downloads the version
  pinned in each repo's `packageManager` field (Equicord pins `pnpm@12.18.0`).
- nvm-windows v2 "shim" mode puts proxy exes in `nvm\.nodejs\` — its
  `pnpm.exe`/`yarn.exe` are broken corepack stubs; that's why `Roaming\npm`
  was placed *before* `.nodejs` in the user PATH. Don't "fix" the stubs or
  reorder PATH back.
- There is also a stale standalone Node 20 in `C:\Program Files\nodejs\`
  (removed from machine PATH, files remain). If node ever resolves to v20,
  check PATH order — `.nodejs` must win.
- `pnpm lint` (oxlint) is currently broken in this env — missing
  `@oxlint/binding-win32-x64-msvc`; `pnpm install` may fix it.
- After building, restart Equibop to load `dist/equibop/`.

## Invariants / gotchas (learned the hard way)

- **Widths**: Discord consumes `--custom-guild-list-width`,
  `--custom-guild-sidebar-width`, `--custom-app-sidebar-target-width` via CSS
  and JS. `widths.tsx` pins them with inline writes on `<body>` plus `!important`
  stylesheet rules keyed on our own `--server-tree-*` vars — which MUST stay on
  `<body>`, never `<html>`: Discord periodically wipes the entire `<html>`
  style attribute via setAttribute, which caused the minimize/focus width
  jumps (root cause found 2026-11-28). Widths persist via `@api/DataStore`
  (Equibop has no localStorage). Do not "simplify" any of this — see
  `WIDTH-RESTORE-NOTES.txt`.
- **Unread dots**: native guild rows stay mounted-but-hidden; our dot reads
  Discord's own unread state via `hasGuildUnreadDot` (guild store), not
  recompute unread state (that caused "every server has a dot").
- **Pin layout**: Discord's scroller is a React component that wipes `class`
  attributes on re-render. `dmrail.ts` re-applies pin classes every rail sync
  and watches the `class` attribute on the pin chain — removing either breaks
  the Add/Discover buttons (they vanish except for one frame on restore).
- **Settings**: plugin settings live in `settings.ts` and are attached via
  `settings` in `definePlugin`; components read them with `settings.use([key])`.
- **Hidden native rows**: Discord's own guild/folder rows are hidden via the
  `hideNativeGuildNode` patch but stay mounted — context menus and a11y still
  target them; `discordDom.ts` finds and re-dispatches events on those rows.

## Discord internals — expect breakage on updates

Everything that touches Discord's own components is version-fragile and
**must be re-verified after Discord updates**. The workflow is automated
as far as possible — see `PATCHMAP.txt` for the full procedure:

- `patchcheck.ts` is manual-only (`window.serverTreePatchCheck()`,
  never auto-run) — the webpack patcher already warns on match failure
  ("had no effect"), and BetterFolders-style plugins ship no runtime
  self-check. Patches cannot crash Discord: a bad replacement fails
  eval and the module stays stock; only semantically-wrong-but-valid
  code can break a Discord module at exec time, which no post-hoc
  check can prevent.
- `dmrail.ts` diagnostics: `window.serverTreeDiagnose()` is always
  exposed (manual call only); auto-probes additionally need
  `window.serverTreeDebug=1` before load. NOTE: Equibop has no
  `window.localStorage` — flags must use window globals.
- Equicord Settings → **Patch Helper** tab prototypes match/replace
  live with diff + syntax check — use it before editing patches.ts.
- `src/plugins/betterFolders` + `src/equicordplugins/hideServers` patch
  the same `("guildsnav")` module — their find/match strings are kept
  current upstream and are reference anchors for our remaining patches.

- `patches[]` `find`/`match` strings are matched against minified module
  source — Discord renames identifiers every build; only string *literals*
  (intl keys, DOM ids, prop names) are stable anchors.
- `dmrail.ts` probes (`probeGuildsnavModules`/`probeDmRowFibers`) exist to
  rediscover component identities after Discord updates — permanent
  diagnostics, not temporary: fiber-walk a live rail row and
  read `type.displayName` + prop keys + source literals. Component minified
  names (`tK`, `tX`, `nB`…) change every build — never hardcode them.
- Known stable literals (as of the audited build): `"guildsnav"`,
  `"guild-list-unread-dms"`, `"data-guilds-bar-home"`,
  `"guild_list_add_server"`, `"guild-discover-button"`,
  `"DirectMessageTooltip"`, `"guilds_bar"`, `getRecipientId`,
  `isCurrentUserInThisDMCall`, `treeItemProps`, `renderTreeNode`,
  `lurkingGuildIds`, `conjureRailShown`.
- `__reactProps$…` / `__reactFiber$…` expando keys are React internals —
  stable across React versions Discord ships, but undocumented.
- Rule-3 compliance work (see TODO.txt/ASSESSMENT.txt): synthetic DOM
  events are banned; invoke Discord's React props via `invokeDiscordProp`
  or render through patches instead.
