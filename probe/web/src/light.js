// Gameplay light field. The ground/wall shader (shaders.js, lightField) implements the SAME rule,
// so what you see on the cobbles is exactly what the game uses.
//
// Sources: G.lights = [{x, z, lit, dim, player:bool, kind, ref}]. Index 0 is always the player's glow.
// Beam:    G.beam = {on, ox, oz, dx, dz, range, cos} (a Lit cone owned by the player).
// Rule (BlazingRule.cs): highest band wins; Lit from 2+ different owners = Blazing.
// The player's glow and beam share one owner. Each world light is its own owner.

export const DARK = 0, DIM = 1, LIT = 2, BLAZING = 3;
export const LEVEL_NAMES = ['Dark', 'Dim', 'Lit', 'Blazing'];

export function inBeam(beam, x, z, pad = 0) {
  if (!beam || !beam.on) return false;
  const dx = x - beam.ox, dz = z - beam.oz;
  const l = Math.sqrt(dx * dx + dz * dz);
  if (l > beam.range + pad) return false;
  if (l < 0.3 + pad) return true;
  // widen by the target's radius so big enemies are easier to hit
  const c = (dx * beam.dx + dz * beam.dz) / l;
  const padAngle = pad > 0 ? Math.atan(pad / l) : 0;
  return Math.acos(Math.min(1, Math.max(-1, c))) <= Math.acos(beam.cos) + padAngle;
}

// Returns {level, worldLit, playerLit, highest}. opts.pad widens beam test; opts.exclude skips one source ref.
const _res = { level: 0, worldLit: 0, playerLit: false, highest: 0 };
export function sample(G, x, z, pad = 0, exclude = null) {
  let highest = DARK, worldLit = 0, playerLit = false;
  const L = G.lights;
  for (let i = 0; i < L.length; i++) {
    const s = L[i];
    if (exclude && s.ref === exclude) continue;
    const dx = x - s.x, dz = z - s.z;
    const d2 = dx * dx + dz * dz;
    if (d2 <= s.lit * s.lit) {
      highest = LIT;
      if (s.player) playerLit = true; else worldLit++;
    } else if (d2 <= s.dim * s.dim) {
      if (highest < DIM) highest = DIM;
    }
  }
  if (inBeam(G.beam, x, z, pad)) { highest = Math.max(highest, LIT); playerLit = true; }
  const owners = worldLit + (playerLit ? 1 : 0);
  _res.level = highest >= LIT && owners >= 2 ? BLAZING : highest;
  _res.worldLit = worldLit; _res.playerLit = playerLit; _res.highest = highest;
  return _res;
}

export function levelAt(G, x, z, pad = 0) { return sample(G, x, z, pad).level; }

// Level ignoring the player's glow and beam: "is this spot lit by the world?"
export function worldLevelAt(G, x, z) {
  let highest = DARK, worldLit = 0;
  const L = G.lights;
  for (let i = 0; i < L.length; i++) {
    const s = L[i];
    if (s.player) continue;
    const d2 = (x - s.x) ** 2 + (z - s.z) ** 2;
    if (d2 <= s.lit * s.lit) { highest = LIT; worldLit++; }
    else if (d2 <= s.dim * s.dim && highest < DIM) highest = DIM;
  }
  return highest >= LIT && worldLit >= 2 ? BLAZING : highest;
}
