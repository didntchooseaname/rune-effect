//! Host calls `RuneContent` makes (`__rune.content(op, node, args)`): seeking media, formatting
//! rich text, carets, spelling, search, zoom, diagrams as SVG, recording, audio streams and clips,
//! and image headers.

use rune::Tx;
use rune_effect_js::Data;

use crate::EffectUi;
use crate::js::Completer;
use crate::tree::NodeId;

pub(crate) struct Call {
    pub(crate) op: String,
    pub(crate) id: Option<NodeId>,
    pub(crate) args: Data,
    pub(crate) done: Completer,
}

fn node(id: Option<NodeId>) -> Result<NodeId, String> {
    id.ok_or_else(|| "the element isn't drawn".to_owned())
}

pub(crate) fn run(ui: &mut EffectUi, call: Call, tx: &mut Tx) {
    let Call { op, id, args, done } = call;
    let result = match op.as_str() {
        "format" => node(id).and_then(|id| super::rich_text::run_format(ui, id, &args, tx)),
        "carets" => node(id).and_then(|id| super::editor::carets(ui, id, &args)),
        "readAnchor" => match node(id) {
            Ok(id) => return read_anchor(ui, id, done, tx),
            Err(e) => Err(e),
        },
        "probeImage" => return probe_image(&args, done),
        #[cfg(feature = "code")]
        "editDiff" => node(id).and_then(|id| super::diff::edit(ui, id, &args)),
        #[cfg(feature = "markdown")]
        "findMarkdown" => super::markdown::find(&args),
        #[cfg(feature = "mermaid")]
        "mermaidSvg" => super::mermaid::svg(ui, &args),
        #[cfg(feature = "media")]
        "seek" => node(id).and_then(|id| super::media::seek(&mut ui.content, id, &args)),
        #[cfg(feature = "media")]
        "pictureInPicture" => node(id).and_then(|id| super::media::picture_in_picture(&ui.content, id, &args)),
        #[cfg(feature = "media")]
        "probeMedia" => return super::media::probe(&args, done),
        #[cfg(feature = "media")]
        "recordStart" | "recordStop" | "recordCancel" | "recordStatus" => return super::recording::run(&mut ui.content, &op, &args, done),
        #[cfg(feature = "media")]
        "audioOpen" | "audioInputOpen" | "audioClipOpen" | "voiceOpen" | "audioPush" | "audioControl" | "audioStatus" | "audioRead" | "audioClose" => {
            return super::pcm::run(&mut ui.content.pcm, &op, &args, done);
        }
        #[cfg(feature = "kit")]
        "find" => super::search::find(&args),
        #[cfg(feature = "kit")]
        "zoom" => node(id).and_then(|id| super::zoom::command(ui, id, &args, tx)),
        #[cfg(feature = "spell")]
        "suggest" | "learn" | "spellLanguages" | "spellSetLanguages" | "spellWebDictionaries" => return super::spell::run(&op, &args, done),
        other => Err(format!("`{other}` isn't available in this build of rune-effect")),
    };
    done.settle(result);
}

/// Where a virtual list stands, read once Rune has laid it out: `{ key, offset }`, the key of
/// the row that anchors it and that row's top in points below the viewport's, or nothing.
fn read_anchor(ui: &EffectUi, id: NodeId, done: Completer, tx: &mut Tx) {
    let key = ui.bridge.tree.borrow().get(id).map(|n| crate::render::key_of(n, id));
    let Some(key) = key else { return done.settle(Err("the element isn't drawn".into())) };
    tx.read_anchor_erased(key, move |_, anchor, _| {
        let at = anchor.map_or(Data::Nil, |(key, offset)| Data::map([("key", Data::str(&key)), ("offset", Data::Num(offset.into()))]));
        done.settle(Ok(at));
    });
}

/// The most of a file `probeImage` reads: headers and their metadata sit at its start.
const PROBE_BYTES: u64 = 4 << 20;

/// `RuneContent.probeImage`: the pixel size of `{ bytes }` or the file at `{ path }` from its
/// header, without decoding it; upright as well when the header says how it is turned.
fn probe_image(args: &Data, done: Completer) {
    let bytes = match args.get("bytes") {
        Some(Data::Bytes(b)) => Some(b.clone()),
        _ => None,
    };
    let path = args.get("path").and_then(Data::as_str).map(str::to_owned);
    blocking(done, move || {
        let bytes: std::sync::Arc<[u8]> = match (bytes, path) {
            (Some(b), _) => b,
            (None, Some(path)) => {
                use std::io::Read;
                let mut head = Vec::new();
                std::fs::File::open(&path).and_then(|f| f.take(PROBE_BYTES).read_to_end(&mut head)).map_err(|e| format!("{path}: {e}"))?;
                head.into()
            }
            (None, None) => return Err("probeImage needs `bytes` or a `path`".into()),
        };
        let info = rune::probe_raster(&bytes, rune::ImageLimits::new()).map_err(|e| e.to_string())?;
        let [w, h] = info.encoded_size;
        let [uw, uh] = info.upright_size.unwrap_or(info.encoded_size);
        Ok(Data::map([
            ("width", Data::Num(w.into())),
            ("height", Data::Num(h.into())),
            ("uprightWidth", Data::Num(uw.into())),
            ("uprightHeight", Data::Num(uh.into())),
            ("orientationKnown", Data::Bool(info.upright_size.is_some())),
        ]))
    });
}

/// Runs `job` off the UI thread natively (it may read files); on the web there is no thread to
/// move it to and nothing it does blocks.
pub(crate) fn blocking(done: Completer, job: impl FnOnce() -> Result<Data, String> + Send + 'static) {
    #[cfg(not(target_arch = "wasm32"))]
    rune_effect_js::spawn_blocking(move || done.settle(job()));
    #[cfg(target_arch = "wasm32")]
    done.settle(job());
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "calls_tests.rs"]
mod tests;
