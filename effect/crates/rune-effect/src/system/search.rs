use std::sync::Arc;
use std::time::{Duration, UNIX_EPOCH};

use rune::{SpotlightError, SpotlightItem};
use rune_effect_js::Data;

use super::{Failure, Inbox, bytes, number, strings, text};

/// `{ id, title, domain, description, keywords, contentType, thumbnail, thumbnailUrl, expires }`,
/// `thumbnail` as PNG bytes and `expires` in milliseconds since 1970.
pub(crate) fn item(d: &Data) -> SpotlightItem {
    let mut item = SpotlightItem::new(text(d, "id").unwrap_or_default(), text(d, "title").unwrap_or_default());
    if let Some(domain) = text(d, "domain") {
        item = item.domain(domain);
    }
    if let Some(description) = text(d, "description") {
        item = item.description(description);
    }
    item = item.keywords(strings(d, "keywords"));
    if let Some(kind) = text(d, "contentType") {
        item = item.content_type(kind);
    }
    if let Some(png) = bytes(d, "thumbnail") {
        item = item.thumbnail_png(png);
    }
    if let Some(url) = text(d, "thumbnailUrl") {
        item = item.thumbnail_url(url);
    }
    if let Some(ms) = number(d, "expires") {
        item = item.expiration(UNIX_EPOCH + Duration::from_secs_f64(ms.max(0.0) / 1000.0));
    }
    item
}

pub(crate) fn failure(e: SpotlightError) -> Failure {
    match e {
        SpotlightError::Unsupported => Failure::Unsupported("this platform has no Spotlight index".into()),
        SpotlightError::Invalid(m) | SpotlightError::Failed(m) => Failure::Failed(m),
    }
}

/// `{ ids }` takes those items out, `{ domain }` a domain's, and neither every item.
pub(crate) fn remove(spec: &Data) -> Result<(), Failure> {
    let ids = strings(spec, "ids");
    let removed = match text(spec, "domain") {
        _ if !ids.is_empty() => rune::spotlight_delete(ids),
        Some(domain) => rune::spotlight_delete_domain(domain),
        None => rune::spotlight_delete_all(),
    };
    removed.map_err(failure)
}

/// Replaces `domain`'s items with `items`, answering `token` once the index has them.
pub(crate) fn replace(domain: &str, items: &[Data], token: u32, inbox: &Arc<Inbox>) {
    let items: Vec<SpotlightItem> = items.iter().map(item).collect();
    let answer = inbox.clone();
    let sent = rune::spotlight_replace_domain_then(domain, &items, move |done| {
        answer.reply(token, done.map(|()| Data::Nil).map_err(failure));
    });
    if let Err(e) = sent {
        inbox.reply(token, Err(failure(e)));
    }
}
