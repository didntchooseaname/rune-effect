//! Spelling for `RuneContent`: suggestions, learning a word and the checker's languages. The
//! checker may read its dictionaries the first time, so these run off the UI thread.

use rune_effect_js::Data;

use super::calls::blocking;
use crate::js::Completer;

fn strings(list: Vec<String>) -> Data {
    Data::List(list.iter().map(|s| Data::str(s)).collect())
}

pub(crate) fn run(op: &str, args: &Data, done: Completer) {
    let word = args.get("word").and_then(Data::as_str).map(str::to_owned);
    match op {
        "suggest" => match word {
            Some(word) => blocking(done, move || Ok(strings(rune::spell::suggest(&word)))),
            None => done.settle(Err("suggest needs a `word`".into())),
        },
        "learn" => match word {
            Some(word) => blocking(done, move || {
                rune::spell::learn(&word);
                Ok(Data::Nil)
            }),
            None => done.settle(Err("learn needs a `word`".into())),
        },
        // Choosing languages only records them: checkers load their dictionaries when next asked.
        "spellSetLanguages" => {
            rune::spell::set_languages(&super::props::strings(args.get("languages")));
            done.settle(Ok(Data::Nil));
        }
        "spellWebDictionaries" => done.settle(web_dictionaries(args)),
        _ => blocking(done, || {
            Ok(Data::map([("available", strings(rune::spell::available_languages())), ("active", strings(rune::spell::languages()))]))
        }),
    }
}

/// The Hunspell dictionaries a page has beside it (`spell/<tag>.aff` and `.dic`).
#[cfg(target_arch = "wasm32")]
fn web_dictionaries(args: &Data) -> Result<Data, String> {
    let tags = super::props::strings(args.get("languages"));
    rune::spell::set_web_dictionaries(&tags.iter().map(String::as_str).collect::<Vec<_>>());
    Ok(Data::Nil)
}

#[cfg(not(target_arch = "wasm32"))]
fn web_dictionaries(_: &Data) -> Result<Data, String> {
    Err("web dictionaries are for the web; natively the system's dictionaries are used".into())
}
