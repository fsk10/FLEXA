// main/log.js
// A local log file for troubleshooting: %APPDATA%\FLEXA\logs\flexa.log
//
// Errors and warnings are always written. Detailed logging (what the app does,
// how long it takes) is written only when the user turns it on under
// Inställningar, Om appen. The file is capped at LOG_MAX_BYTES; the previous
// one is kept as flexa.old.log.
//
// The log holds no personal data. Messages describe what happened and how
// many, never registered times, dates, notes or names, and every line passes
// through sanitize() before it is written: the user's folder, user name and
// computer name are replaced, and any date or time of day is masked. Nothing
// is ever sent anywhere; the user decides whether to share the file.

const fs = require("fs");
const os = require("os");
const path = require("path");

const LOG_MAX_BYTES = 1024 * 1024;
const MESSAGE_MAX = 2000;
const LEVELS = ["error", "warn", "info", "debug"];

let logDir = null;
let verbose = false;
let started = false;
// Returns names the user has entered (projects, holidays) so they can be
// masked too; set by the IPC layer, which knows the database
let namesProvider = null;

// Replaces text that could identify the user or reveal registered data
function sanitize(text) {
  let s = String(text ?? "");
  const replaceAll = (needle, replacement) => {
    if (!needle || needle.length < 3) return;
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    s = s.replace(new RegExp(escaped, "gi"), replacement);
  };
  // The home folder in both slash styles, then any remaining user/computer name
  const home = os.homedir();
  replaceAll(home, "%USERPROFILE%");
  replaceAll(home.replace(/\\/g, "/"), "%USERPROFILE%");
  try {
    replaceAll(os.userInfo().username, "<user>");
  } catch {
    /* no user info available */
  }
  replaceAll(os.hostname(), "<computer>");
  // Names the user has entered
  if (namesProvider) {
    let names = [];
    try {
      names = namesProvider() ?? [];
    } catch {
      /* the database may not be open */
    }
    for (const name of names) replaceAll(String(name ?? "").trim(), "<name>");
  }
  // Dates and times of day, which could be registered data. A time is not
  // preceded or followed by a colon, so line:column in stack traces stays.
  s = s.replace(/\b\d{4}-\d{2}-\d{2}\b/g, "<date>");
  s = s.replace(/(?<![:\d])\d{1,2}:\d{2}(?![:\d])/g, "<time>");
  // E-mail addresses
  s = s.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "<email>");
  return s.length > MESSAGE_MAX ? s.slice(0, MESSAGE_MAX) + " …" : s;
}

function logFile() {
  return path.join(logDir, "flexa.log");
}

// Moves a full log aside so the file never grows beyond the cap
function rotateIfNeeded() {
  try {
    if (fs.statSync(logFile()).size < LOG_MAX_BYTES) return;
    fs.renameSync(logFile(), path.join(logDir, "flexa.old.log"));
  } catch {
    /* no log file yet */
  }
}

function append(line) {
  if (!logDir) return;
  try {
    fs.mkdirSync(logDir, { recursive: true });
    rotateIfNeeded();
    fs.appendFileSync(logFile(), line + "\n", "utf8");
  } catch {
    /* logging must never break the app */
  }
}

// When the event happened, in local time. This is added after sanitize(), so it
// is the only date and time in a line; registered data never gets this far.
function stamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function write(level, scope, message, err) {
  if (!LEVELS.includes(level)) level = "info";
  if ((level === "info" || level === "debug") && !verbose) return;
  let text = `${scope}: ${message}`;
  if (err) {
    text += ` | ${err.name || "Error"}: ${err.message || err}`;
    if (err.stack)
      text += `\n    ${String(err.stack).split("\n").slice(1, 6).join("\n    ").trim()}`;
  }
  append(`${stamp()} ${level.toUpperCase().padEnd(5)} ${sanitize(text)}`);
}

/**
 * Starts the log for this session. Called once the app knows its data folder.
 * @param {{ userDataPath: string, appVersion: string, verbose?: boolean }} opts
 */
function start({ userDataPath, appVersion, verbose: on = false }) {
  logDir = path.join(userDataPath, "logs");
  verbose = !!on;
  if (started) return;
  started = true;
  append(
    `${stamp()} START FLEXA ${appVersion} | Electron ${process.versions.electron} | ` +
      `Windows ${os.release()} ${os.arch()} | detaljerad loggning ${verbose ? "på" : "av"}`
  );
}

function setNamesProvider(fn) {
  namesProvider = typeof fn === "function" ? fn : null;
}

function setVerbose(on) {
  const next = !!on;
  if (next === verbose) return;
  verbose = next;
  append(`${stamp()} INFO  log: detaljerad loggning ${verbose ? "på" : "av"}`);
}

module.exports = {
  start,
  setVerbose,
  setNamesProvider,
  isVerbose: () => verbose,
  getLogDir: () => logDir,
  getLogFile: () => (logDir ? logFile() : null),
  sanitize,
  error: (scope, message, err) => write("error", scope, message, err),
  warn: (scope, message, err) => write("warn", scope, message, err),
  info: (scope, message) => write("info", scope, message),
  debug: (scope, message) => write("debug", scope, message),
  write,
};
