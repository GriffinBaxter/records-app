# Records

A single-user game library. Records tracks what you have played, what you are
playing and what is next, ranks completed titles and keeps a backlog. Records
reads and writes JSON files in a data directory, so the data is yours to version
and edit.

## Screenshots

![The Now view showing games in progress, the backlog queue and recently finished titles](docs/screenshots/now.png)

![The library index with completed ranks and the detail panel open](docs/screenshots/library.png)

![The statistics view with library totals and completion pace](docs/screenshots/stats.png)

## Run locally

Requires Node 24 or later.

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
  inside a Git repository, **Commit data** reviews the JSON diff and commits and
  pushes it. **Reset JSON** discards uncommitted changes and restores the data
  from local `main`. Without them, both actions report that GitHub integration
  is not configured.
- **History.** **History** scrubs the committed versions of
  `games-ranked.json` and lists the titles that changed between them. It reads
  the data directory's Git log, so it works without the GitHub App. The newest
  point is your working copy when it differs from the last commit. The timeline
  stops before the first commit that no longer validates against the current
  data format, and reads at most 500 versions.
- **Now.** The home view shows games in progress, the next five backlog titles
  and the five most recently finished games.
- **Library.** One index with All, Playing, Backlog, Completed and Abandoned
  facets, plus search, platform or source filters and per-facet sorting.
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
- **Stats.** The topbar switch opens a statistics view for completion pace,
  platform and source spread, ratings, rank against rating, time to finish and
  backlog depth. It reads your draft, so unsaved edits appear immediately.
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

| Variable                      | Purpose                                                                                                                                                     |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HOST`                        | Bind address. Defaults to `127.0.0.1`.                                                                                                                      |
| `PORT`                        | Port. Defaults to `3001`.                                                                                                                                   |
| `RECORDS_APP_ROOT`            | Application checkout. Defaults to the working directory.                                                                                                    |
| `RECORDS_DATA_DIR`            | Directory holding the JSON files. Defaults to `records-data` beside the application checkout.                                                               |
| `RECORDS_DATA_REPO_ROOT`      | Git checkout that contains the data directory. Defaults to the data directory for the default data directory, or its parent when `RECORDS_DATA_DIR` is set. |
| `RECORDS_USERNAME`            | Sign-in username.                                                                                                                                           |
| `RECORDS_PASSWORD_HASH`       | Hash from `npm run hash-password`.                                                                                                                          |
| `GITHUB_APP_ID`               | GitHub App ID, set with the two variables below.                                                                                                            |
| `GITHUB_APP_INSTALLATION_ID`  | GitHub App installation ID.                                                                                                                                 |
| `GITHUB_APP_PRIVATE_KEY_PATH` | Path to the App's private key.                                                                                                                              |
| `RECORDS_GIT_AUTHOR_NAME`     | Commit author name. Defaults to `Records App`.                                                                                                              |
| `RECORDS_GIT_AUTHOR_EMAIL`    | Commit author email.                                                                                                                                        |
| `RECORDS_APP_UPDATE`          | Set to `1` to pull and rebuild the application from `origin/main`.                                                                                          |
| `RECORDS_APP_GIT_AUTH`        | Set to `app` to authenticate the application checkout with the GitHub App, for a private repository.                                                        |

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
- GitHub integration is optional. Without it the server runs from local files
  only, and the Git actions report that they are not configured.
- Sign-in uses a signed cookie keyed from the password hash, so sessions survive
  restarts. Signing out clears the browser's cookie only. Changing the password
  ends every session, which is the way to revoke access on another device.
- Date ranges render in stored form, such as `2025/2026`.
- Rank bands are derived from the stored ranks in code. Moving a game keeps the
  existing contiguous rank order and adds no band data to the JSON.

## Checks

| Command                | What it does                                       |
| ---------------------- | -------------------------------------------------- |
| `npm test`             | Server, storage, validation, API and library tests |
| `npm run validate`     | Validates the fixtures against both schemas        |
| `npm run format:check` | Checks formatting                                  |
| `npm run build`        | Type-checks the server and builds the web app      |

GitHub Actions runs all four on pushes and pull requests.

To validate a data file outside the fixture, point `ajv` at it directly:

```bash
npx ajv validate --spec=draft2020 -s schema/records.schema.json -d path/to/games-ranked.json
npx ajv validate --spec=draft2020 -s schema/catalog.schema.json -d path/to/game-options.json
```
