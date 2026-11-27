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

This is a manual Docker container setup in Unraid, not a Docker Compose stack
or an item in Community Applications. In the Unraid WebGUI, open **Docker** and
click **Add Container**. In the template form, the Docker image belongs in the
field labelled **Repository**.

### Prepare the repository and credentials

1. Make sure the Records code you intend to run has been pushed to the
   repository's `main` branch. The running service updates itself from
   `origin/main`, so the Unraid checkout must include its `.git` directory and
   point `origin` at `https://github.com/OWNER/Records.git`.
2. Create the folders `/mnt/user/appdata/records/repo` and
   `/mnt/user/appdata/records/secrets` on Unraid.
3. Since the repository is private and no PAT is used, copy your desktop
   checkout to the Unraid `repo` folder over the Unraid SMB share. For example,
   from Windows Explorer copy `C:\Users\<you>\path\to\Records` to
   `\\<unraid-server>\appdata\records\repo`. Show hidden items before copying
   so the `.git` folder is included. Do not copy `node_modules`, `dist`, or
   `dist-server`. Start from a clean checkout whose application changes are
   already on `main`, not from a checkout with uncommitted edits.
4. Create a GitHub App and install it on this repository. Grant it
   **Contents: Read and write** permission, disable webhooks, and download a
   private key. Copy the key to
   `/mnt/user/appdata/records/secrets/records-app.pem`. Keep it out of the
   repository. The app uses this key to mint short-lived installation tokens
   for Git fetches and pushes.
5. From a terminal on your desktop, in this repository, run
   `npm run hash-password` and enter the Records password at the hidden prompt.
   Keep the resulting `scrypt$...` hash for the Unraid container settings.
6. Note the GitHub App ID and installation ID. The installation ID is the
   number in the URL when viewing the app's installation on GitHub.

### Add the container in Unraid

On **Docker** > **Add Container**, enter these values. If a field is not
visible, turn on **Advanced View** in the template form.

| Unraid field                      | Value                                                                                    |
| --------------------------------- | ---------------------------------------------------------------------------------------- |
| **Name**                          | `records`                                                                                |
| **Repository**                    | `node:24-bookworm`                                                                       |
| **Network Type**                  | `Bridge`                                                                                 |
| **Port mapping: Container Port**  | `3001`                                                                                   |
| **Port mapping: Host Port**       | `4179`                                                                                   |
| **Port mapping: Connection Type** | `TCP`                                                                                    |
| **Path mapping: Container Path**  | `/app`                                                                                   |
| **Path mapping: Host Path**       | `/mnt/user/appdata/records/repo`                                                         |
| **Path mapping: Access Mode**     | `Read/Write`                                                                             |
| **Path mapping: Container Path**  | `/run/secrets/records-app.pem`                                                           |
| **Path mapping: Host Path**       | `/mnt/user/appdata/records/secrets/records-app.pem`                                      |
| **Path mapping: Access Mode**     | `Read Only`                                                                              |
| **Post Arguments**                | `bash -lc 'cd /app && npm ci && npm run build && exec node dist-server/server/index.js'` |
| **Extra Parameters**              | `--restart=unless-stopped`                                                               |

Add these as individual **Variable** entries in the template:

| Key                           | Value                             |
| ----------------------------- | --------------------------------- |
| `HOST`                        | `0.0.0.0`                         |
| `PORT`                        | `3001`                            |
| `RECORDS_USERNAME`            | Your Records username             |
| `RECORDS_PASSWORD_HASH`       | The `scrypt$...` hash from step 5 |
| `GITHUB_APP_ID`               | GitHub App ID                     |
| `GITHUB_APP_INSTALLATION_ID`  | Installation ID from step 6       |
| `GITHUB_APP_PRIVATE_KEY_PATH` | `/run/secrets/records-app.pem`    |
| `RECORDS_GIT_AUTHOR_NAME`     | Your GitHub name                  |
| `RECORDS_GIT_AUTHOR_EMAIL`    | Your GitHub noreply email         |

Click **Create** and wait for the image download and initial dependency
installation/build to finish. On the Docker tab, switch the container's
**Auto-Start** setting on so it starts when the Unraid array starts. The
`--restart=unless-stopped` setting lets Docker restart the container after the
app exits to activate an application update.

Open `http://<unraid-LAN-IP>:4179`, for example
`http://192.168.1.10:4179`, and sign in with the Records username and password.
Use **Logs** from the container's Docker menu if it fails to start.

The app checks `origin/main` every two minutes. New JSON is loaded without a
service restart. New application code is installed and built, then the
container restarts onto it. GitHub `main` is authoritative, so local JSON
changes that are not committed through **Commit data** are discarded when an
origin update is applied.

Keep the mapped port reachable only from your LAN. Do not forward it from your
router to the internet. This setup uses HTTP Basic authentication over HTTP,
so credentials are not encrypted in transit.

For Unraid's descriptions of container networking, path/port mappings,
environment variables, and container startup, see [Managing and customizing
containers](https://docs.unraid.net/unraid-os/using-unraid-to/run-docker-containers/managing-and-customizing-containers/).

## Checks

Run `npm test` for validation and storage tests, `npm run validate` to validate
the game data against its schema, `npm run format:check` to check formatting,
and `npm run build` to type-check and build the web app. GitHub Actions runs all
four checks on pushes and pull requests.
