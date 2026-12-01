fn app() -> rune_effect::App {
    rune_effect::bundled_app!("Effect Counter", (420.0, 320.0))
}

fn main() {
    rune_effect::run(app());
}

#[cfg(test)]
mod tests;
