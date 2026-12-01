use super::*;
use crate::engine::intl::number::from_f64;

fn select(tag: &str, kind: &str, options: &Data, values: &[f64]) -> Vec<&'static str> {
    let rules = Rules::new(tag, kind, options).unwrap();
    values.iter().map(|v| rules.select(&from_f64(*v))).collect()
}

#[test]
fn cardinal_and_ordinal_categories() {
    assert_eq!(select("en", "cardinal", &Data::Nil, &[0.0, 1.0, 2.0, 1.5]), ["other", "one", "other", "other"]);
    assert_eq!(
        select("en", "ordinal", &Data::Nil, &[1.0, 2.0, 3.0, 4.0, 11.0, 22.0]),
        ["one", "two", "few", "other", "other", "two"]
    );
    assert_eq!(select("ru", "cardinal", &Data::Nil, &[1.0, 3.0, 5.0, 21.0]), ["one", "few", "many", "one"]);
    assert_eq!(select("fr", "cardinal", &Data::Nil, &[0.0, 1.5, 1_000_000.0]), ["one", "one", "many"]);
    assert_eq!(select("ja", "cardinal", &Data::Nil, &[1.0]), ["other"]);
}

#[test]
fn digit_options_change_the_operands() {
    let fixed = Data::map([("minimumFractionDigits", Data::Num(2.0)), ("maximumFractionDigits", Data::Num(2.0))]);
    assert_eq!(select("en", "cardinal", &fixed, &[1.0]), ["other"]);
    let none = Data::map([("maximumFractionDigits", Data::Num(0.0))]);
    assert_eq!(select("en", "cardinal", &none, &[1.2]), ["one"]);
    assert_eq!(select("en", "cardinal", &Data::Nil, &[f64::NAN, -1.0]), ["other", "one"]);
}

#[test]
fn categories_come_in_spec_order() {
    assert_eq!(Rules::new("ar", "cardinal", &Data::Nil).unwrap().categories(), ["zero", "one", "two", "few", "many", "other"]);
    assert_eq!(Rules::new("en", "ordinal", &Data::Nil).unwrap().categories(), ["one", "two", "few", "other"]);
}
