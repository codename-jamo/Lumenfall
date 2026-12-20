# v9 models: how to merge them

These are the new teammate avatars and Murk models from WP0–WP3 of `MODELS_BRAINSTORM.md`. They were built in a
copy of the game at v8.6 and now live in `probe/web/src/` (`rig.js`, `avatarModels.js`, `enemyModels.js`, plus the
appended model shaders at the end of `shaders.js`). The preview page is `probe/web/gallery.html` (`src/gallery.js`);
screenshot and measure scripts are in `probe/tools/models/`. Nothing in the game uses them yet. WP4–WP7 (the runtime
integration) are **not done**; this file explains how to do them.

Paths below were written against the old copy (`web/` = `probe/web/`). Later changes: Keeper/Lamplighter spectacles, the Wisp's skull face, a feedback button in the gallery.

## 1. Files

| File | Status | What it is |
|---|---|---|
| `web/src/rig.js` | **new** | `RigBuilder` merges parts into one geometry with a bone index per vertex. `Pose` holds per-bone rot/off/scale and computes 16 `mat4`s. Also primitive builders. |
| `web/src/avatarModels.js` | **new** | The 4 class avatars (`createAvatar`), the snapshot→pose mapping (`deriveAvatarState`), name-tag glyphs and per-class first-person lanterns (`viewmodelLantern`). |
| `web/src/enemyModels.js` | **new** | Wisp, Gloam, Snuffer and Lamp-Eater (`createEnemyModel`), plus elite tier and snapshot-row mapping (`stateFromRow`). |
| `web/src/shaders.js` | **appended** | 4 material factories and 3 shader strings, added at the end. Lines 1–483 are byte-identical to v8.6. |
| `web/gallery.html`, `web/src/gallery.js` | **new** (dev tool) | Model gallery: poses × light × distance, fog toggle, old-vs-new toggle, `window.__gallery` for automation. Uses the same import map as `index.html`. The game never loads it. |
| `shaders.patch` | patch | `diff -u` of `shaders.js` (v8.6 → v9). Apply from the repo root with `patch -p1 < shaders.patch` after renaming `web/` to the repo layout, or just append lines 484+ of the new file. |
| `tools/*.js`, `tools/tile.py` | dev only | Playwright shot, measure and check scripts, plus the contact-sheet tiler. |

To merge, copy `rig.js`, `avatarModels.js` and `enemyModels.js` into `src/`, and apply the `shaders.js` append. Copy
the gallery too if you want it. Nothing else in the game changes until WP4–7.

## 2. shaders.js diff

Append only: no existing shader, uniform or export changed. The full diff is in `shaders.patch` and is reproduced in
the appendix at the end of this file. It adds:

- `RIG_BONES = 16`.
- `RIG_VERT`: the shared vertex shader. Attribute `aRig` = vec3(bone index, smoke-wobble weight, free param). It reads
  `uBones[16]` (mat4) and applies the wobble `uWob * aRig.y` in world space, seeded by `uSeedR`.
- `RIG_ENEMY_FRAG` / `rigEnemyMaterial(glowHex, bones)`: the enemy look. It keeps every uniform of the existing
  `enemyMaterial` (uGlowCol, uFlashE, uLvl, uAlpha, uHot, uRecl, uEye) plus:
  - `uSlot[8]` (vec4 rgb + strength): extra glow slots for the hood void, bell, maw, quills and so on;
  - `uCrawl` (progress, rgb): the Snuffer pole's crawling light;
  - `uErode`: Blazing noise-erosion;
  - `uCool`: on death, glow cools to ash;
  - `uWob`, `uSeedR`, `uBones`.
- `ALLY_FRAG` / `allyMaterial(classHex, bones)`: the friendly look. The body is lit only by its own lantern
  (`uLampPos` world, 4 posterised bands) plus a top light when Lit. It has a class-colour hard rim, unfogged
  class-trim parts, lantern glass `uGlass`, a second glow `uGlow2`, and Murk tendrils for the guttering state
  (`uDown`). **No teal anywhere friendly**; the tendrils are the Murk's own smoke around the player.
- `allyBeamMaterial(classHex)`: the third-person beam. It reuses `BEAM_VERT`, with a class tint warmed toward white,
  `uOn` fade and additive blending.
- `decalMaterial(classHex, mode)`: mode 0 is the beam's ground pool (banded, dust motes), mode 1 is the revive ring
  (`uProg` arc). Uses **normal** blending, because additive yellow over the teal-lit ground turned green.

## 3. Module APIs

### rig.js
```js
new RigBuilder()
  .bone(name, parent|null, pivot[3]) -> index        // max 16 bones; parent by index or name
  .add(geom, { at, rot:[rx,ry,rz] (YXZ), s, bone, col (hex|[r,g,b]), glow (aGlow code), wob (num|fn(v)), p (num|fn(v)), flipNormals })
  .build() -> { geometry, bones, names, tris }
  // primitives: cyl, box, ball, cone, torus, oct, lathe(pts, seg, phi0, phi), limb(a, b, ra, rb, seg), ribbon(len, w0, w1, segs, bend, twist)
new Pose(rig[, mats]) .reset() .rot(b,x,y,z) .off(b,x,y,z) .scl(b,x,y,z) .compute() .aim(b, tipRest, targetLocal, slide, weight) .point(b,x,y,z)
// pose.mats is the Matrix4[16] array that is bound directly as the material's uBones uniform
clamp01, smooth01, approach(cur, target, rate, dt)
```

### avatarModels.js
```js
CLASS_LOOK      // { keeper|lamplighter|arcwright|tinkerer: { name, color, glow2, glyph } }
AVATAR_CLASSES  // ['keeper','lamplighter','arcwright','tinkerer']
createAvatar(cls, { halo = true }) -> {
  root,        // add to scene; you set root.position = (P.x, P.y, P.z) and root.rotation.y = P.yaw (same as the old avatar)
  update(state, dt, camPos) -> out,   // call after positioning root, each frame
  dispose(), mat, beam, beamMat, pool, ring, halo, pose, rig, out
}
out = { lampPos (world Vector3), beamDir (inner-local), poolPos (world), sparks (count to emit at lampPos this frame),
        halo: {x,y,z,size,r,g,b,a} (if you draw halos through fx instead: createAvatar(cls,{halo:false})), tris }
defaultAvatarState(cls) -> state
deriveAvatarState(G, P, mem, out?) -> state   // mem: a per-avatar {} you keep (detects plants/casts)
drawClassGlyph(ctx2d, cls, x, y, size, color)  // flask / flame / bolt / cog, for name tags
viewmodelLantern(cls) -> { L, cuff, glassMat, flameMat, flame, haloY, needle, npivot, update(t, {castT, beam}) }
avatarRig(cls)  // cached geometry, if you want to share or inspect it
```

**State fields and where they come from.** `deriveAvatarState` fills these from a `G.players` entry, which on a
co-op client is the replica that net.js fills.

| state | source | notes |
|---|---|---|
| `cls` | `P.cls` | Falls back to `'lamplighter'`. Class arrives via `m.cls` (net.js:526). |
| `speed` | `P.moving × stats.moveSpeed` | Drives the walk/run cycle. |
| `y` | `P.y` | Jump. |
| `pitch` | `P.pitch` | Aim and beam pitch. |
| `beam` | `P.beamOn` or `P.beam.on`, and `P.state==='up'` | |
| `shut`, `over` | `P.shutT > G.time`, `P.overT > G.time` | Set by applyAbilityRow from r[30]. |
| `heat` | `P.lock ? 1 : P.heat` | |
| `oil` | `P.oil / maxOil` | Low oil makes the lantern sputter and droop. |
| `interact`, `progress` | `P.interact.target.kind`, `P.interact.progress` | **Teammates need WP7 (see below).** net.js `IKINDS`: `street`, `house`, `beacon`, `revive`, `restore`, `pickup`. `revive`/`pickup` kneel; `street` raises the Lamplighter's pole to the lamp head; every other kind (and `street` for other classes) holds the lantern up high. |
| `plantT` | Time since `P.lamps` dropped | Plant pose. |
| `castT`, `castSlot` | Time since a cooldown in `P.cd` jumped up | Class cast pose (flask throw, pole flare, arc thrust, crank). |
| `down`, `out`, `downF`, `revive` | `P.state`, `1 - P.downT/coop.downTime`, `P.reviveP` | Downed means lying down, lantern dropped and guttering, tendrils, revive ring. |
| `lvl` | **you set it**: `sample(G, P.x, P.z, 0, P).level` | Exclude their own glow if its light source `ref === P`. Otherwise use `levelAt`. |
| `recl` | `reclaimedUnder(G, P.x, P.z)` | Optional. |
| `flash` | Hit flash 0..1 | Optional. |
| `beamRange`, `beamHalf` | `stats.beamRange`, `stats.beamHalfAngle` | |

### enemyModels.js
```js
ENEMY_TYPES, GLOW, DEATH_TIME = { wisp: .6, gloam: 1.0, snuffer: 1.15, lampEater: 2.6 }
F = { BEAMED:1, SURGE:2, DEAD:4, PHASE2:8, GUTTER:16, STRIKE:32, PINNED:64 (new), ELITE:128 (new) }
enemyState(type) -> state    // { type, state, sp, hp, lvl, rise, flags, scale, tier, x, y, z, yaw, flash, deadT,
                             //   snuffX, snuffZ, snuffHigh, snuffF, snuffCol, lampX, lampZ, speed }
createEnemyModel(type, { tier }) -> { mesh, mat, pose, rig, update(state, dt, camPos) -> events[], dispose(), deathTime, tris }
stateFromRow(row, ETYPES, ESTATES, out?) -> state   // a co-op snapshot row (net.js m.E)
enemyRig(type, tier)  // cached geometry
```
- `update` sets `mesh.position`, `rotation.y`, `scale` (elites ×1.15) and every uniform that `enemyVisual` sets today,
  **except** `uRecl` and Hunter's Eye `depthTest`. The caller still sets those.
- Death is driven by `flags & DEAD` and `state.deadT`. The model plays its own death (wisp: pops; gloam: furnace cools to ash and
  collapses; snuffer: robe empties, pole falls, bell rings once; boss: quills pop one by one, body slumps). Remove the mesh once `deadT >= model.deathTime`.
- `events` are one-shot effects to spawn, in world space: `{k, x, y, z, n}`.

| k | When | Suggested fx/audio |
|---|---|---|
| `slam` | Gloam/Lamp-Eater strike lands | `fx.puff` + `fx.groundArc` ring + thud |
| `quill` | Boss quill pops out on death (n = 12) | `fx.sparks` + glass tink |
| `puff` | Gloam collapses | `fx.puff` |
| `sparks` | Wisp pops; Phase 2 quill sparks | `fx.sparks` |
| `ember` | Elite trail, ~6/s | small `fx.sparks`, orange |
| `bell` | Snuffer's bell on death | bell sfx |

- **Lamp-Eater quills** show health and phase: 6 quills, one goes dark per 1/6 of HP. The lit ones are teal-white
  (it is Murk); in Phase 2 they burn hot amber and shed `sparks` events. On death they pop out one by one (`quill`
  events), then the body slumps.

## 4. Integration, step by step

### WP4 — `avatars.js` (teammates)
1. Imports: `createAvatar, deriveAvatarState, drawClassGlyph, CLASS_LOOK` from `./avatarModels.js`; `sample` from
   `./light.js`.
2. `make(P)`:
   - Replace the cone, sphere, hat and lamp group with `const av = createAvatar(P.cls || 'lamplighter')`.
   - Add `av.root` to the scene.
   - Keep the name tag and oil arc. Colour them with `CLASS_LOOK[cls].color`, not `P.color`; the lobby slot colour
     can stay as a small dot if you want.
   - In `nameSprite`, call `drawClassGlyph(g, cls, 30, 32, 26, color)` left of the name.
   - Store `{ av, mem: {}, st: null, cls }`.
3. `update(G, dt)`, per teammate:
   - If `P.cls !== A.cls`, the class changed (lobby). Dispose and remake.
   - `A.av.root.position.set(P.x, P.y || 0, P.z); A.av.root.rotation.y = P.yaw;`
   - `A.st = deriveAvatarState(G, P, A.mem, A.st || undefined);`
   - `A.st.lvl = sample(G, P.x, P.z, 0, P).level;`
   - `const out = A.av.update(A.st, dt, G.camera.position);`
   - `if (out.sparks) G.fx.sparks(out.lampPos.x, out.lampPos.y, out.lampPos.z, out.sparks, …)` (use the fx call
     player.js uses for overcharge).
   - **Delete** the old downed tilt, the bob, the halo colour switch (`'#5fd3c4'`, which was teal on a friendly) and
     the beam scaling. The model does all of these now.
   - Name tag: `y = st.down ? 1.1 : 2.25` (the hats are taller now).
4. `clear()` and removal: `scene.remove(A.av.root); A.av.dispose()`.
5. The old far-distance fallback ("just a glowing light") is gone. The beam cone, ground pool and halo are what you
   see at 35 m. Below 35 m the smoke wobble turns on (`uWob`), so there is no separate LOD mesh.

### WP5 — `enemies.js`
1. `spawnEnemy(G, type, x, z, tier = 0)`:
   - `const model = createEnemyModel(type, { tier }); e.model = model; e.mesh = model.mesh; e.mat = model.mat; e.tier = tier; e.st = enemyState(type);`
   - Keep `mesh.position.set(x, -2, z)`. Drop `buildGeo` and the `geos` cache, or keep it as a fallback behind a flag
     for one release.
2. `enemyVisual(G, e, dt, mirrored, guttering)`: keep the Hunter's Eye `depthTest` block at the top, and set
   `e.mat.uniforms.uRecl`. Replace the rest with:
   ```js
   const s = e.st;
   s.state = e.state; s.x = e.x; s.z = e.z; s.y = e.type === 'wisp' ? e.y : 0; s.yaw = e.yaw;
   s.hp = Math.max(0, e.hp) / e.maxHp; s.lvl = e.lvl; s.rise = e.rise; s.scale = e.scale; s.flash = e.flash;
   s.sp = e.state === 'windup' ? 1 - Math.max(0, e.windEnd - e.t) / e.D.windup
        : e.state === 'tell' ? 1 - Math.max(0, e.tellEnd - e.t) / e.D.tellTime
        : e.state === 'lampTell' ? 1 - Math.max(0, e.tellEnd - e.t) / e.tellDur : 0;   // (same as net.js host row)
   s.flags = (e.beamed||mirrored ? 1 : 0) | (e.surge ? 2 : 0) | (e.dead ? 4 : 0) | (e.phase2 ? 8 : 0) | (guttering ? 16 : 0)
           | ((e.strikeT||0) > 0 ? 32 : 0) | (e.pinned ? 64 : 0) | (e.tier ? 128 : 0);
   s.deadT = e.dead ? e.deadT : 0;
   if (e.type === 'snuffer' && e.target) { s.snuffX = …; s.snuffZ = …; s.snuffHigh = e.target.kind === 'street'; s.snuffF = …; }  // same values net.js pushes
   if (e.type === 'lampEater') { const l = e.state === 'drink' ? e.drinkLamp : e.lungeLamp; s.lampX = l ? l.x : null; s.lampZ = l ? l.z : null; }
   for (const ev of e.model.update(s, dt, G.camera.position)) enemyEvent(G, ev);   // new helper: table in §3
   ```
   Then **remove** the lines in `updateEnemies` that set `e.mat.uniforms.uGlowCol` for the Lamp-Eater (enemies.js:647).
   The model does that now.
3. Dissolve in `updateEnemies` (enemies.js:317–324): replace the alpha/flash/y code with a call to
   `enemyVisual(G, e, dt)` while dead, so the model plays its death.
   - Remove when `e.deadT >= e.model.deathTime`, using `DEATH_TIME[type]` instead of `DATA.enemies.dissolveTime`.
   - **Gameplay note:** the corpse no longer blocks anything, but deaths now last 0.6–2.6 s instead of 0.6 s. If some
     code counts `G.enemies.length` as "alive", it must skip `e.dead` (most of it already does).
4. Disposal (`clearEnemies`, the removal above): `G.scene.remove(e.mesh); e.model.dispose()`.
5. Elite and pinned are **visual only** in this package:
   - Spawn elites with `tier = 1` wherever the director decides.
   - Set `e.pinned = true` while a Snuffer is held. The pose is: robe pinned flat back, pole dropped low, hood void
     flickering.
   - Neither mechanic exists in v8.6.

### WP6 — `player.js` Viewmodel
1. In `Viewmodel` constructor (player.js:418+), after building `g`:
   - `const V = viewmodelLantern(G.player.cls || 'lamplighter');`
   - Replace everything added to `L` (handle, cap, capRing, glass, flame, bars, base, foot, gauge, needle) with
     `L.add(...V.L.children)`.
   - Set `this.glassMat = V.glassMat; this.flameMat = V.flameMat; this.flame = V.flame; this.needle = V.needle;`
   - Add `V.cuff` at the cuff's place: copy `cuff.quaternion`/`position`, then remove the old brass cuff.
   - `this.halo.position.y = V.haloY`.
   - Keep `this.vmx = V`.
2. In `update`: `this.vmx.update(this.t, { castT: G.time - (lastCastAt ?? -99), beam: P.beamOn })`.
3. The constructor needs the class. Either pass `cls` into `new Viewmodel(camera, cls)`, or add `setClass(cls)` that
   rebuilds `L`'s children. The class can change in the lobby before the run starts.
4. Tri counts per class: keeper 1232, lamplighter 756, arc-wright 1704, tinkerer 820. Mesh counts: 12 / 16 / 19 / 23.
   This is the same order as v8.6 (one MeshBasicMaterial per part, all in one small scene). Merge later if draws
   matter.

### WP7 — `net.js`
1. **Teammates' interact**:
   - In the snapshot apply (net.js:458), move the `P.interact = …` line out of `if (P === G.player)` so every player
     replica gets `{ target:{kind}, progress }`. Keep the position snap only for the local player.
   - Teammates then show relight/revive/pickup poses. The local player's prompts are unaffected, because the HUD
     reads `G.player`.
2. **Enemy flags**:
   - Host row (net.js:342): add `| (e.pinned ? 64 : 0) | (e.tier ? 128 : 0)`.
   - I recommend flags over appending a `tier` field. The extras after index 11 vary by type, so an appended field
     has no fixed index.
   - `stateFromRow` already reads `tier` from flag 128.
3. **Client spawn** (net.js:572): `spawnEnemy(G, ETYPES[r[1]], r[2], r[3], r[9] & 128 ? 1 : 0)`.
4. **Client drawEnemy** (net.js:585+):
   - Keep the fx tells (gloam arcs, snuffer tether, lamp-eater tether).
   - Before `enemyVisual`, set `e.pinned = !!(r[9] & 64)`, and fill `e.st.snuffX/Z/High/F` from r[12..15] and
     `e.st.lampX/Z` from r[12..13]. Or simply call `stateFromRow(r, ETYPES, ESTATES, e.st)`, then copy the
     interpolated `e.x/e.z/e.yaw` over its x/z/yaw.
   - Replace the client dissolve block (net.js:589–597) with the same `deathTime` rule as WP5.3.
   - Remove the client's Lamp-Eater `uGlowCol` line (net.js:609).
5. Bump the protocol version if net.js has one. The flags are backward-compatible bits: old clients ignore 64 and 128.

## 5. Measured budgets

Measured in the gallery with `__gallery.measure()`: each model rendered alone, counting `renderer.info` calls and
triangles. "Rig tris" is the merged geometry.

| Model | v9 tris | v9 draws | v8.6 tris | v8.6 draws |
|---|---|---|---|---|
| Keeper | 1122 | 1 (5 with beam lit) | 510 | 10 (11) |
| Lamplighter | 912 | 1 (5) | 510 | 10 (11) |
| Arc-wright | 1181 | 1 (5) | 510 | 10 (11) |
| Tinkerer | 1190 | 1 (5) | 510 | 10 (11) |
| Wisp / elite | 300 / 394 | 1 | 200 | 1 |
| Gloam / elite | 878 / 972 | 1 | 436 | 1 |
| Snuffer / elite | 520 / 614 | 1 | 172 | 1 |
| Lamp-Eater | 2250 | 1 | 592 | 1 |

"With beam lit" adds the beam cone (double-sided transparent, so two passes), the ground pool and the halo sprite.
The revive ring adds one more draw while guttering. All four avatars are under the 1.2k budget, the boss is under 3k,
and every creature is one draw.

## 6. Risks and notes

- **Vertex uniforms.** 16 mat4 = 64 vec4, plus about 10 others. The WebGL1 minimum is 128 vec4 and WebGL2 is 256, so
  this is fine everywhere three r187 runs. Don't raise `RIG_BONES` past about 24.
- **Bone scheme deviates from the brainstorm.** The brainstorm suggested `uPose[8]` as a vec4 per part (pivot y/z +
  angles). That cannot express x-offset limbs (arms, legs), a hierarchy (forearm under arm under chest) or scale.
  The CPU computes full mat4s instead; that costs about 16 matrix multiplies per model per frame, negligible.
- **DoubleSide on enemy materials.** Needed for ribbons and robes. Overdraw is small at these sizes.
- **Ally materials are not fog-free.** The class trim is unfogged on purpose, so class reads at 35 m.
- **The game's own ground rings.** The light system draws a **teal cut-off ring** under a downed player (their
  light counts as cut, `cCut`). That is light.js/world rendering, not this model. It contradicts "never teal for
  friendly things" next to the warm revive ring. Change the downed player's ring colour in the light/ring shader
  when doing WP4.
- **Old halo turned teal when downed** (avatars.js `'#5fd3c4'`). WP4 deletes it.
- **Client speed estimate.** Rows have no velocity, so the enemy walk cycle uses a smoothed position delta. On
  snapshot jitter that can stutter. Pass `state.speed` if you have it.
- **Deaths last longer** (up to 2.6 s for the boss). See WP5.3. Anything that counts live enemies must skip `dead`.
- **Elite tier is fixed at creation.** A row whose tier changes needs the model recreated; not expected in play.
- **Classes outside the 4.** `createAvatar` falls back to the Lamplighter look. The Tinkerer key is `'tinkerer'`;
  match it to whatever id the Tinkerer branch uses.
- **SwiftShader** (CI shots) renders the gallery at about 1 fps at DPR 2. On real GPUs it is trivial: 4 avatars plus
  about 20 enemies is about 25 draws, versus about 60 in v8.6.
- **`uWob` LOD.** The smoke wobble switches off beyond 35 m (a pop is possible exactly at 35 m, but it is invisible
  at that size).

## Appendix: shaders.js diff

```diff
--- a/web/src/shaders.js	2026-12-20 21:23:37.712115908 +0000
+++ b/web/src/shaders.js	2026-12-20 21:51:46.262611740 +0000
@@ -481,3 +481,181 @@
   g.setIndex(idx);
   return g;
 }
+
+// ================================================================================================================
+// v9 MODELS (rig.js, avatarModels.js, enemyModels.js): a rigid "bone id" rig without skinning. Every vertex carries
+// aRig = (bone index, smoke wobble weight, free parameter). The vertex shader multiplies it by uBones[bone] (a pose
+// built on the CPU, hierarchy included), so one creature or one avatar body stays ONE draw. Nothing above changes.
+// aGlow codes (enemies): 0 body, 1 glow (uGlowCol), 2.0-2.9 watcher eye pair k (lit by uEye, blinks staggered),
+// 3..10 glow slot k-3 (uSlot[k-3]: rgb, strength), 11 "crawl" glow (lit where the aRig.z param < uCrawl.x).
+// aGlow codes (allies): 0 body (lit by its own lantern), 1 lantern glass/flame (uGlass), 2 class trim (unfogged),
+// 3 second glow (uGlow2), 4 Murk tendril (teal-black smoke, shown by uDown).
+// ================================================================================================================
+export const RIG_BONES = 16;
+const RIG_VERT = /* glsl */`
+#define NB ${RIG_BONES}
+attribute float aGlow; attribute vec3 aRig;
+uniform mat4 uBones[NB];
+uniform float uWob; uniform float uTime; uniform float uSeedR;
+varying vec3 vW; varying vec3 vC; varying float vG; varying vec3 vN; varying vec3 vL; varying float vP;
+void main(){
+  mat4 B = uBones[int(aRig.x + 0.5)];
+  vec3 p = position;
+  if (aRig.y > 0.0) { // smoke ribbons / tails: a slow noisy wave, stronger toward the tip (weight in aRig.y)
+    float ph = uTime * 3.1 + position.y * 3.7 + position.x * 2.3 + position.z * 1.9 + uSeedR * 6.28;
+    float a = aRig.y * uWob;
+    p += vec3(sin(ph) * 0.07, sin(ph * 1.3 + 0.7) * 0.025, cos(ph * 0.83 + 1.7) * 0.07) * a;
+  }
+  vec4 w = modelMatrix * (B * vec4(p, 1.0));
+  vW = w.xyz; vC = color; vG = aGlow; vL = position; vP = aRig.z;
+  vN = normalize(mat3(modelMatrix) * (mat3(B) * normal));
+  gl_Position = projectionMatrix * viewMatrix * w;
+}`;
+const RIG_ENEMY_FRAG = COMMON + /* glsl */`
+uniform vec3 uGlowCol; uniform float uFlashE; uniform float uLvl; uniform float uAlpha; uniform float uHot; uniform float uRecl; uniform float uEye;
+uniform vec4 uSlot[8]; uniform vec4 uCrawl; uniform float uErode; uniform float uSeedR; uniform float uCool;
+varying vec3 vW; varying vec3 vC; varying float vG; varying vec3 vN; varying vec3 vL; varying float vP;
+void main(){
+  vec3 N = normalize(vN);
+  float rim = 1.0 - abs(dot(N, normalize(uCam - vW)));
+  vec3 body = vC * (0.6 + 0.3 * uLvl) * (1.0 - 0.75 * uEye);
+  if (uLvl > 1.5) body = mix(body, cLit * 0.7, step(0.62, rim) * 0.8);
+  if (uLvl > 2.5) body = mix(body, cBlaze, step(0.55, rim));
+  if (uLvl < 1.5) body = mix(body, vec3(0.184, 0.431, 0.4), step(0.7, rim) * 0.6 * (1.0 - uEye));
+  body = mix(body, applyFogR(body, vW, uLvl, uRecl), 0.92);
+  // which glow, how strong
+  float g = 0.0; vec3 gc = uGlowCol * (1.0 + uHot + uEye * 0.6);
+  float code = vG;
+  if (code > 0.5 && code < 1.5) g = 1.0;
+  else if (code >= 1.5 && code < 2.95) {
+    float k = (code - 2.0) * 10.0;
+    float blink = step(0.94, sin(uTime * (0.55 + 0.17 * k) + k * 2.3 + uSeedR * 20.0));
+    g = clamp(uEye, 0.0, 1.0) * (1.0 - blink); gc = uGlowCol * (1.2 + 0.2 * k);
+  } else if (code >= 2.95 && code < 10.95) {
+    vec4 S = uSlot[int(code - 3.0 + 0.5)];
+    gc = S.rgb * max(1.0, S.a); g = clamp(S.a, 0.0, 1.0);
+  } else if (code >= 10.95) {
+    float e = uCrawl.x;
+    g = 1.0 - smoothstep(e - 0.03, e + 0.03, vP);
+    gc = uCrawl.yzw * (1.0 + 1.6 * (1.0 - smoothstep(0.0, 0.1, abs(vP - e))));
+  }
+  gc = mix(gc, vec3(0.32, 0.3, 0.28) * (0.6 + 0.3 * uLvl), uCool * step(code, 1.5)); // death: the main glow cools to ash
+  gc = mix(gc, applyFog(gc, vW, uLvl), 0.12);
+  vec3 col = mix(body, gc, g);
+  // Blazing: the body's edges erode and smoke off (noise discard with a hot edge)
+  if (uErode > 0.0 && g < 0.5) {
+    float n = vnoise(vL.xy * 7.0 + vec2(uTime * 1.7, -uTime * 2.3) + uSeedR * 13.0) * 0.6 + vnoise(vL.zy * 13.0 - uTime * 2.0) * 0.4;
+    float th = uErode * (0.2 + 0.8 * rim);
+    if (n < th) discard;
+    if (n < th + 0.07) col = cBlaze;
+  }
+  col = mix(col, vec3(1.0, 0.95, 0.8), uFlashE * max(step(0.55, rim), g));
+  if (uAlpha < 1.0 && hash12(gl_FragCoord.xy) > uAlpha) discard;
+  gl_FragColor = vec4(col, 1.0);
+}`;
+const ALLY_FRAG = COMMON + /* glsl */`
+uniform vec3 uClassCol; uniform vec3 uLampPos; uniform float uLampK; uniform vec3 uGlass; uniform vec3 uGlow2;
+uniform float uLvl; uniform float uRecl; uniform float uFlashE; uniform float uAlpha; uniform float uDown;
+varying vec3 vW; varying vec3 vC; varying float vG; varying vec3 vN; varying vec3 vL; varying float vP;
+void main(){
+  vec3 N = normalize(vN);
+  vec3 V = normalize(uCam - vW);
+  if (dot(N, V) < 0.0) N = -N;                       // double-sided parts (coat tails, cape) light from the seen side
+  float rim = 1.0 - dot(N, V);
+  // lit by its own lantern: a fake point light, posterised into flat bands like the ground
+  vec3 Ld = uLampPos - vW; float d = length(Ld);
+  float att = clamp(1.0 - d / 2.6, 0.0, 1.0); att *= att;
+  float ndl = max(0.0, dot(N, Ld / max(d, 1e-3))) * 0.75 + 0.25;
+  float lamp = floor(att * ndl * uLampK * 4.0 + 0.35) / 4.0;
+  vec3 col = vC * (0.62 + 0.3 * uLvl);
+  col += vC * uClassCol * lamp * 2.6 + uClassCol * lamp * 0.1;
+  if (uLvl > 1.5) col += vC * cLit * 0.55 * step(0.35, N.y);  // world light from above when standing in Lit
+  if (uLvl > 2.5) col = mix(col, cBlaze * 0.8, step(0.6, rim) * 0.6);
+  // a warm rim in the class colour: reads against the teal smog (never teal itself)
+  col = mix(col, uClassCol * 0.8, step(0.8, rim) * 0.7);
+  col = mix(col, applyFogR(col, vW, max(uLvl, 1.0), uRecl), 0.8);
+  float code = vG;
+  if (code > 0.5 && code < 1.5) col = mix(uGlass, applyFog(uGlass, vW, 2.5), 0.08);
+  else if (code > 1.5 && code < 2.5) col = mix(uClassCol * 0.95, applyFog(uClassCol * 0.95, vW, 2.0), 0.3);
+  else if (code > 2.5 && code < 3.5) col = mix(uGlow2, applyFog(uGlow2, vW, 2.5), 0.1);
+  else if (code > 3.5) {
+    vec3 t = mix(vec3(0.015, 0.045, 0.05), vec3(0.17, 0.42, 0.39), step(0.55, rim));
+    col = applyFogR(t, vW, 0.0, 0.0);
+    if (hash12(gl_FragCoord.xy + 3.1) > uDown * (1.0 - smoothstep(0.6, 1.0, vP))) discard;
+  }
+  col = mix(col, vec3(1.0, 0.45, 0.25), uFlashE * step(0.5, rim));
+  if (uAlpha < 1.0 && hash12(gl_FragCoord.xy) > uAlpha) discard;
+  gl_FragColor = vec4(col, 1.0);
+}`;
+function boneArray() { const a = []; for (let i = 0; i < RIG_BONES; i++) a.push(new THREE.Matrix4()); return a; }
+// a rigged Murk body: the enemy look (soot cut-out, teal rim in Dark, amber in Lit, eroding in Blazing) + glow slots
+export function rigEnemyMaterial(glowHex, bones = boneArray()) {
+  const own = {
+    uGlowCol: { value: new THREE.Color(glowHex) }, uFlashE: { value: 0 }, uLvl: { value: 0 }, uAlpha: { value: 1 }, uHot: { value: 0 },
+    uRecl: { value: 0 }, uEye: { value: 0 }, uBones: { value: bones }, uWob: { value: 1 }, uSeedR: { value: Math.random() },
+    uSlot: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, 0)) }, uCrawl: { value: new THREE.Vector4(0, 1, 1, 1) },
+    uErode: { value: 0 }, uCool: { value: 0 },
+  };
+  return new THREE.ShaderMaterial({ uniforms: { ...U, ...own }, vertexShader: RIG_VERT, fragmentShader: RIG_ENEMY_FRAG, vertexColors: true, side: THREE.DoubleSide });
+}
+// a rigged lamplighter body: lit by its own lantern (uLampPos, world space), class-colour rim, fogs like the world
+export function allyMaterial(classHex, bones = boneArray()) {
+  const c = new THREE.Color(classHex);
+  const own = {
+    uClassCol: { value: c }, uLampPos: { value: new THREE.Vector3() }, uLampK: { value: 1 }, uGlass: { value: c.clone() },
+    uGlow2: { value: c.clone() }, uLvl: { value: 0 }, uRecl: { value: 0 }, uFlashE: { value: 0 }, uAlpha: { value: 1 }, uDown: { value: 0 },
+    uBones: { value: bones }, uWob: { value: 1 }, uSeedR: { value: Math.random() },
+  };
+  return new THREE.ShaderMaterial({ uniforms: { ...U, ...own }, vertexShader: RIG_VERT, fragmentShader: ALLY_FRAG, vertexColors: true, side: THREE.DoubleSide });
+}
+// a teammate's beam seen from outside: the viewmodel beam's soft cone, tinted by the class colour
+const ALLY_BEAM_FRAG = /* glsl */`
+uniform float uOn; uniform float uTimeB; uniform vec3 uTint; uniform float uInner;
+varying vec2 vUv; varying vec3 vNv; varying vec3 vPv;
+void main(){
+  float along = 1.0 - vUv.y;
+  float face = abs(dot(normalize(vNv), normalize(-vPv)));
+  float a = pow(along, 1.3) * mix(0.35, 1.0, face * face) * smoothstep(1.0, 0.9, along);
+  float streak = 0.8 + 0.2 * sin(vUv.x * 50.0 + uTimeB * 7.0);
+  vec3 col = mix(mix(uTint, vec3(1.0, 0.86, 0.7), 0.4), mix(uTint, vec3(1.0, 0.97, 0.9), 0.65), along * along);
+  gl_FragColor = vec4(col * streak, a * (uInner > 0.5 ? 0.6 : 0.5) * uOn);
+}`;
+export function allyBeamMaterial(classHex) {
+  return new THREE.ShaderMaterial({
+    uniforms: { uOn: { value: 0 }, uTimeB: U.uTime, uTint: { value: new THREE.Color(classHex) }, uInner: { value: 0 } },
+    vertexShader: BEAM_VERT, fragmentShader: ALLY_BEAM_FRAG, transparent: true, depthWrite: false,
+    blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
+  });
+}
+// ground decals in the class colour: 0 = the beam's pool of light (an ellipse, flat bands), 1 = revive ring (progress arc)
+const DECAL_VERT = /* glsl */`
+varying vec2 vUv;
+void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
+const DECAL_FRAG = /* glsl */`
+uniform vec3 uCol; uniform float uA; uniform float uMode; uniform float uProg; uniform float uT;
+varying vec2 vUv;
+float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
+void main(){
+  vec2 q = vUv * 2.0 - 1.0; float r = length(q);
+  float a;
+  if (uMode < 0.5) {
+    float core = 1.0 - smoothstep(0.0, 1.0, r);
+    a = (floor(core * 3.0 + 0.6) / 3.0 * 0.85 + core * 0.15) * 1.25;      // three flat bands, soft at the rim
+    float mote = step(0.985, h(floor(vUv * 26.0) + floor(uT * 3.0))) * core; // dust motes in the light
+    a += mote * 0.6;
+  } else {
+    float ang = atan(q.x, -q.y) / 6.2831853 + 0.5;
+    float band = 1.0 - smoothstep(0.05, 0.09, abs(r - 0.85));
+    float dash = step(0.45, fract(ang * 24.0 - uT * 0.5));
+    a = band * (ang < uProg ? 1.0 : 0.55 * dash);
+  }
+  if (a <= 0.01 || r > 1.0) discard;
+  // normal blending (not additive): a warm class colour must stay warm over the teal smog (additive yellow turns green)
+  gl_FragColor = vec4(mix(uCol, vec3(1.0, 0.97, 0.9), 0.35 * a), clamp(a * uA, 0.0, 0.85));
+}`;
+export function decalMaterial(classHex, mode = 0) {
+  return new THREE.ShaderMaterial({
+    uniforms: { uCol: { value: new THREE.Color(classHex) }, uA: { value: 1 }, uMode: { value: mode }, uProg: { value: 0 }, uT: U.uTime },
+    vertexShader: DECAL_VERT, fragmentShader: DECAL_FRAG, transparent: true, depthWrite: false,
+  });
+}
```
