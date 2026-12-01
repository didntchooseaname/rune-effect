use std::sync::Arc;

use rquickjs::{Array, Ctx, IntoJs, Object, TypedArray, Value};

#[derive(Clone, Debug, PartialEq, Default)]
pub enum Data {
    #[default]
    Nil,
    Bool(bool),
    Num(f64),
    Str(Arc<str>),
    Bytes(Arc<[u8]>),
    List(Vec<Data>),
    Map(Vec<(Arc<str>, Data)>),
}

const MAX_DEPTH: usize = 32;

impl Data {
    pub fn str(s: &str) -> Self {
        Self::Str(s.into())
    }

    pub fn map(fields: impl IntoIterator<Item = (&'static str, Data)>) -> Self {
        Self::Map(fields.into_iter().map(|(k, v)| (Arc::from(k), v)).collect())
    }

    pub fn as_f32(&self) -> Option<f32> {
        match self {
            Self::Num(n) if n.is_finite() => Some(*n as f32),
            _ => None,
        }
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            Self::Str(s) => Some(s),
            _ => None,
        }
    }

    pub fn as_bool(&self) -> Option<bool> {
        match self {
            Self::Bool(b) => Some(*b),
            Self::Nil => Some(false),
            _ => None,
        }
    }

    pub fn get(&self, key: &str) -> Option<&Data> {
        match self {
            Self::Map(fields) => fields.iter().find(|(k, _)| &**k == key).map(|(_, v)| v),
            _ => None,
        }
    }

    pub fn kind(&self) -> &'static str {
        match self {
            Self::Nil => "nil",
            Self::Bool(_) => "boolean",
            Self::Num(_) => "number",
            Self::Str(_) => "string",
            Self::Bytes(_) => "bytes",
            Self::List(_) => "array",
            Self::Map(_) => "object",
        }
    }

    pub fn from_js(value: &Value<'_>) -> Self {
        from_js(value, 0)
    }
}

fn from_js(value: &Value<'_>, depth: usize) -> Data {
    if depth > MAX_DEPTH {
        return Data::Nil;
    }
    if let Some(b) = value.as_bool() {
        return Data::Bool(b);
    }
    if let Some(n) = value.as_number() {
        return Data::Num(n);
    }
    if let Some(s) = value.as_string() {
        return s.to_string().map(|s| Data::Str(s.into())).unwrap_or(Data::Nil);
    }
    if let Some(bytes) = value.as_object().and_then(|o| TypedArray::<u8>::from_object(o.clone()).ok())
        && let Some(raw) = bytes.as_raw()
    {
        // SAFETY: attached (checked by as_raw), copied before any JS runs.
        return Data::Bytes(Arc::from(unsafe { raw.as_ref() }));
    }
    if let Some(a) = value.as_array() {
        return Data::List(a.iter::<Value>().filter_map(Result::ok).map(|v| from_js(&v, depth + 1)).collect());
    }
    if let Some(o) = value.as_object()
        && !value.is_function()
    {
        let mut fields = Vec::new();
        for (k, v) in o.props::<String, Value>().flatten() {
            fields.push((Arc::from(k.as_str()), from_js(&v, depth + 1)));
        }
        return Data::Map(fields);
    }
    Data::Nil
}

impl<'js> IntoJs<'js> for &Data {
    fn into_js(self, ctx: &Ctx<'js>) -> rquickjs::Result<Value<'js>> {
        Ok(match self {
            Data::Nil => Value::new_undefined(ctx.clone()),
            Data::Bool(b) => Value::new_bool(ctx.clone(), *b),
            Data::Num(n) => Value::new_number(ctx.clone(), *n),
            Data::Str(s) => rquickjs::String::from_str(ctx.clone(), s)?.into_value(),
            Data::Bytes(b) => TypedArray::<u8>::new_copy(ctx.clone(), &b[..])?.into_value(),
            Data::List(items) => {
                let a = Array::new(ctx.clone())?;
                for (i, item) in items.iter().enumerate() {
                    a.set(i, item)?;
                }
                a.into_value()
            }
            Data::Map(fields) => {
                let o = Object::new(ctx.clone())?;
                for (k, v) in fields {
                    o.set(&**k, v)?;
                }
                o.into_value()
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{ClockMode, Engine, EngineOptions};

    #[test]
    fn values_round_trip_through_the_engine() {
        let e = Engine::new(EngineOptions { clock: ClockMode::Manual, ..Default::default() }).unwrap();
        let data = e
            .enter(|ctx| {
                let v: Value = ctx.eval("({ a: 1, b: [true, 'x', null], c: { d: 2.5 } })")?;
                Ok(Data::from_js(&v))
            })
            .unwrap();
        assert_eq!(data.get("a"), Some(&Data::Num(1.0)));
        assert_eq!(data.get("b"), Some(&Data::List(vec![Data::Bool(true), Data::str("x"), Data::Nil])));
        assert_eq!(data.get("c").and_then(|c| c.get("d")), Some(&Data::Num(2.5)));
        let json: String = e
            .enter(|ctx| {
                let v = (&data).into_js(ctx)?;
                ctx.json_stringify(v).map(|s| s.unwrap().to_string().unwrap())
            })
            .unwrap();
        assert_eq!(json, r#"{"a":1,"b":[true,"x",null],"c":{"d":2.5}}"#);
    }

    #[test]
    fn bytes_cross_as_uint8_arrays() {
        let e = Engine::new(EngineOptions { clock: ClockMode::Manual, ..Default::default() }).unwrap();
        let back: String = e
            .enter(|ctx| {
                let v: Value = ctx.eval("new Uint8Array([104, 105])")?;
                let data = Data::from_js(&v);
                assert_eq!(data, Data::Bytes(Arc::from(&b"hi"[..])));
                let f: rquickjs::Function = ctx.eval("(b) => b instanceof Uint8Array ? new TextDecoder().decode(b) : 'no'")?;
                f.call(((&data).into_js(ctx)?,))
            })
            .unwrap();
        assert_eq!(back, "hi");
    }
}
