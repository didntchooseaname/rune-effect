#[test]
fn equal_values_share_one_leak() {
    let a = super::str("'tnum' 1").unwrap();
    let b = super::str(&String::from("'tnum' 1")).unwrap();
    assert!(std::ptr::eq(a, b));
    let i = super::icon("<path d=\"M0 0h4v4H0z\"/>", 24.0).unwrap();
    let j = super::icon("<path d=\"M0 0h4v4H0z\"/>", 24.0).unwrap();
    assert!(std::ptr::eq(i, j));
    assert_eq!(i.view, 24.0);
    let svg = super::icon("<svg viewBox=\"0 0 8 4\"><path d=\"M0 0h8v4H0z\"/></svg>", 24.0).unwrap();
    assert_eq!(svg.view, 0.0, "a root svg names its own view box");
}

#[test]
fn equal_keyframes_share_one_leak() {
    let beats = || vec![rune::Beat::new(0.0), rune::Beat::new(0.5).opacity(0.5)];
    let a = super::beats(beats()).unwrap();
    let b = super::beats(beats()).unwrap();
    assert!(std::ptr::eq(a, b));
    assert_eq!(a.len(), 2);
}
