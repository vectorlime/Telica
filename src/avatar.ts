// Avatar pictures of elements and covers of maps: loaded once from the core, kept by their stored file name
// (each new picture gets a new unique name, so a cached picture never goes stale).
import { Texture } from "pixi.js";
import { api } from "./api";
import { t } from "./i18n";

const MIME: Record<string, string> = {
  svg: "image/svg+xml",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  tif: "image/tiff",
};

function mime(file: string): string {
  const ext = file.split(".").pop()?.toLowerCase() ?? "";
  return MIME[ext] ?? `image/${ext}`;
}

const urls = new Map<string, Promise<string>>();

/** Object URL of the avatar picture (for the panel). */
export function avatarUrl(uid: number, id: number, file: string): Promise<string> {
  return objectUrl(file, () => api.avatarData(uid, id));
}

/** Object URL of the map's cover picture. */
export function coverUrl(uid: number, file: string): Promise<string> {
  return objectUrl(file, () => api.coverData(uid));
}

function objectUrl(file: string, data: () => Promise<ArrayBuffer>): Promise<string> {
  let url = urls.get(file);
  if (!url) {
    url = data().then((buf) => URL.createObjectURL(new Blob([buf], { type: mime(file) })));
    // a failed load is tried again next time
    url.catch(() => urls.delete(file));
    urls.set(file, url);
  }
  return url;
}

/**
 * Let go of the full pictures no element or map uses any more (a replaced avatar or cover, a removed map):
 * each holds the whole file in memory. The small textures made from them stay: a sprite may still show one.
 */
export function forgetPictures(inUse: Set<string>) {
  for (const [file, url] of urls) {
    if (inUse.has(file)) continue;
    urls.delete(file);
    void url.then((u) => URL.revokeObjectURL(u), () => undefined);
  }
}

/** Side of the square the picture is cropped to for the map. */
const SIDE = 128;

/** Loaded textures; `null` = the picture could not be read (not tried again). */
const textures = new Map<string, Texture | null>();
const loading = new Set<string>();

/** Texture of the avatar for the map, centre-cropped to a square; `undefined` while it loads or if it is broken. */
export function avatarTexture(uid: number, id: number, file: string): Texture | undefined {
  const t = textures.get(file);
  if (t !== undefined) return t ?? undefined;
  if (!loading.has(file)) {
    loading.add(file);
    void load(uid, id, file)
      .then((tex) => textures.set(file, tex))
      .catch((e) => {
        console.warn(`avatar ${file}:`, e);
        textures.set(file, null);
      })
      .finally(() => loading.delete(file));
  }
  return undefined;
}

async function load(uid: number, id: number, file: string): Promise<Texture> {
  const img = new Image();
  img.src = await avatarUrl(uid, id, file);
  await img.decode();
  const w = img.naturalWidth || SIDE;
  const h = img.naturalHeight || SIDE;
  const s = Math.min(w, h);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIDE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(t("нет 2d-контекста"));
  ctx.drawImage(img, (w - s) / 2, (h - s) / 2, s, s, 0, 0, SIDE, SIDE);
  return Texture.from(canvas);
}

/** Longest side of a cover texture: enough for a tile, light on memory for a big photo. */
const COVER_SIDE = 720;

/** Texture of the map's cover (whole picture, scaled down); `undefined` while it loads or if it is broken. */
export function coverTexture(uid: number, file: string): Texture | undefined {
  const t = textures.get(file);
  if (t !== undefined) return t ?? undefined;
  if (!loading.has(file)) {
    loading.add(file);
    void loadCover(uid, file)
      .then((tex) => textures.set(file, tex))
      .catch((e) => {
        console.warn(`cover ${file}:`, e);
        textures.set(file, null);
      })
      .finally(() => loading.delete(file));
  }
  return undefined;
}

async function loadCover(uid: number, file: string): Promise<Texture> {
  const img = new Image();
  img.src = await coverUrl(uid, file);
  await img.decode();
  const w = img.naturalWidth || COVER_SIDE;
  const h = img.naturalHeight || COVER_SIDE;
  const k = Math.min(1, COVER_SIDE / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * k));
  canvas.height = Math.max(1, Math.round(h * k));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(t("нет 2d-контекста"));
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return Texture.from(canvas);
}
