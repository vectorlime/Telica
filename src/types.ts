// Mirrors src-tauri/src/model.rs (the JSON format, `FORMAT_VERSION` there) and the `snapshot` command.

/** Particles with a colour of their own in every theme. */
export type CoreParticle = "goal" | "electron" | "proton" | "neutron" | "outcome";
/** A control panel / console on the map: neutral, in the side sphere, coloured from the core ones. */
export type Device = "pult" | "console";
/** A data store on the map: records the programs of panels and consoles read and write. */
export type Particle = CoreParticle | Device | "store";
export type Branch = "success" | "fail";
export type Status = "todo" | "doing" | "done";
export type LinkType =
  | "orbit"
  | "weakens"
  | "absorbs"
  | "causes"
  | "leads_to"
  | "next"
  | "inner"
  | "feeds"
  | "runs"
  | "ends"
  | "blocks"
  | "if_success"
  | "if_fail";
export type SphereKind = "plan" | "check" | "custom";

export interface Names {
  plus: string;
  minus: string;
  neutral: string;
  positive: string;
  negative: string;
}

export interface QNode {
  id: number;
  particle: Particle;
  text: string;
  /** longer description in Markdown (absent when empty) */
  body?: string;
  /** the description before the guide shortened it (absent when not shortened) */
  full?: string;
  energy: number;
  growth_per_day: number;
  decay_per_day: number;
  status?: Status;
  branch?: Branch;
  orbit?: number;
  parent?: number;
  final?: boolean;
  /** nucleus only */
  kind?: SphereKind;
  /** nucleus only, custom spheres */
  names?: Names;
  /** nucleus or solution: unix seconds when its term ends (end of the chosen day); absent = no term */
  deadline?: number;
  /** nucleus only: marked achieved */
  achieved?: boolean;
  /** set when the user dragged the particle (meaning depends on the particle, see Node::offset in model.rs) */
  offset?: [number, number];
  /** nucleus only: shift of its side sphere of neutral information */
  info_offset?: [number, number];
  /** nucleus only: shift of its side sphere of data (stores) */
  data_offset?: [number, number];
  /** nucleus only: shift of its whole sphere (nucleus, elements, notes) */
  stage_offset?: [number, number];
  pos: [number, number];
  ai: boolean;
  touched: number;
  /** electron / proton / neutron */
  attachments?: Attachment[];
  /** nucleus / electron / proton / neutron: stored name of the avatar picture in ~/.telica/files */
  avatar?: string;
  /** control panel on the map: its buttons */
  buttons?: PultButton[];
  /** store on the map: what it holds (absent = records) */
  store_kind?: StoreKind;
  /** store of records: its records, keys in lower case (absent when empty) */
  records?: Record<string, string>;
  /** store of bytes: its files as last seen in its folder (the bytes themselves are not in the map) */
  files?: StoreFile[];
  /** a link to a note, console or store of another nucleus (of this or another map), see Node::source */
  source?: NodeRef;
  /** nucleus only: shift of its side sphere of links */
  linked_offset?: [number, number];
  /** front only (refs.ts): a link shown with its original's content, and where that original lives */
  ref?: RefView;
}

/** A node of some map (model.rs NodeRef). */
export interface NodeRef {
  universe: number;
  node: number;
}

/** Where the original of a link lives; `gone` when it was removed. */
export interface RefView {
  uid: number;
  id: number;
  map: string;
  nucleus: string;
  gone: boolean;
}

export type StoreKind = "records" | "bytes";

export interface StoreFile {
  name: string;
  size: number;
  /** unix seconds of its last change */
  modified: number;
}

export type AttachKind = "image" | "document" | "audio" | "video" | "link" | "other";

export interface Attachment {
  /** unique within its node */
  id: number;
  kind: AttachKind;
  name: string;
  /** copy in ~/.telica/files (not for links) */
  file?: string;
  /** links only */
  url?: string;
  size: number;
  added: number;
}

export interface Link {
  from: number;
  to: number;
  type: LinkType;
  power: number;
}

export interface Universe {
  id: number;
  title: string;
  nodes: QNode[];
  links: Link[];
  /** stored name of the cover picture in ~/.telica/files/ (tile in the list of maps) */
  cover?: string;
  /** the guide gets no "О себе" with this map */
  no_profile?: boolean;
}

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface UniverseInfo {
  /** Forecast −1…+1 down the whole chain of nuclei; null while the map has nothing to go on. */
  health: number | null;
  /** The same forecast if every solution were done. */
  health_planned: number | null;
  /** Nuclei whose odds mean nothing yet (a plan with no problems): "no data" instead of a percent. */
  unknown: number[];
  odds: Record<string, number>;
  stage: Record<string, number>;
  orbit: Record<string, Rect>;
  /** What is left of each problem (0..1, chance to break the goal) after the links aimed at it. */
  weight: Record<string, number>;
  /** Elements with a nested nucleus: the share of their strength that nucleus leaves them. */
  inner: Record<string, number>;
  /** Solutions that act on nothing: aimed at no problem where only aimed ones act. */
  idle: number[];
  /** Unfinished actions, the biggest gain first. */
  plan: number[];
  /** How much each planned action would raise the odds of its nucleus if done now (0…1). */
  gain: Record<string, number>;
}

/** A button of a control panel on the map (see src-tauri/src/pult.rs). */
/** The guide's estimate of a problem's or solution's strength (`ai_estimate`). */
export interface EstimateRow {
  id: number;
  particle: Particle;
  text: string;
  /** 0..1, now */
  old: number;
  /** 0..1, proposed */
  new: number;
  why: string;
}

/** A question the guide asks before a hint, with ready answers (`ai::Question`). */
export interface GuideQuestion {
  /** short name of the note the answer becomes */
  topic: string;
  text: string;
  options: string[];
}

/** An element the guide proposes for a nucleus, not on the map yet (`model::Proposal`). */
export interface GuideProposal {
  particle: Particle;
  text: string;
  /** why it holds here, one line */
  why: string;
  /** the critic's main objection, or why it holds up */
  critic: string;
  /** a solution: cost, time, first step, how one sees it has failed ("нет данных" where unknown) */
  cost: string;
  time: string;
  first_step: string;
  fail_sign: string;
  /** 0..1: a problem's chance to break the goal, a solution's share of its problem */
  share: number | null;
  /** a solution: index of its problem in the same list */
  aims_new: number | null;
  /** a solution: id of an existing problem */
  aims_node: number | null;
}

/** The guide's hint for a nucleus (`ai::Hint`): proposals and a word about them. */
export interface GuideHint {
  items: GuideProposal[];
  comment: string;
}

/** One message of a chat with the guide (`ai::Turn`). */
export interface ChatTurn {
  /** the user wrote it (else the guide did) */
  user: boolean;
  text: string;
}

/** A button the guide wrote for a control panel, shown before it is added. */
export interface PultDraft {
  title: string;
  code: string;
}

export interface PultButton {
  /** 0 = a new button, not saved yet */
  id: number;
  title: string;
  /** the program, Lua 5.4 */
  code: string;
}

export type TermKind = "info" | "log" | "out" | "err" | "ok" | "fail";

/** The panel or console on a map a run belongs to. */
export interface Source {
  universe: number;
  node: number;
}

export interface TermLine {
  seq: number;
  run: number;
  t: number;
  kind: TermKind;
  text: string;
  source?: Source;
}

export interface RunInfo {
  id: number;
  /** the button pressed; 0 for a console command */
  button: number;
  title: string;
  started: number;
  source?: Source;
}

export interface TermView {
  lines: TermLine[];
  running: RunInfo[];
  /** number of the last line: pass it back to get only newer ones */
  last: number;
}

export interface Snapshot {
  /** Fingerprint of the data: the next poll sends it back and gets `null` if nothing changed. */
  rev: string;
  /** profile — "О себе" for the guide, shared by all maps */
  world: { version: number; universes: Universe[]; profile: string };
  info: Record<string, UniverseInfo>;
  /** which ways of the guide are ready (`ai::Ready`); Ollama is only known when asked */
  guide: { api: boolean; env_key: boolean; claude_code: boolean };
  notice: string;
  db_path: string;
}

export interface NodePatch {
  text?: string;
  body?: string;
  status?: Status;
  final?: boolean;
  energy?: number;
  achieved?: boolean;
}

/** One search result (see `search` in src-tauri/src/lib.rs). */
export interface Hit {
  uid: number;
  universe: string;
  /** 0 = the universe title itself */
  node: number;
  particle: Particle | null;
  /** text cut into [piece, is_match] for highlighting */
  parts: [string, boolean][];
}
