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

## LAN hosting and automatic updates

For an always-on Unraid installation, bind the server to the Unraid LAN address
and start it with Node. For example:

```text
HOST=0.0.0.0 PORT=4179 npm start
```

Configure the service with environment variables from a file outside the Git
repository. Do not add credentials or private keys to `Games` or commit them.

The hosted configuration requires both authentication variables and all three
GitHub App variables:

```text
RECORDS_USERNAME=myname
RECORDS_PASSWORD_HASH=scrypt$<salt hex>$<hash hex>
GITHUB_APP_ID=<app id>
GITHUB_APP_INSTALLATION_ID=<installation id>
GITHUB_APP_PRIVATE_KEY_PATH=/mnt/user/appdata/records/github-app.pem
```

Create a password hash from a shell outside the repository:

```text
npm run hash-password -- 'replace-with-a-strong-password'
```

Create a GitHub App owned by your account or
organisation, grant it read/write access to this repository's Contents
permission, and install it on the repository. Store the App private key outside
the repository.

Any missing or partially configured hosted variable is invalid and the
server will not start:

```text
RECORDS_GIT_AUTHOR_NAME=<your GitHub name>
RECORDS_GIT_AUTHOR_EMAIL=<your GitHub noreply address>
```

Every update check fetches `origin/main`. JSON-only changes are loaded into the
running app. Application changes are installed, rebuilt, and followed by a
detached replacement process starting the rebuilt server. GitHub main remains
the source of truth. If local JSON differs from origin/main, an origin update
discards local JSON changes and reloads the latest JSON from GitHub main.

## Checks

Run `npm test` for validation and storage tests, `npm run validate` to validate
the game data against its schema, `npm run format:check` to check formatting,
and `npm run build` to type-check and build the web app. GitHub Actions runs all
four checks on pushes and pull requests.
