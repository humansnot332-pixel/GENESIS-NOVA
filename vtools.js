// vtools.js — 🎞 video tools for the 📎 Files window (v214). Everything happens on the person's own phone / laptop, before the upload.
//   light engine: mediabunny (WebCodecs) — MP4 / MOV / WebM / MKV / MP3 … whatever the browser can decode. No download, fast.
//   heavy engine: ffmpeg.wasm (ffmpeg/, ~32 MB once, then cached) — AVI / WMV / FLV / MPEG / HEVC on a PC without HEVC … everything else.
//   screenRecord(): screen (+ mic / tab sound) → a video file that goes back into the same window.
import { L, toast, h } from "./core.js";

export const MAXV = 2 * 1024 * 1024 * 1024;   // a video can be this big going in (it is read from disk, not loaded whole)
const abs = (p) => new URL(p, document.baseURI).href;
const even = (n) => Math.max(2, Math.round(n / 2) * 2);
export const tFmt = (s) => { s = Math.max(0, +s || 0); const m = Math.floor(s / 60), x = s - m * 60; return `${m}:${x < 10 ? "0" : ""}${x.toFixed(1)}`; };
export const tParse = (v) => { const m = String(v || "").trim().match(/^(?:(\d{1,3}):)?(\d{1,4}(?:\.\d+)?)$/); return m ? (+(m[1] || 0)) * 60 + +m[2] : null; };
const stop = () => { const e = new Error(L("Ruk gaya", "Stopped")); e.stopped = true; return e; };

// ------------------------------------------------ libraries (loaded on first use)
let mbP = null, gifP = null;
export const needMb = () => (mbP ||= import("./mediabunny.min.js").catch((e) => { mbP = null; throw e; }));
const needGif = () => (gifP ||= import("./gifenc.js").catch((e) => { gifP = null; throw e; }));

// ------------------------------------------------ what is this video?
// { light, dur, w, h, video, audio, vcodec, acodec, fmt, fps }   light = the browser can do it itself
export async function probe(file) {
  let M, input;
  try { M = await needMb(); } catch { return { light: false }; }
  try {
    input = new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS });
    const [vt, at] = await Promise.all([input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack()]);
    if (!vt && !at) return { light: false };
    const [dur, vOk, aOk, fmt] = await Promise.all([input.computeDuration(), vt ? vt.canDecode() : true, at ? at.canDecode() : true, input.getFormat().then((f) => f.name, () => "")]);
    let fps = 30;
    if (vt) try { const st = await vt.computePacketStats(60); if (st?.averagePacketRate) fps = st.averagePacketRate; } catch { /* keep 30 */ }
    return { light: !!(vOk && aOk), dur: +dur || 0, w: vt?.displayWidth || 0, h: vt?.displayHeight || 0, video: !!vt, audio: !!at, vcodec: vt?.codec || "", acodec: at?.codec || "", fmt, fps };
  } catch { return { light: false }; }
  finally { try { input?.dispose(); } catch { /* fine */ } }
}

// ------------------------------------------------ how big will it come out?
// mode: small (fit under maxB) | mp4 (same look) — returns { w, h, vb, ab, est, low }
export function plan(info, { mode = "small", q = "auto", trim = null, maxB = 25 * 1048576, squeeze = 1 } = {}) {
  const dur = Math.max(0.5, trim ? trim[1] - trim[0] : info.dur || 60), W = info.w || 1280, H = info.h || 720;
  const short = Math.min(W, H), ab = info.audio ? 96000 : 0;
  let vb, want;
  if (mode === "mp4") { want = Math.min(short, 1080); vb = want >= 1080 ? 4.5e6 : want >= 720 ? 2.6e6 : 1.4e6; }
  else {
    const cap = q === "480" ? 900e3 : q === "720" ? 1.8e6 : 2.4e6;
    vb = Math.min(cap, (maxB * 8 * 0.9) / dur - ab) * squeeze;
    want = vb >= 2.1e6 ? 1080 : vb >= 1.05e6 ? 720 : vb >= 520e3 ? 540 : vb >= 300e3 ? 480 : 360;
    if (q === "720") want = Math.min(want, 720); if (q === "480") want = Math.min(want, 480);
    vb = Math.max(vb, 100e3);
  }
  const k = Math.min(1, want / short);
  return { w: even(W * k), h: even(H * k), vb: Math.round(vb), ab, est: Math.round(((vb + ab) * dur) / 8), low: mode !== "mp4" && (maxB * 8 * 0.9) / dur - ab < 160e3 };
}

// ------------------------------------------------ the one entry point
// job: { mode: small|mp4|gif|audio|frame, q, trim:[s,e]|null, at (frame time), gifW, gifFps, maxB }
// → { blob, name, note }   onProg(0..1, label)   signal: AbortSignal
export async function run(file, info, job, onProg = () => {}, signal = null) {
  if (signal?.aborted) throw stop();
  const b = String(file.name || "video").replace(/\.[A-Za-z0-9]{1,5}$/, "");
  const once = async (j) => {
    if (info?.light && !info.heavyOnly) {
      try { return await light(file, info, j, b, onProg, signal); }
      catch (e) { if (e?.stopped || signal?.aborted) throw stop(); console.warn("light video engine:", e); info.heavyOnly = true; onProg(0, L("Bhaari engine se try…", "Trying the heavy engine…")); }
    }
    return heavy(file, info || {}, j, b, onProg, signal);
  };
  let r = await once(job);
  // "fit under 25 MB": some videos (grain, confetti, night shots) don't shrink as planned → try again, smaller
  for (let i = 0, sq = 1; job.mode === "small" && job.maxB && r.blob.size > job.maxB && i < 2; i++) {
    sq *= Math.max(0.25, Math.min(0.8, (job.maxB / r.blob.size) * 0.85));
    onProg(0, L("Abhi bhi bada — aur chhota kar rahe hain", "Still too big — making it smaller"));
    r = await once({ ...job, squeeze: sq });
  }
  return r;
}

// ------------------------------------------------ light engine
async function light(file, info, job, b, onProg, signal) {
  const M = await needMb();
  const input = new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS });
  try {
    const trim = job.trim ? { start: job.trim[0], end: job.trim[1] } : undefined;
    if (job.mode === "frame") {
      const vt = await input.getPrimaryVideoTrack(); if (!vt) throw new Error(L("Isme video nahi hai", "There's no picture in this file"));
      const k = Math.min(1, 1920 / Math.max(vt.displayWidth, vt.displayHeight));
      const sink = new M.CanvasSink(vt, { width: even(vt.displayWidth * k), height: even(vt.displayHeight * k), fit: "fill" });
      const wc = await sink.getCanvas(Math.max(0, +job.at || 0)) || await sink.getCanvas(0);
      if (!wc) throw new Error(L("Frame nahi mila", "Couldn't get that frame"));
      return { blob: await canvasJpeg(wc.canvas), name: `${b}_${tFmt(job.at).replace(/[:.]/g, "-")}.jpg`, note: `${wc.canvas.width}×${wc.canvas.height}` };
    }
    if (job.mode === "gif") return await gifLight(M, input, info, job, b, onProg, signal);
    const target = new M.BufferTarget();
    let format, video, audio, ext = "mp4", type = "video/mp4";
    if (job.mode === "audio") {
      const at = await input.getPrimaryAudioTrack(); if (!at) throw new Error(L("Is video mein awaaz hi nahi hai", "This video has no sound"));
      const copy = at.codec === "aac", aac = copy || await M.canEncodeAudio("aac").catch(() => false);
      if (aac) { format = new M.Mp4OutputFormat({ fastStart: "in-memory" }); ext = "m4a"; type = "audio/mp4"; }
      else { format = new M.OggOutputFormat(); ext = "ogg"; type = "audio/ogg"; }
      video = { discard: true }; audio = copy ? { codec: "aac" } : { codec: aac ? "aac" : "opus", bitrate: 128e3 };
    } else {
      format = new M.Mp4OutputFormat({ fastStart: "in-memory" });
      const p = plan(info, job), shrink = p.w !== info.w || p.h !== info.h;
      video = job.mode === "mp4"
        ? (info.vcodec === "avc" && !shrink ? { codec: "avc" }   // H.264 already → the picture is just copied (fast, no quality loss)
          : { codec: "avc", bitrate: M.QUALITY_HIGH, ...(shrink ? { width: p.w, height: p.h, fit: "fill" } : {}), ...(info.fps > 31 ? { frameRate: 30 } : {}) })
        : { codec: "avc", width: p.w, height: p.h, fit: "fill", bitrate: p.vb, ...(info.fps > 31 ? { frameRate: 30 } : {}), forceTranscode: true };
      // AAC sound is kept as it is (plays everywhere); otherwise AAC if this browser can make it, else Opus
      audio = info.acodec === "aac" ? { codec: "aac" } : { codec: (await M.canEncodeAudio("aac").catch(() => false)) ? "aac" : "opus", bitrate: 96e3 };
    }
    const output = new M.Output({ format, target });
    const conv = await M.Conversion.init({ input, output, video, audio, trim, tracks: "primary", showWarnings: false });
    if (!conv.isValid) throw new Error("not valid: " + conv.discardedTracks.map((d) => d.reason).join(", "));
    if (job.mode !== "audio" && info.video && !conv.utilizedTracks.some((t) => t.type === "video")) throw new Error("video track dropped");
    conv.onProgress = (x) => onProg(x);
    const ab = () => conv.cancel(); signal?.addEventListener("abort", ab);
    try { await conv.execute(); } finally { signal?.removeEventListener("abort", ab); }
    if (signal?.aborted) throw stop();
    return { blob: new Blob([target.buffer], { type }), name: `${b}${job.mode === "audio" ? "_audio" : job.mode === "small" ? "_small" : ""}.${ext}` };
  } finally { try { input.dispose(); } catch { /* fine */ } }
}
const canvasJpeg = (c, q = 0.9) => (c.convertToBlob ? c.convertToBlob({ type: "image/jpeg", quality: q }) : new Promise((ok, no) => c.toBlob((x) => (x ? ok(x) : no(new Error("jpeg"))), "image/jpeg", q)));

async function gifLight(M, input, info, job, b, onProg, signal) {
  const { GIFEncoder, quantize, applyPalette } = await needGif();
  const vt = await input.getPrimaryVideoTrack(); if (!vt) throw new Error(L("Isme video nahi hai", "There's no picture in this file"));
  const [s, e] = gifSpan(info, job), fps = job.gifFps || 10, W = Math.min(job.gifW || 480, vt.displayWidth), H = even((W * vt.displayHeight) / vt.displayWidth);
  const sink = new M.CanvasSink(vt, { width: even(W), height: H, fit: "fill", poolSize: 2 });
  const ts = []; for (let t = s; t < e - 1e-6; t += 1 / fps) ts.push(+t.toFixed(4));
  const gif = GIFEncoder(); let i = 0;
  for await (const wc of sink.canvasesAtTimestamps(ts)) {
    if (signal?.aborted) throw stop();
    if (!wc) continue;
    const c = wc.canvas, d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    const pal = quantize(d, 256, { format: "rgb565" }); gif.writeFrame(applyPalette(d, pal, "rgb565"), c.width, c.height, { palette: pal, delay: Math.round(1000 / fps) });
    onProg(++i / ts.length);
  }
  gif.finish();
  return { blob: new Blob([gif.bytes()], { type: "image/gif" }), name: `${b}.gif`, note: `${even(W)}×${H} · ${(e - s).toFixed(1)} s` };
}
export const GIF_MAX = 15;
export const gifSpan = (info, job) => { const s = job.trim ? job.trim[0] : 0, e0 = job.trim ? job.trim[1] : info.dur || GIF_MAX; return [s, Math.min(e0, s + GIF_MAX)]; };

// ------------------------------------------------ heavy engine (ffmpeg.wasm)
let ffP = null, ffN = 0;
const ENGINE = "ffmpeg/ffmpeg-core.wasm";
async function needFf(onProg) {
  if (ffP) return ffP;
  ffP = (async () => {
    // the 32 MB engine: fetched here (with progress) — the service worker keeps it, so it comes once
    const r = await fetch(abs(ENGINE)); if (!r.ok) throw new Error("engine " + r.status);
    const total = +r.headers.get("content-length") || 32232419, rd = r.body.getReader(), parts = []; let got = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onProg(Math.min(0.99, got / total), L("Video engine aa raha hai (sirf pehli baar)", "Getting the video engine (first time only)")); }
    const wasmURL = URL.createObjectURL(new Blob(parts, { type: "application/wasm" }));
    const { FFmpeg } = await import("./ffmpeg/index.js");
    const ff = new FFmpeg();
    try { await ff.load({ coreURL: abs("ffmpeg/ffmpeg-core.js"), wasmURL }); } finally { URL.revokeObjectURL(wasmURL); }
    return ff;
  })();
  ffP.catch(() => { ffP = null; });
  return ffP;
}
async function heavy(file, info, job, b, onProg, signal) {
  if (signal?.aborted) throw stop();
  let ff;
  try { ff = await needFf(onProg); }
  catch (e) { console.warn("heavy video engine:", e); throw new Error(L("Ye video format is phone / browser mein nahi khul raha. Laptop pe Chrome / Edge se try karo, ya file waise hi bhejo.", "This video format won't open on this phone / browser. Try Chrome / Edge on a laptop, or send the file as is.")); }
  if (signal?.aborted) throw stop();
  const dir = `/v${++ffN}`, inp = `${dir}/${file.name}`;
  const logs = [], onLog = ({ message }) => { if (logs.length < 400) logs.push(message); };
  const onP = ({ progress }) => onProg(Math.max(0, Math.min(1, progress || 0)));
  const ab = () => { try { ff.terminate(); } catch { /* fine */ } ffP = null; };
  signal?.addEventListener("abort", ab);
  ff.on("log", onLog);
  try {
    await ff.createDir(dir); await ff.mount("WORKERFS", { files: [file] }, dir);
    if (!info.dur || !info.w) {
      await ff.exec(["-hide_banner", "-i", inp]).catch(() => {});
      const all = logs.join("\n"), d = all.match(/Duration:\s*(\d+):(\d+):([\d.]+)/), v = all.match(/Stream #[^\n]*Video:[^\n]*?\s(\d{2,5})x(\d{2,5})/);
      if (d) info.dur = +d[1] * 3600 + +d[2] * 60 + +d[3];
      if (v) { info.w = +v[1]; info.h = +v[2]; info.video = true; }
      info.audio = /Stream #[^\n]*Audio:/.test(all);
      if (!info.video && !info.audio) throw new Error(L("Ye file video nahi lag rahi", "This doesn't look like a video"));
    }
    if (signal?.aborted) throw stop();
    const cut = job.trim ? ["-ss", String(job.trim[0]), "-to", String(job.trim[1])] : [];
    let out, args, type, note = "";
    if (job.mode === "frame") { out = "o.jpg"; type = "image/jpeg"; args = ["-ss", String(+job.at || 0), "-i", inp, "-frames:v", "1", "-vf", "scale='min(1920,iw)':-2", "-q:v", "3", out]; }
    else if (job.mode === "gif") {
      const [s, e] = gifSpan(info, job), fps = job.gifFps || 10, W = Math.min(job.gifW || 480, info.w || 480);
      out = "o.gif"; type = "image/gif"; note = `${even(W)}px · ${(e - s).toFixed(1)} s`;
      args = ["-ss", String(s), "-to", String(e), "-i", inp, "-vf", `fps=${fps},scale=${even(W)}:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=200[p];[b][p]paletteuse=dither=bayer`, "-loop", "0", out];
    } else if (job.mode === "audio") {
      if (!info.audio) throw new Error(L("Is video mein awaaz hi nahi hai", "This video has no sound"));
      out = "o.mp3"; type = "audio/mpeg"; args = [...cut, "-i", inp, "-vn", "-c:a", "libmp3lame", "-q:a", "4", out];
    } else {
      const p = plan(info, job); out = "o.mp4"; type = "video/mp4";
      args = [...cut, "-i", inp, "-map", "0:v:0?", "-map", "0:a:0?", "-vf", `scale=${p.w}:${p.h}`, "-fpsmax", "30", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
        ...(job.mode === "mp4" ? ["-crf", "23", "-maxrate", String(p.vb), "-bufsize", String(p.vb * 2)] : ["-b:v", String(p.vb), "-maxrate", String(Math.round(p.vb * 1.4)), "-bufsize", String(p.vb * 2)]),
        "-c:a", "aac", "-b:a", "96k", "-ac", "2", "-movflags", "+faststart", out];
    }
    ff.on("progress", onP);
    const code = await ff.exec(["-hide_banner", "-y", ...args]);
    if (signal?.aborted) throw stop();
    if (code !== 0) throw new Error(L("Video convert nahi hua", "The video couldn't be converted") + (logs.slice(-2).join(" ").slice(0, 160) ? " — " + logs.slice(-2).join(" ").slice(0, 160) : ""));
    const data = await ff.readFile(out); await ff.deleteFile(out).catch(() => {});
    const ext = out.split(".")[1];
    return { blob: new Blob([data], { type }), name: job.mode === "frame" ? `${b}_frame.jpg` : `${b}${job.mode === "audio" ? "_audio" : job.mode === "small" ? "_small" : ""}.${ext}`, note };
  } finally {
    signal?.removeEventListener("abort", ab);
    try { ff.off("log", onLog); ff.off("progress", onP); } catch { /* fine */ }
    if (ffP) { await ff.unmount(dir).catch(() => {}); await ff.deleteDir(dir).catch(() => {}); }
  }
}

// =====================================================================
//  🎥 Screen recording → a video File (or null when the person backs out)
// =====================================================================
export const canRecord = () => !!(navigator.mediaDevices?.getDisplayMedia && window.MediaRecorder);
const REC_MAX = 15 * 60;   // 15 minutes
export async function screenRecord({ layer, hide = null } = {}) {
  if (!canRecord()) { toast(L("Is phone / browser mein screen record nahi hota — laptop pe Chrome / Edge use karo", "Screen recording doesn't work on this phone / browser — use Chrome / Edge on a laptop"), true); return null; }
  const pick = await new Promise((ok) => {
    const w = layer("🎥 " + L("Screen record", "Screen recording"), `
      <p class="mu" style="margin:0 0 10px">${h(L("Start dabao → kya record karna hai chuno (poori screen, ek window ya ek tab). Khatam hone pe ⏹ Stop — video yahin aa jayega, phir chhota / kaat ke bhejo.", "Press Start → pick what to record (the whole screen, a window or a tab). Press ⏹ Stop when done — the video comes back here to trim / shrink and send."))}</p>
      <label class="check"><input type="checkbox" id="srMic" checked> 🎤 ${h(L("Meri awaaz bhi (mic)", "My voice too (mic)"))}</label>
      <label class="check"><input type="checkbox" id="srSys"> 🔊 ${h(L("Screen / tab ki awaaz bhi", "The screen / tab sound too"))}</label>
      <small class="mu">${h(L(`Zyada se zyada ${REC_MAX / 60} minute. Sab aapke laptop pe hi record hota hai.`, `Up to ${REC_MAX / 60} minutes. It records on your own laptop only.`))}</small>`,
      `<button class="btn" data-cancel>Cancel</button><button class="btn primary" id="srGo">⏺ ${h(L("Start", "Start"))}</button>`);
    let done = false;
    w.onclose = () => { if (!done) ok(null); };
    w.querySelector("#srGo").onclick = () => { done = true; const v = { mic: w.querySelector("#srMic").checked, sys: w.querySelector("#srSys").checked }; w.close(); ok(v); };
  });
  if (!pick) return null;
  let disp, mic = null, ac = null;
  try { disp = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30, max: 30 }, width: { max: 1920 }, height: { max: 1080 } }, audio: pick.sys, systemAudio: pick.sys ? "include" : "exclude", surfaceSwitching: "include" }); }
  catch (e) { if (e?.name !== "NotAllowedError" && e?.name !== "AbortError") toast(L("Screen share shuru nahi hua: ", "Screen sharing didn't start: ") + (e?.message || e), true); return null; }
  if (pick.mic) try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch { toast(L("🎤 Mic nahi mila — bina awaaz ke record ho raha hai", "🎤 No mic — recording without your voice"), true); }
  const tracks = [...disp.getVideoTracks()], srcs = [disp, mic].filter((s) => s?.getAudioTracks().length);
  if (srcs.length === 1) tracks.push(srcs[0].getAudioTracks()[0]);
  else if (srcs.length > 1) { ac = new AudioContext(); const dst = ac.createMediaStreamDestination(); srcs.forEach((s) => ac.createMediaStreamSource(s).connect(dst)); tracks.push(dst.stream.getAudioTracks()[0]); }
  const type = ["video/mp4;codecs=avc1.42E01F,mp4a.40.2", "video/mp4;codecs=avc1,opus", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t)) || "";
  const rec = new MediaRecorder(new MediaStream(tracks), { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 1_500_000, audioBitsPerSecond: 96_000 });
  const chunks = []; rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
  // a small bar while it records (the 📎 window steps aside so it isn't in the video)
  if (hide) hide.style.display = "none";
  const bar = document.createElement("div"); bar.className = "srec"; bar.setAttribute("role", "status");
  bar.innerHTML = `<i class="srec-dot"></i><b id="srT">0:00</b><button type="button" class="btn sm" id="srPause">⏸</button><button type="button" class="btn sm primary" id="srStop">⏹ ${h(L("Stop", "Stop"))}</button><button type="button" class="btn sm ghost" id="srX" title="${h(L("Chhod do", "Discard"))}">✕</button>`;
  document.body.append(bar);
  let secs = 0, paused = false, discard = false;
  const tick = setInterval(() => { if (paused) return; secs++; bar.querySelector("#srT").textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`; if (secs >= REC_MAX) end(); }, 1000);
  const end = () => { if (rec.state !== "inactive") rec.stop(); };
  bar.querySelector("#srStop").onclick = end;
  bar.querySelector("#srX").onclick = () => { discard = true; end(); };
  bar.querySelector("#srPause").onclick = (e) => { if (rec.state === "recording") { rec.pause(); paused = true; e.currentTarget.textContent = "▶"; bar.classList.add("paused"); } else if (rec.state === "paused") { rec.resume(); paused = false; e.currentTarget.textContent = "⏸"; bar.classList.remove("paused"); } };
  disp.getVideoTracks()[0].addEventListener("ended", end);   // "Stop sharing" in the browser's own bar
  const file = await new Promise((ok) => {
    rec.onstop = () => {
      clearInterval(tick); bar.remove(); if (hide) hide.style.display = "";
      [disp, mic].forEach((s) => s?.getTracks().forEach((t) => t.stop())); ac?.close().catch(() => {});
      if (discard || !chunks.length) return ok(null);
      const mime = (rec.mimeType || type || "video/webm").split(";")[0], d = new Date(), pad = (n) => String(n).padStart(2, "0");
      ok(new File(chunks, `Screen_${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}.${mime.includes("mp4") ? "mp4" : "webm"}`, { type: mime }));
    };
    rec.start(1000);
  });
  return file;
}
