// AI debug view (v8.11, feature flag `aidebug`, off by default: #flags=aidebug). Above each Murk a small label with its
// type and what it is doing ("gloam · hunt", "wisp · watch", "snuffer · → lamp 12", "stalled"), and a thin line from
// it to the point it is steering at (amber: walking straight, teal: following the nav field round the blocks).
// View only: reads the rules state (e.steerX/Z, e.navOn, e.state...) and changes nothing, draws from no gameplay RNG.
import * as THREE from 'three';

const ITEMS = new WeakMap();   // enemy -> { sprite, line, text }
const LIVE = new WeakMap();    // G -> Set of enemies with debug items

function makeLabel() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 64;
  const tex = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false }));
  s.scale.set(0.4, 0.05, 1); s.renderOrder = 30;   // (screen-sized: readable near and far)
  s.userData.canvas = c;
  return s;
}
function paintLabel(s, text, color) {
  const c = s.userData.canvas, g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  g.font = 'bold 30px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const w = Math.min(c.width - 4, g.measureText(text).width + 24);
  g.fillStyle = 'rgba(4,8,10,0.72)'; g.fillRect((c.width - w) / 2, 6, w, 52);
  g.fillStyle = color; g.fillText(text, c.width / 2, 33);
  s.material.map.needsUpdate = true;
}
function makeLine() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  const l = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffb347, depthTest: false, transparent: true, opacity: 0.9 }));
  l.renderOrder = 29; l.frustumCulled = false;
  return l;
}

const lampName = (o) => (o && o.id !== undefined ? ' ' + o.id : '');
// what this enemy is doing, in a few words
export function aiLabel(G, e) {
  let what;
  if (e.pinUntil > G.time) what = 'trapped';
  else if (e.stunUntil > G.time) what = 'stunned';
  else if (e.pullUntil > G.time) what = '→ bell';
  else if (e.state === 'watch') what = e.noSpot ? 'watch (no dark spot)' : 'watch';
  else if (e.state === 'scatter') what = 'scatter';
  else if (e.type === 'snuffer') {
    const t = e.target;
    what = !t ? 'lurk' : (e.wantMove === false ? 'snuffing ' : '→ ') + (t.kind === 'street' || t.kind === 'lamp' ? 'lamp' : t.kind) + lampName(t.obj);
  } else if (e.goal) what = 'surge → lamp' + lampName(e.goal);
  else if (e.type === 'gloam') what = e.state === 'windup' ? 'WINDUP' : e.shuffling ? 'between swings' : 'hunt';
  else if (e.type === 'wisp') what = e.state === 'approach' ? 'hunt' : e.state;
  else what = e.state;
  if ((e.stallT || 0) > 0.3) what += ' · stalled';
  else if (e.navOn) what += ' · path';
  return e.type + ' · ' + what;
}

export function drawAiDebug(G) {
  let live = LIVE.get(G); if (!live) LIVE.set(G, live = new Set());
  const now = new Set();
  for (const e of G.enemies) {
    if (e.dead || e.steerX === undefined) continue;
    now.add(e);
    let it = ITEMS.get(e);
    if (!it) { it = { sprite: makeLabel(), line: makeLine(), text: '' }; ITEMS.set(e, it); G.scene.add(it.sprite); G.scene.add(it.line); live.add(e); }
    const text = aiLabel(G, e);
    if (text !== it.text) {
      it.text = text;
      const col = /stalled/.test(text) ? '#ff6a5a' : e.state === 'watch' || e.state === 'scatter' ? '#8ff7e4' : e.type === 'gloam' ? '#ffcf7a' : '#e8f4f0';
      paintLabel(it.sprite, text, col);
    }
    const top = e.type === 'lampEater' ? 5.2 * e.scale : e.type === 'wisp' ? e.y + 0.9 : e.type === 'gloam' ? 2.7 : 3.1;
    it.sprite.position.set(e.x, top, e.z);
    const p = it.line.geometry.attributes.position;
    p.setXYZ(0, e.x, 0.15, e.z); p.setXYZ(1, e.steerX, 0.15, e.steerZ); p.needsUpdate = true;
    it.line.visible = e.wantMove !== false;
    it.line.material.color.set(e.navOn ? 0x5fe8d0 : 0xffb347);
  }
  for (const e of live) {
    if (now.has(e)) continue;
    const it = ITEMS.get(e);
    if (it) { G.scene.remove(it.sprite); G.scene.remove(it.line); it.sprite.material.map.dispose(); it.sprite.material.dispose(); it.line.geometry.dispose(); it.line.material.dispose(); ITEMS.delete(e); }
    live.delete(e);
  }
}
