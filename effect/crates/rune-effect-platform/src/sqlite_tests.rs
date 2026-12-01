use super::*;

fn conn() -> Connection {
    open(&OpenOptions {
        filename: ":memory:".into(),
        readonly: false,
        cache_size: 8,
        busy_timeout: Duration::from_millis(10),
        wal: true,
    })
    .unwrap()
}

fn q(sql: &str, params: Vec<Value>, raw: bool, safe: bool) -> Query {
    Query { sql: sql.into(), params, cached: true, raw, safe }
}

#[test]
fn parameters_convert_to_sqlite_values() {
    assert_eq!(to_value(&Data::Nil).unwrap(), Value::Null);
    assert_eq!(to_value(&Data::Bool(true)).unwrap(), Value::Integer(1));
    assert_eq!(to_value(&Data::Num(42.0)).unwrap(), Value::Integer(42));
    assert_eq!(to_value(&Data::Num(1.5)).unwrap(), Value::Real(1.5));
    assert_eq!(to_value(&Data::Num(1e300)).unwrap(), Value::Real(1e300));
    assert_eq!(to_value(&Data::str("x")).unwrap(), Value::Text("x".into()));
    assert_eq!(to_value(&Data::Bytes(vec![1, 2].into())).unwrap(), Value::Blob(vec![1, 2]));
    let big = Data::map([("$bigint", Data::str("9223372036854775807"))]);
    assert_eq!(to_value(&big).unwrap(), Value::Integer(i64::MAX));
    let too_big = Data::map([("$bigint", Data::str("9223372036854775808"))]);
    assert!(to_value(&too_big).unwrap_err().starts_with("SQLITE:25:"));
    assert!(to_value(&Data::map([("other", Data::Nil)])).is_err());
    assert!(to_value(&Data::List(vec![])).is_err());
}

#[test]
fn integers_beyond_the_safe_range_need_bigints() {
    assert_eq!(integer(5, false).unwrap(), Data::Num(5.0));
    assert_eq!(integer(5, true).unwrap(), Data::map([("$bigint", Data::str("5"))]));
    assert!(integer(9_007_199_254_740_993, false).unwrap_err().contains("too large"));
    assert_eq!(from_value(ValueRef::Null, false).unwrap(), Data::Nil);
    assert_eq!(from_value(ValueRef::Real(0.5), false).unwrap(), Data::Num(0.5));
    assert_eq!(from_value(ValueRef::Text(b"hi"), false).unwrap(), Data::str("hi"));
    assert_eq!(from_value(ValueRef::Blob(&[7]), false).unwrap(), Data::Bytes(vec![7].into()));
}

#[test]
fn statements_return_rows_or_changes() {
    let c = conn();
    query(&c, &q("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT UNIQUE)", vec![], true, false)).unwrap();
    let insert = query(&c, &q("INSERT INTO t (name) VALUES (?)", vec![Value::Text("a".into())], true, false)).unwrap();
    assert_eq!(insert.get("changes"), Some(&Data::Num(1.0)));
    assert_eq!(insert.get("lastInsertRowid"), Some(&Data::Num(1.0)));
    assert_eq!(insert.get("tx"), Some(&Data::Bool(false)));
    let rows = query(&c, &q("SELECT id, name FROM t", vec![], false, true)).unwrap();
    assert_eq!(rows.get("columns"), Some(&Data::List(vec![Data::str("id"), Data::str("name")])));
    assert_eq!(
        rows.get("rows"),
        Some(&Data::List(vec![Data::List(vec![Data::map([("$bigint", Data::str("1"))]), Data::str("a")])]))
    );
    c.execute_batch("BEGIN").unwrap();
    let inside = query(&c, &q("SELECT 1", vec![], false, false)).unwrap();
    assert_eq!(inside.get("tx"), Some(&Data::Bool(true)));
}

#[test]
fn errors_carry_extended_codes() {
    let c = conn();
    c.execute_batch("CREATE TABLE t (name TEXT UNIQUE); INSERT INTO t VALUES ('a');").unwrap();
    let dup = query(&c, &q("INSERT INTO t VALUES (?)", vec![Value::Text("a".into())], true, false)).unwrap_err();
    assert!(dup.starts_with("SQLITE:2067:UNIQUE constraint failed: t.name"), "{dup}");
    let count = query(&c, &q("SELECT ?", vec![], false, false)).unwrap_err();
    assert!(count.starts_with("SQLITE:25:"), "{count}");
    let syntax = query(&c, &q("SELEKT", vec![], false, false)).unwrap_err();
    assert!(syntax.starts_with("SQLITE:1:"), "{syntax}");
    // A failed cached statement must not poison the cache for the next call.
    assert!(query(&c, &q("SELECT ?", vec![Value::Integer(1)], false, false)).is_ok());
}

#[test]
fn backups_copy_every_page() {
    let c = conn();
    c.execute_batch("CREATE TABLE t (x); INSERT INTO t VALUES (1), (2);").unwrap();
    let path = std::env::temp_dir().join(format!("rune-platform-backup-{}.sqlite", std::process::id()));
    let progress = backup(&c, &path.to_string_lossy()).unwrap();
    assert_eq!(progress.get("remainingPages"), Some(&Data::Num(0.0)));
    let copy = Connection::open(&path).unwrap();
    let n: i64 = copy.query_row("SELECT count(*) FROM t", [], |r| r.get(0)).unwrap();
    assert_eq!(n, 2);
    drop(copy);
    let _ = std::fs::remove_file(path);
}
