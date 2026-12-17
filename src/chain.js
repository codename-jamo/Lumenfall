// The chain of light (Reclaim's big rule). Light sources form a network rooted at the Hearth:
// a source is CONNECTED when its ring (Dim radius) touches the Hearth's ring or another connected source's ring.
// Connected lamps burn steadily and refill your oil; a source that gets CUT OFF gutters (shrinks, flickers teal)
// and dies after DATA.chain.gutterTime s unless it is reconnected. Saved houses never die, they just shrink.
//
// Everything else asks this module: oil (player.js), surges (frontier lamps), Snuffers (which link cuts off the most),
// the map and "reclaimed %" (ui.js), the ground shader (connected flag per light), and later traps:
// poweredAt(G, x, z) is the one question a trap needs ("am I inside connected light?").
import { DATA } from './data.js';
import { cellX, cellZ } from './nav.js';
import { snuffStreetLamp, removeLamp } from './lamps.js';

export function makeChain() {
  return { nodes: [], sig: '', t: 0, reclaimT: 0, reclaimed: 0, blockFrac: [], hearthScale: 1, links: [], frontier: [],
    reclaimedCells: null, connectedCount: 0, cutCount: 0, changed: 0 };
}

// nominal link radius of each kind (the Dim ring at full strength)
export function linkRadius(G, kind, obj) {
  const st = G.stats0, C = DATA.chain;
  if (kind === 'hearth') return DATA.hearth.dimRadius * G.chain.hearthScale;
  if (kind === 'street') return DATA.streetLamps.dimRadius * st.lampRadius;
  if (kind === 'lamp') return DATA.lamps.types[obj.type].dimRadius * st.lampRadius;
  if (kind === 'house') return DATA.houses.lightDimRadius * st.houseRadius;
  if (kind === 'beacon') {
    const B = DATA.beacon, b = obj;
    const r = b.lit ? B.litRadiusEnd : B.litRadiusStart + (B.litRadiusEnd - B.litRadiusStart) * b.progress;
    return Math.max(C.beaconLinkRadius, r * 1.3);
  }
  return 0;
}

function collect(G) {
  const W = G.world, out = [];
  out.push({ kind: 'hearth', obj: W.hearth, x: W.hearth.x, z: W.hearth.z, key: 'H' });
  for (const l of W.streetLamps) if (l.lit) out.push({ kind: 'street', obj: l, x: l.x, z: l.z, key: 's' + l.id });
  for (const l of G.lamps) if (l.lit) { if (l.uid === undefined) l.uid = G.lampUid = (G.lampUid || 0) + 1; out.push({ kind: 'lamp', obj: l, x: l.x, z: l.z, key: 'p' + l.uid }); }
  for (const h of W.houses) if (h.state === 'saved') out.push({ kind: 'house', obj: h, x: h.lightX, z: h.lightZ, key: 'h' + h.id });
  out.push({ kind: 'beacon', obj: W.beacon, x: W.beacon.x, z: W.beacon.z, key: 'B' });
  for (const n of out) n.r = linkRadius(G, n.kind, n.obj);
  return out;
}

// BFS from the Hearth. skip = node index treated as missing (for "what if this link is cut?")
function reach(nodes, adj, skip = -1) {
  const seen = new Uint8Array(nodes.length), q = [0];
  seen[0] = 1;
  const parent = new Int32Array(nodes.length).fill(-1);
  while (q.length) {
    const i = q.shift();
    for (const j of adj[i]) if (j !== skip && !seen[j]) { seen[j] = 1; parent[j] = i; q.push(j); }
  }
  return { seen, parent };
}

export function updateChain(G, dt) {
  const W = G.world, C = DATA.chain, ch = G.chain;
  if (!W) return;
  // the Hearth burns lower each minute after hearth.lowStart (so waiting there never brings dawn)
  const Hd = DATA.hearth, t = G.nightStats.time;
  ch.hearthScale = Math.max(Hd.minScale, 1 - Hd.shrinkPerMin * Math.max(0, t - Hd.lowStart) / 60);
  if (ch.hearthScale < 1 && !ch.lowNoted && ['walk', 'stand'].includes(G.phase)) { ch.lowNoted = true; G.ui.caption(DATA.guide.captions.hearthLow, 'cap:hearthLow'); }

  const nodes = collect(G);
  const n = nodes.length, slack = C.touchSlack;
  const adj = nodes.map(() => []);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const a = nodes[i], b = nodes[j], R = a.r + b.r + slack;
    const dx = a.x - b.x, dz = a.z - b.z;
    if (dx * dx + dz * dz <= R * R) { adj[i].push(j); adj[j].push(i); }
  }
  const { seen, parent } = reach(nodes, adj);
  let conn = 0, cut = 0;
  const H = W.hearth;
  for (let i = 0; i < n; i++) {
    const nd = nodes[i], o = nd.obj, was = o.connected;
    o.connected = !!seen[i];
    nd.connected = o.connected; nd.parent = parent[i];
    nd.depth = Math.hypot(nd.x - H.x, nd.z - H.z);
    if (nd.kind === 'beacon') continue;
    if (o.connected) conn++; else cut++;
    if (was !== o.connected) ch.changed = G.time;
    if (!o.connected && (nd.kind === 'street' || nd.kind === 'lamp') && (o.gutterT || 0) > 0.6) G.ui.caption(DATA.guide.captions.cutoff, 'cap:cutoff');
    if (o.connected && nd.kind !== 'hearth' && nd.kind !== 'house' && (o.gutterT || 0) === 0 && !o.joined) {
      o.joined = true;
      if (nd.kind === 'street') G.ui.caption(DATA.guide.captions.connected, 'cap:connected');
    }
  }
  ch.nodes = nodes; ch.connectedCount = conn; ch.cutCount = cut;

  // guttering: cut-off lamps shrink and die; reconnecting resets them. Houses shrink but never die.
  for (const nd of nodes) {
    const o = nd.obj;
    if (nd.kind === 'street' || nd.kind === 'lamp') {
      if (o.connected) o.gutterT = Math.max(0, (o.gutterT || 0) - dt * 3);
      else {
        o.gutterT = (o.gutterT || 0) + dt;
        if (G.fx.rng() < dt * (1 + 6 * o.gutterT / C.gutterTime)) G.fx.puff(o.x, nd.kind === 'street' ? 3.4 : 2.4, o.z, 1, 0.7, true, 0.5);
        if (o.gutterT >= C.gutterTime) {
          o.gutterT = 0; o.joined = false;
          if (nd.kind === 'street') { snuffStreetLamp(G, o); G.ui.toast('A cut-off street lamp burned out', 'bad'); }
          else { removeLamp(G, o); G.ui.toast('A cut-off lamp burned out', 'bad'); }
          G.stats.guttered = (G.stats.guttered || 0) + 1;
        }
      }
    }
  }

  // which links matter most (for Snuffers): only recomputed when the network changes
  const sig = nodes.map((nd) => nd.key + (nd.connected ? '+' : '-')).join(',');
  if (sig !== ch.sig) {
    ch.sig = sig;
    for (let i = 1; i < n; i++) {
      const nd = nodes[i];
      nd.obj.cutValue = 0;
      if (!nd.connected || (nd.kind !== 'street' && nd.kind !== 'lamp')) continue;
      const r = reach(nodes, adj, i);
      let lost = 0;
      for (let j = 1; j < n; j++) if (j !== i && seen[j] && !r.seen[j] && nodes[j].kind !== 'beacon') lost++;
      nd.obj.cutValue = lost;
    }
  }
  // links for drawing: tree edges of the connected network + edges among cut-off islands
  const links = [];
  for (let i = 1; i < n; i++) {
    const nd = nodes[i];
    if (nd.kind === 'beacon' && !nd.connected) continue;
    if (nd.connected && nd.parent >= 0) links.push([nodes[nd.parent], nd, true]);
    else if (!nd.connected) for (const j of adj[i]) if (j > i && !nodes[j].connected && nodes[j].kind !== 'beacon') links.push([nd, nodes[j], false]);
  }
  ch.links = links;
  // the frontier: connected lamps furthest from the Hearth
  ch.frontier = nodes.filter((nd) => nd.connected && (nd.kind === 'street' || nd.kind === 'lamp')).sort((a, b) => b.depth - a.depth);

  // reclaimed ground (map + %), twice a second
  ch.reclaimT -= dt;
  if (ch.reclaimT <= 0) { ch.reclaimT = 0.5; computeReclaimed(G); }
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
  G.nightStats.reclaimed = Math.max(G.nightStats.reclaimed || 0, ch.reclaimed);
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

// faint amber dashes between connected sources, teal between cut-off ones, marching outward from the Hearth
export function drawLinks(G) {
  const P = G.player, fx = G.fx, t = G.time;
  for (const [a, b, ok] of G.chain.links) {
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    if ((mx - P.x) ** 2 + (mz - P.z) ** 2 > 75 * 75) continue;
    if (ok) {
      // dark ember under-stroke so the link reads on bright Lit ground too, then the marching amber dashes
      fx.dashLine(a.x, 0.045, a.z, b.x, 0.045, b.z, 0.32, 0.22, 0.1, 0.02, 0.55, 0.55, -t * 1.4, true);
      fx.dashLine(a.x, 0.05, a.z, b.x, 0.05, b.z, 0.17, 1, 0.82, 0.45, 0.85, 0.55, -t * 1.4, true);
    }
    else fx.dashLine(a.x, 0.05, a.z, b.x, 0.05, b.z, 0.14, 0.37, 0.83, 0.77, 0.45 + 0.25 * Math.sin(t * 9), 0.4, 0, true);
  }
}
