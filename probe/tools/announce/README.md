# Deploy announcer (Discord)

Every push to `gh-pages` runs a GitHub Action that posts the new version and its changelog notes to Discord
`#announcements` through the repository secret `DISCORD_WEBHOOK_URL`.

- Main deploys (`Deploy v… (sha)`, from `npm run deploy -- --push`): notes from `src/core/changelog.js`, link to the game.
- PTR deploys (`Deploy PTR v…-ptr.N (sha)`): notes from `ptr/src/core/changelog.js`, marked "test build", link to `/ptr/`.
- Other gh-pages commits post nothing (a message containing "announcer" posts a short test line).
- A gh-pages commit whose message contains "announce backlog" posts every changelog entry so far (main, then PTR).

The workflow has to live on `gh-pages` (a push runs the workflow file in the pushed commit). The files there are
`.github/workflows/announce.yml` and `.github/announce.mjs`, copied from this folder. `deploy.js` keeps top-level folders
it doesn't build, so they survive deploys. To change them, edit here, then copy both onto gh-pages in one commit whose
message contains "announcer" (that run posts a test line).

Check a message without posting (from a gh-pages checkout):
`COMMIT_MSG="Deploy v8.9.5 (abc1234)" DRY_RUN=1 node .github/announce.mjs`
