//! ECMA-402 natives over ICU4X compiled data, wrapped into the `Intl` classes by `intl.js`.

mod collator;
mod datetime;
mod list;
mod locale;
mod number;
mod parts;
mod plural;
mod relative;
mod unit;
mod zone;

use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use rquickjs::function::Rest;
use rquickjs::{Array, Ctx, Exception, Function, IntoJs, Object, Value};

use crate::Data;
use crate::host_fn;

pub(crate) const SCRIPT: &str = include_str!("intl.js");

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Error {
    Range(String),
    Type(String),
}

pub(crate) fn range(message: impl Into<String>) -> Error {
    Error::Range(message.into())
}

pub(crate) fn data_error(e: impl std::fmt::Display) -> Error {
    Error::Range(format!("locale data unavailable: {e}"))
}

/// Either a pending JS exception or an `Intl` error still to be thrown.
pub(crate) enum Fail {
    Js(rquickjs::Error),
    Intl(Error),
}

impl From<rquickjs::Error> for Fail {
    fn from(e: rquickjs::Error) -> Self {
        Self::Js(e)
    }
}

impl From<Error> for Fail {
    fn from(e: Error) -> Self {
        Self::Intl(e)
    }
}

pub(crate) type Out<'js> = Result<Value<'js>, Fail>;

/// Formatter instances keyed by their resolved locale and options.
pub(crate) struct Cache<T> {
    items: Vec<Rc<T>>,
    keys: HashMap<String, u32>,
}

impl<T> Default for Cache<T> {
    fn default() -> Self {
        Self { items: Vec::new(), keys: HashMap::new() }
    }
}

impl<T> Cache<T> {
    pub(crate) fn id(&mut self, key: String, make: impl FnOnce() -> Result<T, Error>) -> Result<u32, Error> {
        if let Some(&id) = self.keys.get(&key) {
            return Ok(id);
        }
        let id = u32::try_from(self.items.len()).map_err(|_| range("too many formatters"))?;
        self.items.push(Rc::new(make()?));
        self.keys.insert(key, id);
        Ok(id)
    }

    pub(crate) fn get(&self, id: u32) -> Result<Rc<T>, Error> {
        self.items.get(id as usize).cloned().ok_or_else(|| Error::Type("not an initialized Intl object".into()))
    }
}

pub(crate) struct State {
    pub(crate) locale: String,
    pub(crate) time_zone: String,
    pub(crate) zones: zone::Zones,
    pub(crate) dtf: RefCell<Cache<datetime::DateFormat>>,
    pub(crate) nf: RefCell<Cache<number::NumberFormat>>,
    pub(crate) pr: RefCell<Cache<plural::Rules>>,
    pub(crate) col: RefCell<Cache<collator::Collation>>,
    pub(crate) lf: RefCell<Cache<list::ListFormat>>,
    pub(crate) rtf: RefCell<Cache<relative::RelativeFormat>>,
}

impl State {
    pub(crate) fn new(locale: &str, time_zone: Option<&str>) -> Self {
        let zones = zone::Zones::new();
        let locale = locale::parse(locale).map(|l| l.to_string()).unwrap_or_else(|_| "en-US".into());
        let time_zone = time_zone
            .map(str::to_owned)
            .or_else(zone::system)
            .and_then(|z| zones.resolve(&z).ok())
            .map(|z| z.id)
            .unwrap_or_else(|| "UTC".into());
        Self {
            locale,
            time_zone,
            zones,
            dtf: RefCell::default(),
            nf: RefCell::default(),
            pr: RefCell::default(),
            col: RefCell::default(),
            lf: RefCell::default(),
            rtf: RefCell::default(),
        }
    }
}

/// Installs the natives as `rq.intl`; `intl.js` must run before `rq` is deleted.
pub(crate) fn install<'js>(ctx: &Ctx<'js>, rq: &Object<'js>, state: Rc<State>) -> rquickjs::Result<()> {
    let n = Natives { ctx: ctx.clone(), obj: Object::new(ctx.clone())?, state };
    locale::install(&n)?;
    datetime::install(&n)?;
    number::install(&n)?;
    plural::install(&n)?;
    collator::install(&n)?;
    list::install(&n)?;
    relative::install(&n)?;
    rq.set("intl", n.obj)
}

pub(crate) struct Natives<'js> {
    ctx: Ctx<'js>,
    obj: Object<'js>,
    state: Rc<State>,
}

impl<'js> Natives<'js> {
    pub(crate) fn def<F>(&self, name: &str, f: F) -> rquickjs::Result<()>
    where
        F: for<'a> Fn(&Ctx<'a>, &State, Args<'a>) -> Out<'a> + 'static,
    {
        let state = self.state.clone();
        let func = Function::new(
            self.ctx.clone(),
            host_fn(move |ctx, args| match f(&ctx, &state, Args(args)) {
                Ok(v) => Ok(v),
                Err(Fail::Js(e)) => Err(e),
                Err(Fail::Intl(Error::Range(m))) => Err(Exception::throw_range(&ctx, &m)),
                Err(Fail::Intl(Error::Type(m))) => Err(Exception::throw_type(&ctx, &m)),
            }),
        )?;
        self.obj.set(name, func)
    }
}

pub(crate) struct Args<'js>(Rest<Value<'js>>);

impl<'js> Args<'js> {
    pub(crate) fn value(&self, i: usize) -> Option<&Value<'js>> {
        self.0.0.get(i).filter(|v| !v.is_undefined() && !v.is_null())
    }

    pub(crate) fn str(&self, i: usize) -> Result<String, Error> {
        self.opt_str(i).ok_or_else(|| Error::Type(format!("argument {i} must be a string")))
    }

    pub(crate) fn opt_str(&self, i: usize) -> Option<String> {
        self.value(i).and_then(Value::as_string).map(string_of)
    }

    pub(crate) fn num(&self, i: usize) -> Result<f64, Error> {
        self.value(i).and_then(Value::as_number).ok_or_else(|| Error::Type(format!("argument {i} must be a number")))
    }

    pub(crate) fn id(&self, i: usize) -> Result<u32, Error> {
        let n = self.num(i)?;
        if n >= 0.0 && n <= f64::from(u32::MAX) && n.fract() == 0.0 {
            Ok(n as u32)
        } else {
            Err(Error::Type("bad handle".into()))
        }
    }

    pub(crate) fn data(&self, i: usize) -> Data {
        self.value(i).map(Data::from_js).unwrap_or_default()
    }

    pub(crate) fn strings(&self, i: usize) -> Result<Vec<String>, Error> {
        let Some(array) = self.value(i).and_then(Value::as_array) else {
            return Err(Error::Type(format!("argument {i} must be an array")));
        };
        array
            .iter::<Value>()
            .map(|v| {
                v.ok().as_ref().and_then(Value::as_string).map(string_of).ok_or_else(|| Error::Type("expected strings".into()))
            })
            .collect()
    }
}

/// Converts a JS string; lone surrogates become U+FFFD.
pub(crate) fn string_of(s: &rquickjs::String<'_>) -> String {
    s.to_string_lossy().unwrap_or_default()
}

pub(crate) fn js<'js>(ctx: &Ctx<'js>, value: impl IntoJs<'js>) -> Out<'js> {
    Ok(value.into_js(ctx)?)
}

pub(crate) fn js_strings<'js>(ctx: &Ctx<'js>, items: impl IntoIterator<Item = impl AsRef<str>>) -> Out<'js> {
    let a = Array::new(ctx.clone())?;
    for (i, s) in items.into_iter().enumerate() {
        a.set(i, s.as_ref())?;
    }
    Ok(a.into_value())
}

/// Reads an option from a `Data` map as a string.
pub(crate) fn opt<'a>(options: &'a Data, key: &str) -> Option<&'a str> {
    options.get(key).and_then(Data::as_str)
}

pub(crate) fn opt_num(options: &Data, key: &str) -> Option<f64> {
    match options.get(key) {
        Some(Data::Num(n)) if n.is_finite() => Some(*n),
        _ => None,
    }
}

/// A `-u-nu` numbering system from an option value.
pub(crate) fn numbering_system(
    nu: &str,
) -> Result<icu_locale_core::preferences::extensions::unicode::keywords::NumberingSystem, Error> {
    icu_locale_core::extensions::unicode::Value::try_from_str(nu)
        .ok()
        .and_then(|v| v.try_into().ok())
        .ok_or_else(|| range(format!("Invalid numberingSystem : {nu}")))
}

pub(crate) fn opt_bool(options: &Data, key: &str) -> Option<bool> {
    match options.get(key) {
        Some(Data::Bool(b)) => Some(*b),
        _ => None,
    }
}
