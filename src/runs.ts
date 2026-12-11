// What the control panels and consoles are doing, as the terminal reads it from the backend:
// runs still going and the recent lines of every panel / console on a map. No DOM here:
// the map (scene.ts), the side panel (device.ts) and the terminal (terminal.ts) all read it.
import type { RunInfo, Source, TermLine, TermView } from "./types";

/** lines kept per panel / console */
const PER_SOURCE = 300;

const key = (s: Source) => `${s.universe}:${s.node}`;
const bySource = new Map<string, TermLine[]>();
let running: RunInfo[] = [];
const listeners = new Set<() => void>();
const lineListeners = new Set<(lines: TermLine[]) => void>();

/** Called after new lines or a change in the running set. */
export function onRuns(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

/** Called with every batch of new lines, all of them (the per-source tail above is cut). */
export function onLines(f: (lines: TermLine[]) => void): () => void {
  lineListeners.add(f);
  return () => lineListeners.delete(f);
}

export function feed(v: TermView) {
  if (v.lines.length) lineListeners.forEach((f) => f(v.lines));
  for (const l of v.lines) {
    if (!l.source) continue;
    const k = key(l.source);
    let list = bySource.get(k);
    if (!list) bySource.set(k, (list = []));
    list.push(l);
    if (list.length > PER_SOURCE) list.splice(0, list.length - PER_SOURCE);
  }
  const changed = v.running.map((r) => r.id).join() !== running.map((r) => r.id).join();
  running = v.running;
  if (v.lines.length || changed) listeners.forEach((f) => f());
  return changed;
}

export function runningNow(): RunInfo[] {
  return running;
}

export function linesOf(universe: number, node: number): TermLine[] {
  return bySource.get(key({ universe, node })) ?? [];
}

/** Is a button of this panel (or, with button 0, a command of this console) running? */
export function isBusy(universe: number, node: number, button?: number): boolean {
  return running.some(
    (r) => r.source?.universe === universe && r.source.node === node && (button === undefined || r.button === button),
  );
}

export function runsOf(universe: number, node: number): RunInfo[] {
  return running.filter((r) => r.source?.universe === universe && r.source.node === node);
}
