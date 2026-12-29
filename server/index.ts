import "./env.js";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdtemp, rm } from "node:fs/promises";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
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

const UPDATE_CHILD_ENV = "RECORDS_UPDATE_CHILD";
const UPDATE_READY_TIMEOUT_MS = 30_000;
const UPDATE_INTERVAL_MS = 2 * 60 * 1000;

validateAuthenticationConfiguration();
validateHostedBinding(host);
validateGitHubAppConfiguration();

const app = createApp({ host });

let activeServer: Server | null = null;
let appUpdateRunning = false;
let dataUpdateRunning = false;

interface BuildBackup {
  directory: string;
  distPath: string;
  serverPath: string;
  hadDist: boolean;
  hadServer: boolean;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function runNpm(args: string[]): Promise<void> {
  const options = {
    cwd: appRoot,
    encoding: "utf8" as const,
    maxBuffer: 10 * 1024 * 1024,
    windowsHide: true,
  };
  if (process.platform === "win32") {
    await execFileAsync(
      process.env.ComSpec ?? "cmd.exe",
      ["/d", "/s", "/c", ["npm.cmd", ...args].join(" ")],
      options,
    );
    return;
  }
  await execFileAsync("npm", args, options);
}

function startListener(): Promise<Server> {
  return new Promise((resolveReady, reject) => {
    const server = app.listen(port, host, () => {
      server.off("error", reject);
      resolveReady(server);
    });
    server.once("error", reject);
  });
}

async function rebindListener(): Promise<Server> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await startListener();
    } catch (error) {
      lastError = error;
      await new Promise((resolveDelay) => {
        setTimeout(resolveDelay, 250);
      });
    }
  }
  throw lastError;
}

async function closeActiveServer(): Promise<void> {
  const server = activeServer;
  activeServer = null;
  if (!server || !server.listening) {
    return;
  }
  await new Promise<void>((resolveClose) => {
    server.close(() => resolveClose());
    server.closeAllConnections();
  });
}

async function backupBuildOutputs(): Promise<BuildBackup> {
  const directory = await mkdtemp(join(tmpdir(), "records-app-update-"));
  const distPath = resolve(appRoot, "dist");
  const serverPath = resolve(appRoot, "dist-server");
  const hadDist = existsSync(distPath);
  const hadServer = existsSync(serverPath);
  try {
    if (hadDist) {
      await cp(distPath, join(directory, "dist"), { recursive: true });
    }
    if (hadServer) {
      await cp(serverPath, join(directory, "dist-server"), { recursive: true });
    }
  } catch (error) {
    await rm(directory, { recursive: true, force: true }).catch(
      () => undefined,
    );
    throw error;
  }
  return { directory, distPath, serverPath, hadDist, hadServer };
}

async function restoreBuildOutputs(backup: BuildBackup): Promise<void> {
  await rm(backup.distPath, { recursive: true, force: true });
  await rm(backup.serverPath, { recursive: true, force: true });
  if (backup.hadDist) {
    await cp(join(backup.directory, "dist"), backup.distPath, {
      recursive: true,
    });
  }
  if (backup.hadServer) {
    await cp(join(backup.directory, "dist-server"), backup.serverPath, {
      recursive: true,
    });
  }
}

async function discardBackup(backup: BuildBackup): Promise<void> {
  await rm(backup.directory, { recursive: true, force: true });
}

function waitForReplacement(child: ChildProcess): Promise<void> {
  return new Promise((resolveReady, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      child.off("message", onMessage);
      child.off("error", onError);
      child.off("exit", onExit);
    };
    const fail = (error: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(error);
    };
    const onMessage = (message: unknown) => {
      if (
        typeof message === "object" &&
        message !== null &&
        (message as { type?: unknown }).type === "records-ready"
      ) {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        resolveReady();
      }
    };
    const onError = (error: Error) => fail(error);
    const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
      fail(
        new Error(
          `The replacement process exited before it was ready (code ${code ?? "none"}, signal ${signal ?? "none"}).`,
        ),
      );
    };
    const timer = setTimeout(
      () =>
        fail(
          new Error("The replacement process did not become ready in time."),
        ),
      UPDATE_READY_TIMEOUT_MS,
    );
    timer.unref();
    child.once("message", onMessage);
    child.once("error", onError);
    child.once("exit", onExit);
  });
}

async function terminateReplacement(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  const exited = new Promise<void>((resolveExit) => {
    child.once("exit", () => resolveExit());
  });
  child.kill();
  const terminated = await Promise.race([
    exited.then(() => true),
    new Promise<boolean>((resolveTimeout) => {
      setTimeout(() => resolveTimeout(false), 2000).unref();
    }),
  ]);
  if (!terminated) {
    const forced = new Promise<void>((resolveExit) => {
      child.once("exit", () => resolveExit());
    });
    child.kill("SIGKILL");
    await Promise.race([
      forced,
      new Promise<void>((resolveTimeout) => {
        setTimeout(resolveTimeout, 2000).unref();
      }),
    ]);
  }
  try {
    child.disconnect();
  } catch {
    // The IPC channel may already be closed.
  }
}

async function handoffToReplacement(): Promise<void> {
  await closeActiveServer();
  const child = spawn(
    process.execPath,
    [resolve(appRoot, "dist-server", "server", "index.js")],
    {
      cwd: appRoot,
      env: { ...process.env, [UPDATE_CHILD_ENV]: "1" },
      detached: true,
      stdio: ["ignore", "inherit", "inherit", "ipc"],
      windowsHide: true,
    },
  );
  try {
    await waitForReplacement(child);
  } catch (error) {
    await terminateReplacement(child);
    throw error;
  }
  try {
    child.disconnect();
  } catch {
    // The replacement will keep running with its IPC channel closed.
  }
  child.unref();
}

async function rollbackUpdate(
  previousHead: string,
  backup: BuildBackup | null,
): Promise<void> {
  const errors: string[] = [];
  try {
    await rollbackAppUpdate(previousHead);
  } catch (error) {
    errors.push(`source rollback failed: ${errorMessage(error)}`);
  }
  if (backup) {
    try {
      await restoreBuildOutputs(backup);
    } catch (error) {
      errors.push(`build output restore failed: ${errorMessage(error)}`);
    }
  }
  if (!activeServer?.listening) {
    try {
      activeServer = await rebindListener();
      console.log("Restored the previous Records server.");
    } catch (error) {
      errors.push(`server rebind failed: ${errorMessage(error)}`);
    }
  }
  if (backup) {
    try {
      await runNpm(["ci"]);
      if (!backup.hadDist || !backup.hadServer) {
        await runNpm(["run", "build"]);
      }
    } catch (error) {
      errors.push(`dependency rollback failed: ${errorMessage(error)}`);
    }
  }
  if (errors.length > 0) {
    throw new Error(errors.join("; "));
  }
}

async function checkForAppUpdates(): Promise<void> {
  if (appUpdateRunning) {
    return;
  }
  appUpdateRunning = true;
  try {
    let replaced = false;
    await withRepositoryLock(async () => {
      const update = await applyAppUpdate();
      if (!update.updated) {
        return;
      }
      if (!update.previousHead) {
        throw new Error(
          "The application update did not record its previous commit.",
        );
      }

      console.log("Pulled application updates from origin/main.");
      let backup: BuildBackup | null = null;
      try {
        backup = await backupBuildOutputs();
        await runNpm(["ci"]);
        await runNpm(["run", "build"]);
        console.log(
          "Build completed. Starting the replacement Records process.",
        );
        await handoffToReplacement();
        replaced = true;
      } catch (error) {
        try {
          await rollbackUpdate(update.previousHead, backup);
        } catch (rollbackError) {
          console.error(
            `Application update rollback was incomplete: ${errorMessage(rollbackError)}`,
          );
        }
        throw error;
      } finally {
        if (backup) {
          await discardBackup(backup).catch((error: unknown) => {
            console.error(
              `Could not remove the application update backup: ${errorMessage(error)}`,
            );
          });
        }
      }
    });
    if (replaced) {
      console.log(
        "Replacement Records process is ready. Exiting the old process.",
      );
      process.exit(0);
    }
  } catch (error) {
    console.error(`Application update check failed: ${errorMessage(error)}`);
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
    console.error(`Data update check failed: ${errorMessage(error)}`);
  } finally {
    dataUpdateRunning = false;
  }
}

async function start(): Promise<void> {
  await ensureDataFiles();
  activeServer = await startListener();
  console.log(`Records API listening at http://${host}:${port}`);
  console.log(`Records data directory: ${dataDirectory}`);
  if (
    process.env[UPDATE_CHILD_ENV] === "1" &&
    typeof process.send === "function"
  ) {
    try {
      process.send({ type: "records-ready" });
    } catch {
      // The parent may have exited while this process was starting.
    }
  }
  if (isGitHubAppConfigured()) {
    void checkForDataUpdates();
  }
  if (autoUpdateApp) {
    void checkForAppUpdates();
  }
}

void start().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? `Records could not start: ${error.message}`
      : "Records could not start.",
  );
  process.exit(1);
});

if (isGitHubAppConfigured()) {
  setInterval(() => void checkForDataUpdates(), UPDATE_INTERVAL_MS).unref();
}
if (autoUpdateApp) {
  setInterval(() => void checkForAppUpdates(), UPDATE_INTERVAL_MS).unref();
}
