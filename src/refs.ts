// Links to notes, consoles and stores of other nuclei (Node::source in model.rs). The backend keeps only the
// pointer; here a link is shown with its original's content, so the map draws it like the original.
import { canBeLinked } from "./theme";
import type { QNode, Universe } from "./types";
import { t } from "./i18n";

/** The original a link points at, with the map it lives in; undefined when it is gone. */
export function originalOf(universes: Universe[], n: QNode): { u: Universe; n: QNode } | undefined {
  const r = n.source;
  if (!r) return undefined;
  const u = universes.find((x) => x.id === r.universe);
  const o = u?.nodes.find((x) => x.id === r.node);
  return u && o && !o.source && o.particle === n.particle ? { u, n: o } : undefined;
}

const views = new WeakMap<Universe, { all: Universe[]; view: Universe }>();

/**
 * The map with each link replaced by its original's content (text, records, files…) under the link's own
 * id and place, and `ref` saying where the original lives. A map without links comes back as it is.
 */
export function withRefs(u: Universe, universes: Universe[]): Universe {
  if (!u.nodes.some((n) => n.source)) return u;
  const seen = views.get(u);
  if (seen && seen.all === universes) return seen.view;
  const nodes = u.nodes.map((n): QNode => {
    if (!n.source) return n;
    const o = originalOf(universes, n);
    if (!o) {
      return { ...n, text: t("оригинал удалён"), ref: { uid: n.source.universe, id: n.source.node, map: "", nucleus: "", gone: true } };
    }
    const nucleus = o.u.nodes.find((g) => g.id === o.n.orbit);
    return {
      ...o.n,
      id: n.id,
      orbit: n.orbit,
      parent: n.parent,
      offset: n.offset,
      pos: n.pos,
      source: n.source,
      attachments: undefined,
      avatar: undefined,
      ref: { uid: o.u.id, id: o.n.id, map: o.u.title, nucleus: nucleus?.text ?? "", gone: false },
    };
  });
  const view = { ...u, nodes };
  views.set(u, { all: universes, view });
  return view;
}

/** Map id and node id whose content a node shows: the original's for a link, its own otherwise. */
export function contentKey(uid: number, n: QNode): [number, number] {
  return n.ref && !n.ref.gone ? [n.ref.uid, n.ref.id] : [uid, n.id];
}

/** What can be taken into the side sphere of links of `nucleus` of map `uid`: per map, per nucleus. */
export interface Pick {
  uid: number;
  map: string;
  nuclei: { id: number; text: string; items: QNode[] }[];
}

export function pickable(universes: Universe[], uid: number, nucleus: number): Pick[] {
  const here = universes.find((u) => u.id === uid);
  const taken = new Set(
    (here?.nodes ?? []).filter((n) => n.orbit === nucleus && n.source).map((n) => `${n.source!.universe}:${n.source!.node}`),
  );
  const out: Pick[] = [];
  // this map first, then the others
  const order = [...universes].sort((a, b) => Number(b.id === uid) - Number(a.id === uid));
  for (const u of order) {
    const nuclei = u.nodes
      .filter((g) => g.particle === "goal" && !(u.id === uid && g.id === nucleus))
      .map((g) => ({
        id: g.id,
        text: g.text,
        items: u.nodes.filter((n) => n.orbit === g.id && !n.source && canBeLinked(n.particle) && !taken.has(`${u.id}:${n.id}`)),
      }))
      .filter((g) => g.items.length);
    if (nuclei.length) out.push({ uid: u.id, map: u.title, nuclei });
  }
  return out;
}
