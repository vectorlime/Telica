//! Files of the stores of the "bytes" kind (`StoreKind::Bytes`): each store has its own folder
//! `~/.telica/store/<map>-<element>/`, any size, any content. The map keeps only their list
//! (`Node::files`), so it stays light however big the files are.

use crate::i18n::trf;
use crate::model::{NodeId, StoreFile};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::PathBuf;
use std::time::UNIX_EPOCH;

/// Longest file name in a store.
const MAX_NAME: usize = 100;

fn root() -> PathBuf {
    if cfg!(test) {
        // tests never touch the user's ~/.telica
        return std::env::temp_dir().join(format!("telica-test-store-{}", std::process::id()));
    }
    crate::store::dir().join("store")
}

/// Folder of a store (it may not exist yet).
pub fn dir(uid: u64, id: NodeId) -> PathBuf {
    root().join(format!("{uid}-{id}"))
}

/// Folder of a store, made if needed.
pub fn ensure(uid: u64, id: NodeId) -> Result<PathBuf, String> {
    let d = dir(uid, id);
    std::fs::create_dir_all(&d).map_err(|e| trf("папка хранилища: {e}", &[("e", &e)]))?;
    Ok(d)
}

/// A file name a program or the user gave: a plain name inside the store's folder, nothing else.
pub fn check_name(name: &str) -> Result<&str, String> {
    let ok = !name.is_empty()
        && name.chars().count() <= MAX_NAME
        && !name.starts_with('.')
        && !name.contains(['/', '\\', '\0']);
    if ok { Ok(name) } else { Err(trf("«{name}»: имя файла хранилища — без «/», не с точки, до {max} символов", &[("name", &name), ("max", &MAX_NAME)])) }
}

/// Path of a file of a store.
pub fn path(uid: u64, id: NodeId, name: &str) -> Result<PathBuf, String> {
    Ok(dir(uid, id).join(check_name(name)?))
}

/// The files of a store as they are on disk now, by name; hidden files and folders are left out.
pub fn scan(uid: u64, id: NodeId) -> Vec<StoreFile> {
    let Ok(rd) = std::fs::read_dir(dir(uid, id)) else { return vec![] };
    let mut out: Vec<StoreFile> = rd
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            let meta = e.metadata().ok()?;
            if !meta.is_file() || check_name(&name).is_err() {
                return None;
            }
            let modified = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_secs_f64();
            Some(StoreFile { name, size: meta.len(), modified })
        })
        .collect();
    out.sort_by(|a, b| a.name.cmp(&b.name));
    out
}

/// Write (or, with `append`, add to the end of) a file of a store.
pub fn write(uid: u64, id: NodeId, name: &str, data: &[u8], append: bool) -> Result<(), String> {
    ensure(uid, id)?;
    let p = path(uid, id, name)?;
    let mut f = std::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .append(append)
        .truncate(!append)
        .open(&p)
        .map_err(|e| format!("{name}: {e}"))?;
    f.write_all(data).map_err(|e| format!("{name}: {e}"))
}

/// Up to `len` bytes of a file from `offset` (fewer at its end).
pub fn read(uid: u64, id: NodeId, name: &str, offset: u64, len: u64) -> Result<Vec<u8>, String> {
    let mut f = std::fs::File::open(path(uid, id, name)?).map_err(|e| format!("{name}: {e}"))?;
    f.seek(SeekFrom::Start(offset)).map_err(|e| format!("{name}: {e}"))?;
    let mut out = Vec::new();
    f.take(len).read_to_end(&mut out).map_err(|e| format!("{name}: {e}"))?;
    Ok(out)
}

/// Size of a file, `None` if there is no such file.
pub fn size(uid: u64, id: NodeId, name: &str) -> Result<Option<u64>, String> {
    let p = path(uid, id, name)?;
    Ok(std::fs::metadata(p).ok().filter(|m| m.is_file()).map(|m| m.len()))
}

/// Delete a file of a store; a missing one is no error.
pub fn remove(uid: u64, id: NodeId, name: &str) -> Result<(), String> {
    match std::fs::remove_file(path(uid, id, name)?) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("{name}: {e}")),
        _ => Ok(()),
    }
}

/// The store was removed from the map: its folder goes to `~/.telica/store/deleted/`, so it can still be
/// recovered by hand.
pub fn trash(uid: u64, id: NodeId) -> Result<(), String> {
    let from = dir(uid, id);
    if !from.exists() {
        return Ok(());
    }
    let bin = root().join("deleted");
    std::fs::create_dir_all(&bin).map_err(|e| trf("папка deleted: {e}", &[("e", &e)]))?;
    let mut to = bin.join(format!("{uid}-{id}"));
    let mut n = 1;
    while to.exists() {
        to = bin.join(format!("{uid}-{id}-{n}"));
        n += 1;
    }
    std::fs::rename(&from, &to).map_err(|e| trf("не смог перенести папку хранилища в deleted: {e}", &[("e", &e)]))
}

/// Copy the folder of a store to the same store in another map (a map brought in from a copy), files and
/// folders inside it alike; nothing to do if there is no folder.
pub fn duplicate(from_uid: u64, to_uid: u64, id: NodeId) -> Result<(), String> {
    fn copy_dir(from: &std::path::Path, to: &std::path::Path) -> std::io::Result<()> {
        std::fs::create_dir_all(to)?;
        for e in std::fs::read_dir(from)? {
            let e = e?;
            let kind = e.file_type()?;
            // like `scan`, links are not followed: they may lead out of the store
            if kind.is_dir() {
                copy_dir(&e.path(), &to.join(e.file_name()))?;
            } else if kind.is_file() {
                std::fs::copy(e.path(), to.join(e.file_name()))?;
            }
        }
        Ok(())
    }
    let from = dir(from_uid, id);
    if !from.is_dir() {
        return Ok(());
    }
    copy_dir(&from, &dir(to_uid, id)).map_err(|e| trf("копия хранилища: {e}", &[("e", &e)]))
}

/// Take the file lists of the stores of bytes of a map from their folders (programs may have changed them).
pub fn rescan(u: &mut crate::model::Universe) {
    let uid = u.id;
    for n in u.nodes.iter_mut().filter(|n| n.particle == crate::model::Particle::Store && n.is_own()) {
        if n.store_kind == crate::model::StoreKind::Bytes {
            n.files = scan(uid, n.id);
        }
    }
}
