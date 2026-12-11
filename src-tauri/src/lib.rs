//! Tauri backend: owns the world, saves it to disk on a timer, talks to the AI.
//! The web UI polls `snapshot` and calls the mutation commands below.

mod ai;
mod attach;
mod blob;
mod i18n;
mod model;
mod music;
mod pattern;
mod pult;
mod search;
mod secret;
mod sim;
mod store;

use i18n::{tr, trf};
use model::{AttachKind, Attachment, Names, Node, NodeId, NodeRef, Particle, Proposal, PultButton, SphereKind, Status, StoreKind, Universe, World, now};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::hash::{DefaultHasher, Hash, Hasher};
use rusqlite::Connection;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;
use tauri::{Manager, State};

struct AppState {
    world: World,
    /// Open database; `None` if it could not be opened (then nothing is written anywhere).
    conn: Option<Connection>,
    last_save: f64,
    notice: i18n::Msg,
    /// Texts changed since the search index was last rebuilt.
    index_dirty: bool,
}

#[derive(Clone)]
struct Shared(Arc<Mutex<AppState>>);

impl Shared {
    fn lock(&self) -> MutexGuard<'_, AppState> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// A world in memory only: nothing is written anywhere.
    #[cfg(test)]
    fn for_tests(world: World) -> Self {
        Shared(Arc::new(Mutex::new(AppState { world, conn: None, last_save: now(), notice: i18n::Msg::default(), index_dirty: false })))
    }
}

fn db_path() -> PathBuf {
    store::dir().join("world.db")
}

/// Bring a loaded world up to date: format, outcome odds, layout.
fn wake(mut world: World) -> World {
    world.migrate();
    for u in &mut world.universes {
        sim::refresh(u);
        sim::layout(u);
    }
    world
}

/// Demo mode (`npm run demo` sets `TELICA_DEMO=1`): the scripted tour runs on sample maps.
fn demo_mode() -> bool {
    std::env::var_os("TELICA_DEMO").is_some_and(|v| v == "1")
}

/// The demo world in a base held in memory: the user's `~/.telica/world.db` is not opened at all.
fn load_demo() -> AppState {
    let world = wake(World::demo());
    let mut notice = i18n::Msg::default();
    let conn = match store::open_memory().and_then(|mut c| store::save(&mut c, &world).map(|()| c)) {
        Ok(c) => Some(c),
        Err(e) => {
            notice = i18n::Msg::new("Демо: не смог создать временную базу ({e}).").arg("e", e);
            None
        }
    };
    AppState { world, conn, last_save: now(), notice, index_dirty: true }
}

fn load() -> AppState {
    if demo_mode() {
        return load_demo();
    }
    let dir = store::dir();
    let db = db_path();
    let mut notice = i18n::Msg::default();

    // an earlier build wrote an encrypted base: keep it aside, never delete it
    if db.exists() && !store::is_plain_sqlite(&db) {
        let aside = dir.join(format!("world.encrypted-{}.db", now() as u64));
        match std::fs::rename(&db, &aside) {
            Ok(()) => notice = i18n::Msg::new("Зашифрованная база отложена в {path} — данные берутся из world.json.").arg("path", aside.display()),
            Err(e) => {
                return AppState {
                    world: World::empty(),
                    conn: None,
                    last_save: now(),
                    notice: i18n::Msg::new("Не смог отложить зашифрованную базу ({e}). Сохранение выключено.").arg("e", e),
                    index_dirty: true,
                };
            }
        }
    }

    let fresh = !db.exists();
    let mut conn = match store::open(&db) {
        Ok(c) => Some(c),
        Err(e) => {
            notice = i18n::Msg::new("Не смог открыть базу {path}: {e}. Сохранение выключено.").arg("path", db.display()).arg("e", e);
            None
        }
    };
    let world = match conn.as_ref().map(store::load) {
        Some(Ok(Some(w))) => w,
        Some(Err(e)) => {
            notice = i18n::Msg::new("Не смог прочитать базу: {e}. Открыт пустой список карт, сохранение выключено, база не тронута.").arg("e", e);
            conn = None;
            World::empty()
        }
        // a fresh base: bring over the old JSON file once (it stays where it is)
        _ => {
            let json = dir.join("world.json");
            match std::fs::read_to_string(&json) {
                Ok(s) => match serde_json::from_str::<World>(&s) {
                    Ok(w) => {
                        if fresh {
                            notice = i18n::Msg::new("Данные перенесены из {path} в базу world.db. Старый файл можно удалить.").arg("path", json.display());
                        }
                        w
                    }
                    Err(e) => {
                        notice = i18n::Msg::new("Не смог прочитать {path}: {e}. Открыт пустой список карт, файл не тронут.").arg("path", json.display()).arg("e", e);
                        World::empty()
                    }
                },
                Err(_) => World::empty(),
            }
        }
    };
    let world = wake(world);
    if let Some(c) = conn.as_mut()
        && let Err(e) = store::save(c, &world) {
            notice = i18n::Msg::new("Не смог записать базу: {e}").arg("e", e);
        }
    AppState { world, conn, last_save: now(), notice, index_dirty: true }
}

fn save(st: &mut AppState) -> Result<(), String> {
    st.last_save = now();
    let Some(conn) = st.conn.as_mut() else { return Ok(()) }; // base unavailable: never overwrite anything
    st.world.saved_at = now();
    store::save(conn, &st.world)
}

/// Run `f` on one universe, then refresh outcomes and layout.
fn with_universe<T>(state: &Shared, uid: u64, f: impl FnOnce(&mut Universe) -> Result<T, String>) -> Result<T, String> {
    let mut st = state.lock();
    let u = st
        .world
        .universes
        .iter_mut()
        .find(|u| u.id == uid)
        .ok_or(tr("карта не найдена"))?;
    let r = f(u)?;
    sim::refresh(u);
    sim::layout(u);
    st.index_dirty = true;
    Ok(r)
}

// ---------------- read ----------------

/// Fingerprint of everything a snapshot is made of: the world and the notice. Hashing the world as it is
/// written catches every change, wherever it was made, without each command having to report it.
fn revision(st: &AppState) -> Result<String, String> {
    let mut h = DefaultHasher::new();
    serde_json::to_vec(&st.world).map_err(|e| e.to_string())?.hash(&mut h);
    st.notice.hash(&mut h);
    (i18n::current() as u8).hash(&mut h);
    Ok(format!("{:x}", h.finish()))
}

#[derive(Serialize)]
struct UniverseInfo {
    /// Forecast −1 … +1 down the whole chain of nuclei; `None` while the map has nothing to go on.
    health: Option<f32>,
    /// The same forecast if every solution were done.
    health_planned: Option<f32>,
    /// Nuclei whose odds mean nothing yet (`sim::unknown`): shown as "no data" instead of a percent.
    unknown: Vec<NodeId>,
    odds: HashMap<NodeId, f32>,
    stage: HashMap<NodeId, usize>,
    orbit: HashMap<NodeId, sim::Rect>,
    /// What is left of each problem (0..1) after the links aimed at it.
    weight: HashMap<NodeId, f32>,
    /// Elements with a nested nucleus: the share of their strength that nucleus leaves them.
    inner: HashMap<NodeId, f32>,
    /// Solutions that act on nothing: aimed at no problem in a sphere where only aimed ones act.
    idle: Vec<NodeId>,
    /// Unfinished actions, the biggest gain first.
    plan: Vec<NodeId>,
    /// How much each planned action would raise the odds of its nucleus if done now.
    gain: HashMap<NodeId, f32>,
}

#[derive(Serialize)]
struct Snapshot<'a> {
    /// Fingerprint of what the snapshot is made of (`revision`): sent back as `since` on the next poll.
    rev: String,
    world: &'a World,
    info: HashMap<u64, UniverseInfo>,
    guide: ai::Ready,
    notice: String,
    db_path: String,
}

/// The whole world for the UI. `since`: the `rev` of the snapshot the caller already has; when nothing
/// has changed since then the answer is `null`, and nothing is worked out or sent (the UI polls often).
#[tauri::command]
fn snapshot(state: State<'_, Shared>, since: Option<String>) -> Result<serde_json::Value, String> {
    let mut st = state.lock();
    // programs of control panels change maps too: keep the outcomes in step with what they did
    for u in &mut st.world.universes {
        sim::refresh(u);
    }
    let rev = revision(&st)?;
    if since.as_deref() == Some(rev.as_str()) {
        return Ok(serde_json::Value::Null);
    }
    let info = st
        .world
        .universes
        .iter()
        .map(|u| {
            let nuclei: Vec<NodeId> = u.nodes.iter().filter(|n| n.particle == Particle::Goal).map(|n| n.id).collect();
            let plan = sim::plan(u);
            let info = UniverseInfo {
                health: sim::health(u),
                health_planned: sim::health_planned(u),
                unknown: nuclei.iter().copied().filter(|g| sim::unknown(u, *g)).collect(),
                odds: nuclei.iter().map(|g| (*g, sim::odds(u, *g))).collect(),
                stage: nuclei.iter().map(|g| (*g, u.stage_of(*g))).collect(),
                orbit: nuclei.iter().map(|g| (*g, sim::orbit_rect(u, *g))).collect(),
                weight: u.nodes.iter().filter(|n| n.particle == Particle::Electron).map(|n| (n.id, u.weight(n.id))).collect(),
                inner: u.nodes.iter().filter_map(|n| u.inner_share(n.id).map(|k| (n.id, k))).collect(),
                idle: u.nodes.iter().filter(|n| u.idle(n.id)).map(|n| n.id).collect(),
                gain: plan.iter().copied().collect(),
                plan: plan.into_iter().map(|(id, _)| id).collect(),
            };
            (u.id, info)
        })
        .collect();
    let snap = Snapshot {
        rev,
        world: &st.world,
        info,
        guide: ai::ready(),
        notice: st.notice.text(),
        db_path: db_path().display().to_string(),
    };
    serde_json::to_value(&snap).map_err(|e| e.to_string())
}

/// The interface language: texts made here (errors, notices, default labels) come in it from now on.
#[tauri::command]
fn set_lang(lang: i18n::Lang) {
    i18n::set(lang);
}

// ---------------- universes ----------------

#[tauri::command]
fn create_universe(state: State<'_, Shared>, title: String, goal: String) -> u64 {
    let mut st = state.lock();
    let i = st.world.add_universe(title, goal);
    st.index_dirty = true;
    let u = &mut st.world.universes[i];
    sim::refresh(u);
    sim::layout(u);
    u.id
}

#[tauri::command]
fn rename_universe(state: State<'_, Shared>, uid: u64, title: String) -> Result<(), String> {
    with_universe(&state, uid, |u| {
        u.title = title;
        Ok(())
    })
}

#[tauri::command]
fn delete_universe(state: State<'_, Shared>, uid: u64) -> Result<(), String> {
    let (files, stores) = {
        let mut st = state.lock();
        let files = st.world.universes.iter().find(|u| u.id == uid).map(attached_files).unwrap_or_default();
        let stores = st.world.universes.iter().find(|u| u.id == uid).map(store_ids).unwrap_or_default();
        st.world.universes.retain(|u| u.id != uid);
        st.index_dirty = true;
        (files, stores)
    };
    let folders = trash_stores(uid, &stores);
    attach::trash_all(&files).and(folders)
}

/// The stores of a map (their folders of bytes, if any, live in `~/.telica/store`).
fn store_ids(u: &Universe) -> Vec<NodeId> {
    // a link to a store of another nucleus has no folder of its own
    u.nodes.iter().filter(|n| n.particle == Particle::Store && n.is_own()).map(|n| n.id).collect()
}

/// Move the folders of removed stores to `deleted`; the first error is reported, the rest are still tried.
fn trash_stores(uid: u64, ids: &[NodeId]) -> Result<(), String> {
    let mut first = Ok(());
    for &id in ids {
        if let Err(e) = blob::trash(uid, id)
            && first.is_ok()
        {
            first = Err(e);
        }
    }
    first
}

/// Stored copies of all files of the map: attachments, avatars and the cover.
fn attached_files(u: &Universe) -> Vec<String> {
    u.nodes
        .iter()
        .flat_map(|n| n.attachments.iter().filter_map(|a| a.file.clone()).chain(n.avatar.clone()))
        .chain(u.cover.clone())
        .collect()
}

// ---------------- particles ----------------

#[tauri::command]
fn grow(state: State<'_, Shared>, uid: u64, parent: NodeId, particle: Particle) -> Result<NodeId, String> {
    with_universe(&state, uid, |u| {
        u.grow(parent, particle, String::new(), false).ok_or_else(|| tr("так вырастить нельзя").to_string())
    })
}

#[derive(Deserialize)]
struct NodePatch {
    text: Option<String>,
    /// Markdown description.
    body: Option<String>,
    status: Option<Status>,
    #[serde(rename = "final")]
    is_final: Option<bool>,
    /// Set by hand, 0..1: a problem's chance to break the goal, the share of a problem a solution takes away.
    energy: Option<f32>,
    /// Nucleus: marked achieved.
    achieved: Option<bool>,
}

#[tauri::command]
fn update_node(state: State<'_, Shared>, uid: u64, id: NodeId, patch: NodePatch) -> Result<(), String> {
    with_universe(&state, uid, |u| {
        let n = u.get_mut(id).ok_or(tr("элемент не найден"))?;
        if let Some(t) = patch.text {
            n.text = t;
        }
        if let Some(b) = patch.body {
            n.body = b;
        }
        if let Some(s) = patch.status {
            n.status = Some(s);
            n.touched = now();
        }
        if let Some(f) = patch.is_final {
            n.is_final = f;
        }
        if let Some(a) = patch.achieved {
            n.achieved = a;
        }
        if let Some(e) = patch.energy {
            n.energy = e.clamp(0.0, 1.0);
            n.touched = now();
        }
        Ok(())
    })
}

/// Term of a nucleus or a solution: unix seconds when it ends, or `None` for no term.
#[tauri::command]
fn set_deadline(state: State<'_, Shared>, uid: u64, id: NodeId, deadline: Option<f64>) -> Result<(), String> {
    with_universe(&state, uid, |u| {
        let g = u
            .get_mut(id)
            .filter(|g| matches!(g.particle, Particle::Goal | Particle::Proton))
            .ok_or(tr("срок можно задать только ядру или решению"))?;
        g.deadline = deadline;
        Ok(())
    })
}

#[tauri::command]
fn remove_node(state: State<'_, Shared>, uid: u64, id: NodeId) -> Result<bool, String> {
    // the whole branch goes: the attachments of every removed element go to `deleted`
    let (removed, gone, stores) = with_universe(&state, uid, |u| {
        let before = attached_files(u);
        let stores_before = store_ids(u);
        let removed = u.remove(id);
        let after = attached_files(u);
        let stores_after = store_ids(u);
        let stores: Vec<NodeId> = stores_before.into_iter().filter(|s| !stores_after.contains(s)).collect();
        Ok((removed, before.into_iter().filter(|f| !after.contains(f)).collect::<Vec<_>>(), stores))
    })?;
    // both are tried even if the first fails: a store that would not move must not leave the attachments behind
    let folders = trash_stores(uid, &stores);
    attach::trash_all(&gone).and(folders)?;
    Ok(removed)
}

#[tauri::command]
fn remove_link(state: State<'_, Shared>, uid: u64, from: NodeId, to: NodeId) -> Result<(), String> {
    with_universe(&state, uid, |u| u.unlink(from, to))
}

/// Drag & drop: pin at a world position, or `None` to give the place back to the layout.
#[tauri::command]
fn place_node(state: State<'_, Shared>, uid: u64, id: NodeId, pos: Option<[f32; 2]>) -> Result<(), String> {
    with_universe(&state, uid, |u| {
        // no element may cover another
        let pos = pos.map(|p| sim::free_spot(u, id, sim::above_sphere(u, id, sim::under_nucleus(u, id, p))));
        match u.get(id).map(|n| n.particle) {
            Some(Particle::Goal | Particle::Outcome) => sim::place_shifted(u, id, pos),
            Some(p) if p.is_info() => sim::place_neutron(u, id, pos),
            _ => u.place(id, pos),
        }
    })
}

/// Drag & drop of a problem or solution into the sphere of another nucleus, pinned where it was dropped.
#[tauri::command]
fn move_node(state: State<'_, Shared>, uid: u64, id: NodeId, target: NodeId, pos: [f32; 2]) -> Result<(), String> {
    with_universe(&state, uid, |u| {
        u.reorbit(id, target)?;
        let pos = sim::free_spot(u, id, sim::under_nucleus(u, id, pos));
        u.place(id, Some(pos))
    })
}

/// Drag the side sphere of neutral information of a nucleus: shift from its place, `None` puts it back.
#[tauri::command]
fn place_info(state: State<'_, Shared>, uid: u64, nucleus: NodeId, shift: Option<[f32; 2]>) -> Result<(), String> {
    with_universe(&state, uid, |u| sim::place_info(u, nucleus, shift))
}

/// Drag the side sphere of data (the stores) of a nucleus: shift from its place, `None` puts it back.
#[tauri::command]
fn place_data(state: State<'_, Shared>, uid: u64, nucleus: NodeId, shift: Option<[f32; 2]>) -> Result<(), String> {
    with_universe(&state, uid, |u| sim::place_data(u, nucleus, shift))
}

/// Drag the sphere of a nucleus (its elements and side spheres, not the nucleus): shift from its place, `None` puts
/// it back together with its elements.
#[tauri::command]
fn place_stage(state: State<'_, Shared>, uid: u64, nucleus: NodeId, shift: Option<[f32; 2]>) -> Result<(), String> {
    with_universe(&state, uid, |u| sim::place_stage(u, nucleus, shift))
}

/// Drag the side sphere of links of a nucleus; `None` gives it back to the layout.
#[tauri::command]
fn place_linked(state: State<'_, Shared>, uid: u64, nucleus: NodeId, shift: Option<[f32; 2]>) -> Result<(), String> {
    with_universe(&state, uid, |u| sim::place_linked(u, nucleus, shift))
}

/// Give the whole map back to the layout: every element, sphere, nucleus and outcome moved by hand goes back.
#[tauri::command]
fn reset_layout(state: State<'_, Shared>, uid: u64) -> Result<(), String> {
    with_universe(&state, uid, |u| {
        sim::reset_layout(u);
        Ok(())
    })
}

/// Take notes, consoles and stores of other nuclei (of this or other maps) into the side sphere of links of
/// `nucleus`. A link to a link takes its original. Returns the links (old ones for what is already there).
#[tauri::command]
fn add_refs(state: State<'_, Shared>, uid: u64, nucleus: NodeId, items: Vec<NodeRef>) -> Result<Vec<NodeId>, String> {
    let originals = {
        let st = state.lock();
        items
            .into_iter()
            .map(|r| {
                let u = st.world.universes.iter().find(|u| u.id == r.universe).ok_or(tr("карта не найдена"))?;
                let n = u.get(r.node).ok_or(tr("элемент не найден"))?;
                Ok(match n.source {
                    Some(src) => (src, n.particle),
                    None => (r, n.particle),
                })
            })
            .collect::<Result<Vec<_>, String>>()?
    };
    with_universe(&state, uid, |u| originals.into_iter().map(|(r, p)| u.add_ref(nucleus, r, p)).collect())
}

#[tauri::command]
fn connect(state: State<'_, Shared>, uid: u64, from: NodeId, to: NodeId) -> Result<String, String> {
    with_universe(&state, uid, |u| u.connect(from, to).map(|k| k.shown().to_string()))
}

#[tauri::command]
fn set_sphere(
    state: State<'_, Shared>,
    uid: u64,
    nucleus: NodeId,
    kind: SphereKind,
    names: Option<Names>,
) -> Result<(), String> {
    with_universe(&state, uid, |u| u.set_sphere(nucleus, kind, names))
}

/// A new nucleus out of an outcome (the next one) or out of a problem / solution (nested in it).
/// If it is already there, returns it.
#[tauri::command]
fn make_nucleus(state: State<'_, Shared>, uid: u64, from: NodeId) -> Result<NodeId, String> {
    with_universe(&state, uid, |u| {
        let n = u.get(from).ok_or(tr("элемент не найден"))?;
        let grown = match n.particle {
            Particle::Outcome if !u.ends(from).is_empty() => {
                return Err(tr("итог уже завершён пультом или консолью: новое ядро из него не растёт").into());
            }
            Particle::Outcome => u.next_of(from),
            Particle::Electron | Particle::Proton => u.inner_of(from),
            _ => return Err(tr("новое ядро растёт из итога, проблемы или решения").into()),
        };
        if let Some(g) = grown {
            return Ok(g);
        }
        let text = n.text.clone();
        Ok(u.add_nucleus(text, Some(from)))
    })
}

// ---------------- app ----------------

#[tauri::command]
fn save_now(state: State<'_, Shared>) -> Result<String, String> {
    let mut st = state.lock();
    if st.conn.is_none() {
        return Err(tr("база недоступна, сохранение выключено").into());
    }
    save(&mut st)?;
    Ok(db_path().display().to_string())
}

#[derive(Serialize)]
struct Hit {
    uid: u64,
    universe: String,
    /// 0 = the universe title itself
    node: NodeId,
    particle: Option<Particle>,
    /// text cut into (piece, is_match) for highlighting
    parts: Vec<(String, bool)>,
}

/// Full-text search over all universes. Russian word forms, case and ё/е do not matter.
#[tauri::command]
fn search(state: State<'_, Shared>, query: String) -> Result<Vec<Hit>, String> {
    let terms = search::terms(&query);
    let Some(fts) = search::fts_query(&terms) else { return Ok(vec![]) };
    let mut st = state.lock();
    let st = &mut *st;
    let conn = st.conn.as_mut().ok_or(tr("база недоступна — поиск не работает"))?;
    if st.index_dirty {
        store::reindex(conn, &st.world)?;
        st.index_dirty = false;
    }
    let found = store::find(conn, &fts, 40)?;
    Ok(found
        .into_iter()
        .filter_map(|(uid, nid)| {
            let u = st.world.universes.iter().find(|u| u.id == uid)?;
            let (text, particle) = if nid == 0 {
                (u.title.clone(), None)
            } else {
                let n = u.get(nid)?;
                (hit_text(n, &terms), Some(n.particle))
            };
            Some(Hit { uid, universe: u.title.clone(), node: nid, particle, parts: search::highlight(&text, &terms) })
        })
        .collect())
}

/// What a search hit shows: the element's text, a piece of its description around the match, attachments.
fn hit_text(n: &Node, terms: &[String]) -> String {
    let mut s = n.text.clone();
    if !n.body.trim().is_empty() {
        s += " · ";
        s += &search::excerpt(&n.body, terms, 120);
    }
    if !n.attachments.is_empty() {
        let names: Vec<&str> = n.attachments.iter().map(|a| a.name.as_str()).collect();
        s += &format!(" · 📎 {}", names.join(", "));
    }
    s
}

/// Copy of one universe as JSON, in the same shape as the whole world file
/// (`universes` holds just this one), for backup or moving elsewhere.
#[tauri::command]
fn export_json(state: State<'_, Shared>, uid: u64) -> Result<String, String> {
    let st = state.lock();
    let u = st.world.universes.iter().find(|u| u.id == uid).ok_or(tr("карта не найдена"))?;
    let out = serde_json::json!({
        "version": st.world.version,
        "saved_at": now(),
        "next_universe_id": st.world.next_universe_id,
        "universes": [u],
    });
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_else(|| ".".into());
    let path = home.join("Downloads").join(format!("telica-{}-{}.json", uid, now() as u64));
    let s = serde_json::to_string_pretty(&out).map_err(|e| e.to_string())?;
    std::fs::write(&path, s).map_err(|e| e.to_string())?;
    Ok(path.display().to_string())
}

/// Bring maps in from a JSON copy (`export_json`, or a whole `world.json`): each becomes a new map next to
/// the others, nothing existing is replaced. Returns the id of the first one.
#[tauri::command]
fn import_json(state: State<'_, Shared>, text: String) -> Result<u64, String> {
    import_world(&state, &text)
}

fn import_world(state: &Shared, text: &str) -> Result<u64, String> {
    let mut w: World = serde_json::from_str(text).map_err(|e| trf("это не копия карты Telica: {e}", &[("e", &e)]))?;
    if w.version > model::FORMAT_VERSION {
        return Err(tr("копия сделана более новой версией Telica: сначала обновите программу").into());
    }
    if w.universes.is_empty() {
        return Err(tr("в файле нет карт").into());
    }
    w.migrate();
    // new ids are taken at once; the files are copied without holding the state (they may be large)
    let ids: HashMap<u64, u64> = {
        let mut st = state.lock();
        w.universes
            .iter()
            .map(|u| {
                st.world.next_universe_id += 1;
                (u.id, st.world.next_universe_id)
            })
            .collect()
    };
    let mut maps = Vec::with_capacity(w.universes.len());
    for mut u in w.universes {
        let old = u.id;
        u.id = ids[&old];
        // two maps never share a file: removing one would take it from the other
        for n in &mut u.nodes {
            for a in &mut n.attachments {
                if let Some(f) = &mut a.file {
                    *f = attach::duplicate(f)?;
                }
            }
            if let Some(f) = &mut n.avatar {
                *f = attach::duplicate(f)?;
            }
        }
        if let Some(f) = &mut u.cover {
            *f = attach::duplicate(f)?;
        }
        for id in store_ids(&u) {
            blob::duplicate(old, u.id, id)?;
        }
        blob::rescan(&mut u);
        maps.push(u);
    }
    let mut st = state.lock();
    for mut u in maps {
        for n in &mut u.nodes {
            // a link to an element of a map brought in with it follows that map; a link to one that is not
            // here (a copy from another computer) points at no map (0 is never an id): it shows "original
            // gone" instead of pointing at whatever map has that id now
            let Some(r) = &mut n.source else { continue };
            if let Some(&new) = ids.get(&r.universe) {
                r.universe = new;
            } else if !st.world.universes.iter().any(|x| x.id == r.universe && x.get(r.node).is_some_and(|m| m.particle == n.particle)) {
                r.universe = 0;
            }
        }
        if st.world.universes.iter().any(|x| x.title == u.title) {
            u.title = trf("{title} (копия)", &[("title", &u.title)]);
        }
        sim::refresh(&mut u);
        sim::layout(&mut u);
        st.world.universes.push(u);
    }
    st.index_dirty = true;
    Ok(ids.values().copied().min().unwrap_or_default())
}

/// The map for the guide, focused on `focus`. First, so the model does not take it for a footnote: the person's
/// country is not to be guessed from the language, then "О себе" as binding facts, unless the map opts out of it.
fn guide_text(world: &World, u: &Universe, focus: NodeId) -> String {
    let mut text = String::from(
        "Человек пишет по-русски, но это не значит, что он в России. Страну, город, валюту, площадки, банки и законы\n\
         бери только из сведений о человеке и заметок карты; если страна там не указана — не угадывай.\n",
    );
    let profile = world.profile.trim();
    if !u.no_profile && !profile.is_empty() {
        text += &format!("Сведения о человеке — обязательные факты, не подменяй их догадками:\n{profile}\n");
    }
    text + "\n" + &u.describe(focus)
}

/// The map text for the guide focused on nucleus `focus` of map `uid`; first `answers` (the person's answers to
/// the guide's questions) become notes of the nucleus, so this hint and later ones rest on them.
fn nucleus_text(state: &Shared, uid: u64, focus: NodeId, answers: &[String]) -> Result<String, String> {
    if !answers.iter().all(|a| a.trim().is_empty()) {
        with_universe(state, uid, |u| {
            u.get(focus).filter(|n| n.particle == Particle::Goal).ok_or(tr("«Подсказать» — у ядра"))?;
            for a in answers.iter().map(|a| a.trim()).filter(|a| !a.is_empty()) {
                u.grow(focus, Particle::Neutron, a.to_string(), false).ok_or(tr("не смог добавить заметку с ответом"))?;
            }
            Ok(())
        })?;
    }
    let st = state.lock();
    let u = st.world.universes.iter().find(|u| u.id == uid).ok_or(tr("карта не найдена"))?;
    u.get(focus).filter(|n| n.particle == Particle::Goal).ok_or(tr("«Подсказать» — у ядра"))?;
    Ok(guide_text(&st.world, u, focus))
}

/// What the guide asks about the situation before a hint for nucleus `focus`. `answers` — answers to the
/// previous round, kept as notes first; `again` — this is the second round: only what is still missing.
#[tauri::command]
async fn ai_questions(
    state: State<'_, Shared>,
    uid: u64,
    focus: NodeId,
    answers: Vec<String>,
    again: bool,
    guide: ai::Guide,
) -> Result<Vec<ai::Question>, String> {
    let text = nucleus_text(&state, uid, focus, &answers)?;
    tauri::async_runtime::spawn_blocking(move || ai::questions(&guide, &text, again))
        .await
        .map_err(|e| e.to_string())?
}

/// The guide's proposals for nucleus `focus`, not added yet: the user corrects them in a chat and picks
/// (`add_proposals`). `answers` — the last round of answers, kept as notes first; `draft` and `remarks` — the
/// list shown and what the user asked to correct in it (empty the first time).
#[tauri::command]
async fn ai_expand(
    state: State<'_, Shared>,
    uid: u64,
    focus: NodeId,
    answers: Vec<String>,
    draft: Vec<Proposal>,
    remarks: Vec<String>,
    guide: ai::Guide,
) -> Result<ai::Hint, String> {
    let text = nucleus_text(&state, uid, focus, &answers)?;
    tauri::async_runtime::spawn_blocking(move || ai::expand(&guide, &text, &draft, &remarks))
        .await
        .map_err(|e| e.to_string())?
}

/// Add the proposals the user picked to the contour of nucleus `focus`; how many were added.
#[tauri::command]
fn add_proposals(state: State<'_, Shared>, uid: u64, focus: NodeId, items: Vec<Proposal>) -> Result<usize, String> {
    with_universe(&state, uid, |u| {
        u.get(focus).filter(|n| n.particle == Particle::Goal).ok_or(tr("это не ядро"))?;
        Ok(u.apply_proposals(focus, &items))
    })
}

/// "О себе" for the guide, shared by all maps.
#[tauri::command]
fn set_profile(state: State<'_, Shared>, text: String) {
    state.lock().world.profile = text.trim().to_string();
}

/// Whether the guide gets "О себе" with map `uid`.
#[tauri::command]
fn set_use_profile(state: State<'_, Shared>, uid: u64, on: bool) -> Result<(), String> {
    with_universe(&state, uid, |u| {
        u.no_profile = !on;
        Ok(())
    })
}

/// The guide's written conclusion on `nucleus`, put into the descriptions of the nucleus and its outcomes (`date` — today, as the user reads it).
#[tauri::command]
async fn ai_conclude(
    state: State<'_, Shared>,
    uid: u64,
    nucleus: NodeId,
    date: String,
    guide: ai::Guide,
) -> Result<(), String> {
    let text = {
        let st = state.lock();
        let u = st.world.universes.iter().find(|u| u.id == uid).ok_or(tr("карта не найдена"))?;
        u.get(nucleus).filter(|n| n.particle == Particle::Goal).ok_or(tr("это не ядро"))?;
        guide_text(&st.world, u, nucleus)
    };
    let c = tauri::async_runtime::spawn_blocking(move || ai::conclude(&guide, &text))
        .await
        .map_err(|e| e.to_string())??;
    with_universe(&state, uid, |u| u.set_conclusion(nucleus, &date, &c))
}

/// The guide's next answer in a chat from element `id` (a problem, solution, outcome or note); nothing is
/// written until the user takes an answer (`set_answer`).
#[tauri::command]
async fn ai_chat(state: State<'_, Shared>, uid: u64, id: NodeId, turns: Vec<ai::Turn>, guide: ai::Guide) -> Result<String, String> {
    let text = {
        let st = state.lock();
        let u = st.world.universes.iter().find(|u| u.id == uid).ok_or(tr("карта не найдена"))?;
        u.get(id)
            .filter(|n| n.can_chat())
            .ok_or(tr("чат с Проводником — у проблем, решений, итогов и заметок"))?;
        guide_text(&st.world, u, id)
    };
    tauri::async_runtime::spawn_blocking(move || ai::chat(&guide, &text, &turns))
        .await
        .map_err(|e| e.to_string())?
}

/// Write the guide's answer the user took into the description of element `id`.
#[tauri::command]
fn set_answer(state: State<'_, Shared>, uid: u64, id: NodeId, date: String, text: String) -> Result<(), String> {
    if text.trim().is_empty() {
        return Err(tr("ответ пустой").into());
    }
    with_universe(&state, uid, |u| u.set_answer(id, &date, &text))
}

/// One problem or solution with the guide's estimate of its strength, for the user to accept or not.
#[derive(Serialize)]
struct EstimateRow {
    id: NodeId,
    particle: Particle,
    text: String,
    /// 0..1, now
    old: f32,
    /// 0..1, proposed
    new: f32,
    why: String,
}

/// The guide's estimates of the strengths of the problems and solutions of `nucleus`. Nothing changes:
/// the user picks what to take (through `update_node`).
#[tauri::command]
async fn ai_estimate(state: State<'_, Shared>, uid: u64, nucleus: NodeId, guide: ai::Guide) -> Result<Vec<EstimateRow>, String> {
    let text = {
        let st = state.lock();
        let u = st.world.universes.iter().find(|u| u.id == uid).ok_or(tr("карта не найдена"))?;
        u.get(nucleus).filter(|n| n.particle == Particle::Goal).ok_or(tr("это не ядро"))?;
        if u.estimable(nucleus).is_empty() {
            return Err(tr("у ядра нет проблем и решений — оценивать нечего").into());
        }
        guide_text(&st.world, u, nucleus)
    };
    let est = tauri::async_runtime::spawn_blocking(move || ai::estimate(&guide, &text))
        .await
        .map_err(|e| e.to_string())??;
    let st = state.lock();
    let u = st.world.universes.iter().find(|u| u.id == uid).ok_or(tr("карта не найдена"))?;
    let ok = u.estimable(nucleus);
    Ok(est
        .into_iter()
        .filter(|e| ok.contains(&e.id))
        .filter_map(|e| {
            let n = u.get(e.id)?;
            Some(EstimateRow { id: n.id, particle: n.particle, text: n.text.clone(), old: n.energy, new: e.share, why: e.why })
        })
        .collect())
}

/// Replace the description of `id` with the guide's short one; the full one is kept (`restore_full`).
#[tauri::command]
async fn ai_shorten(state: State<'_, Shared>, uid: u64, id: NodeId, guide: ai::Guide) -> Result<(), String> {
    let body = {
        let st = state.lock();
        let u = st.world.universes.iter().find(|u| u.id == uid).ok_or(tr("карта не найдена"))?;
        let n = u.get(id).ok_or(tr("элемент не найден"))?;
        if n.body.trim().is_empty() {
            return Err(tr("описание пустое — сокращать нечего").into());
        }
        // the short text would keep *** instead of them, and the programs read these lines
        if model::hide_secrets(&n.body) != n.body {
            return Err(tr("в описании есть пароли или токены — его Проводнику не отправляем").into());
        }
        n.body.clone()
    };
    let short = tauri::async_runtime::spawn_blocking(move || ai::shorten(&guide, &body))
        .await
        .map_err(|e| e.to_string())??;
    with_universe(&state, uid, |u| u.set_short(id, &short))
}

/// Put the full description back in place of the guide's short one.
#[tauri::command]
fn restore_full(state: State<'_, Shared>, uid: u64, id: NodeId) -> Result<(), String> {
    with_universe(&state, uid, |u| u.restore_full(id))
}

/// A button the guide wrote for the control panel `pult`: shown to the user, added only by them.
#[tauri::command]
async fn ai_pult_button(
    state: State<'_, Shared>,
    uid: u64,
    pult: NodeId,
    request: String,
    guide: ai::Guide,
) -> Result<ai::PultDraft, String> {
    if request.trim().is_empty() {
        return Err(tr("напишите, что должна делать кнопка").into());
    }
    let text = {
        let st = state.lock();
        let u = st.world.universes.iter().find(|u| u.id == uid).ok_or(tr("карта не найдена"))?;
        u.get(pult).filter(|n| n.particle == Particle::Pult).ok_or(tr("это не пульт"))?;
        u.describe(pult)
    };
    tauri::async_runtime::spawn_blocking(move || ai::pult_button(&guide, &text, &request))
        .await
        .map_err(|e| e.to_string())?
}

/// A short answer to `question` over all maps.
#[tauri::command]
async fn ai_ask_all(state: State<'_, Shared>, question: String, guide: ai::Guide) -> Result<String, String> {
    if question.trim().is_empty() {
        return Err(tr("напишите вопрос").into());
    }
    let text = {
        let st = state.lock();
        if st.world.universes.is_empty() {
            return Err(tr("карт пока нет").into());
        }
        // no focus: a node id that is never used
        st.world.universes.iter().map(|u| u.describe(0)).collect::<Vec<_>>().join("\n\n")
    };
    tauri::async_runtime::spawn_blocking(move || ai::ask_all(&guide, &text, &question))
        .await
        .map_err(|e| e.to_string())?
}

/// Seal the Claude API key with the user's password; the sealed text is for the interface to keep.
/// The key is open for this run right away.
#[tauri::command]
async fn ai_key_seal(key: String, password: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || ai::seal_key(&key, &password))
        .await
        .map_err(|e| e.to_string())?
}

/// Open the sealed key with the password for this run.
#[tauri::command]
async fn ai_key_unlock(sealed: String, password: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || ai::unlock(&sealed, &password))
        .await
        .map_err(|e| e.to_string())?
}

/// Forget the opened key (the sealed one stays with the interface until it removes it).
#[tauri::command]
fn ai_key_lock() {
    ai::lock();
}

// ---------------- attachments ----------------

/// The attachable node `id`, or an error for the user.
fn attachable(u: &mut Universe, id: NodeId) -> Result<&mut model::Node, String> {
    let n = u.get_mut(id).ok_or(tr("элемент не найден"))?;
    if !n.can_attach() {
        return Err(tr("вложения есть только у проблем, решений, заметок и итогов").into());
    }
    Ok(n)
}

fn header<'a>(req: &'a tauri::ipc::Request<'_>, key: &str) -> Result<&'a str, String> {
    req.headers()
        .get(key)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| trf("нет заголовка {key}", &[("key", &key)]))
}

/// A piece of a file picked in the panel (see `attach::upload_piece`): raw bytes in the body; `uid`,
/// `node`, `name` (URI-encoded), `upload` (a token the panel made up), `offset` and `last` in headers.
/// The last piece records the attachment and returns its id (0 before that). If anything fails, what has
/// come so far is removed.
#[tauri::command]
async fn attach_part(state: State<'_, Shared>, request: tauri::ipc::Request<'_>) -> Result<u64, String> {
    let token = header(&request, "upload")?.to_string();
    let r = attach_piece(&state, &request, &token);
    if r.is_err() {
        attach::upload_abort(&token);
    }
    r
}

fn attach_piece(state: &Shared, request: &tauri::ipc::Request<'_>, token: &str) -> Result<u64, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(tr("файл не передан").into());
    };
    let uid: u64 = header(request, "uid")?.parse().map_err(|_| tr("неверный uid"))?;
    let id: NodeId = header(request, "node")?.parse().map_err(|_| tr("неверный элемент"))?;
    let offset: u64 = header(request, "offset")?.parse().map_err(|_| tr("неверное смещение"))?;
    let last = header(request, "last")? == "1";
    let name = attach::percent_decode(header(request, "name")?)?;
    if offset == 0 {
        with_universe(state, uid, |u| attachable(u, id).map(|_| ()))?;
    }
    let size = attach::upload_piece(token, offset, bytes)?;
    if !last {
        return Ok(0);
    }
    let file = attach::upload_finish(token, &name)?;
    let a = Attachment { id: 0, kind: AttachKind::of_file(&name), name, file: Some(file.clone()), url: None, size, added: now() };
    with_universe(state, uid, |u| Ok(attachable(u, id)?.attach(a))).inspect_err(|_| {
        let _ = attach::delete(&file);
    })
}

/// The panel gave up sending a file (it could not read the next piece): what came is removed.
#[tauri::command]
fn attach_abort(upload: String) {
    attach::upload_abort(&upload);
}

#[tauri::command]
fn attach_link(state: State<'_, Shared>, uid: u64, id: NodeId, url: String, name: String) -> Result<u64, String> {
    let url = attach::normalize_url(&url)?;
    let name = if name.trim().is_empty() { url.clone() } else { name.trim().to_string() };
    let a = Attachment { id: 0, kind: AttachKind::Link, name, file: None, url: Some(url), size: 0, added: now() };
    with_universe(&state, uid, |u| Ok(attachable(u, id)?.attach(a)))
}

// ---------------- avatars ----------------

/// The node `id` if it can have an avatar, or an error for the user.
fn avatar_holder(u: &mut Universe, id: NodeId) -> Result<&mut model::Node, String> {
    let n = u.get_mut(id).ok_or(tr("элемент не найден"))?;
    if !n.can_have_avatar() {
        return Err(tr("аватар бывает только у ядер, проблем, решений и заметок").into());
    }
    Ok(n)
}

/// A picture picked in the panel becomes the avatar: raw bytes in the body; `uid`, `node` and `name`
/// (URI-encoded) in headers, as in `attach_file`. The previous avatar's copy goes to `deleted`.
#[tauri::command]
async fn set_avatar(state: State<'_, Shared>, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(tr("файл не передан").into());
    };
    let uid: u64 = header(&request, "uid")?.parse().map_err(|_| tr("неверный uid"))?;
    let id: NodeId = header(&request, "node")?.parse().map_err(|_| tr("неверный элемент"))?;
    let name = attach::percent_decode(header(&request, "name")?)?;
    if AttachKind::of_file(&name) != AttachKind::Image {
        return Err(tr("аватаром может быть только картинка (png, jpg, gif, webp, svg, heic…)").into());
    }
    with_universe(&state, uid, |u| avatar_holder(u, id).map(|_| ()))?;
    let file = attach::save(&name, bytes)?;
    let old = with_universe(&state, uid, |u| Ok(avatar_holder(u, id)?.avatar.replace(file.clone())))
        .inspect_err(|_| {
            let _ = attach::delete(&file);
        })?;
    match old {
        Some(f) => attach::trash(&f),
        None => Ok(()),
    }
}

/// Removes the avatar; its copy moves to ~/.telica/files/deleted.
#[tauri::command]
fn clear_avatar(state: State<'_, Shared>, uid: u64, id: NodeId) -> Result<(), String> {
    match with_universe(&state, uid, |u| Ok(avatar_holder(u, id)?.avatar.take()))? {
        Some(f) => attach::trash(&f),
        None => Ok(()),
    }
}

/// Bytes of the node's avatar picture.
#[tauri::command]
async fn avatar_data(state: State<'_, Shared>, uid: u64, id: NodeId) -> Result<tauri::ipc::Response, String> {
    let file = {
        let st = state.lock();
        let u = st.world.universes.iter().find(|u| u.id == uid).ok_or(tr("карта не найдена"))?;
        u.get(id).ok_or(tr("элемент не найден"))?.avatar.clone().ok_or(tr("у элемента нет аватара"))?
    };
    let bytes = tauri::async_runtime::spawn_blocking(move || attach::read(&file))
        .await
        .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}

// ---------------- covers ----------------

/// A picture picked in the panel becomes the map's cover in the list of maps: raw bytes in the body;
/// `uid` and `name` (URI-encoded) in headers, as in `set_avatar`. The previous cover's copy goes to `deleted`.
#[tauri::command]
async fn set_cover(state: State<'_, Shared>, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(tr("файл не передан").into());
    };
    let uid: u64 = header(&request, "uid")?.parse().map_err(|_| tr("неверный uid"))?;
    let name = attach::percent_decode(header(&request, "name")?)?;
    if AttachKind::of_file(&name) != AttachKind::Image {
        return Err(tr("обложкой может быть только картинка (png, jpg, gif, webp, svg, heic…)").into());
    }
    if !state.lock().world.universes.iter().any(|u| u.id == uid) {
        return Err(tr("карта не найдена").into());
    }
    let file = attach::save(&name, bytes)?;
    let old = with_universe(&state, uid, |u| Ok(u.cover.replace(file.clone()))).inspect_err(|_| {
        let _ = attach::delete(&file);
    })?;
    match old {
        Some(f) => attach::trash(&f),
        None => Ok(()),
    }
}

/// Removes the cover; its copy moves to ~/.telica/files/deleted.
#[tauri::command]
fn clear_cover(state: State<'_, Shared>, uid: u64) -> Result<(), String> {
    match with_universe(&state, uid, |u| Ok(u.cover.take()))? {
        Some(f) => attach::trash(&f),
        None => Ok(()),
    }
}

/// Bytes of the map's cover picture.
#[tauri::command]
async fn cover_data(state: State<'_, Shared>, uid: u64) -> Result<tauri::ipc::Response, String> {
    let file = {
        let st = state.lock();
        let u = st.world.universes.iter().find(|u| u.id == uid).ok_or(tr("карта не найдена"))?;
        u.cover.clone().ok_or(tr("у карты нет обложки"))?
    };
    let bytes = tauri::async_runtime::spawn_blocking(move || attach::read(&file))
        .await
        .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}

fn find_attachment(state: &Shared, uid: u64, id: NodeId, aid: u64) -> Result<Attachment, String> {
    let st = state.lock();
    let u = st.world.universes.iter().find(|u| u.id == uid).ok_or(tr("карта не найдена"))?;
    let n = u.get(id).ok_or(tr("элемент не найден"))?;
    n.attachments.iter().find(|a| a.id == aid).cloned().ok_or_else(|| tr("вложение не найдено").into())
}

/// `telica://localhost/<uid>%2F<node>%2F<aid>` (made by `convertFileSrc` in the UI): an attached picture,
/// audio or video for the panel and the app's player, served in pieces by `Range`, so playback starts at
/// once, seeking works without reading the whole file and nothing is held in the page's memory. Other
/// kinds (documents, unknown files) are not served.
fn stream_attachment(state: &Shared, req: &tauri::http::Request<Vec<u8>>) -> tauri::http::Response<Vec<u8>> {
    use tauri::http::{Response, StatusCode, header};
    let fail = |status: StatusCode, msg: String| {
        Response::builder()
            .status(status)
            .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
            .body(msg.into_bytes())
            .unwrap_or_default()
    };
    let path = match attach::percent_decode(req.uri().path().trim_start_matches('/')) {
        Ok(p) => p,
        Err(e) => return fail(StatusCode::BAD_REQUEST, e),
    };
    let ids: Vec<u64> = path.split('/').filter_map(|s| s.parse().ok()).collect();
    let [uid, id, aid] = ids[..] else {
        return fail(StatusCode::BAD_REQUEST, trf("неверный адрес вложения: {path}", &[("path", &path)]));
    };
    let a = match find_attachment(state, uid, id, aid) {
        Ok(a) => a,
        Err(e) => return fail(StatusCode::NOT_FOUND, e),
    };
    let (AttachKind::Image | AttachKind::Audio | AttachKind::Video, Some(file)) = (a.kind, a.file) else {
        return fail(StatusCode::FORBIDDEN, tr("это вложение не картинка, не аудио и не видео").into());
    };
    let range = req.headers().get(header::RANGE).and_then(|v| v.to_str().ok());
    let piece = match attach::read_piece(&file, range) {
        Ok(p) => p,
        Err(e) => return fail(StatusCode::NOT_FOUND, e),
    };
    let resp = Response::builder()
        .header(header::CONTENT_TYPE, attach::media_mime(&a.name))
        .header(header::ACCEPT_RANGES, "bytes");
    match piece {
        attach::Piece::Whole(bytes) => resp.header(header::CONTENT_LENGTH, bytes.len()).body(bytes),
        attach::Piece::Part { bytes, start, end, total } => resp
            .status(StatusCode::PARTIAL_CONTENT)
            .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{total}"))
            .header(header::CONTENT_LENGTH, bytes.len())
            .body(bytes),
        attach::Piece::Unsatisfiable { total } => resp
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header(header::CONTENT_RANGE, format!("bytes */{total}"))
            .body(Vec::new()),
    }
    .unwrap_or_default()
}

/// Link: in the browser. Picture, document, audio, video: in the default app.
/// Any other file is only shown in Finder: opening an unknown file could run it.
#[tauri::command]
fn open_attachment(state: State<'_, Shared>, uid: u64, id: NodeId, aid: u64, reveal: bool) -> Result<(), String> {
    let a = find_attachment(&state, uid, id, aid)?;
    match (&a.url, &a.file) {
        (Some(url), _) => attach::open_url(url),
        (None, Some(file)) => attach::open_file(file, reveal || a.kind == AttachKind::Other),
        (None, None) => Err(tr("вложение пустое").into()),
    }
}

/// Opens a web link from a description in the default browser (http/https only).
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    attach::open_url(&url)
}

/// Removes the attachment; its copy moves to ~/.telica/files/deleted.
#[tauri::command]
fn remove_attachment(state: State<'_, Shared>, uid: u64, id: NodeId, aid: u64) -> Result<(), String> {
    let gone = with_universe(&state, uid, |u| {
        let n = u.get_mut(id).ok_or(tr("элемент не найден"))?;
        let i = n.attachments.iter().position(|a| a.id == aid).ok_or(tr("вложение не найдено"))?;
        Ok(n.attachments.remove(i))
    })?;
    match gone.file {
        Some(f) => attach::trash(&f),
        None => Ok(()),
    }
}

/// Tracker module for the music player, as raw bytes (cached in ~/.telica/music).
#[tauri::command]
async fn music_track(id: u32) -> Result<tauri::ipc::Response, String> {
    let bytes = tauri::async_runtime::spawn_blocking(move || music::track(id))
        .await
        .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Downloads a tracker module into ~/.telica/music without sending it to the page (prefetch).
#[tauri::command]
async fn music_fetch(id: u32) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || music::fetch(id).map(|_| ()))
        .await
        .map_err(|e| e.to_string())?
}

/// Which of the given module ids are already downloaded.
#[tauri::command]
fn music_cached(ids: Vec<u32>) -> Vec<u32> {
    music::cached(&ids)
}

// ---------------- control panel and terminal ----------------

/// The buttons of a control panel on the map; a button with id 0 gets a new one.
#[tauri::command]
fn set_buttons(state: State<'_, Shared>, uid: u64, id: NodeId, buttons: Vec<PultButton>) -> Result<(), String> {
    with_universe(&state, uid, |u| {
        let n = u.get_mut(id).filter(|n| n.particle == Particle::Pult).ok_or(tr("это не пульт"))?;
        let mut next = buttons.iter().map(|b| b.id).max().unwrap_or(0);
        n.buttons = buttons
            .into_iter()
            .map(|mut b| {
                if b.id == 0 {
                    next += 1;
                    b.id = next;
                }
                b
            })
            .collect();
        Ok(())
    })
}

/// A store on the map of the given kind.
fn store_of(u: &mut Universe, id: NodeId, kind: StoreKind) -> Result<&mut Node, String> {
    let n = u.get_mut(id).filter(|n| n.particle == Particle::Store && n.is_own()).ok_or(tr("это не хранилище"))?;
    match (n.store_kind, kind) {
        (a, b) if a == b => Ok(n),
        (_, StoreKind::Records) => Err(tr("это хранилище байтов, записей в нём нет").into()),
        (_, StoreKind::Bytes) => Err(tr("это хранилище записей, файлов в нём нет").into()),
    }
}

/// Set a record of a store on the map; `None` or an empty value removes it.
#[tauri::command]
fn set_record(state: State<'_, Shared>, uid: u64, id: NodeId, key: String, value: Option<String>) -> Result<(), String> {
    with_universe(&state, uid, |u| store_of(u, id, StoreKind::Records)?.put_record(&key, value).map(|_| ()))
}

/// Remove every record of a store on the map.
#[tauri::command]
fn clear_records(state: State<'_, Shared>, uid: u64, id: NodeId) -> Result<(), String> {
    with_universe(&state, uid, |u| {
        store_of(u, id, StoreKind::Records)?.records.clear();
        Ok(())
    })
}

/// What a store holds: records or bytes. Only an empty store changes its kind.
#[tauri::command]
fn set_store_kind(state: State<'_, Shared>, uid: u64, id: NodeId, kind: StoreKind) -> Result<(), String> {
    with_universe(&state, uid, |u| {
        let n = u.get_mut(id).filter(|n| n.particle == Particle::Store && n.is_own()).ok_or(tr("это не хранилище"))?;
        if n.store_kind == kind {
            return Ok(());
        }
        if !n.records.is_empty() || !blob::scan(uid, id).is_empty() {
            return Err(tr("тип меняется только у пустого хранилища").into());
        }
        n.store_kind = kind;
        n.files.clear();
        Ok(())
    })
}

/// Take the file list of a store of bytes from its folder again (files may come from Finder or programs).
#[tauri::command]
fn store_rescan(state: State<'_, Shared>, uid: u64, id: NodeId) -> Result<(), String> {
    with_universe(&state, uid, |u| {
        store_of(u, id, StoreKind::Bytes)?.files = blob::scan(uid, id);
        Ok(())
    })
}

/// Bytes of a file of a store for the hex view: at most 64 KB from `offset`.
#[tauri::command]
fn store_peek(state: State<'_, Shared>, uid: u64, id: NodeId, name: String, offset: u64, len: u64) -> Result<Vec<u8>, String> {
    {
        let mut st = state.lock();
        let u = st.world.universes.iter_mut().find(|u| u.id == uid).ok_or(tr("карта не найдена"))?;
        store_of(u, id, StoreKind::Bytes)?;
    }
    blob::read(uid, id, &name, offset, len.min(64 * 1024))
}

/// Delete a file of a store of bytes.
#[tauri::command]
fn store_remove_file(state: State<'_, Shared>, uid: u64, id: NodeId, name: String) -> Result<(), String> {
    with_universe(&state, uid, |u| {
        let n = store_of(u, id, StoreKind::Bytes)?;
        blob::remove(uid, id, &name)?;
        n.files = blob::scan(uid, id);
        Ok(())
    })
}

/// Show the folder of a store of bytes in Finder (files can be put there by hand).
#[tauri::command]
fn store_folder(state: State<'_, Shared>, uid: u64, id: NodeId) -> Result<(), String> {
    {
        let mut st = state.lock();
        let u = st.world.universes.iter_mut().find(|u| u.id == uid).ok_or(tr("карта не найдена"))?;
        store_of(u, id, StoreKind::Bytes)?;
    }
    let d = blob::ensure(uid, id)?;
    std::process::Command::new("open").arg(&d).status().map_err(|e| e.to_string())?;
    Ok(())
}

/// Press a button of a control panel on the map. Returns the run's number.
#[tauri::command]
fn device_run(state: State<'_, Shared>, term: State<'_, pult::Term>, uid: u64, id: NodeId, button: u64) -> Result<u64, String> {
    let b = {
        let st = state.lock();
        let u = st.world.universes.iter().find(|u| u.id == uid).ok_or(tr("карта не найдена"))?;
        let n = u.get(id).filter(|n| n.particle == Particle::Pult).ok_or(tr("это не пульт"))?;
        n.buttons.iter().find(|b| b.id == button).cloned().ok_or(tr("кнопка не найдена"))?
    };
    let job = pult::Job::Lua { button: b.id, title: b.title, code: b.code };
    let source = pult::Source { universe: uid, node: id };
    Ok(pult::start(state.inner().clone(), term.inner().clone(), job, Some(uid), Some(source)))
}

/// Run a command or a script typed into a console on the map. Returns the run's number.
#[tauri::command]
fn console_exec(state: State<'_, Shared>, term: State<'_, pult::Term>, uid: u64, id: NodeId, command: String) -> Result<u64, String> {
    let command = command.trim().to_string();
    if command.is_empty() {
        return Err(tr("пустой скрипт").into());
    }
    {
        let st = state.lock();
        let u = st.world.universes.iter().find(|u| u.id == uid).ok_or(tr("карта не найдена"))?;
        u.get(id).filter(|n| n.particle == Particle::Console && n.is_own()).ok_or(tr("это не консоль"))?;
    }
    let source = pult::Source { universe: uid, node: id };
    // one line reads as a command in the log, several as a script
    let job = if command.contains('\n') { pult::Job::Script { code: command } } else { pult::Job::Shell { command } };
    Ok(pult::start(state.inner().clone(), term.inner().clone(), job, Some(uid), Some(source)))
}

/// Terminal lines after `after` and the runs still going.
#[tauri::command]
fn term_read(term: State<'_, pult::Term>, after: u64) -> pult::TermView {
    term.read(after)
}

#[tauri::command]
fn term_stop(term: State<'_, pult::Term>, run: u64) -> Result<(), String> {
    term.stop(run)
}

#[tauri::command]
fn term_clear(term: State<'_, pult::Term>) {
    term.clear()
}

/// Autosave: writes the world every 15 seconds.
fn run_autosave(state: Shared) {
    loop {
        std::thread::sleep(Duration::from_secs(1));
        let mut st = state.lock();
        if now() - st.last_save > 15.0
            && let Err(e) = save(&mut st) {
                st.notice = i18n::Msg::new("Ошибка сохранения: {e}").arg("e", e);
            }
    }
}

pub fn run() {
    let shared = Shared(Arc::new(Mutex::new(load())));
    let autosave = shared.clone();
    let on_exit = shared.clone();
    let term = pult::Term::default();
    let term_exit = term.clone();
    std::thread::spawn(move || run_autosave(autosave));

    tauri::Builder::default()
        .manage(shared)
        .manage(term)
        .register_asynchronous_uri_scheme_protocol("telica", |ctx, request, responder| {
            let state = ctx.app_handle().state::<Shared>().inner().clone();
            // reading a piece takes disk time: off the webview's thread
            tauri::async_runtime::spawn_blocking(move || responder.respond(stream_attachment(&state, &request)));
        })
        .invoke_handler(tauri::generate_handler![
            snapshot,
            set_lang,
            import_json,
            create_universe,
            rename_universe,
            delete_universe,
            grow,
            update_node,
            set_deadline,
            remove_node,
            connect,
            remove_link,
            place_node,
            move_node,
            place_info,
            place_stage,
            make_nucleus,
            set_sphere,
            save_now,
            search,
            export_json,
            ai_questions,
            ai_expand,
            add_proposals,
            set_profile,
            set_use_profile,
            ai_conclude,
            ai_chat,
            set_answer,
            ai_estimate,
            ai_shorten,
            restore_full,
            ai_pult_button,
            ai_ask_all,
            ai_key_seal,
            ai_key_unlock,
            ai_key_lock,
            music_track,
            music_fetch,
            music_cached,
            attach_part,
            attach_abort,
            attach_link,
            open_attachment,
            remove_attachment,
            set_avatar,
            clear_avatar,
            avatar_data,
            set_cover,
            clear_cover,
            cover_data,
            open_url,
            term_read,
            term_stop,
            term_clear,
            set_buttons,
            set_record,
            clear_records,
            set_store_kind,
            store_rescan,
            store_peek,
            store_remove_file,
            store_folder,
            place_data,
            place_linked,
            reset_layout,
            add_refs,
            device_run,
            console_exec
        ])
        .build(tauri::generate_context!())
        .expect("failed to start Telica")
        .run(move |_app, event| {
            if let tauri::RunEvent::Exit = event {
                term_exit.stop_all();
                let _ = save(&mut on_exit.lock());
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The demo world without attached files: a test must not touch `~/.telica/files`.
    fn world() -> World {
        let mut w = World::demo();
        for u in &mut w.universes {
            u.cover = None;
            for n in &mut u.nodes {
                n.attachments.clear();
                n.avatar = None;
            }
        }
        w
    }

    /// A copy of one map the way `export_json` writes it.
    fn exported(w: &World, i: usize) -> String {
        serde_json::json!({ "version": w.version, "saved_at": now(), "next_universe_id": w.next_universe_id, "universes": [&w.universes[i]] })
            .to_string()
    }

    /// "О себе" goes to the guide with a map, unless the map opts out; nothing is added while it is empty.
    #[test]
    fn profile_goes_to_the_guide() {
        let mut w = world();
        let g = w.universes[0].roots()[0];
        assert!(!guide_text(&w, &w.universes[0], g).contains("Сведения о человеке"));
        w.profile = "Живу в Казани".into();
        let text = guide_text(&w, &w.universes[0], g);
        // before the map, not after it: the model must not take it for a footnote
        let at = text.find("Живу в Казани").expect("the profile goes to the guide");
        assert!(at < text.find(&w.universes[0].describe(g)).expect("the map follows"));
        w.universes[0].no_profile = true;
        assert!(!guide_text(&w, &w.universes[0], g).contains("Живу в Казани"));
    }

    #[test]
    fn import_adds_a_copy_next_to_the_maps() {
        let w = world();
        let text = exported(&w, 0);
        let before = w.universes.len();
        let original = w.universes[0].clone();
        let state = Shared::for_tests(w);
        let uid = import_world(&state, &text).unwrap();
        let st = state.lock();
        assert_eq!(st.world.universes.len(), before + 1, "nothing is replaced");
        let copy = st.world.universes.iter().find(|u| u.id == uid).unwrap();
        assert_ne!(uid, original.id);
        assert_eq!(copy.title, format!("{} (копия)", original.title));
        assert_eq!(copy.nodes.len(), original.nodes.len());
        let g = original.roots()[0];
        assert!((sim::odds(copy, g) - sim::odds(&original, g)).abs() < 1e-6, "the same map, the same odds");
        assert!(st.index_dirty, "the copy is found by search");
    }

    #[test]
    fn import_moves_links_with_the_maps_and_cuts_the_others() {
        let mut w = world();
        let (a, b) = (w.universes[0].id, w.universes[1].id);
        let g = w.universes[0].roots()[0];
        let note = w.universes[0].nodes.iter().find(|n| n.particle == Particle::Neutron).unwrap().id;
        // map 0 links a note of its own; map 1 links the same note from map 0
        let own = w.universes[0].add_ref(g, NodeRef { universe: a, node: note }, Particle::Neutron);
        let g1 = w.universes[1].roots()[0];
        let far = w.universes[1].add_ref(g1, NodeRef { universe: a, node: note }, Particle::Neutron).unwrap();
        // both maps brought in together: the link of map 1 follows the copy of map 0
        let both = serde_json::json!({ "version": w.version, "universes": [&w.universes[0], &w.universes[1]] }).to_string();
        // map 1 alone into a world without map 0: its link has nothing to point at
        let alone = exported(&w, 1);
        let state = Shared::for_tests(w);
        let first = import_world(&state, &both).unwrap();
        {
            let st = state.lock();
            let copy1 = st.world.universes.iter().find(|u| u.id == first + 1).unwrap();
            assert_eq!(copy1.get(far).unwrap().source, Some(NodeRef { universe: first, node: note }));
            if let Ok(own) = own {
                let copy0 = st.world.universes.iter().find(|u| u.id == first).unwrap();
                assert_eq!(copy0.get(own).unwrap().source.map(|r| r.universe), Some(first));
            }
        }
        state.lock().world.universes.retain(|u| u.id != a);
        let lone = import_world(&state, &alone).unwrap();
        let st = state.lock();
        let copy = st.world.universes.iter().find(|u| u.id == lone).unwrap();
        assert_eq!(copy.get(far).unwrap().source.map(|r| r.universe), Some(0), "the original is not here");
        assert!(st.world.universes.iter().any(|u| u.id == b), "the map it came from stays");
    }

    #[test]
    fn import_refuses_what_it_cannot_read() {
        let state = Shared::for_tests(world());
        assert!(import_world(&state, "{}").is_err());
        assert!(import_world(&state, "not json").is_err());
        assert!(import_world(&state, r#"{"version":7,"universes":[]}"#).is_err(), "no maps");
        let newer = format!(r#"{{"version":{},"universes":[]}}"#, model::FORMAT_VERSION + 1);
        assert!(import_world(&state, &newer).unwrap_err().contains("новой версией"));
        assert_eq!(state.lock().world.universes.len(), world().universes.len(), "nothing was added");
    }
}
