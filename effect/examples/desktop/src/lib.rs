/// The desktop example, shared by the desktop binary and the web build (`bun run web desktop`).
pub fn app(bundle: &'static str) -> rune_effect::App {
    rune_effect::App::new("Effect Desktop", (460.0, 300.0), bundle)
}

/// Starts Rune in the page's `<canvas id=…>`, or a full-window canvas without one. The page
/// runs the app's TypeScript itself (`@effect/ui-rune/web`).
#[cfg(target_arch = "wasm32")]
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn start(canvas: Option<String>) {
    rune_effect::run(rune_effect::App { canvas, ..app("") });
}
