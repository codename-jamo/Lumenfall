// The chain of light (Reclaim's big rule). Light sources form a network rooted at the Hearth:
// a source is CONNECTED when its ring (Dim radius) touches the Hearth's ring or another connected source's ring.
// Connected lamps burn steadily and refill your oil; a source that gets CUT OFF gutters (shrinks, flickers teal)
// and dies after DATA.chain.gutterTime s unless it is reconnected. Saved houses never die, they just shrink.
//
// Everything else asks this module: oil (player.js), surges (frontier lamps), Snuffers (which link cuts off the most),
// the map and "reclaimed %" (ui.js), the ground shader (connected flag per light), and later traps:
// poweredAt(G, x, z) is the one question a trap needs ("am I inside connected light?").
import { DATA } from '../core/data.js';
import { cellX, cellZ } from './nav.js';
import { snuffStreetLamp, removeLamp, emberRelight } from './lamps.js';
import { spawnEnemy } from './enemies/index.js';
import { clampWalkable } from './world.js';
import { linkBlocked } from './light.js';
import { lampNum } from './lamps.js';
import { tlv, tnum, lv } from './cards.js';
import { extraLinks } from './classes/tinkerer.js';

export function makeChain() {
  return { nodes: [], sig: '', t: 0, reclaimT: 0, reclaimed: 0, blockFrac: [], hearthScale: 1, links: [], frontier: [],
    reclaimedCells: null, connectedCount: 0, cutCount: 0, changed: 0, edges: [], roots: [], events: [], bridges: 0, looped: 0,
    exposedCount: 0, lastRelink: null, lastCut: null };
}

// nominal link radius of each kind (the Dim ring at full strength)
export function linkRadius(G, kind, obj) {
  const st = G.stats0, C = DATA.chain;
  if (kind === 'hearth') return DATA.hearth.dimRadius * G.chain.hearthScale;
  const tb = st.linkBonus || 0;   // Long Thread (TEAM): every light links from further
  if (kind === 'street') return DATA.streetLamps.dimRadius * st.lampRadius + tb;
  if (kind === 'lamp') {
    const ring = obj.type === 'long' ? lampNum(G, obj, 'ring') || 1 : 1, link = obj.type === 'long' ? lampNum(G, obj, 'link') || 0 : 0;
    return DATA.lamps.types[obj.type].dimRadius * st.lampRadius * ring + link + (obj.linkBonus || 0) + tb;
  }
  if (kind === 'house') return DATA.houses.lightDimRadius * st.houseRadius + tb;
  if (kind === 'flare') return DATA.abilities.flareDim;
  if (kind === 'beacon') {
    const B = DATA.beacon, b = obj;
    const r = b.lit ? B.litRadiusEnd : B.litRadiusStart + (B.litRadiusEnd - B.litRadiusStart) * b.progress;
    return Math.max(C.beaconLinkRadius, r * 1.3);
  }
  return 0;
}

// Roots: the Hearth, plus every saved house the chain has reached this night (an ANCHOR).
function collect(G) {
  const W = G.world, out = [];
  out.push({ kind: 'hearth', obj: W.hearth, x: W.hearth.x, z: W.hearth.z, key: 'H', root: true });
  for (const l of W.streetLamps) if (l.lit) out.push({ kind: 'street', obj: l, x: l.x, z: l.z, key: 's' + l.id });
  for (const l of G.lamps) if (l.lit) { if (l.uid === undefined) l.uid = G.lampUid = (G.lampUid || 0) + 1; out.push({ kind: 'lamp', obj: l, x: l.x, z: l.z, key: 'p' + l.uid }); }
  for (const f of G.flares || []) out.push({ kind: 'flare', obj: f, x: f.x, z: f.z, key: 'f' + f.id });
  for (const h of W.houses) if (h.state === 'saved') out.push({ kind: 'house', obj: h, x: h.lightX, z: h.lightZ, key: 'h' + h.id, root: !!h.anchor });
  out.push({ kind: 'beacon', obj: W.beacon, x: W.beacon.x, z: W.beacon.z, key: 'B' });
  for (const n of out) n.r = linkRadius(G, n.kind, n.obj);
  return out;
}

// links need line of sight (v8.2): the beacon and the Hearth sit in open squares, test their centres too
function linkBlockedNodes(W, a, b) { return linkBlocked(W, a.x, a.z, b.x, b.z); }

// BFS from every root. Returns hop counts (-1 = not reached) and the BFS parent.
function reachRoots(nodes, adj) {
  const n = nodes.length, hop = new Int32Array(n).fill(-1), parent = new Int32Array(n).fill(-1), q = [];
  for (let i = 0; i < n; i++) if (nodes[i].root) { hop[i] = 0; q.push(i); }
  for (let qi = 0; qi < q.length; qi++) {
    const i = q[qi];
    for (const { to } of adj[i]) if (hop[to] < 0) { hop[to] = hop[i] + 1; parent[to] = i; q.push(to); }
  }
  return { hop, parent };
}

// Tarjan on the chain with every root merged into one virtual root V (so two roots = two ways home).
// Finds BRIDGES (a link whose loss cuts something off), each light's cutValue (how many lights its loss would cut off:
// the articulation value Snuffers hunt for) and which lights are EXPOSED (some single lost link or lamp other than
// themselves would cut them off) vs LOOPED (two independent ways home).
function analyse(nodes, adj, edges, connected) {
  const n = nodes.length, V = n;
  const rep = (i) => (nodes[i].root ? V : i);
  const disc = new Int32Array(n + 1).fill(-1), low = new Int32Array(n + 1), sz = new Int32Array(n + 1);
  const par = new Int32Array(n + 1).fill(-1), order = [], sep = new Uint8Array(n + 1), cutVal = new Int32Array(n + 1);
  const bridge = new Uint8Array(edges.length);
  // adjacency of the contracted graph: [to, edgeId]
  const cadj = Array.from({ length: n + 1 }, () => []);
  for (let e = 0; e < edges.length; e++) {
    const [a, b] = edges[e]; if (!connected[a] || !connected[b]) continue;
    const ra = rep(a), rb = rep(b); if (ra === rb) continue;
    cadj[ra].push([rb, e]); cadj[rb].push([ra, e]);
  }
  const weight = (i) => (i === V ? 0 : nodes[i].kind === 'beacon' ? 0 : 1);
  let T = 0;
  // iterative DFS
  const stack = [[V, -1, 0]]; disc[V] = low[V] = T++; order.push(V); sz[V] = 0;
  while (stack.length) {
    const top = stack[stack.length - 1], u = top[0];
    if (top[2] < cadj[u].length) {
      const [v, e] = cadj[u][top[2]++];
      if (e === top[1]) continue;
      if (disc[v] < 0) { disc[v] = low[v] = T++; par[v] = u; sz[v] = weight(v); order.push(v); stack.push([v, e, 0]); }
      else low[u] = Math.min(low[u], disc[v]);
    } else {
      stack.pop();
      if (stack.length) {
        const p = stack[stack.length - 1][0], pe = top[1];
        low[p] = Math.min(low[p], low[u]); sz[p] += sz[u];
        if (low[u] > disc[p]) { bridge[pe] = 1; sep[u] = 1; }
        if (low[u] >= disc[p] && p !== V) { cutVal[p] += sz[u]; sep[u] = 1; }
      }
    }
  }
  // exposed: inside any separable subtree (discovery order = parents first)
  const exposed = new Uint8Array(n + 1);
  for (const u of order) if (u !== V) exposed[u] = sep[u] || (par[u] >= 0 && exposed[par[u]]) ? 1 : 0;
  return { bridge, exposed, cutVal, rep };
}

// view = a co-op client: who is connected, the anchors, gutter timers and the Hearth's size come from the host's
// snapshots (net.js); this only rebuilds the links, loops, cascade juice and reclaimed ground for drawing.
export function updateChain(G, dt, view = false) {
  const W = G.world, C = DATA.chain, ch = G.chain;
  if (!W) return;
  // the Hearth burns lower each minute after hearth.lowStart (so waiting there never brings dawn)
  const Hd = DATA.hearth, t = G.nightStats.time;
  if (!view) ch.hearthScale = Math.max(Hd.minScale, 1 - Hd.shrinkPerMin * Math.max(0, t - Hd.lowStart) / 60);
  if (ch.hearthScale < 1 && !ch.lowNoted && ['walk', 'stand'].includes(G.phase)) { ch.lowNoted = true; G.ui.caption(DATA.guide.captions.hearthLow, 'cap:hearthLow'); }

  const nodes = collect(G);
  const n = nodes.length, slack = C.touchSlack;
  const adj = nodes.map(() => []), edges = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const a = nodes[i], b = nodes[j], R = a.r + b.r + slack;
    const dx = a.x - b.x, dz = a.z - b.z;
    if (dx * dx + dz * dz <= R * R && !linkBlockedNodes(W, a, b)) { const e = edges.length; edges.push([i, j]); adj[i].push({ to: j, e }); adj[j].push({ to: i, e }); }
  }
  // v8.7 Tinkerer wires (Splice, Tripwire Post III): extra links, drawn as wires by tinker.js, not as ground links
  const extraFrom = edges.length;
  if (!view) {
    const ex = extraLinks(G);
    if (ex.length) {
      const idx = new Map(nodes.map((nd, i) => [nd.obj, i]));
      for (const [oa, ob] of ex) {
        const i = idx.get(oa), j = idx.get(ob);
        if (i === undefined || j === undefined || i === j) continue;
        const e = edges.length; edges.push([i, j]); adj[i].push({ to: j, e }); adj[j].push({ to: i, e });
      }
    }
  }
  const { hop, parent } = reachRoots(nodes, adj);
  let conn = 0, cut = 0;
  const H = W.hearth, wasConn = [];
  for (let i = 0; i < n; i++) {
    const nd = nodes[i], o = nd.obj, was = view ? o._vc : o.connected;
    wasConn.push(was === true);
    if (view) { o.connected = nd.kind === 'hearth' ? true : o.connected === true; o._vc = o.connected; }
    else o.connected = hop[i] >= 0;
    nd.connected = o.connected; nd.parent = parent[i];
    nd.depth = Math.hypot(nd.x - H.x, nd.z - H.z);
    if (nd.kind === 'beacon') continue;
    // a saved house the chain reaches becomes an anchor for the rest of the night
    if (!view && nd.kind === 'house' && o.connected && !o.anchor) {
      o.anchor = true; nd.root = true;
      if (['walk', 'stand'].includes(G.phase)) { G.ui.caption(DATA.guide.captions.anchor, 'cap:anchor'); G.ui.toast(`The ${o.name} house anchors your chain`, 'good'); }
    }
    if (o.connected) conn++; else cut++;
    if (was !== o.connected) ch.changed = G.time;
    if (!o.connected && (nd.kind === 'street' || nd.kind === 'lamp') && (o.gutterT || 0) > 0.6) G.ui.caption(DATA.guide.captions.cutoff, 'cap:cutoff');
    if (o.connected && nd.kind !== 'hearth' && nd.kind !== 'house' && (o.gutterT || 0) === 0 && !o.joined) {
      o.joined = true;
      if (nd.kind === 'street') G.ui.caption(DATA.guide.captions.connected, 'cap:connected');
    }
  }
  ch.nodes = nodes; ch.edges = edges; ch.connectedCount = conn; ch.cutCount = cut;
  if (!view) relightEmbers(G, nodes);
  ch.roots = nodes.filter((nd) => nd.root);

  // ---- relink cascade + blackout wave (juice; gameplay already happened above)
  cascade(G, nodes, adj, wasConn);

  // guttering: cut-off lamps shrink and die; reconnecting resets them (when the relink wave reaches them).
  if (!view) for (const nd of nodes) {
    const o = nd.obj;
    if (nd.kind === 'street' || nd.kind === 'lamp') {
      if (o.connected) { if (!(o.waveAt > G.time)) o.gutterT = Math.max(0, (o.gutterT || 0) - dt * 3); }
      else {
        o.gutterT = (o.gutterT || 0) + dt;
        if (G.fx.rng() < dt * (1 + 6 * o.gutterT / C.gutterTime)) G.fx.puff(o.x, nd.kind === 'street' ? 3.4 : 2.4, o.z, 1, 0.7, true, 0.5);
        if (o.gutterT >= C.gutterTime + (G.stats0.gutterExtra || 0)) {
          o.gutterT = 0; o.joined = false;
          if (nd.kind === 'street') {
            // EMBERS (v8): it keeps embers until dawn; reconnect the chain to it and it comes back dim-only
            snuffStreetLamp(G, o, true); G.stats.embersMade = (G.stats.embersMade || 0) + 1;
            G.ui.toast('A cut-off street lamp burned down to embers', 'bad');
            G.ui.caption(DATA.guide.captions.ember, 'cap:ember');
          }
          else {
            removeLamp(G, o);
            const O = (G.players || []).find((Q) => (Q.id || 0) === (o.owner || 0));
            if (O && lv(O, 'salvage')) {
              // Salvage (Tinkerer): the charge comes straight back to its owner
              O.lamps++;
              G.withCtx(O, () => G.ui.toast('Salvage: a lamp of yours burned out, its charge is back in your pack', 'good'));
            } else {
              // its charge drops where it stood: walk over it to pick it up
              const [px, pz] = clampWalkable(G.world, o.x, o.z, DATA.player.radius + 0.2);   // never inside a wall or a post
              G.pickups.push({ x: px, z: pz, kind: 'charge', t: 0, from: 'lamp' });
              G.ui.toast('A cut-off lamp burned out: its charge lies where it stood', 'bad');
            }
          }
          G.stats.guttered = (G.stats.guttered || 0) + 1;
          // the dark takes it back: Murk rise where it burned out
          if (['walk', 'stand'].includes(G.phase)) for (let k = 0; k < C.burnoutMurk; k++) spawnEnemy(G, G.rng.weighted(C.burnoutWeights), o.x + G.rng.range(-1, 1), o.z + G.rng.range(-1, 1));
        }
      }
    }
  }

  // bridges, loops and cut values: only recomputed when the network changes
  const sig = nodes.map((nd) => nd.key + (nd.connected ? '+' : '-') + (nd.root ? 'r' : '')).join(',') + '|' + edges.length;
  if (sig !== ch.sig) {
    ch.sig = sig;
    const connected = nodes.map((nd) => nd.connected);
    const A = analyse(nodes, adj, edges, connected);
    ch.bridgeOf = A.bridge;
    let looped = 0, exposedN = 0;
    for (let i = 0; i < n; i++) {
      const nd = nodes[i];
      nd.obj.cutValue = 0;
      nd.exposed = !!(nd.connected && !nd.root && A.exposed[i]);
      nd.looped = !!(nd.connected && !nd.root && !A.exposed[i]);
      nd.obj.looped = nd.looped; nd.obj.exposed = nd.exposed;
      if (nd.kind === 'beacon') continue;
      if (nd.looped) looped++;
      if (nd.exposed) exposedN++;
      if (nd.connected && (nd.kind === 'street' || nd.kind === 'lamp')) nd.obj.cutValue = A.cutVal[i];
    }
    // Loopwright (TEAM): closing a loop sends a pulse along it that burns Murk standing on it
    if (!view && looped > (ch.looped || 0) && ['walk', 'stand', 'boss'].includes(G.phase)) {
      const dmg = tnum(G, 'loopwright', 'dmg');
      if (dmg) {
        const lp = nodes.filter((nd) => nd.looped);
        let hit = 0;
        for (const e of G.enemies) {
          if (e.dead) continue;
          if (lp.some((nd) => (nd.x - e.x) ** 2 + (nd.z - e.z) ** 2 < (nd.r * 0.8) ** 2)) { G.damageEnemy(e, dmg, 'loop'); hit++; }
        }
        for (const nd of lp) { nd.obj.flareAt = G.time; G.fx.sparks(nd.x, 2.6, nd.z, 6, true, 3); }
        // v8.5: make it readable: a ring of fire on each light in the loop, a line of text, a sound
        for (const nd of lp.slice(0, 10)) G.fx.burst(nd.x, nd.z, nd.r * 0.8);
        G.ui.toast(`Loopwright: the loop pulses${hit ? ` \u00B7 ${hit} Murk burned` : ''}`, 'good');
        if (G.audio && G.audio.relinkChime) { try { G.audio.relinkChime(2); } catch (e) { /* audio optional */ } }
        G.stats.loopPulses = (G.stats.loopPulses || 0) + 1;
      }
    }
    ch.looped = looped; ch.exposedCount = exposedN;
    if (looped > 0 && ['walk', 'stand'].includes(G.phase) && !G.tut) G.ui.caption(DATA.guide.captions.loop, 'cap:loop');
    // links for drawing: every link between connected lights (bridge or looped), and links among cut-off islands
    const links = [];
    let nb = 0;
    for (let e = 0; e < extraFrom; e++) {
      const [i, j] = edges[e], a = nodes[i], b = nodes[j];
      if (a.root && b.root) continue;
      if (a.connected && b.connected) {
        const br = !!A.bridge[e];
        if (br) nb++;
        links.push([a, b, true, br, e]);
      } else if (!a.connected && !b.connected && a.kind !== 'beacon' && b.kind !== 'beacon') links.push([a, b, false, false, e]);
    }
    ch.links = links; ch.bridges = nb;
  } else {
    // nodes were rebuilt: carry the flags over from the objects
    for (const nd of nodes) { nd.looped = !!nd.obj.looped && nd.connected && !nd.root; nd.exposed = !!nd.obj.exposed && nd.connected && !nd.root; }
    const byKey = new Map(nodes.map((nd) => [nd.key, nd]));
    for (const L of ch.links) { L[0] = byKey.get(L[0].key) || L[0]; L[1] = byKey.get(L[1].key) || L[1]; }
  }
  // the frontier: connected lamps furthest from the Hearth
  ch.frontier = nodes.filter((nd) => nd.connected && (nd.kind === 'street' || nd.kind === 'lamp')).sort((a, b) => b.depth - a.depth);

  // reclaimed ground (map + %), twice a second
  ch.reclaimT -= dt;
  if (ch.reclaimT <= 0) { ch.reclaimT = 0.5; computeReclaimed(G); }
}

// EMBERS (v8): an ember lamp whose ring a connected light touches relights DIM-ONLY, one hop (streetLamps.emberHop s)
// after the light that touched it, so a burned-out line comes back as a rolling wave from the gap you mended.
function relightEmbers(G, nodes) {
  const W = G.world, S = DATA.streetLamps, slack = DATA.chain.touchSlack, r = S.dimRadius * G.stats0.lampRadius;
  if (!['walk', 'stand', 'boss', 'bossIntro'].includes(G.phase)) return;
  for (const l of W.streetLamps) {
    if (l.lit || !l.ember) continue;
    for (const nd of nodes) {
      if (!nd.connected || nd.kind === 'beacon' || (nd.obj.waveAt !== undefined && nd.obj.waveAt > G.time)) continue;
      const R = r + nd.r + slack;
      if ((nd.x - l.x) ** 2 + (nd.z - l.z) ** 2 > R * R) continue;
      if (linkBlocked(W, nd.x, nd.z, l.x, l.z)) continue;
      const hop = (nd.obj.emberHopN || 0) + 1;
      emberRelight(G, l, G.time + S.emberHop);
      if (tlv(G, 'ember_keeper') >= 3) l.dimOnly = false;   // Ember Keeper III: relinked embers come back full
      l.emberHopN = nd.obj.dimOnly ? hop : 1;
      if (Math.hypot(l.x - G.player.x, l.z - G.player.z) < 70) G.audio.relinkChime && G.audio.relinkChime(l.emberHopN - 1);
      G.ui.hint(DATA.hints.dimOnly, 'dimOnly');
      break;
    }
  }
}

// When a cut-off section reconnects, its lights re-ignite in a rolling wave outward from the link that joined it
// (cascadeHop s per hop), each with a rising chime and a flare. When a section is cut, a descending tone and the
// lights dim in a wave outward from the break.
function cascade(G, nodes, adj, wasConn) {
  const ch = G.chain, C = DATA.chain, n = nodes.length;
  const isLight = (nd) => nd.kind === 'street' || nd.kind === 'lamp' || nd.kind === 'house';
  const R = new Uint8Array(n), X = new Uint8Array(n);
  let nR = 0, nX = 0;
  for (let i = 0; i < n; i++) {
    const nd = nodes[i], o = nd.obj;
    if (!isLight(nd)) continue;
    if (nd.connected && !wasConn[i] && (o.gutterT || 0) > 0.05) { R[i] = 1; nR++; }
    if (!nd.connected && wasConn[i]) { X[i] = 1; nX++; }
  }
  if (!nR && !nX) return;
  const playing = ['walk', 'stand', 'boss'].includes(G.phase);
  const wave = (mask, starts) => {
    const h = new Int32Array(n).fill(-1), q = [];
    for (const s of starts) { h[s] = 0; q.push(s); }
    for (let qi = 0; qi < q.length; qi++) { const i = q[qi]; for (const { to } of adj[i]) if (mask[to] && h[to] < 0) { h[to] = h[i] + 1; q.push(to); } }
    return h;
  };
  if (nR) {
    // starts: reconnected lights touching a light that was already connected (or just relit / planted)
    const starts = [];
    for (let i = 0; i < n; i++) if (R[i] && adj[i].some(({ to }) => nodes[to].connected && !R[to])) starts.push(i);
    const h = wave(R, starts);
    let maxH = 0, sx = 0, sz = 0;
    for (const s of starts) { sx += nodes[s].x; sz += nodes[s].z; }
    if (starts.length) { sx /= starts.length; sz /= starts.length; }
    for (let i = 0; i < n; i++) if (R[i]) {
      const hh = Math.max(0, h[i]); maxH = Math.max(maxH, hh);
      const o = nodes[i].obj, at = G.time + hh * C.cascadeHop;
      o.waveAt = at; o.flareAt = at; o.dipAt = undefined;
      ch.events.push({ t: at, kind: 'relink', obj: o, x: nodes[i].x, z: nodes[i].z, y: nodes[i].kind === 'street' ? 3.4 : 2.4, hop: hh });
    }
    ch.lastRelink = { t: G.time, count: nR, hops: maxH, x: sx, z: sz };
    G.stats.relinks = (G.stats.relinks || 0) + 1;
    if (playing && G.netRole !== 'client') G.ui.toast(nR > 1 ? `Relinked: ${nR} lights back in the chain` : 'Relinked a light', 'good');
  }
  if (nX) {
    // starts: the cut lights nearest a light that is still connected (the break)
    const d = new Float32Array(n).fill(1e9);
    let best = 1e9;
    for (let i = 0; i < n; i++) if (X[i]) {
      for (let j = 0; j < n; j++) if (nodes[j].connected) d[i] = Math.min(d[i], Math.hypot(nodes[i].x - nodes[j].x, nodes[i].z - nodes[j].z));
      best = Math.min(best, d[i]);
    }
    const starts = [];
    for (let i = 0; i < n; i++) if (X[i] && d[i] <= best + 1) starts.push(i);
    const h = wave(X, starts);
    for (let i = 0; i < n; i++) if (X[i]) {
      const hh = Math.max(0, h[i]), o = nodes[i].obj, at = G.time + hh * C.cascadeHop;
      o.dipAt = at; o.flareAt = undefined;
      ch.events.push({ t: at, kind: 'cut', obj: o, x: nodes[i].x, z: nodes[i].z, y: nodes[i].kind === 'street' ? 3.4 : 2.4, hop: hh });
    }
    ch.lastCut = { t: G.time, count: nX };
    if (playing && G.netRole !== 'client') G.stats.cuts = (G.stats.cuts || 0) + 1;
    if (playing) G.audio.cutTone && G.audio.cutTone(nX);
  }
}

// play due cascade events (sound + sparks); called every sim step
export function updateCascade(G) {
  const ch = G.chain, P = G.player;
  if (!ch.events.length) return;
  const due = ch.events.filter((e) => e.t <= G.time);
  if (!due.length) return;
  ch.events = ch.events.filter((e) => e.t > G.time);
  const playing = ['walk', 'stand', 'boss'].includes(G.phase);
  for (const e of due) {
    const near = Math.hypot(e.x - P.x, e.z - P.z) < 70;
    if (e.kind === 'relink') {
      e.obj.gutterT = 0;
      if (near) {
        G.fx.sparks(e.x, e.y, e.z, 10, true, 3.5);
        G.fx.burst(e.x, e.z, 1.4);
        if (playing) G.audio.relinkChime && G.audio.relinkChime(e.hop);
        if (e.hop === 0) G.fx.addShake(0.12);
      }
    } else if (near) G.fx.puff(e.x, e.y, e.z, 5, 1.1, true, 0.6);
  }
}

// brightness multiplier for the relink flare / blackout dip (visual only: shader rings + halos)
export function flareOf(G, o) {
  const C = DATA.chain;
  let k = 1;
  if (o.flareAt !== undefined) { const t = G.time - o.flareAt; if (t >= 0 && t < C.cascadeFlare) k *= 1 + 0.5 * (1 - t / C.cascadeFlare); else if (t < 0) k *= 0.8; }
  if (o.dipAt !== undefined) { const t = G.time - o.dipAt; if (t >= 0 && t < C.cutDipTime) k *= 1 - 0.55 * Math.sin(Math.PI * t / C.cutDipTime); }
  return k;
}

function computeReclaimed(G) {
  const W = G.world, nav = W.nav, ch = G.chain, C = DATA.chain;
  const n = nav.n;
  if (!ch.reclaimedCells || ch.reclaimedCells.length !== n * n) ch.reclaimedCells = new Uint8Array(n * n);
  const R = ch.reclaimedCells; R.fill(0);
  for (const nd of ch.nodes) {
    if (!nd.connected || nd.kind === 'beacon' && !(nd.obj.progress > 0)) continue;
    const r = nd.r * C.reclaimHalo, r2 = r * r;
    const i0 = Math.max(0, Math.floor(nd.x - r)), i1 = Math.min(n - 1, Math.ceil(nd.x + r));
    const j0 = Math.max(0, Math.floor(nd.z - r)), j1 = Math.min(n - 1, Math.ceil(nd.z + r));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = i + 0.5 - nd.x, dz = j + 0.5 - nd.z;
      if (dx * dx + dz * dz <= r2) R[j * n + i] = 1;
    }
  }
  if (!W.blockCells) {
    // each walkable cell belongs to the nearest block (for the map's teal -> amber blocks)
    W.blockCells = new Int16Array(n * n).fill(-1);
    W.blockTotals = new Float32Array(W.blocks.length);
    for (let c = 0; c < n * n; c++) {
      if (!nav.walk[c]) continue;
      const x = cellX(nav, c), z = cellZ(nav, c);
      let best = -1, bd = Infinity;
      for (const b of W.blocks) {
        const dx = Math.max(b.x0 - x, 0, x - b.x1), dz = Math.max(b.z0 - z, 0, z - b.z1), d = dx * dx + dz * dz;
        if (d < bd) { bd = d; best = b.id; }
      }
      W.blockCells[c] = best; W.blockTotals[best]++;
    }
    W.walkTotal = W.blockTotals.reduce((a, b) => a + b, 0);
  }
  const got = new Float32Array(W.blocks.length);
  let total = 0;
  for (let c = 0; c < n * n; c++) if (R[c] && nav.walk[c]) { total++; const b = W.blockCells[c]; if (b >= 0) got[b]++; }
  ch.blockFrac = Array.from(got, (g, i) => (W.blockTotals[i] ? g / W.blockTotals[i] : 0));
  const was = ch.reclaimed;
  ch.reclaimed = W.walkTotal ? total / W.walkTotal : 0;
  G.stats.reclaimedMax = Math.max(G.stats.reclaimedMax || 0, ch.reclaimed);
  // v8 hook for later systems (an upgrade bar fed by new ground): 'reclaim' fires when this night's best reclaimed share grows
  const best = G.nightStats.reclaimed || 0;
  if (ch.reclaimed > best + 1e-6 && G.emit && G.netRole !== 'client') G.emit('reclaim', { gained: ch.reclaimed - best, reclaimed: ch.reclaimed, night: G.night });
  G.nightStats.reclaimed = Math.max(best, ch.reclaimed);
  if (ch.reclaimed > 0.06 && was <= 0.06) G.ui.caption(DATA.guide.captions.reclaimed, 'cap:reclaimed');
}

// Is (x, z) inside connected light? (traps, later: "powered"). Returns 0 no, 1 Dim, 2 Lit.
export function poweredAt(G, x, z) {
  let best = 0;
  for (const s of G.lights) {
    if (s.player || !s.connected) continue;
    const d2 = (x - s.x) ** 2 + (z - s.z) ** 2;
    if (d2 <= s.lit * s.lit) return 2;
    if (d2 <= s.dim * s.dim) best = 1;
  }
  return best;
}
// Was this ground reclaimed (on the map)?
export function reclaimedAt(G, x, z) {
  const ch = G.chain, nav = G.world && G.world.nav;
  if (!ch.reclaimedCells || !nav) return false;
  const i = Math.floor(x), j = Math.floor(z);
  if (i < 0 || j < 0 || i >= nav.n || j >= nav.n) return false;
  return !!ch.reclaimedCells[j * nav.n + i];
}

// The chain on the ground. LOOPED links (two ways home): solid, bright gold with a marching highlight.
// BRIDGE links (a single thread: lose it and everything past it is cut off): thin, flickering amber dashes.
// Cut-off islands: teal. A link flares white-gold as the relink wave passes. Anchored houses get a hearth-like ring.
export function drawLinks(G) {
  const P = G.player, fx = G.fx, t = G.time;
  for (const [a, b, ok, br, e] of G.chain.links) {
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    if ((mx - P.x) ** 2 + (mz - P.z) ** 2 > 75 * 75) continue;
    if (ok) {
      const fa = flareOf(G, a.obj), fb = flareOf(G, b.obj), fl = Math.max(0, Math.max(fa, fb) - 1);
      if (!br) {
        fx.dashLine(a.x, 0.045, a.z, b.x, 0.045, b.z, 0.42 + fl * 0.5, 0.3, 0.2, 0.08, 0.6, 50, 0, true);
        fx.dashLine(a.x, 0.05, a.z, b.x, 0.05, b.z, 0.24 + fl * 0.4, 1, 0.86 + 0.1 * fl, 0.5 + 0.5 * fl, 0.95, 50, 0, true);
        fx.dashLine(a.x, 0.055, a.z, b.x, 0.055, b.z, 0.1, 1, 0.97, 0.8, 0.9, 0.35, -t * 2.2, true);
      } else {
        const fk = 0.5 + 0.3 * Math.sin(t * 11 + e * 1.7) + 0.2 * Math.sin(t * 23 + e);
        fx.dashLine(a.x, 0.045, a.z, b.x, 0.045, b.z, 0.24, 0.16, 0.07, 0.02, 0.7, 0.45, -t * 1.4, true);
        fx.dashLine(a.x, 0.05, a.z, b.x, 0.05, b.z, 0.11 + fl * 0.3, 1, 0.48 + 0.4 * fl, 0.08 + 0.6 * fl, Math.min(1, fk + 0.15 + fl), 0.45, -t * 1.4, true);
      }
    } else fx.dashLine(a.x, 0.05, a.z, b.x, 0.05, b.z, 0.14, 0.37, 0.83, 0.77, 0.45 + 0.25 * Math.sin(t * 9), 0.4, 0, true);
  }
  // anchored houses: a hearth-like doorstep (deep orange double ring that reads on Lit ground) and embers rising
  for (const h of G.world.houses) {
    if (!h.anchor || h.state !== 'saved') continue;
    if ((h.lanternX - P.x) ** 2 + (h.lanternZ - P.z) ** 2 > 70 * 70) continue;
    const ox = h.lightX - h.lanternX, oz = h.lightZ - h.lanternZ, ol = Math.hypot(ox, oz) || 1;
    const cx = h.lanternX + ox / ol * 1.6, cz = h.lanternZ + oz / ol * 1.6;
    const p = 0.5 + 0.5 * Math.sin(t * 3 + h.id);
    fx.groundArc(cx, cz, 1.3 + 0.12 * p, 0, Math.PI, 0.3, 0.75, 0.3, 0.05, 0.95, 12, 0.07);
    fx.groundArc(cx, cz, 0.7, -t * 0.7, Math.PI, 0.22, 1, 0.62, 0.18, 0.95, 6, 0.075);
    fx.groundArc(cx, cz, 2.3, t * 0.4, Math.PI, 0.14, 0.75, 0.3, 0.05, 0.7, 18, 0.07);
    if (fx.rng() < 0.6) fx.ember(cx + (fx.rng() - 0.5) * 0.8, 0.3, cz + (fx.rng() - 0.5) * 0.8, 0, 2.2, 0, 0.35, true);
  }
}
