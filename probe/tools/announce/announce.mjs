// Builds the Discord message for a gh-pages deploy and posts it to DISCORD_WEBHOOK_URL.
// Deploy commits are "Deploy v8.9.5 (sha)" (main game) or "Deploy PTR v8.9.4-ptr.7 (sha)" (the realistic-look test build).
// Any other gh-pages commit posts nothing, except one whose message mentions "announcer" (a connection test).
// DRY_RUN=1 prints the message instead of posting.  Usage: node .github/announce.mjs   (run from the gh-pages root)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SITE = 'https://codename-jamo.github.io/Lumenfall/';
const FEEDBACK = 'Use the **Send feedback** button in the game (pause menu or end screen).';
const msg = (process.env.COMMIT_MSG || '').split('\n')[0];
const hook = process.env.DISCORD_WEBHOOK_URL || '';
const dry = !!process.env.DRY_RUN;

async function topEntry(dir) {
  const file = path.resolve(dir, 'src/core/changelog.js');
  if (!fs.existsSync(file)) return null;
  const { CHANGELOG } = await import(pathToFileURL(file).href);
  return CHANGELOG && CHANGELOG[0];
}
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

// Backlog: a gh-pages commit whose message contains "announce backlog" posts every changelog entry so far, oldest first,
// packed into a few messages (Discord: at most 10 embeds and about 6000 characters a message), then the PTR's entries.
if (/announce backlog/i.test(msg)) {
  const all = (await import(pathToFileURL(path.resolve('src/core/changelog.js')).href)).CHANGELOG.slice().reverse();
  const ptrFile = path.resolve('ptr/src/core/changelog.js');
  const ptrAll = fs.existsSync(ptrFile) ? (await import(pathToFileURL(ptrFile).href)).CHANGELOG.filter((e) => /-ptr/.test(e.v)).reverse() : [];
  const embed = (e, color, url) => ({ title: clip(`${e.v}: ${e.title}`, 256), url, color,
    description: clip(e.notes.map((n) => '• ' + n).join('\n'), 3500), footer: { text: e.date } });
  const pack = (embeds, first) => { const out = []; let cur = [], size = 0;
    for (const em of embeds) { const n = em.title.length + em.description.length + 20;
      if (cur.length && (cur.length >= 10 || size + n > 4800)) { out.push(cur); cur = []; size = 0; }
      cur.push(em); size += n; }
    if (cur.length) out.push(cur);
    return out.map((embeds, i) => ({ username: 'Lamplighters', content: i === 0 ? first : '', embeds })); };
  const msgs = [
    ...pack(all.map((e) => embed(e, 0xe8a33d, SITE)), `📜 **Every version so far** (${all.length} updates, oldest first). From now on each new version is posted here when it goes live.`),
    ...(ptrAll.length ? pack(ptrAll.map((e) => embed(e, 0x6a8caf, SITE + 'ptr/')), `🧪 **The realistic-look test build so far** (${ptrAll.length} updates). [Play the test build](${SITE}ptr/)`) : []),
    { username: 'Lamplighters', content: `[Play the latest version](${SITE}) · ${FEEDBACK}` },
  ];
  if (dry) { for (const m of msgs) console.log(`--- message: ${m.embeds ? m.embeds.length : 0} embeds, ${JSON.stringify(m).length} chars` + (m.embeds ? ': ' + m.embeds.map((e) => e.title.split(':')[0]).join(', ') : '')); process.exit(0); }
  if (!hook) { console.error('No webhook secret found.'); process.exit(1); }
  for (const m of msgs) {
    for (let tries = 0; ; tries++) {
      const r = await fetch(hook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(m) });
      if (r.ok) break;
      if (r.status === 429 && tries < 5) { const j = await r.json().catch(() => ({})); await new Promise((res) => setTimeout(res, 1000 * ((j.retry_after || 2) + 0.5))); continue; }
      console.error(`Discord answered ${r.status}: ${await r.text()}`); process.exit(1);
    }
    await new Promise((res) => setTimeout(res, 2500));
  }
  console.log(`Posted the backlog: ${msgs.length} messages.`); process.exit(0);
}

let payload = null;
const main = /^Deploy (v\S+)/.exec(msg), ptr = /^Deploy PTR (\S+)/.exec(msg);
if (ptr) {
  const e = await topEntry('ptr');
  payload = {
    username: 'Lamplighters',
    content: '🧪 New **test build** of the realistic look is up.',
    embeds: [{
      title: clip(`Test build ${ptr[1]}${e && e.title ? ': ' + e.title : ''}`, 256),
      url: SITE + 'ptr/', color: 0x6a8caf,
      description: clip(((e && e.notes) || []).map((n) => '• ' + n).join('\n') + `\n\n[Play the test build](${SITE}ptr/) · ${FEEDBACK}`, 4000),
    }],
  };
} else if (main) {
  const e = await topEntry('.');
  payload = {
    username: 'Lamplighters',
    content: `🏮 **The Lamplighters ${main[1]}** is live.`,
    embeds: [{
      title: clip(`${main[1]}${e && e.title ? ': ' + e.title : ''}`, 256),
      url: SITE, color: 0xe8a33d,
      description: clip(((e && e.notes) || []).map((n) => '• ' + n).join('\n') + `\n\n[Play now](${SITE}) · ${FEEDBACK}`, 4000),
    }],
  };
} else if (/announcer/i.test(msg) || process.env.EVENT === 'workflow_dispatch') {
  payload = { username: 'Lamplighters', content: '🔔 Test message: new versions of The Lamplighters will be announced in this channel.' };
} else {
  console.log(`Not a deploy commit ("${msg}"): nothing to announce.`);
  process.exit(0);
}

if (dry) { console.log(JSON.stringify(payload, null, 2)); process.exit(0); }
if (!hook) { console.error('No webhook secret found: add DISCORD_WEBHOOK_URL under Settings > Secrets and variables > Actions > Repository secrets.'); process.exit(1); }
const r = await fetch(hook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
if (!r.ok) { console.error(`Discord answered ${r.status}: ${await r.text()}`); process.exit(1); }
console.log('Posted to Discord.');
