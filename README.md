# Records

## Run the dashboard locally

Install dependencies with `npm install`, then run `npm run dev`. Open
http://127.0.0.1:5173 in your browser. The local API runs alongside the
development server and writes changes directly to the JSON files in `Games`.

Game edits save to the JSON files automatically. A save indicator in the header
shows whether data is saving, saved, or could not be saved. Use **Commit data**
to commit and push the JSON to GitHub. If another device changes the data while
you are editing, Records offers to load the latest data or keep your changes.
`Games/games-ranked.json` stores a `games` array. Each uniquely named title can
have one or more playthroughs with status, platform, acquisition, and dates
saved per run, plus an independent backlog item. A title can therefore appear
in both its playthrough section and Backlog. Backlog items store their platform
and acquisition selections, plus an optional single-line note. Starting a
playthrough from the backlog removes that backlog item, with its platform,
acquisition and note values carried into the new run. The optional 1–10 rating
belongs to the title and requires at least one completed run. Completed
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

## Unraid hosting

See the separate [Unraid hosting guide](UNRAID.md) for container setup,
credentials, automatic updates, and maintenance.

## Roadmap

See [ROADMAP.md](ROADMAP.md) for deliberate future work and current design
decisions.

## Checks

Run `npm test` for the server, storage, validation, API and library action
tests, `npm run validate` to validate the game data against its schema,
`npm run format:check` to check formatting, and `npm run build` to type-check
and build the web app. GitHub Actions runs all four checks on pushes and pull
requests.
