// DOM overlay: banner, district map (corner + pause), hints (one line at a time), interact ring, lamps, heat arc,
// surge marker, screens.
import { DATA } from './data.js';
import { LEVEL_NAMES } from './light.js';
import * as Meta from './meta.js';
import { chipInfo, cardDelta, draftWhy, KIND_LABEL, renderFieldGuide, refreshFeedbackLinks } from './guide.js';

const $ = (id) => document.getElementById(id);
const ICONS = { lantern: '\u2742', lamp: '\u2735', household: '\u2302' };

export class UI {
  constructor(G) {
    this.G = G;
    this.hintQ = []; this.hintShown = new Set(); this.hintT = 0; this.hintCur = null;
    this.hurtA = 0; this.flashA = 0; this.debug = false; this.sticky = null; this.hudMode = 0; this.chipKey = '';
    this.mapT = 0; this.mapBig = false;
    this.drawMap = (cv, big) => drawMap(this.G, cv, big);
    try { const s = JSON.parse(localStorage.getItem('lamplighters.hints') || '[]'); s.forEach((k) => this.hintShown.add(k)); } catch (e) { /* storage blocked */ }
    this.initMeta();
  }
  persist() { if (this.G.testMode) return; try { localStorage.setItem('lamplighters.hints', JSON.stringify([...this.hintShown])); } catch (e) { /* ignore */ } }
  resetHints() { this.hintShown.clear(); this.persist(); }
  clearHints() { this.hintQ.length = 0; this.hintT = 0; this.hintCur = null; const h = $('hint'); h.style.opacity = 0; }

  show(id, on = true) { $(id).classList.toggle('hidden', !on); }
  screen(name) {
    for (const s of ['title', 'pause', 'dawn', 'end', 'ledger']) this.show(s, s === name);
    if (name === 'title') this.renderTitleMeta();
    if (name === 'pause') renderFieldGuide(this.G);
    if (name === 'title' || name === 'pause' || name === 'end') refreshFeedbackLinks(this.G);
    if (name === 'dawn' || name === 'end') { $('toasts').innerHTML = ''; this.clearHints(); }
    // no HUD under any overlay screen (it showed through the dawn/pause scrims)
    this.show('hud', !name);
    for (const id of ['lowoil', 'surgewarn']) $(id).classList.toggle('hidden', !!name && name !== 'pause');
    $('touch').classList.toggle('active', !name);
  }

  // one hint at a time; key = shown once per player (first-run hints).
  // valid(): optional check run again when the hint reaches the front of the queue; stale hints are dropped.
  hint(text, key, force = false, valid = null) {
    if (!text) return;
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
    if (!text || (key && this.hintShown.has(key))) return;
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

    this.hurtA = Math.max(0, this.hurtA - dt * 1.6);
    this.flashA = Math.max(0, this.flashA - dt * 3);
    $('vignette').style.opacity = this.hurtA;
    $('flash').style.opacity = this.flashA;
    const oilF = P.oil / DATA.player.maxOil;
    $('lowoil').style.opacity = G.world && P.alive ? Math.max(0, (0.35 - oilF) / 0.35) * 0.8 * (0.85 + 0.15 * Math.sin(G.time * 6)) : 0;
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
      $('intkey').textContent = G.input.isTouch ? 'USE' : 'E';
    } else this.show('interact', false);

    // light chip (bottom-left): the band under your feet, live
    const playing = ['walk', 'stand', 'boss', 'bossIntro'].includes(G.phase) && P.alive;
    const ci = playing && G.feet !== undefined ? chipInfo(G, G.feet) : null;
    if (ci) {
      const k = ci.cls + ci.line;
      if (k !== this.chipKey) { this.chipKey = k; $('chip').className = 'chip-' + ci.cls; $('chipword').textContent = ci.word; $('chipline').textContent = ci.line; }
    }
    this.show('chip', !!ci && this.hudMode !== 2);
    // controls strip: every verb, night 1 only (the pause screen always has them)
    const showStrip = playing && G.night === 0 && this.hudMode !== 2 && !G.input.isTouch;
    this.show('ctlstrip', showStrip);
    if (showStrip) {
      const multi = G.unlockedLamps.length > 1;
      const k = `${P.lamps}|${multi}|${P.lampType}`;
      if (k !== this.stripKey) {
        this.stripKey = k;
        $('ctlstrip').innerHTML = `<span><b>WASD</b> move</span><span><b>Mouse</b> look</span><span><b>LMB</b> beam</span>` +
          `<span><b>RMB / Q</b> plant lamp (${P.lamps})</span><span><b>Hold E</b> use</span>` +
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
    $('lamplbl').textContent = G.unlockedLamps.length > 1 ? `${tName}  (${G.input.isTouch ? 'TYPE' : 'R'} to switch)` : (G.input.isTouch ? 'Lamps' : 'Lamps  \u00B7  RMB / Q');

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
    if (this.mapT <= 0) { this.mapT = 0.12; drawMap(G, $('minimap'), false); }
    $('minimap').classList.toggle('big', this.mapBig);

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
        `kill rule ${G.killRule}  cards ${G.cards.length}${G.god ? '  GOD' : ''}`;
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
      d.innerHTML = `<div class="kind caps">${KIND_LABEL[c.kind]}</div><div class="ico">${ICONS[c.kind]}</div><div class="nm"></div><div class="tx"></div><div class="delta"></div>`;
      d.querySelector('.nm').textContent = c.name; d.querySelector('.tx').textContent = c.text;
      d.querySelector('.delta').innerHTML = cardDelta(G, c).map((l) => `<div>${esc(l)}</div>`).join('');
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
    const fam = [];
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
    if (G.killRule !== 'beam') rows.push(['Kill rule', 'Overlap only']);
    $('end-stats').innerHTML = rows.map(([a, b]) => `<span>${a}</span><span>${b}</span>`).join('');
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
// Whole district, north up. Streets you have reclaimed turn amber, blocks go from teal to amber as the ground around them
// is taken back. Hearth (warm disc), beacon (star), houses (diamond dark / filled saved / cross lost), lit lamps and
// the links of your chain, you (arrow), and the surge (teal wedge + line to its target).
const mapCache = new WeakMap();
function drawMap(G, cv, big) {
  const W = G.world; if (!W || !cv || !W.nav) return;
  const c = cv.getContext('2d'), S = cv.width, E = W.E, k = S / E;
  // Map is north-up (beacon side = +z at the top). Facing +z your right hand is -x, so x runs right-to-left.
  const X = (x) => S - x * k, Y = (z) => S - z * k;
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
  c.clearRect(0, 0, S, S);
  c.fillStyle = 'rgba(4,12,14,0.86)'; c.fillRect(0, 0, S, S);
  for (const w of W.water) { c.fillStyle = '#071a22'; c.fillRect(X(w.x1), Y(w.z1), (w.x1 - w.x0) * k, (w.z1 - w.z0) * k); }
  c.imageSmoothingEnabled = false;
  c.drawImage(m.off, 0, 0, S, S);
  // blocks: teal -> amber by how much of the ground around them is reclaimed
  const fr = G.chain.blockFrac || [];
  for (const b of W.blocks) {
    const f = Math.min(1, (fr[b.id] || 0) * 1.4), pad = 0.8 * k;
    const r = Math.round(30 + (192 - 30) * f), g = Math.round(64 + (127 - 64) * f), bl = Math.round(62 + (44 - 62) * f);
    c.fillStyle = b.kind === 'hearth' ? '#c07f2c' : `rgb(${r},${g},${bl})`;
    if (b.kind === 'plaza' || b.kind === 'beacon') c.globalAlpha = 0.45;
    c.fillRect(X(b.x1) + pad, Y(b.z1) + pad, (b.x1 - b.x0) * k - 2 * pad, (b.z1 - b.z0) * k - 2 * pad);
    c.globalAlpha = 1;
  }
  // links
  c.lineWidth = big ? 2 : 1.5;
  for (const [a, b, ok] of G.chain.links) {
    c.strokeStyle = ok ? 'rgba(255,207,122,0.9)' : 'rgba(95,211,196,0.9)';
    c.beginPath(); c.moveTo(X(a.x), Y(a.z)); c.lineTo(X(b.x), Y(b.z)); c.stroke();
  }
  // lamps: lit (amber / teal if cut off), dead (faint)
  const dot = big ? 2.4 : 1.8;
  for (const l of W.streetLamps) {
    c.fillStyle = l.lit ? (l.connected ? '#ffd98a' : '#5fd3c4') : 'rgba(255,240,200,0.28)';
    c.fillRect(X(l.x) - dot / 2, Y(l.z) - dot / 2, dot, dot);
  }
  for (const l of G.lamps) { c.fillStyle = l.connected ? '#fff0c8' : '#5fd3c4'; c.beginPath(); c.arc(X(l.x), Y(l.z), dot * 1.1, 0, Math.PI * 2); c.fill(); }
  // houses
  const fs = big ? 15 : 12;
  c.font = `${fs}px Georgia`; c.textAlign = 'center'; c.textBaseline = 'middle';
  for (const h of W.houses) {
    c.fillStyle = h.state === 'saved' ? '#ffcf7a' : h.state === 'lost' ? '#4f8f86' : '#fff0c8';
    c.fillText(h.state === 'saved' ? '\u25C6' : h.state === 'lost' ? '\u2715' : '\u25C7', X(h.x), Y(h.z));
  }
  // Hearth + beacon
  const H = W.hearth;
  c.fillStyle = '#ffe6a6'; c.beginPath(); c.arc(X(H.x), Y(H.z), big ? 6 : 4.5, 0, Math.PI * 2); c.fill();
  c.strokeStyle = '#7a3d0c'; c.lineWidth = 1.5; c.stroke();
  const B = W.beacon;
  c.font = `${big ? 26 : 20}px Georgia`;
  c.fillStyle = B.lit ? '#fff0c8' : B.connected ? '#ffcf7a' : '#e6a64a';
  c.fillText('\u2737', X(B.x), Y(B.z));
  if (!B.lit && Math.sin(G.time * 4) > 0) { c.strokeStyle = 'rgba(255,207,122,0.6)'; c.lineWidth = 1; c.beginPath(); c.arc(X(B.x), Y(B.z), (big ? 15 : 11), 0, Math.PI * 2); c.stroke(); }
  // surge
  const mk = G.surge && G.surge.marker();
  if (mk) {
    const pulse = 0.5 + 0.5 * Math.sin(G.time * 8);
    c.strokeStyle = `rgba(95,211,196,${0.5 + 0.5 * pulse})`; c.lineWidth = big ? 3 : 2;
    c.setLineDash([4, 3]); c.beginPath(); c.moveTo(X(mk.x), Y(mk.z)); c.lineTo(X(mk.tx), Y(mk.tz)); c.stroke(); c.setLineDash([]);
    c.fillStyle = `rgba(95,211,196,${0.35 + 0.4 * pulse})`; c.beginPath(); c.arc(X(mk.x), Y(mk.z), (big ? 10 : 7) * (1 + 0.3 * pulse), 0, Math.PI * 2); c.fill();
  }
  // you
  const P = G.player, fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), sz = big ? 9 : 7;
  const px = X(P.x), py = Y(P.z), ax = -fx, ay = -fz;
  c.fillStyle = '#fff6dc'; c.strokeStyle = '#2a1a08'; c.lineWidth = 2;
  c.beginPath(); c.moveTo(px + ax * sz, py + ay * sz); c.lineTo(px - ax * sz * 0.6 - ay * sz * 0.55, py - ay * sz * 0.6 + ax * sz * 0.55);
  c.lineTo(px - ax * sz * 0.6 + ay * sz * 0.55, py - ay * sz * 0.6 - ax * sz * 0.55); c.closePath(); c.stroke(); c.fill();
  c.strokeStyle = 'rgba(255,207,122,0.6)'; c.lineWidth = 1; c.strokeRect(0.5, 0.5, S - 1, S - 1);
}
