//! iOS remote (APNs) notifications, and Rune's runtime diagnostics: what reaches the app from
//! outside its windows while it listens.

use std::collections::HashMap;
use std::fmt::Write;
use std::sync::{Arc, Weak};

use rune::{Diagnostic, DiagnosticGuard, RemoteNotificationCompletion, RemoteNotificationFetchResult, Tx};
use rune_effect_js::Data;

use super::{Failure, Inbox, number, text};
use crate::HostState;
use crate::protocol::answer;

/// Background pushes waiting for the app to say what it fetched, by id.
#[derive(Default)]
pub(crate) struct Pushes {
    waiting: HashMap<u32, RemoteNotificationCompletion>,
    next: u32,
}

impl Pushes {
    fn hold(&mut self, done: RemoteNotificationCompletion) -> u32 {
        self.next = self.next.wrapping_add(1);
        self.waiting.insert(self.next, done);
        self.next
    }

    fn finish(&mut self, id: u32, result: RemoteNotificationFetchResult) {
        if let Some(done) = self.waiting.remove(&id) {
            done.finish(result);
        }
    }
}

/// `remoteNotifications`: asks APNs for the device token, which comes as a `remotetoken` event.
pub(crate) fn register(tx: &mut Tx) -> Result<Data, Failure> {
    if !cfg!(target_os = "ios") {
        return Err(Failure::Unsupported("only iOS takes remote notifications".into()));
    }
    tx.register_remote_notifications();
    Ok(Data::Nil)
}

/// `remoteNotificationDone { id, result }`, `result` being `newData`, `noData` or `failed`.
pub(crate) fn done(pushes: &mut Pushes, args: &Data) -> Result<Data, Failure> {
    let result = match text(args, "result") {
        Some("newData") => RemoteNotificationFetchResult::NewData,
        Some("failed") => RemoteNotificationFetchResult::Failed,
        _ => RemoteNotificationFetchResult::NoData,
    };
    if let Some(id) = number(args, "id").filter(|n| *n >= 0.0) {
        pushes.finish(id as u32, result);
    }
    Ok(Data::Nil)
}

/// The device token in hex, as push providers take it, or why there is none.
pub(crate) fn token_data(result: Result<Vec<u8>, String>) -> Data {
    match result {
        Ok(token) => {
            let hex = token.iter().fold(String::with_capacity(token.len() * 2), |mut s, b| {
                let _ = write!(s, "{b:02x}");
                s
            });
            Data::map([("token", Data::str(&hex))])
        }
        Err(message) => Data::map([("error", Data::str(&message))]),
    }
}

pub(crate) fn token<S: HostState>(s: &mut S, result: Result<Vec<u8>, String>, tx: &mut Tx) {
    s.effect_ui_mut().system_event("remotetoken", token_data(result), tx);
}

/// A background push, its `userInfo` as JSON. A listener claims it and answers with
/// `remoteNotificationDone`; one nobody claims finishes with no data.
pub(crate) fn notification<S: HostState>(s: &mut S, user_info: String, done: RemoteNotificationCompletion, tx: &mut Tx) {
    let ui = s.effect_ui_mut();
    let id = ui.system.pushes.hold(done);
    let payload = Data::map([("id", Data::Num(id.into())), ("userInfo", Data::str(&user_info))]);
    if ui.system_event("remotenotification", payload, tx) & answer::PREVENTED == 0 {
        ui.system.pushes.finish(id, RemoteNotificationFetchResult::NoData);
    }
}

/// Sends Rune's runtime diagnostics (GPU fallbacks, lost surfaces, shader and image failures) to
/// the app's `diagnostic` listeners while the guard lives.
pub(crate) fn tap(inbox: &Arc<Inbox>) -> DiagnosticGuard {
    let inbox: Weak<Inbox> = Arc::downgrade(inbox);
    rune::tap_diagnostics(move |d| {
        if let Some(inbox) = inbox.upgrade() {
            inbox.event("diagnostic", diagnostic(d));
        }
    })
}

pub(crate) fn diagnostic(d: &Diagnostic) -> Data {
    Data::map([
        ("subsystem", Data::str(d.subsystem().as_str())),
        ("severity", Data::str(d.severity().as_str())),
        ("code", Data::str(d.code().as_str())),
        ("message", Data::str(d.message())),
        ("window", d.window().map_or(Data::Nil, Data::str)),
    ])
}
