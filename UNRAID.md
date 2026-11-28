# Run Records on Unraid

This is a manual Docker container setup, not a Docker Compose stack or an item
in Community Applications. In the Unraid WebGUI, open **Docker** and click
**Add Container**. The Docker image goes in the field labelled **Repository**.

## Prepare the repository and credentials

1. Push the Records code you intend to run to the repository's `main` branch.
   The service updates itself from `origin/main`.
2. Create `/mnt/user/appdata/records/repo` and
   `/mnt/user/appdata/records/secrets` on Unraid.
3. Copy a clean local checkout to the Unraid `repo` folder over the Unraid SMB
   share. Include the hidden `.git` folder and make sure `origin` points to
   `https://github.com/OWNER/Records.git`. Do not copy `node_modules`,
   `dist`, or `dist-server`. After copying from Windows, check the repository
   out in the Unraid terminal. This restores all tracked files, including JSON,
   to the copied checkout's `HEAD` and removes Windows line-ending changes:

   ```bash
   cd /mnt/user/appdata/records/repo
   git -c safe.directory=/mnt/user/appdata/records/repo restore --source=HEAD --worktree -- .
   git -c safe.directory=/mnt/user/appdata/records/repo status --short
   ```

   The status should be clean. Git may print an `incompatible with fsmonitor`
   warning, which does not prevent the commands from completing.

4. Create a GitHub App under **GitHub Settings → Developer settings → GitHub
   Apps → New GitHub App**. Grant it **Contents: Read and write** permission
   and disable webhooks. After creating the app, open **Install App** in its
   sidebar, click **Install** for the account that owns
   `OWNER/Records`, select that repository, then confirm **Install**.
   Generate and download a private key. Copy the downloaded `.pem` file to
   `/mnt/user/appdata/records/secrets/records-app.pem`, keeping it outside the
   repository. This path must be a file, not a directory. If you keep GitHub's
   generated filename, use that exact filename as the Host Path in the
   container mapping below.
5. In PowerShell, run this from your local Records checkout:

   ```powershell
   Set-Location 'C:\path\to\your\local\Records'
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

Add two **Path mapping** entries. Put the Container Path, Host Path, and Access
Mode values together on each corresponding entry:

1. Repository:
   - **Container Path:** `/app`
   - **Host Path:** `/mnt/user/appdata/records/repo`
   - **Access Mode:** `Read/Write`
2. GitHub App private key:
   - **Container Path:** `/run/secrets/records-app.pem`
   - **Host Path:** the path to the actual downloaded `.pem` file, for example `/mnt/user/appdata/records/secrets/records-app.pem`
   - **Access Mode:** `Read Only`

The host path must point to the key file itself, not its containing folder.
Restrict the key file so other Unraid users cannot read it. For the example
path above, run `chmod 600 /mnt/user/appdata/records/secrets/records-app.pem`
in the Unraid terminal. Use the actual host filename if it differs.

Add each of these as a **Variable** entry:

| Key                           | Value                             | Mask as password? |
| ----------------------------- | --------------------------------- | ----------------- |
| `HOST`                        | `0.0.0.0`                         | No                |
| `PORT`                        | `3001`                            | No                |
| `RECORDS_USERNAME`            | Your Records username             | No                |
| `RECORDS_PASSWORD_HASH`       | The `scrypt$...` hash from step 5 | **Yes**           |
| `GITHUB_APP_ID`               | GitHub App ID                     | No                |
| `GITHUB_APP_INSTALLATION_ID`  | Installation ID from step 6       | No                |
| `GITHUB_APP_PRIVATE_KEY_PATH` | `/run/secrets/records-app.pem`    | No                |
| `RECORDS_GIT_AUTHOR_NAME`     | Your GitHub name                  | No                |
| `RECORDS_GIT_AUTHOR_EMAIL`    | Your GitHub noreply email         | No                |

Masking `RECORDS_PASSWORD_HASH` in Unraid is sensible. It is a password
verifier, not the original password, but someone who obtains it could try to
guess the password offline. Masking hides the value in the WebGUI, but does not
hide it from an administrator with access to Docker configuration. The GitHub
App private key itself is protected by mounting it as a read-only file, not by
putting its contents in a variable. The App ID and installation ID are
identifiers, not secrets, so leave those unmasked.

Click **Create** and wait for the image download, dependency installation, and
initial build to finish. On the Docker tab, switch the container's
**Auto-Start** setting on. The `--restart=unless-stopped` setting lets Docker
restart the container after the app exits to activate an application update.

Open the **WebUI** button or go to `http://<unraid-LAN-IP>:4179`, then sign in
with the Records username and password. Use **Logs** from the container's
Docker menu if it fails to start.

## Updates and maintenance

Records checks GitHub `main` every two minutes. New JSON is loaded without a
service restart, and open pages pick the new data up within about 30 seconds.
New application code is installed and built, then the container restarts onto
it. GitHub `main` is authoritative, so local JSON changes that are not committed
through **Commit data** are discarded when an origin update is applied.

The Unraid **Repository** value `node:24-bookworm` selects the Node 24 image
based on Debian Bookworm. It is separate from the GitHub repository. Leave it
unchanged for normal Records code updates. Use Unraid's Docker update action
when it reports an update for this image, which pulls the latest image for the
same tag. Review and change the tag only when deliberately moving to a
different Node major or Debian release, and check that the Records build works
with that runtime before switching.

Keep the mapped port reachable only from your LAN. Do not forward it from your
router to the internet. This setup uses HTTP Basic authentication over HTTP,
so credentials are not encrypted in transit.

For Unraid's descriptions of container networking, path/port mappings,
environment variables, and container startup, see [Managing and customizing
containers](https://docs.unraid.net/unraid-os/using-unraid-to/run-docker-containers/managing-and-customizing-containers/).
