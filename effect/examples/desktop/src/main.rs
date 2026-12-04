#[cfg(not(target_arch = "wasm32"))]
fn app() -> rune_effect::App {
    example_desktop::app(include_str!(concat!(env!("OUT_DIR"), "/app.js")))
        .bytecode(include_bytes!(concat!(env!("OUT_DIR"), "/app.js.bc")))
        .natives(std::rc::Rc::new(rune_effect_platform::install))
}

// The web build starts from `lib.rs`.
#[cfg(target_arch = "wasm32")]
fn main() {}

#[cfg(not(target_arch = "wasm32"))]
fn main() {
    rune_effect::run(app());
}

#[cfg(test)]
mod tests;
