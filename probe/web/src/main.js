// The Lamplighters design probe: boot, main loop, fixed-step simulation, QA hooks (window.__game).
import * as THREE from 'three';
import { DATA } from './data.js';
import { U } from './shaders.js';
import { FX } from './fx.js';
import { Tide } from './tide.js';
import { Input } from './input.js';
import { UI } from './ui.js';
import { Audio } from './audio.js';
import { levelAt } from './light.js';
import { buildLights, updateLamps, collectHalos, plantLamp, relightStreetLamp } from './lamps.js';
import { updateHouses, saveHouse } from './houses.js';
import { updateEnemies, damageEnemy, doBurst, spawnEnemy } from './enemies.js';
import { updatePlayer, hurtPlayer, Viewmodel, makePlayer } from './player.js';
import { routeS } from './world.js';
import { newRun, startNight, startStand, updateRun, draftChoices, takeCard, computeStats } from './run.js';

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
function skyTexture() {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 512;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 512);
  grd.addColorStop(0, '#0a1719'); grd.addColorStop(0.55, '#1d3d40'); grd.addColorStop(0.8, '#21454a'); grd.addColorStop(1, DATA.palette.fog);
  g.fillStyle = grd; g.fillRect(0, 0, 2048, 512);
  // smog curls
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.fillStyle = 'rgba(8,20,22,0.55)';
  for (let i = 0; i < 26; i++) {
    const x = rnd() * 2048, y = 120 + rnd() * 200, r = 40 + rnd() * 90;
    g.beginPath(); g.ellipse(x, y, r * 1.8, r * 0.55, 0, 0, Math.PI * 2); g.fill();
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
  layer('#19363a', 430, 40, 110, 40, 90);
  // lighthouse on the far skyline (the harbour light)
  g.fillStyle = '#132b2e';
  g.beginPath(); g.moveTo(1500, 440); g.lineTo(1512, 250); g.lineTo(1536, 250); g.lineTo(1548, 440); g.fill();
  g.fillRect(1506, 238, 36, 14); g.fillRect(1515, 214, 18, 24);
  g.beginPath(); g.moveTo(1512, 214); g.lineTo(1524, 198); g.lineTo(1536, 214); g.fill();
  const bg = g.createLinearGradient(1530, 220, 1800, 170);
  bg.addColorStop(0, 'rgba(255,210,130,0.55)'); bg.addColorStop(1, 'rgba(255,210,130,0)');
  g.fillStyle = bg; g.beginPath(); g.moveTo(1530, 222); g.lineTo(1840, 150); g.lineTo(1850, 215); g.closePath(); g.fill();
  g.fillStyle = '#ffd98a'; g.fillRect(1517, 220, 14, 12);
  layer('#142c2f', 470, 30, 90, 50, 120);
  g.fillStyle = DATA.palette.fog; g.fillRect(0, 470, 2048, 42);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.repeat.x = 2;
  return t;
}
const sky = new THREE.Mesh(new THREE.CylinderGeometry(200, 200, 120, 32, 1, true),
  new THREE.MeshBasicMaterial({ map: skyTexture(), side: THREE.BackSide, depthWrite: false, fog: false }));
sky.renderOrder = -10;
scene.add(sky);

// ------------------------------------------------------------------ game state
const G = window.G = {
  scene, camera, renderer, data: DATA,
  phase: 'title', phaseT: 0, paused: false, time: 0, fps: 60, god: false,
  killRule: DATA.killRule, seed: 1, night: 0, testMode: false,
  lights: [], beam: { on: false, ox: 0, oz: 0, dx: 0, dz: 1, range: 15, cos: 0.96 },
  lamps: [], enemies: [], pendingBursts: [], cards: [], unlockedLamps: ['lamp'],
  world: null, player: makePlayer(), stats0: computeStats([]),
  stats: { saved: 0, lost: 0, kills: 0, bursts: 0, crits: 0, overheats: 0, lampsRelit: 0, lampsPlanted: 0, damageTaken: 0, time: 0 },
  nightStats: { saved: 0, lost: 0, houses: 0, time: 0 },
  lightLevelAtPlayer: 0, forceInput: null,
};
G.fx = new FX(scene);
G.tide = new Tide(scene);
G.input = new Input(canvas);
G.ui = new UI(G);
G.audio = new Audio();
G.vm = new Viewmodel(camera);
G.input.bindTouch(document.getElementById('touch'));
G.damageEnemy = (e, a, s) => damageEnemy(G, e, a, s);
G.hurtPlayer = (a, x, z, s) => hurtPlayer(G, a, x, z, s);
G.spawnNear = (t, x, z) => spawnEnemy(G, t, x, z);
G.startStand = () => startStand(G);
G.onSnuffed = () => {
  const P = G.player;
  if (!P.alive || !['walk', 'stand', 'boss', 'bossIntro'].includes(G.phase)) return;
  P.alive = false; P.oil = 0; P.glowR = 0; P.litR = 0; P.beamOn = false;
  G.phase = 'snuffed'; G.phaseT = 0;
  G.audio.snuffedOut();
  G.ui.banner('SNUFFED', 'The Murk closes in', 1e9);
  setTimeout(() => G.ui.fade(true), 900);
};
G.onDawn = () => {
  G.input.enabled = false; G.input.exitLock(); G.input.clear();
  const choices = draftChoices(G);
  G.draft = choices;
  G.ui.showDawn(G, choices, (card) => pickCard(card));
};
function pickCard(card) {
  if (G.phase !== 'dawn') return;
  takeCard(G, card);
  G.audio.click();
  startNight(G, G.night + 1);
  enterPlay(true);
}
G.onEnd = (won) => {
  G.input.enabled = false; G.input.exitLock(); G.input.clear();
  G.ui.showEnd(G, won);
};

// ------------------------------------------------------------------ simulation
const STEP = 1 / 60;
const PLAYING = ['walk', 'stand', 'boss', 'bossIntro', 'dawnT', 'snuffed'];
function simStep(dt, first) {
  let inp = G.input.consume(first);
  if (G.forceInput) inp = { ...inp, ...G.forceInput, lookX: first ? (G.forceInput.lookX || 0) : 0, lookY: first ? (G.forceInput.lookY || 0) : 0, plantPressed: first && G.forceInput.plantPressed, cyclePressed: false };
  if (G.forceInput && G.forceInput.plantPressed && first) G.forceInput.plantPressed = false;
  G.lastInput = inp;
  G.time += dt;
  U.uTime.value = G.time;
  if (!G.world) return;
  buildLights(G);
  if (PLAYING.includes(G.phase)) {
    if (['walk', 'stand', 'boss', 'bossIntro'].includes(G.phase)) updatePlayer(G, dt, inp);
    else { G.beam.on = false; G.player.beamOn = false; }
    updateEnemies(G, dt);
    updateLamps(G, dt);
    if (G.phase === 'walk' || G.phase === 'stand') { updateHouses(G); G.tide.update(G, dt); }
    updateRun(G, dt);
    for (const b of G.pendingBursts) b.t -= dt;
    const ready = G.pendingBursts.filter((b) => b.t <= 0);
    G.pendingBursts = G.pendingBursts.filter((b) => b.t > 0);
    for (const b of ready) doBurst(G, b);
  }
  G.fx.update(dt);
}

function syncVisuals(dt) {
  const P = G.player;
  if (!G.world) return;
  buildLights(G);
  G.tide.sync(G);
  const [sx, sy, sz] = G.fx.shakeOffset();
  const bobY = Math.sin(P.bob * 2) * 0.035 * Math.min(1, P.moving);
  const deadDrop = P.alive ? 0 : Math.min(1.1, G.phaseT * 0.6);
  camera.position.set(P.x + sx, DATA.player.eyeHeight + bobY + sy - deadDrop, P.z + sz);
  camera.rotation.set(P.pitch + (P.hurtT > 0 ? P.hurtT * 0.08 : 0), P.yaw, P.alive ? 0 : Math.min(0.5, G.phaseT * 0.3));
  sky.position.set(P.x, 38, P.z);
  U.uCam.value.copy(camera.position);
  U.uOilLow.value = Math.max(0, Math.min(1, (30 - P.oil) / 30));
  const B = G.beam;
  U.uBeamA.value.set(B.ox, B.oz, B.dx, B.dz);
  U.uBeamB.value.set(B.range, B.cos, B.on ? 1 : 0, 0);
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
  if (!G.paused && !G.manualStep) {
    acc += dt;
    let n = 0, first = true;
    while (acc >= STEP && n < 6) { simStep(STEP, first); first = false; acc -= STEP; n++; }
    if (n === 6) acc = 0;
  } else dt = 0;
  syncVisuals(dt);
  G.ui.update(dt || 0.016);
  G.audio.update(G);
  render();
}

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
  const out = { test: /(^|[-_&,])test($|[-_&,])/.test(h) || h.startsWith('test') };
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
document.getElementById('start').addEventListener('click', () => {
  const s = parseInt(seedInput.value, 10) || randomSeed();
  if (G.input.isTouch) { try { document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => {}); } catch (e) { /* ignore */ } }
  startRun(s);
});
document.getElementById('again').addEventListener('click', () => startRun(randomSeed()));
document.getElementById('same').addEventListener('click', () => startRun(G.seed));
document.getElementById('resume').addEventListener('click', () => { G.audio.init(); enterPlay(true); });
document.getElementById('restart').addEventListener('click', () => startRun(G.seed));
document.getElementById('btn-pause').addEventListener('pointerdown', () => pause());
document.getElementById('sens').addEventListener('input', (e) => { G.input.sens = Number(e.target.value); });
document.getElementById('vol').addEventListener('input', (e) => G.audio.setVolume(Number(e.target.value)));

function pause() {
  if (!['walk', 'stand', 'boss', 'bossIntro', 'dawnT'].includes(G.phase)) return;
  G.paused = true; G.input.enabled = false; G.input.clear();
  G.input.exitLock();
  document.getElementById('pause-note').textContent = G.input.noLock ? 'Mouse capture is not available here: move the mouse to look, arrows also walk.' : '';
  G.ui.screen('pause');
}
G.input.onLockChange = (locked) => {
  if (!locked && G.input.enabled && !G.testMode) pause();
};
G.input.onKey = (code) => {
  if (code === 'KeyH') { G.ui.debug = !G.ui.debug; G.ui.show('debug', G.ui.debug); }
  if ((code === 'Escape' || code === 'KeyP') && G.input.enabled && (G.input.noLock || !G.input.locked)) pause();
};

document.getElementById('controls-touch').classList.toggle('hidden', !isCoarse);
document.getElementById('controls-desktop').classList.toggle('hidden', isCoarse);
if (isCoarse) G.input.setTouch(true);

// ------------------------------------------------------------------ QA hooks
function renderNow(dt = 0.016) { if (G.qaNoRender) return; syncVisuals(dt); G.ui.update(dt); render(); }
window.__game = {
  get state() {
    const P = G.player;
    return {
      phase: G.phase, night: G.night + 1, seed: G.seed, paused: G.paused, killRule: G.killRule,
      player: { x: P.x, z: P.z, s: P.s, yaw: P.yaw, pitch: P.pitch, alive: P.alive },
      oil: P.oil, glowRadius: P.glowR, heat: P.heat, overheated: P.lock > 0, beamOn: P.beamOn, lampCharges: P.lamps, lampType: P.lampType,
      lamps: G.lamps.map((l) => ({ type: l.type, x: l.x, z: l.z })),
      streetLamps: G.world ? { lit: G.world.streetLamps.filter((l) => l.lit).length, total: G.world.streetLamps.length } : null,
      houses: G.world ? { saved: G.world.houses.filter((h) => h.state === 'saved').length, lost: G.world.houses.filter((h) => h.state === 'lost').length, total: G.world.houses.length } : null,
      runHouses: { saved: G.stats.saved, lost: G.stats.lost },
      enemyCount: G.enemies.filter((e) => !e.dead).length,
      enemies: G.enemies.filter((e) => !e.dead).map((e) => ({ type: e.type, x: +e.x.toFixed(2), z: +e.z.toFixed(2), hp: +e.hp.toFixed(1), level: e.lvl })),
      tide: { s: G.tide.s, speed: G.tide.speed * G.tide.mult, gap: P.s - G.tide.s },
      beacon: G.world ? { progress: G.world.beacon.progress, lit: G.world.beacon.lit, x: G.world.beacon.x, z: G.world.beacon.z } : null,
      routeLength: G.world ? G.world.route.L : 0,
      lightAtPlayer: G.lightLevelAtPlayer, cards: G.cards.slice(), draft: (G.draft || []).map((c) => c.id),
      stats: { ...G.stats }, fps: G.fps, time: G.time, drawCalls: renderer.info.render.calls, pixelRatio,
    };
  },
  start(seed = 1, killRule) { if (killRule) setKillRule(killRule); startRun(seed); G.input.exitLock(); },
  teleport(x, z) { G.player.x = x; G.player.z = z; G.player.s = routeS(G.world, x, z); renderNow(); },
  look(yaw, pitch = G.player.pitch) { G.player.yaw = yaw; G.player.pitch = pitch; renderNow(); },
  lookAt(x, z, pitch = -0.1) { G.player.yaw = Math.atan2(-(x - G.player.x), -(z - G.player.z)); G.player.pitch = pitch; renderNow(); },
  setPaused(b) { G.paused = !!b; G.manualStep = !!b; },
  step(dt = 1 / 60) { const n = Math.max(1, Math.round(dt / STEP)); for (let i = 0; i < n; i++) simStep(STEP, i === 0); renderNow(n * STEP); return this.state; },
  god(b = true) { G.god = !!b; },
  hold(inputs) { G.forceInput = inputs ? { moveX: 0, moveY: 0, ...inputs } : null; },
  spawn(type, x, z) { const e = spawnEnemy(G, type, x, z); e.rise = 1; return G.enemies.length; },
  plant(x, z, type = 'lamp') { plantLamp(G, x, z, type); },
  setOil(v) { G.player.oil = v; },
  setTide(s) { G.tide.s = s; },
  routePoint(s, lat = 0) { const p = G.world.route.sample(s); return { x: p.x + p.nx * lat, z: p.z + p.nz * lat, yaw: Math.atan2(-p.tx, -p.tz) }; },
  relight(i) { relightStreetLamp(G, G.world.streetLamps[i]); },
  saveHouse(i) { saveHouse(G, G.world.houses[i]); },
  houseInfo() { return G.world.houses.map((h) => ({ name: h.name, x: h.x, z: h.z, lanternX: h.lanternX, lanternZ: h.lanternZ, s: h.s, state: h.state, alley: h.alley })); },
  streetLampInfo() { return G.world.streetLamps.map((l) => ({ x: l.x, z: l.z, s: l.s, lit: l.lit })); },
  pickCard(i = 0) { if (G.draft && G.draft[i]) pickCard(G.draft[i]); },
  skipTo(phase) {
    const W = () => G.world;
    if (phase === 'night2' || phase === 'night3') { startNight(G, phase === 'night2' ? 1 : 2); enterPlay(false); }
    else if (phase === 'walk') { startNight(G, G.night); enterPlay(false); }
    else if (phase === 'stand' || phase === 'boss' || phase === 'dawn') {
      if (phase === 'boss' && G.night !== 2) { startNight(G, 2); enterPlay(false); }
      const b = W().beacon; G.player.x = b.useX; G.player.z = b.useZ;
      G.player.yaw = Math.atan2(-(b.x - b.useX), -(b.z - b.useZ));
      G.tide.s = Math.min(G.tide.s, W().route.L - 40);
      startStand(G);
      if (phase !== 'stand') { W().beacon.progress = 1; updateRun(G, 0); }
      if (phase === 'boss') { G.phaseT = 10; updateRun(G, 0); }
      if (phase === 'dawn') { G.phaseT = 10; updateRun(G, 0); }
    } else if (phase === 'win') { G.phase = 'win'; G.onEnd(true); }
    else if (phase === 'lose') { G.onSnuffed(); G.phaseT = 10; updateRun(G, 0); }
    renderNow();
    return G.phase;
  },
  render: renderNow,
  noRender(b = true) { G.qaNoRender = !!b; },
};

// ------------------------------------------------------------------ boot
if (hashOpts.test) {
  G.testMode = true;
  G.ui.resetHints();
  newRun(G, hashOpts.seed || 1);
  G.ui.screen(null);
  G.input.enabled = true;
} else {
  // title backdrop: the first street of this seed, a few lights already burning
  newRun(G, Number(seedInput.value) || 1);
  G.phase = 'title';
  const W = G.world;
  W.streetLamps.slice(0, 4).forEach((l) => relightStreetLamp(G, l));
  W.houses.filter((h) => h.alley < 0).slice(0, 2).forEach((h) => { h.state = 'saved'; W.glass.setAttr('aState', h.part, [1]); });
  const p = W.route.sample(2);
  G.player.x = p.x - 1; G.player.z = p.z; G.player.pitch = 0.08;
  G.fx.reset();
  G.ui.hintQ.length = 0; G.ui.hintShown.delete('move');
  G.ui.screen('title');
}
requestAnimationFrame(frame);
