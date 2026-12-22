// Converts the PTR's Drowned Coast kit (probe/web/src/view/models/harbourKit.js, generated from the Blender bake)
// into godot/kit/harbour_kit.json (and copies its textures), so the Godot spike draws the same geometry the three.js harbour test draws.
// Usage (from the repo root): node godot/tools/kit_to_json.mjs
import { writeFileSync, readdirSync, copyFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { HARBOUR_KIT } = await import(pathToFileURL(path.join(root, 'probe/web/src/view/models/harbourKit.js')).href);
const out = path.join(root, 'godot/kit/harbour_kit.json');
writeFileSync(out, JSON.stringify(HARBOUR_KIT));
console.log('wrote', out, Object.keys(HARBOUR_KIT.modules).length, 'modules');
// the baked textures, copied (not committed twice): godot/assets/drowned-coast/*.webp; their .import files are committed
const src = path.join(root, 'probe/web/assets/drowned-coast'), dst = path.join(root, 'godot/assets/drowned-coast');
mkdirSync(dst, { recursive: true });
const files = readdirSync(src).filter((f) => f.endsWith('.webp'));
for (const f of files) copyFileSync(path.join(src, f), path.join(dst, f));
console.log('copied', files.length, 'textures to', dst);
