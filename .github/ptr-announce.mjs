// Builds the Discord message for a Godot PTR release and posts it to DISCORD_WEBHOOK_URL.
// The text is the release's entry in godot/release/changelog.json (RELEASE_TAG ptr-v<v>), linking the GitHub release.
// DRY_RUN=1 prints the message instead.   RELEASE_TAG=ptr-v0.1.0 DRY_RUN=1 node .github/ptr-announce.mjs
import fs from 'node:fs';

const tag = process.env.RELEASE_TAG || '';
const v = tag.replace(/^ptr-v/, '');
const url = process.env.RELEASE_URL || `https://github.com/codename-jamo/Lumenfall/releases/tag/${tag}`;
const log = JSON.parse(fs.readFileSync('godot/release/changelog.json', 'utf8'));
const e = log.releases.find((r) => r.v === v);
if (!e) { console.error(`No changelog entry for ${v}.`); process.exit(1); }
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const payload = {
  username: 'Lamplighters',
  content: '🧪 New **realistic test build** (PTR) to download.',
  embeds: [{
    title: clip(`PTR ${v}: ${e.title}`, 256), url, color: 0x6a8caf,
    description: clip(e.notes.map((n) => '• ' + n).join('\n') +
      `\n\n[Download for Windows](${url}) · unzip and run LumenfallPTR.exe · Send feedback is in the game's menus.`, 4000),
    footer: { text: e.date },
  }],
};
if (process.env.DRY_RUN) { console.log(JSON.stringify(payload, null, 2)); process.exit(0); }
const hook = process.env.DISCORD_WEBHOOK_URL;
if (!hook) { console.error('No webhook secret found (DISCORD_WEBHOOK_URL).'); process.exit(1); }
const r = await fetch(hook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
if (!r.ok) { console.error(`Discord answered ${r.status}: ${await r.text()}`); process.exit(1); }
console.log('Posted to Discord.');
