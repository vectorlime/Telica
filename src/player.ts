// Video player for attached videos: a dialog over the map with its own controls in the theme's colours.
// The file comes from the `telica://` scheme of the Rust side, piece by piece (`Range`), so a long video
// starts at once and seeking does not load the whole file.
import { convertFileSrc } from "@tauri-apps/api/core";
import { ICON } from "./icons";
import { t } from "./i18n";
import { floatWindow } from "./float";

/** Address of an attached picture, audio or video for `src`; served in pieces by `stream_attachment` in lib.rs. */
export function attachmentSrc(uid: number, node: number, aid: number): string {
  return convertFileSrc(`${uid}/${node}/${aid}`, "telica");
}

export interface VideoOpts {
  uid: number;
  node: number;
  aid: number;
  /** File name, shown in the head. */
  title: string;
  /** Colour of the element's dot (CSS). */
  dot: string;
  /** Open the file in the default app / show it in Finder. */
  external: () => void;
  reveal: () => void;
  /** Called once the dialog is gone. */
  onClose: () => void;
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

function clock(s: number): string {
  if (!Number.isFinite(s) || s < 0) return "0:00";
  const t = Math.floor(s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const ss = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Opens the player; returns its `.modal` element (already in the document). */
export function openVideo(o: VideoOpts): HTMLElement {
  const el = document.createElement("div");
  el.className = "modal";
  el.innerHTML = `<div class="dialog video-dialog" role="dialog">
      <div class="md-dialog-head"><span class="dot"></span><span class="q"></span>
        <button class="quiet icon push" data-v="external" title="${t("Открыть в приложении по умолчанию")}">${ICON.external}</button>
        <button class="quiet icon" data-v="reveal" title="${t("Показать в Finder")}">${ICON.reveal}</button>
        <button class="quiet icon" data-v="close" title="${t("Закрыть (Esc)")}">${ICON.close}</button></div>
      <div class="video-stage"><video playsinline preload="metadata"></video>
        <div class="video-msg" hidden></div></div>
      <div class="video-bar">
        <button class="quiet icon" data-v="play" title="${t("Пуск / пауза (пробел)")}">${ICON.play}</button>
        <span class="video-time" data-t="now">0:00</span>
        <input type="range" class="video-seek" min="0" max="0" step="0.01" value="0" title="${t("Перемотка (← →)")}">
        <span class="video-time" data-t="total">0:00</span>
        <button class="quiet icon" data-v="mute" title="${t("Звук (M)")}">${ICON.volume}</button>
        <input type="range" class="video-volume" min="0" max="1" step="0.05" value="1" title="${t("Громкость")}">
        <button class="quiet" data-v="speed" title="${t("Скорость")}">1×</button>
        <button class="quiet icon" data-v="full" title="${t("Во весь экран (F)")}">${ICON.fullscreen}</button>
      </div></div>`;
  floatWindow(el);
  el.querySelector<HTMLElement>(".dot")!.style.background = o.dot;
  el.querySelector(".q")!.textContent = o.title;
  const video = el.querySelector("video")!;
  const stage = el.querySelector<HTMLElement>(".video-stage")!;
  const msg = el.querySelector<HTMLElement>(".video-msg")!;
  const seek = el.querySelector<HTMLInputElement>(".video-seek")!;
  const volume = el.querySelector<HTMLInputElement>(".video-volume")!;
  const btn = (v: string) => el.querySelector<HTMLButtonElement>(`[data-v="${v}"]`)!;
  const time = (t: string) => el.querySelector<HTMLElement>(`[data-t="${t}"]`)!;
  if (!document.fullscreenEnabled) btn("full").hidden = true;

  let seeking = false;
  const paint = () => {
    btn("play").innerHTML = video.paused ? ICON.play : ICON.pause;
    btn("mute").innerHTML = video.muted || video.volume === 0 ? ICON.mute : ICON.volume;
    btn("speed").textContent = `${video.playbackRate}×`;
    time("now").textContent = clock(seeking ? Number(seek.value) : video.currentTime);
    time("total").textContent = clock(video.duration);
    if (!seeking) seek.value = String(video.currentTime);
    // how much is played, for the track's fill
    const d = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    seek.style.setProperty("--fill", `${((seeking ? Number(seek.value) : video.currentTime) / d) * 100}%`);
    volume.style.setProperty("--fill", `${(video.muted ? 0 : video.volume) * 100}%`);
  };
  const toggle = () => {
    if (video.paused || video.ended) void video.play().catch(() => undefined);
    else video.pause();
  };
  const skip = (by: number) => {
    if (Number.isFinite(video.duration)) video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + by));
  };
  const full = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void stage.requestFullscreen().catch(() => undefined);
  };

  for (const ev of ["play", "pause", "timeupdate", "durationchange", "volumechange", "ratechange", "ended"]) {
    video.addEventListener(ev, paint);
  }
  video.addEventListener("loadedmetadata", () => {
    seek.max = String(Number.isFinite(video.duration) ? video.duration : 0);
    paint();
  });
  video.addEventListener("error", () => {
    msg.hidden = false;
    msg.innerHTML = `<div>${t("Встроенный плеер не может воспроизвести этот файл: обычно он в формате или кодеке, который macOS не поддерживает здесь (например, ProRes или видео внутри .mov с редким кодеком).")}</div>
      <div class="row"><button class="quiet" data-v="external">${ICON.external} ${t("Открыть в приложении по умолчанию")}</button></div>`;
    el.querySelector<HTMLElement>(".video-bar")!.hidden = true;
  });
  video.addEventListener("click", toggle);
  video.addEventListener("dblclick", full);
  seek.addEventListener("input", () => {
    seeking = true;
    paint();
  });
  seek.addEventListener("change", () => {
    video.currentTime = Number(seek.value);
    seeking = false;
    paint();
  });
  volume.addEventListener("input", () => {
    video.volume = Number(volume.value);
    video.muted = video.volume === 0;
  });

  const close = () => {
    window.removeEventListener("keydown", onKey, true);
    if (document.fullscreenElement) void document.exitFullscreen();
    video.pause();
    // drop the source, so the webview stops fetching pieces of the file
    video.removeAttribute("src");
    video.load();
    el.remove();
    o.onClose();
  };
  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    // the volume / seek sliders handle the arrows themselves when focused
    if (t instanceof HTMLInputElement && (e.code === "ArrowLeft" || e.code === "ArrowRight")) return;
    let used = true;
    // by key position, so the Russian layout works too
    switch (e.code) {
      case "Escape":
        // the first Esc in full screen only leaves it (the webview does that itself)
        if (!document.fullscreenElement) close();
        break;
      case "Space":
      case "KeyK":
        toggle();
        break;
      case "ArrowLeft":
        skip(-5);
        break;
      case "ArrowRight":
        skip(5);
        break;
      case "KeyM":
        video.muted = !video.muted;
        break;
      case "KeyF":
        if (document.fullscreenEnabled) full();
        break;
      default:
        used = false;
    }
    if (used) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  el.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t === el) return close();
    switch (t.closest<HTMLElement>("[data-v]")?.dataset.v) {
      case "close":
        return close();
      case "external":
        video.pause();
        return o.external();
      case "reveal":
        return o.reveal();
      case "play":
        return toggle();
      case "mute":
        video.muted = !video.muted;
        if (!video.muted && video.volume === 0) video.volume = 1;
        volume.value = String(video.volume);
        return;
      case "speed": {
        const i = SPEEDS.indexOf(video.playbackRate);
        video.playbackRate = SPEEDS[(i + 1) % SPEEDS.length];
        return;
      }
      case "full":
        return full();
    }
  });
  window.addEventListener("keydown", onKey, true);
  document.body.appendChild(el);
  video.src = attachmentSrc(o.uid, o.node, o.aid);
  void video.play().catch(() => paint());
  paint();
  return el;
}
