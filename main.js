// main.js
const path = require("path");
const { app, BrowserWindow, Menu, screen, session } = require("electron");
const { registerIpc } = require("./main/ipc");
const log = require("./main/log");
const { getSetting, setSetting } = require("./main/db");
const { zoomedMinSize } = require("./main/appConfig");

const DEFAULT_BOUNDS = { width: 1850, height: 1100 };
const BOUNDS_KEY = "ui.windowBounds";
const MAXIMIZED_KEY = "ui.windowMaximized";

let mainWindow;
let saveBoundsTimer = null;

// The installer copies itself (about 110 MB) to %LOCALAPPDATA%\flexa-updater
// for auto-updates FLEXA does not have, and removes it again right after. A
// virus scanner can keep the copy locked during install, so remove anything
// left over here as well.
function removeUpdaterCopy() {
  const local = process.env.LOCALAPPDATA;
  if (!local || !path.isAbsolute(local)) return;
  require("fs").rm(path.join(local, "flexa-updater"), { recursive: true, force: true }, (err) => {
    if (err) log.error("main", "flexa-updater kunde inte tas bort", err);
  });
}

// Only reuse a saved position if it still lands on a connected display, so a
// disconnected monitor cannot put the window off-screen.
function boundsAreVisible(b) {
  if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) return false;
  return screen.getAllDisplays().some((d) => {
    const wa = d.workArea;
    return (
      b.x < wa.x + wa.width &&
      b.x + b.width > wa.x &&
      b.y < wa.y + wa.height &&
      b.y + b.height > wa.y
    );
  });
}

function loadSavedBounds(min) {
  try {
    const saved = getSetting(BOUNDS_KEY);
    if (!saved || typeof saved !== "object") return null;
    const width = Math.max(min.width, Math.round(Number(saved.width) || DEFAULT_BOUNDS.width));
    const height = Math.max(min.height, Math.round(Number(saved.height) || DEFAULT_BOUNDS.height));
    const b = { width, height, x: Math.round(saved.x), y: Math.round(saved.y) };
    return boundsAreVisible(b) ? b : { width, height };
  } catch {
    return null;
  }
}

// Debounced so dragging a resize handle doesn't hammer the database
function scheduleSaveBounds() {
  if (saveBoundsTimer) clearTimeout(saveBoundsTimer);
  saveBoundsTimer = setTimeout(saveBoundsNow, 400);
}

function saveBoundsNow() {
  saveBoundsTimer = null;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    const maximized = mainWindow.isMaximized();
    setSetting(MAXIMIZED_KEY, maximized);
    // Skip size while maximized so restoring keeps the pre-maximize size
    if (maximized) return;
    // Size is content-based (useContentSize), position is the window frame's
    const content = mainWindow.getContentBounds();
    const frame = mainWindow.getBounds();
    setSetting(BOUNDS_KEY, {
      width: content.width,
      height: content.height,
      x: frame.x,
      y: frame.y,
    });
  } catch (err) {
    console.warn("Could not save window bounds:", err);
  }
}

function createWindow() {
  // The minimum depends on the saved zoom level, since zoomed-out content
  // needs less room. A window saved while zoomed out keeps its size on the
  // next launch.
  let zoomPercent = 100;
  try {
    const saved = getSetting("ui.zoomLevel");
    if (saved != null) zoomPercent = Number(saved);
  } catch {
    /* default 100 % */
  }
  const min = zoomedMinSize(zoomPercent);
  const saved = loadSavedBounds(min);

  mainWindow = new BrowserWindow({
    // Sizes below refer to the content area, not the window frame, so the
    // limits match the widths the layout actually breaks at.
    useContentSize: true,
    width: saved?.width ?? DEFAULT_BOUNDS.width,
    height: saved?.height ?? DEFAULT_BOUNDS.height,
    ...(saved?.x != null ? { x: saved.x, y: saved.y } : {}),
    // Below this the calendar layout starts breaking down
    minWidth: min.width,
    minHeight: min.height,
    autoHideMenuBar: true, // hides menu bar on Windows
    icon: path.join(__dirname, "renderer", "assets", "logo.png"),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // DevTools are only for development, the installed app has none
      devTools: !app.isPackaged,
      // Avoids any dictionary download for the spellchecker
      spellcheck: false,
      preload: path.join(__dirname, "preload", "preload.js"),
    },
  });

  try {
    if (getSetting(MAXIMIZED_KEY)) mainWindow.maximize();
  } catch {
    /* not maximized */
  }

  mainWindow.on("resize", scheduleSaveBounds);
  mainWindow.on("move", scheduleSaveBounds);
  mainWindow.on("maximize", scheduleSaveBounds);
  mainWindow.on("unmaximize", scheduleSaveBounds);
  mainWindow.on("close", saveBoundsNow);

  mainWindow.setMenuBarVisibility(false);

  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));

  if (!app.isPackaged) {
    // Uncomment to open DevTools with the app. "detach" opens it in its own
    // window: a docked panel narrows the content and can trip the layout
    // breakpoints, collapsing the sidebar.
    // mainWindow.webContents.openDevTools({ mode: "detach" });

    // Right-click anywhere to jump to that element in DevTools
    mainWindow.webContents.on("context-menu", (_evt, params) => {
      Menu.buildFromTemplate([
        {
          label: "Inspektera element",
          click: () => {
            mainWindow.webContents.inspectElement(params.x, params.y);
            if (mainWindow.webContents.isDevToolsFocused()) return;
            mainWindow.webContents.devToolsWebContents?.focus();
          },
        },
        { type: "separator" },
        { label: "Läs in på nytt", click: () => mainWindow.webContents.reload() },
        { label: "Växla DevTools", click: () => mainWindow.webContents.toggleDevTools() },
      ]).popup({ window: mainWindow });
    });
  }
}

// The window only ever shows the bundled page. Links, redirects and
// window.open are refused, so no web content can load inside the app.
app.on("web-contents-created", (_evt, contents) => {
  contents.on("render-process-gone", (_e, details) =>
    log.error(
      "window",
      `gränssnittet avslutades oväntat (${details.reason}, kod ${details.exitCode})`
    )
  );
  contents.on("unresponsive", () => log.warn("window", "gränssnittet svarar inte"));
  contents.on("responsive", () => log.info("window", "gränssnittet svarar igen"));
  contents.on("preload-error", (_e, _path, err) =>
    log.error("window", "preload misslyckades", err)
  );
  contents.on("will-navigate", (evt) => evt.preventDefault());
  contents.on("will-redirect", (evt) => evt.preventDefault());
  contents.on("will-attach-webview", (evt) => evt.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
});

// Only one instance may run, since two would write to the same database. A
// second launch exits at once and brings the running window to the front.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  // Unexpected errors in the main process end up in the log
  process.on("uncaughtException", (err) => log.error("main", "oväntat fel", err));
  process.on("unhandledRejection", (reason) =>
    log.error(
      "main",
      "ohanterat löfte",
      reason instanceof Error ? reason : new Error(String(reason))
    )
  );

  app.whenReady().then(() => {
    log.start({ userDataPath: app.getPath("userData"), appVersion: app.getVersion() });
    try {
      log.setVerbose(getSetting("app.verboseLog") === true);
    } catch (err) {
      log.error("main", "inställningarna kunde inte läsas", err);
    }

    // Remove default application menu (File/Edit/View/...)
    Menu.setApplicationMenu(null);

    // The app needs no browser permissions (camera, microphone, location,
    // notifications and so on), so every request and check is refused.
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) =>
      callback(false)
    );
    session.defaultSession.setPermissionCheckHandler(() => false);

    registerIpc(() => mainWindow, screen);
    createWindow();
    if (app.isPackaged) removeUpdaterCopy();
  });

  app.on("window-all-closed", () => app.quit());
}
