//! Data model. This is also the on-disk JSON format (see README.md).
//! Unknown fields are ignored and every new field has a default, so the format can grow.
//!
//! Structure of a universe: a chain of *stages*. Each stage is a nucleus (`goal`) with an orbit of
//! electrons / protons / neutrons below it. The orbit feeds two outcomes: "it works" (fed by protons)
//! and "it fails" (fed by electrons). Each outcome is either final or grows the next nucleus.

use crate::i18n::{tr, trf};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};
use std::time::{SystemTime, UNIX_EPOCH};

pub const FORMAT_VERSION: u32 = 8;
/// Share of its force a proton aimed at a problem takes away from what is left of it.
pub const WEAKEN: f32 = 1.0;
/// Share of what is left of a cause it adds to the chance of the problem it causes.
pub const CAUSE: f32 = 0.3;
/// Below this chance a problem counts as resolved.
pub const RESOLVED: f32 = 0.03;

/// Half the width of a control panel or console window on the map (`DEVICE_HALF_W` in theme.ts).
pub const DEVICE_HALF_W: f32 = 120.0;
/// Most records a store keeps, longest key and value (characters): the whole map goes to the interface
/// several times a second, so a store holds small values, not files (those go to `~/.telica/pult`).
const MAX_RECORDS: usize = 500;
const MAX_RECORD_KEY: usize = 40;
const MAX_RECORD_VALUE: usize = 4000;

pub type NodeId = u64;

pub fn now() -> f64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs_f64()).unwrap_or(0.0)
}

// ---------- particles ----------

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Particle {
    /// Nucleus of a stage: the result this stage works toward.
    Goal,
    /// (−) problem / risk. Its weight is set by hand, feeds "it fails".
    Electron,
    /// (+) solution. Weakens the electrons it is aimed at and through them feeds "it works".
    Proton,
    /// (0) neutral information: context, a fact, a note. Influences nothing, has no links.
    Neutron,
    /// "It works" / "it fails" — grows out of the orbit.
    #[serde(alias = "scenario")]
    Outcome,
    /// Control panel on the map: buttons with small Lua programs (`Node::buttons`, see `pult.rs`).
    /// Neutral like a neutron: lives in the side sphere and influences no odds.
    Pult,
    /// Command console on the map: shell commands the user types (see `pult.rs`). Neutral like a neutron.
    Console,
    /// Data store on the map: `key → value` records (`Node::records`) that the programs of the panels and
    /// consoles it is linked to read and write. Neutral like a neutron.
    Store,
}

impl Particle {
    pub fn short(self) -> &'static str {
        match self {
            Particle::Goal => "ядро",
            Particle::Electron => "проблема",
            Particle::Proton => "решение",
            Particle::Neutron => "заметка",
            Particle::Outcome => "итог",
            Particle::Pult => "пульт",
            Particle::Console => "консоль",
            Particle::Store => "хранилище",
        }
    }
    /// The name in the interface language, for messages to the user (`short` is for the guide, in Russian).
    pub fn shown(self) -> &'static str {
        match self {
            Particle::Goal => tr("ядро"),
            Particle::Electron => tr("проблема"),
            Particle::Proton => tr("решение"),
            Particle::Neutron => tr("заметка"),
            Particle::Outcome => tr("итог"),
            Particle::Pult => tr("пульт"),
            Particle::Console => tr("консоль"),
            Particle::Store => tr("хранилище"),
        }
    }
    pub fn key(self) -> &'static str {
        match self {
            Particle::Goal => "goal",
            Particle::Electron => "electron",
            Particle::Proton => "proton",
            Particle::Neutron => "neutron",
            Particle::Outcome => "outcome",
            Particle::Pult => "pult",
            Particle::Console => "console",
            Particle::Store => "store",
        }
    }
    pub fn from_key(s: &str) -> Option<Self> {
        [
            Particle::Goal,
            Particle::Electron,
            Particle::Proton,
            Particle::Neutron,
            Particle::Outcome,
            Particle::Pult,
            Particle::Console,
            Particle::Store,
        ]
        .into_iter()
        .find(|p| p.key() == s)
    }
    /// Lives in the side sphere of a nucleus (notes, control panels, consoles, stores), not in its main field.
    pub fn is_info(self) -> bool {
        matches!(self, Particle::Neutron | Particle::Pult | Particle::Console | Particle::Store)
    }
    /// Runs things: a control panel or a console.
    pub fn is_device(self) -> bool {
        matches!(self, Particle::Pult | Particle::Console)
    }
    /// Lives in the side sphere of data of a nucleus, below its side sphere of notes.
    pub fn in_data_zone(self) -> bool {
        self == Particle::Store
    }
    /// Drawn as a wide window on the map (`DEVICE_HALF_W`): a panel, a console or a store.
    pub fn is_window(self) -> bool {
        self.is_device() || self == Particle::Store
    }
    /// Can be taken into the side sphere of links of another nucleus (`Node::source`): a note, a console or a store.
    pub fn can_be_linked(self) -> bool {
        matches!(self, Particle::Neutron | Particle::Console | Particle::Store)
    }
    /// Gives data to panels and consoles over a `Feeds` link: a note or a store.
    pub fn is_data(self) -> bool {
        matches!(self, Particle::Neutron | Particle::Store)
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Branch {
    Success,
    Fail,
}

impl Branch {
    pub fn label(self) -> &'static str {
        match self {
            Branch::Success => tr("Итог +"),
            Branch::Fail => tr("Итог −"),
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    Todo,
    Doing,
    Done,
}

impl Status {
    pub fn label(self) -> &'static str {
        match self {
            Status::Todo => "в планах",
            Status::Doing => "делаю",
            Status::Done => "сделано",
        }
    }
    /// How strongly a proton in this status acts: a plan alone takes nothing away, work under way — half.
    pub fn force(self) -> f32 {
        match self {
            Status::Todo => 0.0,
            Status::Doing => 0.5,
            Status::Done => 1.0,
        }
    }
}

// ---------- spheres ----------

/// What a sphere (stage) is about. Sets the names of its particles and poles and whether a proton's status counts.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SphereKind {
    /// Actions vs problems: an action acts with the force of its status.
    #[default]
    Plan,
    /// Arguments for vs against (true or fake?): only the weights set by hand count.
    Check,
    /// Own names, statuses count like in a plan.
    Custom,
}

impl SphereKind {
    /// Whether a proton's status (todo / doing / done) scales its force.
    pub fn has_status(self) -> bool {
        self != SphereKind::Check
    }
    pub fn names(self) -> Names {
        let n = |a: &str, b: &str, c: &str, d: &str, e: &str| Names {
            plus: a.into(),
            minus: b.into(),
            neutral: c.into(),
            positive: d.into(),
            negative: e.into(),
        };
        match self {
            SphereKind::Plan | SphereKind::Custom => n(tr("решение"), tr("проблема"), tr("заметка"), tr("Итог +"), tr("Итог −")),
            SphereKind::Check => n(tr("за"), tr("против"), tr("заметка"), tr("Правда"), tr("Фейк")),
        }
    }
}

/// Names of the sphere's particles and of its two poles (outcomes).
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub struct Names {
    pub plus: String,
    pub minus: String,
    pub neutral: String,
    pub positive: String,
    pub negative: String,
}

fn is_default_kind(k: &SphereKind) -> bool {
    *k == SphereKind::Plan
}

// ---------- links ----------

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LinkType {
    /// nucleus → electron/proton: belongs to this nucleus' orbit.
    Orbit,
    /// proton → electron: drains the problem.
    Weakens,
    /// format v2 (neutron → electron), removed on load: neutrons have no links now.
    Absorbs,
    /// electron → electron (root cause) or proton → electron (side effect of an action).
    Causes,
    /// proton → proton: "do this first".
    LeadsTo,
    /// outcome → nucleus: the outcome became the next stage.
    Next,
    /// electron/proton → nucleus: the element is worked out by a nucleus nested in it;
    /// the odds of that nucleus scale the element's strength (`Universe::inner_share`).
    Inner,
    /// neutron / store → control panel / console: the note's `key: value` lines (the store's records) are
    /// data for its programs; a store also takes what they write (`pult.rs`).
    Feeds,
    /// control panel → proton: `done()` in its programs marks this solution done.
    Runs,
    /// outcome → control panel / console: the road ends with something to run. The device hangs
    /// under the outcome (`parent`), not in a nucleus' sphere (`orbit` is `None`).
    Ends,
    // --- format v1, converted on load ---
    Blocks,
    IfSuccess,
    IfFail,
}

impl LinkType {
    pub fn label(self) -> &'static str {
        match self {
            LinkType::Orbit => "в контуре ядра",
            LinkType::Weakens => "ослабляет",
            LinkType::Absorbs => "поглощает",
            LinkType::Causes => "порождает",
            LinkType::LeadsTo => "сначала, потом",
            LinkType::Next => "следующее ядро",
            LinkType::Inner => "вложенное ядро",
            LinkType::Feeds => "данные для",
            LinkType::Runs => "исполняет",
            LinkType::Ends => "завершает",
            LinkType::Blocks => "мешает",
            LinkType::IfSuccess => "если получится",
            LinkType::IfFail => "если не получится",
        }
    }
    /// The name in the interface language, for the user (`label` is for the guide, in Russian).
    pub fn shown(self) -> &'static str {
        match self {
            LinkType::Orbit => tr("в контуре ядра"),
            LinkType::Weakens => tr("ослабляет"),
            LinkType::Absorbs => tr("поглощает"),
            LinkType::Causes => tr("порождает"),
            LinkType::LeadsTo => tr("сначала, потом"),
            LinkType::Next => tr("следующее ядро"),
            LinkType::Inner => tr("вложенное ядро"),
            LinkType::Feeds => tr("данные для"),
            LinkType::Runs => tr("исполняет"),
            LinkType::Ends => tr("завершает"),
            LinkType::Blocks => tr("мешает"),
            LinkType::IfSuccess => tr("если получится"),
            LinkType::IfFail => tr("если не получится"),
        }
    }
}

fn one() -> f32 {
    1.0
}
fn is_false(b: &bool) -> bool {
    !*b
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Link {
    pub from: NodeId,
    pub to: NodeId,
    #[serde(rename = "type")]
    pub kind: LinkType,
    #[serde(default = "one")]
    pub power: f32,
}

/// Which link a new link `from → to` should be, if any (when the user connects two existing nodes).
pub fn infer_link(from: Particle, to: Particle) -> Option<LinkType> {
    use Particle::*;
    Some(match (from, to) {
        (Proton, Electron) => LinkType::Weakens,
        (Electron, Electron) => LinkType::Causes,
        (Proton, Proton) => LinkType::LeadsTo,
        (Neutron | Store, Pult | Console) => LinkType::Feeds,
        (Pult, Proton) => LinkType::Runs,
        _ => return None,
    })
}

/// When a `child` particle is grown from `parent`: link type and whether the child is the link's source.
pub fn child_link(parent: Particle, child: Particle) -> Option<(LinkType, bool)> {
    use Particle::*;
    Some(match (parent, child) {
        (Goal, Electron | Proton | Neutron | Pult | Console | Store) => (LinkType::Orbit, false),
        (Electron, Proton) => (LinkType::Weakens, true),
        (Electron, Electron) => (LinkType::Causes, true),
        (Proton, Proton) => (LinkType::LeadsTo, true),
        (Proton, Electron) => (LinkType::Causes, false),
        (Outcome, Pult | Console) => (LinkType::Ends, false),
        _ => return None,
    })
}

/// Heading of the guide's conclusion in a nucleus description (`Universe::set_conclusion`).
const CONCLUSION: &str = "### Вывод Проводника";
/// Heading of the guide's answer in a note description (`Universe::set_answer`).
const ANSWER: &str = "### Ответ Проводника";

/// Where the guide's section under `heading` is in `body`: its byte range, up to the next heading or the end.
fn section_range(body: &str, heading: &str) -> Option<std::ops::Range<usize>> {
    let mut start = None;
    let mut at = 0;
    for line in body.split_inclusive('\n') {
        match start {
            None if line.starts_with(heading) => start = Some(at),
            Some(st) if line.starts_with('#') => return Some(st..at),
            _ => {}
        }
        at += line.len();
    }
    start.map(|st| st..body.len())
}

/// `t` with no line turned into a heading: the guide's section must end where it should.
fn plain(t: &str) -> String {
    t.trim().lines().map(|l| l.trim_start_matches('#').trim_start()).collect::<Vec<_>>().join("\n")
}

/// Put the guide's `section` under `heading` into `body`: in place of the previous one, or under the user's text.
fn put_section(body: &mut String, heading: &str, date: &str, text: &str) {
    let section = format!("{heading}, {date}\n\n{text}");
    match section_range(body, heading) {
        Some(r) => {
            let tail = if r.end < body.len() { "\n" } else { "" };
            body.replace_range(r, &format!("{section}{tail}"));
        }
        None if body.trim().is_empty() => *body = section,
        None => *body = format!("{}\n\n{section}", body.trim_end()),
    }
}

/// The guide's written conclusion on a nucleus (see `Universe::set_conclusion`).
pub struct Conclusion {
    /// A few short lines: what holds the goal back, what is dealt with, what is missing, which outcome is likelier.
    pub summary: String,
    /// What the summary rests on.
    pub reasoning: String,
    /// What has to happen for the goal to work out (goes to the positive outcome).
    pub success: String,
    /// What would make it fail (goes to the negative outcome).
    pub failure: String,
}

/// `body` without the guide's own sections (conclusion, answer).
fn without_guide(body: &str) -> String {
    let mut b = body.to_string();
    for heading in [CONCLUSION, ANSWER] {
        if let Some(r) = section_range(&b, heading) {
            b.replace_range(r, "");
        }
    }
    b
}

/// One element the AI proposes (see `Universe::apply_proposals`); goes to the UI and back for the user to pick.
#[derive(Clone, Serialize, Deserialize)]
pub struct Proposal {
    pub particle: Particle,
    pub text: String,
    /// Why it holds in this situation, one line.
    #[serde(default)]
    pub why: String,
    /// The critic's word on it: its main objection, or why it holds up.
    #[serde(default)]
    pub critic: String,
    /// A solution: what it costs, how long it takes, the first step, how one sees it has failed
    /// ("нет данных" where the guide does not know).
    #[serde(default)]
    pub cost: String,
    #[serde(default)]
    pub time: String,
    #[serde(default)]
    pub first_step: String,
    #[serde(default)]
    pub fail_sign: String,
    /// Electron: chance to break the goal; proton: share of the problem it takes away (0..1).
    pub share: Option<f32>,
    /// Proton: index of the problem it is aimed at among the proposals of the same batch.
    pub aims_new: Option<usize>,
    /// Proton: id of an existing problem it is aimed at.
    pub aims_node: Option<NodeId>,
}

impl Proposal {
    /// What goes into the description of the element it becomes: the specifics, the reason and the objection.
    pub fn body(&self) -> String {
        [
            (tr("Стоимость"), &self.cost),
            (tr("Срок"), &self.time),
            (tr("Первый шаг"), &self.first_step),
            (tr("Не сработало, если"), &self.fail_sign),
            (tr("Почему"), &self.why),
            (tr("Критик"), &self.critic),
        ]
        .iter()
        .filter(|(_, v)| !v.trim().is_empty())
        .map(|(k, v)| format!("- **{k}:** {}\n", plain(v).replace('\n', " ")))
        .collect()
    }
}

// ---------- nodes ----------

#[derive(Clone, Serialize, Deserialize)]
pub struct Node {
    pub id: NodeId,
    pub particle: Particle,
    pub text: String,
    /// Longer description in Markdown, shown formatted in the side panel (the map shows only `text`).
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub body: String,
    /// The description as it was before the guide shortened it (`body` then holds the short one);
    /// empty when it was not shortened.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub full: String,
    /// Electron: chance the problem breaks the goal (0..1; up to format 6 a size 0..3).
    /// Proton: share of a problem it takes away, or in a check how much an argument confirms (0..1).
    /// Neutron: not used.
    /// Outcome: probability (0..1), recalculated by the simulation.
    #[serde(default = "one")]
    pub energy: f32,
    #[serde(default)]
    pub growth_per_day: f32,
    #[serde(default)]
    pub decay_per_day: f32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<Status>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub branch: Option<Branch>,
    /// Nucleus whose orbit this node belongs to (for outcomes: the nucleus they come from).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub orbit: Option<NodeId>,
    /// Node it was grown from (layout tree).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent: Option<NodeId>,
    /// Outcome: this is an end of the road, no next stage.
    #[serde(rename = "final", default, skip_serializing_if = "is_false")]
    pub is_final: bool,
    /// Nucleus only: what its sphere is about.
    #[serde(default, skip_serializing_if = "is_default_kind")]
    pub kind: SphereKind,
    /// Nucleus only, custom spheres: own names.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub names: Option<Names>,
    /// Nucleus or solution: unix seconds when its term ends (the end of the chosen day); `None` = no term.
    /// A nucleus past it and not `achieved` is only marked overdue (`Universe::overdue`), its odds do not change;
    /// a solution past it and not done is only marked late (`Universe::late`), its force does not change.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deadline: Option<f64>,
    /// Nucleus only: the user marked it achieved.
    #[serde(default, skip_serializing_if = "is_false")]
    pub achieved: bool,
    /// Set when the user dragged it. Electron/proton: place relative to the stage axis.
    /// Neutron: place relative to the top-centre of its side sphere of neutral information.
    /// Nucleus, outcome: shift from where the layout would put it (only the node itself moves).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub offset: Option<[f32; 2]>,
    /// Nucleus only: shift of its side sphere of neutral information from where the layout puts it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub info_offset: Option<[f32; 2]>,
    /// Nucleus only: shift of its side sphere of data (its stores) from where the layout puts it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub data_offset: Option<[f32; 2]>,
    /// Nucleus only: shift of its whole sphere (the nucleus, its elements and its side sphere of neutral
    /// information) from where the layout puts it. Outcomes and the stages after them stay.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stage_offset: Option<[f32; 2]>,
    #[serde(default)]
    pub pos: [f32; 2],
    #[serde(default)]
    pub ai: bool,
    /// Unix seconds of the last time the user "fed" this node.
    #[serde(default = "now")]
    pub touched: f64,
    /// Electron / proton / neutron / outcome: pictures, documents, audio, links attached by the user.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub attachments: Vec<Attachment>,
    /// Nucleus / electron / proton / neutron: picture shown at the element's left on the map,
    /// a copy in `~/.telica/files/` (stored name, like `Attachment::file`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avatar: Option<String>,
    /// Control panel on the map: its buttons (`universe` of a button is not used here: it is this map).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub buttons: Vec<PultButton>,
    /// Store on the map: what it holds — records or files.
    #[serde(default, skip_serializing_if = "StoreKind::is_records")]
    pub store_kind: StoreKind,
    /// Store of records: its records, keys in lower case (see `Node::put_record`).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub records: BTreeMap<String, String>,
    /// Store of bytes: its files as last seen in its folder (`blob.rs`); the bytes themselves are not in the map.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<StoreFile>,
    /// A link to a note, console or store of another nucleus (of this or another map): this node shows and
    /// works with that original and holds nothing of its own; it keeps the original's `particle`, lives in
    /// the side sphere of links of its nucleus and stays when the original goes (shown as gone).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<NodeRef>,
    /// Nucleus only: shift of its side sphere of links (`source`) from where the layout puts it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub linked_offset: Option<[f32; 2]>,
    #[serde(default, skip_serializing_if = "Value::is_null")]
    pub meta: Value,
}

/// A node of some map: what a link (`Node::source`) points at.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct NodeRef {
    pub universe: u64,
    pub node: NodeId,
}

/// Which side sphere of a nucleus a member lives in, if any.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Zone {
    /// Notes, panels, consoles.
    Info,
    /// Stores.
    Data,
    /// Links to notes, consoles and stores of other nuclei.
    Linked,
}

// ---------- stores ----------

/// What a store on the map holds.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StoreKind {
    /// Small `key → value` records, kept in the map itself.
    #[default]
    Records,
    /// Files of any size and content, kept in the store's folder (`blob.rs`).
    Bytes,
}

impl StoreKind {
    fn is_records(&self) -> bool {
        *self == StoreKind::Records
    }
}

/// A file of a store of bytes, as the map knows it.
#[derive(Clone, Serialize, Deserialize)]
pub struct StoreFile {
    pub name: String,
    pub size: u64,
    /// Unix seconds of its last change.
    #[serde(default)]
    pub modified: f64,
}

// ---------- attachments ----------

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AttachKind {
    Image,
    /// pdf, docx, txt, md and similar.
    Document,
    Audio,
    /// mp4, mov, m4v, webm: played in the app's own player.
    Video,
    Link,
    /// Any other file; also whatever a newer build may add.
    #[serde(other)]
    Other,
}

impl AttachKind {
    /// Kind of a file by its extension.
    pub fn of_file(name: &str) -> AttachKind {
        let ext = name.rsplit_once('.').map(|(_, e)| e.to_lowercase()).unwrap_or_default();
        match ext.as_str() {
            "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "svg" | "heic" | "tif" | "tiff" => AttachKind::Image,
            "pdf" | "doc" | "docx" | "txt" | "md" | "markdown" | "rtf" | "odt" | "pages" => AttachKind::Document,
            "mp3" | "wav" | "m4a" | "aac" | "ogg" | "oga" | "flac" | "opus" | "aiff" | "aif" => AttachKind::Audio,
            // only containers the system webview plays; avi, mkv and the like stay "other"
            "mp4" | "m4v" | "mov" | "webm" => AttachKind::Video,
            _ => AttachKind::Other,
        }
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Attachment {
    /// Unique within its node.
    pub id: u64,
    pub kind: AttachKind,
    /// What the user sees: the original file name or a caption of the link.
    pub name: String,
    /// Copy of the file in `~/.telica/files/` (not for links).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    /// Links only.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    /// Bytes of the file.
    #[serde(default)]
    pub size: u64,
    #[serde(default = "now")]
    pub added: f64,
}

impl Node {
    pub fn new(particle: Particle, text: String) -> Self {
        let (energy, growth, decay, status) = match particle {
            Particle::Electron => (0.5, 0.05, 0.0, None),
            Particle::Proton => (1.0, 0.0, 0.08, Some(Status::Todo)),
            Particle::Neutron | Particle::Pult | Particle::Console | Particle::Store => (0.0, 0.0, 0.0, None),
            Particle::Outcome => (0.5, 0.0, 0.0, None),
            Particle::Goal => (1.0, 0.0, 0.0, None),
        };
        Node {
            id: 0,
            particle,
            text,
            body: String::new(),
            full: String::new(),
            energy,
            growth_per_day: growth,
            decay_per_day: decay,
            status,
            branch: None,
            orbit: None,
            parent: None,
            is_final: false,
            kind: SphereKind::Plan,
            names: None,
            deadline: None,
            achieved: false,
            offset: None,
            info_offset: None,
            data_offset: None,
            stage_offset: None,
            pos: [0.0, 0.0],
            ai: false,
            touched: now(),
            attachments: Vec::new(),
            avatar: None,
            buttons: Vec::new(),
            store_kind: StoreKind::Records,
            records: BTreeMap::new(),
            files: Vec::new(),
            source: None,
            linked_offset: None,
            meta: Value::Null,
        }
    }

    /// The side sphere this node lives in, if it is one of the neutral members of a nucleus.
    pub fn zone(&self) -> Option<Zone> {
        if !self.particle.is_info() {
            None
        } else if self.source.is_some() {
            Some(Zone::Linked)
        } else if self.particle.in_data_zone() {
            Some(Zone::Data)
        } else {
            Some(Zone::Info)
        }
    }

    /// Holds data of its own: not a link to another node.
    /// The guide's chat writes into the description of this element: a problem, solution, outcome or note.
    pub fn can_chat(&self) -> bool {
        matches!(self.particle, Particle::Electron | Particle::Proton | Particle::Outcome | Particle::Neutron)
    }

    pub fn is_own(&self) -> bool {
        self.source.is_none()
    }

    pub fn can_attach(&self) -> bool {
        self.particle == Particle::Outcome || (self.in_orbit() && !self.particle.is_window() && self.is_own())
    }

    /// Nuclei and the elements of a field have avatars; outcomes, panels, consoles and stores do not.
    pub fn can_have_avatar(&self) -> bool {
        self.particle == Particle::Goal || (self.in_orbit() && !self.particle.is_window())
    }

    /// Add an attachment, give it an id; returns the id.
    pub fn attach(&mut self, mut a: Attachment) -> u64 {
        a.id = self.attachments.iter().map(|x| x.id).max().unwrap_or(0) + 1;
        let id = a.id;
        self.attachments.push(a);
        id
    }

    /// Set a record of a store: `None` (or an empty value) removes it. The key is trimmed and lower-cased,
    /// like the keys of notes. Returns the key as stored.
    pub fn put_record(&mut self, key: &str, value: Option<String>) -> Result<String, String> {
        let key = key.trim().to_lowercase();
        if key.is_empty() || key.chars().count() > MAX_RECORD_KEY {
            return Err(trf("ключ хранилища — от 1 до {max} символов", &[("max", &MAX_RECORD_KEY)]));
        }
        match value.filter(|v| !v.is_empty()) {
            None => {
                self.records.remove(&key);
            }
            Some(v) => {
                if v.chars().count() > MAX_RECORD_VALUE {
                    return Err(trf("«{key}»: значение длиннее {max} символов", &[("key", &key), ("max", &MAX_RECORD_VALUE)]));
                }
                if !self.records.contains_key(&key) && self.records.len() >= MAX_RECORDS {
                    return Err(trf("в хранилище уже {max} записей — удалите ненужные", &[("max", &MAX_RECORDS)]));
                }
                self.records.insert(key.clone(), v);
            }
        }
        Ok(key)
    }

    /// What full-text search sees: the text, the description, the names of the attachments and the records of a store.
    pub fn search_text(&self) -> String {
        let mut s = self.text.clone();
        if !self.body.trim().is_empty() {
            s += " · ";
            s += self.body.trim();
        }
        if !self.full.trim().is_empty() {
            s += " · ";
            s += self.full.trim();
        }
        if !self.attachments.is_empty() {
            let names: Vec<&str> = self.attachments.iter().map(|a| a.name.as_str()).collect();
            s += &format!(" · 📎 {}", names.join(", "));
        }
        for (k, v) in &self.records {
            s += &format!(" · {k}: {v}");
        }
        for f in &self.files {
            s += &format!(" · {}", f.name);
        }
        s
    }

    /// The description for the AI: indented under the element's line, empty if there is none.
    fn body_for_ai(&self, indent: &str) -> String {
        // the guide's own last conclusion is not fed back to it: it would only repeat itself
        let own = without_guide(&self.body);
        let b = own.trim();
        if b.is_empty() {
            return String::new();
        }
        let lines: Vec<String> = hide_secrets(b).lines().map(|l| format!("{indent}| {l}")).collect();
        format!("{indent}описание:\n{}\n", lines.join("\n"))
    }

    pub fn x(&self) -> f32 {
        self.pos[0]
    }
    pub fn y(&self) -> f32 {
        self.pos[1]
    }

    /// Proton force right now.
    pub fn strength(&self) -> f32 {
        match self.particle {
            Particle::Proton => self.energy * self.status.unwrap_or(Status::Todo).force(),
            _ => self.energy,
        }
    }


    pub fn in_orbit(&self) -> bool {
        matches!(self.particle, Particle::Electron | Particle::Proton) || self.particle.is_info()
    }

    pub fn radius(&self) -> f32 {
        match self.particle {
            Particle::Goal => 62.0,
            Particle::Outcome => 32.0 + self.energy.clamp(0.0, 1.0) * 30.0,
            Particle::Electron => 30.0 + self.energy.clamp(0.0, 1.0) * 36.0,
            Particle::Proton => 40.0,
            Particle::Neutron => 34.0,
            // half the height of the window (see `half` in scene.ts): title bar, a row per button
            Particle::Pult => (20.0 + 11.0 * self.buttons.len().max(1) as f32).max(40.0),
            Particle::Console | Particle::Store => 60.0,
        }
    }

}

// ---------- universe ----------

#[derive(Clone, Serialize, Deserialize)]
pub struct Universe {
    pub id: u64,
    pub title: String,
    #[serde(default = "now")]
    pub created: f64,
    #[serde(default)]
    pub next_id: NodeId,
    pub nodes: Vec<Node>,
    #[serde(default)]
    pub links: Vec<Link>,
    /// Picture on the map's tile in the list of maps, a copy in `~/.telica/files/` (stored name, like `Node::avatar`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cover: Option<String>,
    #[serde(default, skip_serializing_if = "Value::is_null")]
    pub meta: Value,
    /// The guide gets no "О себе" with this map (a map that is not about the user, like a book).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub no_profile: bool,
}

impl Universe {
    pub fn new(id: u64, title: String, goal: String) -> Self {
        let mut u = Universe { id, title, created: now(), next_id: 0, nodes: vec![], links: vec![], cover: None, meta: Value::Null, no_profile: false };
        u.add_nucleus(goal, None);
        u
    }

    fn push(&mut self, mut n: Node) -> NodeId {
        self.next_id += 1;
        n.id = self.next_id;
        self.nodes.push(n);
        self.next_id
    }

    pub fn get(&self, id: NodeId) -> Option<&Node> {
        self.nodes.iter().find(|n| n.id == id)
    }
    pub fn get_mut(&mut self, id: NodeId) -> Option<&mut Node> {
        self.nodes.iter_mut().find(|n| n.id == id)
    }

    /// Nuclei that do not come from an outcome and are not nested in an element.
    pub fn roots(&self) -> Vec<NodeId> {
        let grown = |id: NodeId| self.links.iter().any(|l| l.to == id && matches!(l.kind, LinkType::Next | LinkType::Inner));
        self.nodes.iter().filter(|n| n.particle == Particle::Goal && !grown(n.id)).map(|n| n.id).collect()
    }

    pub fn outcomes(&self, nucleus: NodeId) -> Vec<NodeId> {
        let mut v: Vec<&Node> = self
            .nodes
            .iter()
            .filter(|n| n.particle == Particle::Outcome && n.orbit == Some(nucleus))
            .collect();
        v.sort_by_key(|n| n.branch != Some(Branch::Success));
        v.into_iter().map(|n| n.id).collect()
    }

    pub fn members(&self, nucleus: NodeId) -> impl Iterator<Item = &Node> {
        self.nodes.iter().filter(move |n| n.in_orbit() && n.orbit == Some(nucleus))
    }

    pub fn next_of(&self, outcome: NodeId) -> Option<NodeId> {
        self.links.iter().find(|l| l.from == outcome && l.kind == LinkType::Next).map(|l| l.to)
    }

    /// The nucleus nested in a problem or a solution.
    pub fn inner_of(&self, element: NodeId) -> Option<NodeId> {
        self.links.iter().find(|l| l.from == element && l.kind == LinkType::Inner).map(|l| l.to)
    }

    /// The problem or solution a nucleus is nested in.
    pub fn host_of(&self, nucleus: NodeId) -> Option<NodeId> {
        self.links.iter().find(|l| l.to == nucleus && l.kind == LinkType::Inner).map(|l| l.from)
    }

    /// Nucleus → stage number (0 = first; a nested nucleus starts its own count).
    pub fn stage_of(&self, nucleus: NodeId) -> usize {
        let mut cur = nucleus;
        let mut depth = 0;
        while let Some(prev) = self.links.iter().find(|l| l.to == cur && l.kind == LinkType::Next).map(|l| l.from) {
            let Some(o) = self.get(prev).and_then(|o| o.orbit) else { break };
            cur = o;
            depth += 1;
            if depth > 1000 {
                break;
            }
        }
        depth
    }

    /// New nucleus with its two outcomes. `from` is what it grows out of: an outcome (the nucleus is
    /// the next stage) or a problem / solution (the nucleus is nested in it).
    pub fn add_nucleus(&mut self, text: String, from: Option<NodeId>) -> NodeId {
        let src = from.and_then(|f| self.get(f));
        let nested = src.is_some_and(|s| s.particle != Particle::Outcome);
        let start = src.map_or([0.0, 0.0], |s| match s.particle {
            Particle::Outcome => [s.x(), s.y() + 150.0],
            Particle::Electron => [s.x() - 400.0, s.y()],
            _ => [s.x() + 400.0, s.y()],
        });
        // the new nucleus is of the same kind as the one it grows from
        let prev = src.and_then(|s| s.orbit).and_then(|g| self.get(g));
        let kind = prev.map_or(SphereKind::Plan, |g| g.kind);
        let names = prev.and_then(|g| g.names.clone());
        let mut g = Node::new(Particle::Goal, text);
        g.pos = start;
        g.kind = kind;
        g.names = names;
        let g = self.push(g);
        let pole = self.names(g);
        for b in [Branch::Success, Branch::Fail] {
            let text = if b == Branch::Success { pole.positive.clone() } else { pole.negative.clone() };
            let mut o = Node::new(Particle::Outcome, text);
            o.branch = Some(b);
            o.orbit = Some(g);
            o.parent = Some(g);
            o.pos = [start[0] + if b == Branch::Success { -150.0 } else { 150.0 }, start[1] + 300.0];
            self.push(o);
        }
        if let Some(f) = from {
            let kind = if nested { LinkType::Inner } else { LinkType::Next };
            self.links.push(Link { from: f, to: g, kind, power: 1.0 });
            if let Some(o) = self.get_mut(f).filter(|_| !nested) {
                o.is_final = false;
            }
        }
        g
    }

    /// The nucleus of a node's sphere (itself for a nucleus; for a device under an outcome, the
    /// outcome's nucleus).
    pub fn nucleus_of(&self, id: NodeId) -> Option<NodeId> {
        let n = self.get(id)?;
        if n.particle == Particle::Goal {
            return Some(id);
        }
        n.orbit.or_else(|| self.end_of(id).and_then(|o| self.get(o)).and_then(|o| o.orbit))
    }

    /// The outcome a control panel or console hangs under (it ends that outcome's road).
    pub fn end_of(&self, device: NodeId) -> Option<NodeId> {
        let n = self.get(device).filter(|n| n.particle.is_device())?;
        n.parent.filter(|p| self.get(*p).is_some_and(|o| o.particle == Particle::Outcome))
    }

    /// Control panels and consoles that end an outcome, in the order they were added.
    pub fn ends(&self, outcome: NodeId) -> Vec<NodeId> {
        self.links.iter().filter(|l| l.from == outcome && l.kind == LinkType::Ends).map(|l| l.to).collect()
    }

    pub fn kind_of(&self, id: NodeId) -> SphereKind {
        self.nucleus_of(id).and_then(|g| self.get(g)).map_or(SphereKind::Plan, |g| g.kind)
    }

    /// What is left of a problem right now (0..1): its chance to break the goal, raised by its causes
    /// and cut by the solutions aimed at it. Links act at once; nothing changes by itself over time.
    /// For any other particle: its force (`force_in`).
    pub fn weight(&self, id: NodeId) -> f32 {
        self.weight_in(id, &mut vec![])
    }

    /// Probability of "it works" for a nucleus.
    pub fn odds(&self, nucleus: NodeId) -> f32 {
        self.odds_in(nucleus, &mut vec![])
    }

    /// Share of its strength a problem or solution keeps because of the nucleus nested in it;
    /// `None` when nothing is nested.
    /// A solution works as far as its nested nucleus is likely to work out; a problem stays as far as
    /// dealing with it is likely to fail. A nested check asks "is this true?" instead: the element,
    /// for or against, counts as far as it is confirmed.
    pub fn inner_share(&self, element: NodeId) -> Option<f32> {
        self.inner_of(element)?;
        self.get(element).map(|n| self.inner_share_in(n, &mut vec![]))
    }

    // The `_in` versions carry `path`: the nested nuclei being worked out right now. Nested nuclei form
    // a tree, but a hand-edited file may loop; a nucleus already on the path does not scale anything.

    fn inner_share_in(&self, n: &Node, path: &mut Vec<NodeId>) -> f32 {
        if !matches!(n.particle, Particle::Electron | Particle::Proton) {
            return 1.0;
        }
        let Some(g) = self.inner_of(n.id).filter(|g| !path.contains(g)) else { return 1.0 };
        let check = self.get(g).is_some_and(|g| g.kind == SphereKind::Check);
        // a plan with no problems in it is 100%: it would wipe the problem out before anything is known
        if n.particle == Particle::Electron && !check && !self.members(g).any(|m| m.particle == Particle::Electron) {
            return 1.0;
        }
        path.push(g);
        let p = self.odds_in(g, path);
        path.pop();
        if n.particle == Particle::Electron && !check { 1.0 - p } else { p }
    }

    /// Force a particle puts into the problems it is linked to (a solution: the share of a problem it takes away):
    /// a proton's weight scaled by its status (in spheres where statuses count), anything else its own weight;
    /// all of it scaled by the nucleus nested in the particle, if there is one.
    fn force_in(&self, n: &Node, path: &mut Vec<NodeId>) -> f32 {
        let own = if n.particle == Particle::Proton && self.kind_of(n.id).has_status() { n.strength() } else { n.energy };
        (own * self.inner_share_in(n, path)).clamp(0.0, 1.0)
    }

    /// What is left of a problem (see `weight`); `path` — the nested nuclei being worked out right now.
    fn weight_in(&self, id: NodeId, path: &mut Vec<NodeId>) -> f32 {
        let rings = self.cause_rings();
        self.weight_memo(id, path, &rings, &mut HashMap::new())
    }

    /// `weight_in` that works every problem out once (`memo`). A cause in the same ring as the problem
    /// (they cause each other, directly or through other problems) passes on its own chance, not its
    /// weight: a ring has no beginning to work it out from. Rings aside, causes run one way, so a
    /// problem's weight is the same however it is reached, and it is remembered.
    fn weight_memo(&self, id: NodeId, path: &mut Vec<NodeId>, rings: &HashMap<NodeId, usize>, memo: &mut HashMap<NodeId, f32>) -> f32 {
        if let Some(&w) = memo.get(&id) {
            return w;
        }
        let Some(n) = self.get(id) else { return 0.0 };
        let mut w = self.force_in(n, path);
        if n.particle != Particle::Electron {
            return w;
        }
        let ring = rings.get(&id);
        for l in self.links.iter().filter(|l| l.to == id && l.kind == LinkType::Causes) {
            let Some(src) = self.get(l.from) else { continue };
            // a problem passes on what is left of it, less the solutions aimed at it;
            // one in the same ring, and a solution's side effect, pass on their force
            let force = match src.particle {
                Particle::Electron if rings.get(&src.id) != ring => self.weight_memo(src.id, path, rings, memo),
                Particle::Electron | Particle::Proton => self.force_in(src, path),
                _ => continue,
            };
            w += force * l.power * CAUSE;
        }
        let mut w = w.min(1.0);
        // each solution takes away its share of what is left
        for (p, power) in self.weakeners(id) {
            if let Some(src) = self.get(p) {
                w *= 1.0 - (self.force_in(src, path) * power * WEAKEN).clamp(0.0, 1.0);
            }
        }
        let w = w.clamp(0.0, 1.0);
        memo.insert(id, w);
        w
    }

    /// Problems that cause one another in a ring, directly or through other problems: each problem →
    /// the number of its ring; a problem in no ring has a number of its own (Tarjan's algorithm).
    fn cause_rings(&self) -> HashMap<NodeId, usize> {
        let problem = |id: NodeId| self.get(id).is_some_and(|n| n.particle == Particle::Electron);
        let mut next: HashMap<NodeId, Vec<NodeId>> = HashMap::new();
        for l in self.links.iter().filter(|l| l.kind == LinkType::Causes && problem(l.from) && problem(l.to)) {
            next.entry(l.from).or_default().push(l.to);
        }
        let mut walk = Rings { next: &next, order: HashMap::new(), low: HashMap::new(), stack: vec![], ring: HashMap::new(), rings: 0 };
        for n in self.nodes.iter().filter(|n| n.particle == Particle::Electron) {
            if !walk.order.contains_key(&n.id) {
                walk.visit(n.id);
            }
        }
        walk.ring
    }

    /// Solutions that weaken a problem, with the power of the vector: the ones aimed at it, and the ones
    /// that lead ("do this first") to them, by any number of steps — each weakens it as if aimed at it
    /// itself, with the power of the vector its chain ends in. Every solution counts once.
    fn weakeners(&self, electron: NodeId) -> Vec<(NodeId, f32)> {
        let is_proton = |id: NodeId| self.get(id).is_some_and(|n| n.particle == Particle::Proton);
        let mut out: Vec<(NodeId, f32)> = self
            .links
            .iter()
            .filter(|l| l.to == electron && l.kind == LinkType::Weakens && is_proton(l.from))
            .map(|l| (l.from, l.power))
            .collect();
        let mut i = 0;
        while i < out.len() {
            let (to, power) = out[i];
            for l in self.links.iter().filter(|l| l.to == to && l.kind == LinkType::LeadsTo) {
                if is_proton(l.from) && !out.iter().any(|(x, _)| *x == l.from) {
                    out.push((l.from, power));
                }
            }
            i += 1;
        }
        out
    }

    /// A solution that acts on nothing: in a plan (and a custom sphere) only solutions aimed at a problem act.
    pub fn idle(&self, id: NodeId) -> bool {
        self.get(id).is_some_and(|n| n.particle == Particle::Proton)
            && self.kind_of(id) != SphereKind::Check
            && !self.aimed(id)
    }

    /// Whether a solution is aimed at some problem, directly or through "do this first".
    /// In a plan only aimed solutions act; in a check an argument "for" that is not aimed at an argument
    /// "against" confirms the nucleus itself.
    pub fn aimed(&self, proton: NodeId) -> bool {
        let mut seen = vec![proton];
        let mut i = 0;
        while i < seen.len() {
            let cur = seen[i];
            for l in self.links.iter().filter(|l| l.from == cur) {
                let Some(to) = self.get(l.to) else { continue };
                match (l.kind, to.particle) {
                    (LinkType::Weakens, Particle::Electron) => return true,
                    (LinkType::LeadsTo, Particle::Proton) if !seen.contains(&to.id) => seen.push(to.id),
                    _ => {}
                }
            }
            i += 1;
        }
        false
    }

    /// A nucleus whose term has passed without the "achieved" mark (in spheres where statuses count).
    pub fn overdue(&self, nucleus: NodeId) -> bool {
        self.get(nucleus).is_some_and(|g| {
            g.particle == Particle::Goal && g.kind.has_status() && !g.achieved && g.deadline.is_some_and(|d| now() >= d)
        })
    }

    /// A solution whose term has passed while it is not done (in spheres where statuses count).
    /// Only a mark for the user and the plan order: the force of the solution stays as it is.
    pub fn late(&self, id: NodeId) -> bool {
        self.get(id).is_some_and(|n| {
            n.particle == Particle::Proton
                && self.kind_of(id).has_status()
                && n.status != Some(Status::Done)
                && n.deadline.is_some_and(|d| now() >= d)
        })
    }

    /// An achieved nucleus has worked out; otherwise the odds come from its orbit (a term that has run out
    /// is only a mark).
    fn odds_in(&self, nucleus: NodeId, path: &mut Vec<NodeId>) -> f32 {
        if self.get(nucleus).is_some_and(|g| g.achieved && g.kind.has_status()) {
            return 1.0;
        }
        // every problem left breaks the goal with its own chance; the goal works out if none does
        let mut ok = 1.0;
        // a check starts from "can't tell"; each argument "for" takes away its share of the doubt
        let mut doubt = 0.5;
        for n in self.members(nucleus) {
            match n.particle {
                Particle::Electron => ok *= 1.0 - self.weight_in(n.id, path),
                Particle::Proton if !self.aimed(n.id) => doubt *= 1.0 - self.force_in(n, path),
                _ => {}
            }
        }
        let check = self.get(nucleus).is_some_and(|g| g.kind == SphereKind::Check);
        if check { (1.0 - doubt) * ok } else { ok }
    }

    /// Chance to end on a good finish from this nucleus on, down the chain of next nuclei: its odds times
    /// what follows "outcome +", plus the rest times what follows "outcome −". An outcome with no nucleus
    /// after it is an end: good after "+", bad after "−".
    pub fn reach(&self, nucleus: NodeId) -> f32 {
        self.reach_in(nucleus, &mut vec![])
    }

    // `path`: the nuclei down the chain being worked out right now; a hand-edited file may loop back
    // to one of them, and then that nucleus counts as its own odds.
    fn reach_in(&self, nucleus: NodeId, path: &mut Vec<NodeId>) -> f32 {
        let p = self.odds(nucleus);
        if path.contains(&nucleus) {
            return p;
        }
        path.push(nucleus);
        let good = self.after(nucleus, Branch::Success, 1.0, path);
        let bad = self.after(nucleus, Branch::Fail, 0.0, path);
        path.pop();
        p * good + (1.0 - p) * bad
    }

    /// What follows one outcome of a nucleus: the chance of the nucleus grown from it, or `end` if none is.
    /// A next nucleus that says nothing yet (`unknown`) counts as no nucleus: its "100%" would mean nothing.
    fn after(&self, nucleus: NodeId, branch: Branch, end: f32, path: &mut Vec<NodeId>) -> f32 {
        let next = self
            .outcomes(nucleus)
            .into_iter()
            .find(|o| self.get(*o).is_some_and(|n| n.branch == Some(branch)))
            .and_then(|o| self.next_of(o))
            .filter(|g| !self.unknown(*g));
        next.map_or(end, |g| self.reach_in(g, path))
    }

    /// A nucleus whose odds mean nothing yet: a plan with no problem in it is "100%" only because nothing
    /// has been said against it. A check starts from an honest 50%; an achieved nucleus is known.
    pub fn unknown(&self, nucleus: NodeId) -> bool {
        self.get(nucleus).is_some_and(|g| g.particle == Particle::Goal && g.kind != SphereKind::Check && !g.achieved)
            && !self.members(nucleus).any(|m| m.particle == Particle::Electron)
    }

    /// Effective names of a sphere.
    pub fn names(&self, nucleus: NodeId) -> Names {
        let g = self.get(nucleus);
        let kind = g.map_or(SphereKind::Plan, |g| g.kind);
        match g.and_then(|g| g.names.clone()) {
            Some(n) if kind == SphereKind::Custom => n,
            _ => kind.names(),
        }
    }

    /// Change what a sphere is about. Poles that still carry the old default names get the new ones.
    pub fn set_sphere(&mut self, nucleus: NodeId, kind: SphereKind, names: Option<Names>) -> Result<(), String> {
        let old = self.names(nucleus);
        let g = self.get_mut(nucleus).filter(|g| g.particle == Particle::Goal).ok_or(tr("это не ядро"))?;
        g.kind = kind;
        g.names = if kind == SphereKind::Custom { Some(names.unwrap_or_else(|| old.clone())) } else { None };
        let new = self.names(nucleus);
        for o in self.outcomes(nucleus) {
            let Some(o) = self.get_mut(o) else { continue };
            let (was, now) = match o.branch {
                Some(Branch::Fail) => (&old.negative, &new.negative),
                _ => (&old.positive, &new.positive),
            };
            if o.text == *was {
                o.text = now.clone();
            }
        }
        Ok(())
    }

    /// Pin an electron or proton at a world position (stored relative to its stage axis), or unpin it with None.
    /// Nuclei, outcomes and neutrons are placed by `sim::place_shifted` / `sim::place_neutron`.
    pub fn place(&mut self, id: NodeId, pos: Option<[f32; 2]>) -> Result<(), String> {
        let n = self.get(id).ok_or(tr("элемент не найден"))?;
        if !n.in_orbit() {
            return Err(tr("двигать можно только элементы контура и ядра").into());
        }
        // relative to the sphere: the nucleus' place minus its own drag shift plus the sphere's
        let g = n
            .orbit
            .and_then(|g| self.get(g))
            .map(|g| {
                let s = g.offset.unwrap_or([0.0, 0.0]);
                let st = g.stage_offset.unwrap_or([0.0, 0.0]);
                [g.pos[0] - s[0] + st[0], g.pos[1] - s[1] + st[1]]
            })
            .ok_or(tr("у элемента нет ядра"))?;
        let n = self.get_mut(id).unwrap();
        n.offset = pos.map(|p| [p[0] - g[0], p[1] - g[1]]);
        if let Some(p) = pos {
            n.pos = p;
        }
        Ok(())
    }

    /// Move a problem or a solution into the sphere of another nucleus, together with everything grown out of it
    /// in its sphere. Vectors to what stays behind are lost; it hangs right under the new nucleus. What moved loses its pinned
    /// place (it was relative to the old nucleus): the caller pins the element where it was dropped.
    pub fn reorbit(&mut self, id: NodeId, target: NodeId) -> Result<(), String> {
        let n = self.get(id).ok_or(tr("элемент не найден"))?;
        if !matches!(n.particle, Particle::Electron | Particle::Proton) {
            return Err(tr("в другой контур можно перенести только проблему или решение").into());
        }
        let old = n.orbit.ok_or(tr("у элемента нет ядра"))?;
        self.get(target).filter(|g| g.particle == Particle::Goal).ok_or(tr("это не ядро"))?;
        if old == target {
            return Ok(());
        }
        // the element and what hangs on it in its sphere
        let mut moved = vec![id];
        let mut i = 0;
        while i < moved.len() {
            let cur = moved[i];
            for m in &self.nodes {
                if m.parent == Some(cur) && m.orbit == Some(old) && m.in_orbit() && !moved.contains(&m.id) {
                    moved.push(m.id);
                }
            }
            i += 1;
        }
        // the target must not grow out of what moves (a nucleus nested in it or in a stage after that)
        let mut cur = target;
        for _ in 0..1000 {
            let up = match self.host_of(cur) {
                Some(e) if moved.contains(&e) => return Err(tr("нельзя перенести элемент внутрь его же вложенного ядра").into()),
                Some(e) => self.get(e).and_then(|e| e.orbit),
                None => self
                    .links
                    .iter()
                    .find(|l| l.to == cur && l.kind == LinkType::Next)
                    .and_then(|l| self.get(l.from))
                    .and_then(|o| o.orbit),
            };
            match up {
                Some(g) => cur = g,
                None => break,
            }
        }
        // vectors between what moved and what stayed are lost; the structure (nested nuclei, devices at outcomes) stays
        let crosses = |l: &Link| moved.contains(&l.from) != moved.contains(&l.to);
        self.links.retain(|l| !crosses(l) || matches!(l.kind, LinkType::Inner | LinkType::Next | LinkType::Ends));
        self.links.push(Link { from: target, to: id, kind: LinkType::Orbit, power: 1.0 });
        for n in self.nodes.iter_mut().filter(|n| moved.contains(&n.id)) {
            n.orbit = Some(target);
            n.offset = None;
            if n.id == id {
                n.parent = Some(target);
            }
        }
        Ok(())
    }

    /// Grow a new particle out of `parent`. Returns None if that combination makes no sense.
    pub fn grow(&mut self, parent: NodeId, particle: Particle, text: String, ai: bool) -> Option<NodeId> {
        let par = self.get(parent)?;
        let (kind, child_is_from) = child_link(par.particle, particle)?;
        // an outcome ends either with the next nucleus or with what to run, not both
        if par.particle == Particle::Outcome && self.next_of(parent).is_some() {
            return None;
        }
        let orbit = match par.particle {
            Particle::Goal => Some(parent),
            Particle::Outcome => None,
            _ => par.orbit,
        };
        let mut n = Node::new(particle, text);
        n.ai = ai;
        n.orbit = orbit;
        n.parent = Some(parent);
        n.pos = [par.x(), par.y() + 120.0];
        let id = self.push(n);
        let (from, to) = if child_is_from { (id, parent) } else { (parent, id) };
        self.links.push(Link { from, to, kind, power: 1.0 });
        if kind == LinkType::Ends
            && let Some(o) = self.get_mut(parent) {
                o.is_final = true;
            }
        Some(id)
    }

    /// Write the guide's conclusion on `nucleus`: the summary and the reasoning into the nucleus, what leads
    /// to each outcome into that outcome. Each goes into the description as its own section, under the user's
    /// text; a previous conclusion is replaced in place.
    pub fn set_conclusion(&mut self, nucleus: NodeId, date: &str, c: &Conclusion) -> Result<(), String> {
        self.get(nucleus).filter(|n| n.particle == Particle::Goal).ok_or(tr("это не ядро"))?;
        let reasoning = plain(&c.reasoning);
        let why = if reasoning.is_empty() { String::new() } else { format!("\n**{}:**\n\n{reasoning}\n", tr("Почему так")) };
        let mut texts = vec![(nucleus, format!("{}\n{why}", plain(&c.summary)))];
        for o in self.outcomes(nucleus) {
            let text = match self.get(o).and_then(|n| n.branch) {
                Some(Branch::Success) => &c.success,
                Some(Branch::Fail) => &c.failure,
                None => continue,
            };
            texts.push((o, format!("{}\n", plain(text))));
        }
        for (id, text) in texts {
            if let Some(n) = self.get_mut(id) {
                put_section(&mut n.body, CONCLUSION, date, &text);
            }
        }
        Ok(())
    }

    /// Write the guide's answer from a chat (`can_chat`) into the element's description as its own section,
    /// under the user's text; a previous answer is replaced in place.
    pub fn set_answer(&mut self, id: NodeId, date: &str, answer: &str) -> Result<(), String> {
        let n = self.get_mut(id).ok_or(tr("элемент не найден"))?;
        if !n.can_chat() {
            return Err(tr("чат с Проводником — у проблем, решений, итогов и заметок").into());
        }
        if !n.is_own() {
            return Err(tr("это ссылка на элемент — откройте оригинал").into());
        }
        put_section(&mut n.body, ANSWER, date, &format!("{}\n", plain(answer)));
        Ok(())
    }

    /// Replace the description of `id` with the guide's `short` one, keeping what was there in `full`
    /// (shortened again: the first original stays).
    pub fn set_short(&mut self, id: NodeId, short: &str) -> Result<(), String> {
        let n = self.get_mut(id).ok_or(tr("элемент не найден"))?;
        if n.body.trim().is_empty() {
            return Err(tr("описание пустое — сокращать нечего").into());
        }
        if n.full.is_empty() {
            n.full = std::mem::take(&mut n.body);
        }
        n.body = format!("{}\n", plain(short));
        Ok(())
    }

    /// Put the full description back in place of the short one.
    pub fn restore_full(&mut self, id: NodeId) -> Result<(), String> {
        let n = self.get_mut(id).ok_or(tr("элемент не найден"))?;
        if n.full.is_empty() {
            return Err(tr("полного текста нет").into());
        }
        n.body = std::mem::take(&mut n.full);
        Ok(())
    }

    /// Problems and solutions of `nucleus` whose strength the guide may estimate: own ones of its orbit.
    pub fn estimable(&self, nucleus: NodeId) -> Vec<NodeId> {
        self.members(nucleus)
            .filter(|n| matches!(n.particle, Particle::Electron | Particle::Proton) && n.is_own())
            .map(|n| n.id)
            .collect()
    }

    /// Put what the AI proposed around `focus`. Problems and notes grow from the focus; a solution grows from
    /// the problem it is aimed at — one of this batch (`aims_new`) or one already in the same orbit
    /// (`aims_node`) — so it weakens it at once; otherwise from the focus. Returns how many were added.
    pub fn apply_proposals(&mut self, focus: NodeId, items: &[Proposal]) -> usize {
        let Some(orbit) = self.get(focus).map(|f| if f.particle == Particle::Goal { Some(focus) } else { f.orbit }) else {
            return 0;
        };
        let mut made: Vec<Option<NodeId>> = vec![None; items.len()];
        // solutions go last: their problems must exist first
        let order = (0..items.len())
            .filter(|&i| items[i].particle != Particle::Proton)
            .chain((0..items.len()).filter(|&i| items[i].particle == Particle::Proton));
        for i in order.collect::<Vec<_>>() {
            let p = &items[i];
            let aimed = p.aims_new.and_then(|k| made.get(k).copied().flatten()).or_else(|| {
                p.aims_node.filter(|&id| {
                    self.get(id).is_some_and(|n| n.particle == Particle::Electron && n.orbit == orbit)
                })
            });
            let parent = match (p.particle, aimed) {
                (Particle::Proton, Some(problem)) => problem,
                _ => focus,
            };
            let Some(id) = self.grow(parent, p.particle, p.text.clone(), true) else { continue };
            let Some(n) = self.get_mut(id) else { continue };
            n.body = p.body();
            if let Some(share) = p.share
                && matches!(n.particle, Particle::Electron | Particle::Proton)
            {
                n.energy = share.clamp(0.05, 1.0);
            }
            made[i] = Some(id);
        }
        made.iter().flatten().count()
    }

    /// Take `original` — a note, console or store (`particle`) of another nucleus of this or another map —
    /// into the side sphere of links of `nucleus`. A link already there is returned as it is.
    pub fn add_ref(&mut self, nucleus: NodeId, original: NodeRef, particle: Particle) -> Result<NodeId, String> {
        if !particle.can_be_linked() {
            return Err(tr("взять можно только заметку, консоль или хранилище").into());
        }
        self.get(nucleus).filter(|n| n.particle == Particle::Goal).ok_or(tr("это не ядро"))?;
        if original.universe == self.id && self.get(original.node).is_some_and(|n| n.orbit == Some(nucleus)) {
            return Err(tr("этот элемент и так в контуре этого ядра").into());
        }
        if let Some(n) = self.members(nucleus).find(|n| n.source == Some(original)) {
            return Ok(n.id);
        }
        let id = self.grow(nucleus, particle, String::new(), false).ok_or(tr("не смог добавить ссылку"))?;
        if let Some(n) = self.get_mut(id) {
            n.source = Some(original);
        }
        Ok(id)
    }

    pub fn connect(&mut self, from: NodeId, to: NodeId) -> Result<LinkType, String> {
        if from == to {
            return Err(tr("нельзя связать элемент сам с собой").into());
        }
        let (Some(a), Some(b)) = (self.get(from), self.get(to)) else { return Err(tr("элемент не найден").into()) };
        // a vector pulled out of a panel or console onto a note or store: the data still flows to the device
        let (from, to, a, b) =
            if a.particle.is_device() && b.particle.is_data() { (to, from, b, a) } else { (from, to, a, b) };
        let kind = infer_link(a.particle, b.particle)
            .ok_or_else(|| trf("{from} → {to}: такого вектора нет", &[("from", &a.particle.shown()), ("to", &b.particle.shown())]))?;
        // problems and solutions of different spheres meet only through the hierarchy (nested nucleus, next stage)
        let charged = |n: &Node| matches!(n.particle, Particle::Electron | Particle::Proton);
        if charged(a) && charged(b) && a.orbit != b.orbit {
            return Err(tr("проблемы и решения разных контуров не связываются напрямую").into());
        }
        // a linked console runs in its own map: its data are linked to the original there
        if kind == LinkType::Feeds && !b.is_own() {
            return Err(tr("это ссылка на консоль: данные подключаются к оригиналу, на его карте").into());
        }
        if self.links.iter().any(|l| l.from == from && l.to == to) {
            return Err(tr("такой вектор уже есть").into());
        }
        self.links.push(Link { from, to, kind, power: 1.0 });
        Ok(kind)
    }

    /// Remove a link the user drew or grew. Structural links (orbit, next stage, nested nucleus) stay.
    pub fn unlink(&mut self, from: NodeId, to: NodeId) -> Result<(), String> {
        let l = self
            .links
            .iter()
            .find(|l| l.from == from && l.to == to)
            .ok_or(tr("вектор не найден"))?;
        if matches!(l.kind, LinkType::Orbit | LinkType::Next | LinkType::Inner | LinkType::Ends) {
            return Err(tr("этот вектор удалить нельзя: он держит структуру карты").into());
        }
        self.links.retain(|l| !(l.from == from && l.to == to));
        // a particle that hung on this link moves back under its nucleus
        for (child, parent) in [(from, to), (to, from)] {
            let orbit = self.get(child).and_then(|n| n.orbit);
            if let Some(n) = self.get_mut(child)
                && n.parent == Some(parent) && n.in_orbit() {
                    n.parent = orbit;
                }
        }
        Ok(())
    }

    /// Remove a node and everything that hangs off it. Root nuclei and outcomes stay.
    pub fn remove(&mut self, id: NodeId) -> bool {
        let Some(n) = self.get(id) else { return false };
        match n.particle {
            Particle::Outcome => return false,
            Particle::Goal if self.roots().contains(&id) => return false,
            _ => {}
        }
        let mut doomed = vec![id];
        let mut i = 0;
        while i < doomed.len() {
            let cur = doomed[i];
            for m in &self.nodes {
                let hangs = m.parent == Some(cur) || (m.orbit == Some(cur) && m.particle != Particle::Goal);
                if hangs && !doomed.contains(&m.id) {
                    doomed.push(m.id);
                }
            }
            for grown in [self.next_of(cur), self.inner_of(cur)].into_iter().flatten() {
                if !doomed.contains(&grown) {
                    doomed.push(grown);
                }
            }
            i += 1;
        }
        self.nodes.retain(|n| !doomed.contains(&n.id));
        self.links.retain(|l| !doomed.contains(&l.from) && !doomed.contains(&l.to));
        true
    }

    /// Convert a v1 universe (goal → scenarios, blocks/leads_to to goal, no orbit/parent fields).
    pub fn migrate_v1(&mut self) {
        let goals: Vec<NodeId> = self.nodes.iter().filter(|n| n.particle == Particle::Goal).map(|n| n.id).collect();
        let Some(&root) = goals.first() else { return };
        let is_goal = |id: NodeId, u: &Universe| u.get(id).is_some_and(|n| n.particle == Particle::Goal);
        let is_outcome = |id: NodeId, u: &Universe| u.get(id).is_some_and(|n| n.particle == Particle::Outcome);

        // scenarios become outcomes of the goal that pointed at them
        for l in self.links.clone() {
            if matches!(l.kind, LinkType::IfSuccess | LinkType::IfFail)
                && let Some(o) = self.get_mut(l.to) {
                    o.orbit = Some(l.from);
                    o.parent = Some(l.from);
                    o.energy = 0.5;
                }
        }
        // things hanging off a goal or a scenario join the nucleus' orbit
        let mut new_links = vec![];
        for l in &self.links {
            match l.kind {
                LinkType::Blocks | LinkType::LeadsTo if is_goal(l.to, self) || is_outcome(l.to, self) => {
                    let nucleus = if is_goal(l.to, self) { l.to } else { self.get(l.to).and_then(|o| o.orbit).unwrap_or(root) };
                    new_links.push((l.from, nucleus));
                }
                _ => {}
            }
        }
        let hubs: Vec<NodeId> = self
            .nodes
            .iter()
            .filter(|n| matches!(n.particle, Particle::Goal | Particle::Outcome))
            .map(|n| n.id)
            .collect();
        self.links.retain(|l| {
            !matches!(l.kind, LinkType::IfSuccess | LinkType::IfFail | LinkType::Blocks)
                && !(l.kind == LinkType::LeadsTo && hubs.contains(&l.to))
        });
        for (child, nucleus) in new_links {
            if let Some(n) = self.get_mut(child)
                && n.parent.is_none() {
                    n.parent = Some(nucleus);
                    n.orbit = Some(nucleus);
                }
            if !self.links.iter().any(|l| l.from == nucleus && l.to == child) {
                self.links.push(Link { from: nucleus, to: child, kind: LinkType::Orbit, power: 1.0 });
            }
        }
        // every goal must have its two outcomes
        for &g in &goals {
            for b in [Branch::Success, Branch::Fail] {
                if !self.nodes.iter().any(|n| n.particle == Particle::Outcome && n.orbit == Some(g) && n.branch == Some(b)) {
                    let mut o = Node::new(Particle::Outcome, b.label().into());
                    o.branch = Some(b);
                    o.orbit = Some(g);
                    o.parent = Some(g);
                    self.push(o);
                }
            }
        }
        // parents from the remaining links, then orbits from parents
        for l in self.links.clone() {
            let child = match l.kind {
                LinkType::Weakens | LinkType::Absorbs | LinkType::LeadsTo => Some((l.from, l.to)),
                LinkType::Causes => match self.get(l.from).map(|n| n.particle) {
                    Some(Particle::Proton) => Some((l.to, l.from)),
                    _ => Some((l.from, l.to)),
                },
                _ => None,
            };
            if let Some((c, p)) = child
                && let Some(n) = self.get_mut(c)
                    && n.parent.is_none() {
                        n.parent = Some(p);
                    }
        }
        // orbit = the parent itself if it is a nucleus, else the parent's orbit (propagate down the tree)
        for _ in 0..self.nodes.len() {
            let snapshot: Vec<(NodeId, Option<NodeId>)> = self.nodes.iter().map(|n| (n.id, n.orbit)).collect();
            let orbit_of = |id: NodeId| snapshot.iter().find(|(i, _)| *i == id).and_then(|(_, o)| *o);
            for n in &mut self.nodes {
                if n.in_orbit() && n.orbit.is_none() {
                    n.orbit = n.parent.and_then(|p| if goals.contains(&p) { Some(p) } else { orbit_of(p) });
                }
            }
        }
        for n in &mut self.nodes {
            if n.in_orbit() && n.orbit.is_none() {
                n.orbit = Some(root);
                n.parent = n.parent.or(Some(root));
            }
        }
    }

    /// v6 → v7: a problem's strength was a size 0..3 set against the solutions' force; now it is the chance
    /// the problem breaks the goal. `1 − e^(−size)` keeps the order of problems: the old default 0.6 → 45%,
    /// 1 → 63%, 3 → 95%. Solutions already were 0..1 and keep their numbers as the share they take away.
    pub fn migrate_v6(&mut self) {
        for n in self.nodes.iter_mut().filter(|n| n.particle == Particle::Electron) {
            n.energy = 1.0 - (-n.energy.max(0.0)).exp();
        }
    }

    /// v5 → v6: video files attached before videos had their own kind were stored as "other";
    /// they become "video", so they open in the app's player.
    pub fn migrate_v5(&mut self) {
        for a in self.nodes.iter_mut().flat_map(|n| n.attachments.iter_mut()) {
            if a.kind == AttachKind::Other && a.file.is_some() && AttachKind::of_file(&a.name) == AttachKind::Video {
                a.kind = AttachKind::Video;
            }
        }
    }

    /// v4 → v5: outcomes that still carry an old default name get the new one ("Итог +" / "Итог −").
    /// Only where the default names apply: plan spheres and custom ones without names of their own.
    /// A name the user typed stays.
    pub fn migrate_v4(&mut self) {
        const OLD_SUCCESS: [&str; 3] = ["Воплощение", "Получится", "Если получится"];
        const OLD_FAIL: [&str; 3] = ["Урок", "Не получится", "Если не получится"];
        let outcomes: Vec<NodeId> = self.nodes.iter().filter(|n| n.particle == Particle::Outcome).map(|n| n.id).collect();
        for id in outcomes {
            let Some(g) = self.get(id).and_then(|o| o.orbit).and_then(|g| self.get(g)) else { continue };
            let defaults = g.kind == SphereKind::Plan || (g.kind == SphereKind::Custom && g.names.is_none());
            if !defaults {
                continue;
            }
            let names = g.kind.names();
            let Some(o) = self.get_mut(id) else { continue };
            let (old, new) = match o.branch {
                Some(Branch::Fail) => (OLD_FAIL, names.negative),
                _ => (OLD_SUCCESS, names.positive),
            };
            if old.contains(&o.text.as_str()) {
                o.text = new;
            }
        }
    }

    /// v3 → v4: neutrons live in a side sphere; their old pins (relative to the main sphere) are dropped.
    pub fn migrate_v3(&mut self) {
        for n in self.nodes.iter_mut().filter(|n| n.particle == Particle::Neutron) {
            n.offset = None;
        }
    }

    /// v2 → v3: neutrons become neutral information without links, hanging on their nucleus.
    pub fn migrate_v2(&mut self) {
        let neutrons: Vec<NodeId> = self.nodes.iter().filter(|n| n.particle == Particle::Neutron).map(|n| n.id).collect();
        self.links.retain(|l| {
            l.kind != LinkType::Absorbs
                && !(l.kind != LinkType::Orbit && (neutrons.contains(&l.from) || neutrons.contains(&l.to)))
        });
        for id in neutrons {
            let Some(n) = self.get_mut(id) else { continue };
            n.energy = 0.0;
            n.parent = n.orbit;
            if let Some(g) = n.orbit
                && !self.links.iter().any(|l| l.from == g && l.to == id) {
                    self.links.push(Link { from: g, to: id, kind: LinkType::Orbit, power: 1.0 });
                }
        }
    }

    /// Plain-text dump of the universe for the AI.
    pub fn describe(&self, focus: NodeId) -> String {
        let mut s = format!("Карта «{}».\n", self.title);
        let mut nuclei: Vec<&Node> = self.nodes.iter().filter(|n| n.particle == Particle::Goal).collect();
        nuclei.sort_by_key(|n| self.stage_of(n.id));
        for g in nuclei {
            let nm = self.names(g.id);
            let kind = match g.kind {
                SphereKind::Plan => "план (решения против проблем)",
                SphereKind::Check => "проверка (доводы за и против, правда или фейк)",
                SphereKind::Custom => "своя",
            };
            let host = self.host_of(g.id).map_or(String::new(), |h| format!(", вложено в элемент #{h}"));
            s += &format!(
                "\nЯдро {} (#{}{host}): {}\nРежим контура: {kind}. Элементы: proton = {}, electron = {}, neutron = {}.\n",
                self.stage_of(g.id) + 1,
                g.id,
                g.text,
                nm.plus,
                nm.minus,
                nm.neutral
            );
            if g.kind.has_status() {
                s += &match (g.achieved, g.deadline) {
                    (true, _) => "Достигнуто (отмечено пользователем).\n".to_string(),
                    (false, None) => "Срок: бессрочно.\n".to_string(),
                    (false, Some(_)) if self.overdue(g.id) => "Срок вышел, отметки «достигнуто» нет.\n".to_string(),
                    (false, Some(d)) => format!("Срок: осталось дней — {:.0}.\n", ((d - now()) / 86400.0).ceil()),
                };
            }
            s += &g.body_for_ai("  ");
            // panels, consoles and stores are tools, not part of the situation
            for n in self.members(g.id).filter(|n| !n.particle.is_window() && n.is_own()) {
                let extra = match (n.particle, g.kind.has_status()) {
                    (Particle::Electron, _) => {
                        let w = self.weight(n.id);
                        format!(
                            "шанс сорвать цель {:.0}%, после решений и причин {:.0}%{}",
                            n.energy * 100.0,
                            w * 100.0,
                            if w < RESOLVED { ", снята" } else { "" }
                        )
                    }
                    (Particle::Proton, true) => {
                        let status = n.status.unwrap_or(Status::Todo);
                        let term = match n.deadline {
                            Some(_) if status == Status::Done => String::new(),
                            Some(_) if self.late(n.id) => ", срок вышел".to_string(),
                            Some(d) => format!(", срок: осталось дней — {:.0}", ((d - now()) / 86400.0).ceil()),
                            None => String::new(),
                        };
                        let aim = if self.idle(n.id) { ", ни на что не направлено — не действует" } else { "" };
                        format!("снимает {:.0}% проблемы, {}{term}{aim}", n.energy * 100.0, status.label())
                    }
                    (Particle::Proton, false) => format!("подтверждает на {:.0}%", n.energy * 100.0),
                    _ => String::new(),
                };
                let extra = match self.inner_share(n.id) {
                    Some(k) => format!("{extra}, вложенное ядро оставляет {:.0}% от этого", k * 100.0),
                    None => extra,
                };
                let name = match n.particle {
                    Particle::Proton => &nm.plus,
                    Particle::Electron => &nm.minus,
                    _ => &nm.neutral,
                };
                s += &format!("  #{} [{} ({}) {}] {}\n", n.id, n.particle.key(), name, extra, hide_secrets(&n.text));
                s += &n.body_for_ai("    ");
            }
            for o in self.outcomes(g.id) {
                let o = self.get(o).unwrap();
                let tail = if o.is_final { " (финиш)" } else if self.next_of(o.id).is_some() { " → следующее ядро" } else { "" };
                s += &format!("  итог «{}» {:.0}%{}\n", o.text, o.energy * 100.0, tail);
            }
        }
        s += "\nВекторы:\n";
        for l in self.links.iter().filter(|l| l.kind != LinkType::Orbit) {
            s += &format!("#{} {} #{}\n", l.from, l.kind.label(), l.to);
        }
        if let Some(f) = self.get(focus) {
            s += &format!("\nФокус: #{} [{}] {}\n", f.id, f.particle.short(), f.text);
        }
        s
    }
}

// ---------- control panel ("пульт") on a map ----------

/// A button of a control panel on the map (`Node::buttons`): a small Lua program run on a press (see `pult.rs`).
#[derive(Clone, Serialize, Deserialize)]
pub struct PultButton {
    pub id: u64,
    pub title: String,
    /// The program, Lua 5.4.
    #[serde(default)]
    pub code: String,
}

// ---------- world (the whole file) ----------

#[derive(Serialize, Deserialize)]
pub struct World {
    pub version: u32,
    #[serde(default = "now")]
    pub saved_at: f64,
    #[serde(default)]
    pub next_universe_id: u64,
    pub universes: Vec<Universe>,
    /// "О себе": what the user wrote about themselves (country, city, occupation, skills, languages) for the guide; the guide
    /// gets it with every map that does not opt out (`Universe::no_profile`).
    #[serde(default)]
    pub profile: String,
}

impl World {
    pub fn migrate(&mut self) {
        if self.version < 2 {
            for u in &mut self.universes {
                u.migrate_v1();
            }
        }
        if self.version < 3 {
            for u in &mut self.universes {
                u.migrate_v2();
            }
        }
        if self.version < 4 {
            for u in &mut self.universes {
                u.migrate_v3();
            }
        }
        if self.version < 5 {
            for u in &mut self.universes {
                u.migrate_v4();
            }
        }
        if self.version < 6 {
            for u in &mut self.universes {
                u.migrate_v5();
            }
        }
        if self.version < 7 {
            for u in &mut self.universes {
                u.migrate_v6();
            }
        }
        self.version = FORMAT_VERSION;
    }

    pub fn add_universe(&mut self, title: String, goal: String) -> usize {
        self.next_universe_id += 1;
        self.universes.push(Universe::new(self.next_universe_id, title, goal));
        self.universes.len() - 1
    }

    /// A world with no maps: what a fresh base starts with.
    pub fn empty() -> Self {
        World { version: FORMAT_VERSION, saved_at: now(), next_universe_id: 0, universes: vec![], profile: String::new() }
    }

    /// Sample maps for demo mode (`npm run demo`) and tests: the user's base is never filled with them.
    pub fn demo() -> Self {
        let mut w = World::empty();

        let i = w.add_universe("Переезд".into(), "Переехать в новый город к лету".into());
        let u = &mut w.universes[i];
        let g = u.roots()[0];
        let money = u.grow(g, Particle::Electron, "Нет денег на залог".into(), false).unwrap();
        let job = u.grow(g, Particle::Electron, "Нет работы в том городе".into(), false).unwrap();
        u.get_mut(job).unwrap().energy = 0.7;
        let car = u.grow(money, Particle::Proton, "Продать машину".into(), false).unwrap();
        u.get_mut(car).unwrap().status = Some(Status::Doing);
        u.grow(g, Particle::Neutron, "Брат может одолжить денег".into(), false);
        let cv = u.grow(job, Particle::Proton, "5 откликов в неделю".into(), false).unwrap();
        u.get_mut(cv).unwrap().energy = 0.5;
        let budget = u.grow(g, Particle::Proton, "Составить бюджет переезда".into(), false).unwrap();
        u.connect(budget, money).unwrap();
        let [ok, fail] = u.outcomes(g)[..] else { unreachable!() };
        u.get_mut(fail).unwrap().text = "Остаюсь, ищу удалёнку".into();
        u.get_mut(fail).unwrap().is_final = true;
        let g2 = u.add_nucleus("Обустроиться на новом месте".into(), Some(ok));
        u.grow(g2, Particle::Electron, "Никого не знаю в городе".into(), false);
        u.grow(g2, Particle::Proton, "Снять квартиру рядом с офисом".into(), false);

        let i = w.add_universe("Здоровье".into(), "Пробежать полумарафон".into());
        let u = &mut w.universes[i];
        let g = u.roots()[0];
        let knee = u.grow(g, Particle::Electron, "Болит колено".into(), false).unwrap();
        u.get_mut(knee).unwrap().energy = 0.7;
        u.grow(knee, Particle::Proton, "Сходить к ортопеду".into(), false);
        w
    }
}

/// Parts of a key that mark a secret in a `key: value` line of a note (notes feed programs their data:
/// hosts, logins, passwords).
const SECRET_KEYS: [&str; 13] =
    ["password", "passwd", "pass", "pwd", "token", "secret", "apikey", "api_key", "api-key", "credential", "пароль", "токен", "секрет"];

/// Text for the AI with the values of secret `key: value` (or `key=value`) lines replaced by `***`:
/// the map goes to a server, passwords and tokens for the programs must not.
pub fn hide_secrets(text: &str) -> String {
    let secret = |key: &str| {
        let k = key.trim().to_lowercase();
        !k.is_empty() && k.chars().count() <= 40 && SECRET_KEYS.iter().any(|w| k.contains(w))
    };
    let lines: Vec<String> = text
        .lines()
        .map(|l| match l.find([':', '=']) {
            Some(i) if secret(&l[..i]) && !l[i + 1..].trim().is_empty() => format!("{} ***", &l[..=i]),
            _ => l.to_string(),
        })
        .collect();
    lines.join("\n")
}

/// State of the walk in `Universe::cause_rings`.
struct Rings<'a> {
    next: &'a HashMap<NodeId, Vec<NodeId>>,
    /// The order a problem was reached in.
    order: HashMap<NodeId, usize>,
    /// The earliest problem still on the stack that can be reached from this one.
    low: HashMap<NodeId, usize>,
    stack: Vec<NodeId>,
    ring: HashMap<NodeId, usize>,
    rings: usize,
}

impl Rings<'_> {
    fn visit(&mut self, id: NodeId) {
        let i = self.order.len();
        self.order.insert(id, i);
        self.low.insert(id, i);
        self.stack.push(id);
        let next = self.next;
        for &to in next.get(&id).map_or(&[][..], |v| v.as_slice()) {
            if !self.order.contains_key(&to) {
                self.visit(to);
                let low = self.low[&id].min(self.low[&to]);
                self.low.insert(id, low);
            } else if !self.ring.contains_key(&to) {
                // still on the stack: part of the ring being walked
                let low = self.low[&id].min(self.order[&to]);
                self.low.insert(id, low);
            }
        }
        if self.low[&id] == self.order[&id] {
            while let Some(m) = self.stack.pop() {
                self.ring.insert(m, self.rings);
                if m == id {
                    break;
                }
            }
            self.rings += 1;
        }
    }
}
