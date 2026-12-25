# Recorded sound effects for the web game (flag `sfx`)

`convert.mjs` turns the recorded sound effects made for the Godot build into the web game's files:
`probe/web/sfx/*.mp3`, `probe/web/sfx/loop/*.mp3` and `probe/web/sfx/manifest.json`. The game plays them through
`probe/web/src/audio/samples.js` when the `sfx` flag is on (`#flags=sfx`). The converted files are committed. The WAVs
are not: they live on the `godot` branch in Git LFS.

## Re-making the files

```
# from the main clone: fetch the WAVs (about 77 MB) without checking out the godot branch
git lfs fetch origin refs/remotes/origin/godot -I "godot/audio/override/**"
# extract them to a scratch folder (one way: git show <ref>:<path> | git lfs smudge > file)
mkdir -p /tmp/sfx-src/loop
git ls-tree -r --name-only origin/godot godot/audio/override/ | grep '\.wav$' | while read p; do
  git show "origin/godot:$p" | git lfs smudge > "/tmp/sfx-src/${p#godot/audio/override/}"; done
# convert (from probe/; needs ffmpeg with libmp3lame)
node tools/sfx/convert.mjs /tmp/sfx-src          # --q <0..9> sets LAME's VBR quality (default 5)
npm run test:sfx                                 # every file decodes, loops are seamless, every key is mapped
```

A new recording key also needs a line in `samples.js` (a handler, `KEYS_ELSEWHERE`, `BEDS` or `MURK`) or an entry
in `UNUSED`, or `tests/sfx.js` fails.

## What it does

- **Format: MP3**, mono (the four wide beds, wind, howl, whisper and choir, stay stereo), LAME VBR `-q:a 5`. 373
  files, 5.2 MB (`-q:a 7`: 3.8 MB; `-q:a 4`: 6.4 MB, over the 6 MB budget). MP3 decodes with `decodeAudioData` in every
  current browser: Chrome, Edge, Firefox (built-in decoder on every OS), Safari. Mono AAC in `.m4a` would be smaller
  at the same quality, but Firefox on Linux only decodes AAC through the system's ffmpeg, so it can fail there. Opus
  is not reliable in Safari's `decodeAudioData`.
- **One-shots:** silence under -60 dBFS is trimmed from the head (keeping 4 ms) and the tail (with a 10 ms fade). The
  trimmed head is written to the manifest as `lead` and played back as a delay, so sounds timed from their start keep
  their timing: the wind-ups (`telegraph_*_<n>`, padded at the front so they end on the swing) shrank from 158 s to 47 s
  of audio this way. Levels are untouched (no normalising): the Godot build levelled each recording to the synth
  sound it replaces.
- **Loops:** not trimmed. MP3 adds encoder and decoder delay at the start (about 1100 samples), and browsers differ
  on whether `decodeAudioData` removes it. So each loop file is the loop (N samples) followed by its first 8820
  samples again, and the game loops `[start, start + N)` with `start` = 4410 samples. That span is exactly one period of
  the loop for any decoder delay from -4410 to +4410 samples, so the loop is sample-exact in every browser without
  knowing the delay. `tests/sfx.js` checks the step across each seam against the signal's own steps.
- **Cache busting:** the manifest is fetched as `manifest.json?v=<VERSION>` and each file as `<file>?h=<the first 8
  hex digits of its SHA-1>`, written into the manifest here. The deploy script copies `sfx/` with the rest of
  `probe/web`, and its boot check fetches every file with `#flags=sfx`.
- **Not in Git LFS:** the repo's `.gitattributes` sends `*.mp3` to LFS, but GitHub Pages serves LFS files as pointer
  text and `git archive` (the deploy script) exports pointers too. `convert.mjs` writes `probe/web/sfx/.gitattributes`
  to keep these MP3s as plain blobs.
