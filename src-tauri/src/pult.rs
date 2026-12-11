//! The control panel ("пульт"): buttons that run small Lua 5.4 programs, and the terminal that shows
//! what they do.
//!
//! A program runs on its own thread in a sandbox: only the safe standard libraries (no `io`, `os`,
//! `package`, `debug`, no `dofile`/`loadfile`) plus the functions installed in `install`. Files are
//! reachable only inside `~/.telica/pult/`; anything else goes through `run`, which starts a program
//! the user named explicitly. Every run can be stopped from the terminal. Stores on the map keep
//! `key → value` records the programs write (`store.set`, a console: `key=value` lines in `$TELICA_STORE`).

use crate::i18n::{tr, trf};
use crate::model::{LinkType, Node, NodeId, Particle, Status, StoreKind, Universe, World, now};
use crate::{Shared, blob, store, with_universe};
use mlua::chunk::ChunkMode;
use mlua::{HookTriggers, Lua, LuaOptions, StdLib, Value, Variadic, VmState};
use serde::Serialize;
use std::collections::{BTreeMap, VecDeque};
use std::io::{BufRead, BufReader, Read};
use std::os::unix::process::CommandExt;
use std::path::{Component, Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

/// Lines the terminal keeps; older ones are dropped.
const MAX_LINES: usize = 5000;
/// Memory a program may take.
const MEMORY: usize = 64 << 20;
/// Biggest file `read` loads.
const MAX_READ: u64 = 16 << 20;
/// Output of one `run` kept for the program (the terminal shows all of it).
const MAX_CAPTURE: usize = 1 << 20;
/// Biggest `$TELICA_STORE` file a console command may leave for the store.
const MAX_STORE_FILE: u64 = 1 << 20;
/// What a stopped run ends with, in the interface language.
pub(crate) fn stopped_text() -> &'static str {
    tr("остановлено")
}
/// Longest line of a program's output: a longer one (output with no line breaks) is cut into pieces of this
/// size, so it never piles up in memory.
const MAX_LINE: usize = 16 << 10;
/// How long a stopped run may take to end before the terminal says it does not respond.
const STOP_GRACE: Duration = Duration::from_secs(3);

/// Folder of the panel: its scripts and the files its programs may touch.
pub fn dir() -> PathBuf {
    if cfg!(test) {
        // tests never touch the user's ~/.telica
        return std::env::temp_dir().join(format!("telica-test-pult-{}", std::process::id()));
    }
    store::dir().join("pult")
}

// ---------------- terminal ----------------

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LineKind {
    /// What the panel itself says: a run started, a program was launched.
    Info,
    /// `log` / `print` of the program.
    Log,
    /// stdout of a launched program.
    Out,
    /// stderr of a launched program.
    Err,
    /// The run finished well.
    Ok,
    /// The run failed or was stopped.
    Fail,
}

/// The element of a map a run belongs to: a control panel or a console on the map.
#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Source {
    pub universe: u64,
    pub node: NodeId,
}

#[derive(Clone, Serialize)]
pub struct Line {
    pub seq: u64,
    pub run: u64,
    pub t: f64,
    pub kind: LineKind,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<Source>,
}

#[derive(Clone, Serialize)]
pub struct RunInfo {
    pub id: u64,
    /// The button pressed; 0 for a console command.
    pub button: u64,
    pub title: String,
    pub started: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<Source>,
    #[serde(skip)]
    stop: Arc<AtomicBool>,
    /// Process group of the program `run` is waiting for, 0 = none.
    #[serde(skip)]
    child: Arc<AtomicU32>,
}

#[derive(Default)]
struct Terminal {
    next_seq: u64,
    next_run: u64,
    lines: VecDeque<Line>,
    running: Vec<RunInfo>,
    /// Programs left running in the background after their run ended (`script & exit`): process group →
    /// the processes seen in it then. Stopped when the app closes (`stop_all`).
    leftovers: Vec<(u32, Vec<u32>)>,
}

/// What the terminal shows: the lines after the asked one and the runs still going.
#[derive(Serialize)]
pub struct TermView {
    pub lines: Vec<Line>,
    pub running: Vec<RunInfo>,
    /// Number of the last line; pass it back to get only newer ones.
    pub last: u64,
}

#[derive(Clone, Default)]
pub struct Term(Arc<Mutex<Terminal>>);

impl Term {
    fn lock(&self) -> MutexGuard<'_, Terminal> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn push(&self, run: u64, source: Option<Source>, kind: LineKind, text: impl Into<String>) {
        let mut t = self.lock();
        t.next_seq += 1;
        let line = Line { seq: t.next_seq, run, t: now(), kind, text: text.into(), source };
        t.lines.push_back(line);
        while t.lines.len() > MAX_LINES {
            t.lines.pop_front();
        }
    }

    pub fn read(&self, after: u64) -> TermView {
        let t = self.lock();
        TermView {
            lines: t.lines.iter().filter(|l| l.seq > after).cloned().collect(),
            running: t.running.clone(),
            last: t.next_seq,
        }
    }

    pub fn clear(&self) {
        self.lock().lines.clear();
    }

    /// Ask a run to stop: the program gets an error at its next step, a launched program is terminated.
    pub fn stop(&self, run: u64) -> Result<(), String> {
        let source = {
            let t = self.lock();
            let r = t.running.iter().find(|r| r.id == run).ok_or(tr("запуск уже закончился"))?;
            r.stop.store(true, Ordering::Relaxed);
            terminate(r.child.load(Ordering::Relaxed));
            r.source
        };
        // Lua checks for a stop between its steps, not inside one call of a C function (the pattern
        // functions are ours and do stop, see pattern.rs; a huge `table.sort` does not). Say so instead of
        // a button that seems dead.
        let term = self.clone();
        std::thread::spawn(move || {
            std::thread::sleep(STOP_GRACE);
            if term.lock().running.iter().any(|r| r.id == run) {
                term.push(
                    run,
                    source,
                    LineKind::Err,
                    tr("программа не отвечает на остановку: она внутри одной долгой операции (например, сортировки огромной таблицы) и закончится сама после неё или при закрытии приложения"),
                );
            }
        });
        Ok(())
    }

    /// The app is closing: stop every run and the programs they launched, those left running in the
    /// background after their run included.
    pub fn stop_all(&self) {
        let t = self.lock();
        for r in &t.running {
            r.stop.store(true, Ordering::Relaxed);
            terminate(r.child.load(Ordering::Relaxed));
        }
        if t.leftovers.is_empty() {
            return;
        }
        // a group is stopped only while one of the processes seen in it is still there: once they are all
        // gone, its number may belong to someone else's programs
        let now = groups();
        for (group, pids) in &t.leftovers {
            if pids.iter().any(|p| now.get(p) == Some(group)) {
                terminate(*group);
            }
        }
    }

    /// The program of a run ended; whatever it left running in its process group is remembered.
    fn note_leftovers(&self, group: u32) {
        let pids: Vec<u32> = groups().into_iter().filter(|(_, g)| *g == group).map(|(p, _)| p).collect();
        if !pids.is_empty() {
            self.lock().leftovers.push((group, pids));
        }
    }
}

/// Every process of the user's: process → its group.
fn groups() -> std::collections::HashMap<u32, u32> {
    let Ok(out) = Command::new("/bin/ps").args(["-A", "-o", "pid=,pgid="]).output() else { return Default::default() };
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|l| {
            let mut it = l.split_whitespace().map(|x| x.parse::<u32>().ok());
            Some((it.next()??, it.next()??))
        })
        .collect()
}

/// Send SIGTERM to a whole process group (a script and everything it started).
fn terminate(group: u32) {
    if group != 0 {
        let _ = Command::new("/bin/kill").args(["-TERM", &format!("-{group}")]).status();
    }
}

// ---------------- running a button ----------------

struct Ctx {
    state: Shared,
    term: Term,
    run: u64,
    universe: Option<u64>,
    /// The panel or console on the map the run belongs to.
    source: Option<Source>,
    stop: Arc<AtomicBool>,
    child: Arc<AtomicU32>,
}

impl Ctx {
    fn stopped(&self) -> bool {
        self.stop.load(Ordering::Relaxed)
    }
    fn say(&self, kind: LineKind, text: impl Into<String>) {
        self.term.push(self.run, self.source, kind, text);
    }
    /// Data for the programs: the notes and stores linked to the panel / console, or all of the map if none is.
    fn vars(&self) -> Result<BTreeMap<String, String>, String> {
        let node = self.source.map(|s| s.node);
        self.with_world(|w, uid| Ok(vars_for(w, uid, node)))
    }
    /// A record of the stores the run sees (`stores_for`).
    fn record(&self, key: &str) -> Result<Option<String>, String> {
        let node = self.source.map(|s| s.node);
        let key = key.trim().to_lowercase();
        self.with_world(|w, uid| {
            Ok(stores_for(w, uid, node, StoreKind::Records).iter().find_map(|&k| node_at(w, k)?.records.get(&key).cloned()))
        })
    }
    /// All records of the stores the run sees; the first store with a key wins.
    fn records(&self) -> Result<BTreeMap<String, String>, String> {
        let node = self.source.map(|s| s.node);
        self.with_world(|w, uid| {
            let mut out = BTreeMap::new();
            for n in stores_for(w, uid, node, StoreKind::Records).iter().filter_map(|&k| node_at(w, k)) {
                for (k, v) in &n.records {
                    out.entry(k.clone()).or_insert_with(|| v.clone());
                }
            }
            Ok(out)
        })
    }
    /// Write records (`None` removes one) into the stores the run sees: a key goes to the store that has it,
    /// a new one to the only store there is. A store may be of another map (taken in by a link).
    /// Returns the names of the stores changed.
    fn put_records(&self, records: Vec<(String, Option<String>)>) -> Result<Vec<String>, String> {
        let uid = self.uid()?;
        let node = self.source.map(|s| s.node);
        let mut st = self.state.lock();
        let stores = stores_for(&st.world, uid, node, StoreKind::Records);
        let mut changed: Vec<Key> = vec![];
        let mut result = Ok(());
        for (key, value) in records {
            let want = key.trim().to_lowercase();
            let owner = stores.iter().copied().find(|&k| node_at(&st.world, k).is_some_and(|n| n.records.contains_key(&want)));
            let target = match (owner, stores.as_slice()) {
                (Some(k), _) => k,
                (None, [only]) => *only,
                (None, []) => {
                    result = Err(tr("хранилища записей нет: добавьте его у ядра и проведите вектор от пульта или консоли к нему").into());
                    break;
                }
                (None, _) => {
                    let e = trf("«{key}»: хранилищ записей несколько, непонятно, в какое записать — проведите вектор только к нужному", &[("key", &key)]);
                    result = Err(e);
                    break;
                }
            };
            // an empty value of a new key changes nothing
            if value.is_none() && owner.is_none() {
                continue;
            }
            let n = st
                .world
                .universes
                .iter_mut()
                .find(|u| u.id == target.0)
                .and_then(|u| u.get_mut(target.1))
                .ok_or(tr("хранилище не найдено"))?;
            if let Err(e) = n.put_record(&key, value) {
                result = Err(e);
                break;
            }
            if !changed.contains(&target) {
                changed.push(target);
            }
        }
        // what was written before an error stays written, like before: the maps it went to are brought up to date
        for u in st.world.universes.iter_mut().filter(|u| changed.iter().any(|k| k.0 == u.id)) {
            crate::sim::refresh(u);
            crate::sim::layout(u);
        }
        if !changed.is_empty() {
            st.index_dirty = true;
        }
        result?;
        Ok(changed.iter().filter_map(|&k| node_at(&st.world, k)).map(|n| n.text.trim().to_string()).collect())
    }
    /// The store of bytes a file `name` of this run belongs to: the one that has it, or for a new file
    /// (`new`) the only store of bytes the run sees. A store may be of another map (taken in by a link).
    fn bytes_store(&self, name: &str, new: bool) -> Result<Key, String> {
        blob::check_name(name)?;
        let node = self.source.map(|s| s.node);
        let stores = self.with_world(|w, uid| Ok(stores_for(w, uid, node, StoreKind::Bytes)))?;
        for &(uid, id) in &stores {
            if blob::size(uid, id, name)?.is_some() {
                return Ok((uid, id));
            }
        }
        match stores.as_slice() {
            [only] if new => Ok(*only),
            [] => Err(tr("хранилища байтов нет: добавьте хранилище у ядра, выберите тип «Байты» и проведите к нему вектор").into()),
            [_] => Err(trf("«{name}»: такого файла в хранилище нет", &[("name", &name)])),
            _ if new => Err(trf("«{name}»: хранилищ байтов несколько, непонятно, в какое записать — проведите вектор только к нужному", &[("name", &name)])),
            _ => Err(trf("«{name}»: такого файла нет ни в одном хранилище", &[("name", &name)])),
        }
    }
    /// The folder of the only store of bytes the run sees, for `$TELICA_STORE_DIR`.
    fn bytes_dir(&self) -> Option<std::path::PathBuf> {
        let node = self.source.map(|s| s.node);
        match self.with_world(|w, uid| Ok(stores_for(w, uid, node, StoreKind::Bytes))).ok()?.as_slice() {
            [(uid, id)] => blob::ensure(*uid, *id).ok(),
            _ => None,
        }
    }
    /// A store of bytes changed on disk: take its file list into the map.
    fn rescan(&self, uid: u64, id: NodeId) -> Result<(), String> {
        with_universe(&self.state, uid, |u| {
            if let Some(n) = u.get_mut(id) {
                n.files = blob::scan(uid, id);
            }
            Ok(())
        })
    }
    fn uid(&self) -> Result<u64, String> {
        self.universe.ok_or_else(|| tr("кнопка не привязана к карте — выберите карту в настройках кнопки").to_string())
    }
    /// Read the bound map.
    fn with_map<T>(&self, f: impl FnOnce(&Universe) -> Result<T, String>) -> Result<T, String> {
        self.with_world(|w, uid| f(w.universes.iter().find(|u| u.id == uid).ok_or(tr("карта кнопки не найдена (удалена?)"))?))
    }
    /// Read the whole world with the id of the bound map (links may lead to other maps).
    fn with_world<T>(&self, f: impl FnOnce(&World, u64) -> Result<T, String>) -> Result<T, String> {
        let uid = self.uid()?;
        let st = self.state.lock();
        if !st.world.universes.iter().any(|u| u.id == uid) {
            return Err(tr("карта кнопки не найдена (удалена?)").into());
        }
        f(&st.world, uid)
    }
}

/// What a run does.
pub enum Job {
    /// A button's Lua program.
    Lua { button: u64, title: String, code: String },
    /// A command typed into a console on the map, run by zsh.
    Shell { command: String },
    /// A script pasted into the terminal's editor, run by zsh as a whole.
    Script { code: String },
}

/// Start a job on its own thread. `universe` is the map its program works with. Returns the run's number.
pub fn start(state: Shared, term: Term, job: Job, universe: Option<u64>, source: Option<Source>) -> u64 {
    let stop = Arc::new(AtomicBool::new(false));
    let child = Arc::new(AtomicU32::new(0));
    let (button, title) = match &job {
        Job::Lua { button, title, .. } => (*button, title.clone()),
        Job::Shell { command } => (0, command.clone()),
        Job::Script { .. } => (0, tr("Скрипт").to_string()),
    };
    let run = {
        let mut t = term.lock();
        t.next_run += 1;
        let id = t.next_run;
        t.running.push(RunInfo {
            id,
            button,
            title: title.clone(),
            started: now(),
            source,
            stop: stop.clone(),
            child: child.clone(),
        });
        id
    };
    let ctx = Arc::new(Ctx { state, term: term.clone(), run, universe, source, stop, child });
    std::thread::spawn(move || {
        let started = Instant::now();
        let result = match &job {
            Job::Lua { code, .. } => {
                ctx.say(LineKind::Info, format!("▶ {title}"));
                execute(&ctx, code, &title)
            }
            Job::Shell { command } => {
                ctx.say(LineKind::Info, format!("$ {command}"));
                shell(&ctx, command)
            }
            Job::Script { code } => {
                ctx.say(LineKind::Info, trf("▶ {title} ({n} стр.)", &[("title", &title), ("n", &code.lines().count())]));
                shell(&ctx, code)
            }
        };
        // what its programs left in the stores of bytes
        if let Some(uid) = ctx.universe {
            let _ = with_universe(&ctx.state, uid, |u| {
                blob::rescan(u);
                Ok(())
            });
        }
        let secs = started.elapsed().as_secs_f32();
        match result {
            Ok(()) => ctx.say(LineKind::Ok, trf("✓ {title} — готово за {secs} с", &[("title", &title), ("secs", &format!("{secs:.1}"))])),
            Err(_) if ctx.stopped() => ctx.say(LineKind::Fail, format!("■ {title} — {}", stopped_text())),
            Err(e) => ctx.say(LineKind::Fail, format!("✗ {title} — {e}")),
        }
        ctx.term.lock().running.retain(|r| r.id != run);
    });
    run
}

/// A console command or a script: zsh runs it in `~/.telica/pult` with the data of the notes and stores in
/// `TELICA_VAR_…`. `key=value` lines it appends to the file `$TELICA_STORE` go to the store afterwards.
fn shell(ctx: &Arc<Ctx>, command: &str) -> Result<(), String> {
    // unique per command even when two runs share a number (tests) or one run starts several commands
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let n = NEXT.fetch_add(1, Ordering::Relaxed);
    let file = std::env::temp_dir().join(format!("telica-store-{}-{}-{n}.txt", std::process::id(), ctx.run));
    std::fs::write(&file, "").map_err(|e| format!("{}: {e}", file.display()))?;
    let r = run_program(ctx, "/bin/zsh", &["-c".to_string(), command.to_string()], false, Some(&file));
    // what it wrote counts even when the command failed afterwards
    let saved = save_store_file(ctx, &file);
    let _ = std::fs::remove_file(&file);
    let r = r?;
    saved?;
    match r.code {
        Some(0) => Ok(()),
        Some(c) => Err(trf("код выхода {c}", &[("c", &c)])),
        None => Err(tr("прервано сигналом").into()),
    }
}

/// Take the `key=value` lines a console command left in its `$TELICA_STORE` file into the store.
fn save_store_file(ctx: &Arc<Ctx>, file: &Path) -> Result<(), String> {
    let size = std::fs::metadata(file).map(|m| m.len()).unwrap_or(0);
    if size == 0 {
        return Ok(());
    }
    if size > MAX_STORE_FILE {
        return Err(tr("$TELICA_STORE: больше 1 МБ — в хранилище не записано").into());
    }
    let text = std::fs::read_to_string(file).map_err(|e| format!("$TELICA_STORE: {e}"))?;
    let (records, skipped) = parse_store_lines(&text);
    if skipped > 0 {
        ctx.say(LineKind::Err, trf("$TELICA_STORE: пропущено строк без «ключ=значение» — {skipped}", &[("skipped", &skipped)]));
    }
    if records.is_empty() {
        return Ok(());
    }
    let n = records.len();
    for name in ctx.put_records(records)? {
        ctx.say(LineKind::Info, trf("хранилище «{name}»: записей обновлено — {n}", &[("name", &name), ("n", &n)]));
    }
    Ok(())
}

/// `key=value` lines (an empty value removes the key) and the number of lines that are not such.
fn parse_store_lines(text: &str) -> (Vec<(String, Option<String>)>, usize) {
    let mut out = vec![];
    let mut skipped = 0;
    for line in text.lines().filter(|l| !l.trim().is_empty()) {
        match line.split_once('=') {
            Some((k, v)) if !k.trim().is_empty() => {
                let v = v.trim();
                out.push((k.trim().to_string(), (!v.is_empty()).then(|| v.to_string())));
            }
            _ => skipped += 1,
        }
    }
    (out, skipped)
}

/// A Lua value as a store keeps it: `nil` removes the record, numbers and booleans become text.
fn record_value(v: &Value) -> mlua::Result<Option<String>> {
    Ok(match v {
        Value::Nil => None,
        Value::String(s) => Some(s.to_str()?.to_string()),
        Value::Integer(i) => Some(i.to_string()),
        Value::Number(n) => Some(n.to_string()),
        Value::Boolean(b) => Some(b.to_string()),
        other => return Err(fail(trf("в хранилище пишется текст, число или true/false, а не {type}", &[("type", &other.type_name())]))),
    })
}

fn execute(ctx: &Arc<Ctx>, code: &str, name: &str) -> Result<(), String> {
    let libs = StdLib::COROUTINE | StdLib::TABLE | StdLib::STRING | StdLib::UTF8 | StdLib::MATH;
    let lua = Lua::new_with(libs, LuaOptions::default()).map_err(|e| lua_err(&e))?;
    lua.set_memory_limit(MEMORY).map_err(|e| lua_err(&e))?;
    let c = ctx.clone();
    lua.set_hook(HookTriggers::new().every_nth_instruction(10_000), move |_, _| {
        if c.stopped() { Err(mlua::Error::runtime(stopped_text())) } else { Ok(VmState::Continue) }
    })
    .map_err(|e| lua_err(&e))?;
    install(&lua, ctx).map_err(|e| lua_err(&e))?;
    // text only: precompiled bytecode is not checked by Lua and a broken one corrupts the whole process
    lua.load(code).set_name(format!("={name}")).set_mode(ChunkMode::Text).exec().map_err(|e| lua_err(&e))
}

/// Whether `code` is a well-formed Lua program, without running anything of it.
pub fn check_syntax(code: &str) -> Result<(), String> {
    let lua = Lua::new_with(StdLib::NONE, LuaOptions::default()).map_err(|e| lua_err(&e))?;
    lua.load(code).set_mode(ChunkMode::Text).into_function().map(|_| ()).map_err(|e| lua_err(&e))
}

/// A Lua error as the user should read it: the message without the stack dump.
fn lua_err(e: &mlua::Error) -> String {
    match e {
        mlua::Error::CallbackError { cause, .. } => lua_err(cause),
        mlua::Error::RuntimeError(s) => s.split("\nstack traceback:").next().unwrap_or(s).to_string(),
        mlua::Error::SyntaxError { message, .. } => trf("ошибка в тексте программы: {message}", &[("message", message)]),
        mlua::Error::MemoryError(_) => tr("программе не хватило памяти (предел 64 МБ)").to_string(),
        other => other.to_string(),
    }
}

/// Turn our error message into a Lua error (the program can catch it with `pcall`).
fn fail(msg: impl std::fmt::Display) -> mlua::Error {
    mlua::Error::runtime(msg)
}

/// `print` / `log` arguments joined like Lua's `print` does.
fn join(args: &Variadic<Value>) -> String {
    args.iter()
        .map(|v| v.to_string().unwrap_or_else(|_| v.type_name().to_string()))
        .collect::<Vec<_>>()
        .join("\t")
}

/// The functions a program sees besides the safe standard libraries.
fn install(lua: &Lua, ctx: &Arc<Ctx>) -> mlua::Result<()> {
    let g = lua.globals();
    // base-library functions that reach the file system
    g.set("dofile", Value::Nil)?;
    g.set("loadfile", Value::Nil)?;
    // pattern functions that a stop can interrupt (Lua's own run to their end inside one call)
    let c = ctx.clone();
    crate::pattern::install(lua, move || c.stopped())?;
    // `load` stays for program text, but never takes bytecode (see `execute`)
    lua.load(
        r#"local raw = load
        load = function(chunk, name, mode, env) return raw(chunk, name, "t", env) end"#,
    )
    .set_mode(ChunkMode::Text)
    .exec()?;

    let c = ctx.clone();
    let log = lua.create_function(move |_, args: Variadic<Value>| {
        c.say(LineKind::Log, join(&args));
        Ok(())
    })?;
    g.set("print", log.clone())?;
    g.set("log", log)?;

    let c = ctx.clone();
    g.set(
        "sleep",
        lua.create_function(move |_, secs: f64| {
            let until = Instant::now() + Duration::from_secs_f64(secs.max(0.0));
            while Instant::now() < until {
                if c.stopped() {
                    return Err(fail(stopped_text()));
                }
                std::thread::sleep(Duration::from_millis(50).min(until.saturating_duration_since(Instant::now())));
            }
            Ok(())
        })?,
    )?;

    let c = ctx.clone();
    g.set(
        "run",
        lua.create_function(move |lua, (program, args): (String, Variadic<Value>)| {
            let args: Vec<String> = args.iter().map(|v| v.to_string().unwrap_or_default()).collect();
            let r = run_program(&c, &program, &args, true, None).map_err(fail)?;
            let t = lua.create_table()?;
            t.set("code", r.code)?;
            t.set("ok", r.code == Some(0))?;
            t.set("out", r.out)?;
            t.set("err", r.err)?;
            Ok(t)
        })?,
    )?;

    // ---- the bound map ----
    let c = ctx.clone();
    g.set(
        "note",
        lua.create_function(move |_, key: String| Ok(c.vars().map_err(fail)?.remove(&key.trim().to_lowercase())))?,
    )?;

    let c = ctx.clone();
    g.set("vars", lua.create_function(move |lua, ()| lua.create_table_from(c.vars().map_err(fail)?))?)?;

    let c = ctx.clone();
    g.set(
        "done",
        lua.create_function(move |_, text: Option<String>| {
            let uid = c.uid().map_err(fail)?;
            let node = c.source.map(|s| s.node);
            let names = with_universe(&c.state, uid, |u| {
                let ids: Vec<NodeId> = match &text {
                    Some(t) => {
                        let want = t.trim().to_lowercase();
                        let n = u
                            .nodes
                            .iter()
                            .find(|n| n.particle == Particle::Proton && n.text.trim().to_lowercase() == want)
                            .ok_or_else(|| trf("на карте нет решения «{t}»", &[("t", t)]))?;
                        vec![n.id]
                    }
                    // no text: the solutions this panel is linked to
                    None => {
                        let ids: Vec<NodeId> = u
                            .links
                            .iter()
                            .filter(|l| Some(l.from) == node && l.kind == LinkType::Runs)
                            .map(|l| l.to)
                            .collect();
                        if ids.is_empty() {
                            return Err(tr("done() без текста отмечает решения, к которым ведёт вектор от пульта, а их нет").into());
                        }
                        ids
                    }
                };
                let mut names = vec![];
                for id in ids {
                    if let Some(n) = u.get_mut(id) {
                        n.status = Some(Status::Done);
                        n.touched = now();
                        names.push(n.text.clone());
                    }
                }
                Ok(names)
            })
            .map_err(fail)?;
            for name in names {
                c.say(LineKind::Info, trf("решение «{name}» — сделано", &[("name", &name)]));
            }
            Ok(())
        })?,
    )?;

    let c = ctx.clone();
    g.set(
        "add_note",
        lua.create_function(move |_, text: String| {
            let uid = c.uid().map_err(fail)?;
            let node = c.source.map(|s| s.node);
            with_universe(&c.state, uid, |u| {
                // next to the panel (in its nucleus' side sphere), or to the first nucleus of the map
                let root = match node.and_then(|id| u.nucleus_of(id)) {
                    Some(g) => g,
                    None => *u.roots().first().ok_or(tr("на карте нет ядра"))?,
                };
                u.grow(root, Particle::Neutron, text.clone(), false).ok_or(tr("не смог добавить заметку"))?;
                Ok(())
            })
            .map_err(fail)
        })?,
    )?;

    // ---- stores on the map ----
    let st = lua.create_table()?;
    let c = ctx.clone();
    st.set("get", lua.create_function(move |_, key: String| c.record(&key).map_err(fail))?)?;
    let c = ctx.clone();
    st.set(
        "set",
        lua.create_function(move |_, (key, value): (String, Value)| {
            let value = record_value(&value)?;
            c.put_records(vec![(key, value)]).map_err(fail)?;
            Ok(())
        })?,
    )?;
    let c = ctx.clone();
    st.set("all", lua.create_function(move |lua, ()| lua.create_table_from(c.records().map_err(fail)?))?)?;
    // files of the stores of bytes: any content, any size
    for (fname, append) in [("write", false), ("append", true)] {
        let c = ctx.clone();
        st.set(
            fname,
            lua.create_function(move |_, (name, data): (String, mlua::LuaString)| {
                let (uid, id) = c.bytes_store(&name, true).map_err(fail)?;
                blob::write(uid, id, &name, &data.as_bytes(), append).map_err(fail)?;
                c.rescan(uid, id).map_err(fail)
            })?,
        )?;
    }
    let c = ctx.clone();
    st.set(
        "read",
        lua.create_function(move |lua, (name, offset, len): (String, Option<u64>, Option<u64>)| {
            let (uid, id) = c.bytes_store(&name, false).map_err(fail)?;
            let offset = offset.unwrap_or(0);
            let size = blob::size(uid, id, &name).map_err(fail)?.unwrap_or(0);
            let len = len.unwrap_or(size.saturating_sub(offset));
            if len > MAX_READ {
                return Err(fail(trf("{name}: за раз читается до 16 МБ — укажите смещение и длину: store.read(имя, смещение, длина)", &[("name", &name)])));
            }
            lua.create_string(blob::read(uid, id, &name, offset, len).map_err(fail)?)
        })?,
    )?;
    let c = ctx.clone();
    st.set(
        "size",
        lua.create_function(move |_, name: String| match c.bytes_store(&name, false) {
            Ok((uid, id)) => blob::size(uid, id, &name).map_err(fail),
            Err(_) => Ok(None),
        })?,
    )?;
    let c = ctx.clone();
    st.set(
        "path",
        lua.create_function(move |_, name: String| {
            let (uid, id) = c.bytes_store(&name, true).map_err(fail)?;
            blob::ensure(uid, id).map_err(fail)?;
            Ok(blob::path(uid, id, &name).map_err(fail)?.to_string_lossy().into_owned())
        })?,
    )?;
    let c = ctx.clone();
    st.set(
        "remove",
        lua.create_function(move |_, name: String| {
            let (uid, id) = c.bytes_store(&name, false).map_err(fail)?;
            blob::remove(uid, id, &name).map_err(fail)?;
            c.rescan(uid, id).map_err(fail)
        })?,
    )?;
    let c = ctx.clone();
    st.set(
        "files",
        lua.create_function(move |_, ()| {
            let node = c.source.map(|s| s.node);
            let stores = c.with_world(|w, uid| Ok(stores_for(w, uid, node, StoreKind::Bytes))).map_err(fail)?;
            let mut names: Vec<String> = stores.iter().flat_map(|&(uid, id)| blob::scan(uid, id)).map(|f| f.name).collect();
            names.sort();
            names.dedup();
            Ok(names)
        })?,
    )?;
    g.set("store", st)?;

    // ---- files inside ~/.telica/pult ----
    g.set(
        "read",
        lua.create_function(|_, path: String| {
            let p = inside(&path).map_err(fail)?;
            let size = std::fs::metadata(&p).map_err(|e| fail(format!("{path}: {e}")))?.len();
            if size > MAX_READ {
                return Err(fail(trf("{path}: файл больше 16 МБ", &[("path", &path)])));
            }
            std::fs::read_to_string(&p).map_err(|e| fail(format!("{path}: {e}")))
        })?,
    )?;
    g.set(
        "write",
        lua.create_function(|_, (path, text): (String, String)| {
            let p = inside(&path).map_err(fail)?;
            if let Some(parent) = p.parent() {
                std::fs::create_dir_all(parent).map_err(|e| fail(format!("{path}: {e}")))?;
            }
            std::fs::write(&p, text).map_err(|e| fail(format!("{path}: {e}")))
        })?,
    )?;
    g.set(
        "append",
        lua.create_function(|_, (path, text): (String, String)| {
            use std::io::Write;
            let p = inside(&path).map_err(fail)?;
            if let Some(parent) = p.parent() {
                std::fs::create_dir_all(parent).map_err(|e| fail(format!("{path}: {e}")))?;
            }
            let mut f = std::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(&p)
                .map_err(|e| fail(format!("{path}: {e}")))?;
            f.write_all(text.as_bytes()).map_err(|e| fail(format!("{path}: {e}")))
        })?,
    )?;
    g.set(
        "exists",
        lua.create_function(|_, path: String| Ok(inside(&path).map_err(fail)?.exists()))?,
    )?;
    g.set(
        "list",
        lua.create_function(|_, path: Option<String>| {
            let rel = path.unwrap_or_default();
            let p = if rel.is_empty() { root().map_err(fail)? } else { inside(&rel).map_err(fail)? };
            let mut names: Vec<String> = std::fs::read_dir(&p)
                .map_err(|e| fail(format!("{rel}: {e}")))?
                .filter_map(|e| e.ok())
                .map(|e| e.file_name().to_string_lossy().into_owned())
                .collect();
            names.sort();
            Ok(names)
        })?,
    )?;
    Ok(())
}

// ---------------- data from notes ----------------

/// A node of some map: (map id, node id).
type Key = (u64, NodeId);

fn node_at(w: &World, (uid, id): Key) -> Option<&Node> {
    w.universes.iter().find(|u| u.id == uid)?.get(id)
}

/// The node that holds the data of `key`: itself, or the original a link points at (if it is still there).
fn holder(w: &World, key: Key) -> Option<Key> {
    let n = node_at(w, key)?;
    match n.source {
        None => Some(key),
        Some(r) => {
            let to = (r.universe, r.node);
            node_at(w, to).filter(|o| o.is_own() && o.particle == n.particle).map(|_| to)
        }
    }
}

/// The notes and stores linked to `device` (a panel or console of map `uid`, or none) by a `Feeds` link,
/// links to other nuclei' notes and stores taken as their originals.
fn fed_by(w: &World, uid: u64, device: Option<NodeId>) -> Vec<Key> {
    let (Some(d), Some(u)) = (device, w.universes.iter().find(|u| u.id == uid)) else { return vec![] };
    u.links.iter().filter(|l| l.to == d && l.kind == LinkType::Feeds).filter_map(|l| holder(w, (uid, l.from))).collect()
}

/// The notes or stores (`particle`) the programs of `device` see: the ones linked to it, or every one of
/// map `uid` (links resolved) if none is.
fn seen(w: &World, uid: u64, device: Option<NodeId>, particle: Particle) -> Vec<Key> {
    let linked = fed_by(w, uid, device);
    let of_kind = |k: &Key| node_at(w, *k).is_some_and(|n| n.particle == particle);
    if !linked.is_empty() {
        return linked.into_iter().filter(of_kind).collect();
    }
    let Some(u) = w.universes.iter().find(|u| u.id == uid) else { return vec![] };
    u.nodes.iter().filter(|n| n.particle == particle).filter_map(|n| holder(w, (uid, n.id))).collect()
}

/// Data for the programs of `device`: the notes and stores linked to it, or every note and store of the
/// map if none is. Notes go first: their key wins over a store's.
fn vars_for(w: &World, uid: u64, device: Option<NodeId>) -> BTreeMap<String, String> {
    let notes = seen(w, uid, device, Particle::Neutron);
    let mut out = vars_of(notes.iter().filter_map(|&k| node_at(w, k)));
    for n in seen(w, uid, device, Particle::Store).iter().filter_map(|&k| node_at(w, k)) {
        for (k, v) in &n.records {
            out.entry(k.clone()).or_insert_with(|| v.clone());
        }
    }
    out
}

/// The stores of `kind` the programs of `device` read and write: the ones linked to it, or every such
/// store of the map if none is.
fn stores_for(w: &World, uid: u64, device: Option<NodeId>, kind: StoreKind) -> Vec<Key> {
    let of_kind = |k: &Key| node_at(w, *k).is_some_and(|n| n.particle == Particle::Store && n.store_kind == kind);
    let mine: Vec<Key> = fed_by(w, uid, device).into_iter().filter(of_kind).collect();
    if mine.is_empty() { seen(w, uid, None, Particle::Store).into_iter().filter(of_kind).collect() } else { mine }
}

/// `key: value` (or `key = value`) lines of the notes, keys in lower case; the first one wins.
fn vars_of<'a>(notes: impl Iterator<Item = &'a Node>) -> BTreeMap<String, String> {
    let mut out = BTreeMap::new();
    for n in notes {
        for line in n.text.lines().chain(n.body.lines()) {
            let cut = match (line.find(':'), line.find('=')) {
                (Some(a), Some(b)) => a.min(b),
                (Some(a), None) | (None, Some(a)) => a,
                (None, None) => continue,
            };
            let key = line[..cut].trim().to_lowercase();
            let value = line[cut + 1..].trim();
            if !key.is_empty() && key.chars().count() <= 40 {
                out.entry(key).or_insert_with(|| value.to_string());
            }
        }
    }
    out
}

/// A note key as an environment variable name: `TELICA_VAR_HOST`; keys that are not plain ASCII are skipped.
fn env_name(key: &str) -> Option<String> {
    let name: String = key.chars().map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_uppercase() } else { '_' }).collect();
    (key.is_ascii() && name.chars().any(|c| c.is_ascii_alphanumeric())).then(|| format!("TELICA_VAR_{name}"))
}

// ---------------- files ----------------

fn root() -> Result<PathBuf, String> {
    let d = dir();
    std::fs::create_dir_all(&d).map_err(|e| format!("{}: {e}", d.display()))?;
    Ok(d)
}

/// A path the program gave, resolved inside `~/.telica/pult`; anything that leads out is refused,
/// symbolic links included.
fn inside(rel: &str) -> Result<PathBuf, String> {
    let p = Path::new(rel);
    let plain = p.components().all(|c| matches!(c, Component::Normal(_) | Component::CurDir));
    if rel.is_empty() || !plain {
        return Err(trf("«{rel}»: путь должен вести внутрь ~/.telica/pult (без «/» в начале и без «..»)", &[("rel", &rel)]));
    }
    let root = root()?;
    let full = root.join(p);
    // the deepest part of the path that exists must really be inside the folder
    let mut probe = full.clone();
    while !probe.exists() && probe.pop() {}
    let real = probe.canonicalize().map_err(|e| format!("{rel}: {e}"))?;
    let real_root = root.canonicalize().map_err(|e| format!("{}: {e}", root.display()))?;
    if !real.starts_with(&real_root) {
        return Err(trf("«{rel}» ведёт за пределы ~/.telica/pult", &[("rel", &rel)]));
    }
    Ok(full)
}

// ---------------- launching programs ----------------

struct Finished {
    code: Option<i32>,
    out: String,
    err: String,
}

/// A program name as the user wrote it: a file in `~/.telica/pult`, a path (`~/` allowed) or a name
/// looked up in PATH.
fn resolve(program: &str) -> PathBuf {
    if let Some(rest) = program.strip_prefix("~/") {
        return store::dir().parent().map(|h| h.join(rest)).unwrap_or_else(|| PathBuf::from(program));
    }
    if !program.contains('/') {
        let local = dir().join(program);
        if local.is_file() {
            return local;
        }
    }
    PathBuf::from(program)
}

/// PATH of an app started from Finder is short; add the usual Homebrew places.
fn path_env() -> String {
    let mut parts: Vec<String> = std::env::var("PATH").unwrap_or_default().split(':').map(String::from).collect();
    for extra in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"] {
        if !parts.iter().any(|p| p == extra) {
            parts.push(extra.to_string());
        }
    }
    parts.retain(|p| !p.is_empty());
    parts.join(":")
}

/// Read a stream line by line into the terminal, keeping up to `MAX_CAPTURE` of it for the program.
fn pump(ctx: Arc<Ctx>, stream: impl Read + Send + 'static, kind: LineKind, keep: Arc<Mutex<String>>, done: Arc<AtomicBool>) {
    std::thread::spawn(move || {
        let mut r = BufReader::new(stream);
        let mut buf = Vec::new();
        let emit = |buf: &[u8]| {
            let line = String::from_utf8_lossy(buf);
            ctx.say(kind, line.trim_end_matches(['\n', '\r']));
            let mut k = keep.lock().unwrap_or_else(|e| e.into_inner());
            if k.len() < MAX_CAPTURE {
                k.push_str(&line);
            }
        };
        // by lines, but never more than MAX_LINE at once: output with no line breaks comes in pieces
        loop {
            let chunk = match r.fill_buf() {
                Ok([]) | Err(_) => break,
                Ok(c) => c,
            };
            let (want, ends) = chunk.iter().position(|&b| b == b'\n').map_or((chunk.len(), false), |i| (i + 1, true));
            let n = want.min(MAX_LINE - buf.len());
            buf.extend_from_slice(&chunk[..n]);
            r.consume(n);
            if (ends && n == want) || buf.len() >= MAX_LINE {
                emit(&buf);
                buf.clear();
            }
        }
        if !buf.is_empty() {
            emit(&buf);
        }
        done.store(true, Ordering::Relaxed);
    });
}

/// Start a program, show its output in the terminal and wait for it. `announce`: show the command line
/// and the exit code (a console shows the command itself already).
/// `store_file`: a console command's `$TELICA_STORE` (see `shell`).
fn run_program(ctx: &Arc<Ctx>, program: &str, args: &[String], announce: bool, store_file: Option<&Path>) -> Result<Finished, String> {
    if ctx.stopped() {
        return Err(stopped_text().into());
    }
    let path = resolve(program);
    let mut cmd = Command::new(&path);
    cmd.args(args)
        .current_dir(root()?)
        .env("PATH", path_env())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0); // its own group: stopping it stops what it started too
    if let Some(uid) = ctx.universe
        && let Ok(title) = ctx.with_map(|u| Ok(u.title.clone()))
        && let Ok(vars) = ctx.vars()
    {
        cmd.env("TELICA_MAP", title).env("TELICA_MAP_ID", uid.to_string());
        for (k, v) in vars {
            if let Some(name) = env_name(&k) {
                cmd.env(name, v);
            }
        }
    }
    if let Some(f) = store_file {
        cmd.env("TELICA_STORE", f);
    }
    if let Some(d) = ctx.bytes_dir() {
        cmd.env("TELICA_STORE_DIR", d);
    }
    if announce {
        ctx.say(LineKind::Info, format!("$ {program} {}", args.join(" ")).trim_end().to_string());
    }
    let mut child: Child = cmd.spawn().map_err(|e| {
        let hint = match e.kind() {
            std::io::ErrorKind::NotFound => tr(" — нет такой программы (проверьте имя или путь)"),
            std::io::ErrorKind::PermissionDenied => tr(" — файл не исполняемый: chmod +x или run(\"bash\", \"файл\")"),
            _ => "",
        };
        format!("{program}: {e}{hint}")
    })?;
    ctx.child.store(child.id(), Ordering::Relaxed);

    let out = Arc::new(Mutex::new(String::new()));
    let err = Arc::new(Mutex::new(String::new()));
    let out_done = Arc::new(AtomicBool::new(false));
    let err_done = Arc::new(AtomicBool::new(false));
    if let Some(s) = child.stdout.take() {
        pump(ctx.clone(), s, LineKind::Out, out.clone(), out_done.clone());
    }
    if let Some(s) = child.stderr.take() {
        pump(ctx.clone(), s, LineKind::Err, err.clone(), err_done.clone());
    }

    let status = loop {
        match child.try_wait() {
            Ok(Some(s)) => break s,
            Ok(None) => {}
            Err(e) => {
                ctx.child.store(0, Ordering::Relaxed);
                return Err(format!("{program}: {e}"));
            }
        }
        if ctx.stopped() {
            terminate(child.id());
            std::thread::sleep(Duration::from_millis(500));
            let _ = child.kill();
            let _ = child.wait();
            ctx.child.store(0, Ordering::Relaxed);
            return Err(stopped_text().into());
        }
        std::thread::sleep(Duration::from_millis(30));
    };
    ctx.child.store(0, Ordering::Relaxed);
    ctx.term.note_leftovers(child.id());
    // the rest of the output; a program left running in the background may keep the pipe open
    let wait_until = Instant::now() + Duration::from_secs(2);
    while !(out_done.load(Ordering::Relaxed) && err_done.load(Ordering::Relaxed)) && Instant::now() < wait_until {
        std::thread::sleep(Duration::from_millis(20));
    }
    let take = |m: &Arc<Mutex<String>>| std::mem::take(&mut *m.lock().unwrap_or_else(|e| e.into_inner()));
    let code = status.code();
    if announce {
        ctx.say(LineKind::Info, match code {
            Some(c) => trf("код выхода {c}", &[("c", &c)]),
            None => tr("программа прервана сигналом").to_string(),
        });
    }
    Ok(Finished { code, out: take(&out), err: take(&err) })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::World;

    fn ctx_for(world: World, universe: Option<u64>) -> Arc<Ctx> {
        let state = crate::Shared::for_tests(world);
        Arc::new(Ctx {
            state,
            term: Term::default(),
            run: 1,
            universe,
            source: None,
            stop: Arc::new(AtomicBool::new(false)),
            child: Arc::new(AtomicU32::new(0)),
        })
    }

    fn texts(ctx: &Ctx, kind: LineKind) -> Vec<String> {
        ctx.term.read(0).lines.into_iter().filter(|l| l.kind == kind).map(|l| l.text).collect()
    }

    #[test]
    fn sandbox_has_no_system_access() {
        let ctx = ctx_for(World::demo(), None);
        let code = "log(type(io), type(os), type(require), type(dofile), type(loadfile), type(debug))";
        execute(&ctx, code, "t").unwrap();
        assert_eq!(texts(&ctx, LineKind::Log), vec!["nil\tnil\tnil\tnil\tnil\tnil"]);
    }

    #[test]
    fn sandbox_takes_no_bytecode() {
        let ctx = ctx_for(World::demo(), None);
        // `load` still runs text, but turns down a precompiled chunk even when asked for "b"
        let code = r#"log(load("return 1 + 1")())
            local f, err = load(string.dump(function() end), "x", "b")
            log(f == nil, err ~= nil)"#;
        execute(&ctx, code, "t").unwrap();
        assert_eq!(texts(&ctx, LineKind::Log), vec!["2", "true\ttrue"]);
        // the program itself is text only too
        assert!(execute(&ctx, "\x1bLua", "t").is_err());
    }

    #[test]
    fn notes_give_vars_and_done_marks_a_solution() {
        let mut w = World::demo();
        let u = &mut w.universes[0];
        let g = u.roots()[0];
        u.grow(g, Particle::Neutron, "Роутер\nhost: 192.168.1.1\nUser = admin".into(), false);
        let uid = u.id;
        let ctx = ctx_for(w, Some(uid));
        execute(&ctx, "log(note('host'), note('USER'), note('нет')); done('Продать машину')", "t").unwrap();
        assert_eq!(texts(&ctx, LineKind::Log), vec!["192.168.1.1\tadmin\tnil"]);
        let st = ctx.state.lock();
        let car = st.world.universes[0].nodes.iter().find(|n| n.text == "Продать машину").unwrap();
        assert_eq!(car.status, Some(Status::Done));
    }

    #[test]
    fn linked_notes_and_solutions_of_a_panel_on_the_map() {
        let mut w = World::demo();
        let u = &mut w.universes[0];
        let g = u.roots()[0];
        let a = u.grow(g, Particle::Neutron, "host: a.local".into(), false).unwrap();
        u.grow(g, Particle::Neutron, "host: b.local\nport: 22".into(), false).unwrap();
        let pult = u.grow(g, Particle::Pult, "Роутер".into(), false).unwrap();
        let car = u.nodes.iter().find(|n| n.text == "Продать машину").unwrap().id;
        let uid = u.id;
        // no note linked yet: every note of the map, the first one wins
        let mut ctx = ctx_for(w, Some(uid));
        Arc::get_mut(&mut ctx).unwrap().source = Some(Source { universe: uid, node: pult });
        execute(&ctx, "log(note('host'), note('port'))", "t").unwrap();
        assert!(execute(&ctx, "done()", "t").unwrap_err().contains("вектор"));
        {
            let mut st = ctx.state.lock();
            let u = &mut st.world.universes[0];
            // a vector pulled from the panel onto a note still runs note → panel
            assert_eq!(u.connect(pult, a).unwrap(), LinkType::Feeds);
            assert_eq!(u.connect(pult, car).unwrap(), LinkType::Runs);
        }
        execute(&ctx, "log(note('host'), note('port')); done()", "t").unwrap();
        assert_eq!(texts(&ctx, LineKind::Log), vec!["a.local\t22", "a.local\tnil"]);
        let st = ctx.state.lock();
        let u = &st.world.universes[0];
        assert_eq!(u.get(car).unwrap().status, Some(Status::Done));
        assert!(u.links.iter().any(|l| l.from == a && l.to == pult && l.kind == LinkType::Feeds));
    }

    #[test]
    fn panels_and_consoles_are_neutral_and_sit_aside() {
        let mut w = World::demo();
        let u = &mut w.universes[0];
        let g = u.roots()[0];
        crate::sim::refresh(u);
        let before = crate::sim::odds(u, g);
        let p = u.grow(g, Particle::Pult, "Пульт".into(), false).unwrap();
        let c = u.grow(g, Particle::Console, "Консоль".into(), false).unwrap();
        let s = u.grow(g, Particle::Store, "Хранилище".into(), false).unwrap();
        u.get_mut(s).unwrap().put_record("k", Some("v".into())).unwrap();
        let car = u.nodes.iter().find(|n| n.text == "Продать машину").unwrap().id;
        u.connect(p, car).unwrap();
        crate::sim::refresh(u);
        crate::sim::layout(u);
        assert_eq!(crate::sim::odds(u, g), before);
        let main = crate::sim::orbit_rect(u, g);
        for id in [p, c, s] {
            assert!(u.get(id).unwrap().x() > main.x1, "side sphere, right of the main field");
        }
        assert!(u.describe(g).find("Пульт").is_none(), "the AI does not see the tools");
        assert!(u.describe(g).find("Хранилище").is_none());
        // the records survive a save and load; older data without them reads as an empty store
        let json = serde_json::to_string(u.get(s).unwrap()).unwrap();
        assert!(json.contains("\"records\":{\"k\":\"v\"}"), "{json}");
        let back: crate::model::Node = serde_json::from_str(&json.replace(",\"records\":{\"k\":\"v\"}", "")).unwrap();
        assert!(back.records.is_empty() && back.particle == Particle::Store);
    }

    /// A map with a console and a panel, and a store linked to both.
    fn with_store() -> (Arc<Ctx>, NodeId, NodeId, NodeId) {
        let mut w = World::demo();
        let u = &mut w.universes[0];
        let g = u.roots()[0];
        let store = u.grow(g, Particle::Store, "Сборки".into(), false).unwrap();
        let pult = u.grow(g, Particle::Pult, "Пульт".into(), false).unwrap();
        let console = u.grow(g, Particle::Console, "Консоль".into(), false).unwrap();
        // pulled from the device onto the store: turned around, the store feeds the device
        assert_eq!(u.connect(pult, store).unwrap(), LinkType::Feeds);
        assert_eq!(u.connect(store, console).unwrap(), LinkType::Feeds);
        assert!(u.links.iter().any(|l| l.from == store && l.to == pult));
        let uid = u.id;
        let mut ctx = ctx_for(w, Some(uid));
        Arc::get_mut(&mut ctx).unwrap().source = Some(Source { universe: uid, node: pult });
        (ctx, store, pult, console)
    }

    fn records_of(ctx: &Ctx, id: NodeId) -> BTreeMap<String, String> {
        ctx.state.lock().world.universes[0].get(id).unwrap().records.clone()
    }

    #[test]
    fn a_link_takes_a_store_of_another_map() {
        let mut w = World::demo();
        let other = w.add_universe("Склад".into(), "Цель".into());
        let (oid, og) = (w.universes[other].id, w.universes[other].roots()[0]);
        let far = w.universes[other].grow(og, Particle::Store, "Общее".into(), false).unwrap();
        w.universes[other].get_mut(far).unwrap().put_record("host", Some("a.local".into())).unwrap();
        let u = &mut w.universes[0];
        let g = u.roots()[0];
        let link = u.add_ref(g, crate::model::NodeRef { universe: oid, node: far }, Particle::Store).unwrap();
        let console = u.grow(g, Particle::Console, "Консоль".into(), false).unwrap();
        assert_eq!(u.connect(link, console).unwrap(), LinkType::Feeds);
        let uid = u.id;
        let mut ctx = ctx_for(w, Some(uid));
        Arc::get_mut(&mut ctx).unwrap().source = Some(Source { universe: uid, node: console });
        execute(&ctx, "log(note('host')); store.set('port', 22)", "t").unwrap();
        assert_eq!(texts(&ctx, LineKind::Log), vec!["a.local"], "the original's records are data");
        let st = ctx.state.lock();
        let far_records = &st.world.universes[other].get(far).unwrap().records;
        assert_eq!(far_records.get("port").map(String::as_str), Some("22"), "written into the original");
        assert!(st.world.universes[0].get(link).unwrap().records.is_empty(), "the link holds nothing");
    }

    #[test]
    fn a_linked_console_takes_no_data_here() {
        let mut w = World::demo();
        let other = w.add_universe("Сервер".into(), "Цель".into());
        let (oid, og) = (w.universes[other].id, w.universes[other].roots()[0]);
        let far = w.universes[other].grow(og, Particle::Console, "Деплой".into(), false).unwrap();
        let u = &mut w.universes[0];
        let g = u.roots()[0];
        let link = u.add_ref(g, crate::model::NodeRef { universe: oid, node: far }, Particle::Console).unwrap();
        let note = u.grow(g, Particle::Neutron, "host: x".into(), false).unwrap();
        assert!(u.connect(note, link).is_err());
    }

    #[test]
    fn a_panel_reads_and_writes_its_store() {
        let (ctx, store, _, _) = with_store();
        execute(&ctx, "store.set('Version', 3); store.set('ok', true); store.set('tag', 'v1.2')", "t").unwrap();
        let r = records_of(&ctx, store);
        assert_eq!(r.get("version").map(String::as_str), Some("3"), "keys in lower case, numbers as text");
        assert_eq!(r.get("ok").map(String::as_str), Some("true"));
        execute(&ctx, "store.set('tag', nil); local a = store.all(); log(store.get('VERSION'), store.get('tag'), a.ok, note('version'))", "t")
            .unwrap();
        assert_eq!(texts(&ctx, LineKind::Log), vec!["3	nil	true	3"], "a store's records are data like a note's");
        assert!(!records_of(&ctx, store).contains_key("tag"), "nil removes a record");
        assert!(execute(&ctx, "store.set('x', {})", "t").unwrap_err().contains("текст, число"));
    }

    #[test]
    fn a_console_writes_through_its_file() {
        let (ctx, store, _, console) = with_store();
        let mut ctx = ctx;
        Arc::get_mut(&mut ctx).unwrap().source = Some(Source { universe: ctx.universe.unwrap(), node: console });
        shell(&ctx, "echo 'build=42' >> \"$TELICA_STORE\"; echo 'not a record' >> \"$TELICA_STORE\"; exit 1").unwrap_err();
        assert_eq!(records_of(&ctx, store).get("build").map(String::as_str), Some("42"), "written even though it failed");
        assert!(texts(&ctx, LineKind::Err).iter().any(|t| t.contains("пропущено")));
        // the next command sees it among the data
        shell(&ctx, "echo $TELICA_VAR_BUILD; echo 'build=' >> \"$TELICA_STORE\"").unwrap();
        assert_eq!(texts(&ctx, LineKind::Out), vec!["42"]);
        assert!(records_of(&ctx, store).is_empty(), "an empty value removes the key");
    }

    #[test]
    fn writes_go_to_one_clear_store() {
        let (ctx, first, pult, _) = with_store();
        execute(&ctx, "store.set('a', 1)", "t").unwrap();
        let second = {
            let mut st = ctx.state.lock();
            let u = &mut st.world.universes[0];
            let g = u.roots()[0];
            let s = u.grow(g, Particle::Store, "Второе".into(), false).unwrap();
            u.connect(s, pult).unwrap();
            s
        };
        // a key that is already somewhere stays there; a new one has nowhere obvious to go
        execute(&ctx, "store.set('a', 2)", "t").unwrap();
        assert_eq!(records_of(&ctx, first).get("a").map(String::as_str), Some("2"));
        assert!(execute(&ctx, "store.set('b', 1)", "t").unwrap_err().contains("несколько"));
        assert!(records_of(&ctx, second).is_empty());
    }

    #[test]
    fn a_store_of_bytes_keeps_files() {
        let (ctx, records, _, console) = with_store();
        let uid = ctx.universe.unwrap();
        let bytes = {
            let mut st = ctx.state.lock();
            let u = &mut st.world.universes[0];
            let s = u.grow(u.roots()[0], Particle::Store, "Веса".into(), false).unwrap();
            u.get_mut(s).unwrap().store_kind = StoreKind::Bytes;
            u.connect(s, console).unwrap();
            s
        };
        let mut ctx = ctx;
        Arc::get_mut(&mut ctx).unwrap().source = Some(Source { universe: uid, node: console });
        // the console sees one store of bytes: the program writes zero bytes and all the rest as they are
        execute(&ctx, "store.write('w.bin', '\\0\\1\\255'); store.append('w.bin', 'MZ')", "t").unwrap();
        execute(&ctx, "local d = store.read('w.bin', 1, 2); log(#d, d:byte(1), d:byte(2), store.size('w.bin'), store.size('нет'))", "t")
            .unwrap();
        assert_eq!(texts(&ctx, LineKind::Log), vec!["2\t1\t255\t5\tnil"]);
        {
            let st = ctx.state.lock();
            let n = st.world.universes[0].get(bytes).unwrap();
            assert_eq!(n.files.iter().map(|f| (f.name.as_str(), f.size)).collect::<Vec<_>>(), vec![("w.bin", 5)]);
        }
        assert!(execute(&ctx, "store.write('../x', 'a')", "t").unwrap_err().contains("имя файла"));
        // records still go to the store of records; files of a shell command come into the list after it
        execute(&ctx, "store.set('k', 1)", "t").unwrap();
        assert_eq!(records_of(&ctx, records).get("k").map(String::as_str), Some("1"));
        let path = blob::path(uid, bytes, "w.bin").unwrap();
        shell(&ctx, "printf abc > \"$TELICA_STORE_DIR/out.txt\"").unwrap();
        crate::blob::rescan(&mut ctx.state.lock().world.universes[0]);
        let st = ctx.state.lock();
        let names: Vec<String> = st.world.universes[0].get(bytes).unwrap().files.iter().map(|f| f.name.clone()).collect();
        assert_eq!(names, vec!["out.txt", "w.bin"]);
        drop(st);
        execute(&ctx, &format!("assert(store.path('w.bin') == '{}'); store.remove('w.bin'); log(#store.files())", path.display()), "t").unwrap();
        assert_eq!(texts(&ctx, LineKind::Log).last().map(String::as_str), Some("1"));
    }

    #[test]
    fn store_limits() {
        let mut n = crate::model::Node::new(Particle::Store, "s".into());
        assert!(n.put_record("  ", Some("x".into())).is_err());
        assert!(n.put_record(&"k".repeat(41), Some("x".into())).is_err());
        assert!(n.put_record("k", Some("x".repeat(4001))).is_err());
        assert_eq!(n.put_record(" Ключ ", Some("значение".into())).unwrap(), "ключ");
        assert!(n.search_text().contains("ключ: значение"));
        n.put_record("ключ", Some(String::new())).unwrap();
        assert!(n.records.is_empty());
    }

    #[test]
    fn errors_read_plainly() {
        let ctx = ctx_for(World::demo(), None);
        let e = execute(&ctx, "done('x')", "t").unwrap_err();
        assert!(e.contains("не привязана к карте"), "{e}");
        assert!(!e.contains("stack traceback"), "{e}");
        let e = execute(&ctx, "if then", "t").unwrap_err();
        assert!(e.starts_with("ошибка в тексте программы"), "{e}");
    }

    #[test]
    fn stop_breaks_an_endless_loop() {
        let ctx = ctx_for(World::demo(), None);
        let stop = ctx.stop.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(100));
            stop.store(true, Ordering::Relaxed);
        });
        let e = execute(&ctx, "while true do end", "t").unwrap_err();
        assert!(e.contains(stopped_text()), "{e}");
    }

    #[test]
    fn run_captures_output_and_exit_code() {
        let ctx = ctx_for(World::demo(), None);
        execute(&ctx, "local r = run('/bin/sh', '-c', 'echo привет; echo oops >&2; exit 3') log(r.code, r.ok, r.out, r.err)", "t")
            .unwrap();
        assert_eq!(texts(&ctx, LineKind::Out), vec!["привет"]);
        assert_eq!(texts(&ctx, LineKind::Err), vec!["oops"]);
        assert_eq!(texts(&ctx, LineKind::Log), vec!["3\tfalse\tпривет\n\toops\n"]);
    }

    #[test]
    fn stop_interrupts_a_heavy_pattern() {
        let ctx = ctx_for(World::demo(), None);
        let c = ctx.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(200));
            c.stop.store(true, Ordering::Relaxed);
        });
        let started = Instant::now();
        let e = execute(&ctx, r#"local s = string.rep("a", 20000) return s:find(".-.-.-.-b")"#, "t").unwrap_err();
        assert!(e.contains(stopped_text()), "{e}");
        assert!(started.elapsed() < Duration::from_secs(3));
    }

    #[test]
    fn output_without_line_breaks_comes_in_pieces() {
        let ctx = ctx_for(World::demo(), None);
        let n = MAX_LINE * 2 + 100;
        execute(&ctx, &format!("run('/bin/sh', '-c', 'head -c {n} /dev/zero | tr \"\\\\0\" x')"), "t").unwrap();
        let out = texts(&ctx, LineKind::Out);
        assert_eq!(out.iter().map(|l| l.len()).collect::<Vec<_>>(), vec![MAX_LINE, MAX_LINE, 100]);
    }

    #[test]
    fn programs_left_in_the_background_stop_with_the_app() {
        let ctx = ctx_for(World::demo(), None);
        // the script ends at once; the sleep it started stays in its process group
        execute(&ctx, "run('/bin/sh', '-c', 'sleep 30 >/dev/null 2>&1 &')", "t").unwrap();
        let left = ctx.term.lock().leftovers.clone();
        assert_eq!(left.len(), 1, "the background sleep is remembered");
        let (group, pids) = &left[0];
        ctx.term.stop_all();
        std::thread::sleep(Duration::from_millis(300));
        let now = groups();
        assert!(!pids.iter().any(|p| now.get(p) == Some(group)), "stopped with the app");
    }

    #[test]
    fn script_runs_as_a_whole() {
        let ctx = ctx_for(World::demo(), None);
        shell(&ctx, "cd /\nx=один\necho \"$x $(pwd)\"\nexit 2").unwrap_err();
        assert_eq!(texts(&ctx, LineKind::Out), vec!["один /"]);
    }

    #[test]
    fn paths_stay_inside_the_folder() {
        assert!(inside("../world.db").is_err());
        assert!(inside("/etc/passwd").is_err());
        assert!(inside("").is_err());
        assert!(inside("a/b/c.txt").unwrap().starts_with(dir()));
    }

    #[test]
    fn env_names() {
        assert_eq!(env_name("host").as_deref(), Some("TELICA_VAR_HOST"));
        assert_eq!(env_name("api key").as_deref(), Some("TELICA_VAR_API_KEY"));
        assert_eq!(env_name("адрес"), None);
    }
}
