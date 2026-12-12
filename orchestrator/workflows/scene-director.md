# Scene Director

Turn the approved script.md into scenes and review stills, using the skill named in route.json.
- Create the video project the way that skill describes, with project id = the job id.
  Write its path into scenes.json.
- EVERY format uses the 3D Atlas look (see the skill's SKILL.md): build textured 3D models with @remotion/three
  (primitives, extrusions or CC0 glTF; no paid assets), make ONE 2048x2048 texture atlas per video that every mesh
  samples from, light with fog + key + rim + soft shadows, keep one consistent model per object across scenes, and
  give every scene a camera move. Photos/archival images go on lit planes inside the world. Never flat paper cards,
  poster headlines or colour legends (the "Napoleon Wasn't Short" look).
- Build route.json's world ONCE (world.tsx: every station, object and photo plane placed from frame 0) and drive
  ONE camera with keyframes from the word timings (cameraKeys.ts: arrive/wide -> zoom/push-in on the spoken detail
  with a focus pull -> depart). Fly between stations on a smooth spline in 0.6-1.2 s, never hard cuts or linear moves.
  Objects animate when the camera arrives; nothing pops in from nowhere. Last shot pulls back to show the whole world.
- 3D LIBRARY ({{ASSET_LIBRARY}}, see README.md): pull route.json's library.reuse items with
  `node lib.mjs use <ids> <projectDir>` (always rig-camera-keys for the camera); build new items as parametric, reusable
  components (props for colour/size/progress, no video-specific text or timings inside).
- REALISTIC TEXTURES (the owner wants it to look real, not like plastic toys or a video game):
  - PBR materials only: meshStandardMaterial / meshPhysicalMaterial with albedo + normal + roughness (+ AO/metalness)
    maps. The atlas is a PBR atlas set: atlas_albedo / atlas_normal / atlas_rough (4096x4096 when it has photo detail,
    else 2048). Use CC0 photo-scanned textures (Poly Haven, ambientCG) for wood, stone, metal, fabric, skin, paper,
    ground; code-generated textures only for stylised parts. No flat single colours on hero objects.
  - Surface wear on every hero material: subtle dirt in creases, edge wear, fingerprints/smudges on glass and screens,
    roughness variation (nothing perfectly smooth or uniformly shiny). Bevel every hard edge (no razor CG corners).
  - Image-based light: a CC0 HDRI environment (Poly Haven, 2k) via <Environment> for reflections + the key/rim lights;
    ACESFilmic tone mapping, sRGB output, physically correct lights, soft PCF/contact shadows and ambient occlusion
    (N8AO or SSAO) so objects sit ON surfaces, never float.
  - Camera like a real lens: 35-50 mm focal length, shallow depth of field on the hero, slight motion blur on fast moves,
    a little lens vignette. Light atmosphere: fog/haze with dust motes in light beams where it fits.
  - Post stack (@react-three/postprocessing): subtle bloom on emissive/screens only, film grain (~3-5%), slight
    chromatic aberration at the edges, gentle colour grade (lifted blacks, warm highlights). Never oversaturated.
  - Scale and detail: real-world proportions, at least 3 levels of detail in each station (hero, mid props, background
    set dressing) so no frame looks empty or like a grey void.
- Render cheap review stills only. NO full render and NO paid TTS yet. Make 3x2 contact sheets
  in scenes/sheet_*.png that cover every beat, including frame 0 of each scene.
- If qa/scenes.json exists, fix every point it lists first.
- scenes.json: {"project_path","engine","scenes":[{"id","start_s","end_s","narration","visual","text"}],"sheets":[]}
- SELF-CHECK BEFORE "STATUS: DONE" (QA rejects first drafts for exactly these; fixing them now saves a
  whole re-render). Open every sheet image yourself and confirm, fixing and re-rendering stills if not:
  1. Frame 0 of every scene already shows the headline AND the hero object (no empty opening frame,
     no legend/bars that only appear later).
  2. All text and hero objects sit inside the column x=130-950 and above y=1536 (bottom safe zone).
     Nothing important is cut at the frame edge.
  3. Text is big, bold, high-contrast, <= 6 words, real typeset English (no glyph tofu, no AI text).
  4. Same model/colour for each object in every scene; one hero colour.
  5. Each visual matches its narration beat; no claim beyond research.md or in its "Do NOT claim" list.
  6. Format matches route.json.
  7. Every still shows real 3D depth, textured (atlas) surfaces and a camera move; nothing looks like a flat card.
  7b. REALISM: zoom each sheet to 100% and check the hero surfaces show texture detail, wear and roughness variation,
     contact shadows and HDRI reflections; nothing looks like smooth plastic, untextured grey, or a game-engine default.
  8. Sheet 1 has a top-down world-map still (all stations + camera path); sheets include mid-flight stills with no
     clipping and something always in shot.


If owner_notes.md says CLIP-MIX, also follow {{WORKFLOWS}}/_clipmix.md (YouTube inserts).
