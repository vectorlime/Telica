//! Background music: tracker modules fetched from The Mod Archive on first play and kept in
//! `~/.telica/music/<moduleid>.mod`. Files are never bundled with the app or redistributed:
//! the Mod Archive Distribution license only lets the archive itself distribute them.

use std::io::Read;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};

const MAX_BYTES: u64 = 32 * 1024 * 1024;

fn dir() -> PathBuf {
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_else(|| ".".into());
    home.join(".telica").join("music")
}

fn path(id: u32) -> PathBuf {
    dir().join(format!("{id}.mod"))
}

/// Downloads `id` into the cache unless it is already there; returns the cached file.
/// A prefetch and a play of the same track may race: each writes its own temporary file
/// and the atomic rename makes the last complete copy win.
pub fn fetch(id: u32) -> Result<PathBuf, String> {
    static TMP: AtomicU64 = AtomicU64::new(0);
    let path = path(id);
    if path.is_file() {
        return Ok(path);
    }
    // a hung network must end in an error, not in a track that never starts
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .http_status_as_error(false)
        .timeout_connect(Some(std::time::Duration::from_secs(15)))
        .timeout_global(Some(std::time::Duration::from_secs(120)))
        .build()
        .into();
    let mut resp = agent
        .get(format!("https://api.modarchive.org/downloads.php?moduleid={id}"))
        .call()
        .map_err(|e| crate::i18n::trf("сеть: {e}", &[("e", &e)]))?;
    let status = resp.status();
    if !status.is_success() {
        return Err(crate::i18n::trf("modarchive.org ответил HTTP {status}", &[("status", &status)]));
    }
    let mut bytes = Vec::new();
    resp.body_mut()
        .as_reader()
        .take(MAX_BYTES)
        .read_to_end(&mut bytes)
        .map_err(|e| crate::i18n::trf("загрузка: {e}", &[("e", &e)]))?;
    if bytes.is_empty() {
        return Err(crate::i18n::tr("пустой файл").into());
    }
    std::fs::create_dir_all(dir()).map_err(|e| e.to_string())?;
    let tmp = path.with_extension(format!("part{}", TMP.fetch_add(1, Ordering::Relaxed)));
    std::fs::write(&tmp, &bytes).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    Ok(path)
}

/// Module bytes for `id`: from the cache, or downloaded into it.
pub fn track(id: u32) -> Result<Vec<u8>, String> {
    std::fs::read(fetch(id)?).map_err(|e| e.to_string())
}

/// Which of `ids` are already in the cache.
pub fn cached(ids: &[u32]) -> Vec<u32> {
    ids.iter().copied().filter(|&id| path(id).is_file()).collect()
}
