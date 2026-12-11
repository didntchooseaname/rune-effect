use std::path::PathBuf;
use std::sync::{Arc, Weak};
use std::time::Duration;

use rune::{ClipboardContent, ClipboardImage, ClipboardOffer, ClipboardSubscription, DragItem, DragOutcome, El, Tx};
use rune_effect_js::Data;

use super::{Failure, Inbox, number, strings, text};
use crate::protocol::{Event, Prop};
use crate::tree::{Node, NodeId};
use crate::{EffectUi, HostState};

/// What a `clipboardWrite` asks for.
pub(crate) enum Write {
    Content(ClipboardContent),
    /// Content with formats of the app's own (`formats`: MIME type to bytes).
    Offer(ClipboardOffer),
    /// Text kept out of clipboard histories and cleared after the duration (`secret`, in ms).
    Secret(String, Duration),
}

pub(crate) fn write(args: &Data) -> Result<Write, Failure> {
    if let Some(ms) = number(args, "secret") {
        let text = text(args, "text").unwrap_or_default().to_owned();
        return Ok(Write::Secret(text, Duration::from_secs_f64(ms.max(0.0) / 1000.0)));
    }
    let content = content(args)?;
    let Some(Data::Map(formats)) = args.get("formats") else { return Ok(Write::Content(content)) };
    let mut offer = ClipboardOffer::from_content(&content);
    for (mime, value) in formats {
        match value {
            Data::Bytes(b) => offer = offer.mime(mime.to_string(), b.to_vec()),
            Data::Str(s) => offer = offer.mime(mime.to_string(), s.as_bytes().to_vec()),
            other => return Err(Failure::Failed(format!("format `{mime}` must be bytes or a string, got {}", other.kind()))),
        }
    }
    Ok(Write::Offer(offer))
}

/// What `clipboardWrite` puts on the clipboard: `text`, `html`, `png` bytes and `files`.
fn content(args: &Data) -> Result<ClipboardContent, Failure> {
    let mut c = ClipboardContent::new(text(args, "text").unwrap_or_default());
    if let Some(html) = text(args, "html") {
        c = c.with_html(html);
    }
    match args.get("png") {
        Some(Data::Bytes(png)) => {
            let image = ClipboardImage::from_png(png.clone()).ok_or_else(|| Failure::Failed("the image isn't a PNG".into()))?;
            c = c.with_image(image);
        }
        None | Some(Data::Nil) => {}
        Some(other) => return Err(Failure::Failed(format!("`png` must be bytes, got {}", other.kind()))),
    }
    let files = strings(args, "files");
    if !files.is_empty() {
        c = c.with_files(files.into_iter().map(PathBuf::from));
    }
    Ok(c)
}

pub(crate) fn data(c: &ClipboardContent) -> Data {
    let mut fields = vec![("text", Data::str(c.text()))];
    if let Some(html) = c.html() {
        fields.push(("html", Data::str(html)));
    }
    if let Some(image) = c.image() {
        let (w, h) = image.size();
        fields.push(("png", Data::Bytes(image.png().into())));
        fields.push(("width", Data::Num(w.into())));
        fields.push(("height", Data::Num(h.into())));
    }
    fields.push(("files", Data::List(c.files().iter().map(|p| Data::str(&p.to_string_lossy())).collect())));
    fields.push(("types", Data::List(c.offered_types().iter().map(|t| Data::str(t)).collect())));
    Data::map(fields)
}

/// `{ revision }`: the OS clipboard's change counter where the system keeps one (Windows,
/// macOS, iOS, Android, and Linux while a watch runs), `null` elsewhere. Reading it never reads the
/// clipboard.
pub(crate) fn revision() -> Data {
    Data::map([("revision", rune::clipboard::revision().map_or(Data::Nil, |r| Data::Num(r as f64)))])
}

/// Sends each change of the OS clipboard to the app's `clipboardchange` listeners while the
/// subscription lives. The platform watcher runs only while one is held.
pub(crate) fn watch(inbox: &Arc<Inbox>) -> ClipboardSubscription {
    let inbox: Weak<Inbox> = Arc::downgrade(inbox);
    rune::clipboard::on_changed(move || {
        if let Some(inbox) = inbox.upgrade() {
            inbox.event("clipboardchange", revision());
        }
    })
}

fn outcome(o: DragOutcome) -> &'static str {
    match o {
        DragOutcome::Copied => "copied",
        DragOutcome::Moved => "moved",
        DragOutcome::Linked => "linked",
        DragOutcome::NotAccepted => "notaccepted",
        DragOutcome::Escaped => "escaped",
        _ => "cancelled",
    }
}

/// An element with `dragFiles` drags those files out to other apps.
pub(crate) fn drag_out<S: HostState>(mut e: El, id: NodeId, n: &Node) -> El {
    let Some(Data::List(paths)) = n.prop(Prop::DragFiles) else { return e };
    let paths: Vec<PathBuf> = paths.iter().filter_map(|p| p.as_str().map(PathBuf::from)).collect();
    if paths.is_empty() {
        return e;
    }
    e = e.drag_out(move |_: &S| Some(paths.iter().cloned().fold(DragItem::new(), DragItem::file)));
    if n.events & Event::DragOut.bit() != 0 {
        e = e.on_drag_end(move |s: &mut S, o: DragOutcome, tx: &mut Tx| {
            let ui: &mut EffectUi = s.effect_ui_mut();
            ui.dispatch(id, Event::DragOut, Data::map([("outcome", Data::str(outcome(o)))]), tx);
        });
    }
    e
}
