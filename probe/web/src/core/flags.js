// Feature flags: new work lands switched off, is tested by switching it on, then becomes the default.
// Turn flags on for one visit with the URL hash:  #flags=newModels  (several: #flags=a,b; off: #flags=-a)
// Read them anywhere with `import { flag } from './flags.js'` and `if (flag('newModels')) ...`.
// When a flag has been on by default for a release, delete it and the old code path.
export const FLAGS = {
  newModels: true,
  pbr: true,          // PTR: physically based ground + walls lit by the game's own light list (view/pbrWorld.js); #flags=-pbr to compare
  post: true,         // v8.9.2: bloom + colour grade after the frame is drawn (view/post.js); #flags=-post to compare    // v8.8 (default on since v8.8): the v9 avatar and Murk models (rig.js, avatarModels.js, enemyModels.js)
};

const m = /(?:^#|&)flags=([^&]*)/.exec(globalThis.location ? globalThis.location.hash : '');
if (m) for (const raw of decodeURIComponent(m[1]).split(',')) {
  const off = raw.startsWith('-'), k = raw.replace(/^[-+]/, '').trim();
  if (k in FLAGS) FLAGS[k] = !off; else if (k) console.warn(`unknown feature flag "${k}"`);
}
export const flag = (k) => !!FLAGS[k];
