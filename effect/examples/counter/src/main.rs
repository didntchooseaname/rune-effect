static APP: &str = include_str!(concat!(env!("OUT_DIR"), "/app.js"));

fn app() -> rune_effect::App {
    rune_effect::App::new("Effect Counter", (420.0, 320.0), APP)
}

fn main() {
    rune_effect::run(app());
}

#[cfg(test)]
mod tests;
