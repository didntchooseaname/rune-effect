//! `RuneContent.find`: rune-kit's search folding (case, width and accents) over a text.

use rune_effect_js::Data;
use rune_kit::search::Fold;

use super::props::utf16_of;

/// `{ text, query, language? }` to the matches' `[start, end]` in UTF-16 indices.
pub(crate) fn find(args: &Data) -> Result<Data, String> {
    let text = args.get("text").and_then(Data::as_str).ok_or("find needs a `text`")?;
    let query = args.get("query").and_then(Data::as_str).unwrap_or("");
    let fold = args.get("language").and_then(Data::as_str).map_or_else(Fold::default, Fold::for_language);
    if query.trim().is_empty() {
        return Ok(Data::List(Vec::new()));
    }
    let ranges = fold.find(text, query).into_iter().map(|r| {
        let at = |b: usize| Data::Num(utf16_of(text, b) as f64);
        Data::List(vec![at(r.start), at(r.end)])
    });
    Ok(Data::List(ranges.collect()))
}

/// Where `query` shows in `text`, in bytes: exactly (`sensitive`), as a person expects
/// (`folded`: case, width and accents), or ignoring ASCII case.
#[cfg(feature = "code")]
pub(crate) fn matches(text: &str, query: &str, case: Option<&str>) -> Vec<std::ops::Range<usize>> {
    if query.is_empty() {
        return Vec::new();
    }
    match case {
        Some("sensitive") => text.match_indices(query).map(|(at, m)| at..at + m.len()).collect(),
        Some("folded") => Fold::default().find(text, query),
        _ => {
            let (text, query) = (text.to_ascii_lowercase(), query.to_ascii_lowercase());
            text.match_indices(&query).map(|(at, m)| at..at + m.len()).collect()
        }
    }
}
