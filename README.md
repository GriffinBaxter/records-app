# Records

## Run the dashboard locally

Install dependencies with `npm install`, then run `npm run dev`. Open
http://127.0.0.1:5173 in your browser. The local API runs alongside the
development server and writes approved changes directly to the JSON files in
`Games`.

Game edits are staged in the interface until **Save to JSON** is pressed.
`Games/games-ranked.json` stores a `games` array. Each uniquely named title can
have one or more playthroughs with status, platform, acquisition, and dates
saved per run, plus an independent backlog item. A title can therefore appear
in both its playthrough section and Backlog. Backlog items store their platform
and acquisition selections, plus an optional single-line note. Starting a
playthrough does not remove that backlog item or its note. The optional 1–10
rating belongs to the title and requires at least one completed run. Completed
titles are ranked with the favourite first, and backlog items are ranked with
the next game to play first. Their positions are stored as per-title ranks, so
every completed title and backlog item must have its corresponding rank. The
`games` array order is not significant. In-progress and abandoned entries
remain date-sorted. Platform and acquisition keys are stored on
playthroughs or backlog items; their display labels are in
`Games/game-options.json`.

When a title is renamed to a name already in use, the app offers a separate
merge review. The existing title remains canonical, and no records are
combined until the review is confirmed. Playthroughs are retained without
deduplication. Backlog selections are combined, and conflicting ratings or
notes are resolved in the review.

For a production-style local run, use `npm run build` followed by `npm start`.
The server listens on `127.0.0.1:3001` by default. Set `HOST` and `PORT` to
change the bind address and port when needed.

## Host on Unraid

Clone this repository to a persistent folder on Unraid, then use Docker Compose
Manager to add a project/stack from the repository's `docker-compose.yml`.
Build and start the stack in the plugin. The app is available on port `4179`,
for example `http://<unraid-server-address>:4179` on your local network.

The container serves the built dashboard and API together. Its host port `4179`
maps to port `3001` inside the container; the `Games` folder is mounted
separately so changes made in the dashboard persist across container rebuilds.

The **Download data ZIP** button saves pending game edits, then downloads
timestamped full snapshots of both JSON files under their `Games/` paths.
Extract the ZIP into your PC checkout and review `git diff` before committing;
reconcile any independent PC edits to those files first because the archive
contains complete replacements, not a Git merge.

To update the app after pulling newer repository code onto Unraid, rebuild and
recreate the project in Docker Compose Manager.

## Checks

Run `npm test` for validation and storage tests, `npm run validate` to validate
the game data against its schema, `npm run format:check` to check formatting,
and `npm run build` to type-check and build the web app. GitHub Actions runs all
four checks on pushes and pull requests.
