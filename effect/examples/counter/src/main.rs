fn app() -> rune_effect::App {
    rune_effect::bundled_app!("Effect Counter", (420.0, 320.0)).natives(std::rc::Rc::new(rune_effect_platform::install))
}

fn main() {
    rune_effect::run(app());
}

#[cfg(test)]
mod tests;
