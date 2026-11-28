import { execFile, spawn } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { createApp } from "./app.js";
import {
  isAuthenticationConfigured,
  validateAuthenticationConfiguration,
  validateHostedBinding,
} from "./auth.js";
import {
  applyOriginUpdate,
  isGitHubAppConfigured,
  rollbackOriginUpdate,
  validateGitHubAppConfiguration,
} from "./git.js";
import { withRepositoryLock } from "./operation-lock.js";

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? "127.0.0.1";
const execFileAsync = promisify(execFile);

validateAuthenticationConfiguration();
validateHostedBinding(host);
validateGitHubAppConfiguration(isAuthenticationConfigured());

const app = createApp({ host });

let updateCheckRunning = false;

async function checkForOriginUpdates(): Promise<void> {
  if (updateCheckRunning) {
    return;
  }
  updateCheckRunning = true;
  try {
    await withRepositoryLock(async () => {
      const update = await applyOriginUpdate();
      if (!update.updated) {
        return;
      }
      if (!update.applicationChanged) {
        console.log("Pulled JSON updates from origin/main.");
        return;
      }

      console.log("Pulled application updates from origin/main.");
      const npm = process.platform === "win32" ? "npm.cmd" : "npm";
      try {
        await execFileAsync(npm, ["ci"], {
          cwd: process.cwd(),
          encoding: "utf8",
          maxBuffer: 10 * 1024 * 1024,
        });
        await execFileAsync(npm, ["run", "build"], {
          cwd: process.cwd(),
          encoding: "utf8",
          maxBuffer: 10 * 1024 * 1024,
        });
      } catch (buildError) {
        if (update.previousHead) {
          await rollbackOriginUpdate(update.previousHead);
        }
        throw buildError;
      }
      console.log("Build completed. Starting the replacement Records process.");
      setTimeout(() => {
        const replacement = spawn(
          process.execPath,
          [resolve(process.cwd(), "dist-server", "server", "index.js")],
          {
            cwd: process.cwd(),
            env: process.env,
            detached: true,
            stdio: "ignore",
            windowsHide: true,
          },
        );
        replacement.unref();
        process.exit(0);
      }, 1000);
    });
  } catch (error) {
    console.error(
      error instanceof Error
        ? `GitHub update check failed: ${error.message}`
        : "GitHub update check failed.",
    );
  } finally {
    updateCheckRunning = false;
  }
}

app.listen(port, host, () => {
  console.log(`Records API listening at http://${host}:${port}`);
  void checkForOriginUpdates();
});

const UPDATE_INTERVAL_MS = 2 * 60 * 1000;
if (isGitHubAppConfigured()) {
  setInterval(() => void checkForOriginUpdates(), UPDATE_INTERVAL_MS).unref();
}
