// The Lamplighters design probe: boot, main loop, fixed-step simulation, QA hooks (window.__game).
import * as THREE from 'three';
import { DATA } from './core/data.js';
import { U } from './view/shaders.js';
import { FX } from './view/fx.js';
import { WorldView } from './view/worldView.js';
import { Surges } from './rules/surge.js';
import { SurgeView } from './view/surgeView.js';
import { MurkWallView } from './view/murkWall.js';
import { Input } from './ui/input.js';
import { UI } from './ui/ui.js';
import { Audio } from './audio/audio.js';
import { levelAt } from './rules/light.js';
import { buildLights, updateLamps, relightStreetLamp, updatePickups } from './rules/lamps.js';
import { uploadLights, collectHalos, addLampMesh, removeLampMesh, syncLampMeshes } from './view/lampView.js';

import { updateEnemies, damageEnemy, doBurst, spawnEnemy } from './rules/enemies/index.js';
import { updatePlayer, hurtPlayer, makePlayer, movePlayer, plantPreview } from './rules/player.js';
import { Viewmodel } from './view/viewmodel.js';
import { updateChain, makeChain, updateCascade } from './rules/chain.js';
import { drawLinks } from './view/chainView.js';

import { updateGuide } from './ui/guide.js';

import { CARD, lv, abilitySlots, classOf, barNeed } from './rules/cards.js';
import { useAbility, updateAbilities, freeFlash, playFx } from './rules/classes/index.js';

import { drawTinker } from './view/tinkerView.js';
import { updateHud82, teamHTML } from './ui/hud82.js';


import { updateBar, pickOffer, canPick } from './rules/bar.js';
import { drawBar } from './view/barView.js';
import { newRun, newFirstRound, startNight, startStand, updateRun, draftChoices, takeCard, computeStats, computeAllStats, teamScales } from './rules/run.js';
import { markTutorialDone, frPaused, updateFirstRound, continueFirstRound } from './rules/firstRound.js';
import { updateFirstRoundUI, bindFirstRoundInput } from './ui/firstRound.js';
import { IntroPlayer } from './ui/intro.js';
import { clampWalkable } from './rules/world.js';
import { Net, cleanCode } from './net/net.js';
import { installQA } from './qa.js';
import { Avatars } from './view/avatars.js';
import { Spectate } from './view/spectate.js';
import { updateStations, drawStations } from './rules/stations.js';

import { drawEnemies } from './view/enemyView.js';
import { createPost, POST } from './view/post.js';
import { flag, FLAGS } from './core/flags.js';
import { initMusic, updateMusic, setMusicVolume, setMusicMode, MUSIC_MODES, MUSIC_MODE_DEFAULT, musicIdle, gameMusicState } from './audio/music.js'; // MUSIC HOOK

// ------------------------------------------------------------------ renderer / scene
const canvas = document.getElementById('c');
const isCoarse = matchMedia('(pointer: coarse)').matches; // touch UI also switches on at the first touch
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isCoarse, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
// PTR flag 'pbr': linear light, sRGB-encoded in post.js; moonlight shadows (view/pbrWorld.js)
if (flag('pbr')) { POST.encode = true; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; }
let pixelRatio = Math.min(devicePixelRatio, isCoarse ? 1.35 : 1.75);
renderer.setPixelRatio(pixelRatio);
renderer.autoClear = false;
renderer.info.autoReset = false;
const post = createPost(renderer);   // v8.9.2 bloom + grade (flag post)
const scene = new THREE.Scene();
scene.background = new THREE.Color(DATA.palette.fog);
const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 260);
camera.rotation.order = 'YXZ';
scene.add(camera);

// ------------------------------------------------------------------ sky: flat skyline silhouettes + lighthouse
// The lighthouse is drawn once (repeat 1) and the sky is turned each night so it stands over the beacon (seen from the Hearth).
const SKY_LH_U = 1524 / 2048;
function skyTexture() {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 512;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 512);
  grd.addColorStop(0, '#081416'); grd.addColorStop(0.5, '#173436'); grd.addColorStop(0.82, '#2a5654'); grd.addColorStop(1, DATA.palette.fog);
  g.fillStyle = grd; g.fillRect(0, 0, 2048, 512);
  // smog: clusters of overlapping circles (flat billows, not discs)
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.fillStyle = 'rgba(8,20,22,0.5)';
  for (let i = 0; i < 22; i++) {
    const cx = rnd() * 2048, cy = 110 + rnd() * 210, n = 4 + Math.floor(rnd() * 3), R = 26 + rnd() * 40;
    for (let k = 0; k < n; k++) {
      g.beginPath(); g.arc(cx + (k - n / 2) * R * 0.9 + rnd() * 10, cy + (rnd() - 0.5) * R * 0.6, R * (0.7 + rnd() * 0.5), 0, Math.PI * 2); g.fill();
    }
  }
  const layer = (col, base, hMin, hMax, wMin, wMax) => {
    g.fillStyle = col; let x = 0;
    while (x < 2048) {
      const w = wMin + rnd() * (wMax - wMin), h = hMin + rnd() * (hMax - hMin);
      g.fillRect(x, base - h, w, h + 200);
      if (rnd() < 0.7) { g.beginPath(); g.moveTo(x - 4, base - h); g.lineTo(x + w / 2, base - h - w * 0.45); g.lineTo(x + w + 4, base - h); g.fill(); }
      if (rnd() < 0.5) g.fillRect(x + w * 0.2, base - h - w * 0.5 - 18, 8, 30);
      x += w + rnd() * 6;
    }
  };
  layer('#0d1d20', 430, 40, 110, 40, 90);
  // the harbour lighthouse on the far skyline, twice the old size: the landmark you walk toward
  const lg = g.createRadialGradient(1524, 128, 4, 1524, 128, 120);
  lg.addColorStop(0, 'rgba(255,214,140,0.55)'); lg.addColorStop(1, 'rgba(255,214,140,0)');
  g.fillStyle = lg; g.fillRect(1404, 8, 240, 240);
  g.fillStyle = '#0b1a1d';
  g.beginPath(); g.moveTo(1488, 452); g.lineTo(1506, 170); g.lineTo(1542, 170); g.lineTo(1560, 452); g.fill();
  g.fillRect(1494, 150, 60, 20); g.fillRect(1508, 106, 32, 46);
  g.beginPath(); g.moveTo(1504, 108); g.lineTo(1524, 82); g.lineTo(1544, 108); g.fill();
  g.fillStyle = '#ffd98a'; g.fillRect(1512, 114, 24, 30);
  layer('#0a171a', 470, 30, 90, 50, 120);
  g.fillStyle = DATA.palette.fog; g.fillRect(0, 470, 2048, 42);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.repeat.x = 1;
  return t;
}
const sky = new THREE.Mesh(new THREE.CylinderGeometry(200, 200, 120, 48, 1, true),
  new THREE.MeshBasicMaterial({ map: skyTexture(), side: THREE.BackSide, depthWrite: false, fog: false }));
sky.renderOrder = -10;
scene.add(sky);
// the lighthouse's rotating beam: two long additive blades sweeping over the skyline
const lhBeam = new THREE.Group();
{
  const c = document.createElement('canvas'); c.width = 256; c.height = 32;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 256, 0);
  gr.addColorStop(0, 'rgba(255,220,150,0.4)'); gr.addColorStop(1, 'rgba(255,220,150,0)');
  g.fillStyle = gr; g.beginPath(); g.moveTo(0, 13); g.lineTo(256, 0); g.lineTo(256, 32); g.lineTo(0, 19); g.fill();
  const mat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  for (const sgn of [1, -1]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(90, 9), mat);
    m.geometry.translate(45, 0, 0); m.rotation.y = sgn > 0 ? 0 : Math.PI; m.renderOrder = -9;
    lhBeam.add(m);
  }
  scene.add(lhBeam);
}
function aimSky() {
  const W = G.world; if (!W) return;
  // the skyline lighthouse stands over the beacon, as seen from the Hearth
  const dx = W.beacon.x - W.hearth.x, dz = W.beacon.z - W.hearth.z;
  sky.rotation.y = Math.atan2(dx, dz) - SKY_LH_U * Math.PI * 2;
  G.skyDir = [dx / Math.hypot(dx, dz), dz / Math.hypot(dx, dz)];
}

const FOG_A = new THREE.Color(DATA.palette.fog), FOG_B = new THREE.Color(DATA.palette.fogTide);
// ------------------------------------------------------------------ game state
const G = window.G = {
  scene, camera, renderer, data: DATA,
  phase: 'title', phaseT: 0, paused: false, time: 0, fps: 60, god: false,
  seed: 1, night: 0, testMode: false,
  lights: [], beam: { on: false, ox: 0, oz: 0, dx: 0, dz: 1, range: 15, cos: 0.96 },
  lamps: [], enemies: [], pendingBursts: [], pickups: [], cards: [], unlockedLamps: ['lamp'],
  world: null, player: makePlayer(), stats0: computeStats([]), chain: makeChain(),
  stats: { saved: 0, lost: 0, kills: 0, bursts: 0, crits: 0, overheats: 0, lampsRelit: 0, lampsPlanted: 0, damageTaken: 0, time: 0 },
  nightStats: { saved: 0, lost: 0, houses: 0, time: 0 },
  lightLevelAtPlayer: 0, forceInput: null,
};
// v8: a tiny event hook for later systems (part 2's upgrade bar): G.on('reclaim', fn) -> fn({ gained, reclaimed, night })
G.listeners = {};
G.on = (name, fn) => { (G.listeners[name] || (G.listeners[name] = [])).push(fn); return () => { G.listeners[name] = G.listeners[name].filter((f) => f !== fn); }; };
G.emit = (name, data) => { for (const fn of G.listeners[name] || []) { try { fn(data); } catch (e) { console.warn('event', name, e); } } };
G.players = [G.player]; G.local = G.player; G.player.beam.P = G.player; G.beam = G.player.beam;
G.player.cards = G.cards; G.player.unlocked = G.unlockedLamps; G.player.stats0 = G.stats0;
G.fx = new FX(scene);
G.worldView = new WorldView(scene, renderer);
G.surge = new Surges();
G.surgeView = new SurgeView(scene);
const murkWalls = new MurkWallView(scene);   // v8.16 the First Round's walls of Murk
G.view = Object.assign(G.view || {}, { addLamp: addLampMesh, removeLamp: removeLampMesh, uploadLights });   // hooks the rules call (rules/lamps.js)
G.input = new Input(canvas);
G.ui = new UI(G);
G.audio = new Audio();
const realAudio = G.audio;
G.audioOut = realAudio;   // host in co-op: a proxy that also sends world sounds to the clients (setupHostOutputs)
G.vm = new Viewmodel(camera, renderer);
G.input.bindTouch(document.getElementById('touch'));
G.frContinue = (force = false) => continueFirstRound(G, force);   // v8.17 the First Round's info cards
bindFirstRoundInput(G);
G.damageEnemy = (e, a, s) => damageEnemy(G, e, a, s);
G.hurtPlayer = (a, x, z, s, P) => hurtPlayer(G, a, x, z, s, P);
G.spawnNear = (t, x, z) => spawnEnemy(G, t, x, z);
// lighting the beacon happens inside a player's update: start the stand after the player loop (world news for everyone)
G.startStand = () => { if (G.ctxP && G.players.length > 1) G.wantStand = true; else startStand(G); };
G.onSnuffed = (P = G.player) => {
  if (G.coop) { downPlayer(P); return; }
  if (G.fr) { P.oil = Math.max(P.oil, 10); return; }   // the First Round tutorial can't snuff you (its oil floor)
  if (!P.alive || !['walk', 'stand', 'boss', 'bossIntro'].includes(G.phase)) return;
  G.stats.downs = (G.stats.downs || 0) + 1;
  P.alive = false; P.oil = 0; P.glowR = 0; P.litR = 0; P.beamOn = false;
  G.phase = 'snuffed'; G.phaseT = 0;
  G.audio.snuffedOut();
  G.ui.banner('SNUFFED', 'The Murk closes in', 1e9);
  setTimeout(() => G.ui.fade(true), 900);
};
G.onDawn = () => {
  G.input.enabled = false; G.input.exitLock(); G.input.clear();
  if (G.coop) { coopDawn(); return; }
  const choices = draftChoices(G);
  G.draft = choices;
  G.ui.showDawn(G, choices, (card) => pickCard(card));
};
function pickCard(card) {
  if (G.phase !== 'dawn') return;
  takeCard(G, card);
  G.draft = null;
  G.audio.click();
  startNight(G, G.night + 1);
  enterPlay(true);
}
G.onEnd = (won) => {
  G.input.enabled = false; G.input.exitLock(); G.input.clear();
  if (G.netRole === 'host') net.broadcast({ k: 'end', won, night: G.night, stats: G.stats, runLog: G.runLog });
  G.ui.showEnd(G, won);
  coopEndButtons();
};

// ------------------------------------------------------------------ simulation
const STEP = 1 / 60;
const PLAYING = ['walk', 'stand', 'boss', 'bossIntro', 'dawnT', 'snuffed', 'frDone'];
// ---- co-op context: while the host simulates one player, G.player / G.beam / G.stats0 / G.cards / G.unlockedLamps are that
// player's, and (for a remote client) G.ui and G.audio are sinks that send that player's captions, toasts and sounds to them.
const realUI = G.ui;
function setCtx(P) {
  G.player = P; G.beam = P.beam; G.stats0 = P.stats0 || G.stats0; G.cards = P.cards || G.cards; G.unlockedLamps = P.unlocked || G.unlockedLamps;
  if (P.remote) { G.ui = P.uiSink; G.audio = P.audioSink; } else { G.ui = realUI; G.audio = G.audioOut; }
}
function endCtx() { G.ctxP = null; setCtx(G.local); }
G.withCtx = (P, fn) => {
  if (!G.players || G.players.length < 2 || P === G.local) return fn();
  const prev = G.ctxP;
  G.ctxP = P; setCtx(P);
  try { return fn(); } finally { if (prev) { G.ctxP = prev; setCtx(prev); } else endCtx(); }
};
const ACT = ['walk', 'stand', 'boss', 'bossIntro'];
function simStep(dt, first) {
  let inp = G.input.consume(first);
  if (G.forceInput) inp = { ...inp, ...G.forceInput, lookX: first ? (G.forceInput.lookX || 0) : 0, lookY: first ? (G.forceInput.lookY || 0) : 0, plantPressed: first && G.forceInput.plantPressed, cyclePressed: false };
  if (G.forceInput && G.forceInput.plantPressed && first) G.forceInput.plantPressed = false;
  if (G.forceInput) {
    const F = G.forceInput;
    inp.jump = first && !!F.jump; inp.ab = first && F.ab ? F.ab.slice() : [false, false]; inp.pick = first && F.pick !== undefined ? F.pick : -1;
    if (first) { F.jump = false; F.ab = null; F.pick = undefined; }
  }
  G.lastInput = inp;
  // v8.17 the First Round (solo only): an info card pauses the world until the player clicks on (rules/firstRound.js).
  // The input of this step is dropped (a click or key that continues never reaches the game: ui/firstRound.js).
  if (G.fr && frPaused(G) && G.netRole !== 'client') { updateFirstRound(G, dt, true); drawLinks(G); drawStations(G); G.fx.update(dt); return; }
  G.time += dt;
  U.uTime.value = G.time;
  if (!G.world) return;
  if (G.netRole === 'client') { clientStep(dt, inp); return; }
  if (PLAYING.includes(G.phase)) updateChain(G, dt);
  buildLights(G);
  if (PLAYING.includes(G.phase)) {
    if (ACT.includes(G.phase)) {
      if (G.players.length < 2) { updatePlayer(G, dt, inp); playerIntents(G.player, inp); }
      else {
        for (const P of G.players) { G.ctxP = P; setCtx(P); const pi = P === G.local ? inp : netInput(P); updatePlayer(G, dt, pi); playerIntents(P, pi); }
        endCtx();
        if (G.wantStand) { G.wantStand = false; startStand(G); }
      }
    } else for (const P of G.players) { P.beam.on = false; P.beamOn = false; }
    updateEnemies(G, dt);
    updateLamps(G, dt);
    updatePickups(G, dt);
    updateBar(G, dt);
    updateCascade(G);
    updateStations(G, dt);
    updateAbilities(G, dt);
    if (G.phase === 'walk' || G.phase === 'stand') G.surge.update(G, dt);
    updateRun(G, dt);
    drawLinks(G);
    drawTinker(G, dt);
    drawStations(G);
    if (['walk', 'stand', 'boss', 'bossIntro'].includes(G.phase)) updateGuide(G, dt);
    for (const b of G.pendingBursts) b.t -= dt;
    const ready = G.pendingBursts.filter((b) => b.t <= 0);
    G.pendingBursts = G.pendingBursts.filter((b) => b.t > 0);
    for (const b of ready) doBurst(G, b);
    // solo: a new hand pauses the night for a moment once you stand in connected light
    if (G.pickPauseWant && G.players.length < 2) {
      const P = G.player;
      if (!P.offers.length || P.offers[0].id !== G.pickPauseWant) G.pickPauseWant = null;
      else if (canPick(P) && (!G.testMode || G.qaPickPause)) { G.pickPause = { t: DATA.bar.soloPauseTime, id: G.pickPauseWant }; G.pickPauseWant = null; }
    }
  }
  G.fx.update(dt);
}

// v8.2 abilities (Q / F) and card picks (1 / 2 / 3): the local player's keys, or a remote client's queued intents
function playerIntents(P, inp) {
  const acts = [];
  if (inp.ab) { if (inp.ab[0]) acts.push({ k: 'ab', s: 0 }); if (inp.ab[1]) acts.push({ k: 'ab', s: 1 }); }
  if (inp.pick !== undefined && inp.pick >= 0) acts.push({ k: 'cpick', i: inp.pick });
  if (P.intents && P.intents.length) { acts.push(...P.intents); P.intents.length = 0; }
  for (const m of acts) {
    if (m.k === 'ab') useAbility(G, P, m.s | 0);
    else if (m.k === 'cpick') {
      if (!P.offers || !P.offers.length) continue;
      if (!canPick(P)) { if (!P.pickDeniedT || G.time - P.pickDeniedT > 1.5) { P.pickDeniedT = G.time; G.ui.toast('Step into the light to choose a card', 'bad'); G.audio.denied(); } continue; }
      pickOffer(G, P, m.i | 0);
    }
  }
}
G.freeFlash = (P) => freeFlash(G, P);
G.hudPick = (i) => { if (G.pickPause) pickOffer(G, G.player, i, true); };
G.onCardTaken = (P, c, r) => {
  const name = `${c.name}${['', '', ' II', ' III'][r.level] || ''}`;
  if (G.coop) teamNews(`${P === G.local ? 'You' : P.name} took ${name}${r.swapped ? ` (replacing ${CARD[r.swapped].name})` : ''}`, 'good');
  else G.ui.toast(`Took ${name}${r.swapped ? ` (replacing ${CARD[r.swapped].name})` : ''}`, 'good');
  if (G.pickPause) G.pickPause = null;
};

// ---- co-op client: no simulation. Move ourselves, send intents, draw the host's world (net.js applies snapshots).
function clientStep(dt, inp) {
  const P = G.player;
  if (ACT.includes(G.phase) && P.state !== 'out') {
    movePlayer(G, P, dt, inp, P.state === 'down' ? DATA.coop.downCrawl : 1);
    const st = P.stats0, B = P.beam;
    P.beamOn = P.state === 'up' && !!inp.beam && !(P.lock > 0) && !(P.shutT > G.time);
    B.on = P.beamOn; B.ox = P.x; B.oz = P.z; B.dx = -Math.sin(P.yaw); B.dz = -Math.cos(P.yaw); B.range = st.beamRange; B.cos = Math.cos(st.beamHalfAngle);
    plantPreview(G, P);
    net.noteInput(inp);
    if (inp.ab && inp.ab[0]) net.send({ k: 'ab', s: 0 });
    if (inp.ab && inp.ab[1]) net.send({ k: 'ab', s: 1 });
    if (inp.pick !== undefined && inp.pick >= 0) {
      if (!(P.offers && P.offers.length)) { /* nothing to pick */ }
      else if (!((P.connLevel || 0) >= 1)) { if (!P.pickDeniedT || G.time - P.pickDeniedT > 1.5) { P.pickDeniedT = G.time; G.ui.toast('Step into the light to choose a card', 'bad'); realAudio.denied(); } }
      else net.send({ k: 'cpick', i: inp.pick });
    }
  } else { P.beamOn = false; P.beam.on = false; net.noteInput({}); }
  if (PLAYING.includes(G.phase)) updateChain(G, dt, true);
  buildLights(G);
  if (PLAYING.includes(G.phase)) {
    updateLamps(G, dt, true);
    updatePickups(G, dt, true);
    updateCascade(G);
    G.surge.viewUpdate(G, dt);
    drawLinks(G);
    drawTinker(G, dt);
    drawStations(G);
    if (ACT.includes(G.phase)) updateGuide(G, dt);
  }
  G.fx.update(dt);
}

// a remote client's latest intents, as one simulation step's input (the host applies its reported position on arrival)
function netInput(P) {
  const n = P.net || (P.net = { b: 0, u: 0, s: 0, my: 0, pl: 0, cy: 0 });
  const plant = n.pl > 0, cyc = n.cy > 0;
  if (plant) n.pl--;
  if (cyc) n.cy--;
  return { moveX: 0, moveY: n.my || 0, sprint: !!n.s, beam: !!n.b, use: !!n.u, plantPressed: plant, cyclePressed: cyc, lookX: 0, lookY: 0 };
}

function syncVisuals(dt) {
  drawEnemies(G, dt, G.netRole !== 'client');   // co-op clients: net.js poses the replicas
  const P = G.player;
  if (!G.world) return;
  uploadLights(G);   // visual only: G.lights (gameplay) is rebuilt by the sim step
  syncLampMeshes(G);
  G.surgeView.sync(G);
  murkWalls.sync(G, dt || 0.016);
  // fog: thin on reclaimed ground, thicker on the Murk's ground, thick inside a surge's smog
  {
    const F = DATA.fog, murk = P.inMurk && ['walk', 'stand'].includes(G.phase) ? 1 : 0;
    G.fogMurk = (G.fogMurk || 0) + (murk - (G.fogMurk || 0)) * Math.min(1, dt * 1.5);
    const k = G.surge.intensity || 0;
    U.uFogDen.value = F.density + (F.murkDensity - F.density) * G.fogMurk + (F.surgeDensity - F.density) * k * 0.8;
    const fc = U.uFogCol.value, a = FOG_A, b = FOG_B;
    fc.set(a.r + (b.r - a.r) * k * 0.7, a.g + (b.g - a.g) * k * 0.7, a.b + (b.b - a.b) * k * 0.7);
  }
  const [sx, sy, sz] = G.fx.shakeOffset();
  const bobY = Math.sin(P.bob * 2) * 0.035 * Math.min(1, P.moving);
  // solo: snuffed = the camera drops; co-op: guttering = lying low (and dropping further when out)
  const downK = G.coop && !P.alive ? Math.min(1, (G.time - (P.downAt || 0)) * 1.5) : 0;
  const deadDrop = P.alive ? 0 : G.coop ? (P.state === 'out' ? 1.2 : 1.05) * downK : Math.min(1.1, G.phaseT * 0.6);
  camera.position.set(P.x + sx, DATA.player.eyeHeight + (P.y || 0) + bobY + sy - deadDrop, P.z + sz);
  camera.rotation.set(P.pitch + (P.hurtT > 0 ? P.hurtT * 0.08 : 0), P.yaw, P.alive ? 0 : G.coop ? 0.25 * downK : Math.min(0.5, G.phaseT * 0.3));
  // v8.8 co-op spectator view: guttering / out, the camera can follow a standing teammate (view only)
  const watch = G.spectate.update(G, dt, specInput());
  if (watch) G.spectate.pose(G, watch, dt, camera);
  G.watching = watch;
  if (G.avatars) G.avatars.update(G, dt);
  drawBar(G);
  sky.position.set(P.x, 38, P.z);
  if (G.skyWorld !== G.world) { G.skyWorld = G.world; aimSky(); }
  // landmark beam: over the beacon on nights 1-2 (on the skyline), on the real lighthouse on night 3
  if (G.skyDir) {
    const W = G.world, real = W.isHarbour;
    if (real) lhBeam.position.set(W.beacon.x, 17, W.beacon.z);
    else lhBeam.position.set(P.x + G.skyDir[0] * 190, 38 + 60 - (129 / 512) * 120, P.z + G.skyDir[1] * 190);
    lhBeam.rotation.set(0, G.time * 0.6, 0.04);
    lhBeam.visible = !real || W.beacon.lit;
    lhBeam.scale.setScalar(real ? 0.5 : 0.8);
  }
  U.uCam.value.copy(camera.position);
  U.uOilLow.value = Math.max(0, Math.min(1, (30 - P.oil) / 30));
  const B = G.beam;
  U.uBeamA.value.set(B.ox, B.oz, B.dx, B.dz);
  U.uBeamB.value.set(B.range, B.cos, B.on ? 1 : 0, 0);
  const bc = G.world.beacon;
  U.uStand.value.set(bc.x, bc.z, DATA.beacon.standRadius, G.phase === 'stand' ? (G.inStandRing ? 0.75 : 0.75 + 0.25 * Math.sin(G.time * 8)) : 0);
  G.vm.update(G, dt, G.lastInput || { lookX: 0, lookY: 0 });
  G.fx.setHalos(collectHalos(G));
  G.lightLevelAtPlayer = levelAt(G, P.x, P.z);
}

// spectator input edges for this frame: click / BEAM = next teammate, V / USE = toggle, movement keys = back to your view
G.spectate = new Spectate();
let specPrev = { b: false, u: false }, specKeyV = false;
function specInput() {
  const I = G.input, T = I.touch, on = I.enabled;
  const b = on && !!(I.mouseBeam || T.beam), u = on && I.isTouch && !!T.use;
  const k = I.keys, moving = on && (k.has('KeyW') || k.has('KeyA') || k.has('KeyS') || k.has('KeyD') || k.has('ArrowUp') || k.has('ArrowDown') || Math.hypot(T.x, T.y) > 0.3);
  const ev = { next: (b && !specPrev.b) || G.specQ === 'next', toggle: specKeyV || (u && !specPrev.u) || G.specQ === 'toggle', moving };
  specPrev = { b, u }; specKeyV = false; G.specQ = null;
  return ev;
}
const intro = G.intro = new IntroPlayer(G, renderer, realAudio);   // the opening scene (flag intro)
function render() {
  renderer.info.reset();
  const pp = flag('post');
  if (pp) post.begin();
  if (intro.on) { intro.render(); if (pp) post.end(); return; }
  renderer.clear();
  renderer.render(scene, camera);
  if (G.world && G.phase !== 'title' && !G.watching) { renderer.clearDepth(); renderer.render(G.vm.scene, G.vm.cam); }
  if (pp) post.end();
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  post.setSize(w, h);
  intro.resize();
  const aspect = w / h;
  camera.aspect = aspect;
  camera.fov = aspect < 1 ? 82 : 72;
  camera.updateProjectionMatrix();
  G.vm.cam.fov = aspect < 1 ? 70 : 55;
  G.vm.resize(aspect);
  G.fx.setScale(h * renderer.getPixelRatio() / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)));
}
addEventListener('resize', resize);
resize();

let last = performance.now(), acc = 0, fpsAcc = 0, fpsN = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.1, (now - last) / 1000); last = now;
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 0.5) {
    G.fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0;
    // adaptive resolution: keep it smooth on weak GPUs / phones
    if (!G.testMode && G.world && G.phase !== 'title' && !G.paused) {
      if (G.fps < 40) G.slowT = (G.slowT || 0) + 0.5; else G.slowT = 0;
      if (G.slowT >= 2 && pixelRatio > 0.7) { pixelRatio = Math.max(0.7, pixelRatio - 0.15); renderer.setPixelRatio(pixelRatio); resize(); G.slowT = 0; }
    }
  }
  // the opening scene has the screen to itself: the game behind it holds still
  if (intro.on) {
    intro.frame(dt); realAudio.update(G);
    if (realAudio.ctx && !G.noMusic) { initMusic(realAudio.ctx, realAudio.musicBus, { verb: realAudio.verb, audio: realAudio }); updateMusic(gameMusicState(G, realAudio), dt); }
    if (intro.on && !G.qaNoRender) render();
    return;
  }
  // v8.2 solo: a fresh hand of cards pauses the night briefly while you choose (1/2/3, X for later)
  if (G.pickPause) {
    const pp = G.pickPause, I = G.input;
    pp.t -= dt;
    const P = G.player;
    if (I.pickQ >= 0) { const i = I.pickQ; I.pickQ = -1; pickOffer(G, P, i, true); }
    if (I.laterQ || pp.t <= 0 || !P.offers.length || P.offers[0].id !== pp.id || G.paused) { I.laterQ = false; G.pickPause = null; }
    I.lookDX = 0; I.lookDY = 0;
    if (G.pickPause) dt = 0;
  }
  if (!G.paused && !G.manualStep && !G.pickPause) {
    // hit-stop (enemies.js sets G.hitStop on Blazing burst kills): real-time slow-mo for a few frames
    if (G.hitStop > 0 && !G.coop) { G.hitStop -= dt; acc += dt * DATA.beam.hitStopScale; } else acc += dt;
    let n = 0, first = true;
    while (acc >= STEP && n < 6) { simStep(STEP, first); first = false; acc -= STEP; n++; }
    if (n === 6) acc = 0;
  } else dt = 0;
  if (G.netRole === 'host') net.tickHost(dt);
  else if (G.netRole === 'client') { net.tickClient(dt); if (G.world) net.clientFrame(dt); }
  syncVisuals(dt);
  G.ui.update(dt || 0.016);
  updateFirstRoundUI(G);
  updateHud82(G, dt);
  updateCoopHud();
  realAudio.update(G);
  // MUSIC HOOK: the adaptive score rides the audio context once a user gesture has created it (G.noMusic: QA A/B switch)
  if (realAudio.ctx && !G.noMusic) { initMusic(realAudio.ctx, realAudio.musicBus, { verb: realAudio.verb, audio: realAudio }); updateMusic(gameMusicState(G, realAudio), dt); }
  if (!G.qaNoRender) render();
}
// v8.8 music gaps: when frames stall or stop (a co-op host's hidden tab, a slow frame) the score is still conducted from a
// timer; music.js stretches its look-ahead to cover the time between calls
setInterval(() => { if (realAudio.ctx && !G.noMusic && musicIdle() > 0.2) { initMusic(realAudio.ctx, realAudio.musicBus, { verb: realAudio.verb, audio: realAudio }); updateMusic(gameMusicState(G, realAudio), 0); } }, 250);
// a browser can suspend the audio (tab in the background, a phone call, headphones unplugged): any key or click wakes it
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { if (realAudio.ctx && realAudio.ctx.state !== 'running') realAudio.resume(); }, { capture: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden && realAudio.ctx) realAudio.resume(); });
// a co-op host keeps the night running while its tab is hidden (requestAnimationFrame stops there)
setInterval(() => {
  if (G.netRole !== 'host' || !document.hidden || !net.inGame) return;
  for (let i = 0; i < 6; i++) simStep(STEP, i === 0);
  net.tickHost(0.1);
}, 100);

// ------------------------------------------------------------------ screens / flow
// direct = false: started by a network message, not a click of this player's (v8.13: see ui/input.js requestLock)
function enterPlay(fromClick, direct = true) {
  G.paused = false;
  G.ui.screen(null);
  G.input.enabled = true;
  G.input.clear();
  if (fromClick && !G.input.isTouch && !G.testMode) G.input.requestLock(direct);
}
function parseHash() {
  const h = decodeURIComponent(location.hash || '').replace(/^#/, '');
  const out = { tutorial: /tutorial/.test(h), firstRound: /firstround/i.test(h), test: /(^|[-_&,])test($|[-_&,])/.test(h) || h.startsWith('test') };
  const m = h.match(/seed[-=_]?(\d+)/);
  if (m) out.seed = Number(m[1]);
  return out;
}
const randomSeed = () => Math.floor(Math.random() * 99999) + 1;
const hashOpts = parseHash();
const seedInput = document.getElementById('seed');
seedInput.value = hashOpts.seed || randomSeed();
document.getElementById('reseed').addEventListener('click', () => { seedInput.value = randomSeed(); });

function startRun(seed, direct = true) {
  G.audio.init();
  G.paused = false;
  G.bossDeadT = 0;
  newRun(G, seed);
  G.phaseT = 0;
  enterPlay(true, direct);
}
// v8.10 FIRST ROUND (flag firstRound): the scripted tutorial street. then = where its end leads by default:
// 'run' (it auto-started from Play solo: night 1 next, on the seed the player chose) or 'title' (the Tutorial button).
function startFirstRound(then = 'title', seed = null) {
  G.audio.init();
  G.paused = false; G.bossDeadT = 0; G.coop = false;
  G.frSeed = seed;
  newFirstRound(G, then);
  G.phaseT = 0;
  enterPlay(true);
}
// leave the tutorial: skip (any time) or the continue screen. 'run': night 1 of a fresh run; 'title': the title.
function leaveFirstRound(to) {
  if (G.fr) markTutorialDone(G);
  const seed = G.frSeed || parseInt(seedInput.value, 10) || randomSeed();
  G.fr = null; G.ui.sticky = null;
  if (to === 'run') startRun(seed);
  else leaveToTitle();
}
G.onFirstRoundEnd = () => {
  G.input.enabled = false; G.input.exitLock(); G.input.clear();
  $('fr-go').textContent = G.fr && G.fr.then === 'run' ? 'Start night 1' : 'Play solo';
  G.ui.screen('frdone');
};
document.getElementById('fr-go').addEventListener('click', () => leaveFirstRound('run'));
document.getElementById('fr-title').addEventListener('click', () => leaveFirstRound('title'));
document.getElementById('fr-again').addEventListener('click', () => { if (G.fr) markTutorialDone(G); startFirstRound(G.fr ? G.fr.then : 'title', G.frSeed); });
document.getElementById('skip-tut').addEventListener('click', () => leaveFirstRound(G.fr && G.fr.then === 'run' ? 'run' : 'title'));
document.getElementById('frskip').addEventListener('click', () => leaveFirstRound(G.fr && G.fr.then === 'run' ? 'run' : 'title'));
document.getElementById('play-tut').addEventListener('click', () => startFirstRound('title', null));
document.getElementById('play-intro').addEventListener('click', () => { G.audio.init(); intro.play(() => G.ui.screen('title')); });
document.getElementById('play-intro').classList.toggle('hidden', !flag('intro'));
document.getElementById('play-tut').classList.toggle('hidden', !flag('firstRound'));
{ const rt = document.getElementById('replay-tut'); if (rt && flag('firstRound')) rt.classList.add('hidden'); }
// ---- v8.2 class pick: solo on the title (remembered), co-op in the lobby (one lamplighter per class)
const CLS_KEY = 'lamplighters.class';
function rememberedClass() { try { const c = localStorage.getItem(CLS_KEY); return DATA.classes[c] ? c : null; } catch (e) { return null; } }
function rememberClass(c) { if (G.testMode) return; try { localStorage.setItem(CLS_KEY, c); } catch (e) { /* storage blocked */ } }
G.cls = hashOpts.test ? DATA.defaultClass : rememberedClass() || DATA.defaultClass;
function classPickHTML(chosen, takenBy = {}) {
  return DATA.classOrder.map((k) => {
    const C = DATA.classes[k], who = takenBy[k];
    const st = CARD[C.start], lampN = DATA.lamps.types[C.lamp].name;
    return `<button type="button" class="cp${chosen === k ? ' on' : ''}${who && chosen !== k ? ' taken' : ''}" data-cls="${k}" style="--cc:${C.color}">` +
      `<b style="color:${C.color}">${C.name}</b><span class="role">${C.role} \u00B7 ${st.name} \u00B7 ${lampN}</span><div class="bl">${C.blurb}</div>` +
      (who ? `<div class="who">${who}</div>` : '') + '</button>';
  }).join('');
}
function renderTitleClass() { document.getElementById('cp-title').innerHTML = classPickHTML(G.cls); }
document.getElementById('cp-title').addEventListener('click', (e) => { const b = e.target.closest('.cp'); if (!b) return; G.cls = b.dataset.cls; rememberClass(G.cls); realAudio.init(); realAudio.click(); renderTitleClass(); });
renderTitleClass();
function chooseCoopClass(c) {
  if (net.role === 'host') net.setClass(0, c); else if (net.role === 'client') net.send({ k: 'cls', c });
  G.cls = c; rememberClass(c);
}
document.getElementById('cp-coop').addEventListener('click', (e) => {
  const b = e.target.closest('.cp'); if (!b || b.classList.contains('taken')) return;
  realAudio.click(); chooseCoopClass(b.dataset.cls);
});

document.getElementById('start').addEventListener('click', () => {
  const s = parseInt(seedInput.value, 10) || randomSeed();
  if (G.input.isTouch) { try { document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => {}); } catch (e) { /* ignore */ } }
  // v8.10 (flag firstRound): a first-time player plays the First Round tutorial first, then night 1 on this seed
  const go = () => { if (flag('firstRound') && !G.ui.hintShown.has('tutorialDone')) startFirstRound('run', s); else startRun(s); };
  if (flag('intro') && !G.ui.hintShown.has('introSeen')) { G.audio.init(); intro.play(go); return; }   // once per player
  go();
});
document.getElementById('again').addEventListener('click', () => startRun(randomSeed()));
document.getElementById('same').addEventListener('click', () => startRun(G.seed));
document.getElementById('resume').addEventListener('click', () => { G.audio.init(); enterPlay(true); });
document.getElementById('restart').addEventListener('click', () => { if (G.netRole === 'host') coopStart(G.seed); else startRun(G.seed); });
// v8.9 Main menu from the pause screen, after a confirm. Solo: back to the title in place (music follows the phase).
// Co-op: leave the game: the host's 'bye' ends it for everyone (clients see "The host left the game." on the
// DISCONNECTED screen); a client's 'bye' drops just them (the host's peer-left: "NAME left the game").
document.getElementById('leave').addEventListener('click', () => {
  $('leave-q').textContent = !G.coop ? 'Leave this run?' : G.netRole === 'host' ? 'Leave the game? It ends for everyone.' : 'Leave the game? The others play on.';
  $('leave-confirm').classList.remove('hidden');
  $('leave-no').focus();
});
document.getElementById('leave-no').addEventListener('click', () => $('leave-confirm').classList.add('hidden'));
document.getElementById('leave-yes').addEventListener('click', () => leaveToTitle());
function leaveToTitle() {
  $('leave-confirm').classList.add('hidden');
  if (G.coop) {
    net.close('left'); location.hash = '';
    setTimeout(() => location.reload(), 300);   // give the 'bye' a moment on the wire
    return;
  }
  G.input.enabled = false; G.input.exitLock(); G.input.clear();
  G.paused = false; G.pickPause = null; G.pickPauseWant = null; G.hitStop = 0; G.bossDeadT = 0; G.draft = null;
  G.ui.mapBig = false; G.trayRead = false; G.readHeld = false; G.tabHeld = false;
  $('toasts').innerHTML = '';
  titleBackdrop();
}
document.getElementById('btn-pause').addEventListener('pointerdown', () => pause());
document.getElementById('sens').addEventListener('input', (e) => { G.input.sens = Number(e.target.value); });
// v8: one volume, three sliders (title, co-op menu, pause), remembered between visits (not read in #test runs)
const VOL_KEY = 'lamplighters.vol';
function setVolume(v, save = true) {
  v = Math.max(0, Math.min(1, Number(v)));
  if (!Number.isFinite(v)) return;
  realAudio.setVolume(v);
  document.querySelectorAll('input.vol').forEach((el) => { if (Number(el.value) !== v) el.value = String(v); });
  if (save && !G.testMode) { try { localStorage.setItem(VOL_KEY, String(v)); } catch (e) { /* private mode */ } }
}
G.setVolume = setVolume;
document.querySelectorAll('input.vol').forEach((el) => el.addEventListener('input', (e) => setVolume(e.target.value)));
if (!hashOpts.test) { try { const v = localStorage.getItem(VOL_KEY); if (v !== null) setVolume(v, false); } catch (e) { /* ignore */ } }
// MUSIC HOOK: a separate Music slider next to each Volume slider (scaled by the master volume), remembered between visits
const MUSIC_KEY = 'lamplighters.music';
function setMusicVol(v, save = true) {
  v = Math.max(0, Math.min(1, Number(v)));
  if (!Number.isFinite(v)) return;
  setMusicVolume(v);
  document.querySelectorAll('input.musvol').forEach((el) => { if (Number(el.value) !== v) el.value = String(v); });
  if (save && !G.testMode) { try { localStorage.setItem(MUSIC_KEY, String(v)); } catch (e) { /* private mode */ } }
}
G.setMusicVolume = setMusicVol;
document.querySelectorAll('input.musvol').forEach((el) => el.addEventListener('input', (e) => setMusicVol(e.target.value)));
if (!hashOpts.test) { try { const v = localStorage.getItem(MUSIC_KEY); if (v !== null) setMusicVol(v, false); } catch (e) { /* ignore */ } }
// v8.8 music style: Full (the score) / Ambient (no melody: wind, creaks, drones that swell with danger) / Off; one shared
// setting on the title, the co-op screen and the pause menu, remembered like the sliders
const MUSIC_MODE_KEY = 'lamplighters.musicMode';
function setMusicStyle(m, save = true) {
  if (!MUSIC_MODES.includes(m)) return;
  setMusicMode(m); realAudio.musicMode = m; G.musicMode = m;
  document.querySelectorAll('.musmode button').forEach((b) => b.classList.toggle('on', b.dataset.v === m));
  if (save && !G.testMode) { try { localStorage.setItem(MUSIC_MODE_KEY, m); } catch (e) { /* private mode */ } }
}
G.setMusicStyle = setMusicStyle;
document.querySelectorAll('.musmode button').forEach((b) => b.addEventListener('click', () => setMusicStyle(b.dataset.v)));
{ let m = MUSIC_MODE_DEFAULT; if (!hashOpts.test) { try { m = localStorage.getItem(MUSIC_MODE_KEY) || m; } catch (e) { /* ignore */ } } setMusicStyle(MUSIC_MODES.includes(m) ? m : MUSIC_MODE_DEFAULT, false); }
// the title theme needs a running AudioContext: the first click / key on the title creates it (browsers need a gesture)
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { if (!G.testMode) realAudio.init(); }, { once: true, capture: true });
document.querySelectorAll('#maprot button').forEach((b) => b.addEventListener('click', () => G.ui.setMapRotate(b.dataset.v === 'on')));
document.querySelectorAll('#mapsize button').forEach((b) => b.addEventListener('click', () => G.ui.setMapSize(b.dataset.v === 'large')));

function pause() {
  if (!['walk', 'stand', 'boss', 'bossIntro', 'dawnT'].includes(G.phase)) return;
  G.paused = !G.coop; G.input.enabled = false; G.input.clear();
  G.input.exitLock();
  document.getElementById('restart').classList.toggle('hidden', G.netRole === 'client' || !!G.fr);
  document.getElementById('skip-tut').classList.toggle('hidden', !G.fr);
  document.getElementById('leave-confirm').classList.add('hidden');
  document.getElementById('pause').querySelector('h2').textContent = G.coop ? 'MENU' : G.fr ? 'TUTORIAL PAUSED' : 'PAUSED';
  document.getElementById('pause-note').textContent = G.coop ? 'Co-op: the night keeps going while this menu is open. Resume quickly!' : G.input.isTouch ? '' : G.input.noLock
    ? 'Mouse capture was refused: move the mouse to look, hold the cursor at a screen edge or use the left/right arrows to turn. Click the game to try capturing again.'
    : 'Left/right arrows also turn.';
  G.ui.screen('pause');
  const pt = document.getElementById('pause-team');
  pt.classList.remove('hidden');
  pt.innerHTML = G.coop ? `<div class="to-h caps">The team \u00B7 classes, abilities and cards (hold Tab in play)</div>${teamHTML(G)}`
    : `<div class="to-h caps">Your cards</div>${teamHTML(G, [G.player])}`;
}
// pause when the tab or window loses focus (an idle player died in ~24 s otherwise)
const pauseOnLeave = () => { if (G.input.enabled && !G.testMode && !G.manualStep) pause(); };
addEventListener('blur', pauseOnLeave);
document.addEventListener('visibilitychange', () => { if (document.hidden) pauseOnLeave(); });
G.input.onLockChange = (locked) => {
  if (!locked && G.input.enabled && !G.testMode) pause();
};
G.input.onKey = (code) => {
  if (code === 'KeyH') G.ui.cycleHud();
  if (code === 'KeyM') G.ui.mapBig = !G.ui.mapBig;
  if (code === 'KeyV' && G.input.enabled) specKeyV = true;
  if ((code === 'Escape' || code === 'KeyP') && G.input.enabled && (G.input.noLock || !G.input.locked)) pause();
};

document.getElementById('controls-touch').classList.toggle('hidden', !isCoarse);
document.getElementById('controls-desktop').classList.toggle('hidden', isCoarse);
if (isCoarse) G.input.setTouch(true);


// ------------------------------------------------------------------ online co-op (v7, src/net.js)
// Sounds every client should hear when the host's world makes them (the rest are one player's own: denied, hurt, ...).
const BROADCAST = new Set(['playAt', 'relight', 'plant', 'snuff', 'houseSaved', 'houseLost', 'burst', 'crit', 'sizzle', 'zap', 'bellLamp', 'enemyDie',
  'growl', 'telegraph', 'mirror', 'phase', 'slam', 'gulp', 'snufferHiss', 'beaconStart', 'beaconBell', 'dawn', 'surgeWarn', 'win', 'ledger',
  'watcherCue', 'watcherScatter', 'watcherCommit', 'surgeSpent', 'emberSpawn', 'barFull', 'mend', 'sanctuary', 'flare', 'bellAbility', 'flash', 'lampPickup',
  'ratchet', 'springThunk', 'steamHiss', 'splice', 'decoyBurst', 'tripZap']);
const UI_EVENTS = ['toast', 'hint', 'caption', 'hurt', 'flash', 'pulseOil', 'oilSpent', 'banner', 'fade', 'clearHints', 'story'];
const $ = (id) => document.getElementById(id);
const net = new Net(G, {
  onStatus: () => renderCoop(), onLobby: () => renderCoop(), onFail: () => renderCoop(),
  onStart: (m) => clientStart(m), onDawn: (m) => clientDawn(m), onPicks: (m) => dawnWaiting(m.done), onNight: (m) => clientNight(m),
  onEnd: (m) => clientEnd(m), onLost: (msg, wasInGame) => clientLost(msg, wasInGame), onCards: (c) => applyCards(c),
  onEvent: (ev) => playEvent(ev), onInput: (id, m) => hostInput(id, m), onPick: (id, cid) => hostPick(id, cid), onPeerLeft: (id) => hostPeerLeft(id),
  onIntent: (id, m) => { const P = G.players.find((Q) => Q.id === id); if (P && P.remote) (P.intents || (P.intents = [])).push(m); },
});
G.netEvent = (ev) => net.event(ev);
G.net = net;
G.avatars = new Avatars(scene);
let outputsReady = false;
const hostUI = (m, ...a) => (realUI['_' + m] || realUI[m].bind(realUI))(...a);
function setupHostOutputs() {
  if (outputsReady) return;
  outputsReady = true;
  G.audioOut = new Proxy(realAudio, { get(t, name) {
    const v = t[name];
    if (typeof v !== 'function') return v;
    if (!BROADCAST.has(name)) return v.bind(t);
    return (...a) => { const r = v.apply(t, a); net.event(['a', name, ...a]); return r; };
  } });
  G.audio = G.audioOut;
  // banners and fades are always world news; a toast or story line is when it happens outside any one player's update
  for (const m of ['toast', 'banner', 'fade', 'story']) {
    const f = realUI['_' + m] = realUI[m].bind(realUI);
    realUI[m] = (...a) => { f(...a); if (G.netRole === 'host' && ((m !== 'toast' && m !== 'story') || !G.ctxP)) net.event(['u', m, ...a]); };
  }
}
// a remote player's sinks: their captions / toasts / own sounds go into their outbox (sent with the next snapshot)
function makeSinks(P) {
  P.outbox = [];
  P.send = (ev) => { P.outbox.push(ev); if (P.outbox.length > 60) P.outbox.shift(); };
  const uiT = { hintShown: new Set(), sticky: null, persist() {}, mapRotate: false, mapArrow: null };
  P.uiSink = new Proxy(uiT, { get(t, name) { if (name in t) return t[name]; return (...a) => P.send(['u', name, ...a.filter((x) => typeof x !== 'function')]); } });
  P.audioSink = new Proxy(realAudio, { get(t, name) {
    const v = t[name];
    if (typeof v !== 'function') return v;
    if (BROADCAST.has(name)) return (...a) => { const r = v.apply(t, a); net.event(['a', name, ...a]); return r; };
    return (...a) => P.send(['a', name, ...a]);
  } });
}
function playEvent(ev) {
  const P = G.player;
  if (ev[0] === 'a') { const f = realAudio[ev[1]]; if (typeof f === 'function') { try { f.apply(realAudio, ev.slice(2)); } catch (e) { /* audio is optional */ } } }
  else if (ev[0] === 'u') { if (UI_EVENTS.includes(ev[1])) hostUI(ev[1], ...ev.slice(2)); } // unwrapped: a private event is not re-broadcast
  else if (ev[0] === 'fx') playFx(G, ev[1], ev.slice(2));
  else if (ev[0] === 'hurt') {
    P.kx += ev[2]; P.kz += ev[3]; P.hurtT = 0.4;
    G.fx.addShake(DATA.player.hurtShake + ev[1] * 0.02); realUI.hurt(Math.min(1, ev[1] / 20)); try { realAudio.hurt(ev[1]); } catch (e) { /* ignore */ }
  }
}
const tellPlayer = (P, ev) => { if (P.remote) { if (P.send) P.send(ev); } else playEvent(ev); };
function teamNews(text, cls, except = null) {
  if (!except) { hostUI('toast', text, cls); net.event(['u', 'toast', text, cls]); return; }
  for (const Q of G.players) if (Q !== except) tellPlayer(Q, ['u', 'toast', text, cls]);
}

// ---- GUTTERING (co-op down state)
function downPlayer(P) {
  if (!P.alive || !ACT.includes(G.phase)) return;
  const C = DATA.coop;
  P.alive = false; P.state = 'down'; P.downT = C.downTime; P.reviveP = 0; P.oil = 0; P.glowR = C.downGlow; P.litR = 0;
  P.beamOn = false; P.beam.on = false; P.downAt = G.time; P.interact = { target: null, progress: 0 }; P.plantPreview = null;
  G.stats.downs = (G.stats.downs || 0) + 1;
  teamNews(`${P.name} is guttering! Hold E on them to revive`, 'bad', P);
  tellPlayer(P, ['u', 'banner', 'GUTTERING', `${C.downTime} s \u00B7 a teammate can revive you, or crawl into connected light`, 4]);
  tellPlayer(P, ['a', 'snuffedOut']);
  checkTeam();
}
G.onPlayerOut = (P) => { teamNews(`${P.name}\u2019s light went out: back at dawn`, 'bad', P); tellPlayer(P, ['u', 'banner', 'OUT UNTIL DAWN', 'Your teammates carry the night', 1e9]); checkTeam(); };
G.onRevived = (P) => {
  G.stats.revives = (G.stats.revives || 0) + 1;
  teamNews(`${P.name} is back on their feet`, 'good', P);
  tellPlayer(P, ['u', 'banner', 'REVIVED', 'Back to the light', 2.5]);
  tellPlayer(P, ['a', 'relight']);
};
function checkTeam() {
  if (!ACT.includes(G.phase) || G.players.some((Q) => Q.alive)) return;
  G.phase = 'snuffed'; G.phaseT = 0;
  realAudio.snuffedOut(); net.event(['a', 'snuffedOut']);
  hostUI('banner', 'SNUFFED', 'The Murk took every lantern', 1e9); net.event(['u', 'banner', 'SNUFFED', 'The Murk took every lantern', 1e9]);
  setTimeout(() => { hostUI('fade', true); net.event(['u', 'fade', true]); }, 900);
}

// ---- host
function coopStart(seed) {
  seed = seed || parseInt(seedInput.value, 10) || randomSeed();
  G.coop = true; G.netRole = 'host'; G.localId = 0;
  G.roster = net.roster().map((r) => ({ ...r, remote: r.id !== 0 }));
  setupHostOutputs();
  net.inGame = true; net.lastStrings = {}; net.events = [];
  G.avatars.clear();
  startRun(seed);
  for (const P of G.players) if (P.remote) { makeSinks(P); P.net = { b: 0, u: 0, s: 0, my: 0, pl: 0, cy: 0 }; }
  G.cardsDirty = true;
  net.broadcast({ k: 'start', seed, roster: G.roster.map(({ id, name, color }) => ({ id, name, color })) });
}
function hostInput(id, m) {
  const P = G.players.find((Q) => Q.id === id);
  if (!P || !P.remote) return;
  const n = P.net || (P.net = { b: 0, u: 0, s: 0, my: 0, pl: 0, cy: 0 });
  n.b = m.b; n.u = m.u; n.s = m.s; n.my = m.my; n.pl += m.pl | 0; n.cy += m.cy | 0;
  P.y = Math.max(0, Math.min(DATA.player.jumpHeight + 0.2, +m.h || 0));
  if (!G.world || !ACT.includes(G.phase) || P.state === 'out' || m.ni !== G.night) return;
  // the client owns its movement; the host only clamps it to something a lamplighter could do
  const t = performance.now() / 1000, dtm = Math.min(0.5, Math.max(0.02, t - (n.t || t - 0.05))); n.t = t;
  const sp = (P.state === 'down' ? P.stats0.moveSpeed * DATA.coop.downCrawl : P.stats0.sprintSpeed) * DATA.coop.maxClientSpeed;
  let dx = m.x - P.x, dz = m.z - P.z;
  const d = Math.hypot(dx, dz), maxD = sp * dtm + 0.6;
  if (d > maxD) { dx *= maxD / d; dz *= maxD / d; n.clamped = (n.clamped || 0) + 1; }
  [P.x, P.z] = clampWalkable(G.world, P.x + dx, P.z + dz, P.radius);
  P.yaw = m.y; P.pitch = m.p;
  P.moving = Math.min(1.5, Math.hypot(dx, dz) / dtm / P.stats0.moveSpeed);
}
function hostPeerLeft(id) {
  if (!G.coop || G.netRole !== 'host') { renderCoop(); return; }
  const P = G.players.find((Q) => Q.id === id);
  if (!P) return;
  G.players = G.players.filter((Q) => Q !== P);
  teamScales(G);
  teamNews(`${P.name} left the game`, 'bad');
  if (G.phase === 'dawn') dawnAdvance();
  checkTeam();
}
function coopDawn() {
  for (const P of G.players) { P.draft = draftChoices(G, P); P.pick = null; }
  G.draft = G.local.draft;
  const ns = G.nightStats;
  for (const P of G.players) if (P.remote) net.toPlayer(P, { k: 'dawn', cards: P.draft.map((c) => c.id), night: G.night, ns: { saved: ns.saved, lost: ns.lost, houses: ns.houses, reclaimed: ns.reclaimed || 0, time: ns.time } });
  G.ui.showDawn(G, G.local.draft, (card) => { if (!G.local.pick) { G.local.pick = card; G.audio.click(); markPicked(card.id); afterPick(); } });
  dawnWaiting(G.players.filter((P) => P.pick).map((P) => P.id));
}
function hostPick(id, cid) {
  const P = G.players.find((Q) => Q.id === id);
  if (!P || G.phase !== 'dawn' || !P.draft || P.pick) return;
  const c = P.draft.find((x) => x.id === cid);
  if (!c) return;
  P.pick = c;
  afterPick();
}
function afterPick() {
  const done = G.players.filter((P) => P.pick).map((P) => P.id);
  net.broadcast({ k: 'picks', done });
  dawnWaiting(done);
  dawnAdvance();
}
function dawnAdvance() {
  if (G.phase !== 'dawn' || !G.players.every((P) => P.pick)) return;
  for (const P of G.players) { takeCard(G, P.pick, P); P.pick = null; P.draft = null; }
  G.draft = null;
  G.cardsDirty = true;
  startNight(G, G.night + 1);
  net.broadcast({ k: 'night', idx: G.night, cards: Object.fromEntries(G.players.map((P) => [P.id, P.cards])) });
  enterPlay(true, false);   // the last pick may be a teammate's (a network message)
}
function markPicked(id) {
  document.querySelectorAll('#cards .card').forEach((d) => { d.classList.toggle('picked', d.dataset.card === id); d.classList.toggle('dim', d.dataset.card !== id); });
}
function dawnWaiting(done = []) {
  if (!G.coop || G.phase !== 'dawn') return;
  const wait = G.players.filter((P) => !done.includes(P.id)).map((P) => (P === G.local ? 'you' : P.name));
  $('dawn-foot').textContent = wait.length ? `Each lamplighter picks their own card. Waiting for: ${wait.join(', ')}.` : 'Everyone has picked. The next night begins\u2026';
}

// ---- client
function clientStart(m) {
  G.coop = true; G.netRole = 'client'; G.localId = net.localId;
  G.roster = m.roster.map((r) => ({ ...r, replica: r.id !== net.localId }));
  G.avatars.clear();
  startRun(m.seed, false);
}
function applyCards(cards) {
  for (const P of G.players) {
    const list = cards[P.id];
    if (!list) continue;
    P.cards.length = 0; P.cards.push(...list);
  }
  computeAllStats(G);
}
function clientDawn(m) {
  G.phase = 'dawn';
  G.input.enabled = false; G.input.exitLock(); G.input.clear();
  Object.assign(G.nightStats, m.ns || {});
  const choices = m.cards.map((id) => DATA.cards.find((c) => c.id === id)).filter(Boolean);
  G.draft = choices;
  let picked = false;
  G.ui.showDawn(G, choices, (card) => { if (picked) return; picked = true; realAudio.click(); net.send({ k: 'pick', id: card.id }); markPicked(card.id); });
  dawnWaiting([]);
}
function clientNight(m) {
  if (m.cards) applyCards(m.cards);
  G.draft = null;
  startNight(G, m.idx);
  enterPlay(true, false);
}
function clientEnd(m) {
  G.input.enabled = false; G.input.exitLock(); G.input.clear();
  G.phase = m.won ? 'win' : 'lose';
  G.stats = m.stats || G.stats; G.runLog = m.runLog || G.runLog; G.night = m.night;
  G.ui.showEnd(G, m.won);
  coopEndButtons();
}
function clientLost(msg, wasInGame) {
  G.input.enabled = false; G.input.exitLock(); G.input.clear();
  coopMode = 'lost';
  G.ui.screen('coop');
  renderCoop();
  void wasInGame;
}
function coopEndButtons() {
  const client = G.netRole === 'client';
  $('again').classList.toggle('hidden', client); $('same').classList.toggle('hidden', client);
  $('end-sub').textContent += client ? '  \u00B7  The host can start another run.' : '';
}

// ---- lobby screen
let coopMode = 'host';
function showCoop(mode) {
  coopMode = mode;
  G.ui.screen('coop');
  renderCoop();
}
function renderCoop() {
  if (!$('coop')) return;
  const host = coopMode === 'host', join = coopMode === 'join', lost = coopMode === 'lost';
  $('coop-title').textContent = lost ? 'DISCONNECTED' : host ? 'HOST CO-OP' : 'JOIN CO-OP';
  $('coop-host').classList.toggle('hidden', !host || (!!net.error && !net.code));
  $('coop-join').classList.toggle('hidden', !join || (net.role === 'client' && !!net.conn && !net.error));
  $('coop-code').textContent = net.code && host ? net.code : '\u00B7 \u00B7 \u00B7 \u00B7 \u00B7';
  $('coop-copy').disabled = !(host && net.code);
  $('coop-status').textContent = net.status;
  $('coop-error').textContent = net.error;
  $('coop-error').classList.toggle('hidden', !net.error);
  const list = net.lobby || [];
  const clsTag = (p) => { const C = DATA.classes[p.cls]; return C ? `<span class="cl" style="color:${C.color}">${C.name}</span>` : '<span class="cl" style="opacity:.6">choosing\u2026</span>'; };
  $('coop-players').innerHTML = lost ? '' : list.map((p) => `<div class="coop-p"><i style="background:${DATA.coop.colors[p.id % 4]}"></i>${p.name}${p.id === (host ? 0 : net.localId) ? ' <small>(you)</small>' : ''}${p.id === 0 ? ' <small>host</small>' : ''}${clsTag(p)}</div>`).join('');
  const me = list.find((p) => p.id === (host ? 0 : net.localId));
  const inLobby = !lost && (host ? !!net.code : net.role === 'client' && !!net.conn && !net.error && list.length > 0);
  $('cp-coop').classList.toggle('hidden', !inLobby);
  if (inLobby) { const taken = {}; for (const p of list) if (p.cls) taken[p.cls] = p.id === (me && me.id) ? 'you' : p.name; $('cp-coop').innerHTML = classPickHTML(me && me.cls, taken); }
  const allChose = list.every((p) => DATA.classes[p.cls]) && new Set(list.map((p) => p.cls)).size === list.length;
  $('coop-start').classList.toggle('hidden', !host || !net.code);
  $('coop-start').disabled = list.length < 2 || !allChose;
  $('coop-start').textContent = list.length < 2 ? 'Waiting for players\u2026' : !allChose ? 'Waiting for everyone to pick a class\u2026' : `Start the night (${list.length} lamplighters)`;
  $('coop-back').textContent = lost ? 'Back to the title' : 'Back';
}
function inviteLink() {
  const sig = (decodeURIComponent(location.hash).match(/signal=[^&#]+/) || [])[0];
  return `${location.origin}${location.pathname}#join-${net.code}${sig ? '&' + sig : ''}`;
}
$('host-coop').addEventListener('click', () => { realAudio.init(); showCoop('host'); net.host().then(() => { if (net.code) net.setClass(0, rememberedClass() || G.cls); renderCoop(); }); });
$('join-coop').addEventListener('click', () => { realAudio.init(); net.close('restart'); net.error = ''; net.status = ''; showCoop('join'); $('coop-code-in').focus(); });
$('coop-join-go').addEventListener('click', () => { realAudio.init(); net.join($('coop-code-in').value).then((ok) => { if (ok) net.send({ k: 'cls', c: rememberedClass() || G.cls }); renderCoop(); }); });
$('coop-code-in').addEventListener('input', (e) => { e.target.value = cleanCode(e.target.value); });
$('coop-code-in').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('coop-join-go').click(); });
$('coop-start').addEventListener('click', () => coopStart());
$('coop-back').addEventListener('click', () => {
  const was = coopMode;
  net.close('left'); net.role = null; net.code = null; net.status = ''; net.error = ''; net.lobby = [];
  if (was === 'lost' || G.coop) { location.hash = ''; location.reload(); return; }
  G.ui.screen('title');
});
$('coop-copy').addEventListener('click', () => {
  const txt = inviteLink(), note = $('coop-copy-note');
  const fail = () => { note.textContent = `Copy was blocked: ${txt}`; };
  try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(() => { note.textContent = 'Invite link copied.'; }, fail); else fail(); } catch (e) { fail(); }
});
$('again').addEventListener('click', (e) => { if (G.netRole === 'host') { e.stopImmediatePropagation(); coopStart(randomSeed()); } }, true);
$('same').addEventListener('click', (e) => { if (G.netRole === 'host') { e.stopImmediatePropagation(); coopStart(G.seed); } }, true);

// ---- co-op HUD: teammates (name, oil, guttering timer), your own guttering overlay, edge markers for downed teammates
const mateEls = new Map(), mateState = new Map(), mateDownAt = new Map();
function updateCoopHud() {
  const on = G.coop && G.world && ACT.concat(['snuffed']).includes(G.phase) && !$('hud').classList.contains('hidden');
  $('team').classList.toggle('hidden', !on);
  const me = G.player;
  const dn = on && me.state !== 'up';
  $('downed').classList.toggle('hidden', !dn);
  if (dn) {
    const html = me.state === 'out' ? '<b class="caps">Out until dawn</b><small>Your teammates carry the night. You come back at the Hearth at dawn.</small>'
      : `<b class="caps">Guttering \u00B7 ${Math.ceil(me.downT)} s</b><small>A teammate can hold E on you \u00B7 or crawl into connected Lit light</small><div class="bar"><div class="fill" style="width:${Math.round((me.reviveP || 0) * 100)}%"></div></div>`;
    if ($('downed').dataset.h !== html) { $('downed').dataset.h = html; $('downed').innerHTML = html; }
  }
  if (!on) { for (const [, el] of mateEls) el.classList.add('hidden'); $('mate-alert').classList.add('hidden'); return; }
  // v8: a teammate just went down: a sound and a brief alert (seen on host and client alike, from the synced state)
  let alert = '';
  for (const P of G.players) {
    if (P === me) continue;
    const was = mateState.get(P.id);
    if (P.state === 'down' && was && was !== 'down') { mateDownAt.set(P.id, performance.now()); try { realAudio.partnerDown(); } catch (e) { /* ignore */ } }
    mateState.set(P.id, P.state);
    if (P.state === 'down' && performance.now() - (mateDownAt.get(P.id) || -1e9) < 4500) alert = `${P.name} is guttering · go to them`;
  }
  if ($('mate-alert').textContent !== alert) $('mate-alert').textContent = alert;
  $('mate-alert').classList.toggle('hidden', !alert);
  let rows = '';
  for (const P of G.players) {
    if (P === me) continue;
    const oilF = Math.max(0, Math.min(1, P.oil / DATA.player.maxOil));
    const tag = P.state === 'down' ? `<em>GUTTERING ${Math.ceil(P.downT)} s</em>` : P.state === 'out' ? '<em>out until dawn</em>' : '';
    rows += `<div class="mate ${P.state}"><i style="background:${P.color}"></i><span>${P.name}</span><div class="bar"><div class="fill" style="width:${Math.round(oilF * 100)}%;background:${P.color}"></div></div>${tag}</div>`;
  }
  if ($('team').dataset.h !== rows) { $('team').dataset.h = rows; $('team').innerHTML = rows; }
  // edge markers: downed teammates, so you can find them
  const fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw), rx = Math.cos(me.yaw), rz = -Math.sin(me.yaw);
  for (const P of G.players) {
    if (P === me) continue;
    let el = mateEls.get(P.id);
    if (!el) { el = document.createElement('div'); el.className = 'matemark hidden'; el.innerHTML = '<div class="arr">&#9650;</div><div class="lbl caps"></div>'; document.body.appendChild(el); mateEls.set(P.id, el); }
    const show = P.state === 'down';
    el.classList.toggle('hidden', !show);
    if (!show) continue;
    const dx = P.x - me.x, dz = P.z - me.z, fwd = dx * fx + dz * fz, side = dx * rx + dz * rz;
    const ang = Math.atan2(side, fwd), w = innerWidth, h = innerHeight, ex = w / 2 - 80, ey = h / 2 - 100;
    const k = Math.min(ex / Math.max(1e-3, Math.abs(Math.sin(ang))), ey / Math.max(1e-3, Math.abs(Math.cos(ang))));
    el.style.transform = `translate(${(w / 2 + Math.sin(ang) * k).toFixed(0)}px, ${(h / 2 - Math.cos(ang) * k).toFixed(0)}px)`;
    el.querySelector('.arr').style.transform = `rotate(${ang.toFixed(3)}rad)`;
    el.querySelector('.lbl').textContent = `${P.name} \u00B7 ${Math.ceil(P.downT)} s \u00B7 ${Math.round(Math.hypot(dx, dz))} m`;
  }
  for (const [id, el] of mateEls) if (!G.players.some((P) => P.id === id)) { el.remove(); mateEls.delete(id); }
}

// ------------------------------------------------------------------ QA hooks
function renderNow(dt = 0.016) { if (G.qaNoRender) return; syncVisuals(dt); G.ui.update(dt); updateFirstRoundUI(G); render(); }
installQA({ G, STEP, makeSinks, afterPick, leaveToTitle, startFirstRound, leaveFirstRound, chooseCoopClass, coopStart, enterPlay, markPicked, net, pause, pickCard, realAudio, renderCoop, renderNow, renderer, setMusicVol, setVolume, showCoop, simStep, startRun, getPixelRatio: () => pixelRatio });

// ------------------------------------------------------------------ boot
if (hashOpts.test && hashOpts.firstRound) {
  // #test-firstround: QA mode, straight into the First Round tutorial (switches the flag on)
  FLAGS.firstRound = true;
  G.testMode = true;
  G.ui.resetHints();
  document.getElementById('play-tut').classList.remove('hidden');
  newFirstRound(G, 'title');
  G.ui.screen(null);
  G.input.enabled = true;
} else if (hashOpts.test) {
  G.testMode = true;
  G.tutorialInTest = hashOpts.tutorial;
  G.ui.resetHints();
  newRun(G, hashOpts.seed || 1);
  G.ui.screen(null);
  G.input.enabled = true;
} else titleBackdrop();
// the title screen over a backdrop: the first street of this seed, a few lights already burning (at boot, and when you
// leave a solo run from the pause menu; the night's start bell is muted here)
function titleBackdrop() {
  const au = G.audio;
  G.audio = new Proxy({}, { get: () => () => undefined });
  try {
    newRun(G, Number(seedInput.value) || 1);
    G.phase = 'title'; G.phaseT = 0;
    const H = G.world.hearth;
    // a few lamps relit out from the Hearth, the rest of the district dark
    G.world.streetLamps.filter((l) => Math.hypot(l.x - H.x, l.z - H.z) < 30).forEach((l) => relightStreetLamp(G, l));
    updateChain(G, 0.016);
  } finally { G.audio = au; }
  const H = G.world.hearth;
  G.player.x = H.x - 3; G.player.z = H.z + 8; G.player.yaw = Math.PI; G.player.pitch = 0.08;
  G.fx.reset();
  G.ui.clearHints(); G.ui.hintShown.delete('move');
  G.ui.screen('title');
}
requestAnimationFrame(frame);
// an invite link (#join-CODE) goes straight to joining
{
  const jm = decodeURIComponent(location.hash || '').match(/join-([A-Za-z]{4,6})/);
  if (jm && !hashOpts.test) {
    showCoop('join');
    $('coop-code-in').value = cleanCode(jm[1]);
    net.join(jm[1]).then(() => renderCoop());
  }
}

{
  const rt = document.getElementById('replay-tut');
  if (rt) rt.addEventListener('click', () => { G.ui.resetHints(); rt.textContent = 'Tutorial will play next run'; });
}
