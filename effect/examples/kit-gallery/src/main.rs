fn app() -> rune_effect::App {
    rune_effect::bundled_app!("Kit Gallery", (600.0, 520.0))
}

fn main() {
    rune_effect::run(app());
}

#[cfg(test)]
mod tests;
#[cfg(test)]
mod data_tests;
#[cfg(test)]
mod forms_tests;
#[cfg(test)]
mod groups_tests;
#[cfg(test)]
mod menus_tests;
#[cfg(test)]
mod pickers_tests;
