// DOM overlay: banner, district map (corner + pause), hints (one line at a time), interact ring, lamps, heat arc,
// surge marker, screens.
import { DATA, VERSION } from '../core/data.js';
import { CHANGELOG } from '../core/changelog.js';
import { LEVEL_NAMES } from '../rules/light.js';
import { stationList } from '../rules/stations.js';
import * as Meta from '../rules/meta.js';
import { lv, tlv } from '../rules/cards.js';
import { teamHTML } from './hud82.js';
import { lowOilPulse } from '../view/lowOilFx.js';
import { chipInfo, cardDelta, cardText, draftWhy, KIND_LABEL, tagHTML, renderFieldGuide, refreshFeedbackLinks, renderCodex } from './guide.js';

const $ = (id) => document.getElementById(id);
const ICONS = { ability: '\u2726', passive: '\u2742', lamp: '\u2735' };

// one card face (dawn screen and the tray): ONLY YOU / WHOLE TEAM tag + kind, level pips (now and after), name, what it
// does, now -> after. mini (the co-op tray, no pause): the same words, smaller (the full text is also the tooltip).
export function cardHTML(G, c, P, mini = false) {
  const l = lv(P, c.id), pips = [1, 2, 3].map((i) => `<i class="${i <= l ? 'on' : i === l + 1 ? 'nx' : ''}"></i>`).join('');
  const C = DATA.classes[c.cls], tx = cardText(c);
  const delta = cardDelta(G, c, P).map((x) => `<div>${esc(x)}</div>`).join('');
  return `<div class="kind caps">${tagHTML(c)} ${KIND_LABEL[c.kind]}${C && !mini ? ' \u00B7 ' + esc(C.name) : ''}</div>` +
    `<div class="ico" style="color:${C ? C.color : '#e8d9b0'}">${ICONS[c.kind]}</div><div class="pips">${pips}</div>` +
    `<div class="nm">${esc(c.name)}${l ? ' ' + ['', 'II', 'III'][l] : ''}</div><div class="tx"${mini ? ` title="${esc(tx)}"` : ''}>${esc(tx)}</div><div class="delta">${delta}</div>`;
}

export class UI {
  constructor(G) {
    for (const id of ['version-title', 'version-pause']) { const el = document.getElementById(id); if (el) el.textContent = VERSION; }
    this.G = G;
    this.hintQ = []; this.hintShown = new Set(); this.hintT = 0; this.hintCur = null;
    this.hurtA = 0; this.flashA = 0; this.debug = false; this.sticky = null; this.hudMode = 0; this.chipKey = '';
    this.mapT = 0; this.mapBig = false; this.mapRotate = false; this.mapArrow = null; this.oilSpentT = 0;
    // "Map turns with you" (pause screen). Default north-up; remembered in this browser (never read in #test mode).
    if (!G.testMode) { try { this.mapRotate = localStorage.getItem('lamplighters.mapRotate') === '1'; } catch (e) { /* storage blocked */ } }
    // v8.9 minimap size (pause screen): Large (default) or Small, remembered in this browser
    this.mapLarge = true;
    if (!G.testMode) { try { this.mapLarge = localStorage.getItem('lamplighters.minimap') !== 'small'; } catch (e) { /* storage blocked */ } }
    document.body.classList.toggle('mm-small', !this.mapLarge);
    this.drawMap = (cv, big) => drawMap(this.G, cv, big);
    try { const s = JSON.parse(localStorage.getItem('lamplighters.hints') || '[]'); s.forEach((k) => this.hintShown.add(k)); } catch (e) { /* storage blocked */ }
    this.initMeta();
  }
  setMapRotate(on) {
    this.mapRotate = !!on;
    document.querySelectorAll('#maprot button').forEach((b) => b.classList.toggle('on', (b.dataset.v === 'on') === this.mapRotate));
    if (!this.G.testMode) { try { localStorage.setItem('lamplighters.mapRotate', this.mapRotate ? '1' : '0'); } catch (e) { /* ignore */ } }
    this.mapT = 0;
  }
  setMapSize(large) {
    this.mapLarge = !!large;
    document.body.classList.toggle('mm-small', !this.mapLarge);
    document.querySelectorAll('#mapsize button').forEach((b) => b.classList.toggle('on', (b.dataset.v === 'large') === this.mapLarge));
    if (!this.G.testMode) { try { localStorage.setItem('lamplighters.minimap', this.mapLarge ? 'large' : 'small'); } catch (e) { /* ignore */ } }
  }
  // relighting cost oil: a short "-15" by the light chip
  oilSpent(n) { this.oilSpentT = 1.4; $('oilspent').textContent = `−${n} oil`; }
  persist() { if (this.G.testMode) return; try { localStorage.setItem('lamplighters.hints', JSON.stringify([...this.hintShown])); } catch (e) { /* ignore */ } }
  resetHints() { this.hintShown.clear(); this.persist(); }
  clearHints() { this.hintQ.length = 0; this.hintT = 0; this.hintCur = null; const h = $('hint'); h.style.opacity = 0; }

  // patch notes: open once by itself when a returning player loads a new version (never in test modes)
  maybeShowNews() {
    if (this.newsChecked || this.G.testMode) return;
    this.newsChecked = true;
    let seen = null;
    try { seen = localStorage.getItem('lamplighters.seenVersion'); localStorage.setItem('lamplighters.seenVersion', VERSION); } catch (e) { return; }
    if (seen && seen !== VERSION && CHANGELOG.some((c) => c.v === VERSION)) { this.newsSince = seen; setTimeout(() => { if (!$('title').classList.contains('hidden')) this.screen('news'); else this.newsSince = null; }, 0); }
  }
  renderNews() {
    const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    const since = this.newsSince; this.newsSince = null;
    $('news-sub').textContent = since ? `Updated from ${since} to ${VERSION}` : `You are on ${VERSION}`;
    let fresh = !!since;
    $('news-list').innerHTML = CHANGELOG.map((c) => {
      if (c.v === since) fresh = false;
      return `<div class="news-entry${fresh ? ' fresh' : ''}"><div class="news-head"><b>${esc(c.v)}</b> · ${esc(c.title)} <span class="news-date">${esc(c.date)}</span></div><ul>${c.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>`;
    }).join('');
  }

  show(id, on = true) { $(id).classList.toggle('hidden', !on); }
  screen(name) {
    for (const s of ['title', 'pause', 'dawn', 'end', 'ledger', 'coop', 'news', 'codex', 'frdone']) this.show(s, s === name);
    if (name === 'title') { this.renderTitleMeta(); this.maybeShowNews(); }
    if (name === 'news') this.renderNews();
    if (name === 'pause') { renderFieldGuide(this.G); this.setMapRotate(this.mapRotate); this.setMapSize(this.mapLarge); }
    if (name === 'title' || name === 'pause' || name === 'end' || name === 'frdone') refreshFeedbackLinks(this.G);
    if (name === 'dawn' || name === 'end') { $('toasts').innerHTML = ''; this.clearHints(); }
    // no HUD under any overlay screen (it showed through the dawn/pause scrims)
    this.show('hud', !name);
    for (const id of ['lowoil', 'surgewarn']) $(id).classList.toggle('hidden', !!name && name !== 'pause');
    $('touch').classList.toggle('active', !name);
  }

  // one hint at a time; key = shown once per player (first-run hints).
  // valid(): optional check run again when the hint reaches the front of the queue; stale hints are dropped.
  hint(text, key, force = false, valid = null) {
    if (!text || this.G.fr) return;   // the First Round tutorial speaks alone (its caption is G.ui.sticky)
    const touchText = this.G.input.isTouch && key && DATA.hints[key + 'Touch'];
    if (touchText) text = touchText;
    if (key && this.hintShown.has(key) && !force) return;
    if (key) { this.hintShown.add(key); this.persist(); }
    if (this.hintCur === text || this.hintQ.some((q) => q.text === text)) return;
    const item = { text, valid, t: this.G.time || 0, dur: 4.2 };
    if (force) { this.hintQ.unshift(item); if (this.hintCur) this.hintT = Math.min(this.hintT, 0.6); }
    else this.hintQ.push(item);
  }
  // a once-per-player explanation that jumps the queue and stays up a little longer (tier captions, oil, heat)
  caption(text, key) {
    if (!text || this.G.fr || (key && this.hintShown.has(key))) return;
    if (key) { this.hintShown.add(key); this.persist(); }
    // after any other captions already waiting, ahead of ordinary hints
    const i = this.hintQ.findIndex((q) => !q.cap);
    this.hintQ.splice(i < 0 ? this.hintQ.length : i, 0, { text, valid: null, t: this.G.time || 0, dur: 6, cap: true });
    if (this.hintCur) this.hintT = Math.min(this.hintT, 0.3);
  }
  // H cycles: 0 normal (chip + strip), 1 + test HUD, 2 clean (no chip, strip or test HUD)
  cycleHud() {
    this.hudMode = (this.hudMode + 1) % 3;
    this.debug = this.hudMode === 1;
    this.show('debug', this.debug);
  }
  toast(text, cls = '') {
    const d = document.createElement('div'); d.className = 'toast ' + cls; d.textContent = text;
    $('toasts').appendChild(d); setTimeout(() => d.remove(), 3300);
    while ($('toasts').children.length > 3) $('toasts').firstChild.remove();
  }
  hurt(a) { this.hurtA = Math.min(1, this.hurtA + 0.35 + a * 0.5); }
  flash(a) { this.flashA = Math.min(0.6, this.flashA + a); }
  pulseOil() { this.flash(0.15); }
  banner(title, sub, hold = 4) { $('night-title').textContent = title; $('night-sub').textContent = sub; $('banner').style.opacity = 1; this.bannerT = hold; }
  // a story line under the night banner (DATA.story, docs/LORE.md). Its own slot: it never queues with or hides a hint.
  story(id) {
    const S = DATA.story, text = S.lines[id], key = 'story:' + id;
    if (!text) return;
    if (S.once.includes(id)) { if (this.hintShown.has(key)) return; this.hintShown.add(key); this.persist(); }
    $('story').textContent = text; $('story').style.opacity = 1; this.storyT = S.hold;
  }
  fade(on) { $('fade').style.opacity = on ? 1 : 0; }

  update(dt) {
    const G = this.G, P = G.player;
    // hints
    this.hintT -= dt;
    const h = $('hint');
    if (this.hintT <= 0) {
      // drop hints that went stale while waiting (out of context, or queued > 10 s ago)
      while (this.hintQ.length && ((this.hintQ[0].valid && !this.hintQ[0].valid()) || (G.time || 0) - this.hintQ[0].t > (this.hintQ[0].cap ? 40 : 10))) this.hintQ.shift();
      // while a lesson is up (night 1), captions take turns with it: the lesson always gets at least 4 s between them
      const wait = this.sticky && this.hintQ.length && this.hintQ[0].cap && (G.time || 0) < (this.capFree || 0);
      if (this.hintQ.length && !wait) { const it = this.hintQ.shift(); this.hintCur = it.text; h.textContent = it.text; h.classList.toggle('cap', !!it.cap); h.classList.remove('sticky'); h.style.opacity = 1; this.hintT = it.dur || 4.2;
        if (it.cap) { if (this.sticky) this.hintT = 4.5; this.capFree = (G.time || 0) + this.hintT + 4; } }
      else if (this.sticky && ['walk', 'stand'].includes(G.phase) && P.alive) {
        // the night 1 lesson: stays up (and repeats) until it is done
        if (this.hintCur !== this.sticky) { this.hintCur = this.sticky; h.textContent = this.sticky; h.classList.remove('cap'); h.classList.add('sticky'); }
        h.style.opacity = 1; this.hintT = 0.25;
      } else if (this.hintCur) { this.hintCur = null; h.style.opacity = 0; }
    }
    if (this.bannerT !== undefined) { this.bannerT -= dt; if (this.bannerT < 0) $('banner').style.opacity = G.phase === 'stand' || G.phase === 'boss' ? 1 : 0.0; }

    if (this.storyT > 0) { this.storyT -= dt; if (this.storyT <= 0) $('story').style.opacity = 0; }

    this.hurtA = Math.max(0, this.hurtA - dt * 1.6);
    this.flashA = Math.max(0, this.flashA - dt * 3);
    $('vignette').style.opacity = this.hurtA;
    $('flash').style.opacity = this.flashA;
    // low oil: the screen edges close in from 35 oil; v8.13 below the heartbeat threshold they darken further and beat with
    // the heartbeat, and under 10 oil the edge turns a deep ember red (the centre always stays clear: no full-screen flash)
    const oilF = P.oil / DATA.player.maxOil, LP = lowOilPulse(G);
    const pre = G.world && P.alive ? Math.max(0, (0.35 - oilF) / 0.35) * 0.55 : 0;
    const lo = LP.k >= 0 ? 0.5 + 0.3 * LP.k + LP.pulse * (0.12 + 0.18 * LP.k) : 0;
    $('lowoil').style.opacity = Math.min(1, Math.max(pre, lo)).toFixed(3);
    $('lowoil').classList.toggle('crit', LP.crit > 0);
    $('lowoil').style.setProperty('--crit', (LP.crit > 0 ? 0.45 + 0.55 * LP.crit : 0).toFixed(3));
    // surge: teal smog creeps in at the screen edges as it closes in
    const si = G.world && P.alive && ['walk', 'stand'].includes(G.phase) ? (G.surge.intensity || 0) : 0;
    $('surgewarn').style.opacity = si > 0.05 ? Math.min(1, si * 1.1) * (0.8 + 0.2 * Math.sin(G.time * 3)) : 0;

    if (!G.world) return;
    // heat arc around the crosshair
    const heat = P.lock > 0 ? 1 : P.heat;
    const circ = 2 * Math.PI * 17;
    const arc = $('heatarc');
    arc.setAttribute('stroke-dasharray', `${(heat * circ).toFixed(1)} 200`);
    arc.setAttribute('stroke', P.lock > 0 ? (Math.sin(G.time * 20) > 0 ? '#ff6a3a' : '#7a2a10') : heat > 0.75 ? '#ff9a4a' : '#ffcf7a');
    arc.setAttribute('opacity', heat > 0.02 ? 0.9 : 0);

    // interact ring
    const I = P.interact;
    if (I.target && ['walk', 'stand', 'boss'].includes(G.phase)) {
      this.show('interact', true);
      $('intring').setAttribute('stroke-dasharray', `${(I.progress * 2 * Math.PI * 44).toFixed(1)} 300`);
      $('intlbl').textContent = I.target.label;
      $('interact').classList.toggle('denied', I.target.afford === false);
      $('intkey').textContent = G.input.isTouch ? 'USE' : 'E';
    } else this.show('interact', false);

    // light chip (bottom-left): two answers only. Is my oil refilling or draining? Am I in a burst zone (Blazing)?
    const playing = ['walk', 'stand', 'boss', 'bossIntro'].includes(G.phase) && P.alive;
    const ci = playing && G.feet !== undefined ? chipInfo(G, G.feet) : null;
    if (ci) {
      const k = ci.cls + ci.word + ci.line + ci.burst;
      if (k !== this.chipKey) {
        this.chipKey = k; $('chip').className = 'chip-' + ci.cls; $('chiparrow').textContent = ci.arrow; $('chipword').textContent = ci.word; $('chipline').textContent = ci.line;
        $('burst').classList.toggle('hidden', !ci.burst);
      }
    }
    this.show('chip', !!ci && this.hudMode !== 2);
    if (!ci || this.hudMode === 2) $('burst').classList.add('hidden');
    this.oilSpentT = Math.max(0, this.oilSpentT - dt);
    $('oilspent').style.opacity = this.oilSpentT > 0 ? Math.min(1, this.oilSpentT * 2) : 0;
    // controls strip: every verb, night 1 only (the pause screen always has them)
    const showStrip = playing && G.night === 0 && this.hudMode !== 2 && !G.input.isTouch;
    this.show('ctlstrip', showStrip);
    if (showStrip) {
      const multi = G.unlockedLamps.length > 1;
      const k = `${P.lamps}|${multi}|${P.lampType}`;
      if (k !== this.stripKey) {
        this.stripKey = k;
        $('ctlstrip').innerHTML = `<span><b>WASD</b> move</span><span><b>Mouse</b> look</span><span><b>LMB</b> beam</span>` +
          `<span><b>RMB</b> plant lamp (${P.lamps})</span><span><b>Q / F</b> abilities</span><span><b>Space</b> jump</span><span><b>Hold E</b> use</span>` +
          (multi ? `<span><b>R</b> switch lamp</span>` : '') + `<span><b>Esc</b> guide</span>`;
      }
    }
    // lamps
    const multiT = G.unlockedLamps.length > 1;
    $('btn-cycle').style.display = multiT ? '' : 'none';
    if (multiT) {
      const short = DATA.lamps.types[P.lampType].name.replace(/ (lamp|post)$/i, '').toUpperCase();
      if ($('btn-cycle').dataset.t !== short) { $('btn-cycle').dataset.t = short; $('btn-cycle').innerHTML = `TYPE<small>${short}</small>`; }
    }
    const lampTxt = `LAMP<small>${P.lamps}</small>`;
    if ($('btn-lamp').innerHTML !== lampTxt) $('btn-lamp').innerHTML = lampTxt;
    const max = Math.max(G.stats0.maxLamps, P.lamps);
    let row = '';
    for (let i = 0; i < max; i++) row += i < P.lamps ? '\u25C6' : '\u25C7';
    $('lamprow').textContent = row;
    const tName = DATA.lamps.types[P.lampType].name;
    $('lamplbl').textContent = G.unlockedLamps.length > 1 ? `${tName}  (${G.input.isTouch ? 'TYPE' : 'R'} to switch)` : (G.input.isTouch ? 'Lamps' : 'Lamps  \u00B7  RMB');

    // houses + reclaimed
    const W = G.world;
    const hk = `${G.nightStats.saved}|${W.houses.length}|${G.nightStats.lost}|${Math.round(G.chain.reclaimed * 100)}`;
    if (hk !== this.housesKey) {
      this.housesKey = hk;
      $('houses').innerHTML = `<b class="caps">District reclaimed ${Math.round(G.chain.reclaimed * 100)}%</b><small class="caps">Houses saved ${G.nightStats.saved} / ${W.houses.length}${G.nightStats.lost ? ` \u00B7 ${G.nightStats.lost} lost` : ''}</small>`;
    }

    // stand / boss bars
    const b = W.beacon;
    this.show('standbar', G.phase === 'stand');
    if (G.phase === 'stand') {
      document.querySelector('#standbar .fill').style.width = (b.progress * 100).toFixed(1) + '%';
      $('standbar').classList.toggle('out', !G.inStandRing || !G.beaconLinked);
      const lostN = G.nightStats.lost * DATA.houses.lostExtraEnemies;
      const lbl = !G.beaconLinked ? 'The beacon is cut off: link your chain to it!' : G.inStandRing ? (W.isHarbour ? 'Lighting the lighthouse' : 'Lighting the beacon') : 'Get back inside the ring!';
      const key = lbl + lostN;
      if (this.standKey !== key) {
        this.standKey = key;
        $('standlbl').innerHTML = lbl + (lostN ? `<small>The lost come back as Murk: +${lostN}</small>` : '');
      }
    }
    const boss = G.enemies.find((e) => e.type === 'lampEater' && !e.dead);
    this.show('bossbar', !!boss);
    if (boss) document.querySelector('#bossbar .fill').style.width = (boss.hp / boss.maxHp * 100).toFixed(1) + '%';

    // district map (throttled)
    this.mapT -= dt;
    if (this.mapT <= 0) { this.mapT = this.mapRotate ? 0.05 : 0.12; drawMap(G, $('minimap'), false); }
    $('minimap').classList.toggle('big', this.mapBig);
    $('hud').classList.toggle('mapbig', this.mapBig);   // v8.9: the houses line and team bars move down with it (style.css --mm)

    // surge marker at the screen edge, pointing at where it comes from
    const mk = ['walk', 'stand'].includes(G.phase) && P.alive ? G.surge.marker() : null;
    const sm = $('surgemark');
    if (mk) {
      const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
      const dx = mk.x - P.x, dz = mk.z - P.z, fwd = dx * fx + dz * fz, side = dx * rx + dz * rz;
      const ang = Math.atan2(side, fwd);
      const w = innerWidth, h = innerHeight, ex = w / 2 - 70, ey = h / 2 - 90;
      const k = Math.min(ex / Math.max(1e-3, Math.abs(Math.sin(ang))), ey / Math.max(1e-3, Math.abs(Math.cos(ang))));
      sm.style.transform = `translate(${(w / 2 + Math.sin(ang) * k).toFixed(0)}px, ${(h / 2 - Math.cos(ang) * k).toFixed(0)}px)`;
      sm.querySelector('.arr').style.transform = `rotate(${ang.toFixed(3)}rad)`;
      const txt = mk.warn ? `SURGE in ${Math.ceil(mk.t)}` : `SURGE ${Math.round(Math.hypot(dx, dz))} m`;
      if (sm.dataset.t !== txt) { sm.dataset.t = txt; sm.querySelector('.lbl').textContent = txt; }
      sm.classList.remove('hidden'); sm.classList.toggle('warn', mk.warn);
    } else sm.classList.add('hidden');

    // debug HUD (H)
    if (this.debug) {
      const lv = G.lightLevelAtPlayer;
      $('debug').textContent =
        `fps ${G.fps.toFixed(0)}  seed ${G.seed}  night ${G.night + 1}  ${G.phase}\n` +
        `oil ${P.oil.toFixed(1)} / ${G.stats0.maxOil}  ring ${P.glowR.toFixed(2)} m\n` +
        `heat ${(P.heat * 100).toFixed(0)}%${P.lock > 0 ? ' LOCKED' : ''}  lamps ${P.lamps}\n` +
        `light here ${LEVEL_NAMES[lv]}  world ${LEVEL_NAMES[P.worldLevel || 0]}\n` +
        `pos ${P.x.toFixed(1)}, ${P.z.toFixed(1)}  oil ${(P.oilRate || 0) >= 0 ? '+' : ''}${(P.oilRate || 0).toFixed(1)}/s  ${P.inMurk ? 'MURK' : 'connected'}\n` +
        `chain ${G.chain.connectedCount} connected, ${G.chain.cutCount} cut  reclaimed ${(G.chain.reclaimed * 100).toFixed(0)}%  hearth x${G.chain.hearthScale.toFixed(2)}\n` +
        `surge ${G.surge.cur ? G.surge.cur.phase + ' ' + G.surge.cur.foes.filter((e) => !e.dead).length + ' left' : 'next in ' + G.surge.nextT.toFixed(0) + ' s'}  #${G.surge.count}\n` +
        `enemies ${G.enemies.filter((e) => !e.dead).length}  lights ${G.lights.length}\n` +
        `cards ${G.cards.length}${G.god ? '  GOD' : ''}`;
    }
  }

  showDawn(G, choices, onPick) {
    const ns = G.nightStats;
    $('dawn-sub').textContent = `${DATA.nights[G.night].title}  \u00B7  ${Math.round((ns.reclaimed || 0) * 100)}% reclaimed  \u00B7  ${ns.saved} saved, ${ns.lost} lost`;
    const D = DATA.dawn, share = ns.houses ? ns.saved / ns.houses : 0;
    $('dawn-text').textContent = ns.houses && ns.saved >= ns.houses
      ? 'Every window in the district burns. The grateful offer their best.'
      : share >= D.thirdChoiceAtSavedShare
        ? 'The windows you saved burn through the morning. The grateful offer more.'
        : 'Too many windows stayed dark. Little is offered.';
    const pct = (x) => Math.round(x * 100);
    $('dawn-why').textContent = draftWhy(G, choices.length);
    $('dawn-foot').textContent = `Pick one. Houses saved decide the offer: ${D.choices} cards, ${D.choices + 1} at ${pct(D.thirdChoiceAtSavedShare)}% saved, ${D.choices + 2} at ${pct(D.fourthChoiceAtSavedShare)}%, a rare card when all are saved.`;
    const box = $('cards'); box.innerHTML = '';
    choices.forEach((c, i) => {
      const d = document.createElement('div');
      d.className = 'card' + (c.rare ? ' rare' : '');
      d.innerHTML = cardHTML(G, c, G.local || G.player);
      d.dataset.card = c.id;
      d.addEventListener('click', () => onPick(c));
      box.appendChild(d);
      void i;
    });
    this.screen('dawn');
  }

  showEnd(G, won) {
    const S = G.stats;
    const R = Meta.finishRun(G, won);
    $('end-title').textContent = won ? 'DAWN OVER THE HARBOUR' : 'SNUFFED OUT';
    $('end-sub').textContent = won ? 'The Lamp-Eater is ash. The harbour light burns.' : `The Murk took you on ${DATA.nights[G.night].name}.`;
    // the households, by name: short and warm
    // a family name can turn up on more than one night: name each once, and keep long lists short
    const names = (arr) => {
      const u = [...new Set(arr)].map((n) => `<b class="fam">${esc(n)}</b>`);
      return u.length > 7 ? [...u.slice(0, 6), `${u.length - 6} more`] : u;
    };
    const list = (arr) => (arr.length < 2 ? arr.join('') : arr.slice(0, -1).join(', ') + ' and ' + arr[arr.length - 1]);
    const fam = [`<span class="story">${esc(DATA.story.lines[won ? 'won' : 'lost'])}</span>`];
    if (R.saved.length) fam.push(`The ${list(names(R.saved))} household${R.saved.length > 1 ? 's are' : ' is'} safe.`);
    else fam.push('No window was relit this time. The street will wait for you.');
    if (R.lost.length) fam.push(`<span class="lost">The Murk took the ${list(names(R.lost))} household${R.lost.length > 1 ? 's' : ''}.</span>`);
    else if (won && R.saved.length) fam.push('Not one window went dark.');
    $('end-families').innerHTML = fam.map((t) => `<p>${t}</p>`).join('');
    // what the Ledger gained
    const news = [];
    for (const m of R.newMilestones) news.push(`<div class="mile new">\u2735 <b>${esc(m.name)}</b> \u00B7 ${m.at} households home: ${esc(m.text)}</div>`);
    if (R.pactsJustUnlocked) news.push('<div class="mile new">\u2737 <b>Murk Pacts unlocked</b> \u00B7 choose harder streets on the title screen.</div>');
    if (R.recorded && R.best && Meta.ledger().runs > 1) news.push('<div class="mile">Your best run yet.</div>');
    if (R.recorded) news.push(`<div class="mile dim">The Ledger holds ${Meta.ledger().total} household${Meta.ledger().total === 1 ? '' : 's'}${Meta.storageOk ? '' : ' (this tab only: the browser is not letting the game save)'}.</div>`);
    $('end-news').innerHTML = news.join('');
    if ((R.newMilestones.length || R.pactsJustUnlocked) && G.audio && G.audio.ledger) { try { G.audio.ledger(); } catch (e) { /* audio optional */ } }
    const mins = Math.floor(S.time / 60), secs = Math.floor(S.time % 60);
    const lvl = (G.meta && G.meta.level) || 0;
    const rows = [
      ['Nights survived', `${won ? 3 : G.night} / 3`], ['Houses saved', S.saved], ['Houses lost', S.lost],
      ['Best reclaimed', `${Math.round((S.reclaimedMax || 0) * 100)}%`], ['Surges', S.surges || 0],
      ['Street lamps relit', S.lampsRelit], ['Murk burned', S.kills], ['Blazing bursts', S.bursts],
      ['Time', `${mins}:${String(secs).padStart(2, '0')}`], ['Pact level', lvl ? `${lvl}` : 'None'],
    ];
    { const S = G.stats; rows.push(['Low on oil', `${S.playerT ? Math.round(100 * (S.lowOilT || 0) / S.playerT) : 0}% of the run`], ['Station refills', `${S.stationRefills || 0} · ${Math.round(S.stationOil || 0)} oil`]);
      if (G.coop) rows.push(['Guttered / revived', `${S.downs || 0} / ${S.revives || 0}`]); }
    $('end-stats').innerHTML = rows.map(([a, b]) => `<span>${a}</span><span>${b}</span>`).join('');
    const ec = $('end-cards');
    if (ec) ec.innerHTML = G.players && G.players.length ? `<div class="to-h caps">${G.coop ? 'The team\u2019s cards' : 'Your cards'}</div>${teamHTML(G, G.coop ? G.players : [G.player])}` : '';
    $('end-seed').textContent = G.daily ? `Today's street \u00B7 ${Meta.dailyLabel()} \u00B7 seed ${G.seed}` : `Seed ${G.seed}`;
    $('copy-note').textContent = '';
    this.screen('end');
  }

  // ---------------------------------------------------------------- Ledger, pacts, Today's street
  initMeta() {
    const G = this.G;
    $('daily-seed').textContent = Meta.dailySeed();
    $('daily').addEventListener('click', () => { $('seed').value = Meta.dailySeed(); $('start').click(); });
    $('open-ledger').addEventListener('click', () => { this.renderLedger(); this.screen('ledger'); });
    $('close-ledger').addEventListener('click', () => this.screen('title'));
    $('open-news').addEventListener('click', () => this.screen('news'));
    const openCodex = (from) => { this.codexFrom = from; const P = this.G.world && (this.G.local || this.G.player); this.codexCls = (from === 'pause' && P && P.cls) || this.G.cls || 'lamplighter'; renderCodex(this.G, this.codexCls); this.screen('codex'); $('codex-list').scrollTop = 0; };
    $('open-codex').addEventListener('click', () => openCodex('title'));
    $('open-codex2').addEventListener('click', () => openCodex('pause'));
    $('close-codex').addEventListener('click', () => this.screen(this.codexFrom || 'title'));
    $('codex-tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; this.codexCls = b.dataset.cls; renderCodex(this.G, this.codexCls); });
    $('close-news').addEventListener('click', () => this.screen('title'));
    $('forget-ledger').addEventListener('click', (e) => {
      const b = e.currentTarget;
      if (b.dataset.armed) { Meta.forget(); delete b.dataset.armed; b.textContent = 'Forget the ledger'; this.renderLedger(); }
      else { b.dataset.armed = '1'; b.textContent = 'Click again to forget'; setTimeout(() => { delete b.dataset.armed; b.textContent = 'Forget the ledger'; }, 3000); }
    });
    $('to-title').addEventListener('click', () => { location.reload(); });
    $('copy-seed').addEventListener('click', () => {
      const txt = String(G.seed), note = $('copy-note');
      const fail = () => { note.textContent = `Copy was blocked. The seed is ${txt}.`; };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(() => { note.textContent = 'Copied.'; }, fail);
        else fail();
      } catch (e) { fail(); }
    });
    // coming back to the tab: let the audio context resume (safe no-op before the first click)
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && G.audio && G.audio.ctx) { try { G.audio.init(); } catch (e) { /* ignore */ } }
    });
    this.renderTitleMeta();
  }

  renderTitleMeta() {
    const L = Meta.ledger();
    $('ledger-count').textContent = L.total ? `(${L.total})` : '';
    const open = Meta.pactsUnlocked();
    this.show('pacts', open); this.show('pacts-locked', !open);
    if (!open) return;
    const box = $('pact-list'); box.innerHTML = '';
    for (const p of DATA.pacts) {
      const on = L.pacts.includes(p.id);
      const b = document.createElement('button');
      b.className = 'pact' + (on ? ' on' : '');
      b.dataset.pact = p.id;
      b.innerHTML = `<span class="pips">${'\u25C6'.repeat(p.level)}</span><span class="pn"></span><span class="pt"></span>`;
      b.querySelector('.pn').textContent = p.name; b.querySelector('.pt').textContent = p.text;
      b.addEventListener('click', () => { Meta.togglePact(p.id, !L.pacts.includes(p.id)); this.renderTitleMeta(); });
      box.appendChild(b);
    }
    const lvl = Meta.pactLevel();
    $('pact-level').textContent = lvl ? `\u00B7 level ${lvl}` : '\u00B7 off';
  }

  renderLedger() {
    const L = Meta.ledger(), M = DATA.meta.milestones;
    const fams = Object.entries(L.families).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    let street = fams.map(([n, c]) => `<div class="lhouse lit"><div class="roof"></div><div class="body"><i></i></div><div class="fn">${esc(n)}</div><div class="fc">\u00D7${c}</div></div>`).join('');
    for (let i = fams.length; i < 6; i++) street += '<div class="lhouse"><div class="roof"></div><div class="body"><i></i></div><div class="fn">\u00A0</div><div class="fc">\u00A0</div></div>';
    $('ledger-street').innerHTML = street;
    const b = L.best;
    const bestTxt = b ? `${b.won ? 'Lit the harbour' : `${b.nights} night${b.nights === 1 ? '' : 's'} survived`}, ${b.saved} saved${b.level ? `, pact ${b.level}` : ''}` : 'none yet';
    $('ledger-summary').innerHTML = fams.length
      ? `<b>${L.total}</b> household${L.total === 1 ? '' : 's'} saved \u00B7 <b>${fams.length}</b> famil${fams.length === 1 ? 'y' : 'ies'} \u00B7 ${L.runs} run${L.runs === 1 ? '' : 's'}, ${L.wins} won \u00B7 best: ${bestTxt}`
      : 'No households yet. Every one you save is written here, and the saved come home to help.';
    const next = M.find((m) => L.total < m.at);
    const prev = [...M].reverse().find((m) => L.total >= m.at);
    const from = prev ? prev.at : 0;
    let h = next ? `<div class="prog"><div class="fill" style="width:${(((L.total - from) / (next.at - from)) * 100).toFixed(1)}%"></div></div><div class="small">${next.at - L.total} more to <b>${esc(next.name)}</b></div>` : '<div class="small">Every perk earned. The city has come home.</div>';
    h += M.map((m) => `<div class="mile ${L.total >= m.at ? 'got' : ''}"><span class="at">${L.total >= m.at ? '\u2735' : '\u25C7'} ${m.at}</span><b>${esc(m.name)}</b><span>${esc(m.text)}</span></div>`).join('');
    $('ledger-miles').innerHTML = h;
    $('ledger-note').textContent = Meta.storageOk
      ? 'The Ledger lives in this browser only. Clearing site data, or another device, starts a fresh one.'
      : 'This browser is not letting the game save, so the Ledger only lasts until this tab closes.';
  }
}

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------------------------------------------------------- the district map
// Whole district. Default north-up (beacon side = +z at the top). With "Map turns with you" on, the corner map turns
// so your facing is up and centres on you (the pause map stays north-up). Streets you have reclaimed turn amber,
// blocks teal -> amber. Links: LOOPED solid bright gold, BRIDGES thin flickering amber, cut-off teal. Roots: the Hearth
// and anchored houses (warm discs). Houses once found (v8.8 fog of war; diamond dark / filled saved / cross lost), lit lamps, dropped lamp charges (+),
// you (arrow), and the surge (teal wedge + line to its target, the target ringed during the warning).
// Text glyphs are always drawn upright (positions go through the same transform, the glyph itself is not rotated).
const mapCache = new WeakMap();
const blockMapCache = new WeakMap();   // v8.15: per-district block image for the minimap
function drawMap(G, cv, big) {
  const W = G.world; if (!W || !cv || !W.nav) return;
  const c = cv.getContext('2d'), S = cv.width, E = W.E, k = S / E;
  // North-up base: facing +z your right hand is -x, so x runs right-to-left (screen right = your right when facing the beacon).
  const X = (x) => S - x * k, Y = (z) => S - z * k;
  const P = G.player, rot = !big && G.ui.mapRotate;
  // transform: screen = C + R(th) * (base - you)  (identity when north-up)
  let ca = 1, sa = 0, e = 0, f = 0;
  if (rot) {
    const th = -Math.PI / 2 - Math.atan2(Math.cos(P.yaw), Math.sin(P.yaw));
    ca = Math.cos(th); sa = Math.sin(th);
    const px = X(P.x), py = Y(P.z);
    e = S / 2 - (ca * px - sa * py); f = S / 2 - (sa * px + ca * py);
  }
  const proj = (x, z) => { const bx = X(x), by = Y(z); return [ca * bx - sa * by + e, sa * bx + ca * by + f]; };
  const world = () => c.setTransform(ca, sa, -sa, ca, e, f), screen = () => c.setTransform(1, 0, 0, 1, 0, 0);
  const nav = W.nav, n = nav.n;
  // ground cells (offscreen n x n image)
  let m = mapCache.get(W);
  if (!m) { const off = document.createElement('canvas'); off.width = off.height = n; m = { off, img: off.getContext('2d').createImageData(n, n) }; mapCache.set(W, m); }
  const d = m.img.data, R = G.chain.reclaimedCells;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const cell = j * n + i, o = ((n - 1 - j) * n + (n - 1 - i)) * 4;
    if (nav.walk[cell]) {
      if (R && R[cell]) { d[o] = 150; d[o + 1] = 98; d[o + 2] = 38; } else { d[o] = 22; d[o + 1] = 52; d[o + 2] = 52; }
      d[o + 3] = 255;
    } else d[o + 3] = 0;
  }
  m.off.getContext('2d').putImageData(m.img, 0, 0);
  screen();
  c.clearRect(0, 0, S, S);
  c.fillStyle = 'rgba(4,12,14,0.86)'; c.fillRect(0, 0, S, S);
  world();
  for (const w of W.water) { c.fillStyle = '#071a22'; c.fillRect(X(w.x1), Y(w.z1), (w.x1 - w.x0) * k, (w.z1 - w.z0) * k); }
  c.imageSmoothingEnabled = false;
  c.drawImage(m.off, 0, 0, S, S);
  // blocks: teal -> amber by how much of the ground around them is reclaimed
  const fr = G.chain.blockFrac || [];
  if (W.blockMap) {
    // v8.15 street districts: blocks are drawn cell by cell (teal -> amber), the squares as shapes
    let bm = blockMapCache.get(W);
    if (!bm) { const off = document.createElement('canvas'); off.width = off.height = n; bm = { off, img: off.getContext('2d').createImageData(n, n), key: '' }; blockMapCache.set(W, bm); }
    const key = fr.map((v) => Math.round(v * 40)).join(',');
    if (bm.key !== key) {
      bm.key = key;
      const bd = bm.img.data;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const id = W.blockMap[j * n + i], o = ((n - 1 - j) * n + (n - 1 - i)) * 4;
        if (id < 0) { bd[o + 3] = 0; continue; }
        const fb = Math.min(1, (fr[id] || 0) * 1.4);
        bd[o] = Math.round(30 + (192 - 30) * fb); bd[o + 1] = Math.round(64 + (127 - 64) * fb); bd[o + 2] = Math.round(62 + (44 - 62) * fb); bd[o + 3] = 255;
      }
      bm.off.getContext('2d').putImageData(bm.img, 0, 0);
    }
    c.drawImage(bm.off, 0, 0, S, S);
    for (const q of W.squares) {
      if (q.kind !== 'hearth' && q.kind !== 'beacon' && q.kind !== 'market') continue;
      c.fillStyle = q.kind === 'hearth' ? 'rgba(192,127,44,0.55)' : 'rgba(150,190,200,0.18)';
      c.beginPath();
      for (const [a, b2] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) {
        const x = q.x + q.ax * a * q.hw - q.az * b2 * q.hd, z = q.z + q.az * a * q.hw + q.ax * b2 * q.hd;
        c.lineTo(X(x), Y(z));
      }
      c.closePath(); c.fill();
    }
  } else for (const b of W.blocks) {
    const fb = Math.min(1, (fr[b.id] || 0) * 1.4), pad = 0.8 * k;
    const r = Math.round(30 + (192 - 30) * fb), g = Math.round(64 + (127 - 64) * fb), bl = Math.round(62 + (44 - 62) * fb);
    c.fillStyle = b.kind === 'hearth' ? '#c07f2c' : `rgb(${r},${g},${bl})`;
    if (b.kind === 'plaza' || b.kind === 'beacon') c.globalAlpha = 0.45;
    c.fillRect(X(b.x1) + pad, Y(b.z1) + pad, (b.x1 - b.x0) * k - 2 * pad, (b.z1 - b.z0) * k - 2 * pad);
    c.globalAlpha = 1;
  }
  // links: looped = solid bright gold (thick), bridge = thin flickering amber dashes, cut-off = teal
  const t = G.time, lw = big ? 1.4 : 1;
  for (const [a, b, ok, br, eid] of G.chain.links) {
    if (ok && !br) { c.strokeStyle = 'rgba(255,222,140,1)'; c.lineWidth = 3 * lw; c.setLineDash([]); }
    else if (ok) { const fk = 0.5 + 0.35 * Math.sin(t * 11 + eid * 1.7); c.strokeStyle = `rgba(255,150,50,${fk.toFixed(2)})`; c.lineWidth = 1.2 * lw; c.setLineDash([3, 2]); }
    else { c.strokeStyle = 'rgba(95,211,196,0.9)'; c.lineWidth = 1.5 * lw; c.setLineDash([]); }
    c.beginPath(); c.moveTo(X(a.x), Y(a.z)); c.lineTo(X(b.x), Y(b.z)); c.stroke();
  }
  c.setLineDash([]);
  // lamps: lit (amber / teal if cut off; bright while the relink wave passes), dead (faint)
  const dot = big ? 2.4 : 1.8;
  for (const l of W.streetLamps) {
    const hot = l.lit && l.flareAt !== undefined && t - l.flareAt >= 0 && t - l.flareAt < 0.6;
    c.fillStyle = hot ? '#ffffff' : l.lit ? (l.dimOnly ? '#b9d8e6' : l.connected ? '#ffd98a' : '#5fd3c4') : l.ember ? 'rgba(230,90,40,0.85)' : 'rgba(255,240,200,0.28)';
    const ds = hot ? dot * 2.2 : dot;
    c.fillRect(X(l.x) - ds / 2, Y(l.z) - ds / 2, ds, ds);
  }
  for (const l of G.lamps) {
    c.fillStyle = l.connected ? '#fff0c8' : '#5fd3c4'; c.beginPath(); c.arc(X(l.x), Y(l.z), dot * 1.1, 0, Math.PI * 2); c.fill();
    if (G.coop) { c.strokeStyle = DATA.coop.colors[(l.owner || 0) % 4]; c.lineWidth = 1.5; c.stroke(); } // co-op: ringed in the planter's colour
  }
  // surge target: a pulsing teal ring on the light it will hit (and its links), strongest during the warning
  const mk = G.surge && G.surge.marker();
  if (mk && mk.targetAlive && mk.targetKind !== 'hearth') {
    const pulse = 0.5 + 0.5 * Math.sin(t * (mk.warn ? 9 : 5)), al = mk.warn ? 0.6 + 0.4 * pulse : 0.4;
    c.strokeStyle = `rgba(95,240,225,${al.toFixed(2)})`; c.lineWidth = (big ? 3 : 2.2);
    c.beginPath(); c.arc(X(mk.tx), Y(mk.tz), (big ? 7 : 5) + 4 * pulse, 0, Math.PI * 2); c.stroke();
  }
  // roots: the Hearth and anchored houses (warm discs with a dark rim)
  const H = W.hearth;
  c.fillStyle = '#ffe6a6'; c.beginPath(); c.arc(X(H.x), Y(H.z), big ? 6 : 4.5, 0, Math.PI * 2); c.fill();
  c.strokeStyle = '#7a3d0c'; c.lineWidth = 1.5; c.stroke();
  for (const h of W.houses) {
    if (!h.anchor || h.state !== 'saved') continue;
    c.fillStyle = 'rgba(255,190,90,0.35)'; c.beginPath(); c.arc(X(h.x), Y(h.z), (big ? 9 : 7) + Math.sin(t * 3 + h.id), 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#ffcf7a'; c.lineWidth = 1.5; c.stroke();
  }
  // the surge wedge + its line to the target
  if (mk) {
    const pulse = 0.5 + 0.5 * Math.sin(t * 8);
    c.strokeStyle = `rgba(95,211,196,${0.5 + 0.5 * pulse})`; c.lineWidth = big ? 3 : 2;
    c.setLineDash([4, 3]); c.beginPath(); c.moveTo(X(mk.x), Y(mk.z)); c.lineTo(X(mk.tx), Y(mk.tz)); c.stroke(); c.setLineDash([]);
    c.fillStyle = `rgba(95,211,196,${0.35 + 0.4 * pulse})`; c.beginPath(); c.arc(X(mk.x), Y(mk.z), (big ? 10 : 7) * (1 + 0.3 * pulse), 0, Math.PI * 2); c.fill();
  }
  // ---- everything from here is drawn in screen space (upright glyphs)
  screen();
  // v8 refill stations: a ring whose bright arc is the reservoir left (teal when dry)
  for (const st of stationList(G)) {
    const [sx, sy] = proj(st.x, st.z), f = Math.max(0, Math.min(1, st.res / st.cap)), rr = (big ? 8 : 6) + (st.kind === 'hearth' ? 2 : 0);
    c.lineWidth = big ? 3 : 2.2;
    c.strokeStyle = 'rgba(20,12,4,0.85)'; c.beginPath(); c.arc(sx, sy, rr, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = st.res < DATA.stations.minToUse ? 'rgba(95,211,196,0.9)' : '#ffb347';
    c.beginPath(); c.arc(sx, sy, rr, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (st.res < DATA.stations.minToUse ? 1 : f)); c.stroke();
  }
  // v8.2 embers (bar): tiny orange dots; flares
  for (const e of G.barEmbers || []) { const [sx, sy] = proj(e.x, e.z); c.fillStyle = '#ffb35c'; c.beginPath(); c.arc(sx, sy, big ? 3 : 2.2, 0, Math.PI * 2); c.fill(); }
  for (const f of G.flares || []) { const [sx, sy] = proj(f.x, f.z); c.fillStyle = '#fff0b0'; c.beginPath(); c.arc(sx, sy, big ? 5 : 4, 0, Math.PI * 2); c.fill(); }
  // v8.5: a light being snuffed blinks red (everyone sees it, no card needed)
  if (G.snuffMarks) for (const [id, m] of G.snuffMarks) {
    if (G.time - m.t > 0.6) { G.snuffMarks.delete(id); continue; }
    const [sx, sy] = proj(m.x, m.z), bl = 0.5 + 0.5 * Math.sin(G.time * 10);
    c.fillStyle = `rgba(255,60,40,${0.18 + 0.2 * bl})`; c.beginPath(); c.arc(sx, sy, (big ? 16 : 18) + 4 * bl, 0, Math.PI * 2); c.fill();
    c.strokeStyle = `rgba(255,70,50,${0.6 + 0.4 * bl})`; c.lineWidth = big ? 3.5 : 4.5;
    c.beginPath(); c.arc(sx, sy, (big ? 11 : 12) + 3 * bl, 0, Math.PI * 2); c.stroke();
    c.fillStyle = 'rgba(255,90,60,1)'; c.beginPath(); c.arc(sx, sy, big ? 3.5 : 4.5, 0, Math.PI * 2); c.fill();
  }
  // Hunter's Eye (TEAM): Snuffers (level 2: and watchers) on everyone's map
  const he = tlv(G, 'hunters_eye');
  if (he) for (const e of G.enemies) {
    if (e.dead || !(e.type === 'snuffer' || (he >= 2 && (e.state === 'watch' || e.state === 'scatter')))) continue;
    const [sx, sy] = proj(e.x, e.z), r = big ? 5 : 4;
    c.fillStyle = e.type === 'snuffer' ? '#7fffe0' : 'rgba(127,255,224,0.6)';
    c.beginPath(); c.moveTo(sx, sy - r); c.lineTo(sx + r, sy); c.lineTo(sx, sy + r); c.lineTo(sx - r, sy); c.closePath(); c.fill();
  }
  // v8.7 the Tinkerer: traps (copper ticks, grey when cold) and the decoy (a copper ring)
  for (const t of G.traps || []) {
    const [sx, sy] = proj(t.x, t.z), r = big ? 3.5 : 2.8;
    c.fillStyle = t.power ? '#d9603b' : '#777'; c.fillRect(sx - r, sy - r, r * 2, r * 2);
  }
  for (const dc of G.decoys || []) {
    const [sx, sy] = proj(dc.x, dc.z);
    c.strokeStyle = '#d9603b'; c.lineWidth = big ? 2.5 : 2; c.beginPath(); c.arc(sx, sy, big ? 7 : 5.5, 0, Math.PI * 2); c.stroke();
    c.fillStyle = '#ffd2a0'; c.beginPath(); c.arc(sx, sy, big ? 2.5 : 2, 0, Math.PI * 2); c.fill();
  }
  // Linesman's Map (TEAM): every cut-off lamp shows its burn-out timer; level 3: each Snuffer's next target is marked
  const lm = tlv(G, 'linesman');
  if (lm) {
    const life = DATA.chain.gutterTime + ((G.stats0 && G.stats0.gutterExtra) || 0);
    c.font = `bold ${big ? 12 : 10}px Georgia`; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const l of [...W.streetLamps, ...G.lamps]) {
      if (!l.lit || l.connected !== false) continue;
      const left = Math.max(0, Math.ceil(life - (l.gutterT || 0))), [sx, sy] = proj(l.x, l.z);
      c.fillStyle = 'rgba(10,8,4,0.8)'; c.beginPath(); c.arc(sx, sy - (big ? 12 : 10), big ? 9 : 7.5, 0, Math.PI * 2); c.fill();
      c.fillStyle = left <= 5 ? '#ff7050' : '#ffcf7a'; c.fillText(String(left), sx, sy - (big ? 12 : 10));
    }
    if (lm >= 3) for (const e of G.enemies) {
      if (e.dead || e.type !== 'snuffer') continue;
      const tg = e.target || e.snuffTgt; if (!tg) continue;
      const [sx, sy] = proj(tg.x, tg.z), r = big ? 9 : 7;
      c.strokeStyle = '#ff7050'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(sx - r, sy - r); c.lineTo(sx + r, sy + r); c.moveTo(sx + r, sy - r); c.lineTo(sx - r, sy + r); c.stroke();
    }
  }
  // dropped lamp charges
  for (const p of G.pickups || []) {
    const [sx, sy] = proj(p.x, p.z);
    c.fillStyle = '#2a1a08'; c.beginPath(); c.arc(sx, sy, big ? 6 : 5, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#ffe6a6'; c.lineWidth = 2; c.beginPath(); c.moveTo(sx - 3, sy); c.lineTo(sx + 3, sy); c.moveTo(sx, sy - 3); c.lineTo(sx, sy + 3); c.stroke();
  }
  // houses
  const fs = big ? 15 : 12;
  c.font = `${fs}px Georgia`; c.textAlign = 'center'; c.textBaseline = 'middle';
  for (const h of W.houses) {
    if (!h.seen && h.state !== 'saved') continue;   // v8.8 fog of war: only houses someone has found (rules/houses.js)
    const [sx, sy] = proj(h.x, h.z);
    c.fillStyle = h.state === 'saved' ? (h.anchor ? '#fff6dc' : '#ffcf7a') : h.state === 'lost' ? '#4f8f86' : '#fff0c8';
    c.fillText(h.state === 'saved' ? '\u25C6' : h.state === 'lost' ? '\u2715' : '\u25C7', sx, sy);
  }
  // beacon (clamped to the edge when the turning map leaves it off-screen)
  const B = W.beacon, edge = (x, z, pad) => {
    let [sx, sy] = proj(x, z);
    if (!rot) return [sx, sy, false];
    const dx = sx - S / 2, dy = sy - S / 2, lim = S / 2 - pad, mx = Math.max(Math.abs(dx), Math.abs(dy));
    if (mx <= lim) return [sx, sy, false];
    return [S / 2 + dx * lim / mx, S / 2 + dy * lim / mx, true];
  };
  const [bx, by, bOff] = edge(B.x, B.z, 12);
  c.font = `${big ? 26 : bOff ? 16 : 20}px Georgia`;
  c.fillStyle = B.lit ? '#fff0c8' : B.connected ? '#ffcf7a' : '#e6a64a';
  c.fillText('\u2737', bx, by);
  if (!B.lit && Math.sin(t * 4) > 0) { c.strokeStyle = 'rgba(255,207,122,0.6)'; c.lineWidth = 1; c.beginPath(); c.arc(bx, by, (big ? 15 : bOff ? 8 : 11), 0, Math.PI * 2); c.stroke(); }
  // north marker on the turning map
  if (rot) {
    const nx = -sa, ny = -ca; // screen direction of +z: R(th) * (0, -1)
    const lim = S / 2 - 9, mx = Math.max(Math.abs(nx), Math.abs(ny)) || 1;
    c.font = `bold ${big ? 14 : 12}px Georgia`; c.fillStyle = '#ffcf7a';
    c.fillText('N', S / 2 + nx * lim / mx, S / 2 + ny * lim / mx);
  }
  // co-op teammates: an arrow in their colour; guttering = a pulsing teal ring with their seconds left
  if (G.players && G.players.length > 1) for (const O of G.players) {
    if (O === P || O.state === 'out') continue;
    const [ox, oy] = proj(O.x, O.z);
    if (O.state === 'down') {
      const pu = 0.5 + 0.5 * Math.sin(t * 6);
      c.strokeStyle = `rgba(95,240,225,${(0.5 + 0.5 * pu).toFixed(2)})`; c.lineWidth = 2.5;
      c.beginPath(); c.arc(ox, oy, (big ? 9 : 7) + 3 * pu, 0, Math.PI * 2); c.stroke();
      c.font = `bold ${big ? 13 : 11}px Georgia`; c.fillStyle = '#bff8f0'; c.fillText(String(Math.ceil(O.downT)), ox, oy);
      continue;
    }
    const ofx = -Math.sin(O.yaw), ofz = -Math.cos(O.yaw), osz = big ? 8 : 6;
    const bx2 = -ofx, by2 = -ofz, oax = ca * bx2 - sa * by2, oay = sa * bx2 + ca * by2;
    c.fillStyle = O.color || '#7ad8ff'; c.strokeStyle = '#06100f'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(ox + oax * osz, oy + oay * osz); c.lineTo(ox - oax * osz * 0.6 - oay * osz * 0.55, oy - oay * osz * 0.6 + oax * osz * 0.55);
    c.lineTo(ox - oax * osz * 0.6 + oay * osz * 0.55, oy - oay * osz * 0.6 - oax * osz * 0.55); c.closePath(); c.stroke(); c.fill();
    // v8: their oil, a fill ring around their arrow (red when low)
    const of = Math.max(0, Math.min(1, (O.oil || 0) / ((O.stats0 || G.stats0).maxOil)));
    c.lineWidth = 2; c.strokeStyle = 'rgba(0,0,0,0.6)'; c.beginPath(); c.arc(ox, oy, osz + 3, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = (O.oil || 0) < DATA.player.lowOil ? '#ff6a3a' : O.color || '#7ad8ff';
    c.beginPath(); c.arc(ox, oy, osz + 3, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * of); c.stroke();
  }
  // you
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), sz = big ? 9 : 7;
  const [px, py] = proj(P.x, P.z);
  // facing on the map: base delta (-fx, -fz) through the rotation
  const bax = -fx, bay = -fz, ax = ca * bax - sa * bay, ay = sa * bax + ca * bay;
  c.fillStyle = '#fff6dc'; c.strokeStyle = '#2a1a08'; c.lineWidth = 2;
  c.beginPath(); c.moveTo(px + ax * sz, py + ay * sz); c.lineTo(px - ax * sz * 0.6 - ay * sz * 0.55, py - ay * sz * 0.6 + ax * sz * 0.55);
  c.lineTo(px - ax * sz * 0.6 + ay * sz * 0.55, py - ay * sz * 0.6 - ax * sz * 0.55); c.closePath(); c.stroke(); c.fill();
  if (!big) { const [hx, hy] = proj(W.hearth.x, W.hearth.z); G.ui.mapArrow = { x: px, y: py, ax, ay, rot, relX: px - hx, relY: py - hy }; }
  c.strokeStyle = 'rgba(255,207,122,0.6)'; c.lineWidth = 1; c.strokeRect(0.5, 0.5, S - 1, S - 1);
}
