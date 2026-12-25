// Keyboard + mouse (pointer lock) and touch (left stick, right-half look, on-screen buttons).
// Left/right arrows turn (A/D strafe); when pointer lock is refused (noLock) the cursor at a screen edge also turns.
// v8.13: a lock asked for without a click of yours (a co-op night started by the host) that the browser refuses does NOT
// switch to the edge-turning fallback (the view spun on its own whenever the cursor rested near an edge); the game asks
// you to click instead (needClick), and that click captures the mouse.
const TOUCH_LOOK = 4.0;        // touch drag px -> mouse px
const KEY_TURN = 2.4;          // rad/s for the arrow keys
const EDGE = 0.1, EDGE_TURN = 2.6; // outer 10% of the screen turns at up to this rad/s while unlocked
const STEP = 1 / 60;
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.mouseBeam = false;
    this.lookDX = 0; this.lookDY = 0;
    this.plantQ = false; this.cycleQ = false;
    this.abQ = [false, false]; this.jumpQ = false; this.pickQ = -1; this.laterQ = false;
    this.sens = 1;
    this.locked = false;
    this.noLock = false;        // pointer lock refused right now: mouse-position look + edge turning; retried on the next click
    this.mouseX = -1;           // last cursor x (0..1) while unlocked, for edge-of-screen turning
    this.needClick = false;     // a lock asked for without a click was refused: show "click to look around"
    this.promptEl = null;
    this.enabled = false;      // gameplay input active
    this.isTouch = false;
    this.touch = { stickId: null, ox: 0, oy: 0, x: 0, y: 0, lookId: null, lx: 0, ly: 0, beam: false, use: false, hold: false };
    this.onKey = null;         // (code) => void, for H / Esc etc.
    this.onLockChange = null;

    addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      if (e.repeat) { if (['KeyQ', 'KeyF', 'KeyR', 'Space', 'Digit1', 'Digit2', 'Digit3', 'KeyX'].includes(e.code)) return; }
      this.keys.add(e.code);
      if (this.enabled) {
        if (e.code === 'KeyQ') this.abQ[0] = true;
        if (e.code === 'KeyF') this.abQ[1] = true;
        if (e.code === 'Space') this.jumpQ = true;
        if (e.code === 'Digit1' || e.code === 'Numpad1') this.pickQ = 0;
        if (e.code === 'Digit2' || e.code === 'Numpad2') this.pickQ = 1;
        if (e.code === 'Digit3' || e.code === 'Numpad3') this.pickQ = 2;
        if (e.code === 'KeyX') this.laterQ = true;
      }
      if (e.code === 'KeyR' && !e.repeat) this.cycleQ = true;
      if (this.onKey) this.onKey(e.code, e);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.mouseBeam = false; });

    canvas.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (!this.locked && !this.isTouch) { this.requestLock(); }
      if (e.button === 0) this.mouseBeam = true;
      if (e.button === 2) this.plantQ = true;
      if (e.button === 3) { this.abQ[0] = true; e.preventDefault(); }
      if (e.button === 4) { this.abQ[1] = true; e.preventDefault(); }
    });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.mouseBeam = false; });
    // mouse side buttons are browser back/forward: keep them for the abilities while playing
    addEventListener('mouseup', (e) => { if (this.enabled && (e.button === 3 || e.button === 4)) e.preventDefault(); });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => {
      if (!this.enabled || this.isTouch) return;
      if (this.locked || this.noLock) { this.lookDX += e.movementX || 0; this.lookDY += e.movementY || 0; }
      this.mouseX = this.locked ? -1 : e.clientX / Math.max(1, innerWidth);
    });
    canvas.addEventListener('wheel', (e) => { if (this.enabled) { this.cycleQ = true; e.preventDefault(); } }, { passive: false });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (this.locked) { this.noLock = false; this.needClick = false; this.mouseX = -1; }
      if (this.onLockChange) this.onLockChange(this.locked);
    });
    document.addEventListener('pointerlockerror', () => { if (this.lastDirect === false) this.needClick = true; else this.noLock = true; this.locked = false; });
    document.documentElement.addEventListener('mouseleave', () => { this.mouseX = -1; });
    addEventListener('touchstart', () => this.setTouch(true), { passive: true, once: true });
  }

  // A refusal (sandboxed iframe, Chrome's re-lock cooldown after Esc) only switches to the fallback until
  // the next click, which asks again. direct = false: asked for without a click of the player's (a network message);
  // the browser refuses those, so a refusal only asks for a click (needClick), never the edge-turning fallback.
  requestLock(direct = true) {
    this.lastDirect = direct;
    const refused = () => { if (direct) this.noLock = true; else this.needClick = true; };
    try {
      const p = this.canvas.requestPointerLock && this.canvas.requestPointerLock();
      if (p && p.catch) p.catch(refused);
    } catch (err) { refused(); }
  }
  // the "click to look around" note while the mouse waits to be captured (only after a refused indirect lock)
  updatePrompt() {
    const show = this.enabled && this.needClick && !this.locked && !this.noLock && !this.isTouch;
    if (!this.promptEl) {
      if (!show || typeof document === 'undefined') return;
      this.promptEl = document.createElement('div'); this.promptEl.id = 'lockprompt'; this.promptEl.className = 'caps hidden';
      this.promptEl.textContent = 'Click to look around'; document.body.appendChild(this.promptEl);
    }
    this.promptEl.classList.toggle('hidden', !show);
  }
  exitLock() { if (document.pointerLockElement) document.exitPointerLock(); }

  setTouch(on) {
    if (this.isTouch === on) return;
    this.isTouch = on;
    document.body.classList.toggle('touch', on);
  }

  bindTouch(el) {
    const T = this.touch;
    const stick = el.querySelector('#stick-zone'), knob = el.querySelector('#stick-knob'), base = el.querySelector('#stick-base');
    const look = el.querySelector('#look-zone');
    const R = 55;
    const showStick = (on) => { base.style.opacity = on ? 1 : 0.35; };
    stick.addEventListener('pointerdown', (e) => {
      this.setTouch(true);
      if (T.stickId !== null) return;
      T.stickId = e.pointerId; T.ox = e.clientX; T.oy = e.clientY; T.x = 0; T.y = 0;
      stick.setPointerCapture(e.pointerId);
      base.style.left = (e.clientX - 60) + 'px'; base.style.top = (e.clientY - 60) + 'px'; showStick(true);
      knob.style.transform = 'translate(0px,0px)';
    });
    stick.addEventListener('pointermove', (e) => {
      if (e.pointerId !== T.stickId) return;
      let dx = e.clientX - T.ox, dy = e.clientY - T.oy;
      const l = Math.hypot(dx, dy); if (l > R) { dx *= R / l; dy *= R / l; }
      T.x = dx / R; T.y = -dy / R;
      knob.style.transform = `translate(${dx}px,${dy}px)`;
    });
    const endStick = (e) => { if (e.pointerId !== T.stickId) return; T.stickId = null; T.x = 0; T.y = 0; knob.style.transform = 'translate(0px,0px)'; showStick(false); };
    stick.addEventListener('pointerup', endStick); stick.addEventListener('pointercancel', endStick);

    look.addEventListener('pointerdown', (e) => { this.setTouch(true); if (T.lookId !== null) return; T.lookId = e.pointerId; T.lx = e.clientX; T.ly = e.clientY; look.setPointerCapture(e.pointerId); });
    look.addEventListener('pointermove', (e) => {
      if (e.pointerId !== T.lookId) return;
      this.lookDX += (e.clientX - T.lx) * TOUCH_LOOK; this.lookDY += (e.clientY - T.ly) * TOUCH_LOOK;
      T.lx = e.clientX; T.ly = e.clientY;
    });
    const endLook = (e) => { if (e.pointerId === T.lookId) T.lookId = null; };
    look.addEventListener('pointerup', endLook); look.addEventListener('pointercancel', endLook);

    const hold = (id, key) => {
      const b = el.querySelector(id);
      b.addEventListener('pointerdown', (e) => { this.setTouch(true); T[key] = true; b.classList.add('on'); b.setPointerCapture(e.pointerId); e.preventDefault(); });
      const up = () => { T[key] = false; b.classList.remove('on'); };
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
      // dragging the thumb off the beam button keeps beaming AND looks around
      b.addEventListener('pointermove', (e) => { if (key === 'beam' && T[key] && e.buttons) { this.lookDX += (e.movementX || 0) * TOUCH_LOOK; this.lookDY += (e.movementY || 0) * TOUCH_LOOK; } });
    };
    hold('#btn-beam', 'beam'); hold('#btn-use', 'use');
    const tap = (id, fn) => { const b = el.querySelector(id); b.addEventListener('pointerdown', (e) => { this.setTouch(true); fn(); b.classList.add('on'); setTimeout(() => b.classList.remove('on'), 120); e.preventDefault(); }); };
    tap('#btn-lamp', () => { this.plantQ = true; });
    tap('#btn-cycle', () => { this.cycleQ = true; });
    tap('#btn-ab1', () => { this.abQ[0] = true; });
    tap('#btn-ab2', () => { this.abQ[1] = true; });
    tap('#btn-jump', () => { this.jumpQ = true; });
  }

  // Snapshot for one simulation step. Look deltas and button presses are consumed.
  consume(first) {
    const k = this.keys, T = this.touch;
    let mx = 0, my = 0;
    if (this.enabled) {
      if (k.has('KeyW') || k.has('ArrowUp')) my += 1;
      if (k.has('KeyS') || k.has('ArrowDown')) my -= 1;
      if (k.has('KeyD')) mx += 1;
      if (k.has('KeyA')) mx -= 1;
      mx += T.x; my += T.y;
    }
    const touchSprint = Math.hypot(T.x, T.y) > 0.97;
    const mouseScale = 0.0022 * this.sens;
    const out = {
      moveX: mx, moveY: my,
      sprint: this.enabled && (k.has('ShiftLeft') || k.has('ShiftRight') || touchSprint),
      beam: this.enabled && (this.mouseBeam || T.beam),
      use: this.enabled && (k.has('KeyE') || T.use),
      plantPressed: false, cyclePressed: false, ab: [false, false], jump: false, pick: -1, later: false, lookX: 0, lookY: 0,
    };
    if (first) {
      out.lookX = this.enabled ? this.lookDX * mouseScale : 0;
      out.lookY = this.enabled ? this.lookDY * mouseScale : 0;
      this.lookDX = 0; this.lookDY = 0;
      out.plantPressed = this.enabled && this.plantQ; out.cyclePressed = this.enabled && this.cycleQ;
      out.ab = this.enabled ? [this.abQ[0], this.abQ[1]] : [false, false]; out.jump = this.enabled && this.jumpQ;
      out.pick = this.enabled ? this.pickQ : -1; out.later = this.enabled && this.laterQ;
      this.plantQ = false; this.cycleQ = false; this.abQ = [false, false]; this.jumpQ = false; this.pickQ = -1; this.laterQ = false;
    }
    if (this.enabled) {
      let turn = 0;
      if (k.has('ArrowRight')) turn += KEY_TURN;
      if (k.has('ArrowLeft')) turn -= KEY_TURN;
      if (this.noLock && !this.locked && !this.isTouch && this.mouseX >= 0) {
        if (this.mouseX < EDGE) turn -= EDGE_TURN * (EDGE - this.mouseX) / EDGE;
        else if (this.mouseX > 1 - EDGE) turn += EDGE_TURN * (this.mouseX - (1 - EDGE)) / EDGE;
      }
      out.lookX += turn * STEP * Math.min(1.6, this.sens);
    }
    if (first) this.updatePrompt();
    return out;
  }
  clear() { this.lookDX = this.lookDY = 0; this.plantQ = this.cycleQ = false; this.abQ = [false, false]; this.jumpQ = false; this.pickQ = -1; this.laterQ = false; this.mouseBeam = false; const T = this.touch; T.beam = T.use = false; }
}
