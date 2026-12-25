# Music brief: The Lamplighters

A brief for recorded music: from an AI music tool, a composer, or public-domain recordings. The game will blend these
tracks as the night changes, the way it already does with the synthesised score. Until the tracks exist, the
synthesised score (restyled in v8.18) plays, and it stays as the fallback.

## The game in one paragraph
A first-person co-op game set in a gaslit Victorian city (think 1880s London: fog, cobbles, terraced houses, canals,
iron lamp posts). A living darkness, the Murk, has swallowed the streets. You are lamplighters: you relight street lamps
into a chain of light, save households, and burn the Murk with your lantern. Nights are tense and foggy; dawn is relief.

## The sound we want
- **Period:** Victorian parlour and street music. Harmonium / reed organ, barrel organ, hand-bells and church bells,
  a solo violin or cello, pizzicato strings, a small string section at most, music box for small moments.
- **Mood:** fog and melancholy first, period colour second. Never cheesy or comic. Never modern cinematic (no
  hybrid synth braams, no trailer drums, no electronic beats).
- **Harmony:** hymn-like and parlour-song chord progressions, diminished sevenths for menace, plagal "Amen" cadences.

## Technical rules (all tracks)
These matter more than anything else: they let the game blend tracks without clashes.

| | |
| --- | --- |
| Key | **A minor** (home). Dawn and Victory in **C major** (same notes, relative major). |
| Tempo | **72 BPM**, steady, no tempo changes (except the Lose sting, which may slow down). |
| Meter | 3/4 for Title and Calm; 4/4 for Tension, Surge, Boss. |
| Loops | Loops must loop seamlessly: no fade-in, no fade-out, no reverb tail cut off at the end. Length a whole number of bars (Calm: 32 bars of 3/4 = 80 s; others 16–32 bars). |
| Stings | One-shots: a clean start, may ring out at the end. |
| Format | WAV, 48 kHz, 24-bit (or 44.1/16 if that is what the tool gives), stereo. |
| Loudness | Around −18 LUFS integrated, peaks below −1 dBFS. Calm and Ambient quieter than Surge and Boss. |
| Vocals | None (a wordless distant choir is OK only for Boss). |

If the tool can't hold an exact tempo or key, keep the key above everything else, and tell me the real tempo: I can
time the blends to it.

## Track list
Priority order: if you only make three, make 1, 2 and 4.

| # | Name | Type | Length | When it plays |
| --- | --- | --- | --- | --- |
| 1 | `calm` | loop, 3/4 | ~80 s | Walking the streets, lamps lit, no immediate danger |
| 2 | `tension` | loop, 4/4 | ~60 s | Murk close by, low oil, a lamp cut off |
| 3 | `title` | loop, 3/4 | ~60 s | Title screen and the dawn card screen |
| 4 | `surge` | loop, 4/4 | ~40 s | A surge wave attacking the lamps (about 30–60 s at a time) |
| 5 | `boss` | loop, 4/4 | ~60 s | The Lamp-Eater on the last night |
| 6 | `ambient` | loop, free | ~90 s | The default "Ambient" music setting: almost no melody |
| 7 | `dawn` | sting | 10–15 s | A night is survived |
| 8 | `victory` | sting | 15–20 s | The whole run is won |
| 9 | `lose` | sting | 6–10 s | The run is lost |
| 10 | `houseSaved` | sting | 3–5 s | A household is saved |

## Prompts for an AI music tool
Paste one per track. Add the tool's own settings for instrumental, key and BPM if it has them.

1. **calm**: Instrumental, A minor, 72 BPM, 3/4 waltz time. A slow, melancholy Victorian street waltz played on a
   distant barrel organ over a soft harmonium, with occasional far-off hand-bells. Foggy gaslit night, quiet and
   lonely but not threatening. Seamless loop, no intro, no ending.
2. **tension**: Instrumental, A minor, 72 BPM, 4/4. A solo cello and a quiet harmonium, sparse pizzicato strings,
   uneasy diminished-seventh chords, a low pulse. Something is moving in the fog. Victorian, restrained, no drums.
   Seamless loop.
3. **title**: Instrumental, A minor, 72 BPM, 3/4. A gentle, nostalgic Victorian parlour waltz: harmonium and solo
   violin, a music box answering the melody, ending each phrase on a soft church-bell. Warm but sad. Seamless loop.
4. **surge**: Instrumental, A minor, 72 BPM, 4/4. Driving low strings in eighth notes, a dark reed organ with pedal
   tones, urgent diminished chords, tolling bells. A wave of darkness attacking a gaslit street. Period orchestration
   only, no modern percussion. Seamless loop.
5. **boss**: Instrumental, A minor, 72 BPM, 4/4. A heavy church organ with deep pedal notes, low strings and a wordless
   distant choir, slow and menacing; a great beast drinking the city's lamps. Victorian gothic, no modern drums.
   Seamless loop.
6. **ambient**: Instrumental, A minor, very slow, no clear beat. Harmonium drones and slow hymn-like chords, very
   distant bells, wind in empty streets, now and then a faint barrel-organ fragment far away. Minimal melody.
   Seamless loop.
7. **dawn**: Instrumental, C major, 72 BPM. A short, warm hymn-like chorale on harmonium and strings with church bells,
   like sunrise after a long night. 12 seconds, clean start, rings out at the end.
8. **victory**: Instrumental, C major, 72 BPM. A triumphant but dignified Victorian hymn on organ, strings and a peal of
   church bells. 18 seconds, clean start, rings out.
9. **lose**: Instrumental, A minor. A barrel-organ phrase that slows down and goes out of tune as it winds down, then
   a single low bell. 8 seconds.
10. **houseSaved**: Instrumental, C major. A short, bright music-box and hand-bell flourish, rising. 4 seconds.

Don't name living composers or bands in the prompts: it can make the output too close to their work.

## Licence checklist (the game is meant to be sold)
- [ ] The tool's terms give you **commercial rights** to what it makes on your plan (often paid plans only).
- [ ] Save a screenshot or copy of the terms on the day you make the tracks, and note the plan you were on.
- [ ] Public-domain pieces: the **composition** may be free, but the **recording** usually isn't. Only use recordings
      released as CC0 / public domain, or ask me to synthesise the piece from the sheet music.
- [ ] A composer: get a written licence (or buyout) that covers selling the game, trailers and streaming.

## Delivery
Put the files in `probe/web/music/` on the `lamplighters` branch, or upload them to a Claude session, named as in the
track list (`calm.wav`, `tension.wav`, ...). I'll convert them to small MP3s the way the sound effects were done
(`probe/tools/sfx/`), build the blending player behind a feature flag, and keep the synthesised score as the fallback.
