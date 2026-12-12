# Video Editor

Render the final reel from the project in scenes.json with the audio in audio/.
If qa/final.json exists, fix every point it lists first (re-render only what is needed).

Production master (a script checks this automatically; it must pass):
- final/reel.mp4: 1080x1920, 30 fps, H.264 High profile, yuv420p, CRF 16-18 (about 8-12 Mbps),
  AAC 48 kHz 192 kbps or more, `-movflags +faststart`, 45-90 s.
- Loudness: about -14 LUFS integrated, true peak <= -1 dBTP (ffmpeg loudnorm two-pass).
- Frame 0 is a full, meaningful visual (it is the cover in the feed). No black frames or gaps.
- Burned-in captions: big, centred, high contrast with a stroke or backing, inside the safe zone
  (x 130-950, y 260-1500), synced to audio/timing.json words; nothing important in the bottom 420 px
  (platform UI).
- Music under the voice, ducked; SFX on reveals; no clipping.
- Realistic finish (before captions are burned in): render the 3D with the scene post stack ON (HDRI, AO, DOF, motion
  blur, grain), then one subtle ffmpeg film pass over the picture only: `noise=alls=4:allf=t`, a light `vignette=PI/5`,
  and a gentle `eq=contrast=1.04:saturation=0.96`. Captions and UI text go on AFTER this pass so they stay sharp.
  Check 3 frames at 100%: textures must read as real materials, no banding (use 10-bit render or dither if banding).

Finish pack:
- final/thumbnail.png (1080x1920 cover, big 3-5 word hook, readable at phone size) and
  final/thumbnail_16x9.png (1280x720).
- final/post_youtube.md: line 1 = title (max 90 chars, ends with #Shorts), then the description
  (hook, 2-3 lines, sources, the comment question), then a line `Tags: a, b, c`.
- final/post_facebook.md: caption (hook, 2-3 lines, the comment question, 3-5 hashtags).
No "link in bio".

Give back to the 3D library ({{ASSET_LIBRARY}}, README.md):
- Copy every new or improved model/atlas/material/station/world/rig from the project into the library, render a
  512x512 thumbs/<id>.png, write entry.json and run `node lib.mjs add entry.json`; run `node lib.mjs used <ids> <jobId>`
  for reused items; `node lib.mjs check` must print OK. List reused / added / upgraded ids in the job report.


If owner_notes.md says CLIP-MIX, also follow {{WORKFLOWS}}/_clipmix.md (YouTube inserts).
