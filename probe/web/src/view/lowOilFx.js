// v8.13 low-oil warning (#31: "better cues when low on oil / near death, maybe visual cues"): one shared reading for the
// screen-edge vignette (ui.js #lowoil) and the oil gauge (viewmodel.js), pulsing in time with the heartbeat audio.js plays.
// View-only: reads G and the audio clock, never changes gameplay state.
import { DATA } from '../core/data.js';

export const CRIT_OIL = 10;   // under this the warning turns red and stronger (the heartbeat's guttering crackle starts here too)
const PLAY = ['walk', 'stand', 'boss', 'bossIntro'];

// -> { k: 0..1 below the heartbeat threshold (-1 above it), crit: 0..1 below CRIT_OIL, pulse: 0..1 the lub-dub envelope }
export function lowOilPulse(G) {
  const P = G.local || G.player, low = DATA.player.lowOil;
  if (!P || !G.world || !P.alive || !PLAY.includes(G.phase) || !(P.oil < low)) return { k: -1, crit: 0, pulse: 0 };
  const k = Math.max(0, Math.min(1, (low - P.oil) / low)), crit = Math.max(0, Math.min(1, (CRIT_OIL - P.oil) / CRIT_OIL));
  // the beat audio.js heartbeat() schedules: gap 1.25 - 0.68k; it keeps hbT = the next beat (scheduled up to 0.15 s ahead)
  const gap = 1.25 - 0.68 * k, dub = Math.min(0.3, 0.2 + 0.08 * (1 - k));
  const A = G.audioOut, ctx = A && A.ctx;
  let ph;
  if (ctx && A.hbT > 0 && A.hbK >= 0) { ph = ctx.currentTime - (A.hbT - gap); if (ph < 0) ph += gap; }
  else ph = (G.time || 0) % gap;   // no audio yet: the same rhythm on the game clock
  const lub = Math.exp(-Math.max(0, ph) / 0.09), dubE = ph >= dub ? 0.6 * Math.exp(-(ph - dub) / 0.1) : 0;
  return { k, crit, pulse: Math.min(1, lub + dubE) };
}
