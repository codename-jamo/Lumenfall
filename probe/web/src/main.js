// The Lamplighters design probe: boot, main loop, fixed-step simulation, QA hooks (window.__game).
import * as THREE from 'three';
import { DATA } from './core/data.js';
import { U } from './view/shaders.js';
import { FX } from './view/fx.js';
import { WorldView } from './view/worldView.js';
import { Surges } from './rules/surge.js';
import { SurgeView } from './view/surgeView.js';
import { Input } from './ui/input.js';
import { UI } from './ui/ui.js';
import { Audio } from './audio/audio.js';
import { levelAt } from './rules/light.js';
import { buildLights, updateLamps, plantLamp, relightStreetLamp, snuffStreetLamp, updatePickups } from './rules/lamps.js';
import { uploadLights, collectHalos, addLampMesh, removeLampMesh, syncLampMeshes } from './view/lampView.js';
import { saveHouse } from './rules/houses.js';
import { updateEnemies, damageEnemy, doBurst, spawnEnemy } from './rules/enemies/index.js';
import { updatePlayer, hurtPlayer, makePlayer, relightCost, relightCostFor, movePlayer, plantPreview } from './rules/player.js';
import { Viewmodel } from './view/viewmodel.js';
import { updateChain, makeChain, poweredAt, updateCascade } from './rules/chain.js';
import { drawLinks } from './view/chainView.js';
import { fieldTo, stepAlong, pathDist } from './rules/nav.js';
import { updateGuide, feedbackUrl, runStats } from './ui/guide.js';
import { endTutorial } from './rules/tutorial.js';
import { CARD, lv, abilitySlots, classOf, barNeed, applyCard, snuffSlow } from './rules/cards.js';
import { useAbility, updateAbilities, freeFlash, playFx, cooldowns, aimPoint } from './rules/classes/index.js';
import { placeTrap, throwDecoy, pinEnemy, trapPower } from './rules/classes/tinkerer.js';
import { drawTinker } from './view/tinkerView.js';
import { updateHud82, teamHTML } from './ui/hud82.js';
import { spawnBarEmbers } from './rules/bar.js';
import { linkBlocked } from './rules/light.js';
import { updateBar, pickOffer, canPick, dealOffer, barFull } from './rules/bar.js';
import { drawBar } from './view/barView.js';
import { setPlayerClass, newRun, startNight, startStand, updateRun, draftChoices, takeCard, computeStats, depthOf, computeAllStats } from './rules/run.js';
import { clampWalkable } from './rules/world.js';
import { Net, cleanCode } from './net/net.js';
import { Avatars } from './view/avatars.js';
import { updateStations, drawStations, stationInfo } from './rules/stations.js';
import { watcherCount, startWatch } from './rules/enemies/index.js';
import { drawEnemies } from './view/enemyView.js';
import { initMusic, updateMusic, setMusicVolume, gameMusicState, musicInfo } from './audio/music.js'; // MUSIC HOOK

// ------------------------------------------------------------------ renderer / scene
const canvas = document.getElementById('c');
const isCoarse = matchMedia('(pointer: coarse)').matches; // touch UI also switches on at the first touch
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isCoarse, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
let pixelRatio = Math.min(devicePixelRatio, isCoarse ? 1.35 : 1.75);
renderer.setPixelRatio(pixelRatio);
renderer.autoClear = false;
renderer.info.autoReset = false;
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
  killRule: DATA.killRule, seed: 1, night: 0, testMode: false,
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
G.worldView = new WorldView(scene);
G.surge = new Surges();
G.surgeView = new SurgeView(scene);
G.view = Object.assign(G.view || {}, { addLamp: addLampMesh, removeLamp: removeLampMesh, uploadLights });   // hooks the rules call (rules/lamps.js)
G.input = new Input(canvas);
G.ui = new UI(G);
G.audio = new Audio();
const realAudio = G.audio;
G.audioOut = realAudio;   // host in co-op: a proxy that also sends world sounds to the clients (setupHostOutputs)
G.vm = new Viewmodel(camera);
G.input.bindTouch(document.getElementById('touch'));
G.damageEnemy = (e, a, s) => damageEnemy(G, e, a, s);
G.hurtPlayer = (a, x, z, s, P) => hurtPlayer(G, a, x, z, s, P);
G.spawnNear = (t, x, z) => spawnEnemy(G, t, x, z);
// lighting the beacon happens inside a player's update: start the stand after the player loop (world news for everyone)
G.startStand = () => { if (G.ctxP && G.players.length > 1) G.wantStand = true; else startStand(G); };
G.onSnuffed = (P = G.player) => {
  if (G.coop) { downPlayer(P); return; }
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
const PLAYING = ['walk', 'stand', 'boss', 'bossIntro', 'dawnT', 'snuffed'];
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

function render() {
  renderer.info.reset();
  renderer.clear();
  renderer.render(scene, camera);
  if (G.world && G.phase !== 'title') { renderer.clearDepth(); renderer.render(G.vm.scene, G.vm.cam); }
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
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
  updateHud82(G, dt);
  updateCoopHud();
  realAudio.update(G);
  // MUSIC HOOK: the adaptive score rides the audio context once a user gesture has created it (G.noMusic: QA A/B switch)
  if (realAudio.ctx && !G.noMusic) { initMusic(realAudio.ctx, realAudio.musicBus, { verb: realAudio.verb, audio: realAudio }); updateMusic(gameMusicState(G, realAudio), dt); }
  if (!G.qaNoRender) render();
}
// a co-op host keeps the night running while its tab is hidden (requestAnimationFrame stops there)
setInterval(() => {
  if (G.netRole !== 'host' || !document.hidden || !net.inGame) return;
  for (let i = 0; i < 6; i++) simStep(STEP, i === 0);
  net.tickHost(0.1);
}, 100);

// ------------------------------------------------------------------ screens / flow
function enterPlay(fromClick) {
  G.paused = false;
  G.ui.screen(null);
  G.input.enabled = true;
  G.input.clear();
  if (fromClick && !G.input.isTouch && !G.testMode) G.input.requestLock();
}
function setKillRule(v) {
  G.killRule = v; DATA.killRule = v;
  document.querySelectorAll('#killrule button, #killrule2 button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
}
document.querySelectorAll('#killrule button, #killrule2 button').forEach((b) => b.addEventListener('click', () => setKillRule(b.dataset.v)));

function parseHash() {
  const h = decodeURIComponent(location.hash || '').replace(/^#/, '');
  const out = { tutorial: /tutorial/.test(h), test: /(^|[-_&,])test($|[-_&,])/.test(h) || h.startsWith('test') };
  const m = h.match(/seed[-=_]?(\d+)/);
  if (m) out.seed = Number(m[1]);
  if (/overlap/.test(h)) out.killRule = 'overlap';
  return out;
}
const randomSeed = () => Math.floor(Math.random() * 99999) + 1;
const hashOpts = parseHash();
const seedInput = document.getElementById('seed');
seedInput.value = hashOpts.seed || randomSeed();
document.getElementById('reseed').addEventListener('click', () => { seedInput.value = randomSeed(); });
if (hashOpts.killRule) setKillRule(hashOpts.killRule);

function startRun(seed) {
  G.audio.init();
  G.paused = false;
  G.bossDeadT = 0;
  newRun(G, seed);
  G.phaseT = 0;
  enterPlay(true);
}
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
  startRun(s);
});
document.getElementById('again').addEventListener('click', () => startRun(randomSeed()));
document.getElementById('same').addEventListener('click', () => startRun(G.seed));
document.getElementById('resume').addEventListener('click', () => { G.audio.init(); enterPlay(true); });
document.getElementById('restart').addEventListener('click', () => { if (G.netRole === 'host') coopStart(G.seed); else startRun(G.seed); });
document.getElementById('leave').addEventListener('click', () => { net.close('left'); location.hash = ''; location.reload(); });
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
// the title theme needs a running AudioContext: the first click / key on the title creates it (browsers need a gesture)
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { if (!G.testMode) realAudio.init(); }, { once: true, capture: true });
document.querySelectorAll('#maprot button').forEach((b) => b.addEventListener('click', () => G.ui.setMapRotate(b.dataset.v === 'on')));

function pause() {
  if (!['walk', 'stand', 'boss', 'bossIntro', 'dawnT'].includes(G.phase)) return;
  G.paused = !G.coop; G.input.enabled = false; G.input.clear();
  G.input.exitLock();
  document.getElementById('restart').classList.toggle('hidden', G.netRole === 'client');
  document.getElementById('leave').classList.toggle('hidden', !G.coop);
  document.getElementById('pause').querySelector('h2').textContent = G.coop ? 'MENU' : 'PAUSED';
  document.getElementById('pause-note').textContent = G.coop ? 'Co-op: the night keeps going while this menu is open. Resume quickly!' : G.input.isTouch ? '' : G.input.noLock
    ? 'Mouse capture was refused: move the mouse to look, hold the cursor at a screen edge or use the left/right arrows to turn. Click the game to try capturing again.'
    : 'Left/right arrows also turn.';
  G.ui.screen('pause');
  const pt = document.getElementById('pause-team');
  pt.classList.toggle('hidden', !G.coop);
  if (G.coop) pt.innerHTML = `<div class="to-h caps">The team \u00B7 classes, abilities and cards (hold Tab in play)</div>${teamHTML(G)}`;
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
  if ((code === 'Escape' || code === 'KeyP') && G.input.enabled && (G.input.noLock || !G.input.locked)) pause();
};

document.getElementById('controls-touch').classList.toggle('hidden', !isCoarse);
document.getElementById('controls-desktop').classList.toggle('hidden', isCoarse);
if (isCoarse) G.input.setTouch(true);


// ------------------------------------------------------------------ online co-op (v7, src/net.js)
// Sounds every client should hear when the host's world makes them (the rest are one player's own: denied, hurt, ...).
const BROADCAST = new Set(['relight', 'plant', 'snuff', 'houseSaved', 'houseLost', 'burst', 'crit', 'sizzle', 'zap', 'bellLamp', 'enemyDie',
  'growl', 'telegraph', 'mirror', 'phase', 'slam', 'gulp', 'snufferHiss', 'beaconStart', 'beaconBell', 'dawn', 'surgeWarn', 'win', 'ledger',
  'watcherCue', 'watcherScatter', 'watcherCommit', 'surgeSpent', 'emberSpawn', 'barFull', 'mend', 'sanctuary', 'flare', 'bellAbility', 'flash', 'lampPickup',
  'ratchet', 'springThunk', 'steamHiss', 'splice', 'decoyBurst', 'tripZap']);
const UI_EVENTS = ['toast', 'hint', 'caption', 'hurt', 'flash', 'pulseOil', 'oilSpent', 'banner', 'fade', 'clearHints'];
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
  // banners and fades are always world news; a toast is when it happens outside any one player's update
  for (const m of ['toast', 'banner', 'fade']) {
    const f = realUI['_' + m] = realUI[m].bind(realUI);
    realUI[m] = (...a) => { f(...a); if (G.netRole === 'host' && (m !== 'toast' || !G.ctxP)) net.event(['u', m, ...a]); };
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
  net.broadcast({ k: 'start', seed, roster: G.roster.map(({ id, name, color }) => ({ id, name, color })), killRule: G.killRule });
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
  G.coopScale = 1 + DATA.coop.scalePerExtraPlayer * (G.players.length - 1);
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
  enterPlay(true);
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
  setKillRule(m.killRule || 'beam');
  G.avatars.clear();
  startRun(m.seed);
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
  enterPlay(true);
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
function renderNow(dt = 0.016) { if (G.qaNoRender) return; syncVisuals(dt); G.ui.update(dt); render(); }
window.__game = {
  get state() {
    const P = G.player, W = G.world, ch = G.chain;
    return {
      phase: G.phase, night: G.night + 1, seed: G.seed, paused: G.paused, killRule: G.killRule,
      player: { x: P.x, z: P.z, y: +(P.y || 0).toFixed(3), cls: P.cls, yaw: P.yaw, pitch: P.pitch, alive: P.alive, inMurk: !!P.inMurk, connLevel: P.connLevel || 0, oilRate: P.oilRate || 0,
        plantPreview: P.plantPreview ? { ...P.plantPreview } : null, interact: P.interact.target ? P.interact.target.kind : null },
      oil: P.oil, glowRadius: P.glowR, heat: P.heat, overheated: P.lock > 0, beamOn: P.beamOn, lampCharges: P.lamps, lampType: P.lampType,
      lamps: G.lamps.map((l) => ({ type: l.type, x: l.x, z: l.z, connected: !!l.connected, gutter: l.gutterT || 0 })),
      streetLamps: W ? { lit: W.streetLamps.filter((l) => l.lit).length, connected: W.streetLamps.filter((l) => l.lit && l.connected).length, total: W.streetLamps.length } : null,
      houses: W ? { saved: W.houses.filter((h) => h.state === 'saved').length, lost: W.houses.filter((h) => h.state === 'lost').length, total: W.houses.length } : null,
      runHouses: { saved: G.stats.saved, lost: G.stats.lost },
      enemyCount: G.enemies.filter((e) => !e.dead).length,
      enemies: G.enemies.filter((e) => !e.dead).map((e) => ({ id: e.id, type: e.type, x: +e.x.toFixed(2), z: +e.z.toFixed(2), hp: +e.hp.toFixed(1), level: e.lvl, surge: !!e.surge })),
      chain: { connected: ch.connectedCount, cut: ch.cutCount, reclaimed: ch.reclaimed, hearthScale: ch.hearthScale, frontier: ch.frontier.length,
        bridges: ch.bridges, looped: ch.looped, exposed: ch.exposedCount, roots: ch.roots.length, lastRelink: ch.lastRelink, lastCut: ch.lastCut },
      oilCost: relightCost(G), pickups: G.pickups.map((p) => ({ x: p.x, z: p.z, from: p.from })), mapRotate: !!G.ui.mapRotate,
      reclaimed: ch.reclaimed,
      surge: { nextIn: G.surge.cur ? 0 : G.surge.nextT, active: !!G.surge.cur, phase: G.surge.cur ? G.surge.cur.phase : null, count: G.surge.count, marker: G.surge.marker() },
      depth: W ? depthOf(G) : 0,
      beacon: W ? { progress: W.beacon.progress, lit: W.beacon.lit, x: W.beacon.x, z: W.beacon.z, useX: W.beacon.useX, useZ: W.beacon.useZ, connected: !!W.beacon.connected } : null,
      hearth: W ? { x: W.hearth.x, z: W.hearth.z } : null, districtSize: W ? W.E : 0,
      lightAtPlayer: G.lightLevelAtPlayer, cards: G.cards.slice(), draft: (G.draft || []).map((c) => c.id),
      stats: { ...G.stats }, nightTime: G.nightStats.time, fps: G.fps, time: G.time, drawCalls: renderer.info.render.calls, pixelRatio,
      coop: G.coop ? { role: G.netRole, players: G.players.length, localId: G.local.id, state: P.state, downT: P.downT } : null,
      // v8
      oilGauge: G.vm.gaugeState ? { ...G.vm.gaugeState } : null,
      station: P.station ? { kind: P.station, dry: !!P.stationDry, refilling: !!P.refilling } : null,
      oilCap: DATA.player.maxOil * DATA.player.oilTrickleCap, atCap: !!P.atCap,
      watchers: G.enemies.filter((e) => !e.dead && (e.state === 'watch' || e.state === 'scatter')).length,
      embers: W ? { embers: W.streetLamps.filter((l) => !l.lit && l.ember).length, dimOnly: W.streetLamps.filter((l) => l.lit && l.dimOnly).length } : null,
      surgeStage: { hush: !!G.surge.hush, quiet: !!(G.surge.quiet && G.surge.quiet(G)), drag: G.surge.drag || 0, flicker: G.surge.lastFlicker || 0 },
    };
  },
  start(seed = 1, killRule) { if (killRule) setKillRule(killRule); startRun(seed); G.input.exitLock(); },
  teleport(x, z) { G.player.x = x; G.player.z = z; renderNow(); },
  look(yaw, pitch = G.player.pitch) { G.player.yaw = yaw; G.player.pitch = pitch; renderNow(); },
  lookAt(x, z, pitch = -0.1) { G.player.yaw = Math.atan2(-(x - G.player.x), -(z - G.player.z)); G.player.pitch = pitch; renderNow(); },
  setPaused(b) { G.paused = !!b; G.manualStep = !!b; },
  step(dt = 1 / 60) { const n = Math.max(1, Math.round(dt / STEP)); for (let i = 0; i < n; i++) simStep(STEP, i === 0); renderNow(n * STEP); return this.state; },
  god(b = true) { G.god = !!b; },
  hold(inputs) { G.forceInput = inputs ? { moveX: 0, moveY: 0, ...inputs } : null; },
  spawn(type, x, z) { const e = spawnEnemy(G, type, x, z); e.rise = 1; return G.enemies.length; },
  plant(x, z, type = 'lamp') { plantLamp(G, x, z, type); },
  setOil(v) { G.player.oil = v; },
  relight(i) { relightStreetLamp(G, G.world.streetLamps[i]); },
  saveHouse(i) { saveHouse(G, G.world.houses[i]); },
  houseInfo() { return G.world.houses.map((h) => ({ id: h.id, name: h.name, x: h.x, z: h.z, lanternX: h.lanternX, lanternZ: h.lanternZ, lightX: h.lightX, lightZ: h.lightZ, state: h.state, connected: !!h.connected, anchor: !!h.anchor })); },
  streetLampInfo() { return G.world.streetLamps.map((l) => ({ id: l.id, x: l.x, z: l.z, lit: l.lit, connected: !!l.connected, gutter: l.gutterT || 0, cutValue: l.cutValue || 0, kind: l.kind, looped: !!(l.lit && l.looped), exposed: !!(l.lit && l.exposed) })); },
  // the chain of light: every source with its link radius and state; links drawn on the ground
  // nodes: every source (root = Hearth or anchored house; looped = two ways home; exposed = one lost link/lamp cuts it off);
  // links: count (kept for old callers); linkList: [i, j, bridge] for links between connected lights (indices into nodes)
  chainInfo() {
    const ch = G.chain, idx = new Map(ch.nodes.map((n, i) => [n.key, i]));
    return { nodes: ch.nodes.map((n) => ({ kind: n.kind, key: n.key, id: n.kind === 'street' ? n.obj.id : n.kind === 'house' ? n.obj.id : undefined, x: n.x, z: n.z, r: n.r,
        connected: n.connected, cutValue: n.obj.cutValue || 0, root: !!n.root, looped: !!n.looped, exposed: !!n.exposed })),
      links: ch.links.length,
      linkList: ch.links.filter((L) => L[2]).map((L) => [idx.get(L[0].key), idx.get(L[1].key), !!L[3]]),
      bridges: ch.bridges, looped: ch.looped, exposed: ch.exposedCount,
      roots: ch.roots.map((n) => ({ kind: n.kind, x: n.x, z: n.z, id: n.kind === 'house' ? n.obj.id : undefined })),
      reclaimed: ch.reclaimed, hearthScale: ch.hearthScale, blocks: ch.blockFrac.slice() };
  },
  oilCost() { return relightCost(G); },
  pickups() { return G.pickups.map((p) => ({ x: p.x, z: p.z, from: p.from })); },
  mapRotate(on) { if (on !== undefined) G.ui.setMapRotate(!!on); return !!G.ui.mapRotate; },
  mapArrow() { return G.ui.mapArrow ? { ...G.ui.mapArrow } : null; },
  poweredAt(x, z) { return poweredAt(G, x, z); },
  reclaimed() { return G.chain.reclaimed; },
  surgeTimer() { return G.surge.cur ? { active: true, phase: G.surge.cur.phase, t: G.surge.cur.t } : { active: false, nextIn: G.surge.nextT }; },
  forceSurge() { G.surge.force(G); return this.surgeTimer(); },
  // nav: the next point to walk toward (tx, tz) from the player, around the blocks; path distance in metres
  navNext(tx, tz, fx = G.player.x, fz = G.player.z) { const nav = G.world.nav, f = fieldTo(nav, tx, tz, G.time, 1.0); const [x, z] = stepAlong(nav, f, fx, fz); return { x, z, d: pathDist(nav, f, fx, fz) }; },
  pathDist(ax, az, bx, bz) { const nav = G.world.nav, f = fieldTo(nav, bx, bz, G.time, 1.0); return pathDist(nav, f, ax, az); },
  reach() { return G.world.reach; },
  pickCard(i = 0) { if (G.coop) { this.coopPick(i); return; } if (G.draft && G.draft[i]) pickCard(G.draft[i]); },
  skipTo(phase) {
    const W = () => G.world;
    if (phase === 'night2' || phase === 'night3') { startNight(G, phase === 'night2' ? 1 : 2); enterPlay(false); }
    else if (phase === 'walk') { startNight(G, G.night); enterPlay(false); }
    else if (phase === 'stand' || phase === 'boss' || phase === 'dawn') {
      if (phase === 'boss' && G.night !== 2) { startNight(G, 2); enterPlay(false); }
      const b = W().beacon; G.player.x = b.useX; G.player.z = b.useZ;
      G.player.yaw = Math.atan2(-(b.x - b.useX), -(b.z - b.useZ));
      startStand(G);
      if (phase !== 'stand') { W().beacon.progress = 1; updateRun(G, 0); }
      if (phase === 'boss') { G.phaseT = 10; updateRun(G, 0); }
      if (phase === 'dawn') { G.phaseT = 10; updateRun(G, 0); }
    } else if (phase === 'win') { G.phase = 'win'; G.onEnd(true); }
    else if (phase === 'lose') { G.onSnuffed(); G.phaseT = 10; updateRun(G, 0); }
    renderNow();
    return G.phase;
  },
  tutorial(on = true) { G.tutorialInTest = !!on; G.ui.hintShown.delete('tutorialDone'); startNight(G, 0); enterPlay(false); renderNow(); return this.tutorialState(); },
  tutorialState() { return G.tut ? { step: G.tut.i, id: G.tut.cur, pressure: G.tut.pressure, hint: G.ui.sticky, t: G.tut.t } : null; },
  endTutorial() { endTutorial(G); },
  hintText() { return document.getElementById('hint').style.opacity > 0 ? document.getElementById('hint').textContent : ''; },
  feedbackUrl: () => feedbackUrl(G), runStats: () => runStats(G),
  pause() { pause(); return G.paused; },
  render: renderNow,
  // ---- co-op (v7)
  net() { return { ...net.info(), lastDrop: net.lastDrop || null, lost: net.lostWhy || null }; },
  players() {
    return G.players.map((P) => ({ id: P.id, name: P.name, x: +P.x.toFixed(2), z: +P.z.toFixed(2), yaw: +P.yaw.toFixed(3), oil: +P.oil.toFixed(1), state: P.state,
      alive: P.alive, downT: +(P.downT || 0).toFixed(1), reviveP: +(P.reviveP || 0).toFixed(2), lamps: P.lamps, beamOn: !!P.beamOn,
      local: P === G.local, remote: !!P.remote, replica: !!P.replica, cards: (P.cards || []).slice(), color: P.color, cls: P.cls, y: +(P.y || 0).toFixed(2), offers: (P.offers || []).map((o) => o.cards.slice()), interact: P.interact && P.interact.target ? { kind: P.interact.target.kind, label: P.interact.target.label, p: +(P.interact.progress || 0).toFixed(2) } : null }));
  },
  hostGame() { realAudio.init(); showCoop('host'); return net.host().then((c) => { renderCoop(); return c; }); },
  // v8.2 class: get, or set (solo: also re-kits the player now; co-op lobby: use coopClass)
  class(c) {
    if (c === undefined) return G.player.cls || G.cls;
    if (!DATA.classes[c]) return null;
    G.cls = c;
    if (G.world && !G.coop) { setPlayerClass(G, G.player, c); renderNow(); }
    return G.player.cls;
  },
  // host QA: re-kit a co-op player with another class mid-run (synced to the clients with the cards)
  qaSetClass(id, c) { const P = G.players.find((Q) => Q.id === id); if (!P || G.netRole === 'client' || !DATA.classes[c]) return null; setPlayerClass(G, P, c); G.cardsDirty = true; return P.cards.slice(); },
  coopClass(c) { chooseCoopClass(c); renderCoop(); return true; },
  lobby() { return (net.lobby || []).map((p) => ({ ...p })); },
  joinGame(code) { realAudio.init(); showCoop('join'); return net.join(code).then((ok) => { if (ok && !G.qaNoAutoClass) net.send({ k: 'cls', c: G.cls }); renderCoop(); return ok; }); },
  coopStart(seed) { coopStart(seed); G.input.exitLock(); return G.phase; },
  setPlayerOil(id, v) { const P = G.players.find((Q) => Q.id === id); if (P) { P.oil = v; if (v <= 0 && P.alive) G.onSnuffed(P); } return P ? P.state : null; },
  coopPick(i = 0) { const P = G.local; if (G.netRole === 'client') { const c = G.draft && G.draft[i]; if (c) { net.send({ k: 'pick', id: c.id }); markPicked(c.id); } } else if (P.draft && P.draft[i] && !P.pick) { P.pick = P.draft[i]; markPicked(P.pick.id); afterPick(); } },
  noRender(b = true) { G.qaNoRender = !!b; },
  // ---- v8
  stations() { return stationInfo(G); },
  embers() { return G.world.streetLamps.filter((l) => l.ember || l.dimOnly).map((l) => ({ id: l.id, x: l.x, z: l.z, lit: !!l.lit, ember: !!l.ember, dimOnly: !!(l.lit && l.dimOnly), connected: !!l.connected })); },
  watchers() { return G.enemies.filter((e) => !e.dead && (e.state === 'watch' || e.state === 'scatter')).map((e) => ({ id: e.id, type: e.type, state: e.state, x: +e.x.toFixed(2), z: +e.z.toFixed(2), watchT: +(e.watchT || 0).toFixed(1), commitAt: e.commitAt })); },
  watcherCount() { return watcherCount(G); },
  watch(type, x, z) { const e = spawnEnemy(G, type, x, z); e.rise = 1; startWatch(G, e, G.player); return e.id; },
  oilGauge() { return G.vm.gaugeState ? { ...G.vm.gaugeState } : null; },
  partnerArcs() { return G.avatars.info(); },
  events(name = 'reclaim') { if (!G.qaEvents) { G.qaEvents = { reclaim: { n: 0, gained: 0 } }; G.on('reclaim', (d) => { G.qaEvents.reclaim.n++; G.qaEvents.reclaim.gained += d.gained; }); } return G.qaEvents[name]; },
  snuff(i, ember = true) { const l = G.world.streetLamps[i]; l.cutValue = 0; l.gutterT = 0; snuffStreetLamp(G, l, ember); return { lit: l.lit, ember: !!l.ember }; },
  setReservoir(kind, id, v) { const o = kind === 'hearth' ? G.world.hearth : G.world.houses.find((h) => h.id === id); if (o) o.res = v; return !!o; },
  teleportPlayer(id, x, z) { const P = G.players.find((Q) => Q.id === id); if (P) { P.x = x; P.z = z; if (P.net) P.net.t = undefined; } return !!P; },
  levelAt(x, z) { return levelAt(G, x, z); },
  // ---- v8.2
  bar() { return G.bar ? { v: G.bar.v, need: G.bar.need, picks: G.barPicks || 0, embers: (G.barEmbers || []).length, full: !!(G.bar.full && G.time - G.bar.full < 2.5) } : null; },
  barEmbers() { return (G.barEmbers || []).map((e) => ({ id: e.id, x: +e.x.toFixed(2), z: +e.z.toFixed(2), tx: +(e.tx ?? e.x).toFixed(2), tz: +(e.tz ?? e.z).toFixed(2), why: e.why, t: +(e.t || 0).toFixed(2), lit: G.world ? poweredAt(G, e.tx ?? e.x, e.tz ?? e.z) : 0 })); },
  spawnEmbers(x, z, n = 1) { spawnBarEmbers(G, x, z, n, 'qa'); return (G.barEmbers || []).length; },
  fillBar(n) { if (!G.bar) return null; if (n === undefined) n = G.bar.need - G.bar.v; G.bar.v += n; if (G.bar.v >= G.bar.need) barFull(G); return this.bar(); },
  offers(id) { const P = id === undefined ? G.local || G.player : G.players.find((Q) => Q.id === id); return P ? { offers: (P.offers || []).map((o) => o.cards.slice()), owed: P.owed || 0, canPick: canPick(P), pause: G.pickPause ? +G.pickPause.t.toFixed(2) : 0 } : null; },
  deal(id) { const P = id === undefined ? G.local || G.player : G.players.find((Q) => Q.id === id); if (!P || G.netRole === 'client') return null; const o = dealOffer(G, P); return o ? o.cards.slice() : null; },
  pick(i = 0, force = false) {
    const P = G.local || G.player;
    if (G.netRole === 'client') { if (!P.offers || !P.offers.length) return null; const id = P.offers[0].cards[i]; net.send({ k: 'cpick', i }); return id || null; }
    const c = pickOffer(G, P, i, force); if (c) renderNow(); return c ? c.id : null;
  },
  ability(slot = 0) {
    const P = G.local || G.player;
    if (G.netRole === 'client') { net.send({ k: 'ab', s: slot }); return { ok: true, sent: true }; }
    const r = useAbility(G, P, slot); renderNow(); return r;
  },
  cooldowns(id) { const P = id === undefined ? G.local || G.player : G.players.find((Q) => Q.id === id); return P ? cooldowns(G, P) : null; },
  aimPoint(range = 12) { return aimPoint(G, G.player, range); },
  flares() { return (G.flares || []).map((f) => ({ id: f.id, x: f.x, z: f.z, left: +(f.until - G.time).toFixed(2), connected: !!f.connected })); },
  sanctuaries() { return (G.sanct || []).map((q) => ({ id: q.id, x: q.x, z: q.z, res: +q.res.toFixed(1), cap: q.cap, owner: q.owner, left: +(q.until - G.time).toFixed(1) })); },
  pickupLamp(i = null) {
    // your nearest planted lamp (or own[i]) and the pickup prompt you see right now (stand beside it and hold({use:true}) to lift it)
    const P = G.player, own = G.lamps.filter((l) => (l.owner || 0) === (P.id || 0));
    const l = i === null ? own.sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0] : own[i];
    if (!l) return null;
    return { x: l.x, z: l.z, cutValue: l.cutValue || 0, label: P.interact.target && P.interact.target.kind === 'pickup' ? P.interact.target.label : null };
  },
  giveCard(id, n = 1) { const P = G.player, c = CARD[id]; if (!c) return null; for (let i = 0; i < n; i++) applyCard(P, c); computeAllStats(G); G.cardsDirty = true; return P.cards.slice(); },
  losBlocked(x1, z1, x2, z2) { return linkBlocked(G.world, x1, z1, x2, z2); },
  qaPickPause(b = true) { G.qaPickPause = !!b; },
  snuffMarks() { return [...(G.snuffMarks || new Map()).values()].filter((m) => G.time - m.t < 0.6).map((m) => ({ x: m.x, z: m.z, f: +m.f.toFixed(2) })); }, // v8.5
  pickPaused() { return !!G.pickPause; },
  jump() { if (G.forceInput) G.forceInput.jump = true; else G.forceInput = { moveX: 0, moveY: 0, jump: true }; return true; },
  playerY(id) { const P = id === undefined ? G.player : G.players.find((Q) => Q.id === id); return P ? +(P.y || 0).toFixed(3) : null; },
  coopState() { return { players: G.players.map((P) => ({ id: P.id, cls: P.cls, cards: P.cards.slice(), offers: (P.offers || []).map((o) => o.cards.slice()), y: +(P.y || 0).toFixed(2), oil: +P.oil.toFixed(1), lamps: P.lamps })), bar: this.bar(), flares: this.flares() }; },
  volume(v) { if (v !== undefined) setVolume(v); return realAudio.vol; },
  music(v, on) { if (v !== undefined && v !== null) setMusicVol(v); if (on !== undefined) G.noMusic = !on; return musicInfo(); }, // MUSIC HOOK (QA)
  // ---- v8.7 the Tinkerer (tinker.js). Host-side state; on a co-op client these read the snapshot copies.
  traps() { return (G.traps || []).map((t) => ({ id: t.id, x: t.x, z: t.z, power: t.power, owner: t.owner, left: t.until ? +(t.until - G.time).toFixed(1) : null })); },
  decoys() { return (G.decoys || []).map((d) => ({ id: d.id, x: d.x, z: d.z, f: +(d.hold ? d.p / d.hold : d.f || 0).toFixed(2), owner: d.owner })); },
  splices() { return (G.splices || []).map((q) => ({ id: q.id, ax: q.ax, az: q.az, bx: q.bx, bz: q.bz, left: +(q.until - G.time).toFixed(1), l3: !!q.l3, bConnected: q.b ? !!q.b.connected : null })); },
  pinned() { return G.enemies.filter((e) => !e.dead && e.pinUntil > G.time).map((e) => ({ id: e.id, type: e.type, x: +e.x.toFixed(2), z: +e.z.toFixed(2), left: +(e.pinUntil - G.time).toFixed(2) })); },
  placeTrap(x, z, level = 1) { if (G.netRole === 'client') return null; const t = placeTrap(G, G.player, x, z, level); return { id: t.id, x: t.x, z: t.z, power: t.power }; },
  placeDecoy(x, z, level = 1) { if (G.netRole === 'client') return null; const d = throwDecoy(G, G.player, x, z, level); return { id: d.id, x: d.x, z: d.z }; },
  pinEnemy(id, secs = 2) { const e = G.enemies.find((q) => q.id === id); return e ? pinEnemy(G, e, secs) : false; },
  trapPower(x, z) { return trapPower(G, x, z); },
  snuffSlow(kind = 'lamp') { return snuffSlow(G, kind); },
  surgeWarn() { return G.surge.warnTime(G); },
  relitCost(i) { const l = G.world.streetLamps[i]; return l ? relightCostFor(G, l) : null; },
  lampWire(i = 0) { const l = G.lamps.filter((q) => q.type === 'tripwire')[i]; return l ? { x: l.x, z: l.z, to: l.wireTo ? { x: l.wireTo.x, z: l.wireTo.z } : null } : null; },
};

// ------------------------------------------------------------------ boot
if (hashOpts.test) {
  G.testMode = true;
  G.tutorialInTest = hashOpts.tutorial;
  G.ui.resetHints();
  newRun(G, hashOpts.seed || 1);
  G.ui.screen(null);
  G.input.enabled = true;
} else {
  // title backdrop: the first street of this seed, a few lights already burning
  newRun(G, Number(seedInput.value) || 1);
  G.phase = 'title';
  const W = G.world, H = W.hearth;
  // title backdrop: a few lamps relit out from the Hearth, the rest of the district dark
  W.streetLamps.filter((l) => Math.hypot(l.x - H.x, l.z - H.z) < 30).forEach((l) => relightStreetLamp(G, l));
  updateChain(G, 0.016);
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
