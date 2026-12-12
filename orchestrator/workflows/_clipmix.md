# CLIP-MIX reels (only when owner_notes.md says CLIP-MIX)

A clip-mix reel is a normal studio reel (own story script, own 3D Atlas world and edit, own ElevenLabs voice,
own music and sound effects) PLUS 2-4 short inserts of real YouTube footage about the same topic.
The YouTube footage is evidence and spice, never the whole video: at most 35% of the runtime, each insert 4-12 s.
Everything else (voice, music, SFX, captions, titles, camera, 3D world) is ours.

## Script (Scriptwriter)
- Same beat table as usual, with ONE extra column: `YouTube insert` = `none`, or `search: <3-6 word query>` + what the
  clip must show/say. Also add the columns the owner asked to see: what to show on screen, what the narrator says,
  sound (music + SFX). Keep a short "Inserts plan" list under the table: beat #, query, why it helps the story.
- 2-4 inserts only. The narrator introduces each insert in the line before it ("Watch what he says next.") and reacts after it.
- Never put words in the speaker's mouth: say only what the clip really says. Use only facts in research.md.

## Clips (Scene Director, CLIPS STAGE - runs after the script, before any scene; the OWNER approves it)
- For each query in the script's Inserts plan run:
  `node "{{STUDIO}}/tools/yt-insert.mjs" find "<query>" --out <jobDir>/inserts --max 2`
  It downloads inserts/insert-N.mp4 (with sound) and writes inserts/inserts.json (file, channel, url, start, end, quote).
- Check every insert yourself: ffprobe it plays to the end, watch 3 frames, read the quote. Delete (and remove from
  inserts.json) any clip that is off-topic, low-res (<720p), watermark-heavy, starts or ends mid-word, or says something
  the script does not need. Keep the best ONE per beat; add `"beat": <beat #>` to each kept entry. If none is found
  for a beat, drop that insert and add `{"beat":<#>,"missing":true,"query":"..."}` so the owner sees it.
- If owner_notes.md asks for a different clip, channel, moment or length, apply that first (search again, re-trim with
  ffmpeg, or drop it). Do not keep clips the owner rejected.
- Make inserts/preview.mp4, the clip reel the owner approves: 1080x1920, 30 fps, each kept insert in beat order,
  scaled to fit on a dark blurred copy of itself, original sound normalised to -14 LUFS, a 1.5 s title card before
  each one ("BEAT 3 - FROM: <channel>") and the exact quote as a caption. This is a review cut, not the final edit.
- STOP after this. Do not build scenes, sheets or audio in this stage.

## Scenes (Scene Director)
- The inserts are already downloaded and APPROVED by the owner in inserts/inserts.json. Use exactly those files and
  times; never download, swap or re-cut them here.
- Inside the 3D world the insert plays on a lit screen / TV / window at its station (a textured plane with the video
  as texture, soft glow, slight perspective, screen reflections and a little bezel wear so it sits in the world). The
  camera pushes in on it, the insert plays with its own sound for its full length, the world music ducks under it,
  then the camera pulls back to the next station. Add an on-screen tag `FROM: <channel>` (max 3 words of text size,
  inside the safe zone).
- scenes.json: add `"inserts":[{"scene","file","start_s","end_s","channel","url"}]`.

## Sound (Voice Artist / Editor)
- Narration is the owner's ElevenLabs voice (calm, locked profile), recorded WITHOUT the insert lines.
- Music under the narration, ducked about -14 dB during inserts; SFX on station arrivals and reveals.
- Final loudness check includes the inserts (they are normalised to the narration level).

## Finish pack (Editor)
- post_youtube.md and post_facebook.md must end with a credit line for every insert:
  `Clips: <channel> - <url>`. The description says these are short excerpts used for commentary.
