use super::*;

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex(s: &str) -> Vec<u8> {
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
}

#[test]
fn digests_and_hmacs_match_published_vectors() {
    assert_eq!(hex(&sha(Hash::Sha1, b"abc")), "a9993e364706816aba3e25717850c26c9cd0d89d");
    assert_eq!(hex(&sha(Hash::Sha256, b"abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    assert_eq!(sha(Hash::Sha384, b"").len(), 48);
    assert_eq!(sha(Hash::Sha512, b"").len(), 64);
    // RFC 4231 test case 2.
    assert_eq!(
        hex(&mac(Hash::Sha256, b"Jefe", b"what do ya want for nothing?")),
        "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
    );
    assert_eq!(hash("SHA-256"), Ok(Hash::Sha256));
    assert!(hash("MD5").unwrap_err().starts_with("BadArgument: "));
}

#[test]
fn key_derivation_matches_published_vectors() {
    // RFC 5869 test case 1.
    let okm = hkdf_derive(
        Hash::Sha256,
        &[0x0b; 22],
        &unhex("000102030405060708090a0b0c"),
        &unhex("f0f1f2f3f4f5f6f7f8f9"),
        42,
    )
    .unwrap();
    assert_eq!(hex(&okm), "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865");
    assert!(hkdf_derive(Hash::Sha256, b"k", b"s", b"", 255 * 32 + 1).is_err());
    // RFC 6070.
    let dk = pbkdf2_derive(Hash::Sha1, b"password", b"salt", NonZeroU32::new(2).unwrap(), 20);
    assert_eq!(hex(&dk), "ea6c014dc72d6f8ccd1ed92ace1d41f0d8de8957");
}

#[test]
fn aead_seals_opens_and_rejects_tampering() {
    for name in ["aes128Gcm", "aes256Gcm", "chacha20Poly1305"] {
        let alg = cipher(name).unwrap();
        let key = vec![7u8; alg.key_len()];
        let nonce = [1u8; 12];
        let sealed = seal(alg, &key, &nonce, b"secret", b"header").unwrap();
        assert_eq!(sealed.len(), 6 + 16);
        assert_eq!(open(alg, &key, &nonce, &sealed, b"header").unwrap().as_deref(), Some(&b"secret"[..]));
        let mut tampered = sealed.clone();
        tampered[0] ^= 1;
        assert_eq!(open(alg, &key, &nonce, &tampered, b"header").unwrap(), None);
        assert_eq!(open(alg, &key, &nonce, &sealed, b"other").unwrap(), None);
        assert!(seal(alg, &key[1..], &nonce, b"x", b"").is_err());
        assert!(seal(alg, &key, &nonce[1..], b"x", b"").is_err());
    }
    assert!(cipher("xchacha20Poly1305").is_err());
}
