# Records

## Run the dashboard locally

Install dependencies with `npm install`, then run `npm run dev`. Open
http://127.0.0.1:5173 in your browser. The local API runs alongside the
development server and writes approved changes directly to the JSON files in
`Games`.

Game edits are staged in the interface until **Save to JSON** is pressed.
`Games/games-ranked.json` stores a `games` array. Each uniquely named title is
either in the backlog with no playthroughs, or has one or more playthroughs
with status, platform, acquisition, and dates saved per run. Backlog titles
store their platform and acquisition selections until their first playthrough
is added. Completed-run notes belong to that run; the optional 1–10 rating
belongs to the title and requires at least one completed run. An abandoned
title can only have its single abandoned run. Completed-title order is the
ranking, with the favorite first; backlog order is also ranked, with the next
game to play first. Platform and acquisition keys are stored on playthroughs
or backlog titles; their display labels are in `Games/game-options.json`.

For a production-style local run, use `npm run build` followed by `npm start`.
The server listens on `127.0.0.1:3001` by default. Set `HOST` and `PORT` to
change the bind address and port when needed.

## Checks

Run `npm test` for validation and storage tests, `npm run validate` to validate
the game data against its schema, `npm run format:check` to check formatting,
and `npm run build` to type-check and build the web app. GitHub Actions runs all
four checks on pushes and pull requests.
