use std::sync::Arc;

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

impl Data {
    /// How deep a value converts from JavaScript; deeper values become `Nil`.
    pub const MAX_DEPTH: usize = 32;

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
}
