use std::num::NonZeroU32;
use std::sync::Arc;

use ring::{aead, digest, hkdf, hmac, pbkdf2};
use rune_effect_js::rquickjs::{self, Ctx, Object};
use rune_effect_js::{AsyncHandle, Data};

use crate::{Args, bad_argument, pool_fn, sync_fn};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Hash {
    Sha1,
    Sha256,
    Sha384,
    Sha512,
}

/// Effect's `Digest.Algorithm` names.
pub(crate) fn hash(name: &str) -> Result<Hash, String> {
    match name {
        "SHA-1" => Ok(Hash::Sha1),
        "SHA-256" => Ok(Hash::Sha256),
        "SHA-384" => Ok(Hash::Sha384),
        "SHA-512" => Ok(Hash::Sha512),
        other => Err(bad_argument(format!("unsupported hash {other:?}"))),
    }
}

impl Hash {
    fn digest(self) -> &'static digest::Algorithm {
        match self {
            Self::Sha1 => &digest::SHA1_FOR_LEGACY_USE_ONLY,
            Self::Sha256 => &digest::SHA256,
            Self::Sha384 => &digest::SHA384,
            Self::Sha512 => &digest::SHA512,
        }
    }

    fn hmac(self) -> hmac::Algorithm {
        match self {
            Self::Sha1 => hmac::HMAC_SHA1_FOR_LEGACY_USE_ONLY,
            Self::Sha256 => hmac::HMAC_SHA256,
            Self::Sha384 => hmac::HMAC_SHA384,
            Self::Sha512 => hmac::HMAC_SHA512,
        }
    }

    fn hkdf(self) -> hkdf::Algorithm {
        match self {
            Self::Sha1 => hkdf::HKDF_SHA1_FOR_LEGACY_USE_ONLY,
            Self::Sha256 => hkdf::HKDF_SHA256,
            Self::Sha384 => hkdf::HKDF_SHA384,
            Self::Sha512 => hkdf::HKDF_SHA512,
        }
    }

    fn pbkdf2(self) -> pbkdf2::Algorithm {
        match self {
            Self::Sha1 => pbkdf2::PBKDF2_HMAC_SHA1,
            Self::Sha256 => pbkdf2::PBKDF2_HMAC_SHA256,
            Self::Sha384 => pbkdf2::PBKDF2_HMAC_SHA384,
            Self::Sha512 => pbkdf2::PBKDF2_HMAC_SHA512,
        }
    }
}

pub(crate) fn sha(h: Hash, data: &[u8]) -> Vec<u8> {
    digest::digest(h.digest(), data).as_ref().to_vec()
}

pub(crate) fn mac(h: Hash, key: &[u8], data: &[u8]) -> Vec<u8> {
    hmac::sign(&hmac::Key::new(h.hmac(), key), data).as_ref().to_vec()
}

struct Len(usize);

impl hkdf::KeyType for Len {
    fn len(&self) -> usize {
        self.0
    }
}

pub(crate) fn hkdf_derive(h: Hash, secret: &[u8], salt: &[u8], info: &[u8], length: usize) -> Result<Vec<u8>, String> {
    let prk = hkdf::Salt::new(h.hkdf(), salt).extract(secret);
    let info = [info];
    let okm = prk.expand(&info, Len(length)).map_err(|_| bad_argument("length is too large for HKDF"))?;
    let mut out = vec![0u8; length];
    okm.fill(&mut out).map_err(|_| bad_argument("length is too large for HKDF"))?;
    Ok(out)
}

pub(crate) fn pbkdf2_derive(h: Hash, secret: &[u8], salt: &[u8], iterations: NonZeroU32, length: usize) -> Vec<u8> {
    let mut out = vec![0u8; length];
    pbkdf2::derive(h.pbkdf2(), iterations, salt, secret, &mut out);
    out
}

/// Effect's `Aead.Algorithm` names ring implements.
pub(crate) fn cipher(name: &str) -> Result<&'static aead::Algorithm, String> {
    match name {
        "aes128Gcm" => Ok(&aead::AES_128_GCM),
        "aes256Gcm" => Ok(&aead::AES_256_GCM),
        "chacha20Poly1305" => Ok(&aead::CHACHA20_POLY1305),
        other => Err(bad_argument(format!("unsupported AEAD {other:?}"))),
    }
}

fn sealing_key(
    alg: &'static aead::Algorithm,
    key: &[u8],
    nonce: &[u8],
) -> Result<(aead::LessSafeKey, aead::Nonce), String> {
    let key = aead::UnboundKey::new(alg, key).map_err(|_| bad_argument("the key has the wrong length"))?;
    let nonce =
        aead::Nonce::try_assume_unique_for_key(nonce).map_err(|_| bad_argument("the nonce has the wrong length"))?;
    Ok((aead::LessSafeKey::new(key), nonce))
}

/// Ciphertext with the tag appended.
pub(crate) fn seal(
    alg: &'static aead::Algorithm,
    key: &[u8],
    nonce: &[u8],
    plain: &[u8],
    aad: &[u8],
) -> Result<Vec<u8>, String> {
    let (key, nonce) = sealing_key(alg, key, nonce)?;
    let mut out = plain.to_vec();
    key.seal_in_place_append_tag(nonce, aead::Aad::from(aad), &mut out)
        .map_err(|_| bad_argument("the plaintext is too long"))?;
    Ok(out)
}

/// The plaintext, or `None` when the tag does not match.
pub(crate) fn open(
    alg: &'static aead::Algorithm,
    key: &[u8],
    nonce: &[u8],
    sealed: &[u8],
    aad: &[u8],
) -> Result<Option<Vec<u8>>, String> {
    let (key, nonce) = sealing_key(alg, key, nonce)?;
    let mut out = sealed.to_vec();
    Ok(key.open_in_place(nonce, aead::Aad::from(aad), &mut out).ok().map(|plain| plain.to_vec()))
}

fn bytes(v: Vec<u8>) -> Data {
    Data::Bytes(Arc::from(v))
}

fn length(a: &Args, i: usize) -> Result<usize, String> {
    usize::try_from(a.uint(i, "length")?).map_err(|_| bad_argument("length out of range"))
}

pub(crate) fn install<'js>(ctx: &Ctx<'js>, handle: &AsyncHandle) -> rquickjs::Result<Object<'js>> {
    let o = Object::new(ctx.clone())?;
    // digest(hash, data) -> Uint8Array
    o.set("digest", sync_fn(ctx, |a| Ok(bytes(sha(hash(&a.str(0, "hash")?)?, &a.bytes(1, "data")?)))))?;
    // hmac(hash, key, data) -> Uint8Array
    o.set(
        "hmac",
        sync_fn(ctx, |a| Ok(bytes(mac(hash(&a.str(0, "hash")?)?, &a.bytes(1, "key")?, &a.bytes(2, "data")?))))?,
    )?;
    // hkdf(hash, secret, salt, info, length) -> Uint8Array
    o.set(
        "hkdf",
        sync_fn(ctx, |a| {
            let h = hash(&a.str(0, "hash")?)?;
            hkdf_derive(h, &a.bytes(1, "secret")?, &a.bytes(2, "salt")?, &a.bytes(3, "info")?, length(&a, 4)?)
                .map(bytes)
        })?,
    )?;
    // pbkdf2(hash, secret, salt, iterations, length) -> Promise<Uint8Array>, off the JS thread.
    o.set(
        "pbkdf2",
        pool_fn(ctx, handle, |a| {
            let h = hash(&a.str(0, "hash")?)?;
            let (secret, salt) = (a.bytes(1, "secret")?, a.bytes(2, "salt")?);
            let iterations = u32::try_from(a.uint(3, "iterations")?)
                .ok()
                .and_then(NonZeroU32::new)
                .ok_or_else(|| bad_argument("iterations must be between 1 and 2^32 - 1"))?;
            let length = length(&a, 4)?;
            Ok(move || Ok(bytes(pbkdf2_derive(h, &secret, &salt, iterations, length))))
        })?,
    )?;
    // seal(algorithm, key, nonce, plaintext, aad) -> ciphertext and tag
    o.set(
        "seal",
        sync_fn(ctx, |a| {
            let alg = cipher(&a.str(0, "algorithm")?)?;
            seal(alg, &a.bytes(1, "key")?, &a.bytes(2, "nonce")?, &a.bytes(3, "plaintext")?, &a.bytes(4, "aad")?)
                .map(bytes)
        })?,
    )?;
    // open(algorithm, key, nonce, ciphertext, aad) -> plaintext | undefined when the tag does not match
    o.set(
        "open",
        sync_fn(ctx, |a| {
            let alg = cipher(&a.str(0, "algorithm")?)?;
            let plain =
                open(alg, &a.bytes(1, "key")?, &a.bytes(2, "nonce")?, &a.bytes(3, "ciphertext")?, &a.bytes(4, "aad")?)?;
            Ok(plain.map_or(Data::Nil, bytes))
        })?,
    )?;
    Ok(o)
}

#[cfg(test)]
#[path = "crypto_tests.rs"]
mod tests;
