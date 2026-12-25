// Patch notes shown in the game ("What's new" on the title screen; opens once by itself after an update).
// Newest first. When you bump VERSION in data.js, add an entry here with the same version string.
// Write for players: what changed and what it means for them, a line each.
import { DATA } from './data.js';
const TK = DATA.classes.tinkerer.name;   // the 4th class's name lives in one place (data.js)
export const CHANGELOG = [
  {
    v: 'v8.18', date: '2026-12-24', title: 'A Victorian street band',
    notes: [
      'The music has been rewritten with period instruments: a wheezy harmonium, a street barrel organ with a few sour pipes, church and hand-bells, a lone fiddle or cello, and pizzicato strings.',
      'With Music set to Full, a quiet night and the title screen are a slow, slightly melancholy waltz on the barrel organ, which comes and goes as if it were playing round the corner.',
      'In the dark the waltz gives way to a fiddle over a creeping pizzicato bass; a surge brings running low strings, diminished chords and timpani.',
      'The Lamp-Eater gets a church organ over heavy pedal notes, with the lamplighter\'s tune slowed and darkened in the low reeds.',
      'Dawn and victory are a hymn in C major, then hand-bells ringing changes. Losing winds the barrel organ down, out of tune.',
      'Ambient music (the default) is still almost tune-free, but now sounds of the period: slow harmonium chords, low strings that swell with danger, distant bells and, now and then, a barrel organ far off down the street.',
    ],
  },
  {
    v: 'v8.17', date: '2026-12-24', title: 'A tutorial that waits for you',
    notes: [
      'Every tutorial lesson now waits for you. Info cards pause the game until you click, tap or press Space, and nothing moves behind them.',
      'Lessons that ask you to do something wait until you really do it: burn the first Wisp with your beam, press Q for your Flare, beam the surge. Take too long and a hint appears; nothing is skipped.',
      'A real tour of the screen: the game pauses and spotlights your oil gauge, the map (M opens the big map), the district reclaimed, the ember bar, your lamps, your ability slots and the light chip, one by one.',
      'Your first relit lamp now shows its link to the Hearth on the ground and explains why that matters.',
      'The light levels get their own card with a diagram: Dark, Dim, Lit and Blazing, and what each does to the Murk and to your oil.',
      'The beacon lesson says it plainly: stay inside its ring while it fills, and burn the Murk that come for it. The caption shows how far it has filled.',
      'The first Wisp and the surge Murk in the tutorial only die to your beam, so you learn to use it (lamplight used to burn them for you).',
      'Fixed: relighting the snuffed lamp sometimes didn\'t count and left you stuck.',
      'Fixed: the tutorial could hand out endless lamps. You have your real lamps now; take one back with E if you run out.',
      'Fixed: the Wren house could be saved before the tutorial asked. It waits for its lesson now.',
      'The tutorial\'s end screen has a Send feedback button.',
    ],
  },
  {
    v: 'v8.16', date: '2026-12-24', title: 'A tutorial that explains the game, and a clearer oil gauge',
    notes: [
      'The tutorial can no longer get stuck at the embers: if they are gone before the ember lesson, fresh ones appear.',
      'The beacon in the tutorial only lights at the end, when the tutorial asks you to.',
      'Walls of Murk close the tutorial street ahead of you, so you can\'t run past a lesson. Each one lifts when you finish the lesson in front of it.',
      'The tutorial text now sits at the top left on a dark plate, easy to read.',
      'New tutorial lines: what a night is for, how lamps link (rings that touch), the light levels (Dim, Lit, Blazing) and what they do to your oil, and how to get more lamps.',
      'A short tour of the screen: the tutorial lights up the map, the district reclaimed, the oil gauge, the ember bar, your lamps and your abilities as it talks about them.',
      'The oil gauge on your lantern sits on a dark plate, so it stands out on bright Blazing ground too.',
      'The pause screen fits on the screen again: its top is no longer cut off, and on small screens it scrolls.',
      'The story line at the top no longer runs into the ember bar.',
      'Also new since v8.14 (not announced before): standing right by a lit lamp now refills your oil about three times faster (still up to half), and the tutorial waits for you to read each line, calls out when lamplight burns a Wisp, and explains running out of oil.',
    ],
  },
  {
    v: 'v8.15', date: '2026-12-24', title: 'Real streets instead of a grid',
    notes: [
      'The districts are no longer a neat grid of identical blocks. Each night is a real street map: a winding high street, side streets and back streets, narrow lanes ending in little courts, terraces of houses that follow the street, and a market square.',
      'The beacon is no longer at the end of a straight road. It hides in a corner of the district, down one or two crooked back streets, so reaching it means finding your way and lighting the streets as you go.',
      'Canal nights have a proper winding canal now, crossed by two or three bridges.',
      'The map shows the street network, and reclaimed ground turns amber street by street.',
    ],
  },
  {
    v: 'v8.14', date: '2026-12-24', title: 'A kinder First Round, and quicker oil by the lamps',
    notes: [
      'Standing right by a lit lamp now refills your oil much faster (5 a second, up to half), so a quick stop at the nearest lamp gets you going again. Stations are still the only way back to full.',
      'The tutorial waits for you: every line stays up long enough to read, even if you have already done what it asks (a tick shows you did).',
      'Relighting is explained better in the tutorial: hold E at the lamp while the ring fills, and it tells you to keep holding if you let go too soon.',
      'In the tutorial a Snuffer only rises, and only snuffs, while you can see the lamp it goes for. Look away and it waits.',
      'When the first Wisp burns up in the lamp\'s light, the tutorial says so: where lamp and lantern light meet, the Murk burns.',
      'The tutorial now tells you what happens at 0 oil: alone it ends the run; in co-op you go down until a friend holds E on you or you crawl into lamplight.',
      'The tutorial\'s arrow to your next goal is bigger and glows at the edge of the screen, and a goal behind you shows at the side, not under the text.',
    ],
  },
  {
    v: 'v8.13', date: '2026-12-24', title: 'Harder co-op, a tougher Lamp-Eater, and a clearer low-oil warning',
    notes: [
      'Co-op is harder: each extra lamplighter now brings more Murk at once, bigger surges and tougher Murk than before. A team that sticks together and works for it still wins, but losing a house or a lamp is normal now.',
      'The Lamp-Eater is much tougher in co-op: far more health for each extra player, more wisps around it, a bigger ring of wisps when it roars, and a lamp it drinks heals it properly. Keep it away from your lamps. Solo is unchanged.',
      'Reviving a guttering teammate takes a little longer (3 s), they get up with less oil, and getting back up on your own in connected light takes longer. Going down now costs the team something.',
      'Fixed: in co-op your view could spin by itself. When a night started from the host, the game couldn\'t capture the mouse and fell back to turning whenever the cursor rested near a screen edge. Now it just shows "Click to look around" until you click.',
      'Low oil is easier to notice. Below 25 oil the edges of the screen darken and beat with your heartbeat, and under 10 oil they glow ember red and your oil gauge beats red too. The middle of the screen stays clear.',
      'Below 25 oil your footsteps (and a little of the Murk\'s noise) quieten so the heartbeat sits on top, and the heartbeat gets a bit louder as your oil runs out.',
    ],
  },
  {
    v: 'v8.12.3', date: '2026-12-24', title: 'The night the lights went out',
    notes: [
      'A new opening scene: see how Lumenport lost its light, and why you carry a lantern. It plays once, before your next solo game. Skip it with the Skip button or Esc, or watch it again from "Opening scene" on the title screen.',
      'The game now tells its story as you play: new lines on the title screen, at the start of each night, at the big moments, and when you win or lose.',
    ],
  },
  {
    v: 'v8.12.2', date: '2026-12-24', title: 'Recorded sounds for everyone',
    notes: [
      'The recorded sound effects are now on for everyone: footsteps, a voice for each kind of Murk, and recorded versions of the street, the lamps, your beam, the cards and the bells. No need to add anything to the address any more.',
      'The warning sound before a Murk strikes now comes from that Murk, so you can hear which side the hit is coming from. Up close it is as loud as ever; one winding up at your teammate across the street is quieter.',
      'The Lamp-Eater\'s growl as it winds up comes from the Lamp-Eater too.',
      'Prefer the old sounds? Add #flags=-sfx to the end of the address.',
    ],
  },
  {
    v: 'v8.12.1', date: '2026-12-24', title: 'Recorded sounds: louder Murk and heartbeat',
    notes: [
      'With the recorded sounds preview on (#flags=sfx): the Murk\'s voices, footsteps, growls and deaths are clearly louder.',
      'The low-oil heartbeat is louder, and the Murk\'s whispers and choir now fade back when your oil is nearly gone so you can hear it.',
      'The pour of oil at a refill station and the steam whistle warning are louder.',
    ],
  },
  {
    v: 'v8.12', date: '2026-12-24', title: 'Recorded sounds (preview)',
    notes: [
      'An opt-in preview of real recorded sound effects in place of the made-on-the-fly ones: add #flags=sfx to the end of the game\'s address and reload. Nothing changes if you leave it off.',
      'With the preview on you hear footsteps (yours, your teammates\' and the Murk\'s), and each kind of Murk has its own voice: a cry when it comes for you, mutters while it prowls nearby, a yelp when your beam catches it, a snarl as it attacks, and its own sound as it dies.',
      'The street, the wind, the lamps, your beam, the cards, the bells and the Lamp-Eater all get recorded versions too. The sounds load in the background while you play, so the game starts as fast as before.',
      'The low-oil heartbeat still cuts through, and the music still drops back under warnings. Tell us how it sounds with Send feedback.',
    ],
  },
  {
    v: 'v8.11', date: '2026-12-23', title: 'The Murk moves better',
    notes: [
      'Gloams no longer stand around in the dark waiting: every Gloam comes for you. Only Wisps hang back as glowing eyes at the edge of your light.',
      'Those watching Wisps never freeze any more: they prowl the edge of your light, slip round to a dark spot when yours is lit, and attack within about 20 seconds (sooner when your oil is low).',
      'Smoother movement for all the Murk: they cut corners in one line instead of zig-zagging, slide past each other instead of jamming in doorways, and set off as soon as they rise.',
      'Between swings a Gloam now shuffles restlessly around you instead of standing still or shoving into you. Its wind-up and the time you have to step out of the swipe are unchanged.',
    ],
  },
  {
    v: 'v8.10.2', date: '2026-12-23', title: 'First Round for everyone',
    notes: [
      'The new tutorial, First Round, is now on for everyone: a short scripted street that shows you the game one step at a time. New players get it the first time they press Play.',
      'Already played? Press TUTORIAL on the title screen to try it. You can skip it any time with Esc.',
    ],
  },
  {
    v: 'v8.10.1', date: '2026-12-23', title: 'Level up',
    notes: [
      'Filling the ember bar is now a proper LEVEL UP: a big gold callout tells you which level you reached and to pick a card, which lasts the whole run (or to step into the light first if you are in the dark).',
      'The card hand explains itself: a line under the cards shows your level and the cards you hold, how the ◆ pips work (take a card again to upgrade it) and that the lines under each card show the stat now and after.',
      'Hints no longer cover the card hand: while it is up they move to the right of the screen.',
    ],
  },
  {
    v: 'v8.10', date: '2026-12-23', title: 'First Round',
    notes: [
      'Preview: a new hands-on tutorial. First Round is a short street of its own, about five minutes, that shows you one thing at a time: walk out into the dark, relight lamps, burn a Wisp, plant a lamp across a gap, watch a Snuffer cut your chain and mend it, close a loop, save a house, take a card, refill your oil, see off a small surge and hold the beacon. You cannot die in it.',
      'It plays by itself the first time you press Play, you can skip it at any time (Skip, or Esc and then Skip tutorial), and the new Tutorial button on the title screen plays it again.',
      'It is still a preview: add #flags=firstRound to the game\'s address to try it. Without that, nothing changes.',
    ],
  },
  {
    v: 'v8.9.5', date: '2026-12-23', title: 'Hear it coming',
    notes: [
      'The low-oil heartbeat was too deep for most speakers and headsets. It now has an audible beat on top that quickens as your oil runs out, and under 10 oil your lantern starts to gutter while the music and ambience dip so you can hear it.',
      'Getting hit and getting a kill no longer sound alike. A hit is a sharp slap with a hissed breath and chinking lantern glass. Every kill now ends on a short bright ping.',
    ],
  },
  {
    v: 'v8.9.4-ptr.7', date: '2026-12-21', title: 'The Keeper\'s lantern',
    notes: [
      'The Keeper holds a new lantern: a grimy copper oil tank with filler caps, a flask emblem and the heat gauge facing you, a clear bulb globe in a bowed brass cage, and a layered vented cap of dark, oily brass.',
      'The same gloved hand as the Lamplighter, in redder leather, with a ribbed knit cuff under a padded olive waxed-canvas sleeve with a buttoned strap.',
      'The Keeper\'s steady globe glows softer, so the lantern still reads by the Hearth. The Arc-wright and Tinkerer keep their current lanterns for now.',
    ],
  },
  {
    v: 'v8.9.4-ptr.6', date: '2026-12-21', title: 'The Lamplighter\'s hand',
    notes: [
      'The Lamplighter holds a new lantern: blackened riveted iron, an amber glass chimney, weathered brass and a printed heat gauge facing you. It is lit by the moon, the street lamps and its own flame, and its roof shades your hand.',
      'A real gloved hand: stitched dark leather on an anatomical hand whose fingers and thumb close round the handle, in a fitted wool coat cuff with thin brass trim.',
      'The other classes keep their current lanterns for now.',
    ],
  },
  {
    v: 'v8.9.4-ptr.5', date: '2026-12-21', title: 'Moon and lampposts',
    notes: [
      'Every street lamp is now the Arc Beacon from the model gallery: an iron post with brass piping, a gauge and a glass lantern. The small light inside still shows whether it is lit, dead, burning dim or down to embers, and the lamps work exactly as before.',
      'A real night sky: a bright moon in the direction the moonlight and shadows come from, drifting clouds that turn silver near it, stars in the clear sky, and a warm glow of gaslight above the rooftops.',
      'The city beyond the district, the smog and the chimney smoke are lit by the same moon. The smoke is soft now and glows warm over lived-in homes.',
    ],
  },
  {
    v: 'v8.9.4-ptr.4', date: '2026-12-21', title: 'Glass and soot',
    notes: [
      'Windows are real glass now: dark panes catch the glint of nearby lamps, and saved houses glow warm from inside, brightest in the middle of the room. Frames, doors and boarded windows are timber lit by the lamps around them.',
      'The Murk are lit by the same lights as the street, but stay soot-dark. Their edges still tell you where they stand: cold teal in the dark, amber in the light, white-hot when Blazing.',
      'Eyes, weak points, wind-ups and hit flashes are unchanged, so every attack reads as before.',
    ],
  },
  {
    v: 'v8.9.4-ptr.3', date: '2026-12-21', title: 'Real light',
    notes: [
      'The streets and houses now have real cobbles and brick, lit by the actual lights in the game: your lantern, every lamp you plant, the Hearth and the beacon, plus moonlight with shadows.',
      'The light rules are unchanged. A Lit area still glows warm across its whole ring, Dim ground glows faintly, and Dark ground is moonlit and covered by the teal smog of the Murk. The dashed rings still mark every edge.',
      'Windows, enemies, the sky and your arm keep the old look for now; they come next. Add #flags=-pbr to the address to compare with the old look.',
    ],
  },
  {
    v: 'v8.9.4-ptr.2', date: '2026-12-21', title: 'Harbour test',
    notes: [
      'New test: a walkable harbour street at night (harbour.html, also linked from the model gallery). Brick houses, wet cobbles, a stone quay, timber piers, crates and barrels, made in Blender with realistic materials and lit by wall lamps, lit windows, moonlight and your own lantern.',
      'Walk it with WASD and the mouse (click to look), or press G to fly. Buttons switch night and dusk, fog, bloom, shadows, and a game-style display to compare against.',
      'No enemies or gameplay there: it is only to judge the look. Send feedback from the page.',
    ],
  },
  {
    v: 'v8.9.4-ptr.1', date: '2026-12-21', title: 'Test realm opens',
    notes: [
      'This is the PTR, the public test realm: a separate copy of the game for trying out a more realistic, grounded look before it reaches the main game. Things here may be rough, slow or change without warning.',
      'Your progress, settings and co-op rooms here are separate from the main game.',
      'First test: the Arc Beacon, a detailed model with realistic metal, brass and glass, in the model gallery (view 6).',
    ],
  },
  {
    v: 'v8.9.4', date: '2026-12-21', title: 'Pools of light',
    notes: [
      'Lit ground is warm stone now, not flat yellow: it glows amber toward each light, in pools round lamps, the Hearth and your own feet. Lit, Dim and Dark keep their own brightness and dashed rings.',
    ],
  },
  {
    v: 'v8.9.3', date: '2026-12-21', title: 'Steady hand',
    notes: [
      'Your first-person arm is new: a gloved hand closed round the lantern\'s wooden grip, thumb toward you, the forearm coming in from the side in a folded coat sleeve. The lantern\'s glow catches the edges of your glove and sleeve and dims with it as your oil runs low.',
      'The lantern now hangs turned in your hand so the heat gauge faces you.',
    ],
  },
  {
    v: 'v8.9.2', date: '2026-12-21', title: 'Glow',
    notes: [
      'Light now glows: street lamps, lantern glass, lit windows, the Hearth and your beam bleed soft halos into the night instead of stopping at a hard edge, and the whole picture is graded toward teal shadows and amber light. (Add #flags=-post to the address to see it without.)',
      'Fixed: a rare speck of corrupt colour at the tip of a lantern beam.',
    ],
  },
  {
    v: 'v8.9.1', date: '2026-12-21', title: 'In hand',
    notes: [
      `Your own lantern, in first person, is new for every class: the Lamplighter's carriage lantern has leaded diamond panes, the Keeper's glass globe sits in a wire guard, the Arc-wright's bulb crackles inside a copper coil and the ${TK}'s caged lantern turns its gear. You can see the flame through the glass now, held in a gloved fist with your class's cuff, and drawn a little larger.`,
    ],
  },
  {
    v: 'v8.9', date: '2026-12-21', title: 'Back to the Hearth',
    notes: [
      'The Hearth never runs dry: it always fills you to full. Saved houses refill their own oil in about a minute (was nearly two).',
      'The Lamp-Eater gets much tougher with more players: half again its health for each extra lamplighter.',
      'Tinkerer: hold E on your own Snap Trap or Decoy Lamp to pick it back up and get part of its cooldown back.',
      'Pause menu: Main menu (asks first). In co-op the host leaving ends the game for everyone; anyone else leaving just drops out.',
      'Co-op: hold C to read your offered cards large in the middle of the screen while you keep playing. 1, 2 or 3 still pick.',
      'A bigger minimap (Small / Large in the pause menu), and the big map no longer covers your teammates\' oil bars.',
      'Low oil now sounds like a slow heartbeat that quickens as you run dry, instead of the whine and pops.',
    ],
  },
  {
    v: 'v8.8.6', date: '2026-12-21', title: 'Fresh coats',
    notes: [
      'Your lamplighters have new bodies: tailored greatcoats with lit double-breasted buttons, turned-up collars, proper boots and gloves. The Keeper wears a trimmed hood and bell cape with a vial bandolier, the Lamplighter a flared stovepipe hat and goggles with a hooked lighting pole, the Arc-wright a layered pauldron and battery pack, and the Tinkerer a work apron under a spool-and-antenna rig.',
    ],
  },
  {
    v: 'v8.8.5', date: '2026-12-21', title: 'The glutton',
    notes: [
      'The Lamp-Eater has a new body: a hulking coal-hided brute with embers cracking through its hide, a cage of bone ribs gripping its glowing core, a split jaw lined with teeth and broken lamp posts grown into its arms. The swallowed lamps on its back still show how much health it has left.',
    ],
  },
  {
    v: 'v8.8.4', date: '2026-12-21', title: 'The drowned flame',
    notes: [
      'The Wisp has a new body: a cracked skull glowing through a cold flame of smoke, a ragged collar, dripping strands under its jaw and three twisting tails. Its eyes still merge into one bright slit and its tails still fan into a crown just before it lunges.',
    ],
  },
  {
    v: 'v8.8.3', date: '2026-12-21', title: 'The verger returns',
    notes: [
      'The Snuffer has a new body: a stooped verger in a pleated robe and ragged cape, a pointed hood with only its eyes showing, long pale fingers on a staff, and a candle-snuffer cone where the bell was. The stolen light still crawls up its staff, so you can see a lamp being drunk.',
    ],
  },
  {
    v: 'v8.8.2', date: '2026-12-21', title: 'The Gloam gets heavier',
    notes: [
      'The Gloam has a new body: a hunched sack of coal with embers glowing through cracks in its hide, two glowing flues on its back and hooked talons. Its glowing eyes, chest grille and arms-up wind-up still tell you when it is about to slam.',
    ],
  },
  {
    v: 'v8.8.1', date: '2026-12-21', title: 'Sound where it happens',
    notes: [
      'Co-op: sounds now come from where they happen. A teammate relighting a lamp or fighting Murk across the map is faint or silent for you, and nearby sounds come from the right side.',
      'Team-wide alerts (cards ready, surges, houses saved or lost, the beacon, dawn) still play for everyone.',
    ],
  },
  {
    v: 'v8.8', date: '2026-12-21', title: 'New faces in the dark',
    notes: [
      'New models for every Murk creature and every lamplighter, and each class holds its own lantern. (Add #flags=-newModels to the address to see the old ones.)',
      'Blazing is back with your lantern: stand in a lamp\'s bright light and your own lantern makes it Blazing. Where two placed lights overlap, oil also refills faster, up to 3/4.',
      'The Hearth refills you twice as fast. Every station shows how much oil it has left: a column of glowing cells by the door.',
      'Fog of war: houses appear on the map only once someone has found them.',
      'Cards say exactly what they do, with the numbers for each level, and whether they help ONLY YOU or the WHOLE TEAM. Your card list is grouped the same way, in the pause menu, on the Tab screen and at the end of a run.',
      'Co-op: while you are down you watch a teammate (click to switch, V for your own view).',
      'Difficulty: solo has a little fewer Murk; co-op has a few more, a little tougher, per extra player.',
      'Music style: Ambient (new default: wind, creaks, drones that swell when danger is near), Full (the old score) or Off. The wind is louder and creepier, and the music no longer goes quiet when the game stutters.',
      'Fixed Snuffers getting stuck inside houses or pacing between lamps.',
      'The kill rule option is gone (the beam finishes Murk anywhere, as before). The text on the bottom bar no longer overlaps on smaller screens. New questions in Send feedback.',
    ],
  },
  {
    v: 'v8.7', date: '2026-12-20', title: `The ${TK}`,
    notes: [
      `New class: the ${TK}, the fixer. Cheap repairs: relighting a lamp that was lit earlier tonight costs 10 oil and is 40% faster, restoring an ember is free, and it picks up its own lamps fast.`,
      'Snap Trap: throw a trap; the first Murk to step on it is pinned in place for a few seconds and hurt. Traps only work in connected Lit light (grey means cold), and pin longer in Blazing light.',
      'Splice: shoot a brass wire from the chain to a cut-off lamp to reconnect it for a while.',
      'Decoy Lamp: a clockwork fake lamp that Snuffers, nearby surges and the Lamp-Eater go for first. It bursts when snuffed.',
      `Two new lamps (the Spring Lamp's steam puff shoves Murk out; the rare Tripwire Post stuns Murk that cross its wire) and five new ${TK} cards.`,
      `Co-op: 4 players can now each pick a different class.`,
      'Three new cards for every class: Fleet Boots (faster sprint), Oilskin Tank (more oil) and Wide Lens (a wider beam).',
      'Co-op: the ember bar needs a little less per extra player, so bigger teams still get plenty of cards.',
    ],
  },
  {
    v: 'v8.6.1', date: '2026-12-20', title: 'Sound fix',
    notes: [
      'Fixed a bug where all sound effects and alerts (including "cards ready") could stop for the rest of a run after a busy fight.',
    ],
  },
  {
    v: 'v8.6', date: '2026-12-20', title: 'Cards ready',
    notes: [
      'A full ember bar is easier to notice: a louder rising chime with a bell, a warm flash on the screen, and a reminder if you are out of the light.',
    ],
  },
  {
    v: 'v8.5', date: '2026-12-20', title: 'Easier to read',
    notes: [
      'Solo: a new hand of cards pauses the night until you pick one (or press X for later). The cards show large in the middle of the screen with their full text.',
      'Co-op: bigger card text, and you can hover a card to enlarge it.',
      'All cards: a list of every card and what it does at each level, from the title screen or the pause menu.',
      'Embers pull in from 4 m instead of 2.4 m.',
      'Snuffers come later and build up more slowly: none for the first 3 minutes of night 1, and only one at a time on night 1.',
      'A lamp or house being snuffed blinks red on the minimap, with a message if it\'s far from you.',
      'Loopwright now shows when it fires: a ring of fire on the loop, a message and a chime.',
    ],
  },
  {
    v: 'v8.4', date: '2026-12-20', title: 'Quieter streets',
    notes: [
      'The walking music is now a slow, uneasy background instead of changing every time you step in or out of light.',
      'Less melody, slower chords, more drone, distant bells. Surges, the beacon, the boss and dawn still change the music.',
      'Patch notes: this screen. It opens once after each update, or any time from "What\'s new" on the title screen.',
    ],
  },
  {
    v: 'v8.3', date: '2026-12-20', title: 'A city worth saving',
    notes: [
      'New art: rooflines, chimneys with smoke, ornate street lamps, a skyline, street props.',
      'Music: a full score that follows the night. It has its own Music slider next to Volume.',
    ],
  },
  {
    v: 'v8.2', date: '2026-12-20', title: 'Classes and cards',
    notes: [
      'Pick a class: Keeper (medic), Lamplighter (builder) or Arc-wright (fighter). In co-op, each player takes a different one.',
      'New keys: Q and F use abilities, Space jumps, right mouse plants a lamp, hold Tab to see the team.',
      'Ember bar: relighting a lamp or saving a house for the first time drops embers. Fill the bar to get 3 cards; press 1, 2 or 3 while standing in connected light.',
      'Cards level up to III and are tagged YOU or TEAM. Nine abilities, three per class, two slots.',
      'Each class plants its own lamp; rare cards add a second kind. R switches between them.',
      'Hold E on your own lamp to pick it back up (not with Murk nearby).',
      'Lights no longer link through buildings.',
      'Blazing needs two placed lights overlapping (lanterns don\'t count). Lit light now does double damage.',
    ],
  },
  {
    v: 'v8.1', date: '2026-12-19', title: 'Small fixes',
    notes: [
      'The oil gauge stays faintly visible at all times.',
      'The Hearth\'s refill area is much bigger.',
      'The version shows on the title and pause screens, and in feedback reports.',
    ],
  },
  {
    v: 'v8', date: '2026-12-19', title: 'The dark bites back',
    notes: [
      'Oil no longer refills everywhere: light only stops the drain. Lit light trickles you back to half.',
      'Refill at the Hearth, at saved houses, and at the beacon during the stand.',
      'The dark is darker, and things wait at the edge of your light.',
      'Lamps cut off from the chain burn down to embers; tap E to restore one.',
    ],
  },
  {
    v: 'v7', date: '2026-12-18', title: 'Online co-op',
    notes: [
      'Host a game and share the 5-letter code (or the invite link). Up to 4 players.',
      'At 0 oil you gutter: a teammate holds E on you to revive you.',
    ],
  },
];
