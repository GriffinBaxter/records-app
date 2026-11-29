import "./env.js";
import { execFile, spawn } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { createApp } from "./app.js";
import {
  validateAuthenticationConfiguration,
  validateHostedBinding,
} from "./auth.js";
import {
  applyAppUpdate,
  applyDataUpdate,
  isGitHubAppConfigured,
  rollbackAppUpdate,
  validateGitHubAppConfiguration,
} from "./git.js";
import { withRepositoryLock } from "./operation-lock.js";
import { appRoot, dataDirectory } from "./paths.js";
import { ensureDataFiles } from "./storage.js";

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? "127.0.0.1";
const execFileAsync = promisify(execFile);
const autoUpdateApp = process.env.RECORDS_APP_UPDATE === "1";

validateAuthenticationConfiguration();
validateHostedBinding(host);
validateGitHubAppConfiguration();

const app = createApp({ host });

let appUpdateRunning = false;
let dataUpdateRunning = false;

async function checkForAppUpdates(): Promise<void> {
  if (appUpdateRunning) {
    return;
  }
  appUpdateRunning = true;
  try {
    await withRepositoryLock(async () => {
      const update = await applyAppUpdate();
      if (!update.updated) {
        return;
      }

      console.log("Pulled application updates from origin/main.");
      const npm = process.platform === "win32" ? "npm.cmd" : "npm";
      try {
        await execFileAsync(npm, ["ci"], {
          cwd: appRoot,
          encoding: "utf8",
          maxBuffer: 10 * 1024 * 1024,
        });
        await execFileAsync(npm, ["run", "build"], {
          cwd: appRoot,
          encoding: "utf8",
          maxBuffer: 10 * 1024 * 1024,
        });
      } catch (buildError) {
        if (update.previousHead) {
          await rollbackAppUpdate(update.previousHead);
        }
        throw buildError;
      }
      console.log("Build completed. Starting the replacement Records process.");
      setTimeout(() => {
        const replacement = spawn(
          process.execPath,
          [resolve(appRoot, "dist-server", "server", "index.js")],
          {
            cwd: appRoot,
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
        ? `Application update check failed: ${error.message}`
        : "Application update check failed.",
    );
  } finally {
    appUpdateRunning = false;
  }
}

async function checkForDataUpdates(): Promise<void> {
  if (dataUpdateRunning) {
    return;
  }
  dataUpdateRunning = true;
  try {
    await withRepositoryLock(async () => {
      const update = await applyDataUpdate();
      if (!update.updated) {
        return;
      }
      console.log(
        `Pulled data updates from origin/main: ${update.changedFiles.join(", ")}`,
      );
    });
  } catch (error) {
    console.error(
      error instanceof Error
        ? `Data update check failed: ${error.message}`
        : "Data update check failed.",
    );
  } finally {
    dataUpdateRunning = false;
  }
}

ensureDataFiles()
  .then(() => {
    app.listen(port, host, () => {
      console.log(`Records API listening at http://${host}:${port}`);
      console.log(`Records data directory: ${dataDirectory}`);
      if (isGitHubAppConfigured()) {
        void checkForDataUpdates();
      }
      if (autoUpdateApp) {
        void checkForAppUpdates();
      }
    });
  })
  .catch((error: unknown) => {
    console.error(
      error instanceof Error
        ? `Records could not prepare its data directory: ${error.message}`
        : "Records could not prepare its data directory.",
    );
    process.exit(1);
  });

const UPDATE_INTERVAL_MS = 2 * 60 * 1000;
if (isGitHubAppConfigured()) {
  setInterval(() => void checkForDataUpdates(), UPDATE_INTERVAL_MS).unref();
}
if (autoUpdateApp) {
  setInterval(() => void checkForAppUpdates(), UPDATE_INTERVAL_MS).unref();
}
