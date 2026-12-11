//! Storage: an SQLite database (~/.telica/world.db) with a full-text search index.
//!
//! Tables keep the searchable fields in columns (`particle`, `text`, link `type`) and the full
//! record as JSON in `data`, so new fields need no schema migration — the JSON format stays the
//! extensible one, the database adds transactions and search.

use crate::model::{Link, Node, Universe, World};
use rusqlite::{Connection, params};
use serde_json::Value;
use std::path::{Path, PathBuf};

pub fn dir() -> PathBuf {
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_else(|| ".".into());
    home.join(".telica")
}

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS universes (
    id   INTEGER PRIMARY KEY,
    data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS nodes (
    universe_id INTEGER NOT NULL,
    id          INTEGER NOT NULL,
    particle    TEXT NOT NULL,
    text        TEXT NOT NULL,
    data        TEXT NOT NULL,
    PRIMARY KEY (universe_id, id)
);
CREATE TABLE IF NOT EXISTS links (
    universe_id INTEGER NOT NULL,
    from_id     INTEGER NOT NULL,
    to_id       INTEGER NOT NULL,
    type        TEXT NOT NULL,
    data        TEXT NOT NULL,
    PRIMARY KEY (universe_id, from_id, to_id)
);
-- full-text index over normalised stems (see search.rs); node_id 0 = the universe title
CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5(
    body,
    universe_id UNINDEXED,
    node_id UNINDEXED,
    tokenize = 'unicode61 remove_diacritics 2'
);
";

/// Is this a plain SQLite file? (An earlier build wrote an encrypted one.)
pub fn is_plain_sqlite(path: &Path) -> bool {
    std::fs::read(path).map(|b| b.starts_with(b"SQLite format 3\0")).unwrap_or(false)
}

pub fn open(path: &Path) -> Result<Connection, String> {
    if let Some(d) = path.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    let c = Connection::open(path).map_err(|e| e.to_string())?;
    c.execute_batch(SCHEMA).map_err(|e| e.to_string())?;
    Ok(c)
}

/// A throwaway base in memory (demo mode): nothing reaches the disk.
pub fn open_memory() -> Result<Connection, String> {
    let c = Connection::open_in_memory().map_err(|e| e.to_string())?;
    c.execute_batch(SCHEMA).map_err(|e| e.to_string())?;
    Ok(c)
}

/// Write the whole world in one transaction: either all of it is saved or nothing changes.
pub fn save(c: &mut Connection, w: &World) -> Result<(), String> {
    let e = |e: rusqlite::Error| e.to_string();
    let tx = c.transaction().map_err(e)?;
    tx.execute_batch("DELETE FROM links; DELETE FROM nodes; DELETE FROM universes;").map_err(e)?;
    {
        let mut ins_u = tx.prepare("INSERT INTO universes (id, data) VALUES (?1, ?2)").map_err(e)?;
        let mut ins_n = tx
            .prepare("INSERT INTO nodes (universe_id, id, particle, text, data) VALUES (?1, ?2, ?3, ?4, ?5)")
            .map_err(e)?;
        let mut ins_l = tx
            .prepare("INSERT OR REPLACE INTO links (universe_id, from_id, to_id, type, data) VALUES (?1, ?2, ?3, ?4, ?5)")
            .map_err(e)?;
        for u in &w.universes {
            let mut head = serde_json::to_value(u).map_err(|e| e.to_string())?;
            if let Value::Object(m) = &mut head {
                m.remove("nodes");
                m.remove("links");
            }
            ins_u.execute(params![u.id as i64, head.to_string()]).map_err(e)?;
            for n in &u.nodes {
                let data = serde_json::to_string(n).map_err(|e| e.to_string())?;
                ins_n.execute(params![u.id as i64, n.id as i64, n.particle.key(), n.text, data]).map_err(e)?;
            }
            for l in &u.links {
                let data = serde_json::to_value(l).map_err(|e| e.to_string())?;
                let kind = data["type"].as_str().unwrap_or("").to_string();
                ins_l
                    .execute(params![u.id as i64, l.from as i64, l.to as i64, kind, data.to_string()])
                    .map_err(e)?;
            }
        }
    }
    for (k, v) in [
        ("version", w.version.to_string()),
        ("saved_at", w.saved_at.to_string()),
        ("next_universe_id", w.next_universe_id.to_string()),
        ("profile", w.profile.clone()),
    ] {
        tx.execute("INSERT OR REPLACE INTO meta (key, value) VALUES (?1, ?2)", params![k, v]).map_err(e)?;
    }
    // format 8: the shared control panel (buttons not on a map) is gone; its row goes with the next save
    tx.execute("DELETE FROM meta WHERE key = 'pult'", []).map_err(e)?;
    tx.commit().map_err(e)
}

/// Read the world back. `None` for a fresh, empty database.
pub fn load(c: &Connection) -> Result<Option<World>, String> {
    let e = |e: rusqlite::Error| e.to_string();
    let meta = |k: &str| -> Option<String> {
        c.query_row("SELECT value FROM meta WHERE key = ?1", [k], |r| r.get(0)).ok()
    };
    let Some(version) = meta("version") else { return Ok(None) };

    let mut universes = vec![];
    let mut q = c.prepare("SELECT id, data FROM universes ORDER BY id").map_err(e)?;
    let heads: Vec<(i64, String)> =
        q.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(e)?.collect::<Result<_, _>>().map_err(e)?;
    for (uid, data) in heads {
        let mut v: Value = serde_json::from_str(&data).map_err(|e| e.to_string())?;
        let nodes: Vec<Node> = rows(c, "SELECT data FROM nodes WHERE universe_id = ?1 ORDER BY id", uid)?;
        let links: Vec<Link> = rows(c, "SELECT data FROM links WHERE universe_id = ?1 ORDER BY rowid", uid)?;
        v["nodes"] = serde_json::to_value(nodes).map_err(|e| e.to_string())?;
        v["links"] = serde_json::to_value(links).map_err(|e| e.to_string())?;
        universes.push(serde_json::from_value::<Universe>(v).map_err(|e| e.to_string())?);
    }
    Ok(Some(World {
        version: version.parse().unwrap_or(0),
        saved_at: meta("saved_at").and_then(|s| s.parse().ok()).unwrap_or_else(crate::model::now),
        next_universe_id: meta("next_universe_id").and_then(|s| s.parse().ok()).unwrap_or(0),
        universes,
        profile: meta("profile").unwrap_or_default(),
    }))
}

fn rows<T: serde::de::DeserializeOwned>(c: &Connection, sql: &str, uid: i64) -> Result<Vec<T>, String> {
    let mut q = c.prepare(sql).map_err(|e| e.to_string())?;
    let texts: Vec<String> = q
        .query_map([uid], |r| r.get(0))
        .map_err(|e| e.to_string())?
        .collect::<Result<_, _>>()
        .map_err(|e| e.to_string())?;
    texts.iter().map(|t| serde_json::from_str(t).map_err(|e| e.to_string())).collect()
}

// ---------------- search index ----------------

/// Rebuild the search index from the world (titles and every particle's text).
pub fn reindex(c: &mut Connection, w: &World) -> Result<(), String> {
    let e = |e: rusqlite::Error| e.to_string();
    let tx = c.transaction().map_err(e)?;
    tx.execute("DELETE FROM search", []).map_err(e)?;
    {
        let mut ins = tx.prepare("INSERT INTO search (body, universe_id, node_id) VALUES (?1, ?2, ?3)").map_err(e)?;
        for u in &w.universes {
            ins.execute(params![crate::search::index_body(&u.title), u.id as i64, 0i64]).map_err(e)?;
            for n in &u.nodes {
                let body = crate::search::index_body(&n.search_text());
                if !body.is_empty() {
                    ins.execute(params![body, u.id as i64, n.id as i64]).map_err(e)?;
                }
            }
        }
    }
    tx.commit().map_err(e)
}

/// Best matches first: (universe id, node id or 0 for the title).
pub fn find(c: &Connection, fts: &str, limit: usize) -> Result<Vec<(u64, u64)>, String> {
    let e = |e: rusqlite::Error| e.to_string();
    let mut q = c
        .prepare("SELECT universe_id, node_id FROM search WHERE search MATCH ?1 ORDER BY rank LIMIT ?2")
        .map_err(e)?;
    q.query_map(params![fts, limit as i64], |r| Ok((r.get::<_, i64>(0)? as u64, r.get::<_, i64>(1)? as u64)))
        .map_err(e)?
        .collect::<Result<_, _>>()
        .map_err(e)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search;

    fn tmp(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("telica-test-{}-{name}.db", std::process::id()));
        let _ = std::fs::remove_file(&p);
        p
    }

    #[test]
    fn round_trip() {
        let path = tmp("rt");
        let mut w = World::demo();
        w.profile = "Россия, Казань; навыки — продажи".into();
        w.universes[0].no_profile = true;
        {
            let mut c = open(&path).unwrap();
            save(&mut c, &w).unwrap();
        }
        assert!(is_plain_sqlite(&path));
        let c = open(&path).unwrap();
        let back = load(&c).unwrap().unwrap();
        assert_eq!(serde_json::to_value(&back.universes).unwrap(), serde_json::to_value(&w.universes).unwrap());
        assert_eq!(back.profile, w.profile);
        assert!(back.universes[0].no_profile);
        let _ = std::fs::remove_file(&path);
    }

    /// Format 7 kept the shared control panel in `meta`; it loads without it and the next save drops the row.
    #[test]
    fn drops_shared_pult() {
        let path = tmp("pult");
        let w = World::demo();
        {
            let mut c = open(&path).unwrap();
            save(&mut c, &w).unwrap();
            c.execute("UPDATE meta SET value = '7' WHERE key = 'version'", []).unwrap();
            c.execute(
                "INSERT INTO meta (key, value) VALUES ('pult', '{\"next_id\":1,\"buttons\":[{\"id\":1,\"title\":\"111\",\"code\":\"\"}]}')",
                [],
            )
            .unwrap();
        }
        let mut c = open(&path).unwrap();
        let mut back = load(&c).unwrap().unwrap();
        assert_eq!(back.version, 7);
        assert_eq!(serde_json::to_value(&back.universes).unwrap(), serde_json::to_value(&w.universes).unwrap());
        back.migrate();
        save(&mut c, &back).unwrap();
        let left: i64 = c.query_row("SELECT count(*) FROM meta WHERE key = 'pult'", [], |r| r.get(0)).unwrap();
        assert_eq!(left, 0);
        let version: String = c.query_row("SELECT value FROM meta WHERE key = 'version'", [], |r| r.get(0)).unwrap();
        assert_eq!(version, crate::model::FORMAT_VERSION.to_string());
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn cyrillic_search() {
        let path = tmp("search");
        let mut c = open(&path).unwrap();
        let w = World::demo();
        reindex(&mut c, &w).unwrap();
        let hit_texts = |q: &str| -> Vec<String> {
            let fts = search::fts_query(&search::terms(q)).unwrap();
            find(&c, &fts, 20)
                .unwrap()
                .into_iter()
                .map(|(uid, nid)| {
                    let u = w.universes.iter().find(|u| u.id == uid).unwrap();
                    if nid == 0 { u.title.clone() } else { u.get(nid).unwrap().text.clone() }
                })
                .collect()
        };
        // other word form and case: «МАШИНА» finds «Продать машину»
        assert_eq!(hit_texts("МАШИНА"), vec!["Продать машину".to_string()]);
        // half-typed word
        assert!(hit_texts("перее").contains(&"Переезд".to_string()));
        // several words: all must be there
        assert_eq!(hit_texts("снять квартиру офис"), vec!["Снять квартиру рядом с офисом".to_string()]);
        assert!(hit_texts("колени").contains(&"Болит колено".to_string()));
        assert!(hit_texts("зебра").is_empty());
        let _ = std::fs::remove_file(&path);
    }
}
