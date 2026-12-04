use std::cell::{Cell, RefCell};

use rune::Cx;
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
    languages: Vec<String>,
    locale: Option<String>,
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
            languages: cx.system_languages().to_vec(),
            locale: cx.locale().map(str::to_owned),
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
            ("languages", languages),
            ("locale", self.locale.as_deref().map_or(Data::Nil, Data::str)),
        ])
    }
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
