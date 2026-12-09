use std::sync::Arc;

use rune::credentials::{Credential, CredentialError, Credentials};
use rune::{UserPresenceError, UserPresenceOptions, UserPresenceResult};
use rune_effect_js::Data;

use super::{Failure, Inbox, flag, text};
use crate::protocol::Call as Op;

fn failure(e: CredentialError) -> Failure {
    let message = e.to_string();
    match e {
        CredentialError::Unsupported => Failure::Unsupported(message),
        CredentialError::Denied => Failure::Denied(message),
        CredentialError::Empty | CredentialError::Invalid | CredentialError::Failed(_) => Failure::Failed(message),
    }
}

fn found(c: Credential) -> Data {
    let mut fields = vec![("account", Data::str(c.account())), ("secret", Data::Bytes(c.secret().into()))];
    if let Ok(text) = std::str::from_utf8(c.secret()) {
        fields.push(("text", Data::str(text)));
    }
    Data::map(fields)
}

/// `credentialRead`, `credentialWrite` (`{ service, account, secret }`, the secret as text or
/// bytes) and `credentialDelete` on the platform's store: the Keychain, Credential Manager or
/// the Secret Service, and an in-memory store for headless runs. The store blocks and may ask
/// the person, so the call runs off the UI thread and answers `token`.
pub(crate) fn call(op: Op, args: &Data, token: u32, inbox: &Arc<Inbox>) {
    let service = text(args, "service").unwrap_or_default().to_owned();
    let account = text(args, "account").unwrap_or_default().to_owned();
    let secret = match args.get("secret") {
        Some(Data::Str(s)) => Some(s.as_bytes().to_vec()),
        Some(Data::Bytes(b)) => Some(b.to_vec()),
        _ => None,
    };
    let (store, inbox) = (Credentials::system(), inbox.clone());
    let work = move || {
        let outcome = match (op, secret) {
            (Op::CredentialWrite, Some(secret)) => store.write(&service, &account, &secret).map(|()| Data::Nil).map_err(failure),
            (Op::CredentialWrite, None) => Err(Failure::Failed("`secret` must be text or bytes".into())),
            (Op::CredentialDelete, _) => store.delete(&service).map(|()| Data::Nil).map_err(failure),
            _ => store.read(&service).map(|c| c.map_or(Data::Nil, found)).map_err(failure),
        };
        inbox.reply(token, outcome);
    };
    #[cfg(not(target_arch = "wasm32"))]
    std::thread::spawn(work);
    #[cfg(target_arch = "wasm32")]
    work();
}

/// `userPresence { reason, cancel, allowDeviceCredential }`.
pub(crate) fn presence_options(args: &Data) -> UserPresenceOptions {
    let mut o = UserPresenceOptions::new(text(args, "reason").unwrap_or_default());
    if let Some(cancel) = text(args, "cancel") {
        o = o.cancel(cancel);
    }
    if let Some(allow) = flag(args, "allowDeviceCredential") {
        o = o.allow_device_credential(allow);
    }
    o
}

/// How the biometric or device lock prompt ended: `verified`, `cancelled`, `notEnrolled` or
/// `lockedOut`. Where there is no prompt it fails as unsupported.
pub(crate) fn presence(result: UserPresenceResult) -> Result<Data, Failure> {
    let outcome = match result {
        Ok(()) => "verified",
        Err(UserPresenceError::Cancelled) => "cancelled",
        Err(UserPresenceError::NotEnrolled) => "notEnrolled",
        Err(UserPresenceError::LockedOut) => "lockedOut",
        Err(UserPresenceError::Unavailable) => return Err(Failure::Unsupported("this platform can't verify the person".into())),
        Err(e) => return Err(Failure::Failed(e.to_string())),
    };
    Ok(Data::str(outcome))
}
