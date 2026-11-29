# Records

A single-user game library. Records tracks what you have played, what you are
playing and what is next, ranks completed titles and keeps a backlog. Data lives
in JSON files in the repository, so it is yours to version and edit.

## Run locally

Requires Node 24 or later.

```bash
npm install
npm run dev
```

Open http://127.0.0.1:5173. The API runs alongside the development server and
writes changes straight to the JSON files in `Games`.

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
- **GitHub.** **Commit data** reviews the JSON diff and commits and pushes it.
  **Reset JSON** discards uncommitted changes and restores the data from local
  `main`.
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
- **Options.** **Manage options** edits the platform and acquisition lists.

## Data files

`Games/games-ranked.json` holds a `games` array. Each entry is a title with:

- a unique `name`
- an optional `rating` and a `backlog` item
- any number of `playthroughs`, each with a status, platforms, acquisitions,
  dates and a single-line note
- `rankings` for the completed and backlog sections

A title can appear in both its playthrough section and the backlog. Ranks are
stored per title, so every completed title and backlog item needs its matching
rank. The `games` array order does not matter.

Platform and acquisition keys are stored on playthroughs and backlog items.
Their display labels live in `Games/game-options.json`. The schema for the game
data is `Games/games-ranked.schema.json`.

## Hosting

See the [Unraid hosting guide](UNRAID.md) for container setup, credentials,
automatic updates and maintenance.

## Design decisions

- GitHub `main` is authoritative. Uncommitted JSON can be discarded when an
  origin update is applied. This is intentional for this single-user setup.
- Records is single-user and does not manage multiple accounts.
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
| `npm run validate`     | Validates the game data against its schema         |
| `npm run format:check` | Checks formatting                                  |
| `npm run build`        | Type-checks the server and builds the web app      |

GitHub Actions runs all four on pushes and pull requests.
