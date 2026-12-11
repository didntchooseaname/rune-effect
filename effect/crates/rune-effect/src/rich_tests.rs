use rune::{Key, KeyEvent, Mods};

use crate::tests::{js, runtime, settle};

/// `txt(id, parent, s)` adds a text node.
const TXT: &str = "const txt = (id, parent, s) => { r.createText(id, s); r.insert(parent, id, -1) };\n";

fn info(rt: &rune::Runtime<crate::EffectUi>, key: &str) -> rune::ElementInfo {
    rt.elements().into_iter().find(|e| e.key.as_deref() == Some(key)).unwrap_or_else(|| panic!("no `{key}`"))
}

fn key(rt: &mut rune::Runtime<crate::EffectUi>, key: Key) {
    rt.key(KeyEvent { key, mods: Mods::default() });
    settle(rt);
}

#[test]
fn spans_style_their_ranges_of_one_text() {
    let rt = runtime(&format!(
        r##"{TXT}el(1, "text", 0, {{ id: "line", w: 300, underline: true }}, []);
        txt(2, 1, "Plain, ");
        el(3, "span", 1, {{ weight: "bold", color: "accent", strike: true }}, []);
        txt(4, 3, "bold");
        txt(5, 1, " and ");
        el(6, "span", 1, {{ mono: true, fill: "#ffd60a", dir: "ltr", family: "mono", features: "'zero' 1" }}, []);
        txt(7, 6, "code0");"##
    ));
    let text = info(&rt, "line").text.unwrap_or_default();
    assert_eq!(text.replace(['\u{2066}', '\u{2069}'], ""), "Plain, bold and code0");
    assert!(text.contains("\u{2066}code0\u{2069}"), "the left-to-right span is isolated: {text:?}");
    assert!(rt.elements().iter().all(|e| e.key.as_deref() != Some("ru3")), "a span is part of its text, not an element");
}

#[test]
fn a_span_with_a_press_handler_is_a_link_that_enter_presses() {
    let mut rt = runtime(&format!(
        r#"{TXT}el(1, "text", 0, {{ id: "line", w: 300 }}, []);
        txt(2, 1, "Read the ");
        el(3, "span", 1, {{ color: "accent", underline: true, label: "Documentation" }}, ["press"]);
        txt(4, 3, "docs");
        txt(5, 1, " or ");
        el(6, "span", 1, {{ href: "https://example.com/" }}, []);
        txt(7, 6, "the site");"#
    ));
    assert!(rt.accessibility_json().to_string().contains("Documentation"), "the link is named");
    key(&mut rt, Key::Tab);
    key(&mut rt, Key::Enter);
    assert_eq!(js(&rt, "log.filter((e) => e.event === 'press').map((e) => e.id).join(',')"), "3");
    key(&mut rt, Key::Tab);
    key(&mut rt, Key::Enter);
    assert_eq!(rt.take_url_requests(), ["https://example.com/"], "a link without a handler opens its href");
}

#[test]
fn highlights_mark_ranges_and_matches_without_moving_the_text() {
    let rt = runtime(&format!(
        r##"{TXT}el(1, "text", 0, {{ id: "plain", w: 300 }}, []);
        txt(2, 1, "Dark mode follows the system's dark setting");
        el(3, "text", 0, {{ id: "marked", w: 300, highlightText: {{ text: "DARK", color: "#ffd60a" }},
          highlights: [{{ start: 0, end: 4, color: "accent", fg: "white" }}] }}, []);
        txt(4, 3, "Dark mode follows the system's dark setting");"##
    ));
    assert_eq!(info(&rt, "plain").rect[2..], info(&rt, "marked").rect[2..]);
}

#[test]
fn a_pill_span_draws_as_one_chip_of_its_text() {
    let narrow = |pill: &str| {
        let rt = runtime(&format!(
            r##"{TXT}el(1, "text", 0, {{ id: "line", w: 300 }}, []);
            txt(2, 1, "ask ");
            el(3, "span", 1, {{ {pill} }}, []);
            txt(4, 3, "@reviewer");
            txt(5, 1, " to look");"##
        ));
        info(&rt, "line")
    };
    let (plain, pill) = (narrow(""), narrow(r##"pillStyle: { fill: "#0000ff40", color: "accent" }"##));
    let text = pill.text.unwrap_or_default();
    assert!(text.contains("\u{2068}@reviewer\u{2069}"), "the chip's label is isolated: {text:?}");
    assert_eq!(Some(text.replace(['\u{2068}', '\u{2069}'], "")), plain.text, "the label stays text");
    assert_eq!(pill.rect[2], 300.0);
    assert!(crate::style::check(crate::protocol::Prop::PillStyle, &rune_effect_js::Data::map([("glow", rune_effect_js::Data::str("red"))])).is_err());
}

#[test]
fn utf16_highlight_offsets_land_on_characters() {
    let rich = {
        let rt = runtime(&format!(
            r#"{TXT}el(1, "text", 0, {{ id: "emoji", w: 300, highlights: [{{ start: 2, end: 4 }}] }}, []);
            txt(2, 1, "\u{{1f600}}ab");"#
        ));
        info(&rt, "emoji").text
    };
    assert_eq!(rich.as_deref(), Some("\u{1f600}ab"));
}

#[test]
fn decorations_cover_their_own_text_in_utf16_offsets() {
    use rune::{DecorationLine, DecorationStyle};
    use rune_effect_js::Data;
    let env = crate::style::Env {
        dark: false,
        reduced_motion: false,
        increased_contrast: false,
        palette: crate::style::default_palette(),
        text: rune::tok::type_::BODY,
        text_scale: 1.0,
    };
    let wavy = Data::map([("line", Data::str("underline")), ("style", Data::str("wavy")), ("start", Data::Num(2.0))]);
    let through = Data::map([("line", Data::str("line-through")), ("color", Data::str("accent")), ("thickness", Data::Num(2.0))]);
    let got = super::decorations(&Data::List(vec![wavy, through]), "\u{1f600}ab", 10, &env);
    assert_eq!(got.len(), 2);
    assert_eq!(got[0].range(), 14..16, "after the two UTF-16 units of the emoji, past the 10 bytes before");
    assert_eq!((got[0].decoration_line(), got[0].decoration_style()), (DecorationLine::Underline, DecorationStyle::Wavy));
    assert_eq!(got[1].range(), 10..16);
    assert_eq!(got[1].decoration_color(), env.color("accent"));
    let rt = runtime(&format!(
        r##"{TXT}el(1, "text", 0, {{ id: "line", w: 300, textDecoration: {{ line: "overline", style: "dotted" }} }}, []);
        txt(2, 1, "Spelled ");
        el(3, "span", 1, {{ textDecoration: [{{ line: "underline", style: "wavy", color: "#ff0000" }}] }}, []);
        txt(4, 3, "wrnog");
        el(5, "input", 0, {{ id: "field", w: 200, value: "draft", textDecoration: {{ line: "underline", style: "dashed", end: 3 }} }}, []);"##
    ));
    assert_eq!(info(&rt, "line").text.as_deref(), Some("Spelled wrnog"));
    assert_eq!(info(&rt, "field").rect[2], 200.0);
    let bad = |v: Data| assert!(crate::style::check(crate::protocol::Prop::TextDecoration, &v).is_err(), "took {v:?}");
    bad(Data::map([("style", Data::str("wavy"))]));
    bad(Data::map([("line", Data::str("strike"))]));
    bad(Data::map([("line", Data::str("underline")), ("weight", Data::Num(2.0))]));
}
