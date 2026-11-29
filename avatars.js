// =====================================================================
//  avatars.js · profile pictures + "my profile" extras (migration 108)
//   • a picture lives in profile_avatars (≈128 px WebP); profiles.avatar_at says when it changed
//   • the browser keeps the pictures it has seen; it asks the server only for changed ones
//   • avatar(u) draws a round picture, or the initials on a colour that is always the same per person
//   • birthdays: who has one today / tomorrow (MM-DD, no year)
// =====================================================================
import { sb, S, h, initials } from "./core.js";

const KEY = "crm_avatars_v1";
let MEM = null;
const store = () => { if (MEM) return MEM; try { MEM = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { MEM = {}; } return MEM; };
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(MEM || {})); } catch { /* full / private window — pictures just load again */ } };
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

/** a photo file → a square WebP (JPEG where WebP can't be made) data URL, small enough to store */
export async function photoToDataUrl(file, size = 160) {
  if (!/^image\//.test(file.type)) throw new Error("not an image");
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

/** save / remove my picture; the server stamps avatar_at, we keep the picture right away */
export async function setMyPhoto(url) {
  if (url) {
    const { error } = await sb.from("profile_avatars").upsert({ user_id: S.me.id, img: url, updated_at: new Date().toISOString() });
    if (error) throw error;
  } else {
    const { error } = await sb.from("profile_avatars").delete().eq("user_id", S.me.id);
    if (error) throw error;
  }
  const { data } = await sb.from("profiles").select("avatar_at").eq("id", S.me.id).single();
  const at = data?.avatar_at || null;
  S.me.avatar_at = at; const t = S.teamById?.get(S.me.id); if (t) t.avatar_at = at;
  const m = store(); if (url && at) m[S.me.id] = { at, img: url }; else delete m[S.me.id];
  keep(); paintAvatars();
}

// ---------------------------------------------------------------- birthdays
const mmdd = (d) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(5);
export function birthdays() {
  const now = new Date(), t = mmdd(now), tm = mmdd(new Date(now.getTime() + 864e5));
  const act = (S.team || []).filter((u) => u.active && u.birthday);
  return { today: act.filter((u) => u.birthday === t), tomorrow: act.filter((u) => u.birthday === tm) };
}
