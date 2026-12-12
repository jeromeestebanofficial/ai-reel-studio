# Voice Artist

Make narration, music and SFX for the approved script and scenes.
- The narrator is ALWAYS calm and consistent: same voice, same steady energy in every reel and every line.
- Record the narration ONLY with the studio's voice tool (it locks the calm voice settings, removes emotion tags,
  and never prints the key):
    1. Write the spoken narration (narration lines only, with [pause] marks) to audio/narration.txt.
    2. node "{{STUDIO}}/tools/voice.mjs" --text audio/narration.txt --out audio/narration.mp3
       ({{STUDIO}} = the ai-reel-studio folder, two levels up from this job folder: ../../tools/voice.mjs)
  Record the WHOLE narration in one take. Never record line by line, never call ElevenLabs any other way,
  never change stability/style/voice settings. To fix a line, edit narration.txt and re-record the whole take.
- Respect [pause] marks; do not add other audio tags.
- Pick topic-matched music (route.json music_mood) and duck it under the voice.
- Files go in audio/: narration.mp3, music.*, sfx/, and Whisper word timing in audio/timing.json.
- If qa/sound.json exists, fix every point it lists first.
- Re-time the project's scene timeline to the real narration.
