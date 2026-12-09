// main/migrations.js
// Creates the SQLite schema, tracked with PRAGMA user_version.
//
// A new database is created at the current version directly. When the schema
// changes, raise SCHEMA_VERSION and add a block that upgrades an existing
// database from the previous version. openDb() backs the file up first.

const SCHEMA_VERSION = 1;

function migrate(db) {
  const current = db.pragma("user_version", { simple: true });

  if (current === 0) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS year_config (
        year                    INTEGER PRIMARY KEY,
        fullday_start           TEXT    NOT NULL DEFAULT '08:00',
        fullday_end             TEXT    NOT NULL DEFAULT '16:27',
        halfday_start           TEXT    NOT NULL DEFAULT '08:00',
        halfday_end             TEXT    NOT NULL DEFAULT '11:57',
        lunch_minutes           INTEGER NOT NULL DEFAULT 30,
        vacation_days_per_year  INTEGER NOT NULL DEFAULT 25,
        vacation_days_carryover INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS day (
        date TEXT PRIMARY KEY,               -- YYYY-MM-DD
        workplace TEXT NOT NULL,             -- office|remote|both
        note TEXT NULL,
        updated_at TEXT NOT NULL             -- ISO timestamp
      );

      CREATE TABLE IF NOT EXISTS day_exception (
        date TEXT PRIMARY KEY,               -- YYYY-MM-DD
        name TEXT NOT NULL,
        type TEXT NOT NULL                   -- holiday|halfday
      );

      -- start_time/end_time are NULL for full-day types (vacation/parental/flexleave)
      CREATE TABLE IF NOT EXISTS pass (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL,                 -- FK to day.date
        start_time TEXT NULL,               -- HH:MM
        end_time TEXT NULL,                 -- HH:MM
        type TEXT NOT NULL,                 -- work|overtime|lunch|vab|sick|vacation|parental
        sort_order INTEGER NOT NULL DEFAULT 0,

        FOREIGN KEY(date) REFERENCES day(date) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_pass_date ON pass(date);

      -- Activity distribution
      CREATE TABLE IF NOT EXISTS project (
        id   INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE
      );

      CREATE TABLE IF NOT EXISTS month_project (
        year       INTEGER NOT NULL,
        month      INTEGER NOT NULL,
        project_id INTEGER NOT NULL REFERENCES project(id) ON DELETE CASCADE,
        sort_order INTEGER DEFAULT 0,
        PRIMARY KEY (year, month, project_id)
      );

      CREATE TABLE IF NOT EXISTS activity_entry (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        date       TEXT NOT NULL,
        project_id INTEGER NOT NULL REFERENCES project(id) ON DELETE CASCADE,
        minutes    REAL NOT NULL DEFAULT 0,
        UNIQUE(date, project_id)
      );

      -- ISO weeks marked as on-call weeks, e.g. 2026-W03
      CREATE TABLE IF NOT EXISTS on_call_week (
        week TEXT PRIMARY KEY
      );
    `);

    db.pragma(`user_version = ${SCHEMA_VERSION}`);
  }
}

module.exports = { migrate, SCHEMA_VERSION };
