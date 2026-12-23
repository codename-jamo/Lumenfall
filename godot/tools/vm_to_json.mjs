// Converts the first-person lanterns (probe/web/src/view/models: the PTR's Blender-baked PBR sets vmLamplighterMesh.js /
// vmKeeperMesh.js, and the older vertex-coloured set viewmodelMesh.js for every class) into godot/viewmodel/vm.json, and
// copies the PBR sets' textures to godot/assets/vm-<class>/.
// Usage (from the repo root): node godot/tools/vm_to_json.mjs
import { writeFileSync, readdirSync, copyFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const M = (f) => import(pathToFileURL(path.join(root, 'probe/web/src/view/models', f)).href);
const { VM_LAMPLIGHTER } = await M('vmLamplighterMesh.js');
const { VM_KEEPER } = await M('vmKeeperMesh.js');
const basic = (await M('viewmodelMesh.js')).default;
mkdirSync(path.join(root, 'godot/viewmodel'), { recursive: true });
const out = path.join(root, 'godot/viewmodel/vm.json');
writeFileSync(out, JSON.stringify({ pbr: { lamplighter: VM_LAMPLIGHTER, keeper: VM_KEEPER }, basic }));
console.log('wrote', out);
for (const cls of ['lamplighter', 'keeper']) {
  const src = path.join(root, 'probe/web/assets/vm-' + cls), dst = path.join(root, 'godot/assets/vm-' + cls);
  mkdirSync(dst, { recursive: true });
  const files = readdirSync(src).filter((f) => f.endsWith('.webp'));
  for (const f of files) copyFileSync(path.join(src, f), path.join(dst, f));
  console.log('copied', files.length, 'textures to', dst);
}
