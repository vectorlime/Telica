// Thin wrappers over the Tauri commands in src-tauri/src/lib.rs.
import { invoke } from "@tauri-apps/api/core";
import type { Guide } from "./guide";
import type { Lang } from "./i18n";
import type { ChatTurn, EstimateRow, GuideHint, GuideProposal, GuideQuestion, Hit, Names, NodePatch, NodeRef, Particle, PultButton, PultDraft, Snapshot, SphereKind, StoreKind, TermView } from "./types";

/** Size of one piece of an attached file on its way to the core. */
const UPLOAD_PIECE = 8 << 20;

export const api = {
  /** Language of the texts the core makes (errors, notices, default labels). */
  setLang: (lang: Lang) => invoke<void>("set_lang", { lang }),
  snapshot: () => invoke<Snapshot>("snapshot", { since: null }),
  /** Maps from a JSON copy become new maps; returns the id of the first one. */
  importJson: (text: string) => invoke<number>("import_json", { text }),
  /** `null` when nothing has changed since the snapshot with this `rev`. */
  snapshotSince: (rev: string) => invoke<Snapshot | null>("snapshot", { since: rev }),
  createUniverse: (title: string, goal: string) => invoke<number>("create_universe", { title, goal }),
  renameUniverse: (uid: number, title: string) => invoke<void>("rename_universe", { uid, title }),
  deleteUniverse: (uid: number) => invoke<void>("delete_universe", { uid }),
  grow: (uid: number, parent: number, particle: Particle) => invoke<number>("grow", { uid, parent, particle }),
  updateNode: (uid: number, id: number, patch: NodePatch) => invoke<void>("update_node", { uid, id, patch }),
  /** `deadline`: unix seconds when the term of a nucleus or a solution ends, `null` = no term. */
  setDeadline: (uid: number, id: number, deadline: number | null) => invoke<void>("set_deadline", { uid, id, deadline }),
  removeNode: (uid: number, id: number) => invoke<boolean>("remove_node", { uid, id }),
  removeLink: (uid: number, from: number, to: number) => invoke<void>("remove_link", { uid, from, to }),
  placeNode: (uid: number, id: number, pos: [number, number] | null) => invoke<void>("place_node", { uid, id, pos }),
  moveNode: (uid: number, id: number, target: number, pos: [number, number]) =>
    invoke<void>("move_node", { uid, id, target, pos }),
  placeInfo: (uid: number, nucleus: number, shift: [number, number] | null) =>
    invoke<void>("place_info", { uid, nucleus, shift }),
  placeData: (uid: number, nucleus: number, shift: [number, number] | null) =>
    invoke<void>("place_data", { uid, nucleus, shift }),
  placeLinked: (uid: number, nucleus: number, shift: [number, number] | null) =>
    invoke<void>("place_linked", { uid, nucleus, shift }),
  /** give the whole map back to the layout: every shift made by hand is dropped */
  resetLayout: (uid: number) => invoke<void>("reset_layout", { uid }),
  /** take notes, consoles, stores of other nuclei into the side sphere of links of `nucleus` */
  addRefs: (uid: number, nucleus: number, items: NodeRef[]) => invoke<number[]>("add_refs", { uid, nucleus, items }),
  placeStage: (uid: number, nucleus: number, shift: [number, number] | null) =>
    invoke<void>("place_stage", { uid, nucleus, shift }),
  connect: (uid: number, from: number, to: number) => invoke<string>("connect", { uid, from, to }),
  setSphere: (uid: number, nucleus: number, kind: SphereKind, names?: Names) =>
    invoke<void>("set_sphere", { uid, nucleus, kind, names: names ?? null }),
  /** `from`: an outcome (next nucleus) or a problem / solution (nucleus nested in it). */
  makeNucleus: (uid: number, from: number) => invoke<number>("make_nucleus", { uid, from }),
  saveNow: () => invoke<string>("save_now"),
  search: (query: string) => invoke<Hit[]>("search", { query }),
  exportJson: (uid: number) => invoke<string>("export_json", { uid }),
  /** `answers` (the previous round) become notes of the nucleus first; `again` — the second round */
  aiQuestions: (uid: number, focus: number, answers: string[], again: boolean, guide: Guide) =>
    invoke<GuideQuestion[]>("ai_questions", { uid, focus, answers, again, guide }),
  /** proposals, not added yet; `answers` become notes of the nucleus first; `draft` + `remarks` — a correction */
  aiExpand: (uid: number, focus: number, answers: string[], draft: GuideProposal[], remarks: string[], guide: Guide) =>
    invoke<GuideHint>("ai_expand", { uid, focus, answers, draft, remarks, guide }),
  addProposals: (uid: number, focus: number, items: GuideProposal[]) => invoke<number>("add_proposals", { uid, focus, items }),
  setProfile: (text: string) => invoke<null>("set_profile", { text }),
  setUseProfile: (uid: number, on: boolean) => invoke<null>("set_use_profile", { uid, on }),
  aiConclude: (uid: number, nucleus: number, date: string, guide: Guide) =>
    invoke<null>("ai_conclude", { uid, nucleus, date, guide }),
  aiChat: (uid: number, id: number, turns: ChatTurn[], guide: Guide) => invoke<string>("ai_chat", { uid, id, turns, guide }),
  setAnswer: (uid: number, id: number, date: string, text: string) => invoke<null>("set_answer", { uid, id, date, text }),
  aiEstimate: (uid: number, nucleus: number, guide: Guide) => invoke<EstimateRow[]>("ai_estimate", { uid, nucleus, guide }),
  aiShorten: (uid: number, id: number, guide: Guide) => invoke<null>("ai_shorten", { uid, id, guide }),
  restoreFull: (uid: number, id: number) => invoke<null>("restore_full", { uid, id }),
  aiPultButton: (uid: number, pult: number, request: string, guide: Guide) =>
    invoke<PultDraft>("ai_pult_button", { uid, pult, request, guide }),
  aiAskAll: (question: string, guide: Guide) => invoke<string>("ai_ask_all", { question, guide }),
  aiKeySeal: (key: string, password: string) => invoke<string>("ai_key_seal", { key, password }),
  aiKeyUnlock: (sealed: string, password: string) => invoke<null>("ai_key_unlock", { sealed, password }),
  aiKeyLock: () => invoke<null>("ai_key_lock"),
  /**
   * The file goes in pieces of raw bytes (a big one never sits in memory whole); the name is URI-encoded
   * because header values must be ASCII. Returns the id of the attachment.
   */
  attachFile: async (uid: number, id: number, file: File) => {
    const upload = crypto.randomUUID();
    const headers = { uid: String(uid), node: String(id), name: encodeURIComponent(file.name), upload };
    try {
      let aid = 0;
      for (let offset = 0; offset === 0 || offset < file.size; offset += UPLOAD_PIECE) {
        const piece = new Uint8Array(await file.slice(offset, offset + UPLOAD_PIECE).arrayBuffer());
        const last = offset + UPLOAD_PIECE >= file.size;
        aid = await invoke<number>("attach_part", piece, { headers: { ...headers, offset: String(offset), last: last ? "1" : "0" } });
      }
      return aid;
    } catch (e) {
      // the core removes what came when it fails itself; this covers a piece the page could not read
      await invoke<void>("attach_abort", { upload }).catch(() => undefined);
      throw e;
    }
  },
  attachLink: (uid: number, id: number, url: string, name: string) =>
    invoke<number>("attach_link", { uid, id, url, name }),
  openAttachment: (uid: number, id: number, aid: number, reveal: boolean) =>
    invoke<void>("open_attachment", { uid, id, aid, reveal }),
  removeAttachment: (uid: number, id: number, aid: number) => invoke<void>("remove_attachment", { uid, id, aid }),
  /** The picture goes as raw bytes, like `attachFile`. */
  setAvatar: async (uid: number, id: number, file: File) =>
    invoke<void>("set_avatar", new Uint8Array(await file.arrayBuffer()), {
      headers: { uid: String(uid), node: String(id), name: encodeURIComponent(file.name) },
    }),
  clearAvatar: (uid: number, id: number) => invoke<void>("clear_avatar", { uid, id }),
  avatarData: (uid: number, id: number) => invoke<ArrayBuffer>("avatar_data", { uid, id }),
  /** Cover of a map in the list of maps; the picture goes as raw bytes, like `attachFile`. */
  setCover: async (uid: number, file: File) =>
    invoke<void>("set_cover", new Uint8Array(await file.arrayBuffer()), {
      headers: { uid: String(uid), name: encodeURIComponent(file.name) },
    }),
  clearCover: (uid: number) => invoke<void>("clear_cover", { uid }),
  coverData: (uid: number) => invoke<ArrayBuffer>("cover_data", { uid }),
  /** a web link from a description, in the default browser */
  openUrl: (url: string) => invoke<void>("open_url", { url }),
  /** the terminal: what programs of panels and consoles on maps print */
  termRead: (after: number) => invoke<TermView>("term_read", { after }),
  termStop: (run: number) => invoke<void>("term_stop", { run }),
  termClear: () => invoke<void>("term_clear"),
  /** buttons of a control panel on the map; id 0 = a new button */
  setButtons: (uid: number, id: number, buttons: PultButton[]) => invoke<void>("set_buttons", { uid, id, buttons }),
  deviceRun: (uid: number, id: number, button: number) => invoke<number>("device_run", { uid, id, button }),
  /** a record of a store on the map; null or "" removes it */
  setRecord: (uid: number, id: number, key: string, value: string | null) => invoke<void>("set_record", { uid, id, key, value }),
  clearRecords: (uid: number, id: number) => invoke<void>("clear_records", { uid, id }),
  /** records or bytes; only an empty store changes its kind */
  setStoreKind: (uid: number, id: number, kind: StoreKind) => invoke<void>("set_store_kind", { uid, id, kind }),
  /** take the file list of a store of bytes from its folder again */
  storeRescan: (uid: number, id: number) => invoke<void>("store_rescan", { uid, id }),
  /** up to `len` (≤ 64 KB) bytes of a file of a store of bytes from `offset` */
  storePeek: async (uid: number, id: number, name: string, offset: number, len: number) =>
    new Uint8Array(await invoke<number[]>("store_peek", { uid, id, name, offset, len })),
  storeRemoveFile: (uid: number, id: number, name: string) => invoke<void>("store_remove_file", { uid, id, name }),
  storeFolder: (uid: number, id: number) => invoke<void>("store_folder", { uid, id }),
  consoleExec: (uid: number, id: number, command: string) => invoke<number>("console_exec", { uid, id, command }),
};
