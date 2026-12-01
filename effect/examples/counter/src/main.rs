static APP: &str = include_str!(concat!(env!("OUT_DIR"), "/app.js"));

fn app() -> rune_effect::App {
    example_counter::app(APP)
}

fn main() {
    rune_effect::run(app());
}

#[cfg(test)]
mod tests;
