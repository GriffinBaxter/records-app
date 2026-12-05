# Run Records on Unraid

This is a manual Docker container setup, not a Docker Compose stack or an item
in Community Applications. It runs two checkouts side by side: the application
at `/app` and your data at `/data`. In the Unraid WebGUI, open **Docker** and
click **Add Container**. The Docker image goes in the field labelled
**Repository**.

The paths below use `/mnt/user/appdata/records` and `<owner>`. Replace `<owner>`
and the repository names with your own.

## Prepare the checkouts and credentials

1. Create these folders on Unraid:

   ```bash
   mkdir -p /mnt/user/appdata/records/app
   mkdir -p /mnt/user/appdata/records/data
   mkdir -p /mnt/user/appdata/records/secrets
   ```

2. Copy a clean checkout of this repository to the `app` folder, and a clean
   checkout of your data repository to the `data` folder, over the Unraid SMB
   share. Include the hidden `.git` folders and leave out `node_modules`,
   `dist` and `dist-server`.

   The data checkout holds `games-ranked.json` and `game-options.json`. If your
   data repository keeps them in a subfolder, set `RECORDS_DATA_DIR` to that
   subfolder. Its Git repository is optional, but without one the commit, reset
   and update actions are unavailable.

3. After copying from Windows, prepare each checkout in the Unraid terminal. A
   copy carries an index stamped by Windows, which makes git report every file
   as modified. These commands rebuild the index and rewrite the tracked files
   from each commit, so any edits made on Unraid are discarded:

   ```bash
   git config --global --add safe.directory /mnt/user/appdata/records/app
   git config --global --add safe.directory /mnt/user/appdata/records/data

   cd /mnt/user/appdata/records/app
   git config core.autocrlf false
   git config core.eol lf
   git config core.fsmonitor false
   rm -f .git/index .git/index.lock
   git reset --mixed HEAD
   git checkout-index -a -f
   git status --short

   cd /mnt/user/appdata/records/data
   git config core.autocrlf false
   git config core.eol lf
   git config core.fsmonitor false
   rm -f .git/index .git/index.lock
   git reset --mixed HEAD
   git checkout-index -a -f
   git status --short
   ```

   Both statuses should be clean. The application repository pins LF line
   endings with `.gitattributes`, while the settings above normalise the data
   checkout, which has no attributes file. An `incompatible with fsmonitor`
   warning is harmless.

4. Create a GitHub App under **GitHub Settings → Developer settings → GitHub
   Apps → New GitHub App**. Grant it **Contents: Read and write** permission and
   disable webhooks.

   Install the app for the account that owns your repositories and select the
   data repository. While the application repository is private, select it too,
   so the container can fetch application updates.

   Generate and download a private key. Copy the `.pem` file to
   `/mnt/user/appdata/records/secrets/records-app.pem`, keeping it outside both
   checkouts. This path must be a file, not a directory. Then restrict it:

   ```bash
   chmod 600 /mnt/user/appdata/records/secrets/records-app.pem
   ```

5. In PowerShell, run this from your local application checkout:

   ```powershell
   Set-Location 'C:\path\to\records-app'
   npm run hash-password
   ```

   Enter the password at the hidden prompt and copy the resulting `scrypt$...`
   hash.

6. Note the **App ID** on the app's **General** settings page. To get the
   **installation ID**, open **GitHub Settings → Applications → Installed
   GitHub Apps**, find the app, and click **Configure**. The installation ID is
   the number after `/installations/` in the address bar.

## Add the container

In **Docker → Add Container**, turn on **Advanced View** if a setting below is
not visible.

Set the basic fields:

- **Name:** `records`
- **Repository:** `node:24-bookworm`
- **Network Type:** `Bridge`
- **Post Arguments:** `bash -lc 'cd /app && npm ci && npm run build && exec node dist-server/server/index.js'`
- **Extra Parameters:** `--restart=unless-stopped`
- **WebUI:** `http://[IP]:[PORT:3001]/`

Add one **Port mapping** entry:

- **Container Port:** `3001`
- **Host Port:** `4179`
- **Connection Type:** `TCP`

Add three **Path mapping** entries, with the Container Path, Host Path and
Access Mode values together on each entry:

1. Application:
   - **Container Path:** `/app`
   - **Host Path:** `/mnt/user/appdata/records/app`
   - **Access Mode:** `Read/Write`
2. Data:
   - **Container Path:** `/data`
   - **Host Path:** `/mnt/user/appdata/records/data`
   - **Access Mode:** `Read/Write`
3. GitHub App private key:
   - **Container Path:** `/run/secrets/records-app.pem`
   - **Host Path:** `/mnt/user/appdata/records/secrets/records-app.pem`
   - **Access Mode:** `Read Only`

The host path for the key must point to the file itself, not its containing
folder.

Add each of these as a **Variable** entry:

| Key                           | Value                                             | Mask as password? |
| ----------------------------- | ------------------------------------------------- | ----------------- |
| `HOST`                        | `0.0.0.0`                                         | No                |
| `PORT`                        | `3001`                                            | No                |
| `RECORDS_DATA_DIR`            | `/data`                                           | No                |
| `RECORDS_APP_UPDATE`          | `1`                                               | No                |
| `RECORDS_APP_GIT_AUTH`        | `app` while the application repository is private | No                |
| `RECORDS_USERNAME`            | Your Records username                             | No                |
| `RECORDS_PASSWORD_HASH`       | The `scrypt$...` hash from step 5                 | **Yes**           |
| `GITHUB_APP_ID`               | GitHub App ID                                     | No                |
| `GITHUB_APP_INSTALLATION_ID`  | Installation ID from step 6                       | No                |
| `GITHUB_APP_PRIVATE_KEY_PATH` | `/run/secrets/records-app.pem`                    | No                |
| `RECORDS_GIT_AUTHOR_NAME`     | Your Git author name                              | No                |
| `RECORDS_GIT_AUTHOR_EMAIL`    | Your Git author email                             | No                |

`RECORDS_DATA_REPO_ROOT` defaults to the parent of `RECORDS_DATA_DIR`, which is
`/data`, so it does not need to be set.

Click **Create** and wait for the image download, dependency installation and
initial build to finish. On the Docker tab, switch the container's
**Auto-Start** setting on. The `--restart=unless-stopped` setting lets Docker
restart the container after the app exits to activate an application update.

Open the **WebUI** button or go to `http://<unraid-LAN-IP>:4179`, then sign in
with the Records username and password. Use **Logs** from the container's
Docker menu if it fails to start.

## Updates and maintenance

Records checks both repositories every two minutes.

- **Data.** When the GitHub App is configured, Records fetches the data
  repository and pulls new JSON. Open pages pick up the change within about 30
  seconds and the service does not restart.
- **Application.** When `RECORDS_APP_UPDATE` is `1`, Records fetches the
  application repository. New code is installed and built, then the container
  restarts onto it.

The data repository's `main` is authoritative, so local JSON changes that are
not committed through **Commit data** are discarded when a data update is
applied. The application checkout is also reset before an update, so keep local
changes out of `/app`.

The Unraid **Repository** value `node:24-bookworm` selects the Node 24 image
based on Debian Bookworm. It is separate from the GitHub repository. Leave it
unchanged for normal Records code updates.

## Making the application repository public

The application repository can stay private while you work on it. To publish it:

1. Make the repository public.
2. Set `RECORDS_APP_GIT_AUTH` to `none`, or remove the variable. Records then
   fetches application updates without a token.
3. Remove the application repository from the GitHub App installation.

Do these in that order. A token sent to a public repository the App can no
longer see is rejected, and the update check fails instead of falling back.

## Security

Keep the mapped port reachable only from your LAN. Do not forward it from your
router to the internet. Sign-in uses a cookie session over plain HTTP, so
credentials are not encrypted in transit.

Masking `RECORDS_PASSWORD_HASH` in Unraid hides the value in the WebGUI. It is a
password verifier, not the original password, but someone who obtains it could
try to guess the password offline. The GitHub App private key is protected by
mounting it as a read-only file, not by putting its contents in a variable.

For Unraid's descriptions of container networking, path and port mappings,
environment variables and container startup, see
[Managing and customizing containers](https://docs.unraid.net/unraid-os/using-unraid-to/run-docker-containers/managing-and-customizing-containers/).
