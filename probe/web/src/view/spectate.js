// Co-op spectator view (v8.8). While your lamplighter is guttering or out, the camera can follow a standing teammate:
// a calm third-person chase view (smoothed, no bob, no shake), a label saying who you watch and how to switch.
// Guttering: it starts on its own a moment after you fall; moving (to crawl) takes you back to your own eyes.
// Out until dawn: it starts on its own. Click (touch: BEAM) = next teammate, V (touch: USE) = your own view / watch.
// View-only: it reads G and the input edges main.js hands it; it never changes gameplay state or uses the gameplay RNG.
import { walkableAt } from '../rules/world.js';

const PHASES = ['walk', 'stand', 'boss', 'bossIntro'];
const DIST = 3.8, HEIGHT = 2.3, PITCH = -0.13, MIN_BOOM = 0.9;   // the teammate sits low in the frame, the street ahead above
const AUTO_DOWN = 2.5, AUTO_OUT = 1.2;   // s after you fall (guttering) / go out before the view switches on its own
const ang = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class Spectate {
  constructor() {
    this.on = false; this.id = null; this.key = ''; this.wait = 0; this.chosen = false;
    this.cam = { x: 0, y: 0, z: 0, yaw: 0, boom: DIST }; this.snap = true; this.el = null; this.html = '';
  }
  // the standing teammates you could watch, in id order
  mates(G) { return (G.players || []).filter((P) => P !== G.player && P.state === 'up' && !P.gone).sort((a, b) => a.id - b.id); }
  // ev: { next, toggle, moving } input edges this frame. Returns the watched player (or null for your own view).
  update(G, dt, ev = {}) {
    // the auto-switch delays run on the wall clock (frame dt is capped at 0.1 s, so a slow machine would stretch them)
    const wall = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    dt = Math.min(1, Math.max(0, wall - (this.wall || wall))); this.wall = wall;
    const me = G.player;
    const can = !!(G.coop && G.world && PHASES.includes(G.phase) && me && me.state && me.state !== 'up');
    if (!can) { this.reset(); this.label(G, null, false); return null; }
    const mates = this.mates(G);
    const key = `${me.state}:${me.downAt || 0}`;
    if (key !== this.key) { this.key = key; this.wait = me.state === 'out' ? AUTO_OUT : AUTO_DOWN; this.chosen = false; if (me.state === 'down') this.on = false; }
    if (this.wait > 0) { this.wait -= dt; if (this.wait <= 0 && !this.chosen) this.on = true; }
    if (ev.toggle) { this.on = !this.on; this.chosen = true; this.wait = 0; this.snap = true; }
    if (ev.next) {
      this.chosen = true; this.wait = 0;
      if (!this.on) { this.on = true; this.snap = true; }
      else if (mates.length > 1) { const i = mates.findIndex((P) => P.id === this.id); this.id = mates[(i + 1) % mates.length].id; this.snap = true; }
    }
    if (ev.moving && this.on && me.state === 'down' && this.chosenAt !== undefined && this.chosenAt > 0.4) { this.on = false; this.chosen = true; }
    // a short grace after you switch it on so the key you were holding doesn't switch it straight back off
    this.chosenAt = this.on ? (this.chosenAt || 0) + dt : 0;
    let T = this.on ? mates.find((P) => P.id === this.id) : null;
    if (this.on && !T && mates.length) { T = mates[0]; this.id = T.id; this.snap = true; }
    this.label(G, T, mates.length > 0);
    return T || null;
  }
  reset() { this.on = false; this.id = null; this.key = ''; this.wait = 0; this.chosen = false; this.snap = true; this.chosenAt = 0; }
  // the chase camera behind T: smoothed position and heading, pulled in where a building would block it
  pose(G, T, dt, camera) {
    const C = this.cam, k = this.snap ? 1 : 1 - Math.exp(-dt * 3.5);
    if (this.snap) { C.yaw = T.yaw || 0; C.x = T.x; C.z = T.z; C.y = T.y || 0; C.boom = DIST; }
    C.yaw += ang((T.yaw || 0) - C.yaw) * (this.snap ? 1 : 1 - Math.exp(-dt * 2.2));
    C.x += (T.x - C.x) * k; C.z += (T.z - C.z) * k; C.y += ((T.y || 0) - C.y) * k;
    const bx = Math.sin(C.yaw), bz = Math.cos(C.yaw);
    let want = DIST;
    for (let d = 0.5; d <= DIST; d += 0.25) if (!walkableAt(G.world, C.x + bx * d, C.z + bz * d, 0.2)) { want = Math.max(MIN_BOOM, d - 0.35); break; }
    C.boom += (want - C.boom) * (want < C.boom || this.snap ? 1 : 1 - Math.exp(-dt * 1.5));   // pull in at once, ease back out
    this.snap = false;
    const lift = HEIGHT * (0.55 + 0.45 * C.boom / DIST);
    camera.position.set(C.x + bx * C.boom, C.y + lift, C.z + bz * C.boom);
    camera.rotation.set(PITCH * (0.6 + 0.4 * C.boom / DIST), C.yaw, 0);
  }
  label(G, T, any) {
    if (!this.el) {
      if (typeof document === 'undefined') return;
      this.el = document.createElement('div'); this.el.id = 'spectate'; this.el.className = 'hidden'; document.body.appendChild(this.el);
    }
    const hud = document.getElementById('hud'), touch = G.input && G.input.isTouch;
    const show = !!(G.coop && G.world && PHASES.includes(G.phase) && G.player.state !== 'up' && any && !(hud && hud.classList.contains('hidden')));
    const nxt = touch ? 'BEAM' : 'Click', own = touch ? 'USE' : 'V';
    let html = '';
    if (show && T) {
      const more = this.mates(G).length > 1 ? `${nxt}: next teammate \u00B7 ` : '';
      const back = G.player.state === 'down' ? `${own} or move: your view (crawl)` : `${own}: your view`;
      html = `<div class="sp-w caps">Watching <b style="color:${T.color || '#ffcf7a'}">${T.name}</b></div><div class="sp-k">${more}${back}</div>`;
    } else if (show) html = `<div class="sp-k">${nxt} or ${own}: watch a teammate</div>`;
    if (html !== this.html) { this.html = html; this.el.innerHTML = html; }
    this.el.classList.toggle('hidden', !html);
    this.el.classList.toggle('watching', !!(show && T));
    document.body.classList.toggle('spectating', !!(show && T));
  }
  info() { return { on: this.on, id: this.on ? this.id : null, cam: { x: +this.cam.x.toFixed(2), z: +this.cam.z.toFixed(2), boom: +this.cam.boom.toFixed(2) } }; }
}
