// v8.10 FIRST ROUND (flag firstRound): the tutorial's screen furniture. Reads G.fr (rules/firstRound.js); changes no
// gameplay state. #frbar: "TUTORIAL 3 / 11" + a Skip control (a button on touch, "Esc: skip" on desktop).
// #frmark: the target's label over it on screen, or an arrow at the screen edge pointing at it.
// #frgauge: during the oil beat, a callout pointing at the oil gauge on the lantern.
// v8.16 (#35, #36: "explain the HUD"): the HUD tour. A step's `hud` (G.fr.hud) lights that HUD element up (.fr-hl, a
// pulsing gold outline). The caption itself (G.ui.sticky in #hint) sits top left under the tutorial chip (style.css fr-on).
// v8.17 (#37: "the writing goes too fast"; "nothing explains the HUD"): the info card (G.fr.card) over the paused game,
// with "Click to continue"; a card's `spot` dims the screen except a cut-out round one HUD element, with an arrow and a
// label (#frspot, #frcallout); the light-levels card draws its rings diagram. bindFirstRoundInput turns a click, a tap,
// Space or Enter into G.frContinue() and keeps that click from reaching the game (no beam, no jump).
import { Vector3 } from 'three';
import { BEATS } from '../rules/firstRound.js';

const $ = (id) => document.getElementById(id);
const v = new Vector3();
let lastKey = '';
const BACK = Math.PI * 0.55;
const HUD_EL = { minimap: 'minimap', houses: 'houses', emberbar: 'emberbar', lamps: 'lamps', abil: 'abil', chip: 'chip', standbar: 'standbar' };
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
  if (!playing) { mk.classList.add('hidden'); gauge.classList.add('hidden'); highlight(null); drawCard(G, null); return; }
  highlight(T.done || (T.card && T.card.spot) ? null : T.hud);
  drawCard(G, T.done ? null : T.card);
  const touch = !!(G.input && G.input.isTouch);
  const k = `${T.beat}|${touch}|${T.done}`;
  if (k !== lastKey) {
    lastKey = k;
    $('frstep').textContent = T.done ? 'Tutorial complete' : `Tutorial \u00B7 ${T.beat} / ${BEATS}`;
    $('frskip').classList.toggle('hidden', !touch || T.done);
    $('frkey').classList.toggle('hidden', touch || T.done);
  }
  gauge.classList.toggle('hidden', !T.gauge || !!(T.card && T.card.spot));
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

// ------------------------------------------------------------------ v8.17 the info card, the spotlight, the diagram
let cardEls = null, cardKey = '';
function els() {
  if (cardEls) return cardEls;
  const mk = (id, cls, html = '') => { const d = document.createElement('div'); d.id = id; if (cls) d.className = cls; d.innerHTML = html; document.body.appendChild(d); return d; };
  cardEls = {
    veil: mk('frveil', 'hidden'),
    spot: mk('frspot', 'hidden'),
    callout: mk('frcallout', 'hidden', '<span class="arr"></span><span class="lbl caps"></span>'),
    card: mk('frcard', 'hidden', '<div class="fc-t caps"></div><div class="fc-row"><div class="fc-d"></div><div class="fc-b"></div></div><div class="fc-go caps"></div>'),
  };
  return cardEls;
}
const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
// the light levels as rings: a lamp's Dim edge and Lit core, your lantern's core overlapping it (Blazing where they meet)
function levelsSVG() {
  return `<svg viewBox="0 0 240 170" class="fc-svg" aria-hidden="true">
    <defs><clipPath id="frclipLit"><circle cx="96" cy="88" r="46"/></clipPath></defs>
    <rect x="0" y="0" width="240" height="170" rx="6" fill="#06090b"/>
    <circle cx="96" cy="88" r="70" fill="rgba(255,190,90,0.16)" stroke="#c98a35" stroke-width="1.5" stroke-dasharray="5 4"/>
    <circle cx="96" cy="88" r="46" fill="rgba(255,200,110,0.42)"/>
    <circle cx="152" cy="88" r="30" fill="rgba(255,226,160,0.30)" stroke="#ffe6b0" stroke-width="1" stroke-dasharray="3 3"/>
    <circle cx="152" cy="88" r="30" fill="#fff3cf" clip-path="url(#frclipLit)"/>
    <circle cx="96" cy="88" r="4" fill="#ffd98a"/><text x="96" y="104" class="dg-s" text-anchor="middle">lamp</text>
    <circle cx="160" cy="88" r="3" fill="#ffe6b0"/><text x="172" y="125" class="dg-s" text-anchor="middle">your lantern</text>
    <text x="10" y="18" class="dg-l">DARK</text>
    <text x="40" y="36" class="dg-l">DIM</text>
    <text x="66" y="70" class="dg-l dg-lit">LIT</text>
    <line x1="133" y1="74" x2="150" y2="34" stroke="#fff3cf" stroke-width="1"/><text x="150" y="28" class="dg-l dg-bl">BLAZING</text>
  </svg>`;
}
function rowsHTML(rows) {
  return `<table class="fc-rows">${rows.map((r) => `<tr class="lv-${r.k}"><th class="caps">${esc(r.name)}<small>${esc(r.where)}</small></th><td>${esc(r.murk)}<br><span>${esc(r.oil)}</span></td></tr>`).join('')}</table>`;
}
// the screen rect of a HUD element ('gauge': the oil gauge on the lantern, projected from the viewmodel)
function spotRect(G, id) {
  if (id === 'gauge') {
    const vm = G.vm;
    if (!vm || !vm.gauge || !vm.cam) return null;
    vm.gauge.updateWorldMatrix(true, false);
    vm.gauge.getWorldPosition(v); const c = v.clone().project(vm.cam);
    const r = new Vector3().setFromMatrixColumn(vm.cam.matrixWorld, 0).multiplyScalar(0.16);
    const e = vm.gauge.getWorldPosition(new Vector3()).add(r).project(vm.cam);
    const cx = (c.x + 1) / 2 * innerWidth, cy = (1 - c.y) / 2 * innerHeight, rad = Math.max(40, Math.abs((e.x - c.x) / 2 * innerWidth));
    return { left: cx - rad, top: cy - rad, width: rad * 2, height: rad * 2, round: true };
  }
  const touch = !!(G.input && G.input.isTouch);
  const el = $(touch && id === 'abil' ? 'btn-ab1' : HUD_EL[id] || id);
  if (!el || el.classList.contains('hidden')) return null;
  const b = el.getBoundingClientRect();
  return b.width > 2 && b.height > 2 ? { left: b.left, top: b.top, width: b.width, height: b.height } : null;
}
function drawCard(G, C) {
  const E = cardEls || (C ? els() : null);
  if (!E) return;
  document.body.classList.toggle('fr-card', !!C);
  if (!C) { for (const k of ['veil', 'spot', 'callout', 'card']) E[k].classList.add('hidden'); cardKey = ''; return; }
  const touch = !!(G.input && G.input.isTouch);
  const k = `${C.id}|${C.text}|${touch}`;
  if (k !== cardKey) {
    cardKey = k;
    E.card.querySelector('.fc-t').textContent = C.title || 'Tutorial';
    E.card.querySelector('.fc-b').innerHTML = esc(C.text) + (C.rows ? rowsHTML(C.rows) : '');
    E.card.querySelector('.fc-d').innerHTML = C.diagram === 'levels' ? levelsSVG() : '';
    E.card.querySelector('.fc-go').innerHTML = `<span class="fc-p">Paused</span>${touch ? 'Tap to continue' : 'Click or press Space to continue'} <b>\u25B8</b>`;
    E.card.classList.toggle('wide', !!C.diagram);
    E.card.classList.toggle('side', !!C.side);   // a card about something in the world sits top left, clear of it
    E.callout.querySelector('.lbl').textContent = C.label || '';
  }
  E.card.classList.remove('hidden');
  const R = C.spot ? spotRect(G, C.spot) : null;
  E.veil.classList.toggle('hidden', !!R || !!C.side);   // a card about the world leaves the world undimmed
  E.spot.classList.toggle('hidden', !R);
  E.callout.classList.toggle('hidden', !R);
  E.card.style.top = '';
  if (!R) return;
  const pad = R.round ? 6 : 10;
  const x = R.left - pad, y = R.top - pad, w = R.width + pad * 2, h = R.height + pad * 2;
  Object.assign(E.spot.style, { left: `${x.toFixed(0)}px`, top: `${y.toFixed(0)}px`, width: `${w.toFixed(0)}px`, height: `${h.toFixed(0)}px`, borderRadius: R.round ? '50%' : '8px' });
  // the arrow and label sit on the side of the spotlight that faces the middle of the screen, pointing at it
  const cx = x + w / 2, cy = y + h / 2, W = innerWidth, H = innerHeight;
  const horiz = cx > W * 0.72 || cx < W * 0.28;   // the corners (map, lamps, abilities, chip): the label beside it
  let ax, ay, cls;
  if (horiz) { cls = cx > W / 2 ? 'to-r' : 'to-l'; ax = cx > W / 2 ? x - 12 : x + w + 12; ay = cy; }
  else { cls = cy > H / 2 ? 'to-b' : 'to-t'; ax = cx; ay = cy > H / 2 ? y - 12 : y + h + 12; }
  E.callout.className = cls;
  E.callout.querySelector('.arr').textContent = { 'to-r': '\u25B6', 'to-l': '\u25C0', 'to-b': '\u25BC', 'to-t': '\u25B2' }[cls];
  E.callout.style.transform = `translate(${ax.toFixed(0)}px, ${ay.toFixed(0)}px)`;
  // the card keeps clear of the spotlight, its arrow and label: below them if they would meet (the ember bar is top centre)
  const cr = E.card.getBoundingClientRect(), lb = E.callout.querySelector('.lbl').getBoundingClientRect();
  const box = { l: Math.min(x, lb.left, ax - 20), t: Math.min(y, lb.top, ay - 20), r: Math.max(x + w, lb.right, ax + 20), b: Math.max(y + h, lb.bottom, ay + 20) };
  if (cr.left < box.r + 16 && cr.right > box.l - 16 && cr.top < box.b + 16 && cr.bottom > box.t - 16) {
    const below = box.b + 24;
    E.card.style.top = `${(below + cr.height < innerHeight ? below : Math.max(8, box.t - 24 - cr.height)).toFixed(0)}px`;
  }
}

// a click, a tap, Space or Enter on an info card continues it and never reaches the game (main.js wires G.frContinue)
export function bindFirstRoundInput(G) {
  const live = () => {
    const T = G.fr, hud = $('hud');
    return !!(T && T.card && !T.done && ['walk', 'stand'].includes(G.phase) && (!G.paused || G.manualStep) && !(G.intro && G.intro.on) && hud && !hud.classList.contains('hidden'));
  };
  const mine = (e) => !(e.target && e.target.closest && e.target.closest('button, a, input, select, .screen'));
  let eatUntil = 0;
  addEventListener('pointerdown', (e) => {
    if (!live() || !mine(e)) return;
    e.stopImmediatePropagation(); e.preventDefault();
    eatUntil = performance.now() + 450;
    const I = G.input;
    // the click that continues may also capture the mouse (it is a real click), but it never fires the beam
    if (I && I.enabled && !I.locked && !I.isTouch && !G.testMode && e.pointerType === 'mouse') I.requestLock();
    if (I) I.mouseBeam = false;
    if (G.frContinue) G.frContinue(false);
  }, { capture: true });
  addEventListener('mousedown', (e) => {
    if ((performance.now() < eatUntil || live()) && mine(e)) { e.stopImmediatePropagation(); if (G.input) G.input.mouseBeam = false; }
  }, { capture: true });
  addEventListener('keydown', (e) => {
    if (!live() || !['Space', 'Enter', 'NumpadEnter'].includes(e.code)) return;
    if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat && G.frContinue) G.frContinue(false);
  }, { capture: true });
}
