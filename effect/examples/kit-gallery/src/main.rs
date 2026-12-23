fn app() -> rune_effect::App {
    rune_effect::bundled_app!("Kit Gallery", (600.0, 520.0)).natives(std::rc::Rc::new(rune_effect_platform::install))
}

fn main() {
    rune_effect::run(app());
}

#[cfg(test)]
mod tests;
#[cfg(test)]
mod content_tests;
#[cfg(test)]
mod data_tests;
#[cfg(test)]
mod dates_tests;
#[cfg(test)]
mod forms_tests;
#[cfg(test)]
mod groups_tests;
#[cfg(test)]
mod layout_tests;
#[cfg(test)]
mod menus_tests;
#[cfg(test)]
mod motion_tests;
#[cfg(test)]
mod overlays_tests;
#[cfg(test)]
mod pickers_tests;
#[cfg(test)]
mod surface_tests;
