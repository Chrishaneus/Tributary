// The desktop app: runs the app's server inside Electron and shows it in a window.
//   npm run desktop            build, then start the desktop app
//   npm run desktop:make       build installable packages into out/make
//
// The server listens on 127.0.0.1 and asks for a password that is made up at each launch. The window
// signs itself in, so other programs on this machine can't use the server. It reuses the port of the
// last launch when that's free: the browser keeps unsaved drafts per address, so a new port each time
// would hide them.
// Workflows, run history and files live in the app's user-data folder, and settings such as
// ANTHROPIC_API_KEY come from the environment or from a .env file in that folder.
import { serveMcpOverStdio } from "./mcp-stdio.js";
import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  safeStorage,
  session,
  shell,
} from "electron";
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";

const APP_NAME = "Tributary";

app.setName(APP_NAME);

// The app used to be called "AI Workflow Automation". If that name's folder exists, keep using it, so
// saved workflows, settings and the last port (which unsaved drafts depend on) carry over.
const oldUserData = path.join(app.getPath("appData"), "AI Workflow Automation");
if (existsSync(oldUserData)) {
  app.setPath("userData", oldUserData);
}

// Lets tests (and side-by-side installs) use their own folder.
if (process.env.AWA_USER_DATA) {
  app.setPath("userData", process.env.AWA_USER_DATA);
}

// For tests: run with the window never shown on screen.
const hidden = process.env.AWA_HIDDEN === "1";
// `tributary --mcp-stdio`: no window, just an MCP server on stdin and stdout for a client such as Claude
// Desktop, with the same workflows as the app.
const stdioMode = process.argv.includes("--mcp-stdio");

const userData = app.getPath("userData");
const dataFolder = path.join(userData, "data");
const envFile = path.join(userData, ".env");
const portFile = path.join(userData, "server-port");

const ENV_TEMPLATE = `# Settings for ${APP_NAME}. Restart the app after changing them.
# Claude API key (create one at https://platform.claude.com). Without one, the app uses an
# \`ant auth login\` profile if there is one, and otherwise the Claude Code login on this computer
# (run \`claude\`, then /login). CLAUDE_SIGN_IN=api or claude-login picks one of them.
ANTHROPIC_API_KEY=

# Secrets that nodes use are easier to enter in the app, under Settings › Secrets. They work here too:
# SECRET_GITHUB_TOKEN=
`;

/** The port of the last launch, if one was recorded. */
function lastPort() {
  try {
    const port = Number(readFileSync(portFile, "utf8").trim());
    return Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : 0;
  } catch {
    return 0;
  }
}

/**
 * Listens on 127.0.0.1 at `port` (0 for any free port).
 * @param {import("node:http").Server} server
 * @param {number} port
 * @returns {Promise<void>}
 */
function listen(
  server,
  port,
) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
}

/**
 * Connected accounts used to be kept below the folder the app was started from. Copies them from there the first
 * time. The old file stays: started from a copy of the project, it's the web app's too.
 * @param {string} file Where they're kept now.
 */
function bringAccounts(file) {
  const old = path.resolve("data", "accounts.json");
  if (existsSync(file) || !existsSync(old)) {
    return;
  }

  try {
    copyFileSync(old, file, constants.COPYFILE_EXCL);
    chmodSync(file, 0o600);
  } catch (error) {
    console.error(`Couldn't copy the connected accounts from ${old}:`, error);
  }
}

/** Reads the settings file and points the server at the user-data folder. */
function useAppData() {
  if (existsSync(envFile)) {
    process.loadEnvFile(envFile);
  } // values from the real environment win

  offerKeychain();
  mkdirSync(dataFolder, { recursive: true });
  if (!process.env.ACCOUNTS_FILE) {
    process.env.ACCOUNTS_FILE = path.join(dataFolder, "accounts.json");
    bringAccounts(process.env.ACCOUNTS_FILE);
  }

  Object.assign(process.env, {
    // The server would otherwise also read a .env in the folder the app is started from.
    SKIP_ENV_FILE: "1",
    WORKFLOWS_DIR: path.join(dataFolder, "workflows"),
    RUNS_DIR: path.join(dataFolder, "runs"),
    FILES_DIR: path.join(dataFolder, "files"),
    REPOSITORIES_DIR: path.join(dataFolder, "repositories"),
  });
}

/**
 * Lets the server encrypt saved secrets with the system's keychain. Not on a Linux without one, where Electron would use
 * a password that's the same everywhere.
 */
function offerKeychain() {
  const isReal = process.platform !== "linux" || safeStorage.getSelectedStorageBackend() !== "basic_text";
  if (!isReal || !safeStorage.isEncryptionAvailable()) {
    return;
  }

  Object.assign(globalThis, {
    __secretCipher: {
      encrypt: (/** @type {string} */ text) => safeStorage.encryptString(text).toString("base64"),
      decrypt: (/** @type {string} */ text) => safeStorage.decryptString(Buffer.from(text, "base64")),
    },
  });
}

const loadHandler = () => import(pathToFileURL(path.join(app.getAppPath(), "build", "handler.js")).href);

/** Starts the app's server on a loopback port and returns its address and password. */
async function startServer() {
  useAppData();
  const password = randomBytes(32).toString("base64url");

  Object.assign(process.env, {
    APP_PASSWORD: password,
    // The browser talks to the server over plain HTTP; adapter-node would otherwise assume https.
    PROTOCOL_HEADER: "x-forwarded-proto",
    HOST_HEADER: "host",
  });
  // As in scripts/start.js.
  process.env.BODY_SIZE_LIMIT ||= "10M";

  // Imported only now: the server reads its settings when it loads.
  const { handler } = await loadHandler();
  const server = createServer((request, response) => {
    request.headers["x-forwarded-proto"] = "http";
    handler(request, response);
  });

  // The last launch's port, so the window's address (and the drafts kept for it) stays the same;
  // any free port when that one is taken.
  const previous = lastPort();
  try {
    await listen(server, previous);
  } catch (error) {
    if (!previous || /** @type {NodeJS.ErrnoException} */ (error).code !== "EADDRINUSE") {
      throw error;
    }

    await listen(server, 0);
  }

  const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
  if (port !== previous) {
    writeFileSync(portFile, `${port}\n`);
  }

  return { server, url: `http://127.0.0.1:${port}`, password };
}

/**
 * Signs in with the launch password and gives the session cookie to the window's browser session.
 * @param {string} url
 * @param {string} password
 */
async function signIn(
  url,
  password,
) {
  const response = await fetch(`${url}/login`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: url },
    body: new URLSearchParams({
      password,
      next: "/",
    }),
    redirect: "manual",
  });

  const cookie = response.headers.getSetCookie().find((cookie) => cookie.startsWith("workflow_session="));
  if (!cookie) {
    throw new Error(`Signing in to the app's server failed (HTTP ${response.status}).`);
  }

  const value = cookie.split(";")[0].slice("workflow_session=".length);

  await session.defaultSession.cookies.set({
    url,
    name: "workflow_session",
    value,
    httpOnly: true,
  });
}

/**
 * Links to other sites, recorded instead of opened while hidden (tests read them from here).
 * @type {string[]}
 */
const openedLinks = [];

Object.assign(globalThis, { openedLinks });

/**
 * Opens a link in the default browser; while hidden, only records it, so tests never open a browser.
 * @param {string} target
 */
function openLink(target) {
  if (!/^https?:\/\//.test(target)) {
    return;
  }

  if (hidden) {
    openedLinks.push(target);
  } else {
    shell.openExternal(target);
  }
}

/** What pages may ask for: only writing to the clipboard, for the Copy buttons. */
const ALLOWED_PERMISSIONS = new Set(["clipboard-sanitized-write"]);

/**
 * Keeps every page the app ever opens, not just the main window, to the app itself: links to other sites
 * open in the default browser, nothing is embedded, and camera, microphone, location and so on are refused.
 * @param {string} url The app's address.
 */
function restrictPages(url) {
  session.defaultSession.setPermissionRequestHandler((_contents, permission, answer) =>
    answer(ALLOWED_PERMISSIONS.has(permission)),
  );
  session.defaultSession.setPermissionCheckHandler((_contents, permission) => ALLOWED_PERMISSIONS.has(permission));

  app.on("web-contents-created", (_event, contents) => {
    contents.on("will-attach-webview", (event) => event.preventDefault());
    contents.setWindowOpenHandler(({ url: target }) => {
      openLink(target);
      return { action: "deny" };
    });
    contents.on("will-navigate", (event, target) => {
      if (new URL(target).origin !== url) {
        event.preventDefault();
        openLink(target);
      }
    });
  });
}

/** @param {string} url */
function createWindow(url) {
  const mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: APP_NAME,
    backgroundColor: "#09090b",
    show: !hidden,
    // A hidden window still renders and runs at full speed, so tests can drive it.
    paintWhenInitiallyHidden: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: !hidden },
  });

  // The editor asks before leaving with unsaved changes. A browser shows its own prompt; Electron
  // would silently refuse to close, so ask here. Calling preventDefault lets the window close.
  mainWindow.webContents.on("will-prevent-unload", (event) => {
    if (hidden) {
      return event.preventDefault();
    }

    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: "question",
      buttons: ["Leave", "Stay"],
      defaultId: 1,
      cancelId: 1,
      message: "Leave without saving?",
      detail: "This workflow has changes that aren't saved.",
    });
    if (choice === 0) {
      event.preventDefault();
    }
  });

  mainWindow.loadURL(url);
  return mainWindow;
}

function openSettingsFile() {
  if (!existsSync(envFile)) {
    writeFileSync(envFile, ENV_TEMPLATE, { mode: 0o600 });
  }

  shell.openPath(envFile);
}

/**
 * Opens the settings page over the editor (the editor listens for this event), keeping the open workflow.
 * @param {BrowserWindow | undefined} mainWindow
 */
function openSettingsPage(mainWindow) {
  mainWindow?.webContents
    .executeJavaScript('window.dispatchEvent(new Event("tributary:open-settings"))')
    .catch(() => {});
}

/** @param {() => BrowserWindow | undefined} currentWindow */
function buildMenu(currentWindow) {
  const isMac = process.platform === "darwin";
  /** @type {Electron.MenuItemConstructorOptions[]} */
  const appMenu = isMac ? [{ role: "appMenu" }] : [];
  /** @type {Electron.MenuItemConstructorOptions[]} */
  const template = [
    ...appMenu,
    {
      label: "File",
      submenu: [
        { label: "Settings…", accelerator: "CmdOrCtrl+,", click: () => openSettingsPage(currentWindow()) },
        { label: "Open Settings File (.env)", click: openSettingsFile },
        { label: "Open Data Folder", click: () => shell.openPath(dataFolder) },
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit" },
      ],
    },
    { role: "editMenu" },
    { role: "viewMenu" },
    { role: "windowMenu" },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

if (stdioMode) {
  // Runs next to an open window, so no single-instance lock; quits when the client closes stdin.
  app.whenReady().then(async () => {
    app.dock?.hide();
    try {
      useAppData();
      await serveMcpOverStdio(loadHandler);
      app.exit(0);
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
} else if (!app.requestSingleInstanceLock()) {
  // One window, one server: a second launch focuses the running app instead.
  app.quit();
} else {
  /** @type {BrowserWindow | undefined} */
  let mainWindow;
  /** @type {string | undefined} */
  let appUrl;

  app.on("second-instance", () => {
    if (!mainWindow) {
      return;
    }

    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }

    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    try {
      const { url, password } = await startServer();

      appUrl = url;
      await signIn(url, password);
      restrictPages(url);
      buildMenu(() => mainWindow);
      mainWindow = createWindow(url);
      mainWindow.on("closed", () => (mainWindow = undefined));
    } catch (error) {
      dialog.showErrorBox(`${APP_NAME} couldn't start`, String((error instanceof Error && error.stack) || error));
      app.exit(1);
    }
  });

  app.on("activate", () => {
    // macOS: clicking the dock icon reopens the window; the server keeps running.
    if (!mainWindow && appUrl) {
      mainWindow = createWindow(appUrl);
      mainWindow.on("closed", () => (mainWindow = undefined));
    }
  });

  // Before the app ends: let its server close the history database and the MCP servers it started.
  app.once("will-quit", (event) => {
    if (!appUrl) {
      return;
    }

    event.preventDefault();

    /** @type {NodeJS.EventEmitter} */
    const events = process;

    events.once("tributary:closed", () => app.exit(0));
    events.emit("sveltekit:shutdown");
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });
}
