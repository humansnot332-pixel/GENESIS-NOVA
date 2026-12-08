Heavy video engine for the 📎 Files window (vtools.js). Loaded only when a video's format can't be opened by the browser itself.

  index.js, classes.js, const.js, errors.js, types.js, utils.js, worker.js
      @ffmpeg/ffmpeg 0.12.15 (ESM build) — MIT — https://github.com/ffmpegwasm/ffmpeg.wasm
  ffmpeg-core.js, ffmpeg-core.wasm
      @ffmpeg/core 0.12.10 (ESM, single thread) — FFmpeg built for WebAssembly, GPL-2.0-or-later
      Source: https://github.com/ffmpegwasm/ffmpeg.wasm (tag v0.12.10) and https://ffmpeg.org

Unchanged copies of the npm packages. The service worker keeps this folder in its own cache (gnova-vendor-ffmpeg-0.12.10),
so a CRM deploy does not download the 32 MB engine again.
