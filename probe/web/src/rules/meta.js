// The Ledger (between-run meta) + Murk Pacts + Today's street.
// Everything is stored in localStorage under one key, always inside try/catch: with storage blocked the
// game keeps an in-memory ledger for the session and works exactly the same.
// Perks and pacts are DATA overrides applied at run start (applyMeta), restored from a pristine snapshot first,
// so nothing stacks across runs. #test mode never reads, applies or writes any of it.
import { DATA } from '../core/data.js';

const KEY = 'lamplighters.ledger';
const BLANK = () => ({ v: 1, families: {}, total: 0, runs: 0, wins: 0, best: null, pacts: [], seen: [] });

let L = BLANK();
export let storageOk = true;
try {
  const raw = globalThis.localStorage.getItem(KEY);   // globalThis: in plain Node (no browser) this throws and the ledger stays in memory
  if (raw) { const o = JSON.parse(raw); if (o && o.v === 1) L = { ...BLANK(), ...o }; }
} catch (e) { storageOk = false; }

function save() {
  try { globalThis.localStorage.setItem(KEY, JSON.stringify(L)); storageOk = true; } catch (e) { storageOk = false; }
}

export const ledger = () => L;

// ------------------------------------------------------------------ data overrides
// Snapshot every path any milestone or pact touches, so applyMeta can restore before applying.
function paths(path) {
  // expand 'nights.*.surges.size' into concrete [parentObj, key] pairs
  let cur = [[DATA, null, null]]; // [value, key, parent]
  for (const p of path.split('.')) {
    const next = [];
    for (const [obj] of cur) {
      if (obj == null || typeof obj !== 'object') continue;
      if (p === '*') { if (Array.isArray(obj)) obj.forEach((v, k) => next.push([v, k, obj])); }
      else next.push([obj[p], p, obj]);
    }
    cur = next;
  }
  return cur.map(([, k, parent]) => [parent, k]);
}
const ALL_OPS = [...DATA.meta.milestones, ...DATA.pacts].flatMap((x) => Object.keys(x.ops || {}));
const SNAP = [];
for (const p of new Set(ALL_OPS)) for (const [o, k] of paths(p)) SNAP.push([o, k, JSON.stringify(o[k] === undefined ? null : o[k]), o[k] === undefined]);

function restore() {
  for (const [o, k, json, wasUndef] of SNAP) { if (wasUndef) delete o[k]; else o[k] = JSON.parse(json); }
}
function applyOps(ops) {
  for (const p in ops || {}) {
    const [op, v] = ops[p];
    for (const [o, k] of paths(p)) {
      if (op === 'add') o[k] = (o[k] || 0) + v;
      else if (op === 'mul') o[k] = (o[k] || 0) * v;
      else o[k] = JSON.parse(JSON.stringify(v));
    }
  }
}

export const pactsUnlocked = () => L.wins > 0;
export const activePacts = () => (pactsUnlocked() ? DATA.pacts.filter((p) => L.pacts.includes(p.id)) : []);
export const pactLevel = (list = activePacts()) => list.reduce((a, p) => a + p.level, 0);
export const earnedMilestones = (total = L.total) => DATA.meta.milestones.filter((m) => total >= m.at);
export function togglePact(id, on) {
  L.pacts = L.pacts.filter((x) => x !== id);
  if (on) L.pacts.push(id);
  save();
}

// Called by newRun. Returns { flags, pacts, level } for the run.
export function applyMeta(G) {
  restore();
  if (G.testMode || G.coop) return { flags: {}, pacts: [], level: 0, perks: [] }; // co-op: same rules on every screen
  const perks = earnedMilestones();
  const pacts = activePacts();
  const flags = {};
  for (const m of perks) { applyOps(m.ops); if (m.flag) flags[m.flag] = true; }
  for (const p of pacts) applyOps(p.ops);
  if (DATA.lamps.maxCharges < 1) DATA.lamps.maxCharges = 1;
  return { flags, pacts: pacts.map((p) => p.id), level: pactLevel(pacts), perks: perks.map((m) => m.id) };
}

// ------------------------------------------------------------------ Today's street
export function dailySeed(d = new Date()) {
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); // local date, YYYYMMDD
}
export function dailyLabel(d = new Date()) {
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

// ------------------------------------------------------------------ recording
// Tally the current street's households into the run record once (end of each night, end of run).
export function tallyNight(G) {
  const W = G.world;
  if (!W || W.tallied || !G.runLog) return;
  W.tallied = true;
  // houses still dark when the run ends were never reached: neither saved nor lost
  for (const h of W.houses) {
    if (h.state === 'saved') G.runLog.saved.push(h.name);
    else if (h.state === 'lost') G.runLog.lost.push(h.name);
  }
}

// End of run: write the households into the Ledger. Returns what the end screen needs.
export function finishRun(G, won) {
  tallyNight(G);
  const log = G.runLog || { saved: [], lost: [] };
  const before = L.total, wonBefore = L.wins > 0;
  const out = { saved: log.saved, lost: log.lost, newMilestones: [], pactsJustUnlocked: false, best: false, recorded: false };
  if (G.testMode || G.metaRecorded) return out;
  G.metaRecorded = true;
  for (const n of log.saved) L.families[n] = (L.families[n] || 0) + 1;
  L.total += log.saved.length;
  L.runs++;
  if (won) L.wins++;
  const level = (G.meta && G.meta.level) || 0;
  const score = (won ? 1e6 : 0) + level * 1e4 + log.saved.length * 10 + G.night;
  if (!L.best || score > L.best.score) {
    L.best = { score, won, nights: won ? 3 : G.night, saved: log.saved.length, level, time: Math.round(G.stats.time), seed: G.seed };
    out.best = true;
  }
  out.newMilestones = DATA.meta.milestones.filter((m) => before < m.at && L.total >= m.at);
  out.pactsJustUnlocked = won && !wonBefore;
  save();
  out.recorded = true;
  return out;
}

export function forget() { L = BLANK(); save(); }
