// v8.10 FIRST ROUND (flag firstRound): the tutorial's screen furniture. Reads G.fr (rules/firstRound.js); changes no
// gameplay state. #frbar: "TUTORIAL 3 / 11" + a Skip control (a button on touch, "Esc: skip" on desktop).
// #frmark: the target's label over it on screen, or an arrow at the screen edge pointing at it.
// #frgauge: during the oil beat, a callout pointing at the oil gauge on the lantern.
// v8.16 (#35, #36: "explain the HUD"): the HUD tour. A step's `hud` (G.fr.hud) lights that HUD element up (.fr-hl, a
// pulsing gold outline). The caption itself (G.ui.sticky in #hint) sits top left under the tutorial chip (style.css fr-on).
import { Vector3 } from 'three';
import { BEATS } from '../rules/firstRound.js';

const $ = (id) => document.getElementById(id);
const v = new Vector3();
let lastKey = '';
const BACK = Math.PI * 0.55;
const HUD_EL = { minimap: 'minimap', houses: 'houses', emberbar: 'emberbar', lamps: 'lamps', abil: 'abil', chip: 'chip' };
let lastHud = null;
function highlight(id) {
  if (id === lastHud) return;
  if (lastHud && $(HUD_EL[lastHud])) $(HUD_EL[lastHud]).classList.remove('fr-hl');
  lastHud = id && HUD_EL[id] ? id : null;
  if (lastHud && $(HUD_EL[lastHud])) $(HUD_EL[lastHud]).classList.add('fr-hl');
}

export function updateFirstRoundUI(G) {
  const T = G.fr, bar = $('frbar'), mk = $('frmark'), gauge = $('frgauge');
  if (!bar) return;
  // (QA steps a paused game by hand: G.manualStep. A real pause shows the pause screen, which hides the HUD.)
  const playing = !!T && ['walk', 'stand', 'frDone'].includes(G.phase) && (!G.paused || G.manualStep) && !!$('hud') && !$('hud').classList.contains('hidden');
  document.body.classList.toggle('fr-on', !!T);
  bar.classList.toggle('hidden', !playing);
  if (!playing) { mk.classList.add('hidden'); gauge.classList.add('hidden'); highlight(null); return; }
  highlight(T.done ? null : T.hud);
  const touch = !!(G.input && G.input.isTouch);
  const k = `${T.beat}|${touch}|${T.done}`;
  if (k !== lastKey) {
    lastKey = k;
    $('frstep').textContent = T.done ? 'Tutorial complete' : `Tutorial \u00B7 ${T.beat} / ${BEATS}`;
    $('frskip').classList.toggle('hidden', !touch || T.done);
    $('frkey').classList.toggle('hidden', touch || T.done);
  }
  gauge.classList.toggle('hidden', !T.gauge);
  const m = T.mark;
  if (!m) { mk.classList.add('hidden'); return; }
  // project the target; behind you or off screen: an arrow on the screen edge (like the surge marker)
  const cam = G.camera, w = innerWidth, h = innerHeight, P = G.player;
  v.set(m.x, (m.y || 0.2) + 1.0, m.z).project(cam);
  const ahead = v.z < 1;
  const onScreen = ahead && Math.abs(v.x) < 0.92 && Math.abs(v.y) < 0.85;
  const d = Math.round(Math.hypot(m.x - P.x, m.z - P.z));
  let x, y, ang = 0;
  if (onScreen) { x = (v.x + 1) / 2 * w; y = (1 - v.y) / 2 * h; }
  else {
    const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
    const dx = m.x - P.x, dz = m.z - P.z;
    ang = Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz);
    // v8.14: a target behind you shows on the left / right edge ("turn this way"), never at the bottom over the caption
    ang = Math.max(-BACK, Math.min(BACK, ang));
    const ex = w / 2 - 120, ey = h / 2 - 150;   // clear of the minimap, the lamp row and the caption
    const kk = Math.min(ex / Math.max(1e-3, Math.abs(Math.sin(ang))), ey / Math.max(1e-3, Math.abs(Math.cos(ang))));
    x = w / 2 + Math.sin(ang) * kk; y = h / 2 - Math.cos(ang) * kk;
  }
  mk.classList.remove('hidden');
  mk.classList.toggle('edge', !onScreen);
  mk.style.transform = `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px)`;
  mk.querySelector('.arr').style.transform = onScreen ? 'rotate(180deg)' : `rotate(${ang.toFixed(3)}rad)`;
  const txt = d > 4 ? `${m.label} \u00B7 ${d} m` : m.label;
  const lbl = mk.querySelector('.lbl');
  if (lbl.textContent !== txt) lbl.textContent = txt;
}
