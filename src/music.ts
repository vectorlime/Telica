// Background music: tracker modules from The Mod Archive, played with libopenmpt (chiptune3).
// Files are downloaded on first play into ~/.telica/music by the backend (`music_track`)
// and never shipped with the app: their license lets only modarchive.org distribute them.
import { ChiptuneJsPlayer } from "chiptune3";
import { invoke } from "@tauri-apps/api/core";
import { LIBRARIES } from "./licenses";
import { playUnfold } from "./float";
import * as i18n from "./i18n";

interface Track {
  id: number; // Mod Archive module id
  title: string;
  author?: string;
  license?: string; // as the module's page on modarchive.org states it
}

// Calm, dark atmospheric pieces in the mood of "ambient twist": original works only, no covers of
// film/game music. Authors and licenses as the module pages and the modules' own texts give them.
const MAD = "Mod Archive Distribution";
const CC = "CC BY-NC-ND";
const PLAYLIST: Track[] = [
  { id: 41855, title: "Dagger in the Dark", author: "Fermus", license: MAD },
  { id: 32722, title: "One of a kind", author: "Acumen", license: CC },
  { id: 32376, title: "ambient twist", author: "Otis / Dream4", license: MAD },
  { id: 36201, title: "The Dark Forest", license: MAD },
  { id: 157663, title: "Introspection", author: "Aureate", license: MAD },
  { id: 39320, title: "Buddha Dream", author: "xPlore / Plastic Surgery", license: MAD },
  { id: 32388, title: "After The End", author: "Ændré Karwath (AKA)", license: MAD },
  { id: 32668, title: "Abandon", author: "Oracle SouL", license: MAD },
  { id: 32729, title: "Lore (extended remix)", author: "Acumen", license: CC },
  { id: 32734, title: "Landmark of Lullabies", author: "Acumen", license: CC },
  { id: 32738, title: "Out of The Blue", author: "Acumen", license: CC },
  { id: 32944, title: "Adrift in the South Sea", author: "solo", license: MAD },
  { id: 33040, title: "Age of Legends", author: "Lizardking", license: MAD },
  { id: 33430, title: "Ambient Night", author: "St3vor", license: MAD },
  { id: 33432, title: "Ambrozia", author: "Jogeir Liljedahl & Scorpik Pulse", license: MAD },
  { id: 34073, title: "Ascent of the Cloud Eagle", author: "Necros", license: MAD },
  { id: 34143, title: "Crossing the astral plane", author: "Zanazac, ремикс hanhisuanto", license: MAD },
  { id: 34144, title: "As the Trees", author: "lesnik", license: MAD },
  { id: 34421, title: "Into the Caveworld", author: "Awesome", license: MAD },
  { id: 36139, title: "Before the Beginning", author: "Coral Beach / Skitsånger", license: MAD },
  { id: 36502, title: "Beyond the stars", author: "Area 51 (Dan Nyman)", license: MAD },
  { id: 36892, title: "Voyage to Eternity", author: "Big Jim / Valhalla", license: MAD },
  { id: 37012, title: "Norwegian Girl", author: "Carlos López-Páez Fernández", license: MAD },
  { id: 37685, title: "The Blue Valley", author: "Karsten Koch", license: MAD },
  { id: 38471, title: "Aurora Borealis", author: "Rapture", license: MAD },
  { id: 49307, title: "Black Sphere", author: "manga", license: MAD },
  { id: 49357, title: "Nali Chant", author: "Alexander Brandon", license: MAD },
  { id: 63706, title: "zenith", author: "Fajser / RAGE", license: MAD },
  { id: 63709, title: "zenith of sensuality", author: "smirk", license: MAD },
  { id: 65475, title: "Ragnarok", author: "woolters", license: MAD },
  { id: 68782, title: "Virtual Humanity", author: "nighthawk", license: MAD },
  { id: 74543, title: "Sleeping Alone", author: "Real & Manwe", license: MAD },
  { id: 156640, title: "Sleeping on Planck Time", author: "yozfitz", license: MAD },
  { id: 157295, title: "Atlantis", author: "Area 51 (Dan Nyman)", license: MAD },
  { id: 157625, title: "Longing", author: "BiG BeaR / Level D", license: MAD },
  { id: 158520, title: "track5", author: "Ylikulju", license: MAD },
  { id: 166424, title: "Shuttle Departure", author: "sphenx2", license: MAD },
  { id: 35387, title: "catch 22", author: "distance / lackluster", license: MAD },
  { id: 34726, title: "Time Travel", author: "Cactus", license: MAD },
  { id: 34668, title: "Child of Light", author: "Boomerang", license: MAD },
];

/** What happens when a track ends (and what "next" means). */
type Mode = "all" | "one" | "shuffle";
// flat line icons in the button's text colour, like the other controls
const svg = (body: string) =>
  `<svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" ` +
  `stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const LOOP = "<path d='M3 7V6a2 2 0 0 1 2-2h8M11 2l2 2-2 2M13 9v1a2 2 0 0 1-2 2H3M5 14l-2-2 2-2'/>";
const MODES: Record<Mode, { icon: string; title: string }> = {
  all: { icon: svg(LOOP), title: i18n.t("Режим: все по очереди") },
  one: {
    icon: svg(LOOP + "<path d='M7.2 7l1-.6v3.4' stroke-width='1.2'/>"),
    title: i18n.t("Режим: одна по кругу"),
  },
  shuffle: {
    icon: svg("<path d='M2 4h2.5l7 8H14M2 12h2.5l2-2.3M9.5 6.3l2-2.3H14M12 2l2 2-2 2M12 10l2 2-2 2'/>"),
    title: i18n.t("Режим: случайно"),
  },
};
const MODE_ORDER: Mode[] = ["all", "one", "shuffle"];

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
const pageUrl = (t: Track) => `https://modarchive.org/index.php?request=view_by_moduleid&query=${t.id}`;
const store = {
  get index() {
    return Math.min(Number(localStorage.getItem("music.index") ?? 0) || 0, PLAYLIST.length - 1);
  },
  set index(i: number) {
    localStorage.setItem("music.index", String(i));
  },
  get pos(): { x: number; y: number } | null {
    try {
      return JSON.parse(localStorage.getItem("music.pos") ?? "null");
    } catch {
      return null;
    }
  },
  set pos(p: { x: number; y: number } | null) {
    localStorage.setItem("music.pos", JSON.stringify(p));
  },
  get mini() {
    return localStorage.getItem("music.mini") === "1";
  },
  set mini(v: boolean) {
    localStorage.setItem("music.mini", v ? "1" : "0");
  },
  get mode(): Mode {
    const m = localStorage.getItem("music.mode");
    return m === "one" || m === "shuffle" ? m : "all";
  },
  set mode(m: Mode) {
    localStorage.setItem("music.mode", m);
  },
  get volume() {
    return Number(localStorage.getItem("music.volume") ?? 0.5);
  },
  set volume(v: number) {
    localStorage.setItem("music.volume", String(v));
  },
};

let player: ChiptuneJsPlayer | null = null;
let ready: Promise<ChiptuneJsPlayer> | null = null;
let index = store.index;
let playing = false;
let loadSeq = 0;
let loaded = 0; // module id currently in the player
let analyser: AnalyserNode | null = null;
const history: number[] = []; // tracks played in shuffle mode, for "previous"
const cached = new Set<number>(); // module ids already in ~/.telica/music
let upcoming = -1; // shuffle: the track picked (and prefetched) to play next

function randomOther(): number {
  if (PLAYLIST.length < 2) return index;
  const r = Math.floor(Math.random() * (PLAYLIST.length - 1));
  return r >= index ? r + 1 : r;
}

/** The track "next" leads to: in shuffle mode it is picked once, so it can be prefetched. */
function nextIndex(): number {
  if (store.mode !== "shuffle") return (index + 1) % PLAYLIST.length;
  if (upcoming < 0 || upcoming === index) upcoming = randomOther();
  return upcoming;
}

function next() {
  const i = nextIndex();
  if (store.mode === "shuffle") history.push(index);
  upcoming = -1;
  void go(i);
}

/** Downloads a track in the background; quietly, since playing it later will report errors anyway. */
async function fetchTrack(i: number): Promise<boolean> {
  const id = PLAYLIST[i].id;
  if (cached.has(id)) return true;
  try {
    await invoke("music_fetch", { id });
    cached.add(id);
    render();
    return true;
  } catch {
    return false;
  }
}

function prev() {
  const back = store.mode === "shuffle" ? history.pop() : undefined;
  void go(back ?? index - 1);
}

function getPlayer(): Promise<ChiptuneJsPlayer> {
  ready ??= new Promise((resolve) => {
    const p = new ChiptuneJsPlayer({ repeatCount: 0, interpolationFilter: 0 });
    p.onInitialized(() => {
      p.setVol(store.volume);
      // tap the signal before the volume knob, so the bars don't shrink with it
      analyser = p.context.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.7;
      p.processNode.connect(analyser);
      resolve(p);
    });
    p.onEnded(() => (store.mode === "one" ? void go(index) : next()));
    p.onError((e) => setStatus(i18n.t("ошибка воспроизведения: {e}", { e: e.type })));
    player = p;
  });
  return ready;
}

async function go(i: number) {
  index = (i + PLAYLIST.length) % PLAYLIST.length;
  store.index = index;
  const seq = ++loadSeq;
  const track = PLAYLIST[index];
  playing = true;
  render();
  startEq();
  setStatus(i18n.t("загрузка…"));
  try {
    const [p, buf] = await Promise.all([getPlayer(), invoke<ArrayBuffer>("music_track", { id: track.id })]);
    if (seq !== loadSeq || !playing) return;
    await p.context.resume();
    p.play(buf);
    loaded = track.id;
    cached.add(track.id);
    setStatus("");
    render();
    void fetchTrack(nextIndex());
  } catch (e) {
    if (seq !== loadSeq) return;
    playing = false;
    render();
    setStatus(String(e));
  }
}

function toggle() {
  if (playing) {
    player?.pause();
    playing = false;
    render();
  } else if (player && loaded === PLAYLIST[index].id) {
    player.unpause();
    playing = true;
    render();
    startEq();
  } else {
    void go(index);
  }
}

/** A video starts: pause the music. Returns whether it was playing, to resume it afterwards. */
export function pauseMusic(): boolean {
  if (!playing) return false;
  toggle();
  return true;
}

/** The video is closed: play again what `pauseMusic` paused. */
export function resumeMusic() {
  if (!playing) toggle();
}

// ---------------- UI ----------------

const el = document.createElement("div");
el.id = "music";
el.innerHTML = `
  <header data-drag title="${i18n.t("Перетащите, чтобы передвинуть")}">
    <span class="grip">⠿</span>
    <span data-title></span>
    <span data-status></span>
    <button data-mini title="${i18n.t("Свернуть / развернуть список")}"></button>
  </header>
  <canvas data-eq></canvas>
  <div class="controls">
    <button data-prev title="${i18n.t("Предыдущий")}">⏮</button>
    <button data-play title="${i18n.t("Играть / пауза")}">▶</button>
    <button data-next title="${i18n.t("Следующий")}">⏭</button>
    <button data-mode></button>
    <input data-vol type="range" min="0" max="1" step="0.05" title="${i18n.t("Громкость")}" />
    <button data-get></button>
  </div>
  <ol data-list></ol>
  <footer>${i18n.t("музыка: The Mod Archive")} · <a href="#" data-credits>${i18n.t("авторы и лицензии")}</a></footer>
`;
document.body.appendChild(el);

const q = <T extends HTMLElement>(s: string) => el.querySelector<T>(s)!;
const vol = q<HTMLInputElement>("[data-vol]");
vol.value = String(store.volume);
const list = q<HTMLOListElement>("[data-list]");
list.innerHTML = PLAYLIST.map(
  (t, i) =>
    `<li data-i="${i}" title="${pageUrl(t)}"><span class="n">${i + 1}</span>` +
    `<span class="t">${esc(t.title)}</span><span class="a">${esc(t.author ?? "")}</span></li>`,
).join("");

function setStatus(s: string) {
  q("[data-status]").textContent = s;
}

function render() {
  const t = PLAYLIST[index];
  const a = q("[data-title]");
  a.textContent = t.author ? `${t.title} — ${t.author}` : t.title;
  q("[data-play]").textContent = playing ? "⏸" : "▶";
  list.querySelectorAll("li").forEach((li, i) => {
    li.classList.toggle("current", i === index);
    li.classList.toggle("playing", i === index && playing);
    li.classList.toggle("remote", !cached.has(PLAYLIST[i].id));
  });
  const get = q("[data-get]");
  const missing = PLAYLIST.length - PLAYLIST.filter((t) => cached.has(t.id)).length;
  get.hidden = missing === 0 && !bulk;
  get.textContent = bulk ? `${bulk.done}/${bulk.total}` : "⤓";
  get.title = bulk
    ? i18n.t("Скачивание подборки — щёлкните, чтобы остановить")
    : i18n.t("Скачать оставшиеся треки ({n}) с modarchive.org", { n: missing });
  const mode = MODES[store.mode];
  q("[data-mode]").innerHTML = mode.icon;
  q("[data-mode]").title = mode.title;
  el.classList.toggle("mini", store.mini);
  q("[data-mini]").textContent = store.mini ? "▴" : "▾";
}

q("[data-play]").addEventListener("click", toggle);
q("[data-prev]").addEventListener("click", prev);
q("[data-next]").addEventListener("click", next);
q("[data-mode]").addEventListener("click", () => {
  store.mode = MODE_ORDER[(MODE_ORDER.indexOf(store.mode) + 1) % MODE_ORDER.length];
  history.length = 0;
  upcoming = -1;
  render();
});
q("[data-get]").addEventListener("click", () => {
  if (bulk) bulk.stop = true;
  else void downloadAll();
});
q("[data-credits]").addEventListener("click", (e) => {
  e.preventDefault();
  showCredits();
});
q("[data-mini]").addEventListener("click", () => {
  store.mini = !store.mini;
  render();
  place(el.offsetLeft, el.offsetTop);
  if (!store.mini) playUnfold(el);
});
list.addEventListener("click", (e) => {
  // The second click of a double-click would pause the track the first one started.
  if (e.detail > 1) return;
  const li = (e.target as HTMLElement).closest<HTMLElement>("li[data-i]");
  if (!li) return;
  const i = Number(li.dataset.i);
  if (i === index && (playing || loaded === PLAYLIST[i].id)) toggle();
  else void go(i);
});
vol.addEventListener("input", () => {
  store.volume = Number(vol.value);
  player?.setVol(store.volume);
});

// ---------------- downloading the whole playlist ----------------

/** Download in progress: one file at a time, with a pause, to be gentle with a small site. */
let bulk: { done: number; total: number; stop: boolean } | null = null;
const PAUSE_MS = 1500;
const GIVE_UP_AFTER = 3; // failures in a row: the site is probably down

async function downloadAll() {
  const todo = PLAYLIST.map((_, i) => i).filter((i) => !cached.has(PLAYLIST[i].id));
  if (!todo.length || bulk) return;
  const job = { done: 0, total: todo.length, stop: false };
  bulk = job;
  render();
  let failedInRow = 0;
  let failed = 0;
  for (const i of todo) {
    if (job.stop) break;
    if (await fetchTrack(i)) failedInRow = 0;
    else {
      failed++;
      if (++failedInRow >= GIVE_UP_AFTER) break;
    }
    job.done++;
    render();
    if (!job.stop) await new Promise((r) => setTimeout(r, PAUSE_MS));
  }
  bulk = null;
  render();
  if (failedInRow >= GIVE_UP_AFTER) setStatus(i18n.t("modarchive.org недоступен — докачаю позже"));
  else if (failed) setStatus(i18n.t("не скачано: {n}", { n: failed }));
}

// ---------------- dialogs: first run, credits ----------------

const openUrl = (url: string) => void invoke("open_url", { url }).catch((e) => setStatus(String(e)));

const dialogs: HTMLElement[] = []; // open ones, the top last: Esc closes only that one

/** A modal window in the app's common style; Esc or a click outside closes it. */
function dialog(html: string, onClose: () => void = () => {}): { root: HTMLElement; close: () => void } {
  const root = document.createElement("div");
  root.className = "modal";
  root.innerHTML = `<div class="dialog music-dialog" role="dialog">${html}</div>`;
  dialogs.push(root);
  const close = () => {
    window.removeEventListener("keydown", onKey, true);
    dialogs.splice(dialogs.indexOf(root), 1);
    root.remove();
    onClose();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || dialogs[dialogs.length - 1] !== root || e.defaultPrevented) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    close();
  };
  window.addEventListener("keydown", onKey, true);
  root.addEventListener("pointerdown", (e) => {
    if (e.target === root) close();
  });
  document.body.appendChild(root);
  return { root, close };
}

function showCredits() {
  const tracks = PLAYLIST.map(
    (t, i) =>
      `<li><a href="#" data-i="${i}">${esc(t.title)}</a> — ${esc(t.author ?? i18n.t("автор не указан"))}` +
      `<span class="muted"> · ${t.license ?? i18n.t("лицензия — на странице трека")}</span></li>`,
  ).join("");
  const libs = LIBRARIES.map(
    (l, i) =>
      `<details><summary><a href="#" data-lib="${i}">${l.name}</a> — ${l.license}</summary>` +
      `<pre></pre></details>`,
  ).join("");
  const { root, close } = dialog(`
    <div class="q">${i18n.t("Авторы музыки и лицензии")}</div>
    <p class="muted">${i18n.t("Треки — трекерная музыка из The Mod Archive. Файлы скачиваются с modarchive.org и не входят в приложение; права принадлежат авторам, условия — на странице каждого трека.")}</p>
    <ol class="credits">${tracks}</ol>
    <div class="q">${i18n.t("Воспроизведение")}</div>
    ${libs}
    <div class="row end"><button data-close>${i18n.t("Закрыть")}</button></div>`);
  root.querySelectorAll("pre").forEach((pre, i) => (pre.textContent = LIBRARIES[i].text));
  root.addEventListener("click", (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>("a[data-i], a[data-lib], [data-close]");
    if (!a) return;
    e.preventDefault();
    if (a.dataset.i !== undefined) openUrl(pageUrl(PLAYLIST[Number(a.dataset.i)]));
    else if (a.dataset.lib !== undefined) openUrl(LIBRARIES[Number(a.dataset.lib)].url);
    else close();
  });
}

/** Asked once: download the playlist now, or each track when it is played. */
function askFirstRun() {
  if (localStorage.getItem("music.asked") || PLAYLIST.every((t) => cached.has(t.id))) return;
  const answer = () => localStorage.setItem("music.asked", "1");
  const { root, close } = dialog(
    `
    <div class="q">${i18n.t("Фоновая музыка")}</div>
    <p>${i18n.t("В плеере {n} спокойных атмосферных треков — трекерная музыка (XM, IT, S3M, MOD) из архива The Mod Archive.", { n: PLAYLIST.length })}</p>
    <p class="muted">${i18n.t("В приложение они не встроены: лицензия разрешает раздавать файлы только самому архиву. Поэтому треки скачиваются с modarchive.org в папку ~/.telica/music.")}</p>
    <p class="muted">${i18n.t("«Скачать всё» — по одному треку с паузами, можно остановить кнопкой ⤓ в плеере. «По мере прослушивания» — трек скачивается, когда вы его включаете, а следующий — заранее.")}</p>
    <div class="row end">
      <a href="#" data-credits class="muted">${i18n.t("авторы и лицензии")}</a>
      <button data-later class="push">${i18n.t("По мере прослушивания")}</button>
      <button data-all class="main">${i18n.t("Скачать всё")}</button>
    </div>`,
    answer,
  );
  root.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-later], [data-all], [data-credits]");
    if (!b) return;
    e.preventDefault();
    if (b.dataset.credits !== undefined) return showCredits();
    close();
    if (b.dataset.all !== undefined) void downloadAll();
  });
}

// ---------------- dragging ----------------

const MARGIN = 8;
function place(x: number, y: number, save = false) {
  const maxX = window.innerWidth - el.offsetWidth - MARGIN;
  const maxY = window.innerHeight - el.offsetHeight - MARGIN;
  x = Math.max(MARGIN, Math.min(x, maxX));
  y = Math.max(MARGIN, Math.min(y, maxY));
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  if (save) store.pos = { x, y };
}

const header = q("[data-drag]");
header.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
  e.preventDefault();
  const dx = e.clientX - el.offsetLeft;
  const dy = e.clientY - el.offsetTop;
  header.setPointerCapture(e.pointerId);
  el.classList.add("dragging");
  const move = (m: PointerEvent) => place(m.clientX - dx, m.clientY - dy);
  const up = () => {
    header.removeEventListener("pointermove", move);
    el.classList.remove("dragging");
    place(el.offsetLeft, el.offsetTop, true);
  };
  header.addEventListener("pointermove", move);
  header.addEventListener("pointerup", up, { once: true });
  header.addEventListener("pointercancel", up, { once: true });
});
window.addEventListener("resize", () => place(el.offsetLeft, el.offsetTop));

// ---------------- equalizer ----------------

const eq = q<HTMLCanvasElement>("[data-eq]");
const ctx = eq.getContext("2d")!;

/** Visualizer styles; a click on the canvas switches to the next one. */
type Viz = "bars" | "scope" | "curve" | "mirror";
const VIZ: Record<Viz, string> = {
  bars: i18n.t("столбики"),
  scope: i18n.t("осциллограф"),
  curve: i18n.t("спектр-волна"),
  mirror: i18n.t("зеркальные столбики"),
};
const VIZ_ORDER = Object.keys(VIZ) as Viz[];
const vizStore = {
  get(): Viz {
    const v = localStorage.getItem("music.viz");
    return VIZ_ORDER.find((x) => x === v) ?? "bars";
  },
  set(v: Viz) {
    localStorage.setItem("music.viz", v);
  },
};
let viz = vizStore.get();

const BANDS = 24;
const levels = new Float32Array(BANDS);
const peaks = new Float32Array(BANDS);
const FINE = 64; // bands for the smooth spectrum curve
const fine = new Float32Array(FINE);
let bins: Uint8Array<ArrayBuffer> | null = null;
let wave: Float32Array<ArrayBuffer> | null = null;
let eqRunning = false;

/** Log-spaced bands from 40 Hz to 16 kHz: bass doesn't hog half the bars. */
function bandLevels(a: AnalyserNode, out: Float32Array) {
  bins ??= new Uint8Array(a.frequencyBinCount);
  a.getByteFrequencyData(bins);
  const n = out.length;
  const hzPerBin = a.context.sampleRate / a.fftSize;
  for (let b = 0; b < n; b++) {
    const lo = Math.floor((40 * Math.pow(400, b / n)) / hzPerBin);
    const hi = Math.max(lo + 1, Math.floor((40 * Math.pow(400, (b + 1) / n)) / hzPerBin));
    let m = 0;
    for (let k = lo; k < hi && k < bins.length; k++) m = Math.max(m, bins[k]);
    out[b] = m / 255;
  }
}

function fade(a: Float32Array) {
  for (let i = 0; i < a.length; i++) a[i] *= 0.85;
}

const loudest = (a: Float32Array) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

function setVizTitle() {
  eq.title = i18n.t("Визуализация: {viz} — щёлкните, чтобы сменить", { viz: VIZ[viz] });
}

function drawEq() {
  const dpr = window.devicePixelRatio || 1;
  const w = eq.clientWidth;
  const h = eq.clientHeight;
  if (eq.width !== Math.round(w * dpr) || eq.height !== Math.round(h * dpr)) {
    eq.width = Math.round(w * dpr);
    eq.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  // colours follow the theme (CSS variables --eq-1..3, --eq-peak)
  const css = getComputedStyle(document.body);
  const cssVar = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  const c1 = cssVar("--eq-1", "#1f6fa8");
  const c2 = cssVar("--eq-2", "#46beff");
  const c3 = cssVar("--eq-3", "#b98bff");
  const peakColor = cssVar("--eq-peak", "rgba(230, 231, 239, 0.75)");
  const gradient = (y0: number, y1: number) => {
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, c1);
    g.addColorStop(0.6, c2);
    g.addColorStop(1, c3);
    return g;
  };

  const live = playing && analyser !== null;
  let alive = playing;
  if (viz === "scope") alive = drawScope(w, h, live, gradient(h, 0)) || alive;
  else if (viz === "curve") alive = drawCurve(w, h, live, gradient(h, 0), c2) || alive;
  else alive = drawBars(w, h, live, gradient, peakColor, viz === "mirror") || alive;

  if (alive) requestAnimationFrame(drawEq);
  else eqRunning = false;
}

function drawBars(
  w: number,
  h: number,
  live: boolean,
  gradient: (y0: number, y1: number) => CanvasGradient,
  peakColor: string,
  mirror: boolean,
): boolean {
  if (live && analyser) bandLevels(analyser, levels);
  else fade(levels);
  const gap = 2;
  const bw = (w - gap * (BANDS - 1)) / BANDS;
  const mid = h / 2;
  const up = mirror ? gradient(mid, 0) : gradient(h, 0);
  const down = gradient(mid, h);
  let alive = false;
  for (let b = 0; b < BANDS; b++) {
    const v = levels[b];
    peaks[b] = Math.max(v, peaks[b] - 0.012);
    if (v > 0.005 || peaks[b] > 0.005) alive = true;
    const x = b * (bw + gap);
    if (mirror) {
      const bh = Math.max(0.5, (v * h) / 2);
      ctx.fillStyle = up;
      ctx.fillRect(x, mid - bh, bw, bh);
      ctx.fillStyle = down;
      ctx.fillRect(x, mid, bw, bh);
    } else {
      const bh = Math.max(1, v * h);
      ctx.fillStyle = up;
      ctx.fillRect(x, h - bh, bw, bh);
      ctx.fillStyle = peakColor;
      ctx.fillRect(x, h - Math.max(1, peaks[b] * h) - 2, bw, 1.5);
    }
  }
  return alive;
}

/** Waveform, started at a rising zero crossing so it stands still instead of jittering. */
function drawScope(w: number, h: number, live: boolean, stroke: CanvasGradient): boolean {
  if (live && analyser) {
    wave ??= new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(wave);
  } else if (wave) fade(wave);
  const span = 1024;
  let start = 0;
  if (wave) {
    for (let i = 1; i < wave.length - span; i++) {
      if (wave[i - 1] < 0 && wave[i] >= 0) {
        start = i;
        break;
      }
    }
  }
  const mid = h / 2;
  ctx.beginPath();
  for (let x = 0; x <= w; x++) {
    const v = wave ? wave[start + Math.floor((x / w) * (span - 1))] : 0;
    const y = mid - Math.max(-1, Math.min(1, v)) * (mid - 1);
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  return wave !== null && loudest(wave) > 0.005;
}

/** Smooth filled spectrum line. */
function drawCurve(w: number, h: number, live: boolean, fill: CanvasGradient, line: string): boolean {
  if (live && analyser) bandLevels(analyser, fine);
  else fade(fine);
  const step = w / (FINE - 1);
  const y = (i: number) => h - 1 - fine[i] * (h - 2);
  ctx.beginPath();
  ctx.moveTo(0, y(0));
  for (let i = 1; i < FINE; i++) {
    const xm = (i - 0.5) * step;
    ctx.quadraticCurveTo((i - 1) * step, y(i - 1), xm, (y(i - 1) + y(i)) / 2);
  }
  ctx.lineTo(w, y(FINE - 1));
  ctx.strokeStyle = line;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.globalAlpha = 1;
  return loudest(fine) > 0.005;
}

eq.addEventListener("click", () => {
  viz = VIZ_ORDER[(VIZ_ORDER.indexOf(viz) + 1) % VIZ_ORDER.length];
  vizStore.set(viz);
  setVizTitle();
  startEq();
});
setVizTitle();

function startEq() {
  if (eqRunning) return;
  eqRunning = true;
  requestAnimationFrame(drawEq);
}

render();
const saved = store.pos;
if (saved) place(saved.x, saved.y);
else place(window.innerWidth, window.innerHeight); // clamps to the bottom-right corner
drawEq();
invoke<number[]>("music_cached", { ids: PLAYLIST.map((t) => t.id) })
  .then((ids) => {
    ids.forEach((id) => cached.add(id));
    render();
    askFirstRun();
  })
  .catch((e) => setStatus(String(e)));
