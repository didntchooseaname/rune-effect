macro_rules! vocabulary {
    ($(#[$meta:meta])* $enum:ident { $($(#[$vmeta:meta])* $variant:ident = $name:literal,)* }) => {
        $(#[$meta])*
        #[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
        #[repr(u16)]
        pub enum $enum { $($(#[$vmeta])* $variant,)* }

        impl $enum {
            pub const ALL: &'static [$enum] = &[$($enum::$variant,)*];

            pub fn name(self) -> &'static str {
                match self { $($enum::$variant => $name,)* }
            }

            pub fn from_id(id: u32) -> Option<Self> {
                Self::ALL.get(id as usize).copied()
            }

            pub fn from_name(name: &str) -> Option<Self> {
                match name { $($name => Some($enum::$variant),)* _ => None }
            }
        }
    };
}

vocabulary! {
    Tag {
        View = "view",
        Row = "row",
        Col = "col",
        Scroll = "scroll",
        Text = "text",
        Span = "span",
        Input = "input",
        Spacer = "spacer",
        Image = "image",
        Window = "window",
        Markdown = "markdown",
        Code = "code",
        CodeEditor = "codeEditor",
        Diff = "diff",
        Mermaid = "mermaid",
        Math = "math",
        Note = "note",
        BarChart = "barChart",
        LineChart = "lineChart",
        Table = "table",
        Tree = "tree",
        ImageZoom = "imageZoom",
        ZoomPan = "zoomPan",
        RichText = "richText",
        Video = "video",
        Audio = "audio",
        Badge = "badge",
        Keybind = "keybind",
        Spinner = "spinner",
        Loader = "loader",
        ProgressCircle = "progressCircle",
        RollingText = "rollingText",
        Card = "card",
        ColorPicker = "colorPicker",
        SplitPane = "splitPane",
        Textarea = "textarea",
        Icon = "icon",
        Shape = "shape",
        ImagePreview = "imagePreview",
        PreviewFrame = "previewFrame",
        Thumbnail = "thumbnail",
        Skeleton = "skeleton",
        Callout = "callout",
        DescriptionList = "descriptionList",
    }
}

vocabulary! {
    Prop {
        Id = "id",
        W = "w",
        H = "h",
        MinW = "minW",
        MinH = "minH",
        MaxW = "maxW",
        MaxH = "maxH",
        Grow = "grow",
        Shrink = "shrink",
        Aspect = "aspect",
        Pad = "pad",
        Px = "px",
        Py = "py",
        Pt = "pt",
        Pr = "pr",
        Pb = "pb",
        Pl = "pl",
        M = "m",
        Mx = "mx",
        My = "my",
        Mt = "mt",
        Mr = "mr",
        Mb = "mb",
        Ml = "ml",
        Gap = "gap",
        Align = "align",
        Justify = "justify",
        Center = "center",
        Wrap = "wrap",
        Cols = "cols",
        Fill = "fill",
        Hover = "hover",
        Press = "press",
        Border = "border",
        BorderWidth = "borderWidth",
        Radius = "radius",
        Opacity = "opacity",
        Clip = "clip",
        Outline = "outline",
        OutlineWidth = "outlineWidth",
        Color = "color",
        Size = "size",
        Weight = "weight",
        LineHeight = "lineHeight",
        Tracking = "tracking",
        Mono = "mono",
        Italic = "italic",
        NoWrap = "noWrap",
        Truncate = "truncate",
        MaxLines = "maxLines",
        Selectable = "selectable",
        TextAlign = "textAlign",
        Role = "role",
        Label = "label",
        Help = "help",
        Checked = "checked",
        Disabled = "disabled",
        Selected = "selected",
        Focusable = "focusable",
        Cursor = "cursor",
        PressScale = "pressScale",
        ScrollX = "scrollX",
        StickBottom = "stickBottom",
        Layout = "layout",
        Enter = "enter",
        Exit = "exit",
        Scale = "scale",
        Rotate = "rotate",
        Value = "value",
        Placeholder = "placeholder",
        Secure = "secure",
        Focused = "focused",
        Expanded = "expanded",
        HasPopup = "hasPopup",
        Controls = "controls",
        LabelledBy = "labelledBy",
        DescribedBy = "describedBy",
        Mixed = "mixed",
        Range = "range",
        Step = "step",
        Level = "level",
        Orientation = "orientation",
        FocusGroup = "focusGroup",
        Modal = "modal",
        Layer = "layer",
        Anchor = "anchor",
        Side = "side",
        AnchorAlign = "anchorAlign",
        AnchorGap = "anchorGap",
        AnchorFit = "anchorFit",
        Raise = "raise",
        Src = "src",
        Fit = "fit",
        At = "at",
        ActiveDescendant = "activeDescendant",
        AnchorBoundary = "anchorBoundary",
        TabStop = "tabStop",
        ReadOnly = "readOnly",
        Dir = "dir",
        Hidden = "hidden",
        Autofocus = "autofocus",
        Current = "current",
        DirectionalFocus = "directionalFocus",
        Name = "name",
        Form = "form",
        FormValue = "formValue",
        Window = "window",
        DragFiles = "dragFiles",
        Source = "source",
        Streaming = "streaming",
        Reveal = "reveal",
        Language = "language",
        LineNumbers = "lineNumbers",
        Selection = "selection",
        SoftWrap = "softWrap",
        TabSize = "tabSize",
        Spellcheck = "spellcheck",
        Before = "before",
        After = "after",
        Patch = "patch",
        Path = "path",
        Split = "split",
        Bars = "bars",
        Labels = "labels",
        Series = "series",
        Domain = "domain",
        Unit = "unit",
        Decimals = "decimals",
        Columns = "columns",
        Rows = "rows",
        Sort = "sort",
        SelectedKey = "selectedKey",
        Items = "items",
        ExpandedKeys = "expandedKeys",
        ContentSize = "contentSize",
        Playing = "playing",
        Loop = "loop",
        Muted = "muted",
        Volume = "volume",
        Rate = "rate",
        Text = "text",
        Title = "title",
        Description = "description",
        Variant = "variant",
        Keys = "keys",
        Progress = "progress",
        Ratio = "ratio",
        Swatches = "swatches",
        Striped = "striped",
        Translate = "translate",
        WFrac = "wFrac",
        HFrac = "hFrac",
        Origin = "origin",
        Virtual = "virtual",
        Index = "index",
        Gesture = "gesture",
        GridCols = "gridCols",
        AutoFitCols = "autoFitCols",
        AutoFillCols = "autoFillCols",
        GridPlace = "gridPlace",
        GridCell = "gridCell",
        Pin = "pin",
        AlignSelf = "alignSelf",
        RowGap = "rowGap",
        ColGap = "colGap",
        CenterY = "centerY",
        AspectFit = "aspectFit",
        StickyTop = "stickyTop",
        StickyBottom = "stickyBottom",
        StickyLeft = "stickyLeft",
        StickyShowing = "stickyShowing",
        StuckShadow = "stuckShadow",
        StuckFade = "stuckFade",
        StuckReveal = "stuckReveal",
        ScrollFade = "scrollFade",
        ScrollMargin = "scrollMargin",
        ScrollAnchor = "scrollAnchor",
        WheelScrolls = "wheelScrolls",
        Hit = "hit",
        PaintOrder = "paintOrder",
        RideTrailing = "rideTrailing",
        Inert = "inert",
        Corners = "corners",
        ContinuousCorners = "continuousCorners",
        BorderDash = "borderDash",
        BorderGradient = "borderGradient",
        Gradient = "gradient",
        Angle = "angle",
        Radial = "radial",
        Conic = "conic",
        Cx = "cx",
        Cy = "cy",
        Shadow = "shadow",
        Blur = "blur",
        BackdropBlur = "backdropBlur",
        Material = "material",
        Brightness = "brightness",
        Dim = "dim",
        LayerOpacity = "layerOpacity",
        Dissolve = "dissolve",
        ClipFade = "clipFade",
        Cutouts = "cutouts",
        Cache = "cache",
        PixelSnap = "pixelSnap",
        Hairline = "hairline",
        Shader = "shader",
        ShaderParams = "shaderParams",
        ShaderClock = "shaderClock",
        Tint = "tint",
        ImageFilter = "imageFilter",
        HoverFill = "hoverFill",
        PressFill = "pressFill",
        HoverBorder = "hoverBorder",
        PressBorder = "pressBorder",
        HoverBrightness = "hoverBrightness",
        PressBrightness = "pressBrightness",
        PressOffset = "pressOffset",
        PressColor = "pressColor",
        HoverGroup = "hoverGroup",
        HoverGroupColor = "hoverGroupColor",
        RevealOnHover = "revealOnHover",
        GroupOpacity = "groupOpacity",
        HoverAlone = "hoverAlone",
        HoverDelays = "hoverDelays",
        IconStroke = "iconStroke",
        IconOneColor = "iconOneColor",
        IconRotation = "iconRotation",
        ViewBox = "viewBox",
        Paths = "paths",
        Trim = "trim",
        AlignY = "alignY",
        TextCase = "textCase",
        Indent = "indent",
        HangingIndent = "hangingIndent",
        TextStroke = "textStroke",
        TextShadow = "textShadow",
        TextGradient = "textGradient",
        TruncateFade = "truncateFade",
        ByLine = "byLine",
        DirByParagraph = "dirByParagraph",
        SelectionColor = "selectionColor",
        CaretColor = "caretColor",
        CaretBlink = "caretBlink",
        SelectionGroup = "selectionGroup",
        SelectionEnabled = "selectionEnabled",
        Highlights = "highlights",
        HighlightText = "highlightText",
        Features = "features",
        Tabular = "tabular",
        Variations = "variations",
        Family = "family",
        OpticalSize = "opticalSize",
        Underline = "underline",
        Strike = "strike",
        Overline = "overline",
        RoundedLines = "roundedLines",
        Href = "href",
        MaxLength = "maxLength",
        Revealed = "revealed",
        InputMode = "inputMode",
        Autofill = "autofill",
        MinRows = "minRows",
        MaxRows = "maxRows",
        PlaceholderColor = "placeholderColor",
        RoleDescription = "roleDescription",
        Busy = "busy",
        Invalid = "invalid",
        Required = "required",
        Multiselectable = "multiselectable",
        Sorted = "sorted",
        ValueText = "valueText",
        AutoComplete = "autoComplete",
        Owns = "owns",
        A11yHidden = "a11yHidden",
        Live = "live",
        PosInSet = "posInSet",
        SetSize = "setSize",
        ListStart = "listStart",
        TestId = "testId",
        RowCount = "rowCount",
        ColCount = "colCount",
        RowIndex = "rowIndex",
        ColIndex = "colIndex",
        RowSpan = "rowSpan",
        ColSpan = "colSpan",
        KeyShortcuts = "keyShortcuts",
        Actions = "actions",
        Unselectable = "unselectable",
        HelpSide = "helpSide",
        HelpOpen = "helpOpen",
        HelpDelay = "helpDelay",
        HelpKeys = "helpKeys",
        HelpAnchor = "helpAnchor",
        HelpWhenTruncated = "helpWhenTruncated",
        TabIndex = "tabIndex",
        KeyboardFocusOnly = "keyboardFocusOnly",
        FocusFollows = "focusFollows",
        FocusRing = "focusRing",
        FocusWithinRing = "focusWithinRing",
        FocusFill = "focusFill",
        FocusBorder = "focusBorder",
        FocusHighlight = "focusHighlight",
        DefaultButton = "defaultButton",
        PressOnReturn = "pressOnReturn",
        FocusReturn = "focusReturn",
        PreserveFocus = "preserveFocus",
        RevealSelected = "revealSelected",
        PressFocusesBelow = "pressFocusesBelow",
        HoverPassesBelow = "hoverPassesBelow",
        PressOnDown = "pressOnDown",
        DragThreshold = "dragThreshold",
        DragAxis = "dragAxis",
        KeyCapture = "keyCapture",
        HoverTransition = "hoverTransition",
        PressTransition = "pressTransition",
        Bounce = "bounce",
        LoopTimes = "loopTimes",
        Matched = "matched",
        MatchedCrop = "matchedCrop",
        EnterDelay = "enterDelay",
        Instant = "instant",
        Spring = "spring",
        Offset = "offset",
        TimeScale = "timeScale",
        ChildExit = "childExit",
        Motion = "motion",
        KeyLayer = "keyLayer",
        MirrorInRtl = "mirrorInRtl",
        Sequence = "sequence",
        ShadowSequence = "shadowSequence",
        MatchedInPlace = "matchedInPlace",
        HoldLandingWidth = "holdLandingWidth",
        WidthLeads = "widthLeads",
        Lead = "lead",
        RideBottom = "rideBottom",
        HoverGroupPointer = "hoverGroupPointer",
        GroupFocusWithin = "groupFocusWithin",
        GroupTransition = "groupTransition",
        HoverTransitionWithin = "hoverTransitionWithin",
        HoverTracksBounds = "hoverTracksBounds",
        ModalClickOutside = "modalClickOutside",
        ModalWheelOutside = "modalWheelOutside",
        ModalSecondaryRepost = "modalSecondaryRepost",
        ModalScope = "modalScope",
        WheelDismissBelow = "wheelDismissBelow",
        ClipFadeLinear = "clipFadeLinear",
        BorderLayout = "borderLayout",
        Tile = "tile",
        ImageWrap = "imageWrap",
        HelpRows = "helpRows",
        HangingIndentChars = "hangingIndentChars",
        CaretBrowsing = "caretBrowsing",
        LinkCursor = "linkCursor",
        LinkMenu = "linkMenu",
        SelectionStyle = "selectionStyle",
        TextByteOrder = "textByteOrder",
        Unmirrored = "unmirrored",
        LineHomeEnd = "lineHomeEnd",
        RevealCaretOnFocus = "revealCaretOnFocus",
        AnimateEditLayout = "animateEditLayout",
        FarFromBottom = "farFromBottom",
        ZoomLevel = "zoomLevel",
        Time = "time",
        MaxSize = "maxSize",
        Precision = "precision",
        PillStyle = "pillStyle",
        ArrivesWhole = "arrivesWhole",
        FoldGlide = "foldGlide",
        FoldFeather = "foldFeather",
        RowFace = "rowFace",
        WholeRows = "wholeRows",
        DiffColors = "diffColors",
        Dialect = "dialect",
        LinkTargets = "linkTargets",
        TextLinks = "textLinks",
        Icon = "icon",
        Fps = "fps",
        Period = "period",
        MaxLabels = "maxLabels",
        MinSizes = "minSizes",
        MinApplies = "minApplies",
        OverlayBelow = "overlayBelow",
        OverlayScrim = "overlayScrim",
        FirstLine = "firstLine",
        ActiveLine = "activeLine",
        Lines = "lines",
    }
}

impl Prop {
    /// Props that only move a value: the host sends them as live values, which change what
    /// the frame draws without a rebuild.
    pub const LIVE: &'static [Prop] = &[Prop::Translate, Prop::Opacity, Prop::Scale, Prop::Rotate, Prop::WFrac, Prop::HFrac];

    pub fn is_live(self) -> bool {
        Self::LIVE.contains(&self)
    }
}

vocabulary! {
    Event {
        Press = "press",
        Hover = "hover",
        Focus = "focus",
        Blur = "blur",
        KeyDown = "keydown",
        Input = "input",
        Submit = "submit",
        Step = "step",
        SetValue = "setvalue",
        Dismiss = "dismiss",
        Drag = "drag",
        ContextMenu = "contextmenu",
        Scroll = "scroll",
        Layout = "layout",
        Load = "load",
        Drop = "drop",
        DropHover = "drophover",
        Place = "place",
        Window = "window",
        DragOut = "dragout",
        Link = "link",
        Select = "select",
        Toggle = "toggle",
        Sort = "sort",
        TimeUpdate = "timeupdate",
        Ended = "ended",
        Error = "error",
        Rows = "rows",
        DoublePress = "doublepress",
        MiddlePress = "middlepress",
        PointerMove = "pointermove",
        FocusWithin = "focuswithin",
        Paste = "paste",
        Action = "action",
        BackgroundPress = "backgroundpress",
        Visible = "visible",
        AtBottom = "atbottom",
        FarFromBottom = "farfrombottom",
        Zoom = "zoom",
        GrowthSettled = "growthsettled",
    }
}

vocabulary! {
    /// Host services an app asks for with `call(op, args)`; each answers `{ ok }` or `{ error, message }`.
    Call {
        WindowUpdate = "windowUpdate",
        WindowFocus = "windowFocus",
        WindowClose = "windowClose",
        WindowMinimize = "windowMinimize",
        WindowInfo = "windowInfo",
        Displays = "displays",
        PopupMenu = "popupMenu",
        PopupResolve = "popupResolve",
        AppMenu = "appMenu",
        Tray = "tray",
        TrayRemove = "trayRemove",
        Notify = "notify",
        NotifyRemove = "notifyRemove",
        NotifyPermission = "notifyPermission",
        Badge = "badge",
        OpenFile = "openFile",
        SaveFile = "saveFile",
        OpenFolder = "openFolder",
        MessageDialog = "messageDialog",
        ClipboardWrite = "clipboardWrite",
        ClipboardRead = "clipboardRead",
        LoginItem = "loginItem",
        KeepAwake = "keepAwake",
        SystemInfo = "systemInfo",
        OpenPath = "openPath",
        ShortcutRegister = "shortcutRegister",
        ShortcutRemove = "shortcutRemove",
        ShortcutOwner = "shortcutOwner",
        JumpList = "jumpList",
        Haptic = "haptic",
        Print = "print",
        PrintPdf = "printPdf",
        CredentialRead = "credentialRead",
        CredentialWrite = "credentialWrite",
        CredentialDelete = "credentialDelete",
        SearchIndex = "searchIndex",
        SearchRemove = "searchRemove",
        AppIcon = "appIcon",
        DockIcon = "dockIcon",
        AppScheme = "appScheme",
        DesktopSetting = "desktopSetting",
        DesktopSettingStop = "desktopSettingStop",
        PrimaryOffer = "primaryOffer",
        PrimaryRead = "primaryRead",
        ClipboardFormats = "clipboardFormats",
        ClipboardReadFormat = "clipboardReadFormat",
        ClipboardClearSecret = "clipboardClearSecret",
        FieldMenuResolve = "fieldMenuResolve",
        WindowAttention = "windowAttention",
        Relaunch = "relaunch",
    }
}

/// The most events a vocabulary holds: a handler mask travels as a JavaScript number, whose
/// integers are exact up to 2^53.
pub const MAX_EVENTS: usize = 53;

impl Event {
    pub fn bit(self) -> u64 {
        1 << self as u64
    }
}

/// An element's handler mask as the transport carries it: the sum of `2 ** id` over its events.
pub fn mask_of(n: f64) -> u64 {
    if n.is_finite() && n >= 0.0 && n < 2f64.powi(MAX_EVENTS as i32) { n as u64 } else { 0 }
}

pub mod answer {
    pub const HANDLED: u32 = 1;
    pub const PREVENTED: u32 = 2;
}

pub fn protocol_ts() -> String {
    fn table(out: &mut String, name: &str, doc: &str, names: impl Iterator<Item = &'static str>) {
        out.push_str(&format!("/** {doc} */\nexport const {name} = {{\n"));
        for (i, n) in names.enumerate() {
            out.push_str(&format!("  {n}: {i},\n"));
        }
        out.push_str("} as const\n\n");
    }
    let mut out = String::from(
        "// Generated from crates/rune-effect/src/protocol.rs: do not edit.\n\
         // Regenerate with `RUNE_EFFECT_BLESS=1 cargo test -p rune-effect protocol`.\n\n",
    );
    table(&mut out, "tags", "Element tags by id.", Tag::ALL.iter().map(|t| t.name()));
    table(&mut out, "props", "Element props by id.", Prop::ALL.iter().map(|p| p.name()));
    table(&mut out, "events", "Events by id (an element's handler mask adds `2 ** id`: the ids pass 31).", Event::ALL.iter().map(|e| e.name()));
    table(&mut out, "calls", "Host services by id, for `call`.", Call::ALL.iter().map(|c| c.name()));
    let live: Vec<String> = Prop::LIVE.iter().map(|p| (*p as u16).to_string()).collect();
    out.push_str(&format!("/** Props sent as live values. */\nexport const liveProps: ReadonlySet<number> = new Set([{}])\n\n", live.join(", ")));
    out.push_str(&format!(
        "/** Bits of a dispatch answer. */\nexport const answer = {{\n  handled: {},\n  prevented: {}\n}} as const\n\n\
         export type TagName = keyof typeof tags\nexport type PropName = keyof typeof props\nexport type EventName = keyof typeof events\nexport type CallName = keyof typeof calls\n",
        answer::HANDLED,
        answer::PREVENTED
    ));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_round_trip_through_names() {
        for (i, p) in Prop::ALL.iter().enumerate() {
            assert_eq!(*p as usize, i);
            assert_eq!(Prop::from_name(p.name()), Some(*p));
            assert_eq!(Prop::from_id(i as u32), Some(*p));
        }
        assert!(Event::ALL.len() <= MAX_EVENTS, "event masks are exact JavaScript integers");
        assert_eq!(mask_of(2f64.powi(40) + 2.0), (1 << 40) | 2);
        assert_eq!(mask_of(-1.0), 0);
    }

    #[test]
    fn protocol_ts_is_in_sync() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packages/ui-rune/src/internal/protocol.ts");
        let want = protocol_ts();
        if std::env::var_os("RUNE_EFFECT_BLESS").is_some() {
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, &want).unwrap();
            return;
        }
        // Checkouts may convert line endings (Windows).
        let got = std::fs::read_to_string(&path).unwrap_or_default().replace("\r\n", "\n");
        assert!(got == want, "{} is stale: run `RUNE_EFFECT_BLESS=1 cargo test -p rune-effect protocol`", path.display());
    }
}
