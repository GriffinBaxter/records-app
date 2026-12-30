# Records

A single-user game library for tracking what you have played, what you are
playing and what is next. It ranks completed titles and keeps a backlog, with
all data stored in plain JSON.

## Screenshots

![The Now view showing games in progress, backlog titles and recent finishes](docs/screenshots/now.png)

![The library Completed ranking with the game detail panel open](docs/screenshots/library.png)

![The library Activity timeline with dated events and the game detail panel open](docs/screenshots/activity.png)

![The Statistics view showing library totals and completion pace](docs/screenshots/stats.png)

The screenshots use the demo library in `fixtures/demo`.

## Run locally

Requires Node 26 or later.

```bash
npm install
npm run dev
```

Open http://127.0.0.1:5173.

Data is stored in `records-data` beside the checkout by default. To use another
directory, set `RECORDS_DATA_DIR`, for example in `.env`:

```bash
RECORDS_DATA_DIR=/srv/records
```

Relative paths resolve against the working directory.

For a production-style run:

```bash
npm run build
npm start
```

The server listens on `127.0.0.1:3001`. Set `HOST` and `PORT` to change that.

## Using Records

- **Now** shows games in progress, the next ten backlog titles and the latest
  ten finishes.
- **Library** has an Activity timeline plus Playing, Backlog, Completed and
  Abandoned collections with search, filters and sorting.
- **Edits** save automatically. Starting a playthrough from the backlog moves
  the game out of the backlog and carries over its platform, acquisition and
  note. A game can be rated from 1 to 10 once it has a completed playthrough.
- **Merges:** renaming a title to an existing name opens a merge review before
  anything is combined.
- **Stats** summarises completion pace, platforms and sources, ratings, ranks,
  finish times and backlog depth.
- **Manage options** edits the platform and acquisition choices available in
  the pickers. A choice can only be deleted when no game uses it.

## Data and Git

The data directory contains two files: `games-ranked.json` for titles,
playthroughs, ratings, dates and rankings, and `game-options.json` for platform
and acquisition choices. Both are plain JSON validated against `schema/`.

When the data directory is inside a Git repository, **History** shows its
committed versions and **Reset JSON** restores the files from local `main`. With
the GitHub App variables configured, **Commit data** commits and pushes changes
and the app can update itself from `origin/main`.

## Configuration

Set both `RECORDS_USERNAME` and `RECORDS_PASSWORD_HASH` to require sign-in.
Generate a password hash with `npm run hash-password`.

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
| `RECORDS_GIT_AUTHOR_EMAIL`    | Commit author email. Defaults to `records-app[bot]@users.noreply.github.com`.                 |
| `RECORDS_APP_UPDATE`          | Set to `1` to pull, rebuild and restart from `origin/main`.                                   |

## Hosting

See the [Unraid hosting guide](UNRAID.md).

## Checks

`npm test`, `npm run format:check` and `npm run build` cover the test suite,
formatting and build. CI runs them on pushes and pull requests.

Validate the bundled data with `npm run validate`, or validate other files
directly:

```bash
npx tsx scripts/validate-json.ts schema/records.schema.json path/to/games-ranked.json
npx tsx scripts/validate-json.ts schema/catalog.schema.json path/to/game-options.json
```
