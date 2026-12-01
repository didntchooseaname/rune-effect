use rune::{App, Env};

use crate::tests::{bundle, js, settle};
use crate::{ClockMode, Options};

#[test]
fn a_clipboard_read_waits_for_the_first_view_and_resolves_its_text() {
    let body = r#"r.copy("hello");
        globalThis.pasted = "pending";
        r.paste().then((text) => { pasted = text }, (e) => { pasted = "error: " + e.message });"#;
    let mut app = crate::App::new("test", (200.0, 100.0), bundle(body));
    app.options = Options { clock: ClockMode::Manual, ..Options::default() };
    let mut rt = App::new(crate::spec(app)).headless_runtime((200.0, 100.0), Env::new(false, 1.0));
    let clipboard = rune::clipboard::memory();
    rt.use_clipboard(&clipboard);
    settle(&mut rt);
    assert_eq!(js(&rt, "pasted"), "hello");
}
