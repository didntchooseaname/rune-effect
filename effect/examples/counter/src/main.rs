fn app() -> rune_effect::App {
    example_counter::app(include_str!(concat!(env!("OUT_DIR"), "/app.js")))
        .bytecode(include_bytes!(concat!(env!("OUT_DIR"), "/app.js.bc")))
}

fn main() {
    rune_effect::run(app());
}

#[cfg(test)]
mod tests;
