// v8.2 HUD: the ember bar, the card tray (1 / 2 / 3 in connected light), the ability slots (Q / F with cooldowns),
// the plant preview's "blocked by a building" label, the co-op Tab overlay / pause-screen team panel.
import { DATA } from '../core/data.js';
import { CARD, lv, abilitySlots, classOf } from '../rules/cards.js';
import { cardHTML } from './ui.js';
import { cardText, scopeOf, TAG_LABEL, TAG_TIP } from './guide.js';

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const AB_ICON = { oil_flask: '\u26B1', mend: '\u2695', sanctuary: '\u25CE', flare: '\u2738', bridge_lamp: '\u27B6', bell: '\u237E', flash: '\u2735', overcharge: '\u26A1', shutter: '\u25D0',
  snap_trap: '\u2699', splice: '\u21AF', decoy_lamp: '\u2316' };

let built = false;
function build(G) {
  if (built) return;
  built = true;
  const hud = $('hud');
  const add = (html) => { const d = document.createElement('div'); d.innerHTML = html; const el = d.firstElementChild; hud.appendChild(el); return el; };
  add('<div id="emberbar" class="hidden"><div class="eb-l caps">Embers</div><div class="eb-bar"><div class="eb-fill"></div></div><div class="eb-n"></div></div>');
  add('<div id="tray" class="hidden"><div class="tr-h caps"></div><div class="tr-cards"></div><div class="tr-f"></div></div>');
  add('<div id="abil" class="hidden"><div class="ab" data-s="0"><div class="ic"></div><svg viewBox="0 0 40 40"><circle class="cdr" cx="20" cy="20" r="17"/></svg><div class="k">Q</div><div class="cdn"></div><div class="nm"></div></div>' +
    '<div class="ab" data-s="1"><div class="ic"></div><svg viewBox="0 0 40 40"><circle class="cdr" cx="20" cy="20" r="17"/></svg><div class="k">F</div><div class="cdn"></div><div class="nm"></div></div></div>');
  add('<div id="plantlbl" class="hidden caps">Blocked by a building \u00B7 won\u2019t link</div>');
  const ov = document.createElement('div'); ov.id = 'teamov'; ov.className = 'hidden'; document.body.appendChild(ov);
  // tap a tray card (touch, or a click without pointer lock)
  $('tray').addEventListener('pointerdown', (e) => {
    const c = e.target.closest('.mcard'); if (!c) return;
    e.preventDefault(); e.stopPropagation();
    if (G.input) G.input.pickQ = Number(c.dataset.i);
    if (G.pickPause && G.hudPick) G.hudPick(Number(c.dataset.i));
  });
  // v8.9 touch: tap the tray's heading to show the hand large in the middle (tap again to close); a card tap still takes it
  $('tray').addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.tr-h') || !(G.input && G.input.isTouch)) return;
    e.preventDefault(); e.stopPropagation(); G.trayRead = !G.trayRead;
  });
  addEventListener('keydown', (e) => { if (e.code === 'Tab') { G.tabHeld = true; e.preventDefault(); } });
  addEventListener('keyup', (e) => { if (e.code === 'Tab') G.tabHeld = false; });
  addEventListener('blur', () => { G.tabHeld = false; G.readHeld = false; });
  // v8.9 hold C: read the hand large in the middle of the screen while the night runs on (co-op keeps the mouse captured,
  // so the tray can't be hovered); 1 / 2 / 3 still take a card while C is held
  const typing = (e) => e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT');
  addEventListener('keydown', (e) => { if (e.code === 'KeyC' && !typing(e)) G.readHeld = true; });
  addEventListener('keyup', (e) => { if (e.code === 'KeyC') G.readHeld = false; });
}

let keyBar = '', keyTray = '', keyAb = '', keyOv = '', lastPicks = null;
export function updateHud82(G, dt) {
  build(G);
  const P = G.local || G.player, playing = !!G.world && ['walk', 'stand', 'boss', 'bossIntro'].includes(G.phase) && !$('hud').classList.contains('hidden');
  const hide = !playing || (G.ui && G.ui.hudMode === 2);
  document.body.style.setProperty('--cls', classOf(P).color);
  // ---- v8.6: the bar just filled (host or client): a warm flash, and a nudge if you're out of the light
  if (G.barPicks !== lastPicks) {
    if (lastPicks !== null && G.barPicks > lastPicks && playing && G.ui) {
      const gl = document.getElementById('cardglow') || (() => { const d = document.createElement('div'); d.id = 'cardglow'; document.body.appendChild(d); return d; })();
      gl.classList.remove('on'); void gl.offsetWidth; gl.classList.add('on');
      // v8.10.1: a LEVEL UP callout above the hand: which level, and what it gives you
      const lu = document.getElementById('levelup') || (() => { const d = document.createElement('div'); d.id = 'levelup';
        d.innerHTML = '<div class="lu-t">LEVEL UP</div><div class="lu-s"></div><div class="lu-n">Cards make you, or your whole team, stronger for the rest of the run.</div>'; document.body.appendChild(d); return d; })();
      const touch = G.input && G.input.isTouch, inL = (P.connLevel || 0) >= 1;
      lu.querySelector('.lu-s').textContent = `Level ${(G.barPicks || 0) + 1} · ` + (inL ? `${touch ? 'tap' : 'pick'} a card: it lasts the whole run` : 'step into the light to pick a card');
      lu.classList.remove('on'); void lu.offsetWidth; lu.classList.add('on');
      if (!((P.connLevel || 0) >= 1)) G.ui.toast('Cards ready: step into the light to choose', 'good');
    }
    lastPicks = G.barPicks ?? null;
  }
  // ---- ember bar
  $('emberbar').classList.toggle('hidden', hide || !G.bar);
  if (!hide && G.bar) {
    const f = Math.max(0, Math.min(1, G.bar.v / Math.max(1, G.bar.need)));
    const full = G.bar.full && G.time - G.bar.full < 2.5;
    const k = `${G.bar.v}|${G.bar.need}|${G.barPicks}|${full}`;
    if (k !== keyBar) {
      keyBar = k;
      $('emberbar').querySelector('.eb-fill').style.width = `${(full ? 1 : f) * 100}%`;
      $('emberbar').querySelector('.eb-n').textContent = full ? 'CARDS!' : `${G.bar.v} / ${G.bar.need}`;
      $('emberbar').classList.toggle('full', !!full);
    }
  }
  // ---- tray
  const offers = (P.offers || []);
  const showTray = !hide && offers.length > 0 && P.state === 'up';
  $('tray').classList.toggle('hidden', !showTray);
  if (!showTray) G.trayRead = false;
  document.body.classList.toggle('tray-on', showTray);
  if (showTray) {
    const inLight = (P.connLevel || 0) >= 1, touch = G.input && G.input.isTouch;
    const pause = !!G.pickPause, left = pause && isFinite(G.pickPause.t) ? ` \u00B7 ${Math.ceil(G.pickPause.t)}` : '';
    const read = !pause && (touch ? !!G.trayRead : !!G.readHeld), big = pause || read;
    const readTip = pause ? '' : touch ? (read ? ' \u00B7 tap here to close' : ' \u00B7 tap here to read') : read ? '' : ' \u00B7 Hold C to read';
    const head = (!inLight ? 'Step into the light to choose'
      : pause ? `Paused \u00B7 ${touch ? 'tap a card' : 'press 1, 2 or 3'}${touch ? '' : ' \u00B7 X for later'}${left}`
        : `${touch ? 'Tap a card' : 'Press 1, 2 or 3'} to take one${offers.length > 1 ? ` \u00B7 ${offers.length} hands waiting` : ''}`) + readTip;
    const k = `${offers[0].cards.join(',')}|${inLight}|${head}|${P.cards.length}|${offers.length}|${big}`;
    if (k !== keyTray) {
      keyTray = k;
      $('tray').querySelector('.tr-h').textContent = head;
      $('tray').classList.toggle('dark', !inLight);
      $('tray').classList.toggle('big', big); // v8.5: the solo pause shows the hand large, mid-screen, with full text (v8.9: also C held)
      $('tray').classList.toggle('reading', read);
      $('tray').querySelector('.tr-cards').innerHTML = offers[0].cards.map((id, i) => {
        const c = CARD[id]; if (!c) return '';
        return `<div class="mcard card${c.rare ? ' rare' : ''}" data-i="${i}" data-card="${id}"><div class="num">${i + 1}</div>${cardHTML(G, c, P, !big)}</div>`;
      }).join('');
      // v8.10.1 footer: your level, what you hold, and how to read the cards (pips, tags, stat lines)
      const held = [...new Set(P.cards)].filter((id) => CARD[id]).map((id) => `${CARD[id].name}${['', '', ' II', ' III'][lv(P, id)] || ''}`);
      $('tray').querySelector('.tr-f').innerHTML =
        `<b>Level ${(G.barPicks || 0) + 1}</b> · your cards: ${held.length ? held.join(', ') : 'none yet'}<br>` +
        `◆◇◇ card level: take it again to upgrade (max ◆◆◆) · lines under a card: stat now → after`;
    }
  }
  // ---- abilities
  const touch = G.input && G.input.isTouch;
  $('abil').classList.toggle('hidden', hide || touch);
  const slots = abilitySlots(P);
  for (let s = 0; s < 2; s++) {
    const id = slots[s], cd = id ? Math.max(0, ((P.cd || {})[id] || 0) - G.time) : 0, mx = id ? ((P.cdMax || {})[id] || 1) : 1;
    const active = id === 'overcharge' ? P.overT > G.time : id === 'shutter' ? P.shutT > G.time : false;
    const flaskEmpty = id === 'oil_flask' && G.players.length < 2 && (P.flask ?? 1) <= 0;
    const tb = $(s ? 'btn-ab2' : 'btn-ab1');
    if (tb) {
      const t = id ? `${(AB_ICON[id] || '\u2726')}<small>${cd > 0 ? Math.ceil(cd) : CARD[id].name.split(' ')[0].toUpperCase()}</small>` : '';
      if (tb.dataset.t !== t) { tb.dataset.t = t; tb.innerHTML = t; }
      tb.classList.toggle('none', !id || hide); tb.classList.toggle('cool', cd > 0 || flaskEmpty);
    }
    if (touch || hide) continue;
    const el = $('abil').children[s];
    const k = `${id}|${Math.ceil(cd * 4)}|${active}|${flaskEmpty}|${id ? lv(P, id) : 0}`;
    if (keyAb.split('#')[s] === k) continue;
    const parts = keyAb.split('#'); parts[s] = k; keyAb = parts.join('#');
    el.classList.toggle('empty', !id); el.classList.toggle('cool', cd > 0 || flaskEmpty); el.classList.toggle('active', active);
    el.querySelector('.ic').textContent = id ? AB_ICON[id] || '\u2726' : '';
    el.querySelector('.nm').textContent = id ? `${CARD[id].name}${['', '', ' II', ' III'][lv(P, id)] || ''}` : (s ? 'pick an ability' : '');
    el.querySelector('.cdn').textContent = cd > 0 ? (cd >= 10 ? Math.ceil(cd) : cd.toFixed(1)) : flaskEmpty ? 'empty' : '';
    const C = 2 * Math.PI * 17, f = cd > 0 ? cd / mx : 0;
    el.querySelector('.cdr').setAttribute('stroke-dasharray', `${C * f} ${C}`);
  }
  // ---- plant preview: blocked by a building
  const pp = P.plantPreview;
  $('plantlbl').classList.toggle('hidden', hide || !(pp && pp.blocked) || !!(P.interact && P.interact.target));   // an E prompt already sits there
  // ---- co-op Tab overlay
  const showOv = !!G.coop && !!G.tabHeld && playing;
  $('teamov').classList.toggle('hidden', !showOv);
  if (showOv) {
    const k = teamKey(G);
    if (k !== keyOv) { keyOv = k; $('teamov').innerHTML = `<div class="to-h caps">The team \u00B7 hold Tab</div>${teamHTML(G)}`; }
  }
}
function teamKey(G) { return G.players.map((P) => `${P.id}:${P.cls}:${P.cards.join(',')}`).join('|'); }

// everyone's class and cards (Tab overlay, the pause screen, the end screen), v8.8: grouped into ONLY YOU / WHOLE TEAM,
// and inside each by kind (abilities with their Q / F key, lamps, passives). Hover a card (pause, end) for what it does.
const KINDS = [['ability', 'Abilities'], ['lamp', 'Lamps'], ['passive', 'Passives']];
export function playerCardsHTML(G, P) {
  const slots = abilitySlots(P), ids = [...new Set(P.cards)].filter((id) => CARD[id]);
  const chip = (id) => {
    const c = CARD[id], s = slots.indexOf(id);
    return `<span class="tc" title="${esc(cardText(c))}">${s >= 0 ? `<i class="tk">${['Q', 'F'][s]}</i>` : ''}${esc(c.name)} ${pips(lv(P, id))}</span>`;
  };
  const col = (scope) => {
    const rows = KINDS.map(([k, label]) => {
      const list = ids.filter((id) => CARD[id].kind === k && scopeOf(CARD[id]) === scope);
      if (k === 'ability') list.sort((x, y) => slots.indexOf(x) - slots.indexOf(y));
      return list.length ? `<div class="tkr"><span class="tkl caps">${label}</span>${list.map(chip).join('')}</div>` : '';
    }).join('');
    return `<div class="tcol ${scope}"><div class="tch caps"><span class="tag ${scope}" title="${esc(TAG_TIP[scope])}">${TAG_LABEL[scope]}</span></div>${rows || '<div class="tkr none">none yet</div>'}</div>`;
  };
  return `<div class="tgrid">${col('you')}${col('team')}</div>`;
}
export function teamHTML(G, players = G.players) {
  return players.map((P) => {
    const C = classOf(P);
    const who = G.coop ? `<i style="background:${P.color || '#fff'}"></i><b>${esc(P.name || 'You')}${P === G.local ? ' (you)' : ''}</b> ` : '';
    return `<div class="tp"><div class="tn">${who}<span style="color:${C.color}">${C.name}</span></div>${playerCardsHTML(G, P)}</div>`;
  }).join('');
}
const pips = (l) => `<span class="pp">${[1, 2, 3].map((i) => (i <= l ? '\u25C6' : '\u25C7')).join('')}</span>`;
void DATA;
