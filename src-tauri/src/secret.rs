//! The Claude API key sealed with the user's password. The sealed text is kept by the interface (localStorage);
//! only the core opens it, and the open key stays in the core's memory (`AppState`), never sent back.
//! Format: `v1:<salt>:<nonce>:<ciphertext>`, hex; the password goes through Argon2id, the key is sealed with
//! ChaCha20-Poly1305, so a wrong password is told apart from a damaged text.

use crate::i18n::{tr, trf};
use argon2::Argon2;
use chacha20poly1305::aead::{Aead, Generate, KeyInit};
use chacha20poly1305::{ChaCha20Poly1305, Nonce};

const VERSION: &str = "v1";

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn unhex(s: &str) -> Option<Vec<u8>> {
    if !s.len().is_multiple_of(2) {
        return None;
    }
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(s.get(i..i + 2)?, 16).ok()).collect()
}

fn cipher(password: &str, salt: &[u8]) -> Result<ChaCha20Poly1305, String> {
    let mut key = [0u8; 32];
    Argon2::default()
        .hash_password_into(password.as_bytes(), salt, &mut key)
        .map_err(|e| trf("пароль: {e}", &[("e", &e)]))?;
    ChaCha20Poly1305::new_from_slice(&key).map_err(|e| trf("ключ шифрования: {e}", &[("e", &e)]))
}

/// Seal `secret` with `password`.
pub fn seal(secret: &str, password: &str) -> Result<String, String> {
    if password.is_empty() {
        return Err(tr("нужен пароль").into());
    }
    let salt = <[u8; 16]>::generate();
    let nonce = Nonce::generate();
    let sealed = cipher(password, &salt)?
        .encrypt(&nonce, secret.as_bytes())
        .map_err(|_| tr("не удалось зашифровать").to_string())?;
    Ok(format!("{VERSION}:{}:{}:{}", hex(&salt), hex(&nonce), hex(&sealed)))
}

/// Open what `seal` made.
pub fn open(sealed: &str, password: &str) -> Result<String, String> {
    let parts: Vec<&str> = sealed.trim().split(':').collect();
    let [VERSION, salt, nonce, data] = parts[..] else { return Err(tr("сохранённый ключ повреждён").into()) };
    let (Some(salt), Some(nonce), Some(data)) = (unhex(salt), unhex(nonce), unhex(data)) else {
        return Err(tr("сохранённый ключ повреждён").into());
    };
    let nonce = Nonce::try_from(&nonce[..]).map_err(|_| tr("сохранённый ключ повреждён").to_string())?;
    let open = cipher(password, &salt)?.decrypt(&nonce, &data[..]).map_err(|_| tr("неверный пароль").to_string())?;
    String::from_utf8(open).map_err(|_| tr("сохранённый ключ повреждён").into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sealed_key_opens_only_with_its_password() {
        let s = seal("sk-ant-test", "пароль").unwrap();
        assert!(!s.contains("sk-ant"), "the key is not readable in the sealed text");
        assert_eq!(open(&s, "пароль").unwrap(), "sk-ant-test");
        assert_eq!(open(&s, "другой").unwrap_err(), "неверный пароль");
        assert_ne!(seal("sk-ant-test", "пароль").unwrap(), s, "fresh salt and nonce every time");
        assert!(open("v1:zz", "пароль").is_err());
        assert!(seal("k", "").is_err());
    }
}
