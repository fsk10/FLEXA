// main/location.js
// Where FLEXA keeps its data, and the few values that belong to this computer
// rather than to the database.
//
// Installed version: everything is in the per-user data folder
// (%APPDATA%\FLEXA) unless the user has moved the database to a folder of
// their own, for example a home directory or a synced folder shared by several
// computers. The pointer to that folder cannot live in the database itself, so
// it is kept in local.json in the per-user data folder, together with the
// window size, position and zoom, which differ between computers.
//
// Portable version: the zip holds a marker file next to FLEXA.exe. When it is
// present the whole data folder (database, backups, log, browser profile) is
// data\ next to the program, so nothing is left on the computer.

const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { app } = require("electron");

const DB_FILE = "flexa.sqlite";
const LOCAL_FILE = "local.json";
const LOCK_FILE = "flexa.lock";
const PORTABLE_MARKER = "FLEXA-portable.txt";
const PORTABLE_DATA_DIR = "data";

let initialised = false;
let portable = false;
// The per-user data folder as Electron first reports it, before portable mode
// redirects it
let defaultUserData = null;
let cache = null;
// Identifies this run of the app in the lock file
const lockId = crypto.randomUUID();

/**
 * Decides once whether the app runs in portable mode. Must be called before
 * the single-instance lock is requested, since that lock lives in the data
 * folder. Throws if the portable data folder cannot be created.
 * @param {{ exeDir?: string, packaged?: boolean }} [opts] - for tests
 */
function init({ exeDir = path.dirname(process.execPath), packaged = app.isPackaged } = {}) {
  if (initialised) return;
  initialised = true;
  defaultUserData = app.getPath("userData");
  if (!packaged || !fs.existsSync(path.join(exeDir, PORTABLE_MARKER))) return;

  const dir = path.join(exeDir, PORTABLE_DATA_DIR);
  fs.mkdirSync(dir, { recursive: true });
  fs.accessSync(dir, fs.constants.W_OK);
  app.setPath("userData", dir);
  portable = true;
}

const isPortable = () => portable;
const getDefaultUserData = () => defaultUserData ?? app.getPath("userData");

// ── local.json ────────────────────────────────────────────────────────────────

function localFile() {
  return path.join(app.getPath("userData"), LOCAL_FILE);
}

function readLocal() {
  if (cache) return cache;
  cache = {};
  try {
    const parsed = JSON.parse(fs.readFileSync(localFile(), "utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) cache = parsed;
  } catch {
    /* no file yet, or unreadable: start empty */
  }
  if (!cache.settings || typeof cache.settings !== "object") cache.settings = {};
  return cache;
}

// Written to a temporary file first, so a crash never leaves half a file
function writeLocal() {
  const file = localFile();
  const tmp = `${file}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(readLocal(), null, 2), "utf8");
  fs.renameSync(tmp, file);
}

const hasLocal = (key) => Object.hasOwn(readLocal().settings, key);
const getLocal = (key) => (hasLocal(key) ? readLocal().settings[key] : null);

function setLocal(key, value) {
  readLocal().settings[key] = value;
  writeLocal();
}

function clearLocal(keys) {
  const settings = readLocal().settings;
  let changed = false;
  for (const key of keys) {
    if (Object.hasOwn(settings, key)) {
      delete settings[key];
      changed = true;
    }
  }
  if (changed) writeLocal();
}

// ── Data folder ───────────────────────────────────────────────────────────────

const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

// The folder the user has chosen, or null when the database is in its
// standard place. Anything but an absolute path is ignored.
function customDir() {
  if (portable) return null;
  const dir = readLocal().dataDir;
  if (typeof dir !== "string" || !path.isAbsolute(dir)) return null;
  const resolved = path.resolve(dir);
  return samePath(resolved, app.getPath("userData")) ? null : resolved;
}

const isCustom = () => customDir() !== null;
const getDataDir = () => customDir() ?? app.getPath("userData");
const getDbPath = () => path.join(getDataDir(), DB_FILE);

/** Points the app at a folder of the user's choice, or back to the standard one with null. */
function setDataDir(dir) {
  const local = readLocal();
  if (dir == null || samePath(dir, app.getPath("userData"))) delete local.dataDir;
  else local.dataDir = path.resolve(dir);
  writeLocal();
}

// ── Lock file ─────────────────────────────────────────────────────────────────
// The single-instance lock only covers one computer. A database in a shared
// folder gets a small file next to it naming the computer that has it open, so
// a second computer can warn before both write to the same file.

const lockFile = () => path.join(getDataDir(), LOCK_FILE);
const hostName = () => os.hostname();

function parseLock(text) {
  try {
    const lock = JSON.parse(text);
    if (lock && typeof lock.host === "string" && typeof lock.id === "string") return lock;
  } catch {
    /* not a lock file */
  }
  return null;
}

function readLock(file = lockFile()) {
  try {
    return parseLock(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** The name of another computer that has the database in dir open, or null. */
function lockedByOther(dir = getDataDir()) {
  const lock = readLock(path.join(dir, LOCK_FILE));
  if (!lock || lock.host.toLowerCase() === hostName().toLowerCase()) return null;
  return lock.host.slice(0, 64);
}

function takeLock() {
  if (!isCustom()) return;
  const lock = { host: hostName(), id: lockId, since: new Date().toISOString() };
  fs.writeFileSync(lockFile(), JSON.stringify(lock), "utf8");
}

/**
 * Resolves to the computer that has taken the database over, or null while
 * this run still holds the lock. A missing or unreadable lock file counts as
 * still ours: a share that is briefly away must not look like a takeover.
 */
async function takenOverBy() {
  if (!isCustom()) return null;
  let text;
  try {
    text = await fs.promises.readFile(lockFile(), "utf8");
  } catch {
    return null;
  }
  const lock = parseLock(text);
  if (!lock || lock.id === lockId) return null;
  return lock.host.slice(0, 64);
}

function releaseLock() {
  if (!isCustom()) return;
  try {
    if (readLock()?.id === lockId) fs.unlinkSync(lockFile());
  } catch {
    /* the folder may be gone; nothing to release */
  }
}

module.exports = {
  DB_FILE,
  init,
  isPortable,
  getDefaultUserData,
  hasLocal,
  getLocal,
  setLocal,
  clearLocal,
  isCustom,
  getDataDir,
  getDbPath,
  setDataDir,
  samePath,
  lockedByOther,
  takeLock,
  takenOverBy,
  releaseLock,
};
