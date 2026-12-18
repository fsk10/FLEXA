// main.js
const fs = require("fs");
const path = require("path");
const { app, BrowserWindow, Menu, dialog, screen, session } = require("electron");
const { registerIpc } = require("./main/ipc");
const log = require("./main/log");
const location = require("./main/location");
const { openDb, closeDb, copyDatabaseFile, getSetting, setSetting } = require("./main/db");
const { zoomedMinSize } = require("./main/appConfig");

const DEFAULT_BOUNDS = { width: 1850, height: 1100 };
const BOUNDS_KEY = "ui.windowBounds";
const MAXIMIZED_KEY = "ui.windowMaximized";

let mainWindow;
let saveBoundsTimer = null;

// Chromium's sandbox cannot start its helper processes when the program
// itself lies on a network location, such as a home directory on a file
// server: the GPU process fails to launch and the app exits within seconds.
// From such a place the app runs without the operating-system sandbox. The
// window still has no Node access and context isolation stays on. A mapped
// drive letter resolves to its \\server\share path here.
function runsFromNetwork() {
  try {
    return fs.realpathSync.native(process.execPath).startsWith("\\\\");
  } catch {
    return process.execPath.startsWith("\\\\");
  }
}
const sandboxOff = app.isPackaged && runsFromNetwork();
if (sandboxOff) app.commandLine.appendSwitch("no-sandbox");

// The installer copies itself (about 110 MB) to %LOCALAPPDATA%\flexa-updater
// for auto-updates FLEXA does not have, and removes it again right after. A
// virus scanner can keep the copy locked during install, so remove anything
// left over here as well.
function removeUpdaterCopy() {
  const local = process.env.LOCALAPPDATA;
  if (!local || !path.isAbsolute(local)) return;
  fs.rm(path.join(local, "flexa-updater"), { recursive: true, force: true }, (err) => {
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

// ── Database at start-up ──────────────────────────────────────────────────────

// Portable mode keeps everything next to the program. It is decided before
// the single-instance lock is requested, since that lock lives in the data
// folder. Returns false when the folder next to the program cannot be written.
function initLocation() {
  try {
    location.init();
    return true;
  } catch {
    dialog.showErrorBox(
      "FLEXA",
      "Den portabla versionen sparar sin data i mappen data bredvid programmet, men den " +
        "mappen går inte att skriva i.\n\nFlytta FLEXA-mappen till en plats där du får spara " +
        "filer, till exempel Dokument eller ett USB-minne."
    );
    return false;
  }
}

// First start of the portable version on a computer where an installed FLEXA
// has data: offer to bring it along. Asked once, since an empty database is
// created right after a no.
function offerExistingData() {
  if (!location.isPortable()) return;
  const target = location.getDbPath();
  const existing = path.join(location.getDefaultUserData(), location.DB_FILE);
  if (fs.existsSync(target) || !fs.existsSync(existing)) return;

  const choice = dialog.showMessageBoxSync({
    type: "question",
    title: "FLEXA",
    message: "Vill du ta med dina registreringar?",
    detail:
      "Den här versionen av FLEXA är portabel och sparar allt i mappen data bredvid " +
      "programmet. På den här datorn finns redan registreringar från en tidigare FLEXA.\n\n" +
      "Kopiera dem om du vill fortsätta där du var. Originalet ligger kvar orört.",
    buttons: ["Kopiera hit", "Börja tomt"],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });
  if (choice !== 0) return;
  try {
    copyDatabaseFile(existing, target);
  } catch {
    log.error("db", "befintlig data kunde inte kopieras till den portabla mappen");
    dialog.showMessageBoxSync({
      type: "warning",
      title: "FLEXA",
      message: "Registreringarna kunde inte kopieras",
      detail:
        "FLEXA startar med en tom databas. Du kan flytta över dina registreringar med Exportera " +
        "och Importera under Inställningar.",
      buttons: ["OK"],
    });
  }
}

// A database the user has moved may be out of reach (network share, synced
// folder, removable disk). FLEXA then never starts on an empty or a local
// database by itself: the user decides.
function askAboutMissingDatabase() {
  const choice = dialog.showMessageBoxSync({
    type: "warning",
    title: "FLEXA",
    message: "Databasen kunde inte nås",
    detail:
      `Databasen ska ligga här:\n${location.getDbPath()}\n\n` +
      "Kontrollera att mappen går att nå, till exempel att nätverket eller synkningen är " +
      "igång, och försök igen.\n\n" +
      "Den lokala databasen på den här datorn innehåller inte det du registrerat efter att " +
      "databasen flyttades.",
    buttons: ["Försök igen", "Välj mapp…", "Använd lokal databas", "Avsluta"],
    defaultId: 0,
    cancelId: 3,
    noLink: true,
  });
  if (choice === 0) return true;
  if (choice === 1) {
    const picked = dialog.showOpenDialogSync({
      title: "Välj mappen där databasen ligger",
      buttonLabel: "Välj mapp",
      properties: ["openDirectory"],
    });
    if (!picked?.length) return true;
    if (fs.existsSync(path.join(picked[0], location.DB_FILE))) {
      location.setDataDir(picked[0]);
    } else {
      dialog.showMessageBoxSync({
        type: "info",
        title: "FLEXA",
        message: "Ingen FLEXA-databas i mappen",
        detail: "Mappen innehåller ingen fil med namnet flexa.sqlite.",
        buttons: ["OK"],
      });
    }
    return true;
  }
  if (choice === 2) {
    location.setDataDir(null);
    return true;
  }
  return false;
}

// Opens the database before any window exists. Returns false when the app
// should quit instead of starting.
function openDatabaseOrAsk() {
  for (;;) {
    try {
      openDb();
    } catch (err) {
      if (err.code === "DB_LOCATION_MISSING") {
        if (askAboutMissingDatabase()) continue;
        return false;
      }
      if (err.code === "DB_NEWER_SCHEMA") {
        dialog.showMessageBoxSync({
          type: "warning",
          title: "FLEXA",
          message: "Databasen kommer från en nyare version av FLEXA",
          detail:
            "Databasen har använts med en nyare version, till exempel på en annan dator. " +
            `Uppdatera FLEXA på den här datorn (nu ${app.getVersion()}) och starta igen.`,
          buttons: ["Avsluta"],
        });
        return false;
      }
      // Any other failure is in the log; the window opens and reports it
      return true;
    }

    const other = location.lockedByOther();
    if (other) {
      const choice = dialog.showMessageBoxSync({
        type: "warning",
        title: "FLEXA",
        message: `Databasen är öppen på datorn ${other}`,
        detail:
          "Två datorer som skriver i samma databas samtidigt kan skada den. Stäng FLEXA på den " +
          "andra datorn först.\n\n" +
          "Öppna ändå om du vet att FLEXA inte längre är igång där, till exempel om datorn " +
          "stängdes av utan att FLEXA avslutades.",
        buttons: ["Avsluta", "Öppna ändå"],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      if (choice !== 1) {
        closeDb();
        return false;
      }
    }
    try {
      location.takeLock();
    } catch {
      log.warn("db", "låsfilen bredvid databasen kunde inte skrivas");
    }
    return true;
  }
}

// When another computer has opened the shared database, this one must not
// keep writing to it. Checked each time the window gets focus.
let takeoverHandled = false;
async function checkTakeover() {
  if (takeoverHandled) return;
  const other = await location.takenOverBy();
  if (!other || takeoverHandled) return;
  takeoverHandled = true;
  closeDb();
  log.warn("db", "databasen har öppnats på en annan dator");
  const options = {
    type: "warning",
    title: "FLEXA",
    message: `Databasen har öppnats på datorn ${other}`,
    detail:
      "FLEXA på den här datorn har därför slutat använda den. Starta om för att läsa in det " +
      "som gäller nu. Stäng helst FLEXA på den andra datorn först.",
    buttons: ["Starta om", "Avsluta"],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  };
  const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
  const choice = win ? dialog.showMessageBoxSync(win, options) : dialog.showMessageBoxSync(options);
  if (choice === 0) app.relaunch();
  app.exit(0);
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
if (!initLocation()) {
  app.exit(1);
} else if (!app.requestSingleInstanceLock()) {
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
    if (sandboxOff) log.warn("main", "programmet körs från en nätverksplats, utan sandlåda");
    offerExistingData();
    if (!openDatabaseOrAsk()) {
      app.exit(0);
      return;
    }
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
    if (app.isPackaged && !location.isPortable()) removeUpdaterCopy();
  });

  app.on("browser-window-focus", checkTakeover);
  app.on("will-quit", () => location.releaseLock());
  app.on("window-all-closed", () => app.quit());
}
