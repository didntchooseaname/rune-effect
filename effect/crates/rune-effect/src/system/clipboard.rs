use std::path::PathBuf;
use std::sync::{Arc, Weak};
use std::time::Duration;

use rune::{ClipboardContent, ClipboardImage, ClipboardOffer, ClipboardSubscription, DragItem, DragOutcome, El, PromisedFile, Tx};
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

/// What `clipboardWrite` puts on the clipboard: `text`, `html`, `png` bytes, `files`, and a web
/// `url` (with its `urlTitle`) in the system's link format.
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
    if let Some(url) = text(args, "url") {
        c = match text(args, "urlTitle") {
            Some(title) => c.with_url_and_title(url, title),
            None => c.with_url(url),
        };
        if c.url().is_none() {
            return Err(Failure::Failed(format!("`{url}` isn't a web link: Rune offers no file or script URL as one")));
        }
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
    if let Some(url) = c.url() {
        fields.push(("url", Data::str(url)));
    }
    if let Some(title) = c.url_title() {
        fields.push(("urlTitle", Data::str(title)));
    }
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

/// A `dragFiles` entry: a path, or `{ name, bytes, mime }`, a file written where it is dropped.
pub(crate) fn is_drag_file(v: &Data) -> bool {
    match v {
        Data::Str(_) => true,
        Data::Map(_) => {
            matches!(v.get("name"), Some(Data::Str(n)) if !n.is_empty())
                && matches!(v.get("bytes"), Some(Data::Bytes(_)))
                && matches!(v.get("mime"), None | Some(Data::Nil | Data::Str(_)))
        }
        _ => false,
    }
}

pub(super) enum DragFile {
    Path(PathBuf),
    Made { name: String, bytes: Arc<[u8]>, mime: Option<String> },
}

fn drag_file(v: &Data) -> Option<DragFile> {
    match (v, v.get("name"), v.get("bytes")) {
        (Data::Str(p), _, _) => Some(DragFile::Path(PathBuf::from(&**p))),
        (_, Some(Data::Str(name)), Some(Data::Bytes(bytes))) => {
            let mime = v.get("mime").and_then(Data::as_str).map(str::to_owned);
            Some(DragFile::Made { name: name.to_string(), bytes: bytes.clone(), mime })
        }
        _ => None,
    }
}

/// A web link a drag carries: `(url, title)`.
pub(super) type Link = (String, Option<String>);

/// A `dragUrl`: a link, or `{ url, title }`.
pub(crate) fn is_drag_link(v: &Data) -> bool {
    drag_link(v).is_some()
}

fn drag_link(v: &Data) -> Option<Link> {
    match (v, v.get("url"), v.get("title")) {
        (Data::Str(url), _, _) if !url.is_empty() => Some((url.to_string(), None)),
        (Data::Map(_), Some(Data::Str(url)), None | Some(Data::Nil)) if !url.is_empty() => Some((url.to_string(), None)),
        (Data::Map(_), Some(Data::Str(url)), Some(Data::Str(title))) if !url.is_empty() => {
            Some((url.to_string(), Some(title.to_string())))
        }
        _ => None,
    }
}

pub(super) fn drag_item(files: &[DragFile], link: Option<&Link>) -> DragItem {
    // Rune leaves out a file, script or malformed URL.
    let item = match link {
        Some((url, Some(title))) => DragItem::new().url_with_title(url, title),
        Some((url, None)) => DragItem::new().url(url),
        None => DragItem::new(),
    };
    files.iter().fold(item, |item, f| match f {
        DragFile::Path(p) => item.file(p.clone()),
        DragFile::Made { name, bytes, mime } => {
            let bytes = bytes.clone();
            let file = PromisedFile::bytes(name, move || Ok(bytes.to_vec()));
            item.promised_file(match mime {
                Some(m) => file.mime(m.clone()),
                None => file,
            })
        }
    })
}

/// An element with `dragFiles` or a `dragUrl` drags them out to other apps.
pub(crate) fn drag_out<S: HostState>(mut e: El, id: NodeId, n: &Node) -> El {
    let files: Vec<DragFile> = match n.prop(Prop::DragFiles) {
        Some(Data::List(files)) => files.iter().filter_map(drag_file).collect(),
        _ => Vec::new(),
    };
    let link = n.prop(Prop::DragUrl).and_then(drag_link);
    if files.is_empty() && link.is_none() {
        return e;
    }
    e = e.drag_out(move |_: &S| Some(drag_item(&files, link.as_ref())));
    if n.events & Event::DragOut.bit() != 0 {
        e = e.on_drag_end(move |s: &mut S, o: DragOutcome, tx: &mut Tx| {
            let ui: &mut EffectUi = s.effect_ui_mut();
            ui.dispatch(id, Event::DragOut, Data::map([("outcome", Data::str(outcome(o)))]), tx);
        });
    }
    e
}
