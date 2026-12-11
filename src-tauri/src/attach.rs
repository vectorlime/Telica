//! Files attached to particles. Each file is copied into `~/.telica/files/` under a unique name, so the
//! attachment survives when the original is moved or deleted. Links are kept as URLs in the model only.

use crate::i18n::{tr, trf};
use crate::model::now;
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use std::process::Command;

/// Largest file that can be attached.
pub const MAX_BYTES: usize = 200 * 1024 * 1024;

fn dir() -> PathBuf {
    crate::store::dir().join("files")
}

/// Path of a stored file. Names are made by `save`; anything else (a path, `..`) is refused.
fn path_of(file: &str) -> Result<PathBuf, String> {
    if file.is_empty() || file.contains(['/', '\\']) || file.starts_with('.') {
        return Err(tr("неверное имя файла вложения").into());
    }
    Ok(dir().join(file))
}

/// Keep letters, digits and `.-_` of the original name, so the copy in Finder is recognisable.
fn tidy(name: &str) -> String {
    let t: String = name
        .chars()
        .map(|c| if c.is_alphanumeric() || matches!(c, '.' | '-' | '_') { c } else { '_' })
        .collect();
    let t = t.trim_start_matches('.');
    let t: String = t.chars().rev().take(80).collect::<Vec<_>>().into_iter().rev().collect();
    if t.is_empty() { "file".into() } else { t }
}

/// A stored name no file has yet, made from the original name.
fn fresh_name(name: &str) -> String {
    let stamp = (now() * 1000.0) as u64;
    let base = tidy(name);
    let mut n = 0;
    loop {
        let f = if n == 0 { format!("{stamp}-{base}") } else { format!("{stamp}-{n}-{base}") };
        if !dir().join(&f).exists() {
            return f;
        }
        n += 1;
    }
}

/// Write a copy of the file; returns its stored name.
pub fn save(name: &str, bytes: &[u8]) -> Result<String, String> {
    if bytes.len() > MAX_BYTES {
        return Err(trf("файл больше {mb} МБ", &[("mb", &(MAX_BYTES / 1024 / 1024))]));
    }
    std::fs::create_dir_all(dir()).map_err(|e| trf("папка вложений: {e}", &[("e", &e)]))?;
    let file = fresh_name(name);
    let path = path_of(&file)?;
    let tmp = dir().join(format!(".{file}.part"));
    std::fs::write(&tmp, bytes).map_err(|e| trf("запись вложения: {e}", &[("e", &e)]))?;
    std::fs::rename(&tmp, &path).map_err(|e| trf("запись вложения: {e}", &[("e", &e)]))?;
    Ok(file)
}

pub fn read(file: &str) -> Result<Vec<u8>, String> {
    std::fs::read(path_of(file)?).map_err(|e| trf("вложение не читается: {e}", &[("e", &e)]))
}

/// Largest piece of a video sent per request: the player asks for the next one itself.
const PIECE: u64 = 4 * 1024 * 1024;

/// What a request for a stored video gets.
pub enum Piece {
    /// No `Range` header: the whole file.
    Whole(Vec<u8>),
    /// Bytes `start..=end` of `total`.
    Part { bytes: Vec<u8>, start: u64, end: u64, total: u64 },
    /// The range lies outside the file.
    Unsatisfiable { total: u64 },
}

/// A stored file, or the piece of it the `Range` header (`bytes=a-b`, `bytes=a-`, `bytes=-n`) asks for.
pub fn read_piece(file: &str, range: Option<&str>) -> Result<Piece, String> {
    let path = path_of(file)?;
    let Some(range) = range else { return read(file).map(Piece::Whole) };
    let mut f = std::fs::File::open(&path).map_err(|e| trf("вложение не читается: {e}", &[("e", &e)]))?;
    let total = f.metadata().map_err(|e| trf("вложение не читается: {e}", &[("e", &e)]))?.len();
    let Some((start, end)) = byte_range(range, total) else { return Ok(Piece::Unsatisfiable { total }) };
    f.seek(SeekFrom::Start(start)).map_err(|e| trf("вложение не читается: {e}", &[("e", &e)]))?;
    let mut bytes = Vec::with_capacity((end - start + 1) as usize);
    f.take(end - start + 1).read_to_end(&mut bytes).map_err(|e| trf("вложение не читается: {e}", &[("e", &e)]))?;
    // the file shrank meanwhile: report what was actually read
    if bytes.is_empty() {
        return Ok(Piece::Unsatisfiable { total });
    }
    let end = start + bytes.len() as u64 - 1;
    Ok(Piece::Part { bytes, start, end, total })
}

/// Inclusive byte range of a file of `total` bytes asked for by a `Range` header, at most `PIECE` long;
/// `None` if it cannot be served. Only the first range of a list is used.
fn byte_range(header: &str, total: u64) -> Option<(u64, u64)> {
    let spec = header.trim().strip_prefix("bytes=")?.split(',').next()?.trim();
    let (a, b) = spec.split_once('-')?;
    let (start, end) = match (a.trim(), b.trim()) {
        ("", n) => {
            let n: u64 = n.parse().ok()?;
            (total.checked_sub(n.min(total))?, total.checked_sub(1)?)
        }
        (a, "") => (a.parse().ok()?, total.checked_sub(1)?),
        (a, b) => (a.parse().ok()?, b.parse::<u64>().ok()?.min(total.checked_sub(1)?)),
    };
    if start >= total || end < start {
        return None;
    }
    Some((start, end.min(start + PIECE - 1)))
}

/// MIME type of an attached video by its name.
pub fn media_mime(name: &str) -> &'static str {
    match name.rsplit_once('.').map(|(_, e)| e.to_lowercase()).as_deref() {
        Some("mp4" | "m4v") => "video/mp4",
        Some("mov") => "video/quicktime",
        Some("webm") => "video/webm",
        Some("mp3") => "audio/mpeg",
        Some("m4a") => "audio/mp4",
        Some("aac") => "audio/aac",
        Some("wav") => "audio/wav",
        Some("ogg" | "oga") => "audio/ogg",
        Some("opus") => "audio/opus",
        Some("flac") => "audio/flac",
        Some("aif" | "aiff") => "audio/aiff",
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("bmp") => "image/bmp",
        Some("svg") => "image/svg+xml",
        Some("heic") => "image/heic",
        Some("tif" | "tiff") => "image/tiff",
        _ => "application/octet-stream",
    }
}

// ---------- a file coming in pieces ----------
// A big file is not passed in one go (it would sit in memory twice, in the page and here): the panel sends
// it in pieces, each appended to `.upload-<token>.part`, and the last one turns it into the stored copy.

fn upload_path(token: &str) -> Result<PathBuf, String> {
    let ok = !token.is_empty() && token.len() <= 64 && token.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    if !ok {
        return Err(tr("неверный номер загрузки").into());
    }
    Ok(dir().join(format!(".upload-{token}.part")))
}

/// Append a piece that starts at `offset`; returns how much of the file has come so far.
pub fn upload_piece(token: &str, offset: u64, bytes: &[u8]) -> Result<u64, String> {
    use std::io::Write;
    std::fs::create_dir_all(dir()).map_err(|e| trf("папка вложений: {e}", &[("e", &e)]))?;
    let path = upload_path(token)?;
    let mut f = if offset == 0 {
        std::fs::File::create(&path)
    } else {
        std::fs::OpenOptions::new().append(true).open(&path)
    }
    .map_err(|e| trf("запись вложения: {e}", &[("e", &e)]))?;
    let had = f.metadata().map_err(|e| trf("запись вложения: {e}", &[("e", &e)]))?.len();
    if had != offset {
        return Err(tr("кусок файла пришёл не по порядку").into());
    }
    let total = had + bytes.len() as u64;
    if total > MAX_BYTES as u64 {
        return Err(trf("файл больше {mb} МБ", &[("mb", &(MAX_BYTES / 1024 / 1024))]));
    }
    f.write_all(bytes).map_err(|e| trf("запись вложения: {e}", &[("e", &e)]))?;
    Ok(total)
}

/// All of the file has come: it becomes a stored copy; returns its stored name.
pub fn upload_finish(token: &str, name: &str) -> Result<String, String> {
    let file = fresh_name(name);
    std::fs::rename(upload_path(token)?, path_of(&file)?).map_err(|e| trf("запись вложения: {e}", &[("e", &e)]))?;
    Ok(file)
}

/// The upload failed or was given up: what came of it is removed.
pub fn upload_abort(token: &str) {
    if let Ok(p) = upload_path(token) {
        let _ = std::fs::remove_file(p);
    }
}

/// Where copies of removed attachments go (and of attachments of removed branches and flows).
fn trash_dir() -> PathBuf {
    dir().join("deleted")
}

/// A second copy of a stored file under a name of its own, so that two maps never share one file (removing
/// one would take it from the other). A file that is not here (a map from another computer) keeps its
/// name: there is nothing to copy.
pub fn duplicate(file: &str) -> Result<String, String> {
    let from = path_of(file)?;
    if !from.is_file() {
        return Ok(file.to_string());
    }
    // the stored name starts with the time it was stored at: the copy gets a time of its own
    let base = file.split_once('-').map_or(file, |(_, rest)| rest);
    let copy = fresh_name(base);
    let tmp = dir().join(format!(".{copy}.part"));
    std::fs::copy(&from, &tmp).map_err(|e| trf("копия вложения: {e}", &[("e", &e)]))?;
    std::fs::rename(&tmp, path_of(&copy)?).map_err(|e| trf("копия вложения: {e}", &[("e", &e)]))?;
    Ok(copy)
}

/// The user removed the attachment (or its element / flow): move its copy to `~/.telica/files/deleted/`
/// instead of deleting it, so it can still be recovered by hand.
pub fn trash(file: &str) -> Result<(), String> {
    let from = path_of(file)?;
    if !from.exists() {
        return Ok(());
    }
    std::fs::create_dir_all(trash_dir()).map_err(|e| trf("папка deleted: {e}", &[("e", &e)]))?;
    let mut to = trash_dir().join(file);
    let mut n = 1;
    while to.exists() {
        to = trash_dir().join(format!("{n}-{file}"));
        n += 1;
    }
    std::fs::rename(&from, &to).map_err(|e| trf("не смог перенести файл вложения в deleted: {e}", &[("e", &e)]))
}

/// Move each of `files` to `deleted`; the first error is reported, the rest are still tried.
pub fn trash_all(files: &[String]) -> Result<(), String> {
    let mut first = Ok(());
    for f in files {
        if let Err(e) = trash(f)
            && first.is_ok()
        {
            first = Err(e);
        }
    }
    first
}

/// Remove a copy that was never recorded in the model (attaching failed half-way).
pub fn delete(file: &str) -> Result<(), String> {
    match std::fs::remove_file(path_of(file)?) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(trf("не смог удалить файл вложения: {e}", &[("e", &e)])),
        _ => Ok(()),
    }
}

/// Open a stored file in its default app; `reveal` shows it in Finder instead.
pub fn open_file(file: &str, reveal: bool) -> Result<(), String> {
    let path = path_of(file)?;
    if !path.exists() {
        return Err(trf("файла вложения нет: {path}", &[("path", &path.display())]));
    }
    let mut cmd = Command::new("open");
    if reveal {
        cmd.arg("-R");
    }
    run(cmd.arg(path))
}

/// Open a link in the default browser. Only web links: `open` would run anything else.
pub fn open_url(url: &str) -> Result<(), String> {
    if !is_web(url) {
        return Err(tr("открываются только ссылки http/https").into());
    }
    run(Command::new("open").arg(url))
}

fn run(cmd: &mut Command) -> Result<(), String> {
    let st = cmd.status().map_err(|e| format!("open: {e}"))?;
    if st.success() { Ok(()) } else { Err(trf("open завершился с ошибкой ({st})", &[("st", &st)])) }
}

fn is_web(url: &str) -> bool {
    let l = url.to_lowercase();
    (l.starts_with("https://") || l.starts_with("http://")) && !url.chars().any(char::is_whitespace)
}

/// What the user typed as a link, as a web URL: `example.com/x` becomes `https://example.com/x`.
pub fn normalize_url(input: &str) -> Result<String, String> {
    let s = input.trim();
    let url = if s.contains("://") { s.to_string() } else { format!("https://{s}") };
    if s.is_empty() || !is_web(&url) || url.split("://").nth(1).is_none_or(str::is_empty) {
        return Err(tr("нужна ссылка вида https://…").into());
    }
    Ok(url)
}

/// `encodeURIComponent` undone (header values must be ASCII, file names often are not).
pub fn percent_decode(s: &str) -> Result<String, String> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let hex = s.get(i + 1..i + 3).ok_or(tr("битое имя файла"))?;
            out.push(u8::from_str_radix(hex, 16).map_err(|_| tr("битое имя файла"))?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|_| tr("битое имя файла").into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_and_urls() {
        assert_eq!(percent_decode("%D0%BF%D0%BB%D0%B0%D0%BD%20v2.pdf").unwrap(), "план v2.pdf");
        assert_eq!(tidy("../план v2.pdf"), "_план_v2.pdf");
        assert!(path_of("../x").is_err() && path_of(".hidden").is_err() && path_of("1-a.pdf").is_ok());
        assert_eq!(normalize_url("example.com/a").unwrap(), "https://example.com/a");
        assert!(normalize_url("file:///etc/passwd").is_err());
        assert!(normalize_url("https://").is_err());
        assert!(normalize_url("").is_err());
    }

    #[test]
    fn byte_ranges() {
        assert_eq!(byte_range("bytes=0-1", 100), Some((0, 1)), "the player's first probe");
        assert_eq!(byte_range("bytes=10-", 100), Some((10, 99)));
        assert_eq!(byte_range("bytes=-30", 100), Some((70, 99)), "the last 30 bytes");
        assert_eq!(byte_range("bytes=-300", 100), Some((0, 99)));
        assert_eq!(byte_range("bytes=50-500", 100), Some((50, 99)), "the end is clipped to the file");
        assert_eq!(byte_range("bytes=5-9, 20-30", 100), Some((5, 9)), "only the first range");
        assert_eq!(byte_range("bytes=0-", 3 * PIECE), Some((0, PIECE - 1)), "a long range is cut to one piece");
        assert_eq!(byte_range("bytes=100-", 100), None, "starts past the end");
        assert_eq!(byte_range("bytes=9-5", 100), None);
        assert_eq!(byte_range("bytes=0-", 0), None, "an empty file");
        assert_eq!(byte_range("items=0-1", 100), None);
        assert_eq!(byte_range("bytes=x-1", 100), None);
    }
}
