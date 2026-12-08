// =====================================================================
//  avatars.js · profile pictures + "my profile" extras (migration 108)
//   • a picture lives in profile_avatars (≈128 px WebP); profiles.avatar_at says when it changed
//   • the browser keeps the pictures it has seen; it asks the server only for changed ones
//   • avatar(u) draws a round picture, or the initials on a colour that is always the same per person
//   • birthdays: who has one today / tomorrow (MM-DD, no year)
// =====================================================================
import { sb, S, h, initials, HOOK } from "./core.js";

const KEY = "crm_avatars_v1";
let MEM = null;
const store = () => { if (MEM) return MEM; try { MEM = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { MEM = {}; } return MEM; };
const keep = () => {
  try { localStorage.setItem(KEY, JSON.stringify(MEM || {})); }
  catch {   // full: keep the small still pictures, the animated GIFs (bigger) just load again next time
    try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(MEM || {}).filter(([, v]) => !String(v?.img).startsWith("data:image/gif"))))); }
    catch { /* private window — pictures just load again */ }
  }
};
const person = (id) => S.teamById?.get(id) || (S.me?.id === id ? S.me : null);
const hue = (id) => { let n = 0; for (const ch of String(id)) n = (n * 31 + ch.charCodeAt(0)) % 360; return n; };

export const avatarImg = (id) => { const u = person(id), c = store()[id]; return u?.avatar_at && c && c.at === u.avatar_at ? c.img : null; };
const inner = (u) => { const img = u && avatarImg(u.id); return img ? `<img src="${img}" alt="" draggable="false">` : h(initials(u?.full_name || "?")); };
/** a round picture (or initials); size in px */
export const avatar = (u, size = 32, cls = "") => `<span class="av ${cls}" data-av="${h(u?.id || "")}" style="--av:${size}px;--avh:${hue(u?.id || "x")}" aria-hidden="true">${inner(u)}</span>`;

/** redraw every avatar on screen (after pictures arrive / change) */
export function paintAvatars(root = document) {
  root.querySelectorAll("[data-av]").forEach((el) => { const u = person(el.dataset.av); if (u) el.innerHTML = inner(u); });
}

/** fetch the pictures that are new or changed since this browser last saw them */
let syncing = null;
export function syncAvatars() {
  if (syncing) return syncing;
  syncing = (async () => {
    const m = store(), team = S.team || [];
    for (const id of Object.keys(m)) if (!person(id)?.avatar_at) delete m[id];            // removed / gone
    const need = team.filter((u) => u.avatar_at && m[u.id]?.at !== u.avatar_at).map((u) => u.id);
    if (S.me?.avatar_at && m[S.me.id]?.at !== S.me.avatar_at && !need.includes(S.me.id)) need.push(S.me.id);
    for (let i = 0; i < need.length; i += 40) {
      const { data } = await sb.from("profile_avatars").select("user_id, img").in("user_id", need.slice(i, i + 40));
      (data || []).forEach((r) => { m[r.user_id] = { at: person(r.user_id)?.avatar_at, img: r.img }; });
    }
    keep(); paintAvatars();
  })().finally(() => { syncing = null; });
  return syncing;
}

// ---------------------------------------------------------------- animated pictures (GIF / animated WebP)
// re-made as a small square GIF (crop + resize every frame, fewer colours / frames until it fits); migration 130
export const ANIM_MAX = 250000;                     // data URL characters (≈ 180 KB)
const readUrl = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(blob); });
async function isAnimated(file) {      // only for browsers without ImageDecoder
  const b = new Uint8Array(await file.slice(0, 4 * 1048576).arrayBuffer());
  if (file.type === "image/webp") return new TextDecoder("latin1").decode(b.subarray(0, 64)).includes("ANIM");
  let n = 0; for (let i = 0; i < b.length - 2; i++) if (b[i] === 0x21 && b[i + 1] === 0xf9 && b[i + 2] === 0x04 && ++n > 1) return true;   // 2+ frame headers
  return false;
}
async function animToGif(file) {
  if (file.size > 40 * 1048576) throw new Error("too big");
  if (typeof ImageDecoder === "undefined") {          // old browser: keep a small GIF as it is (not cropped)
    if (!(await isAnimated(file).catch(() => false))) return null;
    if (file.type === "image/gif" && file.size * 1.37 < ANIM_MAX) return readUrl(file);
    throw new Error("anim browser");
  }
  const dec = new ImageDecoder({ data: await file.arrayBuffer(), type: file.type });
  await dec.tracks.ready;
  const total = Math.min(dec.tracks.selectedTrack?.frameCount || 1, 180);
  if (total < 2) { dec.close(); return null; }
  const { GIFEncoder, quantize, applyPalette } = await import("./gifenc.min.js");
  const raw = [];                                     // [VideoFrame, ms]
  for (let i = 0; i < total; i++) { const { image } = await dec.decode({ frameIndex: i }); raw.push([image, Math.max(20, Math.round((image.duration || 100000) / 1000))]); }
  dec.close();
  try {
    // try the nicest first: size, keep every k-th frame, colours
    for (const [size, k, cols] of [[128, 1, 128], [112, 1, 96], [112, 2, 64], [96, 2, 64], [96, 3, 48], [80, 3, 32], [64, 4, 32]]) {
      const c = document.createElement("canvas"); c.width = c.height = size;
      const g = c.getContext("2d", { willReadFrequently: true }); g.imageSmoothingQuality = "high";
      const gif = GIFEncoder();
      for (let i = 0; i < raw.length; i += k) {
        const [img] = raw[i], w = img.displayWidth, hh = img.displayHeight, s = Math.min(w, hh);
        let ms = 0; for (let j = i; j < Math.min(i + k, raw.length); j++) ms += raw[j][1];
        g.fillStyle = "#fff"; g.fillRect(0, 0, size, size);
        g.drawImage(img, (w - s) / 2, (hh - s) / 2.4, s, s, 0, 0, size, size);
        const { data } = g.getImageData(0, 0, size, size);
        const palette = quantize(data, cols), index = applyPalette(data, palette);
        gif.writeFrame(index, size, size, { palette, delay: ms });
      }
      gif.finish();
      const url = await readUrl(new Blob([gif.bytes()], { type: "image/gif" }));
      if (url.length < ANIM_MAX) return url;
    }
    throw new Error("too big");
  } finally { raw.forEach(([f]) => f.close()); }
}

/** a photo file → a square WebP (JPEG where WebP can't be made) data URL, small enough to store;
 *  an animated GIF / WebP stays animated (a small square GIF) */
export async function photoToDataUrl(file, size = 160, anim = true) {
  if (!/^image\//.test(file.type)) throw new Error("not an image");
  if (anim && /^image\/(gif|webp)$/.test(file.type)) { const a = await animToGif(file); if (a) return a; }   // null = just one frame
  const bmp = await createImageBitmap(file).catch(() => null);
  const src = bmp || await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const w = src.width, hh = src.height, s = Math.min(w, hh);
  const c = document.createElement("canvas"); c.width = c.height = size;
  const g = c.getContext("2d"); g.imageSmoothingQuality = "high";
  g.drawImage(src, (w - s) / 2, (hh - s) / 2.4, s, s, 0, 0, size, size);         // a little above centre: faces sit high
  for (const q of [0.86, 0.78, 0.68, 0.55]) {
    let url = c.toDataURL("image/webp", q);
    if (!url.startsWith("data:image/webp")) url = c.toDataURL("image/jpeg", q);
    if (url.length < 58000) return url;
  }
  throw new Error("too big");
}

/** save / remove my picture (v208: shown everywhere at once — before the server answers; undone if it fails).
 *  The synchronous part runs before the first await, so the caller can redraw its buttons right after calling. */
export function setMyPhoto(url) {
  const me = S.me.id, m = store(), was = { at: S.me.avatar_at, c: m[me] };
  const setAt = (at) => { S.me.avatar_at = at; const t = S.teamById?.get(me); if (t) t.avatar_at = at; };
  setAt(url ? "local:" + Date.now() : null);
  if (url) m[me] = { at: S.me.avatar_at, img: url }; else delete m[me];
  paintAvatars();
  return (async () => {
    try {
      const { error } = url ? await sb.from("profile_avatars").upsert({ user_id: me, img: url, updated_at: new Date().toISOString() })
        : await sb.from("profile_avatars").delete().eq("user_id", me);
      if (error) throw error;
    } catch (e) { setAt(was.at); if (was.c) m[me] = was.c; else delete m[me]; paintAvatars(); throw e; }
    const { data } = await sb.from("profiles").select("avatar_at").eq("id", me).single();
    const at = data?.avatar_at || null;
    setAt(at); if (url && at) m[me] = { at, img: url }; else delete m[me];
    keep(); HOOK.profileSignal({ photo: 1 });
  })();
}

// ---------------------------------------------------------------- birthdays
const mmdd = (d) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(5);
export function birthdays() {
  const now = new Date(), t = mmdd(now), tm = mmdd(new Date(now.getTime() + 864e5));
  const act = (S.team || []).filter((u) => u.active && u.birthday);
  return { today: act.filter((u) => u.birthday === t), tomorrow: act.filter((u) => u.birthday === tm) };
}
