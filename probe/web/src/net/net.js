// Online co-op (v7): a host-authoritative listen server in the host's browser, peer-to-peer over WebRTC (PeerJS,
// vendored in vendor/peerjs.min.js, loaded only when you pick Host or Join).
//
// The HOST runs the whole night (enemies, lamps, chain, surges, houses, beacon, oil, damage, phases, dawn cards) and sends
// every client a snapshot DATA.coop.snapshotHz times a second. A CLIENT moves its own lamplighter (responsive), sends its
// position and intents (beam, hold-use, plant, switch lamp, card pick) DATA.coop.inputHz times a second, and draws the
// host's world: Murk and teammates DATA.coop.interpDelay s in the past, interpolated; lamps / houses / chain as sent.
//
// Signaling: the public PeerJS server (0.peerjs.com) with Google STUN. `#signal=host:port[/path][,secure]` in the URL
// points it somewhere else (tests use a local `peerjs --port 9000`). There is NO TURN relay: two strict NATs can fail.
import { DATA } from '../core/data.js';
import { flag } from '../core/flags.js';
import { abilitySlots, snuffSlow } from '../rules/cards.js';
import { plantLamp, removeLamp, streetGlass } from '../rules/lamps.js';
import { spawnEnemy, markSnuff } from '../rules/enemies/index.js';
import { enemyVisual, ensureEnemyMesh, enemyDissolve } from '../view/enemyView.js';

const C = DATA.coop;
const ETYPES = ['wisp', 'gloam', 'snuffer', 'lampEater'];
const ESTATES = ['approach', 'retreat', 'tell', 'lunge', 'windup', 'roar', 'drink', 'lampTell', 'lampLunge', 'watch', 'scatter'];
const LTYPES = Object.keys(DATA.lamps.types);
const PSTATES = ['up', 'down', 'out'];
const IKINDS = [null, 'street', 'house', 'beacon', 'revive', 'restore', 'pickup', 'trapPickup'];
const SKINDS = [null, 'hearth', 'house', 'beacon', 'sanctuary'];
// v8.2 per-player ability state on the snapshot row: [28] slot-1 cooldown left, [29] slot-2 left, [30] flags
// (1 overcharged, 2 shuttered, 4 solo flask full), [31] [32] the slots' full cooldowns
function abilityRow(G, P) {
  const s = abilitySlots(P), cd = P.cd || {}, mx = P.cdMax || {};
  const left = (id) => (id ? r1(Math.max(0, (cd[id] || 0) - G.time)) : 0);
  return [left(s[0]), left(s[1]), (P.overT > G.time ? 1 : 0) | (P.shutT > G.time ? 2 : 0) | ((P.flask ?? 1) > 0 ? 4 : 0), r1(mx[s[0]] || 0), r1(mx[s[1]] || 0)];
}
function applyAbilityRow(G, P, r) {
  if (r.length < 33) return;
  const s = abilitySlots(P);
  P.cd = P.cd || {}; P.cdMax = P.cdMax || {};
  if (s[0]) { P.cd[s[0]] = G.time + r[28]; if (r[31]) P.cdMax[s[0]] = r[31]; }
  if (s[1]) { P.cd[s[1]] = G.time + r[29]; if (r[32]) P.cdMax[s[1]] = r[32]; }
  P.overT = r[30] & 1 ? G.time + 1 : 0; P.shutT = r[30] & 2 ? G.time + 1 : 0; P.flask = r[30] & 4 ? 1 : 0;
}
const r1 = (x) => Math.round(x * 10) / 10, r2 = (x) => Math.round(x * 100) / 100, r3 = (x) => Math.round(x * 1000) / 1000;
const now = () => performance.now() / 1000;

export function makeCode() {
  let s = '';
  const A = C.codeAlphabet;
  for (let i = 0; i < C.codeLength; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}
export function cleanCode(s) {
  return String(s || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, C.codeLength);
}

// `#signal=localhost:9000`, `#signal=my.host:443/peer,secure` -> PeerJS options. Otherwise the public PeerJS cloud.
export function signalOptions(hash = location.hash) {
  const opts = { debug: 0, config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] } };
  const m = decodeURIComponent(hash || '').match(/signal=([^&#]+)/);
  if (m) {
    const [hp, flag] = m[1].split(',');
    const slash = hp.indexOf('/');
    const hostPort = slash >= 0 ? hp.slice(0, slash) : hp, path = slash >= 0 ? hp.slice(slash) : '/';
    const [host, port] = hostPort.split(':');
    opts.host = host; opts.port = Number(port) || (flag === 'secure' ? 443 : 80); opts.path = path; opts.secure = flag === 'secure';
  }
  return opts;
}

let libPromise = null;
function loadLib() {
  if (window.Peer) return Promise.resolve(window.Peer);
  if (libPromise) return libPromise;
  libPromise = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = './vendor/peerjs.min.js';
    s.onload = () => (window.Peer ? res(window.Peer) : rej(new Error('PeerJS did not load')));
    s.onerror = () => { libPromise = null; rej(new Error('PeerJS could not be loaded')); };
    document.head.appendChild(s);
  });
  return libPromise;
}

// A strict Content-Security-Policy (the claude.ai artifact host) blocks the signaling connection: notice it fast.
let cspBlocked = false;
let onCsp = null;               // the pending host/join attempt, ended at once when the policy blocks it
document.addEventListener('securitypolicyviolation', (e) => {
  const d = (e.effectiveDirective || e.violatedDirective || '');
  if (/connect-src|default-src/.test(d) && /peerjs|wss?:|stun|turn|:\/\//.test(String(e.blockedURI) + ' ws')) {
    cspBlocked = true;
    if (onCsp) { const f = onCsp; onCsp = null; f(); }
  }
});
const MSG = {
  csp: 'Online play needs the GitHub Pages link: this page is not allowed to make outside connections. Solo works here.',
  signal: 'Could not reach the matchmaking server. Check your internet connection (or this network blocks it) and try again.',
  notFound: 'Code not found. Check the letters, and that your friend is still on the Host screen.',
  p2p: 'Connection failed: some networks block peer-to-peer. Try another network (a phone hotspot often works).',
  full: 'That game is full (or already started).',
  hostLeft: 'The host left the game.',
  hostGone: 'Lost touch with the host (no word for a while). Their connection or tab may have dropped.',
  lib: 'The co-op library could not be loaded.',
};

export class Net {
  constructor(G, hooks) {
    this.G = G; this.hooks = hooks;
    this.role = null; this.peer = null; this.code = null; this.status = ''; this.error = '';
    this.peers = [];           // host: [{conn, id, name, rtt, open, inq}]
    this.conn = null;          // client: the connection to the host
    this.localId = 0; this.rtt = 0; this.lobby = [];
    this.inGame = false;
    // host: snapshot clock + change tracking; stats for the QA hooks
    this.snapT = 0; this.seq = 0; this.lastStrings = {}; this.fullT = 0; this.events = [];
    this.stat = { sent: 0, bytes: 0, recv: 0, recvBytes: 0, t0: now(), rate: 0, avgBytes: 0, lastBytes: 0 };
    // client: snapshot buffer for interpolation; input clock
    this.buf = []; this.offset = null; this.inT = 0; this.inp = { beam: false, use: false, sprint: false, my: 0, plantN: 0, cycleN: 0 };
    this.lastSnap = null;
    setInterval(() => this.ping(), 1000);
    addEventListener('beforeunload', () => this.close('left'));
  }

  setStatus(s, err = '') { this.status = s; this.error = err; if (this.hooks.onStatus) this.hooks.onStatus(); }
  info() {
    return { role: this.role, code: this.code, status: this.status, error: this.error, localId: this.localId, rtt: Math.round(this.rtt),
      peers: this.peers.map((p) => ({ id: p.id, name: p.name, rtt: Math.round(p.rtt || 0), open: p.open })),
      snapRate: r1(this.stat.rate), snapBytes: Math.round(this.stat.avgBytes), lastBytes: this.stat.lastBytes, inGame: this.inGame };
  }

  // ---------------------------------------------------------------- hosting
  async host() {
    this.close('restart');
    this.role = 'host'; this.inGame = false;
    this.setStatus('Opening a game\u2026');
    let Peer;
    try { Peer = await loadLib(); } catch (e) { this.fail(MSG.lib); return null; }
    for (let attempt = 0; attempt < 4; attempt++) {
      const code = makeCode();
      const ok = await new Promise((res) => {
        const peer = new Peer(C.idPrefix + code, signalOptions());
        this.peer = peer;
        let done = false;
        const fin = (v) => { if (!done) { done = true; onCsp = null; clearTimeout(to); res(v); } };
        const to = setTimeout(() => { fin(cspBlocked ? 'csp' : 'timeout'); }, 12000);
        onCsp = () => fin('csp');
        peer.on('open', () => { this.code = code; fin('ok'); });
        peer.on('error', (err) => {
          if (!done) { fin(err.type === 'unavailable-id' ? 'taken' : cspBlocked ? 'csp' : 'signal'); return; }
          this.peerError(err);
        });
        peer.on('connection', (conn) => this.accept(conn));
        peer.on('disconnected', () => { if (this.role === 'host' && this.peer === peer && !peer.destroyed) { try { peer.reconnect(); } catch (e) { /* ignore */ } } });
      });
      if (ok === 'ok') { this.setStatus('Waiting for your friend to join\u2026'); this.pushLobby(); return this.code; }
      try { this.peer.destroy(); } catch (e) { /* ignore */ }
      this.peer = null;
      if (ok !== 'taken') { this.fail(ok === 'csp' ? MSG.csp : MSG.signal); return null; }
    }
    this.fail(MSG.signal);
    return null;
  }
  peerError(err) {
    // after the game is open: signaling hiccups are not fatal for live data channels
    if (this.role === 'client' && !this.conn) this.fail(err.type === 'peer-unavailable' ? MSG.notFound : cspBlocked ? MSG.csp : MSG.p2p);
  }
  accept(conn) {
    if (this.role !== 'host') { conn.close(); return; }
    const used = new Set([0, ...this.peers.map((p) => p.id)]);
    let id = 1; while (used.has(id)) id++;
    const p = { conn, id, name: C.names[id % C.names.length], rtt: 0, open: false };
    conn.on('open', () => {
      if (this.inGame || id >= C.maxPlayers) { this.sendTo(p, { k: 'full' }); setTimeout(() => conn.close(), 300); return; }
      p.open = true; this.peers.push(p);
      this.sendTo(p, { k: 'welcome', id, code: this.code });
      this.setStatus(`${this.peers.length + 1} lamplighters ready`);
      this.pushLobby();
    });
    conn.on('data', (d) => { p.seen = now(); this.onHostData(p, d); });
    conn.on('close', () => this.dropPeer(p, 'left'));
    conn.on('error', () => this.dropPeer(p, 'error'));
  }
  dropPeer(p, why) {
    if (!this.peers.includes(p)) return;
    this.lastDrop = { id: p.id, why, at: now() };
    this.peers = this.peers.filter((q) => q !== p);
    try { p.conn.close(); } catch (e) { /* ignore */ }
    this.pushLobby();
    if (this.hooks.onPeerLeft) this.hooks.onPeerLeft(p.id, why);
    if (!this.inGame) this.setStatus(this.peers.length ? `${this.peers.length + 1} lamplighters ready` : 'Waiting for your friend to join\u2026');
  }
  pushLobby() {
    this.lobby = [{ id: 0, name: C.names[0], cls: this.hostCls || null }, ...this.peers.map((p) => ({ id: p.id, name: p.name, cls: p.cls || null }))];
    this.broadcast({ k: 'lobby', players: this.lobby });
    if (this.hooks.onLobby) this.hooks.onLobby();
  }
  roster() {
    return this.lobby.map((r) => ({ id: r.id, name: r.name, cls: r.cls, color: C.colors[r.id % C.colors.length] }));
  }
  // v8.2 class pick in the lobby: one lamplighter per class (null clears); the host decides
  setClass(id, cls) {
    if (cls !== null && !DATA.classes[cls]) return false;
    const taken = cls && this.lobby.some((r) => r.id !== id && r.cls === cls);
    if (taken) { this.pushLobby(); return false; }
    if (id === 0) this.hostCls = cls; else { const p = this.peers.find((q) => q.id === id); if (!p) return false; p.cls = cls; }
    this.pushLobby();
    return true;
  }
  onHostData(p, raw) {
    let m; try { m = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return; }
    if (!m || !m.k) return;
    if (m.k === 'ping') this.sendTo(p, { k: 'pong', t: m.t });
    else if (m.k === 'pong') p.rtt = (now() - m.t) * 1000;
    else if (m.k === 'in') { if (this.hooks.onInput) this.hooks.onInput(p.id, m); }
    else if (m.k === 'pick') { if (this.hooks.onPick) this.hooks.onPick(p.id, m.id); }
    else if (m.k === 'cls') { if (!this.inGame) this.setClass(p.id, m.c); }
    else if (m.k === 'cpick' || m.k === 'ab' || m.k === 'later') { if (this.hooks.onIntent) this.hooks.onIntent(p.id, m); }
    else if (m.k === 'bye') this.dropPeer(p, 'left');
  }

  // ---------------------------------------------------------------- joining
  async join(code) {
    code = cleanCode(code);
    this.close('restart');
    this.role = 'client'; this.inGame = false; this.code = code;
    if (code.length !== C.codeLength) { this.fail(`A code is ${C.codeLength} letters.`); return false; }
    this.setStatus('Connecting\u2026');
    let Peer;
    try { Peer = await loadLib(); } catch (e) { this.fail(MSG.lib); return false; }
    return new Promise((res) => {
      const peer = new Peer(undefined, signalOptions());
      this.peer = peer;
      let done = false;
      const fin = (ok, err) => { if (done) return; done = true; onCsp = null; clearTimeout(to); if (!ok) this.fail(err); res(ok); };
      const to = setTimeout(() => fin(false, cspBlocked ? MSG.csp : this.conn ? MSG.p2p : MSG.signal), C.joinTimeout * 1000);
      onCsp = () => fin(false, MSG.csp);
      peer.on('error', (err) => {
        if (!done) fin(false, err.type === 'peer-unavailable' ? MSG.notFound : cspBlocked ? MSG.csp
          : ['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type) ? MSG.signal : MSG.p2p);
      });
      peer.on('open', () => {
        this.setStatus('Found the matchmaker. Reaching your friend\u2026');
        const conn = peer.connect(C.idPrefix + code, { reliable: true, serialization: 'raw' });
        this.conn = conn;
        conn.on('open', () => { this.setStatus(`Connected to game ${code}. Waiting for the host to start\u2026`); });
        conn.on('data', (d) => {
          this.seen = now();
          const m = this.parse(d);
          if (!m) return;
          if (m.k === 'welcome') { this.localId = m.id; fin(true); }
          else if (m.k === 'full') fin(false, MSG.full);
          this.onClientData(m);
        });
        conn.on('close', () => { if (done) this.lost(MSG.hostLeft); else fin(false, MSG.p2p); });
        conn.on('error', () => { if (!done) fin(false, MSG.p2p); });
      });
    });
  }
  parse(d) {
    try {
      const m = typeof d === 'string' ? JSON.parse(d) : d;
      if (m && m.k === 's') { this.stat.recv++; this.stat.recvBytes += (typeof d === 'string' ? d.length : 0); this.stat.lastBytes = typeof d === 'string' ? d.length : 0; }
      return m;
    } catch (e) { return null; }
  }
  onClientData(m) {
    if (m.k === 'ping') this.send({ k: 'pong', t: m.t });
    else if (m.k === 'pong') this.rtt = (now() - m.t) * 1000;
    else if (m.k === 'lobby') { this.lobby = m.players; if (this.hooks.onLobby) this.hooks.onLobby(); }
    else if (m.k === 'start') { this.inGame = true; this.buf.length = 0; this.offset = null; this.lastStrings = {}; this.hooks.onStart(m); }
    else if (m.k === 's') this.onSnapshot(m);
    else if (m.k === 'dawn') this.hooks.onDawn(m);
    else if (m.k === 'picks') this.hooks.onPicks && this.hooks.onPicks(m);
    else if (m.k === 'night') { this.buf.length = 0; this.hooks.onNight(m); }
    else if (m.k === 'end') this.hooks.onEnd(m);
    else if (m.k === 'bye') this.lost(m.reason === 'host' ? MSG.hostLeft : MSG.hostLeft);
  }
  lost(msg) {
    if (this.role !== 'client') return;
    this.lostWhy = msg;
    const was = this.inGame;
    this.inGame = false;
    try { if (this.peer) this.peer.destroy(); } catch (e) { /* ignore */ }
    this.peer = null; this.conn = null;
    this.setStatus('', msg);
    if (this.hooks.onLost) this.hooks.onLost(msg, was);
  }
  fail(msg) { this.setStatus('', msg); if (this.hooks.onFail) this.hooks.onFail(msg); }

  // ---------------------------------------------------------------- plumbing
  sendTo(p, m) { if (p.open || m.k === 'full' || m.k === 'welcome') { try { p.conn.send(typeof m === 'string' ? m : JSON.stringify(m)); } catch (e) { /* closed */ } } }
  broadcast(m) { const s = JSON.stringify(m); for (const p of this.peers) this.sendTo(p, s); return s.length; }
  send(m) { if (this.conn && this.conn.open) { try { this.conn.send(JSON.stringify(m)); } catch (e) { /* closed */ } } }
  // pings every second; a peer silent for C.silentDrop seconds is gone (a closed tab or a dead
  // network does not always close the data channel promptly, so this is the backstop)
  ping() {
    const t = now();
    if (this.role === 'host') {
      for (const p of this.peers) this.sendTo(p, { k: 'ping', t });
      for (const p of this.peers.slice()) if (p.seen && t - p.seen > C.silentDrop) this.dropPeer(p, 'timeout');
    } else if (this.role === 'client' && this.conn) {
      this.send({ k: 'ping', t });
      if (this.seen && this.localId && t - this.seen > C.silentDrop) this.lost(MSG.hostGone);
    }
  }
  close(why = 'left') {
    try {
      if (this.role === 'host') { for (const p of this.peers) { this.sendTo(p, { k: 'bye', reason: 'host' }); } }
      else if (this.role === 'client') this.send({ k: 'bye', reason: why });
    } catch (e) { /* ignore */ }
    const peer = this.peer;
    this.peers = []; this.conn = null; this.peer = null; this.inGame = false;
    if (peer) setTimeout(() => { try { peer.destroy(); } catch (e) { /* ignore */ } }, 150);
  }
  peerById(id) { return this.peers.find((p) => p.id === id); }
  toPlayer(P, m) { const p = this.peerById(P.id); if (p) this.sendTo(p, m); }

  // ---------------------------------------------------------------- host: snapshots
  // events for every client (sounds, toasts, banners): flushed with the next snapshot
  event(ev) { if (this.role === 'host' && this.inGame && this.peers.length) { this.events.push(ev); if (this.events.length > 120) this.events.shift(); } }
  tickHost(dt) {
    if (this.role !== 'host' || !this.inGame) return;
    this.snapT = Math.min(this.snapT + dt, 2 / C.snapshotHz);
    if (this.snapT < 1 / C.snapshotHz) return;
    this.snapT -= 1 / C.snapshotHz;
    this.sendSnapshot();
  }
  sendSnapshot() {
    const G = this.G, W = G.world;
    if (!W) return;
    const full = (this.fullT -= 1 / C.snapshotHz) <= 0;
    if (full) this.fullT = C.fullStateEvery;
    const m = { k: 's', q: ++this.seq, tm: r3(G.time), ph: G.phase, pt: r2(G.phaseT), ni: G.night, sd: G.seed };
    m.P = G.players.map((P) => {
      const I = P.interact, t = I && I.target;
      return [P.id, r2(P.x), r2(P.z), r3(P.yaw), r3(P.pitch), r1(P.oil), r2(P.glowR), r2(P.litR), r2(P.heat), P.lock > 0 ? 1 : 0, P.beamOn ? 1 : 0,
        PSTATES.indexOf(P.state), r1(P.downT || 0), P.lamps, LTYPES.indexOf(P.lampType), P.connLevel || 0, r1(P.oilRate || 0), P.inCut ? 1 : 0, r2(P.reviveP || 0),
        t ? IKINDS.indexOf(t.kind) : 0, t ? r2(I.progress) : 0, t ? t.label : '', t && t.afford === false ? 1 : 0,
        SKINDS.indexOf(P.station || null), P.stationDry ? 1 : 0, P.refilling ? 1 : 0, P.atCap ? 1 : 0, r2(P.y || 0),
        ...abilityRow(G, P)];
    });
    m.E = G.enemies.map((e) => {
      const D = e.D;
      let sp = 0;
      if (e.state === 'windup') sp = 1 - Math.max(0, e.windEnd - e.t) / D.windup;
      else if (e.state === 'tell') sp = 1 - Math.max(0, e.tellEnd - e.t) / D.tellTime;
      else if (e.state === 'lampTell') sp = 1 - Math.max(0, e.tellEnd - e.t) / e.tellDur;
      const flags = (e.beamed ? 1 : 0) | (e.surge ? 2 : 0) | (e.dead ? 4 : 0) | (e.phase2 ? 8 : 0) | ((e.gutter || 0) > 0 ? 16 : 0) | ((e.strikeT || 0) > 0 ? 32 : 0) | (e.pinUntil > G.time ? 64 : 0);
      const row = [e.id, ETYPES.indexOf(e.type), r2(e.x), r2(e.z), r2(e.yaw), r2(Math.max(0, e.hp) / e.maxHp), ESTATES.indexOf(e.state), e.lvl, r2(e.rise), flags, r2(sp), r2(e.scale)];
      if (e.type === 'gloam' && e.state === 'windup') row.push(r2(e.windYaw));
      else if (e.type === 'snuffer' && e.target && e.rise >= 1) {
        const o = e.target.obj, k = e.target.kind;
        const need = (k === 'house' ? D.snuffTimeHouse : D.snuffTimeLamp) * snuffSlow(G, k === 'house' ? 'house' : 'lamp');
        row.push(r2(k === 'house' ? (o.lanternX ?? o.x) : o.x), r2(k === 'house' ? (o.lanternZ ?? o.z) : o.z), k === 'street' ? 1 : 0, r2(Math.min(1, e.snuffT / need)));
      } else if (e.type === 'lampEater' && (e.state === 'lampTell' || e.state === 'lampLunge' || e.state === 'drink')) {
        const l = e.state === 'drink' ? e.drinkLamp : e.lungeLamp;
        if (l) row.push(r2(l.x), r2(l.z));
      }
      return row;
    });
    // street lamps: one char each (0 dead, 1 connected, 2 cut off; v8: 3 embers, 4/5 dim-only connected/cut) + gutter timers;
    // houses: one char each
    const L = W.streetLamps.map((l) => (!l.lit ? (l.ember ? '3' : '0') : l.dimOnly ? (l.connected ? '4' : '5') : l.connected ? '1' : '2')).join('');
    // (v8.8 fog of war: a found dark house is 'e', a found lost one 'm'; saved houses always show)
    const H = W.houses.map((h) => (h.state === 'dark' ? (h.seen ? 'e' : 'd') : h.state === 'lost' ? (h.seen ? 'm' : 'l') : h.anchor ? (h.connected ? 'a' : 'A') : h.connected ? 'c' : 's')).join('');
    if (full || L !== this.lastStrings.L) { m.L = L; this.lastStrings.L = L; }
    if (full || H !== this.lastStrings.H) { m.H = H; this.lastStrings.H = H; }
    const g = [];
    for (const l of W.streetLamps) if (l.lit && (l.gutterT || 0) > 0.01) g.push(l.id, r1(l.gutterT));
    m.g = g;
    m.pl = G.lamps.map((l) => [l.uid, LTYPES.indexOf(l.type), r2(l.x), r2(l.z), l.connected ? 1 : 0, r1(l.gutterT || 0), l.owner || 0]);
    const b = W.beacon;
    m.B = [r3(b.progress), b.lit ? 1 : 0, b.connected ? 1 : 0, b.lighthouse ? 1 : 0];
    m.hs = r3(G.chain.hearthScale);
    const s = G.surge.cur;
    if (s) {
      const o = s.target.obj, kind = s.target.kind;
      const key = kind === 'street' ? o.id : kind === 'lamp' ? o.uid : kind === 'house' ? o.id : 0;
      m.sg = [r2(s.ox), r2(s.oz), r3(s.dx), r3(s.dz), r2(s.len), r2(s.front), r2(s.alpha), s.phase === 'warn' ? 0 : 1, r2(s.t), kind, key, r2(s.target.x), r2(s.target.z), r1(s.target.y || 3), r1(s.warn || DATA.surge.warn)];
    }
    m.sc = G.surge.count;
    // v8: station reservoirs (shared), surge staging (hush, quiet window left, drag step)
    m.st = [r1(W.hearth.res ?? DATA.stations.hearth.capacity)];
    for (const h of W.houses) if (h.state === 'saved' && h.anchor && h.res !== undefined) m.st.push(h.id, r1(h.res));
    if (W.beacon.res !== undefined) m.st.push(-1, r1(W.beacon.res));
    m.sx = [G.surge.hush ? 1 : 0, r1(Math.max(0, G.surge.quietUntil - G.time)), G.surge.drag || 0];
    m.pk = G.pickups.map((p) => [r2(p.x), r2(p.z), p.from === 'hearth' ? 1 : 0]);
    const ns = G.nightStats;
    m.ns = [ns.saved, ns.lost, ns.houses, r3(ns.reclaimed || 0)];
    if (G.cardsDirty || full) { m.cards = Object.fromEntries(G.players.map((P) => [P.id, P.cards])); m.cls = Object.fromEntries(G.players.map((P) => [P.id, P.cls])); G.cardsDirty = false; }
    // v8.2: the ember bar, its embers, everyone's waiting offers (card ids), flares and sanctuaries
    if (G.bar) m.bar = [G.bar.v, G.bar.need, G.barPicks || 0, r1(G.bar.full || -1)];
    m.be = []; for (const e of G.barEmbers || []) m.be.push(e.id, r2(e.x), r2(e.z));
    if (G.offersDirty || full) { m.of = Object.fromEntries(G.players.map((P) => [P.id, (P.offers || []).map((o) => o.cards), P.owed || 0])); G.offersDirty = false; }
    m.fl = (G.flares || []).map((f) => [f.id, r2(f.x), r2(f.z), r1(f.until - G.time), f.connected ? 1 : 0]);
    m.sa = (G.sanct || []).map((q) => [q.id, r2(q.x), r2(q.z), r1(q.res), r1(q.cap), q.owner, r1(q.until - G.time)]);
    // v8.7 Tinkerer: traps [id, x, z, power, owner], the decoy [id, x, z, snuff fraction], splices [id, a xyz, b xyz, left, l3]
    m.tr = (G.traps || []).map((t) => [t.id, r2(t.x), r2(t.z), t.power, t.owner]);
    m.dc = (G.decoys || []).map((d) => [d.id, r2(d.x), r2(d.z), r2(d.p / d.hold)]);
    m.sp = (G.splices || []).map((q) => [q.id, r2(q.ax), r2(q.ay), r2(q.az), r2(q.bx), r2(q.by), r2(q.bz), r1(q.until - G.time), q.l3 ? 1 : 0]);
    if (this.events.length) { m.ev = this.events; this.events = []; }
    // per-player messages (their own captions, sounds, oil ticks) ride on their copy
    const base = JSON.stringify(m);
    let bytes = base.length;
    for (const p of this.peers) {
      const P = G.players.find((Q) => Q.id === p.id);
      if (P && P.outbox && P.outbox.length) {
        const s2 = base.slice(0, -1) + ',"pv":' + JSON.stringify(P.outbox) + '}';
        P.outbox = [];
        this.sendTo(p, s2); bytes = Math.max(bytes, s2.length);
      } else this.sendTo(p, base);
    }
    const st = this.stat, t = now();
    st.sent++; st.bytes += bytes; st.lastBytes = bytes;
    if (t - st.t0 >= 2) { st.rate = st.sent / (t - st.t0); st.avgBytes = st.bytes / Math.max(1, st.sent); st.sent = 0; st.bytes = 0; st.t0 = t; }
  }

  // ---------------------------------------------------------------- client: input + snapshots
  noteInput(inp) {
    const I = this.inp;
    I.beam = !!inp.beam; I.use = !!inp.use; I.sprint = !!inp.sprint; I.my = inp.moveY || 0;
    if (inp.plantPressed) I.plantN++;
    if (inp.cyclePressed) I.cycleN++;
  }
  tickClient(dt) {
    if (this.role !== 'client' || !this.inGame) return;
    const st = this.stat, t = now();
    if (t - st.t0 >= 2) { st.rate = st.recv / (t - st.t0); st.avgBytes = st.recvBytes / Math.max(1, st.recv); st.recv = 0; st.recvBytes = 0; st.t0 = t; }
    this.inT += dt;
    if (this.inT < 1 / C.inputHz) return;
    this.inT = 0;
    const P = this.G.player, I = this.inp;
    this.send({ k: 'in', x: r2(P.x), z: r2(P.z), y: r3(P.yaw), p: r3(P.pitch), b: I.beam ? 1 : 0, u: I.use ? 1 : 0, s: I.sprint ? 1 : 0, my: r2(I.my), pl: I.plantN, cy: I.cycleN, h: r2(P.y || 0), ni: this.G.night });
    I.plantN = 0; I.cycleN = 0;
  }

  onSnapshot(m) {
    const G = this.G;
    if (!G.world || m.sd !== G.seed || m.ni !== G.night) return; // a new night is on its way (the 'night' message)
    const t = now();
    const off = m.tm - t;
    // host clock estimate: track the fastest-arriving snapshots, drift slowly upward
    this.offset = this.offset === null ? off : Math.max(off, this.offset + (off - this.offset) * 0.02);
    const E = new Map(), Pm = new Map();
    for (const r of m.E) E.set(r[0], r);
    for (const r of m.P) Pm.set(r[0], r);
    this.buf.push({ tm: m.tm, E, P: Pm });
    while (this.buf.length > 30) this.buf.shift();
    this.lastSnap = m;
    this.apply(m);
  }

  // everything that is not interpolated: applied as it arrives
  apply(m) {
    const G = this.G, W = G.world;
    if (G.phase !== m.ph) { G.phase = m.ph; }
    G.phaseT = m.pt;
    // v8.9 a teammate who left (the host dropped them; m.P lists every player) leaves our team list and the world too
    if (G.players.length > m.P.length) { const ids = new Set(m.P.map((r) => r[0])); G.players = G.players.filter((P) => P === G.local || ids.has(P.id)); }
    // the local lamplighter: the host owns oil, heat, lamps, state; we own position
    for (const r of m.P) {
      const P = G.players.find((Q) => Q.id === r[0]);
      if (!P) continue;
      P.oil = r[5]; P.glowR = r[6]; P.litR = r[7]; P.heat = r[8]; P.lock = r[9] ? 1 : 0; P.hostBeam = !!r[10];
      const ps = PSTATES[r[11]] || 'up';
      if (ps !== P.state) { if (ps === 'down') P.downAt = G.time; P.state = ps; }
      P.alive = ps === 'up';
      P.downT = r[12]; P.lamps = r[13]; P.lampType = LTYPES[r[14]] || 'lamp'; P.connLevel = r[15]; P.oilRate = r[16]; P.inCut = !!r[17]; P.reviveP = r[18];
      P.inMurk = P.connLevel === 0 && ps === 'up';
      P.station = SKINDS[r[23] | 0] || null; P.stationDry = !!r[24]; P.refilling = !!r[25]; P.atCap = !!r[26];
      applyAbilityRow(G, P, r);
      // (newModels: teammates' replicas get it too, so their avatars kneel / reach up while relighting or reviving)
      if (P === G.player || flag('newModels')) { const kind = IKINDS[r[19]]; P.interact = { target: kind ? { kind, label: r[21], afford: !r[22], obj: null } : null, progress: r[20] }; }
      if (P === G.player) {
        if (Math.hypot(r[1] - P.x, r[2] - P.z) > 6) { P.x = r[1]; P.z = r[2]; } // the host moved us (or refused a move)
      } else P.beamOn = !!r[10];
    }
    // street lamps
    if (m.L) {
      const L = m.L;
      W.streetLamps.forEach((l, i) => {
        const c = L[i], lit = c !== '0' && c !== '3', ember = c === '3', dim = c === '4' || c === '5';
        if (lit !== !!l.lit || ember !== !!l.ember || dim !== !!l.dimOnly) {
          if (lit && !l.lit && l.ember) { l.flareAt = G.time; G.fx.sparks(l.x, 3.4, l.z, 10, true, 2); } // embers caught from the chain
          l.lit = lit; l.ember = ember; l.dimOnly = lit && dim;
          streetGlass(G, l);
          if (!lit) { l.gutterT = 0; l.cutValue = 0; }
        }
        l.connected = lit ? c === '1' || c === '4' : undefined;
      });
    }
    const gm = new Map();
    for (let i = 0; i < m.g.length; i += 2) gm.set(m.g[i], m.g[i + 1]);
    for (const l of W.streetLamps) if (l.lit) l.gutterT = gm.get(l.id) || 0;
    if (m.H) {
      W.houses.forEach((h, i) => {
        const c = m.H[i], st = c === 'd' || c === 'e' ? 'dark' : c === 'l' || c === 'm' ? 'lost' : 'saved';
        h.seen = c !== 'd' && c !== 'l';
        if (st !== h.state) { h.state = st; W.glass.setAttr('aState', h.part, [st === 'saved' ? 1 : st === 'lost' ? 2 : 0]); }
        h.anchor = c === 'a' || c === 'A';
        h.connected = st === 'saved' ? (c === 'a' || c === 'c') : undefined;
      });
    }
    // planted lamps
    const seen = new Set();
    for (const r of m.pl) {
      const [uid, ti, x, z, conn, gut, owner] = r;
      seen.add(uid);
      let l = G.lamps.find((q) => q.uid === uid);
      if (!l) l = plantLamp(G, x, z, LTYPES[ti] || 'lamp', owner, { uid, quiet: true });
      l.connected = !!conn; l.gutterT = gut;
    }
    for (const l of G.lamps.slice()) if (!seen.has(l.uid)) removeLamp(G, l, 'quiet');
    const b = W.beacon;
    if (m.B[0] > 0 && !(b.progress > 0)) W.glass.setAttr('aState', b.part, [4]);
    b.progress = m.B[0]; b.lit = !!m.B[1]; b.connected = !!m.B[2]; b.lighthouse = !!m.B[3];
    G.beaconLinked = b.connected;
    G.chain.hearthScale = m.hs;
    // surge
    const S = G.surge;
    if (m.sg) {
      const [ox, oz, dx, dz, len, front, alpha, ph, t, kind, key, tx, tz, ty, wt] = m.sg;
      let obj = W.hearth;
      if (kind === 'street') obj = W.streetLamps.find((l) => l.id === key) || W.hearth;
      else if (kind === 'lamp') obj = G.lamps.find((l) => l.uid === key) || { lit: false, kind: 'planted' };
      else if (kind === 'house') obj = W.houses.find((h) => h.id === key) || W.hearth;
      const cur = S.cur || { foes: [] };
      Object.assign(cur, { ox, oz, dx, dz, len, front, alpha, phase: ph ? 'roll' : 'warn', t, warn: wt || DATA.surge.warn, target: { obj, x: tx, z: tz, kind, y: ty } });
      if (!S.cur) { S.cur = cur; G.surgeView.show(); }
    } else S.cur = null;
    S.count = m.sc;
    if (m.st) {
      W.hearth.res = m.st[0];
      for (let i = 1; i < m.st.length; i += 2) { const h = m.st[i] === -1 ? W.beacon : W.houses.find((q) => q.id === m.st[i]); if (h) h.res = m.st[i + 1]; }
    }
    if (m.sx) { S.hush = !!m.sx[0]; S.quietUntil = G.time + m.sx[1]; S.drag = m.sx[2]; }
    G.pickups = m.pk.map(([x, z, f]) => ({ x, z, kind: 'charge', t: 0, from: f ? 'hearth' : 'lamp' }));
    const ns = G.nightStats;
    ns.saved = m.ns[0]; ns.lost = m.ns[1]; ns.houses = m.ns[2]; ns.reclaimed = m.ns[3];
    if (m.cls) for (const P of G.players) if (m.cls[P.id]) P.cls = m.cls[P.id];
    if (m.cards && this.hooks.onCards) this.hooks.onCards(m.cards);
    // v8.2 bar / embers / offers / flares / sanctuaries
    if (m.bar) { G.bar = G.bar || { v: 0, need: 9, full: 0 }; const wasFull = G.bar.full; G.bar.v = m.bar[0]; G.bar.need = m.bar[1]; G.barPicks = m.bar[2]; G.bar.full = m.bar[3] >= 0 ? G.time - Math.max(0, m.tm - m.bar[3]) : 0; if (m.bar[2] > (this.lastPicks ?? m.bar[2])) G.bar.full = G.time; this.lastPicks = m.bar[2]; void wasFull; }
    if (m.be) {
      const old = new Map((G.barEmbers || []).map((e) => [e.id, e])), list = [];
      for (let i = 0; i < m.be.length; i += 3) { const e = old.get(m.be[i]) || { id: m.be[i], seed: (m.be[i] * 0.618) % 10, x: m.be[i + 1], z: m.be[i + 2] }; e.tx = m.be[i + 1]; e.tz = m.be[i + 2]; list.push(e); }
      G.barEmbers = list;
    }
    if (m.of) for (const P of G.players) { const o = m.of[P.id]; if (o) { P.offers = o.map((cards, i) => ({ id: i, cards })); } }
    if (m.fl) G.flares = m.fl.map(([id, x, z, left, c]) => ({ id, x, z, until: G.time + left, connected: !!c, lit: true, kind: 'flare', t0: (G.flares || []).find((f) => f.id === id)?.t0 ?? G.time }));
    if (m.sa) G.sanct = m.sa.map(([id, x, z, res, cap, owner, left]) => ({ id, x, z, res, cap, owner, until: G.time + left }));
    if (m.tr) G.traps = m.tr.map(([id, x, z, power, owner]) => ({ id, x, z, power, owner }));
    if (m.dc) G.decoys = m.dc.map(([id, x, z, f]) => ({ id, x, z, f, kind: 'decoy', lit: true }));
    if (m.sp) G.splices = m.sp.map(([id, ax, ay, az, bx, by, bz, left, l3]) => ({ id, ax, ay, az, bx, by, bz, until: G.time + left, l3: !!l3 }));
    for (const ev of m.ev || []) this.hooks.onEvent(ev, false);
    for (const ev of m.pv || []) this.hooks.onEvent(ev, true);
  }

  // per frame on the client: Murk and teammates at (host time - interpDelay), interpolated between snapshots
  clientFrame(dt) {
    const G = this.G;
    if (!this.buf.length || this.offset === null) { for (const e of G.enemies) this.drawEnemy(e, dt, null); return; }
    const rt = now() + this.offset - C.interpDelay;
    const B = this.buf;
    let a = B[0], b = B[0];
    if (rt >= B[B.length - 1].tm) { a = b = B[B.length - 1]; }
    else for (let i = B.length - 1; i > 0; i--) { if (B[i - 1].tm <= rt) { a = B[i - 1]; b = B[i]; break; } }
    const k = b.tm > a.tm ? Math.max(0, Math.min(1, (rt - a.tm) / (b.tm - a.tm))) : 1;
    const lerp = (x, y) => x + (y - x) * k;
    const lerpA = (x, y) => { let d = y - x; d = Math.atan2(Math.sin(d), Math.cos(d)); return x + d * k; };
    // teammates
    for (const P of G.players) {
      if (P === G.player) continue;
      const ra = a.P.get(P.id), rb = b.P.get(P.id) || ra;
      if (!ra || !rb) continue;
      const nx = lerp(ra[1], rb[1]), nz = lerp(ra[2], rb[2]);
      P.moving = Math.min(1.5, Math.hypot(nx - P.x, nz - P.z) / Math.max(1e-3, dt) / 4.4);
      P.x = nx; P.z = nz; P.yaw = lerpA(ra[3], rb[3]); P.pitch = lerp(ra[4], rb[4]); P.y = lerp(ra[27] || 0, rb[27] || 0);
      const B2 = P.beam, st = P.stats0 || G.stats0;
      B2.on = !!rb[10] && P.state === 'up'; B2.ox = P.x; B2.oz = P.z; B2.dx = -Math.sin(P.yaw); B2.dz = -Math.cos(P.yaw);
      B2.range = st.beamRange; B2.cos = Math.cos(st.beamHalfAngle);
    }
    // Murk: create, move, retire
    const latest = B[B.length - 1].E;
    const byId = new Map(G.enemies.map((e) => [e.id, e]));
    for (const [id, r] of latest) {
      if (byId.has(id)) continue;
      if (r[9] & 4) continue; // already dissolving when we first heard of it
      const e = spawnEnemy(G, ETYPES[r[1]] || 'wisp', r[2], r[3]);
      e.id = id; e.yaw = r[4]; e.rise = r[8];
      byId.set(id, e);
    }
    for (let i = G.enemies.length - 1; i >= 0; i--) {
      const e = G.enemies[i];
      const rl = latest.get(e.id);
      if (!rl && !e.dead) { e.dead = true; e.deadT = 0; }
      const ra = a.E.get(e.id) || rl, rb = b.E.get(e.id) || ra;
      if (ra && rb && !e.dead) { e.x = lerp(ra[2], rb[2]); e.z = lerp(ra[3], rb[3]); e.yaw = lerpA(ra[4], rb[4]); }
      this.drawEnemy(e, dt, rl, i);
    }
  }
  drawEnemy(e, dt, r, idx) {
    const G = this.G, D = e.D;
    ensureEnemyMesh(G, e);
    e.t += dt;
    if (r && (r[9] & 4) && !e.dead) { e.dead = true; e.deadT = 0; }
    if (e.dead) {
      e.deadT += dt;
      if (enemyDissolve(G, e, dt)) { const i = G.enemies.indexOf(e); if (i >= 0) G.enemies.splice(i, 1); }
      return;
    }
    if (!r) { enemyVisual(G, e, dt, false, false); return; }
    const hp = r[5] * e.maxHp;
    if (hp < e.hp - 0.05) e.flash = Math.max(e.flash, 0.18);
    e.hp = hp;
    const st = ESTATES[r[6]] || 'approach', sp = r[10];
    e.state = st; e.lvl = r[7]; e.rise = Math.min(1, Math.max(e.rise, r[8])); e.beamed = !!(r[9] & 1); e.surge = !!(r[9] & 2); e.phase2 = !!(r[9] & 8);
    e.scale = r[11];
    e.pinUntil = r[9] & 64 ? G.time + 0.25 : 0;
    if (r[9] & 32) e.strikeT = Math.max(e.strikeT || 0, 0.2); else e.strikeT = Math.max(0, (e.strikeT || 0) - dt);
    if (st === 'windup') e.windEnd = e.t + (1 - sp) * D.windup;
    if (st === 'tell') e.tellEnd = e.t + (1 - sp) * D.tellTime;
    if (st === 'lampTell') { e.tellDur = D.lungeTell; e.tellEnd = e.t + (1 - sp) * e.tellDur; }
    if (e.type === 'wisp') e.y = 1.1 + Math.sin(e.t * 5 + e.seed * 9) * 0.25 + (st === 'tell' ? 0.25 : 0);
    if (e.type === 'lampEater') e.mat.uniforms.uGlowCol.value.set(e.lvl === 3 ? 0xffd27a : 0x7fffe0);
    // the tells you need to read: a Gloam's swipe arc, a Snuffer's tether and ring, the Lamp-Eater's lamp tether
    const fx = G.fx;
    if (e.type === 'gloam' && st === 'windup' && r.length > 12) {
      const yaw = r[12], half = D.attackArcDeg * Math.PI / 360, R = D.attackReach, w = sp;
      fx.groundArc(e.x, e.z, R, yaw, half, 0.34, 0.03, 0.01, 0.01, 0.55, 9);
      fx.groundArc(e.x, e.z, R, yaw, half, 0.16, 1, 0.3, 0.08, 0.6 + 0.4 * w, 9);
      fx.groundArc(e.x, e.z, 0.9 + (R - 0.9) * w, yaw, half, 0.09, 1, 0.55, 0.2, 0.35 + 0.4 * w, 1);
    } else if (e.type === 'snuffer' && r.length > 14) {
      const ex = r[12], ez = r[13], ey = r[14] ? 3.4 : 2.4, f = r[15];
      e.snuffTgt = { x: ex, z: ez };   // v8.7 Linesman's Map III marks it on the map
      if (f > 0.02) markSnuff(G, e.id, ex, ez, f);
      const close = Math.hypot(ex - e.x, ez - e.z) < 1.6, pulse = close ? 0.5 + 0.5 * Math.sin(G.time * 14) : 0;
      const s = Math.sin(e.yaw), c = Math.cos(e.yaw);
      fx.dashLine(e.x + c * 0.6 + s * 0.3, 3.0, e.z - s * 0.6 + c * 0.3, ex, ey, ez, close ? 0.13 : 0.09, 0.55, 1, 0.95, close ? 0.65 + 0.35 * pulse : 0.7, 0.45, -G.time * 3, false);
      if (f > 0.02) fx.groundArc(ex, ez, 1.1, 0, Math.PI * f, 0.12, 0.4, 0.95, 0.9, 0.85, Math.max(1, Math.round(12 * f)));
    } else if (e.type === 'lampEater' && r.length > 13) {
      fx.dashLine(e.x, 3.4 * e.scale, e.z, r[12], 2.4, r[13], 0.14, 0.5, 1, 0.88, 0.5 + 0.5 * Math.sin(G.time * 20), 0.5, G.time * 6, false);
    }
    enemyVisual(G, e, dt, false, !!(r[9] & 16), r);
    void idx;
  }
}
