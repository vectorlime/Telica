//! Universe "physics": weights of charges, outcome odds, the action plan, and the layout.

use crate::model::{Branch, DEVICE_HALF_W, Node, NodeId, Particle, SphereKind, Status, Universe, Zone};
use crate::i18n::tr;
use serde::Serialize;
use std::collections::HashMap;

/// Probability of "it works" for this stage.
pub fn odds(u: &Universe, nucleus: NodeId) -> f32 {
    u.odds(nucleus)
}

/// Recalculate what follows from the charges and links: the probability of each outcome.
/// Nothing changes by itself over time: weights are set by hand, links act at once.
pub fn refresh(u: &mut Universe) {
    let nuclei: Vec<NodeId> = u.nodes.iter().filter(|n| n.particle == Particle::Goal).map(|n| n.id).collect();
    let p: HashMap<NodeId, f32> = nuclei.iter().map(|g| (*g, odds(u, *g))).collect();
    for n in &mut u.nodes {
        if n.particle != Particle::Outcome {
            continue;
        }
        let Some(&s) = n.orbit.and_then(|g| p.get(&g)) else { continue };
        n.energy = if n.branch == Some(Branch::Fail) { 1.0 - s } else { s };
    }
}

/// Forecast of the map, −1 … +1: the chance to end on a good finish from the first nucleus on, down
/// the chain of next nuclei (`Universe::reach`). `None` while the map says nothing about it yet: no
/// problem anywhere, no check and nothing marked achieved — the 100% of an empty plan would mean nothing.
pub fn health(u: &Universe) -> Option<f32> {
    let known = u.nodes.iter().any(|n| {
        n.particle == Particle::Electron || (n.particle == Particle::Goal && (n.kind == SphereKind::Check || n.achieved))
    });
    let root = *u.roots().first()?;
    known.then(|| u.reach(root) * 2.0 - 1.0)
}

/// A nucleus whose odds mean nothing yet (`Universe::unknown`).
pub fn unknown(u: &Universe, nucleus: NodeId) -> bool {
    u.unknown(nucleus)
}

/// The forecast if every solution on the map were done.
pub fn health_planned(u: &Universe) -> Option<f32> {
    let mut done = u.clone();
    for n in &mut done.nodes {
        if n.particle == Particle::Proton {
            n.status = Some(Status::Done);
        }
    }
    health(&done)
}

/// How close a term has to be for a solution to move up the plan.
const SOON: f64 = 7.0 * 86400.0;

/// Action plan: unfinished protons with their gain — how much the odds of their own nucleus would rise
/// if each were done now. Late solutions first, then those due within a week (earliest term first);
/// the rest by the biggest gain, equal gains in the order they appear on the map —
/// top to bottom, left to right at the same height.
pub fn plan(u: &Universe) -> Vec<(NodeId, f32)> {
    let todo: Vec<&Node> = u
        .nodes
        .iter()
        .filter(|n| n.particle == Particle::Proton && n.status != Some(Status::Done))
        .filter(|n| u.kind_of(n.id) != SphereKind::Check) // arguments are not actions
        .collect();
    // one scratch copy: each action is marked done in it, measured and put back
    let mut what_if = u.clone();
    let mut steps: Vec<(&Node, f32)> = todo
        .into_iter()
        .map(|n| {
            let Some(g) = n.orbit else { return (n, 0.0) };
            let was = n.status;
            let set = |w: &mut Universe, s| {
                if let Some(m) = w.get_mut(n.id) {
                    m.status = s;
                }
            };
            set(&mut what_if, Some(Status::Done));
            let gain = what_if.odds(g) - u.odds(g);
            set(&mut what_if, was);
            (n, gain)
        })
        .collect();
    let now = crate::model::now();
    // 0 — late, 1 — due soon, 2 — the rest; inside the first two the earliest term goes first
    let urgency = |n: &Node| match n.deadline {
        Some(_) if u.late(n.id) => 0,
        Some(d) if d - now < SOON => 1,
        _ => 2,
    };
    steps.sort_by(|(a, ga), (b, gb)| {
        let (ua, ub) = (urgency(a), urgency(b));
        let by_term = ua.cmp(&ub).then_with(|| match (ua, a.deadline, b.deadline) {
            (0 | 1, Some(da), Some(db)) => da.total_cmp(&db),
            _ => std::cmp::Ordering::Equal,
        });
        // gains closer than a tenth of a percent count as equal: float noise must not reorder the list
        let by_gain = if (ga - gb).abs() < 0.001 { std::cmp::Ordering::Equal } else { gb.total_cmp(ga) };
        by_term.then(by_gain).then(a.y().total_cmp(&b.y())).then(a.x().total_cmp(&b.x()))
    });
    steps.into_iter().map(|(n, gain)| (n.id, gain)).collect()
}

// ---------------- layout ----------------
//
// Stages go top-down. Inside a sphere: minus particles on the left, plus particles on the right.
// An action sits on the same row as the problem it weakens; causes move further left;
// neutrons (neutral information) stand in their own side sphere to the right of the main one;
// the negative pole hangs under the left side, the positive pole under the right side.

/// Distance of each side's column from the sphere axis.
const COL: f32 = 150.0;
/// Extra offset for deeper causes.
const STEP_X: f32 = 112.0;
const ROW_GAP: f32 = 30.0;
const ORBIT_PAD: f32 = 34.0;
/// Gap between the main sphere's frame and the side sphere of neutral information.
const INFO_GAP: f32 = 120.0;
/// Half width reserved for the side sphere of neutral information.
const INFO_HALF: f32 = 70.0;
/// Gap between the side sphere of notes and the side sphere of data below it.
const DATA_GAP: f32 = 90.0;
/// Gap between a stage tree and the tree of a nucleus nested in one of its elements.
const NEST_GAP: f32 = 140.0;

/// Placement of a sphere's members relative to its axis: (id, x offset, row).
struct Arranged {
    items: Vec<(NodeId, f32, usize)>,
    rows: Vec<f32>,
    half_w: f32,
}

fn arrange(u: &Universe, nucleus: NodeId) -> Arranged {
    // particles the user dragged and neutrons (side sphere) are placed separately (see Layout::place_stage)
    let members: Vec<&crate::model::Node> =
        u.members(nucleus).filter(|m| m.offset.is_none() && !m.particle.is_info()).collect();
    let is_member = |id: NodeId| members.iter().any(|m| m.id == id);
    let kids = |id: NodeId, p: Particle| -> Vec<NodeId> {
        members.iter().filter(|m| m.parent == Some(id) && m.particle == p).map(|m| m.id).collect()
    };
    let mut items: Vec<(NodeId, f32, usize)> = vec![];
    let mut placed: Vec<NodeId> = vec![];

    // ---- left: electrons (depth-first: causes go one step further out) ----
    let mut left: Vec<(NodeId, usize)> = vec![];
    fn dfs(id: NodeId, depth: usize, kids: &dyn Fn(NodeId, Particle) -> Vec<NodeId>, out: &mut Vec<(NodeId, usize)>) {
        if out.iter().any(|(x, _)| *x == id) || depth > 30 {
            return;
        }
        out.push((id, depth));
        for c in kids(id, Particle::Electron) {
            dfs(c, depth + 1, kids, out);
        }
    }
    let electron_root = |m: &&&crate::model::Node| {
        m.particle == Particle::Electron
            && !m.parent.is_some_and(|p| is_member(p) && u.get(p).is_some_and(|pn| pn.particle == Particle::Electron))
    };
    let mut roots: Vec<&&crate::model::Node> = members.iter().filter(electron_root).collect();
    roots.sort_by_key(|m| (m.parent != Some(nucleus), m.id)); // own problems first, risks of actions after
    for r in roots {
        dfs(r.id, 0, &kids, &mut left);
    }
    for (row, (id, depth)) in left.iter().enumerate() {
        let x = -(COL + *depth as f32 * STEP_X);
        items.push((*id, x, row));
        placed.push(*id);
    }

    // ---- right: protons, each on the row of the problem it was grown against ----
    let mut next_free = 0usize;
    fn chain(
        id: NodeId,
        start: usize,
        next_free: &mut usize,
        kids: &dyn Fn(NodeId, Particle) -> Vec<NodeId>,
        items: &mut Vec<(NodeId, f32, usize)>,
        placed: &mut Vec<NodeId>,
    ) {
        if placed.contains(&id) {
            return;
        }
        let row = start.max(*next_free);
        items.push((id, COL, row));
        placed.push(id);
        *next_free = row + 1;
        for sub in kids(id, Particle::Proton) {
            chain(sub, row + 1, next_free, kids, items, placed);
        }
    }
    for (row, (id, _)) in left.clone().into_iter().enumerate() {
        for p in kids(id, Particle::Proton) {
            chain(p, row, &mut next_free, &kids, &mut items, &mut placed);
        }
    }
    let mut rest: Vec<NodeId> = members
        .iter()
        .filter(|m| m.particle == Particle::Proton && !placed.contains(&m.id))
        .filter(|m| !m.parent.is_some_and(|p| is_member(p) && u.get(p).is_some_and(|pn| pn.particle == Particle::Proton)))
        .map(|m| m.id)
        .collect();
    rest.sort();
    for p in rest {
        chain(p, 0, &mut next_free, &kids, &mut items, &mut placed);
    }
    // anything left over (cycles, odd links) goes under the left side
    let mut row = left.len().max(next_free);
    for m in &members {
        if !placed.contains(&m.id) {
            let x = if m.particle == Particle::Proton { COL } else { -COL };
            items.push((m.id, x, row));
            row += 1;
        }
    }

    let n_rows = items.iter().map(|(_, _, r)| r + 1).max().unwrap_or(0);
    let mut rows = vec![0.0f32; n_rows];
    let mut half_w: f32 = COL + 60.0;
    for (id, x, r) in &items {
        let rad = u.get(*id).map_or(40.0, |n| n.radius());
        rows[*r] = rows[*r].max(rad * 2.0 + ROW_GAP);
        half_w = half_w.max(x.abs() + rad);
    }
    for m in u.members(nucleus).filter(|m| !m.particle.is_info()) {
        if let Some(o) = m.offset {
            half_w = half_w.max(o[0].abs() + m.radius());
        }
    }
    Arranged { items, rows, half_w }
}

fn has_neutrons(u: &Universe, nucleus: NodeId) -> bool {
    u.members(nucleus).any(|m| m.particle.is_info())
}

/// Distance from the stage axis to the centre line of the side sphere of neutral information.
fn info_dx(main_half_w: f32) -> f32 {
    main_half_w + 2.0 * ORBIT_PAD + INFO_GAP + INFO_HALF
}

/// Nuclei of a stage tree: the nucleus and every stage that grows from its outcomes.
fn stage_tree(u: &Universe, top: NodeId) -> Vec<NodeId> {
    let mut all = vec![top];
    let mut i = 0;
    while i < all.len() {
        for o in u.outcomes(all[i]) {
            if let Some(next) = u.next_of(o)
                && !all.contains(&next) {
                    all.push(next);
                }
        }
        i += 1;
    }
    all
}

/// (element, nucleus nested in it) for the elements of a stage tree: first those of problems
/// (their trees stand to the left of the tree), then those of solutions (to the right).
type Nested = Vec<(NodeId, NodeId)>;

fn nested(u: &Universe, top: NodeId) -> (Nested, Nested) {
    let mut left = vec![];
    let mut right = vec![];
    for g in stage_tree(u, top) {
        for m in u.members(g) {
            let Some(inner) = u.inner_of(m.id) else { continue };
            if m.particle == Particle::Electron { left.push((m.id, inner)) } else { right.push((m.id, inner)) }
        }
    }
    (left, right)
}

struct Layout<'a> {
    u: &'a Universe,
    target: HashMap<NodeId, [f32; 2]>,
    /// Nucleus → top-centre of its side sphere of neutral information.
    info: HashMap<NodeId, [f32; 2]>,
    /// Nucleus → top-centre of its side sphere of data (stores).
    data: HashMap<NodeId, [f32; 2]>,
    /// Top centre of each nucleus' side sphere of links (to other nuclei' notes, consoles, stores).
    linked: HashMap<NodeId, [f32; 2]>,
    /// Control panel / console under an outcome → its place before the user's drag.
    ends: HashMap<NodeId, [f32; 2]>,
    visiting: Vec<NodeId>,
    /// Stage trees being measured or placed (nested nuclei may loop in a hand-edited file).
    trees: Vec<NodeId>,
}

impl Layout<'_> {
    fn branch_width(&mut self, outcome: NodeId) -> f32 {
        match self.u.next_of(outcome) {
            Some(next) if !self.visiting.contains(&next) => self.half_extent(next) * 2.0,
            _ if !self.u.ends(outcome).is_empty() => (DEVICE_HALF_W * 2.0 + 20.0).max(220.0),
            _ => 220.0,
        }
    }

    /// Offset of an outcome from the axis so that the stage below it fits on its side.
    fn pole_offset(w: f32) -> f32 {
        COL.max(w / 2.0 + 30.0)
    }

    fn half_extent(&mut self, nucleus: NodeId) -> f32 {
        self.visiting.push(nucleus);
        let main = arrange(self.u, nucleus).half_w;
        let mut h = main + ORBIT_PAD + 20.0;
        if has_neutrons(self.u, nucleus) {
            h = h.max(info_dx(main) + INFO_HALF + ORBIT_PAD);
        }
        for o in self.u.outcomes(nucleus) {
            let w = self.branch_width(o);
            h = h.max(Self::pole_offset(w) + w / 2.0);
        }
        self.visiting.pop();
        h
    }

    fn place_stage(&mut self, nucleus: NodeId, cx: f32, top: f32) {
        if self.visiting.contains(&nucleus) {
            return;
        }
        self.visiting.push(nucleus);
        // a nucleus the user dragged moves alone: its stage keeps the layout's place
        let r = self.u.get(nucleus).map_or(60.0, |n| n.radius());
        let shift = self.u.get(nucleus).and_then(|n| n.offset).unwrap_or([0.0, 0.0]);
        self.target.insert(nucleus, [cx + shift[0], top + r + shift[1]]);
        // a dragged sphere moves with its elements and side spheres; the nucleus and the outcomes keep their place
        let stage = self.u.get(nucleus).and_then(|n| n.stage_offset).unwrap_or([0.0, 0.0]);
        let (axis, top_at) = (cx, top);
        let (cx, top) = (cx + stage[0], top + stage[1]);

        let a = arrange(self.u, nucleus);
        let rows_top = top + r * 2.0 + 60.0 + ORBIT_PAD + 40.0;
        // dragged particles keep their place relative to the stage axis (not the dragged nucleus)
        let nucleus_pos = [cx, top + r];
        // rows keep their place: an element dragged by hand lies where it was put and does not push them down
        let mut ys = Vec::with_capacity(a.rows.len());
        let mut y = rows_top;
        for h in &a.rows {
            ys.push(y + h / 2.0);
            y += h;
        }
        for (id, dx, row) in &a.items {
            self.target.insert(*id, [cx + dx, ys[*row]]);
        }
        let mut bottom = if a.rows.is_empty() { rows_top + 40.0 } else { y };
        for m in self.u.members(nucleus).filter(|m| !m.particle.is_info()) {
            if let Some(o) = m.offset {
                let p = [nucleus_pos[0] + o[0], nucleus_pos[1] + o[1]];
                self.target.insert(m.id, p);
                bottom = bottom.max(p[1] + m.radius());
            }
        }

        // side spheres to the right: notes, panels and consoles in one column, the stores in their own
        // sphere of data below it, the links to other nuclei' elements in a third one below that;
        // pinned elements relative to the top of their sphere
        let side = |zone: Zone| -> Vec<&crate::model::Node> {
            let mut v: Vec<&crate::model::Node> = self.u.members(nucleus).filter(|m| m.zone() == Some(zone)).collect();
            v.sort_by_key(|m| m.id);
            v
        };
        let g = self.u.get(nucleus);
        let x = cx + info_dx(a.half_w);
        // each sphere starts below the one above it, as long as that one is at its own place
        let mut next_top = rows_top;
        for (zone, shift) in [
            (Zone::Info, g.and_then(|n| n.info_offset)),
            (Zone::Data, g.and_then(|n| n.data_offset)),
            (Zone::Linked, g.and_then(|n| n.linked_offset)),
        ] {
            let members = side(zone);
            if members.is_empty() {
                continue;
            }
            let s = shift.unwrap_or([0.0, 0.0]);
            let anchor = [x + s[0], next_top + s[1]];
            match zone {
                Zone::Info => self.info.insert(nucleus, anchor),
                Zone::Data => self.data.insert(nucleus, anchor),
                Zone::Linked => self.linked.insert(nucleus, anchor),
            };
            next_top += self.column(&members, anchor, shift.is_none(), &mut bottom) + DATA_GAP;
        }

        // the outcomes stand where they would without the sphere's shift
        let oy = bottom - (top - top_at) + ORBIT_PAD + 150.0;
        for o in self.u.outcomes(nucleus) {
            let w = self.branch_width(o);
            let side = if self.u.get(o).is_some_and(|n| n.branch == Some(Branch::Fail)) { -1.0 } else { 1.0 };
            let ox = axis + side * Self::pole_offset(w);
            // a dragged outcome moves alone: the stage below it keeps the layout's place
            let shift = self.u.get(o).and_then(|n| n.offset).unwrap_or([0.0, 0.0]);
            self.target.insert(o, [ox + shift[0], oy + shift[1]]);
            let orad = self.u.get(o).map_or(40.0, |n| n.radius());
            if let Some(next) = self.u.next_of(o) {
                self.place_stage(next, ox, oy + orad + 110.0);
            }
            // what ends the road: a column of panels and consoles under the outcome
            let mut y = oy + orad + 70.0;
            for d in self.u.ends(o) {
                let Some(n) = self.u.get(d) else { continue };
                let slot = [ox, y + n.radius()];
                y += n.radius() * 2.0 + ROW_GAP;
                self.ends.insert(d, slot);
                let p = n.offset.map_or(slot, |off| [slot[0] + off[0], slot[1] + off[1]]);
                self.target.insert(d, p);
            }
        }
        self.visiting.pop();
    }
}

impl<'a> Layout<'a> {
    /// Place the members of a side sphere in a column from `anchor` (its top centre); returns the height of
    /// the column. `at_home`: the sphere is at its own place, so it pushes the poles down (`bottom`).
    fn column(&mut self, members: &[&'a Node], anchor: [f32; 2], at_home: bool, bottom: &mut f32) -> f32 {
        let mut ny = anchor[1];
        for m in members {
            let p = match m.offset {
                Some(o) => [anchor[0] + o[0], anchor[1] + o[1]],
                None => {
                    let rad = m.radius();
                    // panels, consoles and stores are wider than the column: their left edge lines up with it
                    let dx = if m.particle.is_window() { (DEVICE_HALF_W - INFO_HALF).max(0.0) } else { 0.0 };
                    let p = [anchor[0] + dx, ny + rad];
                    ny += rad * 2.0 + ROW_GAP;
                    p
                }
            };
            self.target.insert(m.id, p);
            // a dragged sphere or element is the user's business
            if at_home && m.offset.is_none() {
                *bottom = bottom.max(p[1] + m.radius());
            }
        }
        ny - anchor[1]
    }
}

impl Layout<'_> {
    /// Distance from the axis of a stage tree to the left and to the right edge of all that belongs to it,
    /// the trees of nested nuclei included.
    fn sides(&mut self, top: NodeId) -> (f32, f32) {
        let h = self.half_extent(top);
        if self.trees.contains(&top) {
            return (h, h);
        }
        self.trees.push(top);
        let (left, right) = nested(self.u, top);
        let mut l = h;
        let mut r = h;
        for (_, g) in left {
            let (a, b) = self.sides(g);
            l += NEST_GAP + a + b;
        }
        for (_, g) in right {
            let (a, b) = self.sides(g);
            r += NEST_GAP + a + b;
        }
        self.trees.pop();
        (l, r)
    }

    /// Place a stage tree and, beside it, the trees of the nuclei nested in its elements:
    /// each in its own column, its nucleus level with the element it is nested in.
    fn place_tree(&mut self, top: NodeId, cx: f32, y: f32) {
        if self.trees.contains(&top) {
            return;
        }
        self.trees.push(top);
        self.place_stage(top, cx, y);
        let h = self.half_extent(top);
        let (left, right) = nested(self.u, top);
        let mut edge = cx - h;
        for (element, g) in left {
            let (a, b) = self.sides(g);
            let axis = edge - NEST_GAP - b;
            self.place_nested(element, g, axis, y);
            edge = axis - a;
        }
        let mut edge = cx + h;
        for (element, g) in right {
            let (a, b) = self.sides(g);
            let axis = edge + NEST_GAP + a;
            self.place_nested(element, g, axis, y);
            edge = axis + b;
        }
        self.trees.pop();
    }

    fn place_nested(&mut self, element: NodeId, nucleus: NodeId, axis: f32, fallback_y: f32) {
        let level = self.target.get(&element).map_or(fallback_y, |p| p[1]);
        let r = self.u.get(nucleus).map_or(60.0, |n| n.radius());
        self.place_tree(nucleus, axis, level - r);
    }
}

fn targets(u: &Universe) -> HashMap<NodeId, [f32; 2]> {
    solve(u).target
}

fn solve(u: &Universe) -> Layout<'_> {
    let mut l = Layout { u, target: HashMap::new(), info: HashMap::new(), data: HashMap::new(), linked: HashMap::new(), ends: HashMap::new(), visiting: vec![], trees: vec![] };
    let roots = u.roots();
    let sides: Vec<(f32, f32)> = roots.iter().map(|r| l.sides(*r)).collect();
    let mut x = -sides.iter().map(|(a, b)| a + b).sum::<f32>() / 2.0;
    for (r, (a, b)) in roots.into_iter().zip(sides) {
        l.place_tree(r, x + a, 0.0);
        x += a + b + 80.0;
    }
    l
}

/// Drag a nucleus or an outcome: only it moves, the stages stay. `None` gives the place back to the layout.
pub fn place_shifted(u: &mut Universe, id: NodeId, pos: Option<[f32; 2]>) -> Result<(), String> {
    let n = u
        .get_mut(id)
        .filter(|n| matches!(n.particle, Particle::Goal | Particle::Outcome))
        .ok_or(tr("это не ядро и не итог"))?;
    n.offset = None;
    if let Some(p) = pos {
        // where the layout puts it without a shift
        let auto = targets(u).get(&id).copied().unwrap_or(p);
        let n = u.get_mut(id).unwrap();
        n.offset = Some([p[0] - auto[0], p[1] - auto[1]]);
        n.pos = p;
    }
    Ok(())
}

/// Drag a neutron: pinned relative to its side sphere, so it travels with the sphere. `None` unpins it.
/// A panel or console under an outcome is pinned relative to its place there.
pub fn place_neutron(u: &mut Universe, id: NodeId, pos: Option<[f32; 2]>) -> Result<(), String> {
    let n = u.get(id).filter(|n| n.particle.is_info()).ok_or(tr("это не заметка, пульт, консоль или хранилище"))?;
    let anchor = if u.end_of(id).is_some() {
        solve(u).ends.get(&id).copied().ok_or(tr("пульт не на карте"))?
    } else {
        let g = n.orbit.ok_or(tr("у элемента нет ядра"))?;
        let l = solve(u);
        match n.zone() {
            Some(Zone::Data) => l.data.get(&g).copied().ok_or(tr("у ядра нет контура данных"))?,
            Some(Zone::Linked) => l.linked.get(&g).copied().ok_or(tr("у ядра нет контура «Связанное»"))?,
            _ => l.info.get(&g).copied().ok_or(tr("у ядра нет контура заметок"))?,
        }
    };
    let n = u.get_mut(id).unwrap();
    n.offset = pos.map(|p| [p[0] - anchor[0], p[1] - anchor[1]]);
    if let Some(p) = pos {
        n.pos = p;
    }
    Ok(())
}

/// Drag the side sphere of neutral information: `shift` from the layout's place, `None` gives it back.
pub fn place_info(u: &mut Universe, nucleus: NodeId, shift: Option<[f32; 2]>) -> Result<(), String> {
    let g = u.get_mut(nucleus).filter(|n| n.particle == Particle::Goal).ok_or(tr("это не ядро"))?;
    g.info_offset = shift;
    layout(u);
    Ok(())
}

/// Drag the side sphere of data (stores): `shift` from the layout's place, `None` gives it back.
pub fn place_data(u: &mut Universe, nucleus: NodeId, shift: Option<[f32; 2]>) -> Result<(), String> {
    let g = u.get_mut(nucleus).filter(|n| n.particle == Particle::Goal).ok_or(tr("это не ядро"))?;
    g.data_offset = shift;
    layout(u);
    Ok(())
}

/// Drag the side sphere of links (to other nuclei' elements): `shift` from the layout's place, `None` gives it back.
pub fn place_linked(u: &mut Universe, nucleus: NodeId, shift: Option<[f32; 2]>) -> Result<(), String> {
    let g = u.get_mut(nucleus).filter(|n| n.particle == Particle::Goal).ok_or(tr("это не ядро"))?;
    g.linked_offset = shift;
    layout(u);
    Ok(())
}

/// Drag a nucleus' sphere (its problems, solutions and side spheres, not the nucleus): `shift` from the layout's
/// place. `None` gives the sphere back to the layout, and its problems and solutions too.
pub fn place_stage(u: &mut Universe, nucleus: NodeId, shift: Option<[f32; 2]>) -> Result<(), String> {
    let g = u.get_mut(nucleus).filter(|n| n.particle == Particle::Goal).ok_or(tr("это не ядро"))?;
    g.stage_offset = shift;
    if shift.is_none() {
        for n in &mut u.nodes {
            if n.orbit == Some(nucleus) && matches!(n.particle, Particle::Electron | Particle::Proton) {
                n.offset = None;
            }
        }
    }
    layout(u);
    Ok(())
}

/// Give the whole map back to the layout: every shift and pin made by hand is dropped.
pub fn reset_layout(u: &mut Universe) {
    for n in &mut u.nodes {
        n.offset = None;
        n.info_offset = None;
        n.data_offset = None;
        n.stage_offset = None;
        n.linked_offset = None;
    }
    layout(u);
}

/// Put every node at its place (the UI animates the movement).
pub fn layout(u: &mut Universe) {
    let t = targets(u);
    for n in &mut u.nodes {
        if let Some(&p) = t.get(&n.id) {
            n.pos = p;
        }
    }
    // elements the layout placed make way for the ones the user put by hand (and nuclei, outcomes)
    let (auto, fixed): (Vec<&Node>, Vec<&Node>) = u.nodes.iter().partition(|n| n.in_orbit() && n.offset.is_none());
    let mut obstacles: Vec<([f32; 2], f32)> = fixed.iter().map(|n| (n.pos, n.radius())).collect();
    let mut moved = Vec::with_capacity(auto.len());
    for n in auto {
        let p = clear_of(n.pos, n.radius(), &obstacles);
        obstacles.push((p, n.radius()));
        moved.push((n.id, p));
    }
    for (id, p) in moved {
        if let Some(n) = u.get_mut(id) {
            n.pos = p;
        }
    }
}

/// Room above a sphere's frame kept free of its nucleus: the "grow" buttons stand there (see `drawGrowButtons`).
const ABOVE_SPHERE: f32 = 60.0;

/// A problem or solution dropped at `p` stays no higher than the first row of its sphere, so the sphere's frame
/// never climbs onto its nucleus.
pub fn under_nucleus(u: &Universe, id: NodeId, p: [f32; 2]) -> [f32; 2] {
    let Some(n) = u.get(id).filter(|n| matches!(n.particle, Particle::Electron | Particle::Proton)) else {
        return p;
    };
    let Some(g) = n.orbit.and_then(|g| u.get(g)) else { return p };
    // the nucleus' place without its own drag shift, plus the sphere's shift (as in `Universe::place`)
    let s = g.offset.unwrap_or([0.0, 0.0]);
    let st = g.stage_offset.unwrap_or([0.0, 0.0]);
    let r = g.radius();
    let rows_top = g.y() - s[1] + st[1] + r + 60.0 + ORBIT_PAD + 40.0;
    [p[0], p[1].max(rows_top + ROW_GAP / 2.0 + n.radius())]
}

/// A nucleus dropped onto its own sphere goes up above it, clear of the sphere's frame and buttons.
pub fn above_sphere(u: &Universe, id: NodeId, p: [f32; 2]) -> [f32; 2] {
    let Some(g) = u.get(id).filter(|n| n.particle == Particle::Goal) else { return p };
    let r = g.radius();
    let o = orbit_rect(u, id);
    let floor = o.y0 - ABOVE_SPHERE - r;
    if p[0] + r > o.x0 && p[0] - r < o.x1 && p[1] > floor && p[1] - r < o.y1 {
        [p[0], floor]
    } else {
        p
    }
}

/// Smallest gap between two elements: none may cover another.
const CLEAR_GAP: f32 = 16.0;

/// Where a dropped element may stay: `p`, moved off every other element it would cover. The laid-out problems and
/// solutions of its own sphere are not in the way: they make way for it (see `Layout::place_stage`).
pub fn free_spot(u: &Universe, id: NodeId, p: [f32; 2]) -> [f32; 2] {
    let r = u.get(id).map_or(40.0, |n| n.radius());
    let orbit = u.get(id).and_then(|n| n.orbit);
    let makes_way = |n: &Node| {
        n.offset.is_none() && matches!(n.particle, Particle::Electron | Particle::Proton) && n.orbit == orbit
    };
    let obstacles: Vec<([f32; 2], f32)> =
        u.nodes.iter().filter(|n| n.id != id && !makes_way(n)).map(|n| (n.pos, n.radius())).collect();
    clear_of(p, r, &obstacles)
}

/// Move a body of radius `r` at `p` off each obstacle `(centre, radius)`: centres no closer than both radii
/// and `CLEAR_GAP`.
fn clear_of(p: [f32; 2], r: f32, obstacles: &[([f32; 2], f32)]) -> [f32; 2] {
    let mut p = p;
    for _ in 0..32 {
        let mut moved = false;
        for &(q, rq) in obstacles {
            let need = r + rq + CLEAR_GAP;
            let (dx, dy) = (p[0] - q[0], p[1] - q[1]);
            let d = dx.hypot(dy);
            if d < need - 0.5 {
                // a body right on top of another goes down
                let (ux, uy) = if d > 0.01 { (dx / d, dy / d) } else { (0.0, 1.0) };
                p = [q[0] + ux * need, q[1] + uy * need];
                moved = true;
            }
        }
        if !moved {
            break;
        }
    }
    p
}

#[derive(Clone, Copy, Debug, Serialize)]
pub struct Rect {
    pub x0: f32,
    pub y0: f32,
    pub x1: f32,
    pub y1: f32,
}

impl Rect {
    fn around(x: f32, y: f32, w: f32, h: f32) -> Rect {
        Rect { x0: x - w / 2.0, y0: y - h / 2.0, x1: x + w / 2.0, y1: y + h / 2.0 }
    }
    fn union(self, o: Rect) -> Rect {
        Rect { x0: self.x0.min(o.x0), y0: self.y0.min(o.y0), x1: self.x1.max(o.x1), y1: self.y1.max(o.y1) }
    }
    #[cfg(test)]
    pub fn bottom(&self) -> f32 {
        self.y1
    }
}

/// World-space box of a nucleus' orbit (the dashed ellipse is drawn around it). Neutrons have their own sphere.
pub fn orbit_rect(u: &Universe, nucleus: NodeId) -> Rect {
    let mut r: Option<Rect> = None;
    for n in u.members(nucleus).filter(|n| !n.particle.is_info()) {
        let b = Rect::around(n.x(), n.y(), n.radius() * 2.0, n.radius() * 2.0);
        r = Some(r.map_or(b, |r| r.union(b)));
    }
    match r {
        None => {
            let (x, y) = u.get(nucleus).map_or((0.0, 0.0), |g| (g.x(), g.y() + g.radius() + 120.0));
            Rect::around(x, y, 260.0, 90.0)
        }
        Some(r) => {
            let r = Rect { x0: r.x0 - ORBIT_PAD, y0: r.y0 - ORBIT_PAD, x1: r.x1 + ORBIT_PAD, y1: r.y1 + ORBIT_PAD };
            let cx = (r.x0 + r.x1) / 2.0;
            r.union(Rect::around(cx, (r.y0 + r.y1) / 2.0, 300.0, 0.0))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{AttachKind, FORMAT_VERSION, LinkType, Particle, World};

    #[test]
    fn demo_layout_is_top_down() {
        let mut w = World::demo();
        let u = &mut w.universes[0];
        layout(u);
        let g = u.roots()[0];
        let gy = u.get(g).unwrap().y();
        for m in u.members(g) {
            assert!(m.y() > gy, "orbit below nucleus");
            assert!(m.x().is_finite());
        }
        let orbit_bottom = orbit_rect(u, g).bottom();
        for o in u.outcomes(g) {
            let o = u.get(o).unwrap();
            assert!(o.y() > orbit_bottom, "outcomes below the orbit");
        }
        // the next nucleus sits below its outcome
        let ok = u.outcomes(g)[0];
        let next = u.next_of(ok).unwrap();
        assert!(u.get(next).unwrap().y() > u.get(ok).unwrap().y());
    }

    #[test]
    fn outcomes_sum_to_one_and_follow_charges() {
        let mut w = World::demo();
        let u = &mut w.universes[1]; // knee vs one todo proton aimed at it
        let knee = u.nodes.iter().find(|n| n.particle == Particle::Electron).unwrap().id;
        u.get_mut(knee).unwrap().energy = 0.9;
        refresh(u);
        let g = u.roots()[0];
        let os: Vec<f32> = u.outcomes(g).iter().map(|o| u.get(*o).unwrap().energy).collect();
        assert!((os[0] + os[1] - 1.0).abs() < 1e-5);
        assert!(os[1] > os[0], "big problem → failure more likely");
        let p = u.nodes.iter().find(|n| n.particle == Particle::Proton).unwrap().id;
        u.get_mut(p).unwrap().status = Some(Status::Done);
        assert!(odds(u, g) > 0.5, "done action drains the problem");
    }

    #[test]
    fn overdue_nucleus_is_not_achieved() {
        let mut w = World::demo();
        let u = &mut w.universes[1];
        let g = u.roots()[0];
        let open = odds(u, g);
        u.get_mut(g).unwrap().deadline = Some(crate::model::now() + 86400.0);
        assert_eq!(odds(u, g), open, "a term not yet out changes nothing");
        u.get_mut(g).unwrap().deadline = Some(crate::model::now() - 1.0);
        assert!(u.overdue(g));
        assert_eq!(odds(u, g), open, "past the term without the mark: only a mark, the odds stay");
        u.get_mut(g).unwrap().achieved = true;
        assert!(!u.overdue(g));
        assert_eq!(odds(u, g), 1.0, "marked achieved");
        u.get_mut(g).unwrap().kind = SphereKind::Check;
        u.get_mut(g).unwrap().achieved = false;
        assert!(!u.overdue(g) && odds(u, g) > 0.0, "a check has no term");
        let back: Node = serde_json::from_str(r#"{"id":1,"particle":"goal","text":"g"}"#).unwrap();
        assert!(back.deadline.is_none() && !back.achieved, "old data: no term");
    }

    #[test]
    fn only_work_done_or_under_way_takes_a_problem_away() {
        let mut u = Universe::new(1, "t".into(), "goal".into());
        let g = u.roots()[0];
        let e = u.grow(g, Particle::Electron, "risk".into(), false).unwrap();
        u.get_mut(e).unwrap().energy = 0.6;
        let p = u.grow(e, Particle::Proton, "act".into(), false).unwrap();
        u.get_mut(p).unwrap().energy = 1.0;
        assert_eq!(u.get(p).unwrap().status, Some(Status::Todo));
        assert!((u.weight(e) - 0.6).abs() < 1e-6, "a plan alone takes nothing away");
        u.get_mut(p).unwrap().status = Some(Status::Doing);
        assert!((u.weight(e) - 0.3).abs() < 1e-6, "work under way takes half");
        u.get_mut(p).unwrap().status = Some(Status::Done);
        assert!(u.weight(e).abs() < 1e-6, "done takes all of its share");
    }

    #[test]
    fn guide_conclusion_goes_to_nucleus_and_outcomes() {
        use crate::model::{Branch, Conclusion};
        let mut u = Universe::new(1, "t".into(), "goal".into());
        let g = u.roots()[0];
        let c = |s: &str, why: &str| Conclusion {
            summary: s.into(),
            reasoning: why.into(),
            success: format!("{s} win"),
            failure: format!("{s} loss"),
        };
        u.get_mut(g).unwrap().body = "my notes".into();
        u.set_conclusion(g, "01.12.2026", &c("first", "# why")).unwrap();
        let b = &u.get(g).unwrap().body;
        assert!(b.starts_with("my notes\n\n### Вывод Проводника, 01.12.2026\n\nfirst\n"));
        assert!(b.contains("\nwhy\n") && !b.contains("# why"), "no stray headings in the section");
        let branch = |br| u.outcomes(g).into_iter().find(|&o| u.get(o).unwrap().branch == Some(br)).unwrap();
        let (win, loss) = (branch(Branch::Success), branch(Branch::Fail));
        assert!(u.get(win).unwrap().body.contains("first win") && !u.get(win).unwrap().body.contains("loss"));
        assert!(u.get(loss).unwrap().body.contains("first loss"));
        u.get_mut(g).unwrap().body.push_str("\n## mine\nkeep\n");
        u.get_mut(loss).unwrap().body.insert_str(0, "outcome notes\n\n");
        u.set_conclusion(g, "02.12.2026", &c("second", "")).unwrap();
        let b = &u.get(g).unwrap().body;
        assert_eq!(b.matches("Вывод Проводника").count(), 1);
        assert!(b.contains("second") && !b.contains("first") && !b.contains("Почему так"));
        assert!(b.starts_with("my notes\n\n") && b.ends_with("## mine\nkeep\n"), "user text kept");
        let lb = &u.get(loss).unwrap().body;
        assert!(lb.starts_with("outcome notes\n\n") && lb.contains("second loss") && !lb.contains("first"));
        assert!(!u.describe(g).contains("second"), "the old conclusion is not fed back to the guide");
        let e = u.grow(g, Particle::Electron, "risk".into(), false).unwrap();
        assert!(u.set_conclusion(e, "x", &c("y", "z")).is_err(), "only a nucleus");
    }

    #[test]
    fn guide_answer_goes_to_the_note_and_replaces_itself() {
        let mut u = Universe::new(1, "t".into(), "goal".into());
        let g = u.roots()[0];
        let note = u.grow(g, Particle::Neutron, "надо выбрать врача".into(), false).unwrap();
        u.get_mut(note).unwrap().body = "мои мысли".into();
        u.set_answer(note, "01.12.2026", "## Позвонить в клинику").unwrap();
        u.set_answer(note, "02.12.2026", "- записаться\n- взять снимки").unwrap();
        let b = &u.get(note).unwrap().body;
        assert_eq!(b, "мои мысли\n\n### Ответ Проводника, 02.12.2026\n\n- записаться\n- взять снимки\n");
        assert!(u.describe(note).contains("мои мысли") && !u.describe(note).contains("записаться"));
        assert!(u.set_answer(g, "x", "y").is_err(), "only a note");
    }

    #[test]
    fn short_description_keeps_the_full_one() {
        let mut u = Universe::new(1, "t".into(), "goal".into());
        let g = u.roots()[0];
        assert!(u.set_short(g, "x").is_err(), "nothing to shorten");
        u.get_mut(g).unwrap().body = "long long text".into();
        u.set_short(g, "short").unwrap();
        u.set_short(g, "shorter").unwrap();
        let n = u.get(g).unwrap();
        assert_eq!((n.body.as_str(), n.full.as_str()), ("shorter\n", "long long text"), "the first original stays");
        u.restore_full(g).unwrap();
        let n = u.get(g).unwrap();
        assert_eq!((n.body.as_str(), n.full.as_str()), ("long long text", ""));
        assert!(u.restore_full(g).is_err());
        let old: crate::model::Node = serde_json::from_str(r#"{"id":1,"particle":"neutron","text":"n"}"#).unwrap();
        assert!(old.full.is_empty(), "old data: nothing shortened");
    }

    #[test]
    fn ai_solutions_land_on_their_problems() {
        use crate::model::Proposal;
        let mut u = Universe::new(1, "t".into(), "goal".into());
        let g = u.roots()[0];
        let old = u.grow(g, Particle::Electron, "old risk".into(), false).unwrap();
        let item = |particle, share, aims_new, aims_node| Proposal { particle, text: "x".into(), why: String::new(), critic: String::new(), cost: String::new(), time: String::new(), first_step: String::new(), fail_sign: String::new(), share, aims_new, aims_node };
        let items = [
            item(Particle::Proton, Some(0.8), Some(1), None), // aimed at a problem later in the batch
            item(Particle::Electron, Some(0.7), None, None),
            item(Particle::Proton, Some(0.5), None, Some(old)),
            item(Particle::Proton, Some(0.5), None, Some(g)), // not a problem: grows from the focus
            item(Particle::Neutron, None, None, None),
        ];
        assert_eq!(u.apply_proposals(g, &items), 5);
        let new_risk = u.nodes.iter().find(|n| n.particle == Particle::Electron && n.ai).unwrap();
        assert!((new_risk.energy - 0.7).abs() < 1e-6, "chance kept");
        let new_risk = new_risk.id;
        let weakens = |e| u.links.iter().filter(|l| l.to == e && l.kind == LinkType::Weakens).count();
        assert_eq!(weakens(new_risk), 1);
        assert_eq!(weakens(old), 1);
        let done: Vec<NodeId> = u.links.iter().filter(|l| l.to == new_risk && l.kind == LinkType::Weakens).map(|l| l.from).collect();
        u.get_mut(done[0]).unwrap().status = Some(Status::Done);
        assert!((u.weight(new_risk) - 0.7 * 0.2).abs() < 1e-5, "the solution takes its share away");
        assert!(u.nodes.iter().all(|n| n.id == g || n.particle == Particle::Outcome || n.orbit == Some(g)));
    }

    #[test]
    fn forecast_follows_the_chain_and_shows_the_plan() {
        let mut u = Universe::new(1, "t".into(), "first".into());
        let g = u.roots()[0];
        assert_eq!(health(&u), None, "nothing to go on: no forecast");
        let e = u.grow(g, Particle::Electron, "risk".into(), false).unwrap();
        u.get_mut(e).unwrap().energy = 0.2;
        assert!((health(&u).unwrap() - (0.8 * 2.0 - 1.0)).abs() < 1e-6, "one nucleus: its odds");
        // a nucleus after "outcome +": both have to work out
        let outcome = |u: &Universe, g, b| u.outcomes(g).into_iter().find(|o| u.get(*o).unwrap().branch == Some(b)).unwrap();
        let second = u.add_nucleus("second".into(), Some(outcome(&u, g, Branch::Success)));
        let hard = u.grow(second, Particle::Electron, "hard".into(), false).unwrap();
        u.get_mut(hard).unwrap().energy = 0.5;
        assert!((u.reach(g) - 0.8 * 0.5).abs() < 1e-6);
        // a fallback after "outcome −" raises the chance
        let fallback = u.add_nucleus("plan b".into(), Some(outcome(&u, g, Branch::Fail)));
        let rough = u.grow(fallback, Particle::Electron, "rough".into(), false).unwrap();
        u.get_mut(rough).unwrap().energy = 0.75;
        assert!((u.reach(g) - (0.8 * 0.5 + 0.2 * 0.25)).abs() < 1e-6);
        assert_eq!(health(&u), Some(u.reach(g) * 2.0 - 1.0));
        // a planned solution counts only in the forecast of the done plan
        let now = health(&u).unwrap();
        let fix = u.grow(hard, Particle::Proton, "fix".into(), false).unwrap();
        assert_eq!(u.get(fix).unwrap().status, Some(Status::Todo));
        assert!((health(&u).unwrap() - now).abs() < 1e-6, "not done yet: the forecast stays");
        assert!(health_planned(&u).unwrap() > now + 0.1);
    }

    #[test]
    fn many_paths_through_causes_are_worked_out_once() {
        // every problem causes every later one: 2^24 paths lead to the last, each problem is worked out once
        let mut u = Universe::new(1, "t".into(), "goal".into());
        let g = u.roots()[0];
        let ids: Vec<NodeId> = (0..25).map(|i| u.grow(g, Particle::Electron, format!("p{i}"), false).unwrap()).collect();
        for (i, &a) in ids.iter().enumerate() {
            u.get_mut(a).unwrap().energy = 0.01;
            for &b in &ids[i + 1..] {
                u.links.push(crate::model::Link { from: a, to: b, kind: LinkType::Causes, power: 1.0 });
            }
        }
        let w = u.weight(*ids.last().unwrap());
        assert!(w > 0.01 && w <= 1.0);
        assert!(odds(&u, g) < 1.0);
    }

    #[test]
    fn problems_in_a_ring_pass_on_their_own_chance() {
        let mut u = Universe::new(1, "t".into(), "goal".into());
        let g = u.roots()[0];
        let problem = |u: &mut Universe, e: f32| {
            let id = u.grow(g, Particle::Electron, "p".into(), false).unwrap();
            u.get_mut(id).unwrap().energy = e;
            id
        };
        let (a, b, c, d) = (problem(&mut u, 0.5), problem(&mut u, 0.4), problem(&mut u, 0.2), problem(&mut u, 0.1));
        let causes = |u: &mut Universe, from, to| u.links.push(crate::model::Link { from, to, kind: LinkType::Causes, power: 1.0 });
        // a and b cause each other; c causes a from outside the ring; a causes d further on
        causes(&mut u, a, b);
        causes(&mut u, b, a);
        causes(&mut u, c, a);
        causes(&mut u, a, d);
        let near = |x: f32, y: f32| (x - y).abs() < 1e-6;
        assert!(near(u.weight(b), 0.4 + 0.3 * 0.5), "inside the ring: the own chance of the cause");
        assert!(near(u.weight(a), 0.5 + 0.3 * 0.4 + 0.3 * 0.2), "from outside: the weight of the cause");
        assert!(near(u.weight(d), 0.1 + 0.3 * u.weight(a)), "out of the ring: the weight of the cause");
        // thirty problems each causing all the others: worked out at once
        let many: Vec<NodeId> = (0..30).map(|_| problem(&mut u, 0.01)).collect();
        for &x in &many {
            for &y in &many {
                if x != y {
                    causes(&mut u, x, y);
                }
            }
        }
        assert!(near(u.weight(many[0]), 0.01 + 29.0 * 0.3 * 0.01));
        assert!(odds(&u, g) > 0.0);
    }

    #[test]
    fn a_next_nucleus_with_no_data_does_not_count_as_100() {
        let mut u = Universe::new(1, "t".into(), "first".into());
        let g = u.roots()[0];
        let e = u.grow(g, Particle::Electron, "risk".into(), false).unwrap();
        u.get_mut(e).unwrap().energy = 0.75;
        let before = u.reach(g);
        let fail = u.outcomes(g).into_iter().find(|o| u.get(*o).unwrap().branch == Some(Branch::Fail)).unwrap();
        let next = u.add_nucleus("new goal".into(), Some(fail));
        u.grow(next, Particle::Proton, "act".into(), false).unwrap();
        assert!((u.reach(g) - before).abs() < 1e-6, "a nucleus with no problems leaves the forecast as it was");
        let hard = u.grow(next, Particle::Electron, "hard".into(), false).unwrap();
        u.get_mut(hard).unwrap().energy = 0.5;
        assert!((u.reach(g) - (0.25 + 0.75 * 0.5)).abs() < 1e-6, "with a problem it counts");
    }

    #[test]
    fn a_plan_with_no_problems_says_nothing_yet() {
        let mut u = Universe::new(1, "t".into(), "goal".into());
        let g = u.roots()[0];
        assert!(unknown(&u, g), "100% with nothing said against it means nothing");
        let fix = u.grow(g, Particle::Proton, "act".into(), false).unwrap();
        assert!(unknown(&u, g), "solutions alone do not tell the odds");
        let e = u.grow(g, Particle::Electron, "risk".into(), false).unwrap();
        assert!(!unknown(&u, g));
        u.remove(e);
        u.get_mut(g).unwrap().achieved = true;
        assert!(!unknown(&u, g), "marked achieved: known");
        u.get_mut(g).unwrap().achieved = false;
        u.set_sphere(g, SphereKind::Check, None).unwrap();
        assert!(!unknown(&u, g), "a check starts from an honest 50%");
        assert!(!unknown(&u, fix), "not a nucleus");
    }

    #[test]
    fn secrets_of_notes_do_not_go_to_the_ai() {
        use crate::model::hide_secrets;
        assert_eq!(hide_secrets("host: example.com\nPassword: hunter2\nAPI_KEY=sk-1\nпароль от почты: 123"),
            "host: example.com\nPassword: ***\nAPI_KEY= ***\nпароль от почты: ***");
        assert_eq!(hide_secrets("пароль:"), "пароль:", "nothing to hide");
        assert_eq!(hide_secrets("Купить билеты: срочно"), "Купить билеты: срочно");
        let mut u = Universe::new(1, "t".into(), "goal".into());
        let g = u.roots()[0];
        let note = u.grow(g, Particle::Neutron, "token: abc123".into(), false).unwrap();
        u.get_mut(note).unwrap().body = "login: me\nsecret = xyz".into();
        let text = u.describe(g);
        assert!(!text.contains("abc123") && !text.contains("xyz") && text.contains("login: me"), "{text}");
    }

    #[test]
    fn links_act_at_once() {
        let mut w = World::demo();
        let u = &mut w.universes[1];
        let g = u.roots()[0];
        let p = u.nodes.iter().find(|n| n.particle == Particle::Proton).unwrap().id;
        let e = u.nodes.iter().find(|n| n.particle == Particle::Electron).unwrap().id;
        u.get_mut(p).unwrap().status = Some(Status::Done);
        u.links.retain(|l| !(l.from == p && l.to == e));
        let alone = odds(u, g);
        assert_eq!(u.weight(e), u.get(e).unwrap().energy, "nothing aims at the problem");
        u.connect(p, e).unwrap();
        assert!(u.weight(e) < u.get(e).unwrap().energy, "the action drains the problem right away");
        assert!(odds(u, g) > alone);
        u.unlink(p, e).unwrap();
        assert_eq!(odds(u, g), alone, "unlinking gives the weight back");
    }

    #[test]
    fn weakening_a_cause_eases_the_problem_it_causes() {
        let mut w = World::demo();
        let u = &mut w.universes[0];
        let g = u.roots()[0];
        let e = u.nodes.iter().find(|n| n.particle == Particle::Electron && n.orbit == Some(g)).unwrap().id;
        let cause = u.grow(e, Particle::Electron, "root".into(), false).unwrap();
        let before = u.weight(e);
        let odds_before = odds(u, g);
        let fix = u.grow(cause, Particle::Proton, "fix the root".into(), false).unwrap();
        u.get_mut(fix).unwrap().status = Some(Status::Done);
        assert!(u.weight(cause) < u.get(cause).unwrap().energy, "the solution weakens the cause");
        assert!(u.weight(e) < before, "and through it the problem the cause leads to");
        assert!(odds(u, g) > odds_before);
        // a looped chain of causes still has a weight
        u.connect(e, cause).unwrap();
        assert!(u.weight(e).is_finite() && u.weight(cause).is_finite());
    }

    #[test]
    fn solution_leading_to_a_solution_weakens_its_problem() {
        let mut w = World::demo();
        let u = &mut w.universes[0];
        let g = u.roots()[0];
        let e = u.nodes.iter().find(|n| n.particle == Particle::Electron && n.orbit == Some(g)).unwrap().id;
        let b = u.grow(e, Particle::Proton, "aimed".into(), false).unwrap();
        // a chain of two: a → a2 → b → problem
        let a2 = u.grow(b, Particle::Proton, "first".into(), false).unwrap();
        let a = u.grow(a2, Particle::Proton, "very first".into(), false).unwrap();
        let chained = u.weight(e);
        let odds_chained = odds(u, g);
        // the same, each aimed at the problem on its own
        u.unlink(a2, b).unwrap();
        u.unlink(a, a2).unwrap();
        u.connect(a2, e).unwrap();
        u.connect(a, e).unwrap();
        assert_eq!(u.weight(e), chained);
        assert_eq!(odds(u, g), odds_chained);
        // aimed and chained at once: counted once
        u.connect(a, a2).unwrap();
        assert_eq!(u.weight(e), chained);
    }

    #[test]
    fn minus_left_plus_right() {
        let mut w = World::demo();
        let u = &mut w.universes[0];
        layout(u);
        let g = u.roots()[0];
        let gx = u.get(g).unwrap().x();
        for m in u.members(g) {
            match m.particle {
                Particle::Proton => assert!(m.x() > gx, "proton on the right"),
                Particle::Neutron => assert!(m.x() > orbit_rect(u, g).x1, "neutral information in its side sphere"),
                _ => assert!(m.x() < gx, "electrons on the left"),
            }
        }
        // the proton grown against a problem sits on its row
        let car = u.nodes.iter().find(|n| n.text == "Продать машину").unwrap();
        let money = u.get(car.parent.unwrap()).unwrap();
        assert_eq!(car.y(), money.y());
        // negative pole under the left side, positive under the right
        for o in u.outcomes(g) {
            let o = u.get(o).unwrap();
            assert_eq!(o.x() > gx, o.branch == Some(crate::model::Branch::Success));
        }
    }

    #[test]
    fn check_sphere_is_static_and_renames_poles() {
        let mut w = World::demo();
        let u = &mut w.universes[1];
        let g = u.roots()[0];
        u.set_sphere(g, SphereKind::Check, None).unwrap();
        let names: Vec<String> = u.outcomes(g).iter().map(|o| u.get(*o).unwrap().text.clone()).collect();
        assert_eq!(names, vec!["Правда".to_string(), "Фейк".to_string()]);
        let p = u.nodes.iter().find(|n| n.particle == Particle::Proton).unwrap().id;
        let before = odds(u, g);
        u.get_mut(p).unwrap().status = Some(Status::Done);
        assert_eq!(odds(u, g), before, "an argument weighs what it was given, status aside");
        assert!(plan(u).is_empty(), "arguments are not actions");
    }

    /// Demo map 2 with a nucleus nested in `element`; returns (root, element, nested nucleus).
    fn nest(u: &mut Universe, particle: Particle) -> (NodeId, NodeId, NodeId) {
        let g = u.roots()[0];
        let element = u.nodes.iter().find(|n| n.particle == particle).unwrap().id;
        let inner = u.add_nucleus("inner".into(), Some(element));
        (g, element, inner)
    }

    #[test]
    fn nested_nucleus_scales_a_solution() {
        let mut w = World::demo();
        let u = &mut w.universes[1];
        let p = u.nodes.iter().find(|n| n.particle == Particle::Proton).unwrap().id;
        u.get_mut(p).unwrap().status = Some(Status::Doing);
        let own = u.weight(p);
        let before = odds(u, u.roots()[0]);
        let (g, p, inner) = nest(u, Particle::Proton);
        assert_eq!(u.roots(), vec![g], "a nested nucleus is not a root");
        assert_eq!(u.host_of(inner), Some(p));
        // nothing known to stop the solution: it keeps its force
        assert_eq!(u.inner_share(p), Some(1.0));
        assert_eq!(odds(u, g), before);
        // a problem inside: the solution works only if that does not break it
        let trouble = u.grow(inner, Particle::Electron, "trouble".into(), false).unwrap();
        u.get_mut(trouble).unwrap().energy = 0.5;
        assert_eq!(u.inner_share(p), Some(0.5));
        assert!((u.weight(p) - own * 0.5).abs() < 1e-6);
        assert!(odds(u, g) < before, "a solution that may fail helps less");
        // dealing with it inside brings the solution back
        let step = u.grow(trouble, Particle::Proton, "step".into(), false).unwrap();
        u.get_mut(step).unwrap().status = Some(Status::Done);
        let share = u.inner_share(p).unwrap();
        assert!((share - odds(u, inner)).abs() < 1e-6 && share > 0.99);
    }

    #[test]
    fn nested_nucleus_scales_a_problem() {
        let mut w = World::demo();
        let u = &mut w.universes[1]; // knee 0.7, a todo proton aimed at it
        let (g, e, inner) = nest(u, Particle::Electron);
        let p = u.nodes.iter().find(|n| n.particle == Particle::Proton).unwrap().id;
        u.unlink(p, e).unwrap();
        assert_eq!(u.weight(e), 0.7, "a nested plan with no problems in it changes nothing yet");
        // what may stop dealing with the problem: it stays as far as that fails
        let obstacle = u.grow(inner, Particle::Electron, "obstacle".into(), false).unwrap();
        u.get_mut(obstacle).unwrap().energy = 0.4;
        assert!((u.weight(e) - 0.7 * 0.4).abs() < 1e-6);
        let before = odds(u, g);
        let step = u.grow(obstacle, Particle::Proton, "step".into(), false).unwrap();
        u.get_mut(step).unwrap().energy = 0.5;
        u.get_mut(step).unwrap().status = Some(Status::Done);
        assert!((u.weight(e) - 0.7 * 0.2).abs() < 1e-6);
        assert!(odds(u, g) > before, "dealing with the problem raises the odds of its nucleus");
        // a nested check asks "is this true?": the argument against counts as far as it is confirmed;
        // with no argument "for" the check starts at 50%, the obstacle (0.4, half taken away) leaves 80% of that
        u.set_sphere(inner, SphereKind::Check, None).unwrap();
        assert!((u.weight(e) - 0.7 * 0.5 * 0.8).abs() < 1e-6);
        // the set strength itself is never touched
        assert_eq!(u.get(e).unwrap().energy, 0.7);
    }

    #[test]
    fn nested_nucleus_goes_with_its_element() {
        let mut w = World::demo();
        let u = &mut w.universes[1];
        let (g, e, inner) = nest(u, Particle::Electron);
        let deep = u.grow(inner, Particle::Electron, "deep".into(), false).unwrap();
        let deeper = u.add_nucleus("deeper".into(), Some(deep));
        assert!(u.unlink(e, inner).is_err(), "the link to a nested nucleus is structural");
        assert_eq!(u.stage_of(inner), 0);
        // a nested nucleus can be removed on its own: the element gets its strength back
        assert!(u.remove(deeper));
        assert_eq!(u.inner_share(deep), None);
        assert!(u.get(deep).is_some());
        // removing the element removes everything nested in it
        let deeper = u.add_nucleus("deeper".into(), Some(deep));
        assert!(u.remove(e));
        for id in [e, inner, deep, deeper] {
            assert!(u.get(id).is_none(), "node {id} is gone");
        }
        assert!(u.nodes.iter().all(|n| n.particle != Particle::Outcome || n.orbit == Some(g)), "no orphan outcomes");
        assert!(u.links.iter().all(|l| l.kind != LinkType::Inner));
    }

    #[test]
    fn nested_nuclei_stand_beside_their_tree() {
        let mut w = World::demo();
        let u = &mut w.universes[0];
        let g = u.roots()[0];
        let money = u.nodes.iter().find(|n| n.text == "Нет денег на залог").unwrap().id;
        let car = u.nodes.iter().find(|n| n.text == "Продать машину").unwrap().id;
        let left = u.add_nucleus("left".into(), Some(money));
        let right = u.add_nucleus("right".into(), Some(car));
        u.grow(left, Particle::Electron, "e".into(), false).unwrap();
        let deep = u.grow(right, Particle::Proton, "p".into(), false).unwrap();
        let far = u.add_nucleus("far".into(), Some(deep));
        refresh(u);
        layout(u);
        assert!(u.nodes.iter().all(|n| n.x().is_finite() && n.y().is_finite()));
        // every stage of the main tree, its notes included, lies between the nested trees
        let main: Vec<NodeId> = stage_tree(u, g);
        let x0 = main.iter().map(|s| orbit_rect(u, *s).x0).fold(f32::INFINITY, f32::min);
        let x1 = u.nodes.iter().filter(|n| n.orbit.is_some_and(|o| main.contains(&o))).map(|n| n.x() + n.radius()).fold(f32::NEG_INFINITY, f32::max);
        assert!(orbit_rect(u, left).x1 < x0, "the nucleus of a problem stands to the left");
        assert!(orbit_rect(u, right).x0 > x1, "the nucleus of a solution stands to the right");
        assert!(orbit_rect(u, far).x0 > orbit_rect(u, right).x1, "deeper nesting goes further out");
        // each nested nucleus is level with its element
        for (element, nucleus) in [(money, left), (car, right), (deep, far)] {
            assert_eq!(u.get(nucleus).unwrap().y(), u.get(element).unwrap().y());
        }
        // the root stays the first nucleus: the forecast still starts from it
        assert_eq!(health(u), Some(u.reach(g) * 2.0 - 1.0));
    }

    #[test]
    fn looped_nesting_does_not_hang() {
        // hand-edited file: nucleus 1 is nested in its own element
        let bad = r#"{"version":5,"universes":[{"id":1,"title":"t","next_id":4,"nodes":[
            {"id":1,"particle":"goal","text":"G"},
            {"id":2,"particle":"electron","text":"e","energy":1.0,"orbit":1,"parent":1},
            {"id":3,"particle":"outcome","branch":"success","text":"ok","orbit":1,"parent":1},
            {"id":4,"particle":"outcome","branch":"fail","text":"no","orbit":1,"parent":1}],
          "links":[{"from":1,"to":2,"type":"orbit"},{"from":2,"to":1,"type":"inner"}]}]}"#;
        let mut w: World = serde_json::from_str(bad).unwrap();
        w.migrate();
        let u = &mut w.universes[0];
        refresh(u);
        layout(u);
        assert!(odds(u, 1).is_finite());
        assert!(u.nodes.iter().all(|n| n.x().is_finite() && n.y().is_finite()));
    }

    #[test]
    fn dragged_particle_follows_its_nucleus() {
        let mut w = World::demo();
        let u = &mut w.universes[0];
        layout(u);
        let g = u.roots()[0];
        let car = u.nodes.iter().find(|n| n.text == "Продать машину").unwrap().id;
        let gp = u.get(g).unwrap().pos;
        u.place(car, Some([gp[0] + 500.0, gp[1] + 900.0])).unwrap();
        layout(u);
        let gp = u.get(g).unwrap().pos;
        let p = u.get(car).unwrap().pos;
        assert_eq!([p[0] - gp[0], p[1] - gp[1]], [500.0, 900.0]);
        // the outcomes move below the dragged particle
        for o in u.outcomes(g) {
            assert!(u.get(o).unwrap().y() > p[1]);
        }
        u.place(car, None).unwrap();
        layout(u);
        assert!(u.get(car).unwrap().offset.is_none());
    }

    #[test]
    fn elements_do_not_overlap() {
        let mut w = World::demo();
        let u = &mut w.universes[0];
        layout(u);
        let car = u.nodes.iter().find(|n| n.text == "Продать машину").unwrap().id;
        let others: Vec<NodeId> =
            u.nodes.iter().filter(|n| n.id != car && n.particle == Particle::Proton).map(|n| n.id).collect();
        // dropped right on another element: pushed off it
        let target = u.get(others[0]).unwrap().pos;
        let p = free_spot(u, car, target);
        u.place(car, Some(p)).unwrap();
        layout(u);
        // a dragged element on the spot of a laid-out one: the laid-out one makes way
        let auto = others[1];
        let spot = u.get(auto).unwrap().pos;
        u.place(car, Some(spot)).unwrap();
        layout(u);
        for a in &u.nodes {
            for b in &u.nodes {
                if a.id < b.id {
                    let d = (a.x() - b.x()).hypot(a.y() - b.y());
                    assert!(d >= a.radius() + b.radius() - 1.0, "{} and {} overlap", a.text, b.text);
                }
            }
        }
    }

    #[test]
    fn plan_puts_the_biggest_gain_first() {
        let mut w = World::demo();
        let u = &mut w.universes[0];
        layout(u);
        let p = plan(u);
        assert!(!p.is_empty());
        for w in p.windows(2) {
            assert!(w[0].1 >= w[1].1 - 0.001, "{w:?}");
        }
        // the gain is what doing the action really adds to the odds of its nucleus;
        // a solution aimed at no problem adds nothing
        for &(id, gain) in &p {
            assert_eq!(gain > 0.0, u.aimed(id), "{}", u.get(id).unwrap().text);
            let g = u.get(id).unwrap().orbit.unwrap();
            let before = odds(u, g);
            let mut after = u.clone();
            after.get_mut(id).unwrap().status = Some(Status::Done);
            assert!((odds(&after, g) - before - gain).abs() < 1e-5);
        }
    }

    #[test]
    fn late_solutions_lead_the_plan_but_keep_their_force() {
        let mut u = Universe::new(1, "t".into(), "цель".into());
        let g = u.roots()[0];
        let e = u.grow(g, Particle::Electron, "проблема".into(), false).unwrap();
        let a = u.grow(e, Particle::Proton, "а".into(), false).unwrap();
        let b = u.grow(e, Particle::Proton, "б".into(), false).unwrap();
        let c = u.grow(e, Particle::Proton, "в".into(), false).unwrap();
        u.get_mut(a).unwrap().energy = 1.0;
        u.get_mut(b).unwrap().energy = 0.5;
        u.get_mut(c).unwrap().energy = 0.2;
        layout(&mut u);
        let ids = |u: &Universe| plan(u).into_iter().map(|(id, _)| id).collect::<Vec<_>>();
        assert_eq!(ids(&u), vec![a, b, c], "no terms: by gain");
        let open = odds(&u, g);
        let now = crate::model::now();
        u.get_mut(b).unwrap().deadline = Some(now + 3.0 * 86400.0);
        u.get_mut(c).unwrap().deadline = Some(now - 1.0);
        assert!(u.late(c) && !u.late(b) && !u.late(a));
        assert_eq!(odds(&u, g), open, "a late solution keeps its force");
        assert_eq!(ids(&u), vec![c, b, a], "late, then due soon, then the rest");
        u.get_mut(b).unwrap().deadline = Some(now + 30.0 * 86400.0);
        assert_eq!(ids(&u), vec![c, a, b], "a far term does not move a solution up");
        u.get_mut(c).unwrap().status = Some(Status::Done);
        assert!(!u.late(c), "done is never late");
        u.get_mut(g).unwrap().kind = SphereKind::Check;
        u.get_mut(c).unwrap().status = Some(Status::Todo);
        assert!(!u.late(c), "a check has no terms");
    }

    #[test]
    fn plan_keeps_map_order_for_equal_gains() {
        let mut u = Universe::new(1, "t".into(), "цель".into());
        let g = u.roots()[0];
        let e = u.grow(g, Particle::Electron, "проблема".into(), false).unwrap();
        let a = u.grow(e, Particle::Proton, "а".into(), false).unwrap();
        let b = u.grow(e, Particle::Proton, "б".into(), false).unwrap();
        layout(&mut u);
        let ids = |u: &Universe| plan(u).into_iter().map(|(id, _)| id).collect::<Vec<_>>();
        let (top, low) = if u.get(a).unwrap().y() <= u.get(b).unwrap().y() { (a, b) } else { (b, a) };
        assert_eq!(ids(&u), vec![top, low], "equal gains: top to bottom");
        u.get_mut(top).unwrap().energy = 0.5;
        assert_eq!(ids(&u), vec![low, top], "the stronger action goes first");
    }

    #[test]
    fn unlink_frees_the_particle() {
        let mut w = World::demo();
        let u = &mut w.universes[0];
        let car = u.nodes.iter().find(|n| n.text == "Продать машину").unwrap().clone();
        let money = car.parent.unwrap();
        u.unlink(car.id, money).unwrap();
        assert!(!u.links.iter().any(|l| l.from == car.id && l.to == money));
        assert_eq!(u.get(car.id).unwrap().parent, car.orbit, "back under the nucleus");
        layout(u);
        let g = u.roots()[0];
        assert!(u.unlink(g, money).is_err(), "orbit links stay");
    }

    #[test]
    fn neutrons_are_neutral() {
        let v2 = r#"{"version":2,"universes":[{"id":1,"title":"t","next_id":4,"nodes":[
            {"id":1,"particle":"goal","text":"G"},
            {"id":2,"particle":"electron","text":"e","energy":1.0,"growth_per_day":0.1,"orbit":1,"parent":1},
            {"id":3,"particle":"neutron","text":"n","energy":0.5,"orbit":1,"parent":2},
            {"id":4,"particle":"outcome","branch":"success","text":"ok","orbit":1,"parent":1}],
          "links":[{"from":1,"to":2,"type":"orbit"},{"from":3,"to":2,"type":"absorbs"}]}]}"#;
        let mut w: World = serde_json::from_str(v2).unwrap();
        w.migrate();
        let u = &mut w.universes[0];
        assert!(!u.links.iter().any(|l| l.kind == LinkType::Absorbs));
        assert_eq!(u.get(3).unwrap().parent, Some(1));
        assert_eq!(u.weight(2), u.get(2).unwrap().energy, "the neutron does not hold the problem");
        assert!(u.connect(3, 2).is_err(), "no links from neutrons");
    }

    #[test]
    fn description_is_optional_and_searchable() {
        let old = r#"{"version":5,"universes":[{"id":1,"title":"t","next_id":2,"nodes":[
            {"id":1,"particle":"goal","text":"G"},
            {"id":2,"particle":"neutron","text":"n","orbit":1,"parent":1}],
          "links":[{"from":1,"to":2,"type":"orbit"}]}]}"#;
        let mut w: World = serde_json::from_str(old).unwrap();
        w.migrate();
        let u = &mut w.universes[0];
        assert_eq!(u.get(2).unwrap().body, "", "old data has no description");
        let json = serde_json::to_string(u.get(2).unwrap()).unwrap();
        assert!(!json.contains("\"body\""), "an empty description is not written");

        u.get_mut(2).unwrap().body = "## Детали\n- **важно**: срок".into();
        assert!(u.get(2).unwrap().search_text().contains("срок"));
        assert!(u.describe(2).contains("| - **важно**: срок"), "the AI sees the description");
        let back: Node = serde_json::from_str(&serde_json::to_string(u.get(2).unwrap()).unwrap()).unwrap();
        assert_eq!(back.body, "## Детали\n- **важно**: срок");
    }

    #[test]
    fn avatar_is_optional() {
        let old = r#"{"version":5,"universes":[{"id":1,"title":"t","next_id":3,"nodes":[
            {"id":1,"particle":"goal","text":"G"},
            {"id":2,"particle":"proton","text":"p","orbit":1,"parent":1},
            {"id":3,"particle":"outcome","branch":"success","text":"ok","orbit":1,"parent":1}],
          "links":[{"from":1,"to":2,"type":"orbit"}]}]}"#;
        let mut w: World = serde_json::from_str(old).unwrap();
        w.migrate();
        let u = &mut w.universes[0];
        assert_eq!(u.get(1).unwrap().avatar, None, "old data has no avatar");
        assert!(!serde_json::to_string(u.get(1).unwrap()).unwrap().contains("avatar"), "no avatar is not written");
        assert!(u.get(1).unwrap().can_have_avatar() && u.get(2).unwrap().can_have_avatar());
        assert!(!u.get(3).unwrap().can_have_avatar(), "outcomes have no avatar");

        u.get_mut(2).unwrap().avatar = Some("1-face.png".into());
        let back: Node = serde_json::from_str(&serde_json::to_string(u.get(2).unwrap()).unwrap()).unwrap();
        assert_eq!(back.avatar.as_deref(), Some("1-face.png"));
    }

    #[test]
    fn cover_is_optional() {
        let old = r#"{"version":6,"universes":[{"id":1,"title":"t","next_id":1,"nodes":[
            {"id":1,"particle":"goal","text":"G"}],"links":[]}]}"#;
        let mut w: World = serde_json::from_str(old).unwrap();
        w.migrate();
        let u = &mut w.universes[0];
        assert_eq!(u.cover, None, "old data has no cover");
        assert!(!serde_json::to_string(u).unwrap().contains("cover"), "no cover is not written");

        u.cover = Some("1-sea.jpg".into());
        let back: Universe = serde_json::from_str(&serde_json::to_string(u).unwrap()).unwrap();
        assert_eq!(back.cover.as_deref(), Some("1-sea.jpg"));
    }

    #[test]
    fn outcomes_get_new_default_names() {
        let v4 = r#"{"version":4,"universes":[{"id":1,"title":"t","next_id":12,"nodes":[
            {"id":1,"particle":"goal","text":"plan"},
            {"id":2,"particle":"outcome","branch":"success","text":"Воплощение","orbit":1,"parent":1},
            {"id":3,"particle":"outcome","branch":"fail","text":"Если не получится","orbit":1,"parent":1},
            {"id":4,"particle":"goal","text":"own text"},
            {"id":5,"particle":"outcome","branch":"success","text":"Переехал","orbit":4,"parent":4},
            {"id":6,"particle":"outcome","branch":"fail","text":"Воплощение","orbit":4,"parent":4},
            {"id":7,"particle":"goal","text":"check","kind":"check"},
            {"id":8,"particle":"outcome","branch":"success","text":"Правда","orbit":7,"parent":7},
            {"id":9,"particle":"goal","text":"custom","kind":"custom",
             "names":{"plus":"a","minus":"b","neutral":"c","positive":"Воплощение","negative":"Урок"}},
            {"id":10,"particle":"outcome","branch":"success","text":"Воплощение","orbit":9,"parent":9},
            {"id":11,"particle":"outcome","branch":"fail","text":"Урок","orbit":9,"parent":9}],
          "links":[]}]}"#;
        let mut w: World = serde_json::from_str(v4).unwrap();
        w.migrate();
        assert_eq!(w.version, FORMAT_VERSION);
        let u = &w.universes[0];
        let text = |id| u.get(id).unwrap().text.as_str();
        assert_eq!(text(2), "Итог +");
        assert_eq!(text(3), "Итог −");
        assert_eq!(text(5), "Переехал", "a name typed by the user stays");
        assert_eq!(text(6), "Воплощение", "an old success name on a fail outcome is the user's own");
        assert_eq!(text(8), "Правда");
        assert_eq!((text(10), text(11)), ("Воплощение", "Урок"), "custom spheres keep their own names");
    }

    #[test]
    fn dragged_nucleus_moves_alone() {
        let mut w = World::demo();
        let u = &mut w.universes[0];
        layout(u);
        let g = u.roots()[0];
        let before: Vec<(NodeId, [f32; 2])> = u.nodes.iter().map(|n| (n.id, n.pos)).collect();
        let gp = u.get(g).unwrap().pos;
        place_shifted(u, g, Some([gp[0] + 300.0, gp[1] - 100.0])).unwrap();
        layout(u);
        for (id, p) in before {
            let q = u.get(id).unwrap().pos;
            if id == g {
                assert_eq!(q, [gp[0] + 300.0, gp[1] - 100.0]);
            } else {
                assert_eq!(q, p, "node {id} stays in place");
            }
        }
        place_shifted(u, g, None).unwrap();
        layout(u);
        assert_eq!(u.get(g).unwrap().pos, gp);
    }

    #[test]
    fn dragged_outcome_moves_alone() {
        let mut w = World::demo();
        let u = &mut w.universes[0];
        layout(u);
        let o = u.outcomes(u.roots()[0])[0];
        let before: Vec<(NodeId, [f32; 2])> = u.nodes.iter().map(|n| (n.id, n.pos)).collect();
        let op = u.get(o).unwrap().pos;
        let to = [op[0] + 120.0, op[1] + 40.0];
        place_shifted(u, o, Some(to)).unwrap();
        layout(u);
        for (id, p) in before {
            let q = u.get(id).unwrap().pos;
            assert_eq!(q, if id == o { to } else { p }, "node {id}");
        }
        place_shifted(u, o, None).unwrap();
        layout(u);
        assert_eq!(u.get(o).unwrap().pos, op);
    }

    #[test]
    fn outcome_ends_with_a_console() {
        let mut w = World::demo();
        let u = &mut w.universes[0];
        let g = u.roots()[0];
        let o = *u.outcomes(g).iter().find(|o| u.next_of(**o).is_none()).expect("an outcome without a next nucleus");
        let odds = u.odds(g);
        let c = u.grow(o, Particle::Console, "deploy".into(), false).unwrap();
        let p = u.grow(o, Particle::Pult, String::new(), false).unwrap();
        assert_eq!(u.ends(o), vec![c, p]);
        assert_eq!(u.end_of(c), Some(o));
        assert!(u.get(o).unwrap().is_final, "the road ends here");
        assert_eq!(u.get(c).unwrap().orbit, None, "not in the side sphere");
        assert!(u.members(g).all(|m| m.id != c && m.id != p));
        assert_eq!(u.nucleus_of(c), Some(g));
        assert_eq!(u.odds(g), odds, "neutral");
        assert!(u.unlink(o, c).is_err(), "structural");

        // under the outcome, one below the other; a drag is kept relative to that place
        layout(u);
        let (op, cp, pp) = (u.get(o).unwrap().pos, u.get(c).unwrap().pos, u.get(p).unwrap().pos);
        assert_eq!(cp[0], op[0]);
        assert!(op[1] < cp[1] && cp[1] < pp[1]);
        place_neutron(u, c, Some([cp[0] + 300.0, cp[1]])).unwrap();
        layout(u);
        assert_eq!(u.get(c).unwrap().pos, [cp[0] + 300.0, cp[1]]);
        place_neutron(u, c, None).unwrap();
        layout(u);
        assert_eq!(u.get(c).unwrap().pos, cp);

        // saved and loaded back as "ends"
        let back: World = serde_json::from_str(&serde_json::to_string(&w).unwrap()).unwrap();
        assert!(back.universes[0].links.iter().any(|l| l.from == o && l.to == c && l.kind == LinkType::Ends));

        // the whole stage goes with its nucleus, devices included
        let u = &mut w.universes[0];
        let host = u.nodes.iter().find(|n| n.particle == Particle::Proton && n.orbit == Some(g)).unwrap().id;
        let inner = u.add_nucleus("inner".into(), Some(host));
        let io = u.outcomes(inner)[0];
        let d = u.grow(io, Particle::Pult, String::new(), false).unwrap();
        assert!(u.remove(inner));
        assert!(u.get(d).is_none());
    }

    #[test]
    fn outcome_with_next_nucleus_takes_no_device() {
        let mut w = World::demo();
        let u = &mut w.universes[0];
        let g = u.roots()[0];
        let o = u.outcomes(g)[0];
        if u.next_of(o).is_none() {
            u.add_nucleus("next".into(), Some(o));
        }
        assert!(u.grow(o, Particle::Console, String::new(), false).is_none());
    }

    #[test]
    fn info_sphere_drags_with_its_neutrons() {
        let mut w = World::demo();
        let u = &mut w.universes[0];
        layout(u);
        let g = u.roots()[0];
        let ns: Vec<NodeId> = u.members(g).filter(|m| m.particle == Particle::Neutron).map(|m| m.id).collect();
        assert!(!ns.is_empty(), "the demo has neutral information");
        // one neutron pinned inside the side sphere
        let p0 = u.get(ns[0]).unwrap().pos;
        place_neutron(u, ns[0], Some([p0[0] + 20.0, p0[1] + 10.0])).unwrap();
        layout(u);
        let before: Vec<(NodeId, [f32; 2])> = u.nodes.iter().map(|n| (n.id, n.pos)).collect();
        place_info(u, g, Some([200.0, -50.0])).unwrap();
        for (id, p) in before {
            let q = u.get(id).unwrap().pos;
            if ns.contains(&id) {
                assert_eq!(q, [p[0] + 200.0, p[1] - 50.0], "neutron {id} travels with its sphere");
            } else {
                assert_eq!(q, p, "node {id} stays in place");
            }
        }
    }

    #[test]
    fn pinned_element_does_not_push_rows_and_reset_brings_all_back() {
        let mut w = World::demo();
        let u = &mut w.universes[0];
        let g = u.roots()[0];
        layout(u);
        let members: Vec<NodeId> = u
            .members(g)
            .filter(|m| matches!(m.particle, Particle::Electron | Particle::Proton))
            .map(|m| m.id)
            .collect();
        assert!(members.len() >= 3);
        let home: Vec<[f32; 2]> = members.iter().map(|&id| u.get(id).unwrap().pos).collect();
        // the first element pinned far aside, then right onto the second one's place: the others stay put
        u.place(members[0], Some([home[0][0] - 3000.0, home[0][1]])).unwrap();
        layout(u);
        let aside: Vec<[f32; 2]> = members.iter().map(|&id| u.get(id).unwrap().pos).collect();
        u.place(members[0], Some(aside[1])).unwrap();
        layout(u);
        // only the covered element steps aside (see `layout`), the rows below do not move
        for (i, &id) in members.iter().enumerate().skip(2) {
            assert_eq!(u.get(id).unwrap().pos, aside[i], "rows are not pushed down by a pinned element");
        }
        // everything moved by hand goes back
        place_stage(u, g, Some([200.0, 100.0])).unwrap();
        place_info(u, g, Some([50.0, 0.0])).unwrap();
        place_shifted(u, g, Some([0.0, 0.0])).unwrap();
        u.place(members[0], Some([0.0, 900.0])).unwrap();
        reset_layout(u);
        let n = u.get(g).unwrap();
        assert!(n.offset.is_none() && n.stage_offset.is_none() && n.info_offset.is_none());
        assert!(u.nodes.iter().all(|n| n.offset.is_none()));
        for (i, &id) in members.iter().enumerate() {
            assert_eq!(u.get(id).unwrap().pos, home[i]);
        }
    }

    #[test]
    fn drops_keep_the_sphere_off_its_nucleus() {
        let mut w = World::demo();
        let u = &mut w.universes[0];
        let g = u.roots()[0];
        layout(u);
        let m = u.members(g).find(|m| m.particle == Particle::Electron).unwrap().id;
        let top_before = orbit_rect(u, g).y0;
        // an element dropped onto the nucleus stays in the first row's band: the frame does not climb
        let gp = u.get(g).unwrap().pos;
        let p = under_nucleus(u, m, gp);
        u.place(m, Some(p)).unwrap();
        layout(u);
        assert!(orbit_rect(u, g).y0 >= top_before - 0.5, "the sphere does not climb onto its nucleus");
        // the nucleus dropped into its own sphere goes up above it
        let o = orbit_rect(u, g);
        let q = above_sphere(u, g, [(o.x0 + o.x1) / 2.0, (o.y0 + o.y1) / 2.0]);
        assert!(q[1] + u.get(g).unwrap().radius() + ABOVE_SPHERE <= o.y0 + 0.5);
    }

    #[test]
    fn stores_have_their_own_sphere_below_the_notes() {
        let mut w = World::demo();
        let u = &mut w.universes[0];
        let g = u.roots()[0];
        let s = u.grow(g, Particle::Store, "Данные".into(), false).unwrap();
        layout(u);
        let notes: Vec<NodeId> = u.members(g).filter(|m| m.particle == Particle::Neutron).map(|m| m.id).collect();
        let lowest = notes.iter().map(|&id| u.get(id).unwrap().y() + u.get(id).unwrap().radius()).fold(f32::MIN, f32::max);
        let st = u.get(s).unwrap();
        assert!(st.y() - st.radius() >= lowest + DATA_GAP - 1.0, "the sphere of data stands below the notes");
        assert!(st.x() > orbit_rect(u, g).x1, "to the right of the main field");
        // the notes move away, the stores stay; the stores move alone
        let before = u.get(s).unwrap().pos;
        place_info(u, g, Some([300.0, 0.0])).unwrap();
        assert_eq!(u.get(s).unwrap().pos, before);
        let note = u.get(notes[0]).unwrap().pos;
        place_data(u, g, Some([40.0, 60.0])).unwrap();
        assert_eq!(u.get(s).unwrap().pos, [before[0] + 40.0, before[1] + 60.0]);
        assert_eq!(u.get(notes[0]).unwrap().pos, note);
        // a store dragged inside its sphere is pinned relative to it
        place_neutron(u, s, Some([before[0] + 50.0, before[1] + 70.0])).unwrap();
        place_data(u, g, None).unwrap();
        assert_eq!(u.get(s).unwrap().pos, [before[0] + 10.0, before[1] + 10.0]);
    }

    #[test]
    fn links_have_their_own_sphere_below_the_stores() {
        let mut w = World::demo();
        let other = w.add_universe("Другая".into(), "Цель".into());
        let (oid, og) = (w.universes[other].id, w.universes[other].roots()[0]);
        let far = w.universes[other].grow(og, Particle::Store, "Чужое".into(), false).unwrap();
        let u = &mut w.universes[0];
        let g = u.roots()[0];
        let s = u.grow(g, Particle::Store, "Своё".into(), false).unwrap();
        let src = crate::model::NodeRef { universe: oid, node: far };
        let r = u.add_ref(g, src, Particle::Store).unwrap();
        assert_eq!(u.add_ref(g, src, Particle::Store).unwrap(), r, "the same original is taken once");
        assert!(u.add_ref(g, crate::model::NodeRef { universe: u.id, node: s }, Particle::Store).is_err(), "not from its own nucleus");
        assert!(u.add_ref(g, src, Particle::Proton).is_err(), "only notes, consoles and stores");
        layout(u);
        let (own, link) = (u.get(s).unwrap(), u.get(r).unwrap());
        assert!(link.y() - link.radius() >= own.y() + own.radius() + DATA_GAP - 1.0, "links stand below the stores");
        assert!(link.x() > orbit_rect(u, g).x1, "to the right of the main field");
        assert!(u.describe(g).find("Чужое").is_none(), "a link brings nothing of its own to the AI");
        // the sphere of links moves alone
        let before = u.get(r).unwrap().pos;
        let store = u.get(s).unwrap().pos;
        place_linked(u, g, Some([30.0, 40.0])).unwrap();
        assert_eq!(u.get(r).unwrap().pos, [before[0] + 30.0, before[1] + 40.0]);
        assert_eq!(u.get(s).unwrap().pos, store);
        // a link survives a save and load; older data without it reads as an own node
        let json = serde_json::to_string(u.get(r).unwrap()).unwrap();
        assert!(json.contains(&format!("\"source\":{{\"universe\":{oid},\"node\":{far}}}")), "{json}");
        let back: crate::model::Node = serde_json::from_str(&json).unwrap();
        assert_eq!(back.source, Some(src));
        // removing the link leaves the original alone
        assert!(u.remove(r));
        assert!(w.universes[other].get(far).is_some());
    }

    #[test]
    fn sphere_drags_with_its_contents() {
        let mut w = World::demo();
        let u = &mut w.universes[0];
        layout(u);
        let g = u.roots()[0];
        // one element pinned by hand: it travels too
        let e = u.members(g).find(|m| matches!(m.particle, Particle::Electron | Particle::Proton)).map(|m| m.id).unwrap();
        let p0 = u.get(e).unwrap().pos;
        u.place(e, Some([p0[0] + 30.0, p0[1] + 15.0])).unwrap();
        layout(u);
        let moving: Vec<NodeId> = u.members(g).map(|m| m.id).collect();
        let outcomes = u.outcomes(g);
        assert!(!outcomes.is_empty(), "the demo nucleus has outcomes");
        let before: Vec<(NodeId, [f32; 2])> = u.nodes.iter().map(|n| (n.id, n.pos)).collect();
        let before_g = u.get(g).unwrap().pos;
        place_stage(u, g, Some([200.0, -50.0])).unwrap();
        let near = |a: [f32; 2], b: [f32; 2]| (a[0] - b[0]).abs() < 0.01 && (a[1] - b[1]).abs() < 0.01;
        for (id, p) in before {
            let q = u.get(id).unwrap().pos;
            if moving.contains(&id) {
                assert!(near(q, [p[0] + 200.0, p[1] - 50.0]), "node {id} travels with its sphere");
            } else if id == g || outcomes.contains(&id) {
                assert!(near(q, p), "nucleus / outcome {id} stays in place");
            }
        }
        // an element pinned in a moved sphere is pinned relative to the sphere, not to the nucleus
        let pe = u.get(e).unwrap().pos;
        u.place(e, Some([pe[0] + 10.0, pe[1]])).unwrap();
        layout(u);
        assert!(near(u.get(e).unwrap().pos, [pe[0] + 10.0, pe[1]]), "pinned where dropped");
        // back in place: the sphere and the elements pinned in it
        place_stage(u, g, None).unwrap();
        let fresh = targets(u)[&e];
        assert_eq!(u.get(e).unwrap().offset, None, "the element is unpinned");
        assert!(near(u.get(g).unwrap().pos, before_g), "the nucleus never moved");
        assert!(near(u.get(e).unwrap().pos, fresh), "the element is where the layout puts it");
    }

    #[test]
    fn migrates_v3_drops_neutron_pins() {
        let v3 = r#"{"version":3,"universes":[{"id":1,"title":"t","next_id":3,"nodes":[
            {"id":1,"particle":"goal","text":"G"},
            {"id":2,"particle":"neutron","text":"n","orbit":1,"parent":1,"offset":[10.0,200.0]},
            {"id":3,"particle":"electron","text":"e","energy":1.0,"orbit":1,"parent":1,"offset":[-300.0,150.0]}],
          "links":[{"from":1,"to":2,"type":"orbit"},{"from":1,"to":3,"type":"orbit"}]}]}"#;
        let mut w: World = serde_json::from_str(v3).unwrap();
        w.migrate();
        let u = &w.universes[0];
        assert_eq!(u.get(2).unwrap().offset, None, "the neutron goes into its side sphere");
        assert_eq!(u.get(3).unwrap().offset, Some([-300.0, 150.0]), "other pins stay");
    }

    #[test]
    fn migrates_v5_finds_videos() {
        let v5 = r#"{"version":5,"universes":[{"id":1,"title":"t","next_id":2,"nodes":[
            {"id":1,"particle":"goal","text":"G"},
            {"id":2,"particle":"neutron","text":"n","orbit":1,"parent":1,"attachments":[
                {"id":1,"kind":"other","name":"Клип.MP4","file":"1-a.mp4","size":10},
                {"id":2,"kind":"other","name":"old.mkv","file":"1-b.mkv","size":10},
                {"id":3,"kind":"other","name":"z.zip","file":"1-c.zip","size":10},
                {"id":4,"kind":"link","name":"talk.mov","url":"https://example.com/talk.mov"}]}],
          "links":[{"from":1,"to":2,"type":"orbit"}]}]}"#;
        let mut w: World = serde_json::from_str(v5).unwrap();
        w.migrate();
        let kinds: Vec<AttachKind> = w.universes[0].get(2).unwrap().attachments.iter().map(|a| a.kind).collect();
        assert_eq!(kinds, [AttachKind::Video, AttachKind::Other, AttachKind::Other, AttachKind::Link]);
        let back: World = serde_json::from_str(&serde_json::to_string(&w).unwrap()).unwrap();
        assert_eq!(back.universes[0].get(2).unwrap().attachments[0].kind, AttachKind::Video, "saved as \"video\"");
    }

    #[test]
    fn migrates_v6_problem_size_to_chance() {
        let v6 = r#"{"version":6,"universes":[{"id":1,"title":"t","next_id":4,"nodes":[
            {"id":1,"particle":"goal","text":"G"},
            {"id":2,"particle":"electron","text":"e","energy":0.6,"orbit":1,"parent":1},
            {"id":3,"particle":"electron","text":"big","energy":3.0,"orbit":1,"parent":1},
            {"id":4,"particle":"proton","text":"p","energy":0.4,"status":"todo","orbit":1,"parent":2}],
          "links":[{"from":1,"to":2,"type":"orbit"},{"from":1,"to":3,"type":"orbit"},{"from":1,"to":4,"type":"orbit"},
                   {"from":4,"to":2,"type":"weakens"}]}]}"#;
        let mut w: World = serde_json::from_str(v6).unwrap();
        w.migrate();
        let u = &w.universes[0];
        assert!((u.get(2).unwrap().energy - (1.0 - (-0.6f32).exp())).abs() < 1e-6, "0.6 → 45%");
        assert!((u.get(3).unwrap().energy - 0.950_212_9).abs() < 1e-5, "3 → 95%");
        assert_eq!(u.get(4).unwrap().energy, 0.4, "a solution keeps its number");
        let again = serde_json::to_string(&w).unwrap();
        let mut back: World = serde_json::from_str(&again).unwrap();
        back.migrate();
        assert_eq!(back.universes[0].get(3).unwrap().energy, u.get(3).unwrap().energy, "migrated once");
    }

    #[test]
    fn odds_are_the_chance_no_problem_breaks_the_goal() {
        let mut u = Universe::new(1, "t".into(), "цель".into());
        let g = u.roots()[0];
        assert_eq!(odds(&u, g), 1.0, "nothing stands in the way");
        let a = u.grow(g, Particle::Electron, "a".into(), false).unwrap();
        let b = u.grow(g, Particle::Electron, "b".into(), false).unwrap();
        u.get_mut(a).unwrap().energy = 0.3;
        u.get_mut(b).unwrap().energy = 0.5;
        assert!((odds(&u, g) - 0.7 * 0.5).abs() < 1e-6);
        // a solution not aimed at a problem does nothing
        let free = u.grow(g, Particle::Proton, "free".into(), false).unwrap();
        u.get_mut(free).unwrap().status = Some(Status::Done);
        assert!(!u.aimed(free));
        assert!((odds(&u, g) - 0.35).abs() < 1e-6);
        // aimed: takes away its share (× status) of what is left, each solution of what the others left
        u.connect(free, b).unwrap();
        u.get_mut(free).unwrap().energy = 0.5;
        assert!((u.weight(b) - 0.25).abs() < 1e-6);
        let half = u.grow(b, Particle::Proton, "half".into(), false).unwrap();
        u.get_mut(half).unwrap().energy = 0.5;
        u.get_mut(half).unwrap().status = Some(Status::Done);
        assert!((u.weight(b) - 0.125).abs() < 1e-6);
        assert!((odds(&u, g) - 0.7 * 0.875).abs() < 1e-6);
        // the solution counts once: nothing goes into the odds besides the problem it eases
        u.get_mut(a).unwrap().energy = 0.0;
        assert!((odds(&u, g) - 0.875).abs() < 1e-6);
        // a cause adds 30% of what is left of it, never over 100%
        let cause = u.grow(a, Particle::Electron, "cause".into(), false).unwrap();
        u.get_mut(cause).unwrap().energy = 1.0;
        assert!((u.weight(a) - 0.3).abs() < 1e-6);
        u.get_mut(a).unwrap().energy = 0.9;
        assert_eq!(u.weight(a), 1.0);
    }

    #[test]
    fn check_starts_at_even_and_arguments_move_it() {
        let mut u = Universe::new(1, "t".into(), "правда?".into());
        let g = u.roots()[0];
        u.set_sphere(g, SphereKind::Check, None).unwrap();
        assert_eq!(odds(&u, g), 0.5, "no arguments: can't tell");
        let pro = u.grow(g, Particle::Proton, "за".into(), false).unwrap();
        u.get_mut(pro).unwrap().energy = 0.8;
        assert!((odds(&u, g) - 0.9).abs() < 1e-6, "an argument for takes away its share of the doubt");
        let con = u.grow(g, Particle::Electron, "против".into(), false).unwrap();
        u.get_mut(con).unwrap().energy = 0.5;
        assert!((odds(&u, g) - 0.45).abs() < 1e-6, "an argument against takes its share of the rest");
        // aimed at the argument against, the argument for refutes it instead of confirming the nucleus
        u.connect(pro, con).unwrap();
        assert!((u.weight(con) - 0.1).abs() < 1e-6);
        assert!((odds(&u, g) - 0.5 * 0.9).abs() < 1e-6);
    }

    #[test]
    fn migrates_v1() {
        let v1 = r#"{"version":1,"universes":[{"id":1,"title":"t","next_id":5,"nodes":[
            {"id":1,"particle":"goal","text":"G"},
            {"id":2,"particle":"scenario","branch":"success","text":"ok"},
            {"id":3,"particle":"scenario","branch":"fail","text":"no"},
            {"id":4,"particle":"electron","text":"e","energy":1.0},
            {"id":5,"particle":"proton","text":"p","status":"todo"}],
          "links":[{"from":1,"to":2,"type":"if_success"},{"from":1,"to":3,"type":"if_fail"},
            {"from":4,"to":1,"type":"blocks"},{"from":5,"to":4,"type":"weakens"}]}]}"#;
        let mut w: World = serde_json::from_str(v1).unwrap();
        w.migrate();
        let u = &w.universes[0];
        assert_eq!(u.outcomes(1).len(), 2);
        assert_eq!(u.get(4).unwrap().orbit, Some(1));
        assert_eq!(u.get(5).unwrap().orbit, Some(1));
        assert_eq!(u.get(5).unwrap().parent, Some(4));
        assert!(u.links.iter().any(|l| l.from == 1 && l.to == 4 && l.kind == LinkType::Orbit));
        assert!(!u.links.iter().any(|l| matches!(l.kind, LinkType::Blocks | LinkType::IfSuccess)));
    }

    #[test]
    fn element_moves_into_another_sphere() {
        let mut u = Universe::new(1, "t".into(), "goal".into());
        let a = u.roots()[0];
        let win = u.outcomes(a)[0];
        let b = u.add_nucleus("next".into(), Some(win));
        let e = u.grow(a, Particle::Electron, "e".into(), false).unwrap();
        let p = u.grow(e, Particle::Proton, "p".into(), false).unwrap();
        let inner = u.add_nucleus("inner".into(), Some(e));
        let stay = u.grow(a, Particle::Electron, "stay".into(), false).unwrap();
        u.connect(e, stay).unwrap();

        // not into the nucleus nested in it, and only problems and solutions
        assert!(u.reorbit(e, inner).is_err());
        assert!(u.reorbit(a, b).is_err());

        u.reorbit(e, b).unwrap();
        assert_eq!(u.get(e).unwrap().orbit, Some(b));
        assert_eq!(u.get(e).unwrap().parent, Some(b));
        assert_eq!(u.get(p).unwrap().orbit, Some(b), "the solution grown from it moves along");
        assert_eq!(u.get(p).unwrap().parent, Some(e));
        assert_eq!(u.get(stay).unwrap().orbit, Some(a));
        assert_eq!(u.inner_of(e), Some(inner), "the nested nucleus stays in it");
        assert!(u.links.iter().any(|l| l.from == b && l.to == e && l.kind == LinkType::Orbit));
        assert!(!u.links.iter().any(|l| l.from == a && l.to == e));
        assert!(!u.links.iter().any(|l| l.from == e && l.to == stay), "the old vector is lost");
        assert!(u.links.iter().any(|l| l.from == p && l.to == e && l.kind == LinkType::Weakens));
        assert!(u.links.iter().any(|l| l.from == e && l.to == inner && l.kind == LinkType::Inner));
        assert!(u.connect(stay, e).is_err(), "no vectors between spheres");
        assert!(u.odds(b) < 1.0, "the problem now weighs on the other nucleus");
        refresh(&mut u);
        layout(&mut u);
    }
}

#[cfg(test)]
mod file_check {
    /// TELICA_FILE=path cargo test file_check -- --ignored
    #[test]
    #[ignore]
    fn loads_real_file() {
        let path = std::env::var("TELICA_FILE").unwrap();
        let mut w: crate::model::World = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
        w.migrate();
        for u in &mut w.universes {
            super::layout(u);
            for n in &u.nodes {
                assert!(n.x().is_finite() && n.y().is_finite());
                if n.in_orbit() {
                    assert!(n.orbit.is_some(), "node {} без орбиты", n.id);
                }
            }
            println!("{}: {} частиц, этапов {}", u.title, u.nodes.len(), u.nodes.iter().filter(|n| n.particle == crate::model::Particle::Goal).count());
        }
    }
}
