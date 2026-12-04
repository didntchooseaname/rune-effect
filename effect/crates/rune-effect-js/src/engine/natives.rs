use std::rc::Rc;

use rquickjs::{Ctx, Exception, Function, Object, TypedArray};

use super::{Level, Shared};

pub(crate) fn install<'js>(ctx: &Ctx<'js>, shared: &Rc<Shared>) -> rquickjs::Result<Object<'js>> {
    let rq = Object::new(ctx.clone())?;

    let s = shared.clone();
    rq.set(
        "log",
        Function::new(ctx.clone(), move |level: i32, line: String| {
            let level = match level {
                0 => Level::Debug,
                1 => Level::Log,
                2 => Level::Warn,
                _ => Level::Error,
            };
            s.log(level, &line);
        })?,
    )?;

    let s = shared.clone();
    rq.set("now", Function::new(ctx.clone(), move || s.now())?)?;

    let s = shared.clone();
    rq.set(
        "timerArm",
        Function::new(ctx.clone(), move |id: u32, delay: f64| {
            let due = s.now() + delay.max(0.0);
            s.timers.borrow_mut().arm(id, due);
        })?,
    )?;

    let s = shared.clone();
    rq.set("timerCancel", Function::new(ctx.clone(), move |id: u32| s.timers.borrow_mut().cancel(id))?)?;

    rq.set("utf8Encode", Function::new(ctx.clone(), utf8_encode)?)?;
    rq.set("utf8Decode", Function::new(ctx.clone(), utf8_decode)?)?;
    rq.set("randomBytes", Function::new(ctx.clone(), random_bytes)?)?;

    let s = shared.clone();
    rq.set("locale", Function::new(ctx.clone(), move || s.locale.clone())?)?;
    let s = shared.clone();
    rq.set("languages", Function::new(ctx.clone(), move || s.languages.clone())?)?;

    ctx.globals().set("__rq", rq.clone())?;
    Ok(rq)
}

fn utf8_encode<'js>(ctx: Ctx<'js>, text: rquickjs::String<'js>) -> rquickjs::Result<TypedArray<'js, u8>> {
    // Lone surrogates become U+FFFD.
    let bytes = match text.to_string() {
        Ok(s) => s.into_bytes(),
        Err(_) => String::from_utf16_lossy(&utf16_of(&ctx, &text)?).into_bytes(),
    };
    TypedArray::<u8>::new(ctx, bytes)
}

fn utf8_decode<'js>(ctx: Ctx<'js>, bytes: TypedArray<'js, u8>, fatal: bool, ignore_bom: bool) -> rquickjs::Result<String> {
    let Some(raw) = bytes.as_raw() else {
        return Err(Exception::throw_type(&ctx, "The provided ArrayBuffer is detached"));
    };
    // SAFETY: attached (checked above), copied before any JS runs.
    let mut data: &[u8] = unsafe { raw.as_ref() };
    if !ignore_bom && data.starts_with(&[0xEF, 0xBB, 0xBF]) {
        data = &data[3..];
    }
    if fatal {
        std::str::from_utf8(data)
            .map(str::to_owned)
            .map_err(|_| Exception::throw_type(&ctx, "The encoded data was not valid for encoding utf-8"))
    } else {
        Ok(String::from_utf8_lossy(data).into_owned())
    }
}

fn random_bytes<'js>(ctx: Ctx<'js>, n: usize) -> rquickjs::Result<TypedArray<'js, u8>> {
    let mut buf = vec![0u8; n.min(65536)];
    getrandom::fill(&mut buf).map_err(|e| Exception::throw_internal(&ctx, &format!("getrandom: {e}")))?;
    TypedArray::<u8>::new(ctx, buf)
}

fn utf16_of<'js>(ctx: &Ctx<'js>, text: &rquickjs::String<'js>) -> rquickjs::Result<Vec<u16>> {
    let units: Vec<u16> = ctx
        .eval::<Function, _>("(s) => Array.from({ length: s.length }, (_, i) => s.charCodeAt(i))")?
        .call((text.clone(),))?;
    Ok(units)
}
