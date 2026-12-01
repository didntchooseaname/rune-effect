use std::fmt;

use rquickjs::{Ctx, Exception, FromJs as _, Value};

#[derive(Debug, Clone, PartialEq)]
pub enum EngineError {
    Js { message: String, stack: Option<String> },
    Timeout,
    Memory,
    /// A [`crate::Stopper`] stopped the engine.
    Stopped,
    Engine(String),
}

impl EngineError {
    pub(crate) fn from_js(ctx: &Ctx<'_>, e: rquickjs::Error) -> Self {
        if !e.is_exception() {
            return Self::Engine(e.to_string());
        }
        let value = ctx.catch();
        if let Some(ex) = value.as_exception() {
            let message = exception_message(ex);
            if message.contains("out of memory") {
                return Self::Memory;
            }
            return Self::Js { message, stack: ex.stack().filter(|s| !s.is_empty()) };
        }
        Self::Js { message: format!("Uncaught {}", describe(ctx, value)), stack: None }
    }
}

impl fmt::Display for EngineError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Js { message, stack: Some(stack) } => write!(f, "{message}\n{stack}"),
            Self::Js { message, stack: None } => f.write_str(message),
            Self::Timeout => f.write_str("script interrupted: entry budget exceeded"),
            Self::Memory => f.write_str("script stopped: out of memory"),
            Self::Stopped => f.write_str("script stopped: the engine was stopped"),
            Self::Engine(e) => write!(f, "engine error: {e}"),
        }
    }
}

impl std::error::Error for EngineError {}

impl From<rquickjs::Error> for EngineError {
    fn from(e: rquickjs::Error) -> Self {
        Self::Engine(e.to_string())
    }
}

fn exception_message(ex: &Exception<'_>) -> String {
    let name: Option<String> = ex.get("name").ok();
    let message = ex.message().unwrap_or_default();
    match name {
        Some(name) if !name.is_empty() => format!("{name}: {message}"),
        _ => message,
    }
}

pub(crate) fn describe<'js>(ctx: &Ctx<'js>, value: Value<'js>) -> String {
    if let Some(ex) = value.as_exception() {
        let message = exception_message(ex);
        return match ex.stack().filter(|s| !s.is_empty()) {
            Some(stack) => format!("{message}\n{stack}"),
            None => message,
        };
    }
    if let Some(s) = value.as_string() {
        return s.to_string().unwrap_or_default();
    }
    if value.is_object()
        && let Ok(Some(s)) = ctx.json_stringify(value.clone())
        && let Ok(s) = s.to_string()
    {
        return s;
    }
    let string = rquickjs::convert::Coerced::<rquickjs::String<'js>>::from_js(ctx, value).map(|c| c.0);
    string.and_then(|s| s.to_string()).unwrap_or_else(|_| "<unprintable value>".into())
}

