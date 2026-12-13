use std::cell::{Cell, RefCell};

use rune::{
    Cx, DisplayFeature, DisplayFeatureKind, DisplayFeatureOcclusion, DisplayFeatureOrientation, DisplayFeatureState, EdrHeadroom,
    RenderTier,
};
use rune_effect_js::Data;

/// The system settings a view reads, as the app's `system` event carries them.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Snapshot {
    dark: bool,
    reduced_motion: bool,
    reduced_transparency: bool,
    increased_contrast: bool,
    text_scale: f32,
    scale: f32,
    accent: String,
    focus: String,
    selection: String,
    languages: Vec<String>,
    locale: Option<String>,
    /// Folds and hinges across the main window.
    features: Vec<DisplayFeature>,
    /// What draws the main window, once settled.
    tier: Option<RenderTier>,
}

impl Snapshot {
    pub(crate) fn read<S>(cx: &Cx<S>) -> Self {
        Self {
            dark: cx.system_dark(),
            reduced_motion: cx.system_reduced_motion(),
            reduced_transparency: cx.system_reduced_transparency(),
            increased_contrast: cx.system_increased_contrast(),
            text_scale: cx.system_text_scale(),
            scale: cx.env().scale,
            accent: cx.accent().hex(),
            focus: cx.focus_color().hex(),
            selection: cx.selection_color().hex(),
            languages: cx.system_languages().to_vec(),
            locale: cx.locale().map(str::to_owned),
            features: cx.display_features().to_vec(),
            tier: cx.render_tier(),
        }
    }

    fn data(&self) -> Data {
        let languages = Data::List(self.languages.iter().map(|l| Data::str(l)).collect());
        Data::map([
            ("dark", Data::Bool(self.dark)),
            ("reducedMotion", Data::Bool(self.reduced_motion)),
            ("reducedTransparency", Data::Bool(self.reduced_transparency)),
            ("increasedContrast", Data::Bool(self.increased_contrast)),
            ("textScale", Data::Num(self.text_scale.into())),
            ("scale", Data::Num(self.scale.into())),
            ("accent", Data::str(&self.accent)),
            ("focusColor", Data::str(&self.focus)),
            ("selectionColor", Data::str(&self.selection)),
            ("languages", languages),
            ("locale", self.locale.as_deref().map_or(Data::Nil, Data::str)),
            ("displayFeatures", Data::List(self.features.iter().map(feature).collect())),
            ("renderTier", self.tier.map_or(Data::Nil, |t| Data::str(tier(t)))),
        ])
    }
}

/// `hardwareGpu`, `softwareGpu` (a software rasterizer behind the GPU API, such as WARP or
/// lavapipe) or `softwareCpu` (Rune's CPU painter).
pub(crate) fn tier(t: RenderTier) -> &'static str {
    match t {
        RenderTier::SoftwareCpu => "softwareCpu",
        RenderTier::SoftwareGpu => "softwareGpu",
        _ => "hardwareGpu",
    }
}

/// `{ x, y, width, height, kind: fold | hinge, orientation, state: flat | halfOpened, occluding,
/// separating }`, in the window's points.
pub(crate) fn feature(f: &DisplayFeature) -> Data {
    let [x, y, width, height] = f.bounds.map(|v| Data::Num(v.into()));
    let kind = match f.kind {
        DisplayFeatureKind::Hinge => "hinge",
        _ => "fold",
    };
    let orientation = match f.orientation {
        DisplayFeatureOrientation::Horizontal => "horizontal",
        _ => "vertical",
    };
    let state = match f.state {
        DisplayFeatureState::HalfOpened => "halfOpened",
        _ => "flat",
    };
    Data::map([
        ("x", x),
        ("y", y),
        ("width", width),
        ("height", height),
        ("kind", Data::str(kind)),
        ("orientation", Data::str(orientation)),
        ("state", Data::str(state)),
        ("occluding", Data::Bool(f.occlusion == DisplayFeatureOcclusion::Full)),
        ("separating", Data::Bool(f.separating)),
    ])
}

/// The last snapshot the main window's view took, and whether the app has heard it.
#[derive(Default)]
pub(crate) struct Seen {
    last: RefCell<Option<Snapshot>>,
    changed: Cell<bool>,
}

impl Seen {
    /// Keeps `now`; true when it differs from the last one.
    pub(crate) fn observe(&self, now: Snapshot) -> bool {
        let mut last = self.last.borrow_mut();
        if last.as_ref() == Some(&now) {
            return false;
        }
        *last = Some(now);
        self.changed.set(true);
        true
    }

    /// The snapshot to send, once per change.
    pub(crate) fn take_change(&self) -> Option<Data> {
        self.changed.replace(false).then(|| self.info())
    }

    pub(crate) fn info(&self) -> Data {
        self.last.borrow().as_ref().map_or(Data::Nil, Snapshot::data)
    }
}

/// The display's extended dynamic range headroom, read only while the app listens: reading it
/// has Rune watch the display and redraw as the headroom moves.
#[derive(Default)]
pub(crate) struct Edr {
    on: Cell<bool>,
    last: Cell<Option<EdrHeadroom>>,
    changed: Cell<bool>,
}

impl Edr {
    pub(crate) fn listen(&self, on: bool) {
        self.on.set(on);
        self.last.set(None);
    }

    /// Reads the headroom while the app listens; true when it changed.
    pub(crate) fn observe<S>(&self, cx: &Cx<S>) -> bool {
        if !self.on.get() {
            return false;
        }
        let now = cx.edr_headroom();
        if self.last.replace(Some(now)) == Some(now) {
            return false;
        }
        self.changed.set(true);
        true
    }

    /// `{ current, potential, reference }`, once per change: multiples of SDR white the display
    /// shows now, can reach, and holds in a reference mode.
    pub(crate) fn take_change(&self) -> Option<Data> {
        let edr = self.last.get().filter(|_| self.changed.replace(false))?;
        Some(Data::map([
            ("current", Data::Num(edr.current.into())),
            ("potential", Data::Num(edr.potential.into())),
            ("reference", edr.reference.map_or(Data::Nil, |r| Data::Num(r.into()))),
        ]))
    }
}
