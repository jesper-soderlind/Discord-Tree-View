import type { Patch } from "@utils/types";

/*
 * All Discord-code patches live here so patchcheck.ts can verify the same
 * find/match pairs the plugin registers — single source of truth.
 *
 * Anchor discipline (see PATCHMAP.txt): `find`/`match` must target stable
 * literals (intl keys, DOM ids, prop names, non-mangled method names) —
 * never minified identifiers, which Discord renames every build.
 */
export const serverTreePatches: Omit<Patch, "plugin">[] = [
    {
        find: '("guildsnav")',
        replacement: {
            match: /switch\((\i)\.type\){.+?default:return null}/,
            replace: `return $self.hideNativeGuildNode($1,()=>{$&});`,
        },
    },
    {
        /*
         * DM rail rows (tK in Discord's guildbar module): replace the
         * circular avatar-button render with our wide row markup. The
         * replacement runs inside Discord's module scope, so it reuses
         * the component's own props/methods (handleSelectChannel,
         * handleContextMenu, getChannelIcon, treeItemProps) and module
         * imports (jsx runtime i, animated Z, badge helpers e_,
         * facepile tv.A, sizes tO, intl j) — real React handlers and
         * a11y props, no DOM injection.
         */
        find: "treeItemProps",
        replacement: {
            match: /render\(\)\{let\{channel:e,channelName:t[\s\S]*?\}\)\}\)\]\}\)\}\)\}/,
            replace:
                'render(){let{channel:e,channelName:t,selected:n,badge:r,audio:a,video:s,stream:l,isCurrentUserInThisDMCall:o,isIncomingCall:d,isOngoingCall:c,unread:u,treeItemProps:_}=this.props,f=e.isMultiUserDM()&&null==e.icon;'
                + 'return(0,i.jsx)(Z.animated.div,{style:this.getAnimatedStyle(),children:(0,i.jsx)("div",{className:"server-tree-dm-row"+(n?" server-tree-dm-selected":""),..._,onClick:this.handleSelectChannel,onContextMenu:this.handleContextMenu,"aria-label":null!=t?[j.intl.formatToPlainString(j.t.hKarnZ,{name:t,mentions:r}),d?j.intl.string(j.t["fk1/bX"]):c?j.intl.string(j.t["NGg/fm"]):null].filter(Boolean).join(", "):"","aria-selected":!!n,'
                + 'children:[f?(0,i.jsx)(tv.A,{channel:e,size:tO._3.SIZE_40,facepileSizeOverride:tO._3.SIZE_32,"aria-hidden":!0}):(0,i.jsx)("img",{className:"server-tree-dm-avatar",src:this.getChannelIcon(),alt:"","aria-hidden":!0}),'
                + 'null!=t?(0,i.jsx)("span",{className:"server-tree-dm-name",children:t}):null,'
                + 'r>0?(0,i.jsx)("span",{className:"server-tree-dm-badge",children:(0,e_.wN)(r,void 0,!0)}):u?(0,i.jsx)("span",{className:"server-tree-dm-unread"}):null,'
                + '(0,e_.oi)({audio:a,video:s,screenshare:l,isCurrentUserConnected:o})]})})}',
        },
    },
    {
        /*
         * Fancy-list rail buttons (Discord's internal "G" component —
         * used by Add Server, Discover, and the >=100-guilds variant of
         * Add): replace the SVG-blob avatar + clipped circle button
         * (b.Q > v.D) with our wide row markup. Runs in Discord's module
         * scope: reuses the destructured props/locals (id a, onClick l,
         * onContextMenu o, icon d, selected u, tooltip _, showPill h,
         * className I, aria-label p→R, children m, hover g/T/O/C,
         * treeItemProps N, ref t). P.A selection pill and U.A tooltip
         * wrappers are kept; badges (E/A) are unused by all consumers
         * and dropped with the blob.
         */
        /*
         * find anchors on G's prop-destructuring signature — "showPill"
         * alone also appears in ni's module (showPill:!1 literal) and the
         * patch is consumed by the FIRST matching module, so a bare
         * literal can land on the wrong one.
         */
        find: /\{id:\i,onClick:\i,onContextMenu:\i,icon:\i,selected:\i,tooltip:\i,upperBadge:\i,lowerBadge:\i,lowerBadgeSize:\i,showPill:\i=!0/,
        replacement: {
            match: /\(0,\i\.jsx\)\(\i\.\i,\{selected:!0,upperBadge:\i,lowerBadge:\i,lowerBadgeSize:\i,children:\(0,\i\.jsx\)\(\i\.\i,\{innerRef:[\s\S]*?color:"currentColor"\}\)\}\)\}\)/,
            replace:
                '(0,i.jsx)("div",{...N,ref:t,"data-server-tree-rail":"guildsnav___"+a,className:"server-tree-dm-row server-tree-rail-btn"+(u||C?" server-tree-dm-selected":"")+(I?" "+I:""),'
                + 'onClick:l,onContextMenu:o,onMouseDown:S,onMouseEnter:()=>{g?.(),O(!0)},onMouseLeave:()=>{T?.(),O(!1)},'
                + '"aria-label":R,"aria-selected":u,'
                + 'children:null!=d&&(0,i.jsx)(d,{className:"server-tree-rail-btn-icon",color:"currentColor"})})',
        },
    },
    {
        /*
         * Home ("Direct Messages") button: Discord renders it inside an
         * SVG blob mask (svg > foreignObject) whose viewBox pins content
         * to 48 user units — every stretch approach clipped or distorted
         * it (see PATCHMAP.txt). Instead render our own wide
         * .server-tree-dm-row and keep Discord's ENTIRE original tree
         * mounted inside .server-tree-home-ghost (invisible,
         * pointer-events:none) so its React handlers — navigation,
         * easter egg, tooltip data — stay alive. The row's onClick
         * invokes the ghost's real onClick prop via $self, and U.A
         * supplies Discord's own hover tooltip.
         *
         * In-scope bindings reused: nO (logo), U.A (tooltip), e_.wN
         * (mention badge), T (progress badge element), g (tooltip
         * string), t (selected), a (badge count), I (data attrs),
         * s (link pathname), j.intl/j.t (intl).
         *
         * ServerListAPI rewrites nB's return to
         * `return[(0,i.jsx)("div",{...})].concat(renderAll(...))`, so
         * the match targets the jsx ELEMENT (identical in both forms)
         * and the replacement is a bare element expression — valid as
         * `return <element>` and as array item [0] alike.
         */
        find: '"data-guilds-bar-home"',
        replacement: {
            match: /(\(0,\i\.jsx\)\("div",\{className:\i+\.\i+,"data-guilds-bar-home":!0[\s\S]+?\}\)\]\}\)\}\)\}\))/,
            replace:
                '(0,i.jsx)("div",{className:"server-tree-home-row",children:['
                + '(0,i.jsx)(U.A,{hideOnClick:!0,text:g,selected:t,children:(0,i.jsxs)("div",{...I,className:"server-tree-dm-row server-tree-home-btn"+(t?" server-tree-dm-selected":""),"data-guilds-bar-home":!0,role:"treeitem","aria-level":1,"aria-selected":!!t,"aria-label":j.intl.string(j.t.YUU0RF),"aria-owns":"guild-list-unread-dms",tabIndex:0,'
                + 'onClick:function(e){$self.activateServerTreeHome(e.currentTarget,s,e.clientX,e.clientY,e.nativeEvent)},'
                + 'onKeyDown:function(e){if(e.key==="Enter"||e.key===" ")$self.activateServerTreeHome(e.currentTarget,s,e.clientX,e.clientY,e.nativeEvent)},'
                + 'children:['
                + '(0,i.jsx)("span",{className:"server-tree-home-icon",children:(0,i.jsx)(nO,{})}),'
                + '(0,i.jsx)("span",{className:"server-tree-dm-name",children:j.intl.string(j.t.YUU0RF)}),'
                + 'a>0?(0,i.jsx)("span",{className:"server-tree-dm-badge",children:(0,e_.wN)(a)}):T?(0,i.jsx)("span",{className:"server-tree-dm-badge",children:T}):null'
                + ']})}),'
                + '(0,i.jsx)("div",{className:"server-tree-home-ghost","aria-hidden":"true",children:$1})'
                + ']})',
        },
    },
];
