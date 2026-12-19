// main/db.js
const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");
const { app } = require("electron");
const { migrate, SCHEMA_VERSION } = require("./migrations");
const log = require("./log");
const appConfig = require("./appConfig");
const location = require("./location");
const { isVersion, compareVersions } = require("./validate");
const { rollYearConfig, repairedDaysPerYear, savedDaysAsDaysLeft } = require("./calc");

const DEFAULTS = appConfig.defaults;

const BACKUP_DIR = "backups";
const BACKUPS_KEPT = 5;

// Settings that belong to this computer and not to the database, which may be
// shared by several computers with different screens. They are kept in
// local.json; a value saved in the database by an earlier version is used
// until the first local one is written.
const LOCAL_KEYS = ["ui.windowBounds", "ui.windowMaximized", "ui.zoomLevel"];

// The newest FLEXA that has used the database is remembered in it under this key
const NEWEST_VERSION_KEY = "app.newestVersion";

// The latest year whose vacation days have been looked over, see
// repairVacationDaysPerYear
const VACATION_CHECKED_KEY = "app.vacationCheckedYear";

// FLEXA 1.0.0 came out in December this year, see readSavedDaysAsDaysLeft
const FIRST_RELEASE_YEAR = 2026;

let db;
// Set when the open database has been used by a newer FLEXA than this one
let newerAppVersion = null;
// What the window is to tell the user about changes made here on their
// behalf. Handed over once, see takeNotices.
const notices = [];

// An error the start-up code and the move function recognise by its code
function dbError(code, message, cause) {
  return Object.assign(new Error(message, { cause }), { code });
}

/**
 * Returns the absolute path to the SQLite DB: in the per-user data folder, in
 * a folder the user has chosen, or next to the program in portable mode.
 */
function getDbPath() {
  return location.getDbPath();
}

function timestamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_` +
    `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  );
}

/**
 * Copies the database into backups\ next to it before a schema upgrade and
 * keeps only the newest BACKUPS_KEPT copies. VACUUM INTO gives a consistent
 * snapshot of an open connection.
 */
function backupBeforeUpgrade(conn, fromVersion) {
  const dir = path.join(location.getDataDir(), BACKUP_DIR);
  fs.mkdirSync(dir, { recursive: true });

  const file = path.join(dir, `flexa-schema${fromVersion}-${timestamp()}.sqlite`);
  conn.prepare("VACUUM INTO ?").run(file);
  log.info("db", `säkerhetskopia före uppgradering från schema ${fromVersion}`);

  const old = fs
    .readdirSync(dir)
    .filter((f) => /^flexa-schema\d+-.*\.sqlite$/.test(f))
    .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t)
    .slice(BACKUPS_KEPT);
  for (const { f } of old) fs.unlinkSync(path.join(dir, f));
}

function openDb() {
  if (db) return db;

  // A database the user has moved is never created here: if the folder cannot
  // be reached, starting with an empty file would split the data in two.
  const moved = location.isCustom();
  let conn;
  try {
    conn = new Database(getDbPath(), { fileMustExist: moved });
  } catch (err) {
    if (!moved) throw err;
    log.error("db", "den flyttade databasen kunde inte nås");
    throw dbError("DB_LOCATION_MISSING", "Databasen kunde inte nås.", err);
  }

  try {
    // Make foreign keys work in SQLite
    conn.pragma("foreign_keys = ON");

    // A database written by a newer FLEXA, for example on another computer
    // sharing the file, may hold things this version does not know about.
    const current = conn.pragma("user_version", { simple: true });
    if (current > SCHEMA_VERSION) {
      throw dbError("DB_NEWER_SCHEMA", "Databasen kommer från en nyare version av FLEXA.");
    }

    // An existing database on an older schema is backed up before it is changed.
    // If the backup fails the upgrade does not run.
    if (current > 0 && current < SCHEMA_VERSION) backupBeforeUpgrade(conn, current);

    migrate(conn);
    seedDefaults(conn);
    readSavedDaysAsDaysLeft(conn);
    noteAppVersion(conn);
    repairVacationDaysPerYear(conn);
    log.info(
      "db",
      current === 0 ? `ny databas skapad (schema ${SCHEMA_VERSION})` : `öppnad (schema ${current})`
    );
  } catch (err) {
    conn.close();
    if (err.code === "DB_NEWER_SCHEMA") {
      log.error("db", "databasen har ett nyare schema än den här versionen");
      throw err;
    }
    log.error("db", "databasen kunde inte öppnas eller uppgraderas", err);
    throw new Error("Databasen kunde inte öppnas eller uppgraderas.", { cause: err });
  }

  db = conn;
  return db;
}

// A database shared by several computers can be used by different versions of
// FLEXA. A newer schema is refused in openDb(); here an older app only learns
// that a newer one has been at the data, so the user can be told to update.
function noteAppVersion(conn) {
  newerAppVersion = null;
  const current = app.getVersion();
  if (!isVersion(current)) return;

  let stored = null;
  try {
    const row = conn.prepare("SELECT value FROM settings WHERE key = ?").get(NEWEST_VERSION_KEY);
    stored = row ? JSON.parse(row.value) : null;
  } catch {
    /* unreadable value: treated as missing */
  }

  if (!isVersion(stored) || compareVersions(current, stored) > 0) {
    conn
      .prepare(
        "INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value"
      )
      .run(NEWEST_VERSION_KEY, JSON.stringify(current));
  } else if (compareVersions(current, stored) < 0) {
    newerAppVersion = stored;
    log.warn("db", `databasen har använts med en nyare version (${stored})`);
  }
}

/** The newer FLEXA version that has used the open database, or null. */
function getNewerAppVersion() {
  openDb();
  return newerAppVersion;
}

// FLEXA 1.0.0 asked for "saved days" on top of the year's own. Those who set
// it up in December, when it came out, gave the days they had left to take.
// The first time a later version opens such a database the saved days are
// read as the days left to take that year, and the user is told.
// A database from 1.0.0 is known by having no newest version stored, so this
// has to run before noteAppVersion. Left alone: a database with days
// registered before that December (there the year's days are taken from what
// is registered), and one with later years than 1.0.0 can have made.
function readSavedDaysAsDaysLeft(conn) {
  const year = FIRST_RELEASE_YEAR;
  if (conn.prepare("SELECT 1 FROM settings WHERE key = ?").get(NEWEST_VERSION_KEY)) return;
  const rowOf = conn.prepare("SELECT * FROM year_config WHERE year = ?");
  const first = rowOf.get(year);
  if (!first) return;
  if (conn.prepare("SELECT 1 FROM year_config WHERE year > ? LIMIT 1").get(year + 1)) return;
  if (conn.prepare("SELECT 1 FROM pass WHERE date < ? LIMIT 1").get(`${year}-12-01`)) return;

  const usedOld = conn
    .prepare("SELECT COUNT(*) FROM pass WHERE type = 'vacation' AND date >= ? AND date <= ?")
    .pluck()
    .get(`${year}-01-01`, `${year}-12-31`);
  const next = rowOf.get(year + 1) ?? null;
  const change = savedDaysAsDaysLeft(
    first,
    next,
    vacationDaysUsed(year, conn),
    usedOld,
    DEFAULTS.vacationDaysPerYear
  );
  if (!change) return;

  const setCarryover = conn.prepare(
    "UPDATE year_config SET vacation_days_carryover = ? WHERE year = ?"
  );
  conn.transaction(() => {
    setCarryover.run(change.firstCarryover, year);
    if (next) setCarryover.run(change.nextCarryover, year + 1);
  })();
  notices.push({ type: "savedDaysAsLeft", year, left: change.left, perYear: change.nextPerYear });
  log.info("db", "sparade semesterdagar från en äldre version räknas som dagar kvar");
}

// FLEXA 1.0.0 gave every new year the app's default vacation days per year.
// The first time each year that this version opens the database, a row for
// the year that is already there can only have been made by such a version
// (this one makes it later, in yearConfigFor), so its days per year are put
// back to those of the year before. Done once per year: the year is then
// remembered, also across a settings reset, so that a number the user sets
// afterwards is left alone.
function repairVacationDaysPerYear(conn) {
  const year = new Date().getFullYear();
  let checked = null;
  try {
    const row = conn.prepare("SELECT value FROM settings WHERE key = ?").get(VACATION_CHECKED_KEY);
    checked = row ? JSON.parse(row.value) : null;
  } catch {
    /* unreadable value: treated as missing */
  }
  if (Number.isInteger(checked) && checked >= year) return;

  const daysOf = conn
    .prepare("SELECT vacation_days_per_year FROM year_config WHERE year = ?")
    .pluck();
  const perYear = repairedDaysPerYear(
    daysOf.get(year),
    daysOf.get(year - 1),
    DEFAULTS.vacationDaysPerYear
  );
  if (perYear !== null) {
    conn
      .prepare("UPDATE year_config SET vacation_days_per_year = ? WHERE year = ?")
      .run(perYear, year);
    notices.push({ type: "vacationRepaired", year, perYear });
    log.info("db", "semesterdagar per år återställda efter en äldre version");
  }
  conn
    .prepare(
      "INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value"
    )
    .run(VACATION_CHECKED_KEY, JSON.stringify(year));
}

/** The notices gathered since the last call. Each is handed over once. */
function takeNotices() {
  openDb();
  return notices.splice(0);
}

function closeDb() {
  if (!db) return;
  db.close();
  db = null;
}

// ── Moving the database ───────────────────────────────────────────────────────

/**
 * Looks at the folder a move is aimed at.
 * @returns {{ exists: boolean, valid?: boolean, newer?: boolean }}
 */
function inspectTarget(dir) {
  const file = path.join(dir, location.DB_FILE);
  if (!fs.existsSync(file)) return { exists: false };
  let conn;
  try {
    conn = new Database(file, { readonly: true, fileMustExist: true });
    const version = conn.pragma("user_version", { simple: true });
    const tables = conn
      .prepare(
        "SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table' AND name IN ('settings','day','pass')"
      )
      .get().c;
    return { exists: true, valid: version > 0 && tables === 3, newer: version > SCHEMA_VERSION };
  } catch {
    return { exists: true, valid: false };
  } finally {
    conn?.close();
  }
}

const ROW_COUNT_TABLES = ["day", "pass", "settings", "day_exception", "activity_entry"];

function rowCounts(conn) {
  return ROW_COUNT_TABLES.map((t) => conn.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c).join();
}

/**
 * Writes a consistent copy of the database conn to destFile and checks it:
 * the copy must pass SQLite's integrity check and hold as many rows.
 */
function copyDatabase(conn, destFile) {
  conn.prepare("VACUUM INTO ?").run(destFile);
  const copy = new Database(destFile, { readonly: true, fileMustExist: true });
  try {
    const intact = copy.pragma("integrity_check", { simple: true }) === "ok";
    if (!intact || rowCounts(copy) !== rowCounts(conn)) {
      throw new Error("copy does not match the source");
    }
  } catch (err) {
    copy.close();
    fs.rmSync(destFile, { force: true });
    throw err;
  }
  copy.close();
}

/** Copies a database file that is not open in this app, for the portable first start. */
function copyDatabaseFile(srcFile, destFile) {
  const src = new Database(srcFile, { readonly: true, fileMustExist: true });
  try {
    copyDatabase(src, destFile);
  } finally {
    src.close();
  }
}

// Moves a file into backups\ in the same folder under a dated name
function archive(file, label) {
  const dir = path.join(path.dirname(file), BACKUP_DIR);
  fs.mkdirSync(dir, { recursive: true });
  fs.renameSync(file, path.join(dir, `flexa-${label}-${timestamp()}.sqlite`));
}

/**
 * Switches the app to the database in targetDir.
 *   "copy":    the folder has no database, the current one is copied there
 *   "replace": the database there is put aside in backups\ and overwritten
 *   "adopt":   the database there is used as it is
 * The current database is left untouched if anything fails. When the standard
 * place is left, the file there is put aside in backups\ so that no outdated
 * copy is opened by mistake later. A shared folder that is left keeps its
 * file, since other computers may still use it.
 */
function moveDatabase(targetDir, mode) {
  const conn = openDb();
  const fromDir = location.getDataDir();
  const fromCustom = location.isCustom();
  const fromFile = getDbPath();
  const targetFile = path.join(targetDir, location.DB_FILE);

  if (mode !== "adopt") {
    fs.mkdirSync(targetDir, { recursive: true });
    if (mode === "replace" && fs.existsSync(targetFile)) archive(targetFile, "replaced");
    copyDatabase(conn, targetFile);
  }

  location.releaseLock();
  closeDb();
  location.setDataDir(targetDir);
  try {
    openDb();
    location.takeLock();
  } catch (err) {
    closeDb();
    location.setDataDir(fromCustom ? fromDir : null);
    openDb();
    location.takeLock();
    throw err;
  }

  if (!fromCustom) {
    try {
      archive(fromFile, "moved");
    } catch {
      log.warn("db", "den gamla databasfilen kunde inte läggas undan");
    }
  }
  log.info("db", "databasen har bytt plats");
}

function seedDefaults(dbConn) {
  const existingCount = dbConn.prepare("SELECT COUNT(*) AS c FROM settings").get().c;
  const isFirstInstall = existingCount === 0;

  const insert = dbConn.prepare(`
        INSERT INTO settings(key, value)
        VALUES (?, ?)
        ON CONFLICT(key) DO NOTHING
    `);

  const defaults = appConfig.defaults;

  insert.run("defaults.fulldayStart", JSON.stringify(defaults.fulldayStart));
  insert.run("defaults.fulldayEnd", JSON.stringify(defaults.fulldayEnd));
  insert.run("defaults.halfdayStart", JSON.stringify(defaults.halfdayStart));
  insert.run("defaults.halfdayEnd", JSON.stringify(defaults.halfdayEnd));
  insert.run("defaults.lunchMinutes", JSON.stringify(defaults.lunchMinutes));

  insert.run("defaults.vacationDaysPerYear", JSON.stringify(defaults.vacationDaysPerYear));
  insert.run("defaults.workplaceDefault", JSON.stringify(defaults.workplaceDefault));
  insert.run("defaults.officeTargetPercent", JSON.stringify(defaults.officeTargetPercent));

  insert.run("ui.timePickerMode", JSON.stringify("dropdown")); // "analog" | "dropdown"

  // Opening flex balance (set once at first run, never changed via settings UI)
  insert.run("balance.openingFlexMinutes", JSON.stringify(0));

  // First-run wizard: mark as done for upgrades, pending for new installs
  insert.run("app.setupDone", JSON.stringify(!isFirstInstall));
}

function getSetting(key) {
  if (LOCAL_KEYS.includes(key) && location.hasLocal(key)) return location.getLocal(key);
  const dbConn = openDb();
  const row = dbConn.prepare("SELECT value FROM settings WHERE key = ?").get(key);
  if (!row) return null;
  return JSON.parse(row.value);
}

function setSetting(key, value) {
  if (LOCAL_KEYS.includes(key)) {
    location.setLocal(key, value);
    return;
  }
  const dbConn = openDb();
  dbConn
    .prepare(
      `
        INSERT INTO settings(key, value)
        VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value
    `
    )
    .run(key, JSON.stringify(value));
}

// Forgets this computer's window size, position and zoom, as a settings reset does
function clearLocalSettings() {
  location.clearLocal(LOCAL_KEYS);
}

function getDefaultYearConfig() {
  return {
    year: null,
    fullday_start: DEFAULTS.fulldayStart,
    fullday_end: DEFAULTS.fulldayEnd,
    halfday_start: DEFAULTS.halfdayStart,
    halfday_end: DEFAULTS.halfdayEnd,
    lunch_minutes: DEFAULTS.lunchMinutes,
    vacation_days_per_year: DEFAULTS.vacationDaysPerYear,
    vacation_days_carryover: 0,
  };
}

function getYearConfig(year) {
  const dbConn = openDb();
  return dbConn.prepare("SELECT * FROM year_config WHERE year = ?").get(year) ?? null;
}

// What a year gets when it is stored for the first time without a value
const YEAR_DEFAULTS = {
  fullday_start: DEFAULTS.fulldayStart,
  fullday_end: DEFAULTS.fulldayEnd,
  halfday_start: DEFAULTS.halfdayStart,
  halfday_end: DEFAULTS.halfdayEnd,
  lunch_minutes: DEFAULTS.lunchMinutes,
  vacation_days_per_year: DEFAULTS.vacationDaysPerYear,
  vacation_days_carryover: 0,
};

// Stores the values given for a year. A year that already has settings keeps
// the ones not given; a new year gets the defaults for them.
// vacation_days_carryover is what the year has on top of its own days: saved
// days from earlier years, or a negative number when days were taken before
// the app was in use.
function setYearConfig(year, data) {
  const cols = Object.keys(YEAR_DEFAULTS);
  const params = { year };
  for (const col of cols) {
    params[col] = data[col] ?? null;
    params[`default_${col}`] = YEAR_DEFAULTS[col];
  }
  openDb()
    .prepare(
      `INSERT INTO year_config(year, ${cols.join(", ")})
       VALUES (@year, ${cols.map((col) => `COALESCE(@${col}, @default_${col})`).join(", ")})
       ON CONFLICT(year) DO UPDATE SET
         ${cols.map((col) => `${col} = COALESCE(@${col}, ${col})`).join(", ")}`
    )
    .run(params);
}

// The day type of the date of pass p, the way getDayType in calc.js gives it:
// a holiday or half day that is laid in decides, otherwise weekends are free.
const DAY_TYPE_SQL = `COALESCE(
  (SELECT e.type FROM day_exception e WHERE e.date = p.date),
  CASE WHEN strftime('%w', p.date) IN ('0', '6') THEN 'holiday' ELSE 'fullday' END
)`;

// Vacation days registered in a year, taken or planned. Vacation on a free
// day (weekend or public holiday) takes no day and is left out.
function vacationDaysUsed(year, conn = openDb()) {
  return conn
    .prepare(
      `SELECT COUNT(DISTINCT p.date) AS cnt FROM pass p
       WHERE p.type = 'vacation' AND p.date >= ? AND p.date <= ?
         AND ${DAY_TYPE_SQL} <> 'holiday'`
    )
    .get(`${year}-01-01`, `${year}-12-31`).cnt;
}

// Vacation and flex leave lying on a free day, from the given date on. The
// day editor refuses them, but a holiday may be laid in afterwards and an
// imported file may hold them.
function listLeaveOnFreeDays(fromDate) {
  return openDb()
    .prepare(
      `SELECT DISTINCT p.date, p.type FROM pass p
       WHERE p.type IN ('vacation', 'flexleave') AND p.date >= ?
         AND ${DAY_TYPE_SQL} = 'holiday'
       ORDER BY p.date
       LIMIT 50`
    )
    .all(fromDate);
}

// Settings for a year that has no row of its own, as it will start out when it
// becomes the current year: carried on from the nearest earlier year that has
// settings, see rollYearConfig. Null when no earlier year has any.
function projectYearConfig(year) {
  const dbConn = openDb();
  const base = dbConn
    .prepare("SELECT * FROM year_config WHERE year < ? ORDER BY year DESC LIMIT 1")
    .get(year);
  if (!base) return null;
  return rollYearConfig(base, year, vacationDaysUsed);
}

// Settings to calculate a year with. The current year gets a row of its own
// the first time it is asked for; other years are only read, so looking at a
// coming year stores nothing and its figures follow what is registered.
function yearConfigFor(year) {
  const existing = getYearConfig(year);
  if (existing) return existing;

  const projected = projectYearConfig(year);
  if (year !== new Date().getFullYear()) {
    return projected ?? { ...getDefaultYearConfig(), year };
  }

  // A new year has begun: the user is told what it starts with, since the
  // row is not changed by what is registered in earlier years after this
  if (projected) {
    notices.push({
      type: "newYear",
      year,
      perYear: projected.vacation_days_per_year,
      saved: projected.vacation_days_carryover,
    });
  }
  setYearConfig(year, {
    fullday_start: projected?.fullday_start,
    fullday_end: projected?.fullday_end,
    halfday_start: projected?.halfday_start,
    halfday_end: projected?.halfday_end,
    lunch_minutes: projected?.lunch_minutes,
    vacation_days_per_year: projected?.vacation_days_per_year,
    vacation_days_carryover: projected?.vacation_days_carryover,
  });
  return getYearConfig(year);
}

function listDayExceptions(year) {
  const dbConn = openDb();
  if (year == null) {
    return dbConn.prepare(`SELECT date, name, type FROM day_exception ORDER BY date ASC`).all();
  }
  const y = String(year).padStart(4, "0");
  return dbConn
    .prepare(
      `
        SELECT date, name, type FROM day_exception
        WHERE date >= ? AND date < ?
        ORDER BY date ASC
    `
    )
    .all(`${y}-01-01`, `${Number(y) + 1}-01-01`);
}

function upsertDayException(date, name, type) {
  const dbConn = openDb();
  dbConn
    .prepare(
      `
        INSERT INTO day_exception(date, name, type)
        VALUES (?, ?, ?)
        ON CONFLICT(date) DO UPDATE SET name=excluded.name, type=excluded.type
    `
    )
    .run(date, name, type);
}

function deleteDayException(date) {
  const dbConn = openDb();
  dbConn.prepare(`DELETE FROM day_exception WHERE date = ?`).run(date);
}

// ── Projects ──────────────────────────────────────────────────────────────────

function listAllProjects(dbConn) {
  return dbConn.prepare("SELECT id, name FROM project ORDER BY name ASC").all();
}

function getOrCreateProject(dbConn, name) {
  dbConn.prepare("INSERT OR IGNORE INTO project(name) VALUES (?)").run(name);
  return dbConn.prepare("SELECT id FROM project WHERE name = ?").get(name).id;
}

function addProjectToMonth(dbConn, year, month, projId) {
  const maxOrder = dbConn
    .prepare(
      "SELECT COALESCE(MAX(sort_order), -1) AS m FROM month_project WHERE year = ? AND month = ?"
    )
    .get(year, month).m;
  dbConn
    .prepare(
      "INSERT OR IGNORE INTO month_project(year, month, project_id, sort_order) VALUES (?, ?, ?, ?)"
    )
    .run(year, month, projId, maxOrder + 1);
}

function removeProjectFromMonth(dbConn, year, month, projId) {
  const yyyy = String(year).padStart(4, "0");
  const mm = String(month).padStart(2, "0");
  dbConn.transaction(() => {
    dbConn
      .prepare("DELETE FROM activity_entry WHERE project_id = ? AND date LIKE ?")
      .run(projId, `${yyyy}-${mm}-%`);
    dbConn
      .prepare("DELETE FROM month_project WHERE year = ? AND month = ? AND project_id = ?")
      .run(year, month, projId);
  })();
}

function listMonthProjects(dbConn, year, month) {
  return dbConn
    .prepare(
      `SELECT mp.project_id AS id, p.name, mp.sort_order
       FROM month_project mp
       JOIN project p ON p.id = mp.project_id
       WHERE mp.year = ? AND mp.month = ?
       ORDER BY mp.sort_order ASC, p.name ASC`
    )
    .all(year, month);
}

function copyPrevMonthProjects(dbConn, year, month) {
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevYear = month === 1 ? year - 1 : year;

  const prevProjects = dbConn
    .prepare(
      "SELECT project_id FROM month_project WHERE year = ? AND month = ? ORDER BY sort_order ASC"
    )
    .all(prevYear, prevMonth);

  if (prevProjects.length === 0) return;

  const maxOrder = dbConn
    .prepare(
      "SELECT COALESCE(MAX(sort_order), -1) AS m FROM month_project WHERE year = ? AND month = ?"
    )
    .get(year, month).m;

  const insert = dbConn.prepare(
    "INSERT OR IGNORE INTO month_project(year, month, project_id, sort_order) VALUES (?, ?, ?, ?)"
  );

  dbConn.transaction(() => {
    prevProjects.forEach((p, idx) => {
      insert.run(year, month, p.project_id, maxOrder + 1 + idx);
    });
  })();
}

function listActivityEntries(dbConn, year) {
  const yyyy = String(year).padStart(4, "0");
  return dbConn
    .prepare(
      `SELECT ae.date, ae.project_id, ae.minutes, p.name
       FROM activity_entry ae
       JOIN project p ON p.id = ae.project_id
       WHERE ae.date >= ? AND ae.date < ?
       ORDER BY ae.date ASC`
    )
    .all(`${yyyy}-01-01`, `${year + 1}-01-01`);
}

function setActivity(dbConn, date, projectId, minutes) {
  if (!minutes || minutes <= 0) {
    dbConn
      .prepare("DELETE FROM activity_entry WHERE date = ? AND project_id = ?")
      .run(date, projectId);
  } else {
    dbConn
      .prepare(
        `INSERT INTO activity_entry(date, project_id, minutes)
         VALUES (?, ?, ?)
         ON CONFLICT(date, project_id) DO UPDATE SET minutes = excluded.minutes`
      )
      .run(date, projectId, minutes);
  }
}

function renameProject(dbConn, projectId, newName) {
  dbConn.prepare("UPDATE project SET name = ? WHERE id = ?").run(String(newName).trim(), projectId);
}

module.exports = {
  openDb,
  closeDb,
  getDbPath,
  getNewerAppVersion,
  takeNotices,
  inspectTarget,
  moveDatabase,
  copyDatabaseFile,
  getSetting,
  setSetting,
  clearLocalSettings,
  getYearConfig,
  setYearConfig,
  yearConfigFor,
  vacationDaysUsed,
  listLeaveOnFreeDays,
  listDayExceptions,
  upsertDayException,
  deleteDayException,
  listAllProjects,
  getOrCreateProject,
  addProjectToMonth,
  removeProjectFromMonth,
  listMonthProjects,
  copyPrevMonthProjects,
  listActivityEntries,
  setActivity,
  renameProject,
};
