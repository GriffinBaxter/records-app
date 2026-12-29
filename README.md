# Records

A single-user game library. Records tracks what you have played, what you are
playing and what is next, ranks completed titles and keeps a backlog. Records
reads and writes JSON files in a data directory, so the data is yours to version
and edit.

## Screenshots

![The Now view showing games in progress, the backlog queue and recently finished titles](docs/screenshots/now.png)

![The library Completed ranking and the detail panel open](docs/screenshots/library.png)

![The library Activity timeline with dated playthrough events and the detail panel open](docs/screenshots/activity.png)

![The statistics view with library totals and completion pace](docs/screenshots/stats.png)

The screenshots use the demo library in `fixtures/demo`. Copy that directory to
a working directory and set `RECORDS_DATA_DIR` to it when reproducing them.

## Run locally

Requires Node 26 or later.

```bash
npm install
npm run dev
```

Open http://127.0.0.1:5173. The API runs alongside the development server.

The data directory defaults to `records-data` beside the application checkout,
and Records creates it with empty files on first run. To use a directory
elsewhere, set `RECORDS_DATA_DIR`, for example in a `.env` file:

```bash
RECORDS_DATA_DIR=/srv/records
```

Relative paths resolve against the working directory.

For a production-style run:

```bash
npm run build
npm start
```

The server listens on `127.0.0.1:3001`. Set `HOST` and `PORT` to change the bind
address and port.

## Using Records

- **Saving.** Edits save automatically. The header shows whether data is
  saving, saved or could not be saved.
- **Conflict handling.** If another device changes the data while you are
  editing, Records offers to load the latest data or keep your changes.
- **GitHub.** When the GitHub App variables are set and the data directory is
  inside a Git repository, **Commit data** shows an annotated JSON diff with
  readable labels, then commits and pushes it. Invalid data files block the
  commit and list the validation errors. **Reset JSON** discards uncommitted
  changes and restores the data files from local `main`, and works without the
  GitHub App whenever the data directory is inside a Git repository. Without the
  GitHub App, **Commit data** and automatic data updates are unavailable.
- **History.** **History** scrubs the committed versions of
  `games-ranked.json` and lists the titles that changed between them. It reads
  the data directory's Git log, so it works without the GitHub App. The newest
  point is your working copy when it differs from the last commit. The timeline
  stops before the first commit that no longer validates against the current
  data format, and reads at most 500 versions.
- **Now.** The home view shows games in progress, the next five backlog titles
  and the five most recently finished games.
- **Library.** Activity opens on a dated timeline built from playthrough dates:
  Started, Finished and Set aside events, newest first and grouped by year.
  Playing, Backlog, Completed and Abandoned are focused collection tabs with
  search, platform or source filters and per-collection sorts. Each row shows a
  badge for every status a game has; click a badge to open that collection with
  the game selected. Backlog games with no dated activity are noted under the
  timeline with a link to Backlog.
- **Paths.** Views have direct URLs: `/`, `/library`, `/library/playing`,
  `/library/backlog`, `/library/completed`, `/library/abandoned` and `/stats`.
  Search, filters, sort and the selected game are kept in the query string, so
  reloading or browser back and forward restores the view.
- **Rank bands.** Completed and backlog ranks are grouped into named bands,
  such as Next up and Shortlist. Click a rank to move a game, and the ranks
  between shift.
- **Detail panel.** Selecting a game opens its record beside the index on
  desktop, or as a sheet on mobile. Title, rating, rank and backlog notes are
  editable there. Playthroughs open the existing editor.
- **Backlog.** Starting a playthrough from the backlog removes the backlog item
  and carries its platform, acquisition and note into the new run.
- **Ratings.** An optional 1–10 rating belongs to the title and needs at least
  one completed playthrough.
- **Renames.** Renaming a title to a name already in use opens a separate merge
  review. The existing title stays canonical and nothing is combined until you
  confirm. Playthroughs are kept without deduplication, backlog selections are
  combined, and conflicting ratings or notes are resolved in the review.
- **Stats.** The statistics page at `/stats` shows completion pace, platform
  and source spread, ratings, rank against rating, time to finish and backlog
  depth. It reads your draft, so unsaved edits appear immediately.
- **Options.** **Manage options** edits platform and acquisition display labels.
  Lists sort alphabetically or by use. An option can only be deleted when no
  game uses it.

## Data files

The data directory holds two files:

- `games-ranked.json` holds your games, their playthroughs, ratings, dates,
  notes and the completed and backlog rankings.
- `game-options.json` holds the platform and acquisition choices used by
  playthroughs and backlog items.

Both files are plain JSON, so you can edit them by hand and keep them in Git.
Their schemas live in `schema/`.

## Configuration

| Variable                      | Purpose                                                                                       |
| ----------------------------- | --------------------------------------------------------------------------------------------- |
| `HOST`                        | Bind address. Defaults to `127.0.0.1`.                                                        |
| `PORT`                        | Port. Defaults to `3001`.                                                                     |
| `RECORDS_APP_ROOT`            | Application checkout. Defaults to the working directory.                                      |
| `RECORDS_DATA_DIR`            | Directory holding the JSON files. Defaults to `records-data` beside the application checkout. |
| `RECORDS_USERNAME`            | Sign-in username.                                                                             |
| `RECORDS_PASSWORD_HASH`       | Hash from `npm run hash-password`.                                                            |
| `GITHUB_APP_ID`               | GitHub App ID, set with the two variables below.                                              |
| `GITHUB_APP_INSTALLATION_ID`  | GitHub App installation ID.                                                                   |
| `GITHUB_APP_PRIVATE_KEY_PATH` | Path to the App's private key.                                                                |
| `RECORDS_GIT_AUTHOR_NAME`     | Commit author name. Defaults to `Records App`.                                                |
| `RECORDS_GIT_AUTHOR_EMAIL`    | Commit author email.                                                                          |
| `RECORDS_APP_UPDATE`          | Set to `1` to pull, rebuild and hand off to the application from `origin/main`.               |

## Hosting

See the [Unraid hosting guide](UNRAID.md) for container setup, credentials,
automatic updates and maintenance.

## Design decisions

- When the data directory is a Git checkout, its `main` is authoritative.
  Uncommitted JSON can be discarded when an origin update is applied. This is
  intentional for this single-user setup.
- The default data directory sits beside the application checkout rather than
  inside it, so the application repository never holds game data.
- Records is single-user and does not manage multiple accounts.
- GitHub integration is optional. Without it the server reads and writes local
  files, automatic data updates and **Commit data** are unavailable, and
  **History** and **Reset JSON** still work when the data directory is inside a
  Git checkout.
- Sign-in uses a signed cookie keyed from the password hash, so sessions survive
  restarts. Signing out clears the browser's cookie only. Changing the password
  ends every session, which is the way to revoke access on another device.
- Dates render in a compact form in Activity rows and on the Now page, such as
  `Jun 27–28` or `2025–2026`, while the detail panel, editors and JSON use the
  stored value, such as `2025/2026`.
- Rank bands are derived from the stored ranks in code. Moving a game keeps the
  existing contiguous rank order and adds no band data to the JSON.
- Ranking arrays are written one ID per line, so rank changes produce small Git
  diffs.

## Checks

| Command                | What it does                                                   |
| ---------------------- | -------------------------------------------------------------- |
| `npm test`             | Server, storage, validation, API and library tests             |
| `npm run validate`     | Validates fixtures and demo data against schemas and app rules |
| `npm run format:check` | Checks formatting                                              |
| `npm run build`        | Type-checks the server and builds the web app                  |

GitHub Actions runs all four on pushes to `main` and pull requests.

To validate data files outside the fixtures, pass schema and data paths:

```bash
npx tsx scripts/validate-json.ts schema/records.schema.json path/to/games-ranked.json
npx tsx scripts/validate-json.ts schema/catalog.schema.json path/to/game-options.json
```

Records validation also reads `game-options.json` from the same directory so it
can apply the app's semantic checks.
