// Feature flags: new work lands switched off, is tested by switching it on, then becomes the default.
// Turn flags on for one visit with the URL hash:  #flags=newModels  (several: #flags=a,b; off: #flags=-a)
// Read them anywhere with `import { flag } from './flags.js'` and `if (flag('newModels')) ...`.
// When a flag has been on by default for a release, delete it and the old code path.
export const FLAGS = {
  streets: true,      // v8.15: street-network districts (rules/streets.js): a winding high street, side streets, lanes, the beacon hidden off the main road; #flags=-streets for the old 6x6 grid
  newModels: true,
  pbr: true,          // PTR: physically based ground + walls lit by the game's own light list (view/pbrWorld.js); #flags=-pbr to compare
  sfx: true,          // v8.12: recorded sound effects (audio/samples.js, files in sfx/) in place of the synthesised ones, plus footsteps and Murk voices; synth stays the fallback
  aidebug: false,     // v8.11: AI debug view (view/aiDebug.js): a label over each Murk (type · what it is doing) and a line to where it steers
  firstRound: true,   // v8.10.2: on by default (#flags=-firstRound for the old night 1 lesson). v8.10: the First Round tutorial (rules/firstRound.js): auto-plays on a first launch, Tutorial button on the title; replaces the night 1 lesson
  intro: true,        // on by default (#flags=-intro to skip it): the opening scene (view/introScene.js, ui/intro.js; story in docs/LORE.md): plays once, before a player's first run; "Opening" button on the title
  post: true,         // v8.9.2: bloom + colour grade after the frame is drawn (view/post.js); #flags=-post to compare    // v8.8 (default on since v8.8): the v9 avatar and Murk models (rig.js, avatarModels.js, enemyModels.js)
};

const m = /(?:^#|&)flags=([^&]*)/.exec(globalThis.location ? globalThis.location.hash : '');
if (m) for (const raw of decodeURIComponent(m[1]).split(',')) {
  const off = raw.startsWith('-'), k = raw.replace(/^[-+]/, '').trim();
  if (k in FLAGS) FLAGS[k] = !off; else if (k) console.warn(`unknown feature flag "${k}"`);
}
export const flag = (k) => !!FLAGS[k];
