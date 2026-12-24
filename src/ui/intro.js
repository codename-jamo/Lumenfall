// The opening scene's player (flag `intro`): runs the clock for view/introScene.js, shows the captions (DATA.story.opening),
// plays the sounds, and handles skipping. The scene ends on a prompt, not a cut: the click or key that answers it is also
// the gesture the browser needs before the game may capture the mouse.
import { DATA } from '../core/data.js';
import { IntroScene, SHOT, CRACK, OUT0, OUT_DUR, CATCH } from '../view/introScene.js';

const $ = (id) => document.getElementById(id);
const PROMPT_AT = SHOT.end - 1.2;
// fades between shots: [time, colour, seconds down, seconds up]
const CUTS = [[0, '#dff3f2', 0, 1.4], [SHOT.square, '#dff3f2', 0.35, 0.5], [SHOT.ret, '#dff3f2', 0.35, 0.5], [SHOT.hearth, '#020506', 1.1, 0.5]];

// one-off sounds along the way, [time, play(audio)]; all of them are the game's own synth voices
const CUES = [
  [0.05, (a) => hum(a)], [2.4, (a) => hum(a)], [4.8, (a) => hum(a)], [7.2, (a) => hum(a)], [9.6, (a) => hum(a)],
  ...[6.9, 8.4, 9.9].map((t) => [t, (a) => a.churchBell(196, 0.11, 0, 3.4)]),
  [CRACK, (a) => { a.slam(1); a.metal(73, 0.16, 2.4, 0.02, [1, 2.32, 3.73]); a.Nz({ type: 'highpass', f: 2400, dur: 0.5, peak: 0.2, a: 0.001 }); a.T({ f: 330, to: 41, slide: 2.2, dur: 2.6, type: 'sawtooth', peak: 0.07, lp: 1200, a: 0.01, verb: 0.5 }); }],
  [OUT0 + 0.3, (a) => a.surgeWarn()],
  // the streets going out: heavy switches, nearer and louder
  ...Array.from({ length: 19 }, (_, i) => [OUT0 + (i + 0.5) / 19 * OUT_DUR, (a) => { const k = 0.25 + 0.75 * i / 18; a.T({ f: 150 + i * 2, to: 48, dur: 0.22, peak: 0.26 * k, a: 0.002 }); a.Nz({ type: 'bandpass', f: 1900, to: 500, q: 1.4, dur: 0.3, peak: 0.10 * k }); }]),
  [OUT0 + OUT_DUR, (a) => a.snuffedOut()],
  [SHOT.hearth + 0.5, (a) => a.Nz({ type: 'lowpass', f: 180, to: 1300, q: 0.7, dur: 1.4, peak: 0.16, a: 0.5, buf: a.brownBuf })],
  [CATCH, (a) => a.relight()],
  ...[0, 1, 2, 4].map((h, i) => [CATCH + 0.35 + i * 0.22, (a) => a.relinkChime(h)]),
];
function hum(a) { for (const [f, p] of [[55, 0.05], [110, 0.03], [165.4, 0.014]]) a.T({ f, dur: 3.6, peak: p, a: 1.2 }); }

export class IntroPlayer {
  constructor(G, renderer, audio) { this.G = G; this.renderer = renderer; this.audio = audio; this.scene = null; this.t = 0; this.manual = false;
    $('intro-skip').addEventListener('click', (e) => { e.stopPropagation(); this.finish(); });
    $('intro').addEventListener('click', () => { if (this.prompting) this.finish(); });
    // while it plays, no key reaches the game
    addEventListener('keydown', (e) => {
      if (!this.on) return;
      e.stopImmediatePropagation();
      if (e.repeat || ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
      if (this.prompting || ['Escape', 'Enter', 'Space'].includes(e.code)) { e.preventDefault(); this.finish(); }
    }, true);
  }
  get on() { return !!this.scene; }
  get prompting() { return this.on && this.t >= PROMPT_AT; }

  play(onDone) {
    if (this.on) return;
    this.scene = new IntroScene(this.G.cls); this.onDone = onDone; this.t = 0; this.cue = 0; this.cues = CUES.slice().sort((a, b) => a[0] - b[0]);
    this.G.ui.hintShown.add('introSeen'); this.G.ui.persist();
    this.resize(); this.G.ui.screen('intro');   // hides every other screen and the HUD
    $('intro').classList.remove('hidden'); $('intro-skip').blur(); this.dom();
  }
  resize() { if (this.on) this.scene.resize(innerWidth, innerHeight, this.renderer.getPixelRatio()); }
  // skipped, or the prompt was answered
  finish() {
    if (!this.on) return;
    const s = this.scene, done = this.onDone; this.scene = null; this.onDone = null;
    $('intro').classList.add('hidden'); s.dispose();
    if (done) done();
  }
  seek(t) { this.t = t; this.cue = this.cues.findIndex((c) => c[0] > t); if (this.cue < 0) this.cue = this.cues.length; this.dom(); }
  frame(dt) {
    if (!this.on) return;
    if (!this.manual) this.t += dt;
    const c = this.cues;
    while (this.cue < c.length && c[this.cue][0] <= this.t) { if (this.audio.ctx) { try { c[this.cue][1](this.audio); } catch (e) { /* audio is optional */ } } this.cue++; }
    this.dom();
  }
  dom() {
    const t = this.t, line = DATA.story.opening.find((l) => t >= l.at && t < l.to), cap = $('intro-cap');
    if (line && cap.textContent !== line.text) cap.textContent = line.text;
    cap.style.opacity = line ? Math.min(1, (t - line.at) / 0.7, (line.to - t) / 0.5) : 0;
    let col = null, a = 0;
    for (const [at, c, down, up] of CUTS) { const k = t < at ? (down ? 1 - (at - t) / down : 0) : 1 - (t - at) / up; if (k > a) { a = k; col = c; } }
    $('intro-fade').style.opacity = Math.min(1, a); if (col) $('intro-fade').style.background = col;
    // the letterbox opens as you turn to the street: from here it is your own view
    const open = Math.max(0, Math.min(1, (t - CATCH - 0.7) / 2.4)), k = open * open * (3 - 2 * open);
    for (const b of document.querySelectorAll('#intro .bar')) b.style.transform = `translateY(${(b.classList.contains('b') ? 101 : -101) * k}%)`;
    cap.style.left = innerWidth > innerHeight ? `${50 - 9 * k}%` : ''; cap.style.bottom = innerWidth > innerHeight ? '' : `${7.5 + 42 * k}vh`;   // clear of the lantern
    $('intro-go').style.opacity = this.prompting ? 1 : 0;
    $('intro-skip').classList.toggle('hidden', this.prompting);
  }
  render() { this.scene.pose(this.t); this.scene.render(this.renderer); }
  info() { return { on: this.on, t: this.t, caption: $('intro-cap').textContent, captionOn: +$('intro-cap').style.opacity > 0, prompting: this.prompting }; }
}
