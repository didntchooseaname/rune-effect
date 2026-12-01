use std::ops::DerefMut;
use std::rc::Rc;
use std::sync::mpsc::{Sender, channel};
use std::time::Duration;

use rune_effect_js::rquickjs::{self, Ctx, Exception, Function, Object};
use rune_effect_js::{AsyncHandle, Completer, Data, host_fn};
use rusqlite::types::{Value, ValueRef};
use rusqlite::{Connection, OpenFlags, Statement};

use crate::{Args, MAX_SAFE, Table, bad_argument, promise_fn, spawn_thread, sync_fn};

type Work = Box<dyn FnOnce(&mut Connection) -> Result<Data, String> + Send>;
type Job = (Work, Completer);

/// Errors cross as `"SQLITE:<extended code>:<message>"`.
pub(crate) fn sql_error(e: &rusqlite::Error) -> String {
    match e {
        rusqlite::Error::SqliteFailure(err, message) => {
            format!("SQLITE:{}:{}", err.extended_code, message.clone().unwrap_or_else(|| err.to_string()))
        }
        rusqlite::Error::InvalidParameterCount(..) => format!("SQLITE:25:{e}"),
        other => format!("SQLITE:1:{other}"),
    }
}

/// Bigints cross as `{ $bigint: "<decimal>" }` in both directions.
pub(crate) fn to_value(d: &Data) -> Result<Value, String> {
    Ok(match d {
        Data::Nil => Value::Null,
        Data::Bool(b) => Value::Integer(i64::from(*b)),
        Data::Num(n) if n.fract() == 0.0 && n.abs() <= MAX_SAFE => Value::Integer(*n as i64),
        Data::Num(n) => Value::Real(*n),
        Data::Str(s) => Value::Text(s.to_string()),
        Data::Bytes(b) => Value::Blob(b.to_vec()),
        Data::Map(_) => match d.get("$bigint").and_then(Data::as_str) {
            Some(s) => Value::Integer(
                s.parse().map_err(|_| format!("SQLITE:25:bigint parameter {s} is out of the 64-bit range"))?,
            ),
            None => return Err("SQLITE:25:unsupported parameter type: object".into()),
        },
        Data::List(_) => return Err("SQLITE:25:unsupported parameter type: array".into()),
    })
}

pub(crate) fn integer(i: i64, safe: bool) -> Result<Data, String> {
    if safe {
        Ok(Data::map([("$bigint", Data::Str(i.to_string().into()))]))
    } else if (i as f64).abs() <= MAX_SAFE {
        Ok(Data::Num(i as f64))
    } else {
        Err(format!("SQLITE:1:Value is too large to be represented as a JavaScript number: {i}"))
    }
}

pub(crate) fn from_value(v: ValueRef<'_>, safe: bool) -> Result<Data, String> {
    Ok(match v {
        ValueRef::Null => Data::Nil,
        ValueRef::Integer(i) => integer(i, safe)?,
        ValueRef::Real(f) => Data::Num(f),
        ValueRef::Text(t) => Data::Str(String::from_utf8_lossy(t).into()),
        ValueRef::Blob(b) => Data::Bytes(b.into()),
    })
}

struct Query {
    sql: String,
    params: Vec<Value>,
    cached: bool,
    raw: bool,
    safe: bool,
}

fn run_statement(conn: &Connection, stmt: &mut Statement<'_>, q: &Query) -> Result<Data, String> {
    let err = |e: rusqlite::Error| sql_error(&e);
    let expected = stmt.parameter_count();
    if expected != q.params.len() {
        return Err(sql_error(&rusqlite::Error::InvalidParameterCount(q.params.len(), expected)));
    }
    for (i, p) in q.params.iter().enumerate() {
        stmt.raw_bind_parameter(i + 1, p).map_err(err)?;
    }
    let columns: Vec<String> = stmt.column_names().map(str::to_owned).collect();
    let tx = |conn: &Connection| ("tx", Data::Bool(!conn.is_autocommit()));
    if q.raw && columns.is_empty() {
        let changes = stmt.raw_execute().map_err(err)?;
        return Ok(Data::map([
            ("changes", Data::Num(changes as f64)),
            ("lastInsertRowid", integer(conn.last_insert_rowid(), q.safe)?),
            tx(conn),
        ]));
    }
    let mut out = Vec::new();
    let mut rows = stmt.raw_query();
    while let Some(row) = rows.next().map_err(err)? {
        let mut values = Vec::with_capacity(columns.len());
        for i in 0..columns.len() {
            values.push(from_value(row.get_ref(i).map_err(err)?, q.safe)?);
        }
        out.push(Data::List(values));
    }
    drop(rows);
    Ok(Data::map([
        ("columns", Data::List(columns.into_iter().map(|c| Data::Str(c.into())).collect())),
        ("rows", Data::List(out)),
        tx(conn),
    ]))
}

fn query(conn: &Connection, q: &Query) -> Result<Data, String> {
    if q.cached {
        let mut stmt = conn.prepare_cached(&q.sql).map_err(|e| sql_error(&e))?;
        let result = run_statement(conn, stmt.deref_mut(), q);
        if result.is_err() {
            stmt.discard();
        }
        result
    } else {
        let mut stmt = conn.prepare(&q.sql).map_err(|e| sql_error(&e))?;
        run_statement(conn, &mut stmt, q)
    }
}

struct OpenOptions {
    filename: String,
    readonly: bool,
    cache_size: usize,
    busy_timeout: Duration,
    wal: bool,
}

fn open(o: &OpenOptions) -> rusqlite::Result<Connection> {
    let mode = if o.readonly {
        OpenFlags::SQLITE_OPEN_READ_ONLY
    } else {
        OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE
    };
    let conn =
        Connection::open_with_flags(&o.filename, mode | OpenFlags::SQLITE_OPEN_URI | OpenFlags::SQLITE_OPEN_NO_MUTEX)?;
    conn.busy_timeout(o.busy_timeout)?;
    conn.set_prepared_statement_cache_capacity(o.cache_size);
    if o.wal && !o.readonly {
        conn.query_row("PRAGMA journal_mode = WAL", [], |_| Ok(()))?;
    }
    Ok(conn)
}

fn backup(conn: &Connection, path: &str) -> rusqlite::Result<Data> {
    let mut dst = Connection::open(path)?;
    let backup = rusqlite::backup::Backup::new(conn, &mut dst)?;
    backup.run_to_completion(1024, Duration::ZERO, None)?;
    let p = backup.progress();
    Ok(Data::map([
        ("totalPages", Data::Num(f64::from(p.pagecount))),
        ("remainingPages", Data::Num(f64::from(p.remaining))),
    ]))
}

fn submit(db: &Sender<Job>, work: Work, done: Completer) {
    if let Err(e) = db.send((work, done)) {
        e.0.1.reject("SQLITE:21:the database is closed");
    }
}

pub(crate) fn install<'js>(ctx: &Ctx<'js>, handle: &AsyncHandle) -> rquickjs::Result<Object<'js>> {
    let o = Object::new(ctx.clone())?;
    let dbs: Rc<Table<Sender<Job>>> = Rc::default();

    let (h, d) = (handle.clone(), dbs.clone());
    // open(filename, { readonly, cacheSize, busyTimeout, wal }) -> { id, ready: Promise }
    o.set(
        "open",
        Function::new(
            ctx.clone(),
            host_fn(move |ctx, args| {
                let a = Args(args.0.iter().map(Data::from_js).collect());
                let options = (|| -> Result<_, String> {
                    let opts = a.get(1);
                    let num = |k: &str| match opts.get(k) {
                        Some(Data::Num(n)) if n.is_finite() && *n >= 0.0 => Some(*n),
                        _ => None,
                    };
                    Ok(OpenOptions {
                        filename: a.str(0, "filename")?,
                        readonly: opts.get("readonly").and_then(Data::as_bool).unwrap_or(false),
                        cache_size: num("cacheSize").map_or(200, |n| n as usize),
                        busy_timeout: Duration::from_millis(num("busyTimeout").map_or(5000, |n| n as u64)),
                        wal: opts.get("wal").and_then(Data::as_bool).unwrap_or(true),
                    })
                })()
                .map_err(|e| Exception::throw_type(&ctx, &e))?;
                let (tx, rx) = channel::<Job>();
                let id = d.insert(tx);
                let (promise, ready) = h.promise(&ctx)?;
                let started = spawn_thread("sqlite", move || {
                    let mut conn = match open(&options) {
                        Ok(c) => c,
                        Err(e) => return ready.reject(sql_error(&e)),
                    };
                    ready.resolve(Data::Nil);
                    for (work, done) in rx.iter() {
                        let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| work(&mut conn)));
                        done.settle(outcome.unwrap_or_else(|_| Err("SQLITE:1:the statement panicked".into())));
                    }
                });
                if let Err(e) = started {
                    d.remove(id);
                    return Err(Exception::throw_message(&ctx, &e));
                }
                let out = Object::new(ctx.clone())?;
                out.set("id", id)?;
                out.set("ready", promise)?;
                Ok(out.into_value())
            }),
        )?,
    )?;

    let d = dbs.clone();
    // query(id, sql, params, { cached, raw, safeIntegers }) -> { columns, rows, tx } | { changes, lastInsertRowid, tx }
    o.set(
        "query",
        promise_fn(ctx, handle, move |a| {
            let db = d.with(a.id(0)?, |tx| tx.clone())?;
            let params = match a.get(2) {
                Data::List(items) => items.iter().map(to_value).collect::<Result<Vec<_>, _>>()?,
                Data::Nil => Vec::new(),
                _ => return Err(bad_argument("params must be an array")),
            };
            let flags = a.get(3);
            let flag = |k: &str| flags.get(k).and_then(Data::as_bool).unwrap_or(false);
            let q = Query {
                sql: a.str(1, "sql")?,
                params,
                cached: flag("cached"),
                raw: flag("raw"),
                safe: flag("safeIntegers"),
            };
            Ok(move |done: Completer| submit(&db, Box::new(move |conn: &mut Connection| query(conn, &q)), done))
        })?,
    )?;

    let d = dbs.clone();
    o.set(
        "exec",
        promise_fn(ctx, handle, move |a| {
            let db = d.with(a.id(0)?, |tx| tx.clone())?;
            let sql = a.str(1, "sql")?;
            Ok(move |done: Completer| {
                let work = move |conn: &mut Connection| {
                    conn.execute_batch(&sql).map_err(|e| sql_error(&e))?;
                    Ok(Data::map([("tx", Data::Bool(!conn.is_autocommit()))]))
                };
                submit(&db, Box::new(work), done)
            })
        })?,
    )?;

    let d = dbs.clone();
    o.set(
        "backup",
        promise_fn(ctx, handle, move |a| {
            let db = d.with(a.id(0)?, |tx| tx.clone())?;
            let path = a.str(1, "destination")?;
            Ok(move |done: Completer| {
                submit(&db, Box::new(move |conn: &mut Connection| backup(conn, &path).map_err(|e| sql_error(&e))), done)
            })
        })?,
    )?;

    o.set(
        "close",
        sync_fn(ctx, move |a| {
            dbs.remove(a.id(0)?);
            Ok(Data::Nil)
        })?,
    )?;
    Ok(o)
}

#[cfg(test)]
#[path = "sqlite_tests.rs"]
mod tests;
