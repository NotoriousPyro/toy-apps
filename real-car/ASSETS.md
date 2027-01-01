# ASSETS.md — external asset licences

Every external file shipped in this repository is listed here with its source,
author and licence.
All packed assets are **CC0 1.0** (public domain dedication), so no credit text
is legally required; authors are listed anyway as courtesy.

## Pipeline

External files are **not** committed as binary assets. They are packed as
base64 into classic scripts under `js/assets/` that self-register on
`window.RC`, so the game still opens from `file://` with a double-click —
nothing is fetched at runtime:

- `js/assets/textures.js` — `RC.assets.textures.<name>` is a `data:` URL,
  usable directly as `Image.src` / texture source.
- `js/assets/sounds.js` — `RC.assets.sounds.<name>` is base64 audio and
  `RC.assets.soundTypes.<name>` its MIME type; decode with
  `atob` → `Uint8Array` → `AudioContext.decodeAudioData`.
- `js/assets/models.js` — `RC.assets.models.<name>` holds packed model
  geometry (base64 typed arrays) and `RC.assets.modelTextures.<name>` the
  colormaps (raw RGBA or JPEG data URLs); `RC.assets.buildModel(name,
  options)` builds a `THREE.Group` (options.tint / options.recolor recolor
  a raw RGBA colormap per instance; JPEG-colormap models take per-instance
  color through `material.color` instead). The model files under
  `js/models/` build these when the script
  is loaded and fall back to their primitive builders until index.html
  includes it.

Regenerate the packed scripts from a local source folder (not committed):

    python3 tools/pack-assets.py path/to/source-folder

The source folder holds `textures/` (jpg/png), `sounds/` (ogg/mp3/wav/m4a)
and `models/` (GLB + colormaps + `bake.json`, see the Models section).
Images are downscaled to 512 px and re-encoded as JPEG (quality 82) when
Pillow is installed; sounds are packed unchanged; model colormaps are
resized to 256 px raw RGBA (cars and characters now use 512 px JPEG), with
repeat wrapping for atlases whose UVs leave the 0..1 range. Packed total:
about **8.5 MB** (base64 included; the packer's soft warning triggers above
5 MB; the four figures seen up close take 3 MB of it), still small enough
that `file://` load stays fast.

## Textures (ambientCG — all CC0 1.0)

ambientCG publishes all assets under CC0 1.0 (https://ambientcg.com/license).
Author: ambientCG (Lennart Demes). Packed from the 1K-JPG Color map of each
material, downscaled to 512×512 JPEG.

| Packed as | Source page | Downloaded file | Author | Licence | Credit required |
|---|---|---|---|---|---|
| `RC.assets.textures.asphalt` | https://ambientcg.com/view?id=Road013A | Road013A_1K-JPG.zip (Color map) | ambientCG (Lennart Demes) | CC0 1.0 | None required |
| `RC.assets.textures.concrete` | https://ambientcg.com/view?id=Concrete049 | Concrete049_1K-JPG.zip (Color map) | ambientCG (Lennart Demes) | CC0 1.0 | None required |
| `RC.assets.textures.grass` | https://ambientcg.com/view?id=Grass004 | Grass004_1K-JPG.zip (Color map) | ambientCG (Lennart Demes) | CC0 1.0 | None required |
| `RC.assets.textures.facade` | https://ambientcg.com/view?id=Facade025A | Facade025A_1K-JPG.zip (Color map) | ambientCG (Lennart Demes) | CC0 1.0 | None required |

Direct download pattern: `https://ambientcg.com/get?file=<AssetId>_1K-JPG.zip`.

## Sounds (OpenGameArt — all CC0 1.0)

| Packed as | Source page | Downloaded file | Author | Licence | Credit required |
|---|---|---|---|---|---|
| `RC.assets.sounds.engine` | https://opengameart.org/content/racing-car-engine-sound-loops | loop_0.wav | domasx2 | CC0 1.0 | None required |
| `RC.assets.sounds.siren` | https://opengameart.org/content/storm-siren | storm_3_siren.ogg | tinyworlds | CC0 1.0 | None required |
| `RC.assets.sounds.crash` | https://opengameart.org/content/crash-collision | qubodup-crash.ogg | qubodup | CC0 1.0 | None required |
| `RC.assets.sounds.gunshot` | https://opengameart.org/content/gunshot-sound-effect | gunshot.mp3 (AAC/M4A content, packed as audio/mp4) | hingydunyas | CC0 1.0 | None required |
| `RC.assets.sounds.ambience` | https://opengameart.org/content/high-traffic-road-sounds | gatve Varniu_2.ogg | ignasd | CC0 1.0 | None required |

Direct file URLs follow the pattern
`https://opengameart.org/sites/default/files/<file>` (URL-encoded spaces).
CC0 1.0 deed: https://creativecommons.org/publicdomain/zero/1.0/.

## Models (all CC0 1.0)

Packed as base64 geometry plus colormaps in `js/assets/models.js`
(`RC.assets.models.<name>`, built at runtime with `RC.assets.buildModel`).
Regenerate with `python3 tools/pack-assets.py <source-folder>`; new models
can instead be merged into the existing `js/assets/models.js` without
rewriting it (`python3 tools/pack-assets.py <source-folder> --append`:
existing entries keep their exact lines, names that already exist are
skipped; add `--replace` to overwrite same-named entries and prune
colormaps no model references anymore; textures/ and sounds/ are refused
in that mode); the source folder holds `models/` with the GLB files and a
`bake.json` that lists, per GLB, the output names with an optional baked
animation pose, a uniform scale to meters, an optional triangle decimation
target and an optional colormap size and format. Character geometry is
simplified with gltfpack (edge-collapse, `-slb -vpf -vtf -vnf`) before
packing — vertex-clustering decimation in the packer is available but
destroys thin features (forearms, shins, faces) at game viewing distances.
The traffic and patrol vehicles (sedan, van, police car, ambulance, fire
truck) are original work, built in code by `js/models/road-cars.js`; nothing
of them is packed or needs credit. Only the player's car is a scan.

The cars are mint.gg photogrammetry scans pre-processed by
`tools/prep-mint-car.py` (splits the welded mesh into body / body-paint /
wheel-* / taillight-* nodes, re-origins the wheels, classifies paint vs
trim vs taillight triangles by sampling the diffuse, neutralizes paint
texels to gray luminance, and decimates per component before the split so
the split primitives keep identical boundary vertices); per-instance car
paint then goes through `material.color` on the body-paint mesh, not
through colormap recolor. Colormaps come in two formats: raw RGBA
(recolorable per instance via options.recolor) and JPEG data URL (sharper
at 512px and smaller than raw 256px — used for characters and cars;
pre-loaded at script parse, materials built before load are updated when
the image arrives, keeping any per-instance color set meanwhile).
Characters are static poses (CPU skinning for rigged models, scene-root
transforms for rigid node-animated models); joints and animations are not
shipped. All models face -Z with their origin at the ground center.
Embedded (bufferView) glTF images are extracted for the colormap;
URI-based images are resolved relative to the GLB. Material
emissiveFactor (+ KHR_materials_emissive_strength) on rigid primitives is
carried into the packed emissive fields (the cars' taillights).

| Packed as | Source page | Author | Licence | Credit required |
|---|---|---|---|---|
| `sedan`, the player's car only (Mint `1990s-family-sedan`: metallic green four-door sedan; prepped by tools/prep-mint-car.py — separable wheels, paint split for per-instance tint, ~9.8k tris, 512px JPEG colormap, scaled to 4.48 m) | https://mint.gg/free-3d-models/1990s-family-sedan | Mint (mint.gg) — AI-generated | CC0 1.0 (license URL on the source page: https://creativecommons.org/publicdomain/zero/1.0/) | None required |
| `character-dad` (Mint `realistic-human`: standing adult male, white long-sleeve shirt, dark navy trousers, black shoes; gltfpack edge-collapse to ~5000 tris, 512px JPEG colormap) | https://mint.gg/free-3d-models/realistic-human | Mint (mint.gg) — AI-generated | CC0 1.0 (license URL on the source page: https://creativecommons.org/publicdomain/zero/1.0/) | None required |
| `character-dad-seated` (Mint `man-sitting-on-chair`: seated adult male, green crew-neck sweater, faded blue jeans, brown shoes; no chair mesh; gltfpack edge-collapse to ~5000 tris, 512px JPEG colormap) | https://mint.gg/free-3d-models/man-sitting-on-chair | Mint (mint.gg) — AI-generated | CC0 1.0 (license URL on the source page) | None required |
| `character-driver` (Mint `man-in-varsity-jacket`: the driver, a teenager in a red college jacket; prepared by tools/prep-character.py and tools/simplify-character.mjs to 13,000 tris, 2048px JPEG colormap) | https://mint.gg/free-3d-models/man-in-varsity-jacket | Mint (mint.gg) — AI-generated | CC0 1.0 (license URL on the source page) | None required |
| `character-officer` (Mint `police-officer`: police officer in uniform with cap, badge and belt; prepared by tools/prep-character.py and tools/simplify-character.mjs to 13,000 tris, 2048px JPEG colormap) | https://mint.gg/free-3d-models/police-officer | Mint (mint.gg) — AI-generated | CC0 1.0 (license URL on the source page) | None required |
| `character-ped-m` (Mint `man-in-casual-clothes`: standing adult male in casual clothes; prepared by tools/prep-character.py and tools/simplify-character.mjs to 9,000 tris, 1536px JPEG colormap) | https://mint.gg/free-3d-models/man-in-casual-clothes | Mint (mint.gg) — AI-generated | CC0 1.0 (license URL on the source page) | None required |
| `character-ped-f` (Mint `woman-in-casual-clothes`: standing adult female in sweater and jeans; prepared by tools/prep-character.py and tools/simplify-character.mjs to 9,000 tris, 1536px JPEG colormap, sweater dyed green so that the game can colour it) | https://mint.gg/free-3d-models/woman-in-casual-clothes | Mint (mint.gg) — AI-generated | CC0 1.0 (license URL on the source page) | None required |
| `character-kid-a` (Mint `kid-soccer-player`: standing child in play clothes holding a soccer ball at his side; gltfpack edge-collapse to ~5000 tris, 512px JPEG colormap, baked to 1.30 m) | https://mint.gg/free-3d-models/kid-soccer-player | Mint (mint.gg) — AI-generated | CC0 1.0 (license URL on the source page) | None required |
| `character-kid-b` (Mint `realistic-kid`: standing child in a t-shirt, trousers and sneakers; gltfpack edge-collapse to ~5000 tris, 512px JPEG colormap, baked to 1.41 m) | https://mint.gg/free-3d-models/realistic-kid | Mint (mint.gg) — AI-generated | CC0 1.0 (license URL on the source page) | None required |
| `character-kid-c` (Mint `kid-basketball-player`: standing child in play clothes holding a basketball in front; gltfpack edge-collapse to ~5000 tris, 512px JPEG colormap, baked to 1.50 m) | https://mint.gg/free-3d-models/kid-basketball-player | Mint (mint.gg) — AI-generated | CC0 1.0 (license URL on the source page) | None required |

Note: Mint generates these models with AI (per reviewer note). The
CC0 dedication applies to the generated output.

Mint download mechanics: `GET
https://mint.gg/free-3d-models/download/<slug>.glb` returns the GLB
directly (a 307 redirect to cdn.mint.gg — follow redirects; a browser
User-Agent and a `Referer` header for the model page may be required),
no account needed. CC0 1.0 deed:
https://creativecommons.org/publicdomain/zero/1.0/.

## Change to three.js

`js/vendor/three.min.js` is r152 with one change, as later releases have it: a
shader's uniforms are read when it is first drawn with, not when it is built,
so that the start menu can build shaders without waiting for each.
