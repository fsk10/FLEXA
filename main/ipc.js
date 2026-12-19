// main/ipc.js
const { ipcMain, app, dialog, clipboard, shell } = require("electron");
const fs = require("fs");
const path = require("path");
const {
  openDb,
  getDbPath,
  getNewerAppVersion,
  takeNotices,
  inspectTarget,
  moveDatabase,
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
} = require("./db");
const { computeDaySummary, getDayType, timeToMinutes, endTimeToMinutes } = require("./calc");
const appConfig = require("./appConfig");
const log = require("./log");
const location = require("./location");
const v = require("./validate");
const { DATE_RE, TIME_RE, VALID_WORKPLACES, VALID_PASS_TYPES, check } = v;
const FULL_DAY_TYPES = new Set(["vacation", "flexleave"]);

// Import files larger than this are refused before they are read
const IMPORT_MAX_BYTES = 20 * 1024 * 1024;

// ── File access ───────────────────────────────────────────────────────────────
// The main process only reads or writes a file the user picked in one of its
// own dialogs. A path is approved when the dialog returns it and used once.
const approvedPaths = new Set();

function approvePath(filePath) {
  if (filePath) approvedPaths.add(filePath);
  return filePath;
}

function takeApprovedPath(filePath) {
  if (typeof filePath !== "string" || !approvedPaths.has(filePath)) return false;
  approvedPaths.delete(filePath);
  return true;
}

// ── Import validation helpers ─────────────────────────────────────────────────

/**
 * Validates import data before writing to DB.
 * Returns { errors, sanitized } where errors aborts the import and
 * sanitized is a copy of data with invalid-but-fixable values cleaned up.
 */
function validateImportRecords(data) {
  const errors = [];
  const sanitized = { ...data };

  if (Array.isArray(data.days)) {
    sanitized.days = data.days.map((r, i) => {
      const label = `dag ${i + 1} (${r.date ?? "inget datum"})`;
      if (!r.date || !DATE_RE.test(r.date)) {
        errors.push(`Ogiltigt datum i ${label}`);
        return r;
      }
      const workplace = r.workplace != null ? r.workplace : null;
      if (workplace !== null && !VALID_WORKPLACES.has(workplace)) {
        // Sanitize to null rather than blocking: an unknown workplace is not critical
        return { ...r, workplace: null };
      }
      return r;
    });
  }

  if (Array.isArray(data.passes)) {
    const dayDates = new Set((sanitized.days ?? []).map((d) => d.date));
    for (let i = 0; i < data.passes.length; i++) {
      const r = data.passes[i];
      const label = `pass ${i + 1} (${r.date ?? "inget datum"})`;
      if (!r.date || !DATE_RE.test(r.date)) {
        errors.push(`Ogiltigt datum i ${label}`);
        continue;
      }
      if (!dayDates.has(r.date)) {
        errors.push(`Pass ${i + 1}: datum ${r.date} saknas i dagslistan`);
        continue;
      }
      if (!r.type || !VALID_PASS_TYPES.has(r.type)) {
        errors.push(`Pass ${i + 1}: okänd typ "${r.type ?? ""}"`);
        continue;
      }
      if (r.start_time != null && !TIME_RE.test(r.start_time)) {
        errors.push(`Pass ${i + 1}: ogiltigt start_time "${r.start_time}"`);
      }
      if (r.end_time != null && !TIME_RE.test(r.end_time)) {
        errors.push(`Pass ${i + 1}: ogiltigt end_time "${r.end_time}"`);
      }
    }
  }

  if (Array.isArray(data.activityEntries)) {
    for (let i = 0; i < data.activityEntries.length; i++) {
      const r = data.activityEntries[i];
      if (typeof r.minutes !== "number" || r.minutes <= 0) {
        errors.push(`Aktivitetspost ${i + 1}: minutes måste vara ett positivt tal`);
      }
    }
  }

  if (Array.isArray(data.onCallWeeks)) {
    data.onCallWeeks.forEach((w, i) => {
      if (!v.isWeek(w)) errors.push(`Beredskapsvecka ${i + 1}: ogiltig vecka`);
    });
  }

  return { errors, sanitized };
}

/**
 * Validates the parts of an import file that validateImportRecords does not:
 * settings, working hours per year, holidays and the activity tables. Returns
 * a list of errors; an empty list means the file may be imported.
 */
function validateImportExtras(data) {
  const errors = [];
  const list = (name) => (data[name] === undefined ? [] : data[name]);
  for (const name of [
    "days",
    "passes",
    "settings",
    "yearConfigs",
    "holidays",
    "projects",
    "monthProjects",
    "activityEntries",
    "onCallWeeks",
  ]) {
    if (data[name] !== undefined && !Array.isArray(data[name])) {
      errors.push(`Fältet ${name} har fel format`);
    }
  }
  if (errors.length) return errors;

  list("settings").forEach((r, i) => {
    if (!v.isSettingKey(r?.key)) errors.push(`Inställning ${i + 1}: okänd nyckel`);
    else if (typeof r.value !== "string" || r.value.length > v.SETTING_VALUE_MAX) {
      errors.push(`Inställning ${i + 1}: ogiltigt värde`);
    }
  });
  list("yearConfigs").forEach((r, i) => {
    const times = [r?.fullday_start, r?.fullday_end, r?.halfday_start, r?.halfday_end];
    if (
      !v.isYear(r?.year) ||
      !times.every(v.isTime) ||
      !v.isIntInRange(r.lunch_minutes, 0, 480) ||
      !v.isIntInRange(r.vacation_days_per_year, 0, 365) ||
      !(r.vacation_days_carryover == null || v.isIntInRange(r.vacation_days_carryover, -365, 365))
    ) {
      errors.push(`Arbetstider ${i + 1}: ogiltiga värden`);
    }
  });
  list("holidays").forEach((r, i) => {
    if (!v.isDate(r?.date) || !v.isName(r.name) || !v.VALID_DAY_EXCEPTION_TYPES.has(r.type)) {
      errors.push(`Helgdag ${i + 1}: ogiltig post`);
    }
  });
  list("days").forEach((r, i) => {
    if (!v.isNote(r?.note)) errors.push(`Dag ${i + 1}: anteckningen är för lång`);
  });
  list("projects").forEach((r, i) => {
    if (!v.isId(r?.id) || !v.isName(r.name)) errors.push(`Projekt ${i + 1}: ogiltig post`);
  });
  list("monthProjects").forEach((r, i) => {
    if (!v.isYear(r?.year) || !v.isMonth(r.month) || !v.isId(r.project_id)) {
      errors.push(`Projekt per månad ${i + 1}: ogiltig post`);
    }
  });
  list("activityEntries").forEach((r, i) => {
    if (!v.isDate(r?.date) || !v.isId(r.project_id)) {
      errors.push(`Aktivitetspost ${i + 1}: ogiltigt datum eller projekt`);
    }
  });
  return errors;
}

// "12 dagar, 30 pass, 3 projekt": how much an export or import held
function describeCounts(data) {
  const parts = [
    ["days", "dagar"],
    ["passes", "pass"],
    ["holidays", "helgdagar"],
    ["projects", "projekt"],
    ["activityEntries", "aktivitetsposter"],
    ["onCallWeeks", "beredskapsveckor"],
    ["settings", "inställningar"],
  ]
    .filter(([key]) => Array.isArray(data[key]))
    .map(([key, label]) => `${data[key].length} ${label}`);
  return parts.join(", ") || "inget innehåll";
}

function friendlyDbError(err) {
  if (err.message.includes("FOREIGN KEY"))
    return "En post refererar till ett datum som saknas i dagslistan.";
  if (err.message.includes("UNIQUE constraint")) return "Dubblett hittades vid import.";
  log.error("db", "databasfel", err);
  return "Ett fel uppstod i databasen.";
}

/**
 * Registers IPC handlers that the renderer (UI) can call via preload.
 * @param {() => Electron.BrowserWindow} getWin - getter for the main window
 * @param {Electron.Screen} screen - Electron screen module
 */
// ── Reset helpers ────────────────────────────────────────────────────────────

// Replace all settings with the defaults and reset this year's working hours.
// Shared by "reset settings" and the factory reset; call inside a transaction.
function resetSettingsToDefaults(db) {
  const d = appConfig.defaults;
  clearLocalSettings();
  // Which FLEXA version has used the database, and which year's vacation days
  // have been looked over, are not settings of the user's
  const KEPT = ["app.newestVersion", "app.vacationCheckedYear"];
  const kept = KEPT.map((key) => ({
    key,
    row: db.prepare("SELECT value FROM settings WHERE key = ?").get(key),
  }));
  db.prepare("DELETE FROM settings").run();
  const ins = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)");
  for (const { key, row } of kept) if (row) ins.run(key, row.value);
  ins.run("defaults.fulldayStart", JSON.stringify(d.fulldayStart));
  ins.run("defaults.fulldayEnd", JSON.stringify(d.fulldayEnd));
  ins.run("defaults.halfdayStart", JSON.stringify(d.halfdayStart));
  ins.run("defaults.halfdayEnd", JSON.stringify(d.halfdayEnd));
  ins.run("defaults.lunchMinutes", JSON.stringify(d.lunchMinutes));
  ins.run("defaults.vacationDaysPerYear", JSON.stringify(d.vacationDaysPerYear));
  ins.run("defaults.workplaceDefault", JSON.stringify(d.workplaceDefault));
  ins.run("defaults.officeTargetPercent", JSON.stringify(d.officeTargetPercent));
  ins.run("ui.timePickerMode", JSON.stringify("dropdown"));
  ins.run("balance.openingFlexMinutes", JSON.stringify(0));
  ins.run("app.setupDone", JSON.stringify(false));

  db.prepare(
    `
    INSERT INTO year_config (year, fullday_start, fullday_end, halfday_start, halfday_end,
      lunch_minutes, vacation_days_per_year, vacation_days_carryover)
    VALUES (?,?,?,?,?,?,?,0)
    ON CONFLICT(year) DO UPDATE SET
      fullday_start=excluded.fullday_start, fullday_end=excluded.fullday_end,
      halfday_start=excluded.halfday_start, halfday_end=excluded.halfday_end,
      lunch_minutes=excluded.lunch_minutes,
      vacation_days_per_year=excluded.vacation_days_per_year,
      vacation_days_carryover=0
  `
  ).run(
    new Date().getFullYear(),
    d.fulldayStart,
    d.fulldayEnd,
    d.halfdayStart,
    d.halfdayEnd,
    d.lunchMinutes,
    d.vacationDaysPerYear
  );
}

function registerIpc(getWin, screen) {
  // Every channel goes through here: failures always reach the log, and with
  // detailed logging each call is recorded with how long it took.
  // Project and holiday names are masked in the log like other personal data
  log.setNamesProvider(() => {
    const db = openDb();
    return [
      ...db.prepare("SELECT name FROM project").pluck().all(),
      ...db.prepare("SELECT DISTINCT name FROM day_exception").pluck().all(),
    ];
  });

  const QUIET = new Set(["settings:get", "log:write"]);
  const handle = (channel, fn) =>
    ipcMain.handle(channel, async (...args) => {
      const t0 = Date.now();
      try {
        const result = await fn(...args);
        if (!QUIET.has(channel)) log.debug("ipc", `${channel} ${Date.now() - t0} ms`);
        return result;
      } catch (err) {
        if (err?.expected) log.warn("ipc", `${channel}: ${err.message}`);
        else log.error("ipc", channel, err);
        throw err;
      }
    });

  handle("app:getInfo", () => {
    return {
      version: app.getVersion(),
      dbPath: getDbPath(),
      dbMoved: location.isCustom(),
      portable: location.isPortable(),
      // Set when a newer FLEXA has used this database, see noteAppVersion
      dbNewerVersion: getNewerAppVersion(),
    };
  });

  // What happened to the vacation days when the database was opened or a new
  // year began. Asking makes sure the current year has its settings.
  handle("app:takeNotices", () => {
    yearConfigFor(new Date().getFullYear());
    return takeNotices();
  });

  // ── Database location ─────────────────────────────────────────────────────
  // The folder is picked in a dialog owned by the main process and never
  // passes through the window.

  async function switchDatabase(targetDir) {
    const target = path.resolve(targetDir);
    if (location.samePath(target, location.getDataDir())) {
      return { ok: false, error: "Databasen ligger redan i den mappen." };
    }

    let mode = "copy";
    const found = inspectTarget(target);
    if (found.exists) {
      if (!found.valid) {
        return {
          ok: false,
          error: "Filen flexa.sqlite i mappen är inte en FLEXA-databas. Välj en annan mapp.",
        };
      }
      if (found.newer) {
        return {
          ok: false,
          error:
            "Databasen i mappen kommer från en nyare version av FLEXA. Uppdatera FLEXA på den här datorn först.",
        };
      }
      const other = location.lockedByOther(target);
      const options = {
        type: "question",
        title: "FLEXA",
        message: "Det finns redan en FLEXA-databas i mappen",
        detail:
          "Använd den om du vill ha samma registreringar som på en annan dator. Det som finns " +
          "på den här datorn sparas då undan bland säkerhetskopiorna.\n\n" +
          "Ersätt skriver över databasen i mappen med den här datorns registreringar. Den " +
          "gamla sparas i mappen backups." +
          (other ? `\n\nDatabasen i mappen är just nu öppen på datorn ${other}.` : ""),
        buttons: ["Använd den befintliga", "Ersätt med den här datorns", "Avbryt"],
        defaultId: 0,
        cancelId: 2,
        noLink: true,
      };
      const win = getWin();
      const { response } = await (win
        ? dialog.showMessageBox(win, options)
        : dialog.showMessageBox(options));
      if (response === 2) return { ok: false, canceled: true };
      mode = response === 0 ? "adopt" : "replace";
    }

    try {
      moveDatabase(target, mode);
    } catch (err) {
      log.error("db", `databasen kunde inte byta plats (${err?.code ?? "okänt fel"})`);
      return {
        ok: false,
        error:
          "Databasen kunde inte läggas i mappen. Kontrollera att mappen går att nå och att du får skriva i den.",
      };
    }
    return { ok: true, mode };
  }

  handle("db:move", async () => {
    if (location.isPortable())
      return { ok: false, error: "Den portabla versionen har sin data bredvid programmet." };
    const options = {
      title: "Välj mapp för databasen",
      buttonLabel: "Välj mapp",
      properties: ["openDirectory", "createDirectory"],
    };
    const win = getWin();
    const { canceled, filePaths } = await (win
      ? dialog.showOpenDialog(win, options)
      : dialog.showOpenDialog(options));
    if (canceled || !filePaths.length) return { ok: false, canceled: true };
    return switchDatabase(filePaths[0]);
  });

  handle("db:resetLocation", async () => {
    if (!location.isCustom())
      return { ok: false, error: "Databasen ligger redan på standardplatsen." };
    return switchDatabase(app.getPath("userData"));
  });

  // After the database has changed place the whole window is loaded again, so
  // theme, zoom and every view come from the new database.
  handle("window:reload", () => {
    getWin()?.webContents.reload();
    return { ok: true };
  });

  // Used by the error dialog's copy button. The preload runs sandboxed and
  // has no clipboard access of its own.
  handle("clipboard:writeText", async (_evt, text) => {
    if (typeof text !== "string" || text.length > 100000) return { ok: false };
    await clipboard.writeText(text);
    return { ok: true };
  });

  // The renderer scales the page content via CSS; here we only shrink the
  // window's minimum size to match (see appConfig.zoomedMinSize).
  handle("window:setZoom", (_evt, percent) => {
    const win = getWin();
    if (!win) return { percent: appConfig.ZOOM_MAX };

    const pct = appConfig.clampZoom(percent);
    const { width, height } = appConfig.zoomedMinSize(pct);
    win.setMinimumSize(width, height);

    // Zooming in raises the minimum, but Windows does not grow a window that
    // is already smaller. Grow it here, kept inside the screen's work area.
    if (!win.isMaximized() && !win.isFullScreen()) {
      const b = win.getBounds();
      if (b.width < width || b.height < height) {
        const area = screen.getDisplayMatching(b).workArea;
        const w = Math.min(Math.max(b.width, width), area.width);
        const h = Math.min(Math.max(b.height, height), area.height);
        const x = Math.min(Math.max(b.x, area.x), area.x + area.width - w);
        const y = Math.min(Math.max(b.y, area.y), area.y + area.height - h);
        win.setBounds({ x, y, width: w, height: h });
      }
    }

    return { percent: pct };
  });

  handle("window:fitToScreen", (_evt, { frameH }) => {
    const win = getWin();
    if (!win) return { hideSummary: false };

    // Use the display where the window currently lives, not the primary display
    const winBounds = win.getBounds();
    const currentDisplay = screen.getDisplayNearestPoint({
      x: winBounds.x + Math.round(winBounds.width / 2),
      y: winBounds.y + Math.round(winBounds.height / 2),
    });
    const { x: workX, y: workY, width: screenW, height: screenH } = currentDisplay.workArea;
    const rawScreenW = currentDisplay.bounds.width;
    const rawScreenH = currentDisplay.bounds.height;

    // ── Preset table ─────────────────────────────────────────────────────────────
    // Fixed window sizes for specific screen resolutions.
    // Add more entries here as new resolutions are tested.
    // { sw, sh }         = raw screen resolution to match
    // { w, h }           = desired outer window size
    // hideSummary        = whether to hide the summary boxes
    // collapseSidebar    = whether to collapse the left sidebar
    const PRESETS = [
      { sw: 1440, sh: 900, w: 1440, h: 900, hideSummary: true, collapseSidebar: true },
      { sw: 1920, sh: 1080, w: 1750, h: 980, hideSummary: false, collapseSidebar: false },
      { sw: 2560, sh: 1440, w: 1850, h: 1100, hideSummary: false, collapseSidebar: false },
    ];

    const preset = PRESETS.find((p) => p.sw === rawScreenW && p.sh === rawScreenH);

    if (preset) {
      const optW = Math.min(preset.w, screenW);
      const optH = Math.min(preset.h, screenH);
      if (win.isMaximized()) win.unmaximize();
      const x = workX + Math.round((screenW - optW) / 2);
      const y = workY + Math.round((screenH - optH) / 2);
      win.setBounds({ x, y, width: optW, height: optH });
      return { hideSummary: preset.hideSummary, collapseSidebar: preset.collapseSidebar };
    }

    // ── Fallback: maximize (for resolutions without a preset) ─────────────────
    win.maximize();
    const actualViewportH = screenH - frameH;
    const MIN_CELL = 92;
    const CLAMP_FACTOR = 0.105;
    const actualCellH = Math.min(
      Math.max(MIN_CELL, Math.round(CLAMP_FACTOR * actualViewportH)),
      120
    );
    const hideSummary = (rawScreenW < 1920 && rawScreenH < 1200) || actualCellH <= MIN_CELL;
    const collapseSidebar = rawScreenW <= 1440;
    return { hideSummary, collapseSidebar };
  });

  handle("settings:get", (_evt, key) => {
    check(v.isSettingKey(key));
    return getSetting(key);
  });

  handle("settings:set", async (_evt, payload) => {
    const { key, value } = payload ?? {};
    check(v.isSettingKey(key));
    const json = JSON.stringify(value);
    check(json !== undefined && json.length <= v.SETTING_VALUE_MAX);
    await setSetting(key, value);
    return { ok: true };
  });

  handle("yearConfig:get", (_evt, year) => {
    check(v.isYear(year));
    return getYearConfig(year);
  });

  handle("yearConfig:set", (_evt, year, data) => {
    check(v.isYear(year) && data && typeof data === "object");
    const optional = (val, test) => val == null || test(val);
    check(
      ["fullday_start", "fullday_end", "halfday_start", "halfday_end"].every((k) =>
        optional(data[k], v.isTime)
      ) &&
        optional(data.lunch_minutes, (n) => v.isIntInRange(n, 0, 480)) &&
        optional(data.vacation_days_per_year, (n) => v.isIntInRange(n, 0, 365)) &&
        optional(data.vacation_days_left, (n) => v.isIntInRange(n, -365, 730))
    );
    const config = { ...data, vacation_days_carryover: null };
    delete config.vacation_days_left;

    // The user states how many days are left to take this year. Stored is the
    // difference to the year's own days, counting the days already registered.
    if (data.vacation_days_left != null) {
      const perYear = data.vacation_days_per_year ?? yearConfigFor(year).vacation_days_per_year;
      const carryover = data.vacation_days_left + vacationDaysUsed(year) - perYear;
      check(v.isIntInRange(carryover, -365, 365));
      config.vacation_days_carryover = carryover;
    }
    setYearConfig(year, config);
    return { ok: true };
  });

  // Vacation days of a year: its own, in all, registered and left to take
  handle("vacation:getStatus", (_evt, year) => {
    check(v.isYear(year));
    const cfg = yearConfigFor(year);
    const total = cfg.vacation_days_per_year + cfg.vacation_days_carryover;
    const used = vacationDaysUsed(year);
    return { year, perYear: cfg.vacation_days_per_year, total, used, left: total - used };
  });

  // Vacation and flex leave on a free day, this year and later: not counted,
  // and the user is asked to remove them
  handle("day:listLeaveOnFreeDays", () => listLeaveOnFreeDays(`${new Date().getFullYear()}-01-01`));

  handle("day:get", (_evt, isoDate) => {
    check(v.isDate(isoDate));
    const db = openDb();

    const dayRow = db.prepare(`SELECT date, workplace, note FROM day WHERE date = ?`).get(isoDate);
    const passes = db
      .prepare(
        `
      SELECT id, start_time, end_time, type, sort_order
      FROM pass
      WHERE date = ?
      ORDER BY sort_order ASC, start_time ASC, id ASC
    `
      )
      .all(isoDate);

    return {
      day: dayRow ?? { date: isoDate, workplace: null, note: "" },
      passes,
    };
  });

  handle("day:save", (_evt, payload) => {
    // payload: { date, workplace, note, passes: [{start_time,end_time,type,sort_order}],
    //            nextDayPass?: {type,end_time} }
    const { date, workplace, note, passes, nextDayPass } = payload ?? {};

    check(v.isDate(date) && v.isNote(note) && (passes == null || Array.isArray(passes)));
    for (const p of passes ?? []) {
      if (!p || !p.type) continue;
      check(VALID_PASS_TYPES.has(p.type));
      check(p.start_time == null || p.start_time === "" || v.isTime(p.start_time));
      check(p.end_time == null || p.end_time === "" || v.isTime(p.end_time));
    }

    const db = openDb();
    const nowIso = new Date().toISOString();

    const workplaceDefault = getSetting("defaults.workplaceDefault") || "office";
    const requested = workplace || workplaceDefault;
    const resolvedWorkplace = VALID_WORKPLACES.has(requested) ? requested : "office";

    const cleaned = (passes ?? [])
      .filter((p) => p && p.type)
      .map((p, idx) => ({
        type: p.type,
        start_time: p.start_time ?? null,
        end_time: p.end_time ?? null,
        sort_order: Number.isInteger(p.sort_order) ? p.sort_order : idx,
      }));

    const fullDayRows = cleaned.filter((p) => FULL_DAY_TYPES.has(p.type));

    // Rule: If a full-day type exists => it must be the ONLY pass, and without times.
    if (fullDayRows.length > 0) {
      if (fullDayRows.length > 1) {
        throw v.userError("Bara ett heldagspass (semester/flexledighet) är tillåtet.");
      }
      if (cleaned.length > 1) {
        throw v.userError("Heldagspass kan inte kombineras med andra pass.");
      }
      // Leave takes a working day: none can be taken on a weekend or holiday
      const exType = db.prepare("SELECT type FROM day_exception WHERE date = ?").pluck().get(date);
      if (getDayType(date, exType ?? null) === "holiday") {
        const what = fullDayRows[0].type === "vacation" ? "Semester" : "Flexledig";
        throw v.userError(`${what} kan inte läggas på en ledig dag (helg eller helgdag).`);
      }
      fullDayRows[0].start_time = null;
      fullDayRows[0].end_time = null;
    } else {
      // Validate ONLY closed time-based passes (start + end).
      const closedTimeRows = cleaned
        .filter((p) => !FULL_DAY_TYPES.has(p.type))
        .filter((p) => p.start_time && p.end_time);

      // If user left empty rows or open rows, ignore them for overlap validation
      const normalized = closedTimeRows
        .map((p) => ({
          start: timeToMinutes(p.start_time),
          end: endTimeToMinutes(p.end_time),
          type: p.type,
        }))
        .sort((a, b) => a.start - b.start || a.end - b.end);

      for (let i = 0; i < normalized.length; i++) {
        const dur = normalized[i].end - normalized[i].start;
        if (dur <= 0 || dur >= 24 * 60) {
          throw v.userError("Ogiltig tid: sluttid måste vara efter starttid.");
        }
        if (i > 0 && normalized[i].start < normalized[i - 1].end) {
          throw v.userError("Pass får inte överlappa varandra.");
        }
      }
    }

    // A pass that runs past midnight arrives as two parts: the part up to 00:00
    // is in `passes`, the rest (from 00:00) is added to the next day.
    let carry = null;
    if (nextDayPass) {
      const { type, end_time } = nextDayPass;
      if (!TIME_RE.test(end_time ?? "") || end_time === "00:00") {
        throw v.userError("Ogiltig sluttid för passet efter midnatt.");
      }
      if (!VALID_PASS_TYPES.has(type) || FULL_DAY_TYPES.has(type) || type === "lunch") {
        throw v.userError("Den här passtypen kan inte gå över midnatt.");
      }
      if (!cleaned.some((p) => p.type === type && p.start_time && p.end_time === "00:00")) {
        throw v.userError("Passet efter midnatt saknar en första del som slutar 00:00.");
      }

      const [y, m, d] = date.split("-").map(Number);
      const next = new Date(Date.UTC(y, m - 1, d + 1));
      const nextDate = next.toISOString().slice(0, 10);

      const nextPasses = db
        .prepare(`SELECT start_time, end_time, type, sort_order FROM pass WHERE date = ?`)
        .all(nextDate);
      if (nextPasses.some((p) => FULL_DAY_TYPES.has(p.type))) {
        throw v.userError("Nästa dag är redan registrerad som heldagsledighet.");
      }
      const carryEnd = timeToMinutes(end_time);
      if (nextPasses.some((p) => p.start_time && timeToMinutes(p.start_time) < carryEnd)) {
        throw v.userError("Passet efter midnatt överlappar ett pass på nästa dag.");
      }

      const minOrder = nextPasses.reduce((min, p) => Math.min(min, p.sort_order ?? 0), 0);
      carry = { date: nextDate, type, end_time, sort_order: minOrder - 1 };
    }

    const tx = db.transaction(() => {
      db.prepare(
        `
      INSERT INTO day(date, workplace, note, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(date) DO UPDATE SET
        workplace=excluded.workplace,
        note=excluded.note,
        updated_at=excluded.updated_at
    `
      ).run(date, resolvedWorkplace, note ?? "", nowIso);

      db.prepare(`DELETE FROM pass WHERE date = ?`).run(date);

      const insertPass = db.prepare(`
      INSERT INTO pass(date, start_time, end_time, type, sort_order)
      VALUES (?, ?, ?, ?, ?)
    `);

      cleaned.forEach((p, idx) => {
        // Full-day: ok (NULL/NULL)
        if (FULL_DAY_TYPES.has(p.type)) {
          insertPass.run(
            date,
            null,
            null,
            p.type,
            Number.isInteger(p.sort_order) ? p.sort_order : idx
          );
          return;
        }

        // Time-based:
        // - start is required
        // - end is optional (open pass)
        if (!p.start_time) return;

        insertPass.run(
          date,
          p.start_time,
          p.end_time ?? null,
          p.type,
          Number.isInteger(p.sort_order) ? p.sort_order : idx
        );
      });

      if (carry) {
        db.prepare(
          `
        INSERT INTO day(date, workplace, note, updated_at)
        VALUES (?, ?, '', ?)
        ON CONFLICT(date) DO UPDATE SET updated_at=excluded.updated_at
      `
        ).run(carry.date, resolvedWorkplace, nowIso);
        insertPass.run(carry.date, "00:00", carry.end_time, carry.type, carry.sort_order);
      }
    });

    tx();
    return { ok: true };
  });

  handle("stats:listYearsWithData", () => {
    const db = openDb();

    const rows = db
      .prepare(
        `
            SELECT DISTINCT CAST(SUBSTR(date, 1, 4) AS INTEGER) AS y FROM day
            UNION
            SELECT DISTINCT CAST(SUBSTR(date, 1, 4) AS INTEGER) AS y FROM pass
            ORDER BY y ASC
        `
      )
      .all();

    return rows.map((r) => r.y);
  });

  handle("month:getSummaries", (_evt, year, month) => {
    check(v.isYear(year) && v.isMonth(month));
    const db = openDb();

    const yearCfg = yearConfigFor(year);

    const settings = {
      fulldayStart: yearCfg.fullday_start,
      fulldayEnd: yearCfg.fullday_end,
      halfdayStart: yearCfg.halfday_start,
      halfdayEnd: yearCfg.halfday_end,
      lunchMinutes: yearCfg.lunch_minutes,
      workplaceDefault: getSetting("defaults.workplaceDefault") || "office",
    };

    const yyyy = String(year).padStart(4, "0");
    const mm = String(month).padStart(2, "0");
    const start = `${yyyy}-${mm}-01`;

    // Compute end date in JS (next month first day) - YYYY-MM-DD
    const nextMonth = new Date(Date.UTC(year, month, 1));
    const end = nextMonth.toISOString().slice(0, 10);

    // Fetch all passes in the month
    const passRows = db
      .prepare(
        `
            SELECT date, start_time, end_time, type
            FROM pass
            WHERE date >= ? AND date < ?
            ORDER BY date ASC, sort_order ASC, start_time ASC, id ASC
        `
      )
      .all(start, end);

    // Group passes by date
    const passMap = new Map();
    for (const p of passRows) {
      if (!passMap.has(p.date)) passMap.set(p.date, []);
      passMap.get(p.date).push(p);
    }

    // Fetch day exceptions in the month (holiday/halfday)
    const exRows = db
      .prepare(
        `
            SELECT date, name, type
            FROM day_exception
            WHERE date >= ? AND date < ?
        `
      )
      .all(start, end);

    const exMap = new Map(exRows.map((r) => [r.date, r.type]));
    const exNameMap = new Map(exRows.map((r) => [r.date, r.name]));

    // Fetch day metadata in the month (workplace + note)
    const dayRows = db
      .prepare(
        `
            SELECT date, workplace, note
            FROM day
            WHERE date >= ? AND date < ?
        `
      )
      .all(start, end);

    const dayMap = new Map(dayRows.map((r) => [r.date, r]));

    // Create summaries for all days in the month
    const daysInMonth = new Date(year, month, 0).getDate();
    const summaries = {};
    let monthWorked = 0;
    let monthFlex = 0;
    let monthOvertime = 0;

    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${yyyy}-${mm}-${String(d).padStart(2, "0")}`;
      const passes = passMap.get(iso) ?? [];
      const exType = exMap.get(iso) ?? null;

      const s = computeDaySummary(iso, passes, exType, settings);

      // Open pass = has start_time but missing end_time (and not full-day)
      s.hasOpenPass = (passes ?? []).some(
        (p) => p && !FULL_DAY_TYPES.has(p.type) && p.start_time && !p.end_time
      );

      // First start / last end time for table view
      // Suppressed for full-day absences, where the times carry no meaning.
      const isFullDayAbsence = s.isFullDaySick || s.isFullDayVab || s.isFullDayParental;
      const workPasses = passes.filter((p) => !FULL_DAY_TYPES.has(p.type) && p.start_time != null);
      const endPasses = workPasses.filter((p) => p.end_time != null);
      s.firstStartTime =
        !isFullDayAbsence && workPasses.length > 0 ? workPasses[0].start_time : null;
      s.lastEndTime =
        !isFullDayAbsence && endPasses.length > 0 ? endPasses[endPasses.length - 1].end_time : null;

      // Lunch minutes: explicit lunch pass duration, or auto-applied lunch
      const lunchPasses = passes.filter(
        (p) => p.type === "lunch" && p.start_time != null && p.end_time != null
      );
      if (lunchPasses.length > 0) {
        s.lunchMinutes = lunchPasses.reduce(
          (sum, p) => sum + endTimeToMinutes(p.end_time) - timeToMinutes(p.start_time),
          0
        );
      } else {
        s.lunchMinutes = s.lunchAutoApplied;
      }

      // Holiday name (null for weekends and regular days)
      s.holidayName = exNameMap.get(iso) ?? null;

      // Add UI metadata needed by calendar rendering
      const day = dayMap.get(iso);
      s.workplace = day && day.workplace ? day.workplace : settings.workplaceDefault;
      s.hasNote = !!(day && day.note && String(day.note).trim().length > 0);

      // Note preview for tooltip
      const note = day && day.note ? String(day.note) : "";
      const trimmed = note.trim();
      s.notePreview = trimmed ? trimmed.slice(0, 500) : "";

      summaries[iso] = s;

      monthWorked += s.workedMinutes;
      monthFlex += s.flexMinutes;
      monthOvertime += s.overtimeMinutes;
    }

    return {
      settings,
      yearConfig: yearCfg,
      totals: {
        workedMinutes: monthWorked,
        flexMinutes: monthFlex,
        overtimeMinutes: monthOvertime,
      },
      days: summaries,
    };
  });

  handle("month:getCumulativeFlex", (_evt, year, month) => {
    // Month 13 asks for the running total up to the end of the year
    check(v.isYear(year) && v.isIntInRange(month, 1, 13));
    const db = openDb();
    // month is 1-based, Date.UTC is 0-based: this resolves to the first day of
    // the requested month, so the query covers everything strictly before it.
    const end = new Date(Date.UTC(year, month - 1, 1)).toISOString().slice(0, 10);

    const passRows = db
      .prepare(
        "SELECT date, start_time, end_time, type FROM pass WHERE date < ? ORDER BY date, sort_order, id"
      )
      .all(end);

    const openingFlex = Number(getSetting("balance.openingFlexMinutes") || 0);
    if (passRows.length === 0) return { cumulativeFlexMinutes: openingFlex };

    const exMap = new Map(
      db
        .prepare("SELECT date, type FROM day_exception WHERE date < ?")
        .all(end)
        .map((r) => [r.date, r.type])
    );

    // Settings per year, looked up once for each year that has passes
    const yearCfgMap = new Map();
    const cfgFor = (y) => {
      if (!yearCfgMap.has(y)) yearCfgMap.set(y, yearConfigFor(y));
      return yearCfgMap.get(y);
    };

    const passMap = new Map();
    for (const p of passRows) {
      if (!passMap.has(p.date)) passMap.set(p.date, []);
      passMap.get(p.date).push(p);
    }

    const yyyy = String(year).padStart(4, "0");
    let cumFlex = openingFlex;
    let ytdOvertime = 0;
    for (const [date, passes] of passMap) {
      const cfg = cfgFor(Number(date.slice(0, 4)));
      const settings = {
        fulldayStart: cfg.fullday_start,
        fulldayEnd: cfg.fullday_end,
        halfdayStart: cfg.halfday_start,
        halfdayEnd: cfg.halfday_end,
        lunchMinutes: cfg.lunch_minutes,
      };
      const summary = computeDaySummary(date, passes, exMap.get(date) ?? null, settings);
      cumFlex += summary.flexMinutes;
      if (date.startsWith(yyyy)) ytdOvertime += summary.overtimeMinutes;
    }

    return { cumulativeFlexMinutes: cumFlex, ytdOvertimeMinutes: ytdOvertime };
  });

  handle("year:getSummary", (_evt, year) => {
    check(v.isYear(year));
    const db = openDb();
    const yearCfg = yearConfigFor(year);

    const settings = {
      fulldayStart: yearCfg.fullday_start,
      fulldayEnd: yearCfg.fullday_end,
      halfdayStart: yearCfg.halfday_start,
      halfdayEnd: yearCfg.halfday_end,
      lunchMinutes: yearCfg.lunch_minutes,
      workplaceDefault: getSetting("defaults.workplaceDefault") || "office",
    };

    const yyyy = String(year).padStart(4, "0");
    const start = `${yyyy}-01-01`;
    const end = `${year + 1}-01-01`;

    const passRows = db
      .prepare(
        `SELECT date, start_time, end_time, type FROM pass WHERE date >= ? AND date < ? ORDER BY date, sort_order, id`
      )
      .all(start, end);
    const exRows = db
      .prepare(`SELECT date, type FROM day_exception WHERE date >= ? AND date < ?`)
      .all(start, end);
    const dayRows = db
      .prepare(`SELECT date, workplace FROM day WHERE date >= ? AND date < ?`)
      .all(start, end);

    const passMap = new Map();
    for (const p of passRows) {
      if (!passMap.has(p.date)) passMap.set(p.date, []);
      passMap.get(p.date).push(p);
    }
    const exMap = new Map(exRows.map((r) => [r.date, r.type]));
    const workplaceMap = new Map(dayRows.map((r) => [r.date, r.workplace]));

    const months = Array.from({ length: 12 }, (_, i) => ({
      month: i + 1,
      workedMinutes: 0,
      overtimeMinutes: 0,
      flexMinutes: 0,
      vabMinutes: 0,
      sickMinutes: 0,
      parentalMinutes: 0,
      vacationDays: 0,
      flexLeaveDays: 0,
      workdays: 0,
      expectedWorkdays: 0,
      officeDays: 0,
      remoteDays: 0,
      bothDays: 0,
      sickFullDays: 0,
      sickPartialDays: 0,
      sickPartialMinutes: 0,
      vabFullDays: 0,
      vabPartialDays: 0,
      vabPartialMinutes: 0,
      parentalFullDays: 0,
      parentalPartialDays: 0,
      parentalPartialMinutes: 0,
    }));

    const weekMap = new Map();

    const getIsoWeek = (isoDate) => {
      const d = new Date(isoDate);
      d.setUTCHours(0, 0, 0, 0);
      d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
      const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
      const weekNo = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
      return { week: weekNo, isoWeekYear: d.getUTCFullYear() };
    };

    const isLeap = (y) => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
    const totalDaysInYear = isLeap(year) ? 366 : 365;

    for (let d = 0; d < totalDaysInYear; d++) {
      const dateObj = new Date(Date.UTC(year, 0, 1 + d));
      const iso = dateObj.toISOString().slice(0, 10);
      const mIdx = dateObj.getUTCMonth();

      const passes = passMap.get(iso) ?? [];
      const exType = exMap.get(iso) ?? null;
      const s = computeDaySummary(iso, passes, exType, settings);

      const m = months[mIdx];

      // expectedWorkdays counts the full year (so "av X planerade" shows the annual total)
      if (s.dayType === "fullday") m.expectedWorkdays++;

      m.workedMinutes += s.workedMinutes;
      m.overtimeMinutes += s.overtimeMinutes;
      m.flexMinutes += s.flexMinutes;
      m.vabMinutes += s.vabMinutes;
      m.sickMinutes += s.sickMinutes;
      m.parentalMinutes += s.parentalMinutes;

      if (s.leaveDay === "vacation") m.vacationDays++;
      if (s.leaveDay === "flexleave") m.flexLeaveDays++;
      if (s.workedMinutes > 0) m.workdays++;

      if (s.isFullDaySick) {
        m.sickFullDays++;
      } else if ((s.sickMinutes || 0) > 0) {
        m.sickPartialDays++;
        m.sickPartialMinutes += s.sickMinutes;
      }

      if (s.isFullDayVab) {
        m.vabFullDays++;
      } else if ((s.vabMinutes || 0) > 0) {
        m.vabPartialDays++;
        m.vabPartialMinutes += s.vabMinutes;
      }

      if (s.isFullDayParental) {
        m.parentalFullDays++;
      } else if ((s.parentalMinutes || 0) > 0) {
        m.parentalPartialDays++;
        m.parentalPartialMinutes += s.parentalMinutes;
      }

      const wp = workplaceMap.get(iso) ?? settings.workplaceDefault;
      if (s.workedMinutes > 0) {
        if (wp === "both") {
          // Split day: half at the office, half remote
          m.officeDays += 0.5;
          m.remoteDays += 0.5;
          m.bothDays++;
        } else if (wp === "office") {
          m.officeDays++;
        } else {
          m.remoteDays++;
        }
      }

      // Only create a week entry when the day has actual registrations
      if (
        s.workedMinutes !== 0 ||
        s.flexMinutes !== 0 ||
        s.overtimeMinutes > 0 ||
        s.sickMinutes > 0 ||
        s.vabMinutes > 0 ||
        s.parentalMinutes > 0
      ) {
        const { week, isoWeekYear } = getIsoWeek(iso);
        const wKey = `${isoWeekYear}-W${String(week).padStart(2, "0")}`;
        if (!weekMap.has(wKey))
          weekMap.set(wKey, { week, isoWeekYear, wKey, workedMinutes: 0, flexMinutes: 0 });
        const w = weekMap.get(wKey);
        w.workedMinutes += s.workedMinutes;
        w.flexMinutes += s.flexMinutes;
      }
    }

    const openingFlex = Number(getSetting("balance.openingFlexMinutes") || 0);

    const weeks = [...weekMap.values()].sort((a, b) => a.wKey.localeCompare(b.wKey));

    let cumFlex = openingFlex;
    const monthCumulativeFlex = months.map((m) => {
      cumFlex += m.flexMinutes;
      return cumFlex;
    });

    let cumFlexWeek = openingFlex;
    for (const w of weeks) {
      cumFlexWeek += w.flexMinutes;
      w.cumulativeFlex = cumFlexWeek;
    }

    return {
      year,
      yearConfig: yearCfg,
      settings,
      months,
      weeks,
      monthCumulativeFlex,
      openingFlexMinutes: openingFlex,
      vacationDaysTotal: yearCfg.vacation_days_per_year + yearCfg.vacation_days_carryover,
    };
  });

  // ── Day exceptions (holidays) ──────────────────────────────────────────────

  handle("dayException:list", (_evt, year) => {
    check(year == null || v.isYear(year));
    return listDayExceptions(year ?? null);
  });

  handle("dayException:listYears", () => {
    const db = openDb();
    return db
      .prepare(
        "SELECT DISTINCT CAST(substr(date, 1, 4) AS INTEGER) AS year FROM day_exception ORDER BY year ASC"
      )
      .all()
      .map((r) => r.year);
  });

  handle("dayException:upsert", (_evt, date, name, type) => {
    check(v.isDate(date) && v.isName(name) && v.VALID_DAY_EXCEPTION_TYPES.has(type));
    upsertDayException(date, name.trim(), type);
    return { ok: true };
  });

  handle("dayException:delete", (_evt, date) => {
    check(v.isDate(date));
    deleteDayException(date);
    return { ok: true };
  });

  // ── Data transfer (Import/Export) ─────────────────────────────────────────

  handle("data:openSaveDialog", async (_evt, defaultName) => {
    const { canceled, filePath } = await dialog.showSaveDialog({
      defaultPath: defaultName ?? "flexa_export.json",
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    return { filePath: canceled ? null : approvePath(filePath) };
  });

  handle("data:openOpenDialog", async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      properties: ["openFile"],
      filters: [
        { name: "JSON", extensions: ["json"] },
        { name: "Alla filer", extensions: ["*"] },
      ],
    });
    return { filePath: canceled || !filePaths.length ? null : approvePath(filePaths[0]) };
  });

  handle("data:export", (_evt, type, filePath) => {
    if (!["settings", "tidsdata", "full", "holidays"].includes(type)) {
      return { ok: false, error: "Okänd exporttyp." };
    }
    if (!takeApprovedPath(filePath)) {
      log.warn("export", "sökväg som inte valts i dialogen avvisades");
      return { ok: false, error: "Välj var filen ska sparas." };
    }
    try {
      const db = openDb();
      const data = { type, exported: new Date().toISOString() };

      if (type === "settings" || type === "full") {
        data.settings = db.prepare("SELECT key, value FROM settings").all();
        data.yearConfigs = db.prepare("SELECT * FROM year_config").all();
      }
      if (type === "holidays" || type === "settings" || type === "full") {
        data.holidays = db.prepare("SELECT date, name, type FROM day_exception").all();
      }
      if (type === "tidsdata" || type === "full") {
        data.days = db.prepare("SELECT date, workplace, note FROM day").all();
        data.passes = db
          .prepare(
            "SELECT date, start_time, end_time, type, sort_order FROM pass ORDER BY date, sort_order, id"
          )
          .all();
        data.projects = db.prepare("SELECT id, name FROM project ORDER BY id").all();
        data.monthProjects = db
          .prepare(
            "SELECT year, month, project_id, sort_order FROM month_project ORDER BY year, month, sort_order"
          )
          .all();
        data.activityEntries = db
          .prepare("SELECT date, project_id, minutes FROM activity_entry ORDER BY date")
          .all();
        data.onCallWeeks = db
          .prepare("SELECT week FROM on_call_week ORDER BY week")
          .all()
          .map((r) => r.week);
      }

      fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
      log.info("export", `${type}: ${describeCounts(data)}`);
      return { ok: true, type };
    } catch (err) {
      return { ok: false, error: friendlyDbError(err) };
    }
  });

  handle("data:import", (_evt, filePath) => {
    if (!takeApprovedPath(filePath)) {
      log.warn("import", "sökväg som inte valts i dialogen avvisades");
      return { ok: false, error: "Välj filen som ska importeras." };
    }
    let data;
    try {
      if (fs.statSync(filePath).size > IMPORT_MAX_BYTES) {
        return { ok: false, error: "Filen är för stor för att vara en export från FLEXA." };
      }
      data = JSON.parse(fs.readFileSync(filePath, "utf8"));
    } catch (err) {
      log.warn("import", "filen kunde inte läsas", err);
      return { ok: false, error: "Kunde inte läsa filen." };
    }
    if (!data || typeof data !== "object") {
      return { ok: false, error: "Ogiltig fil: saknar giltig exporttyp." };
    }

    const validTypes = ["settings", "tidsdata", "full", "holidays"];
    if (!data.type || !validTypes.includes(data.type)) {
      return { ok: false, error: "Ogiltig fil: saknar giltig exporttyp." };
    }

    // Every record must be an object; null or text entries are refused here so
    // the checks below can read fields safely
    const tables = ["days", "passes", "settings", "yearConfigs", "holidays", "projects"];
    const malformed = [...tables, "monthProjects", "activityEntries"].some(
      (name) => Array.isArray(data[name]) && data[name].some((r) => !r || typeof r !== "object")
    );
    if (malformed) return { ok: false, error: "Ogiltig fil: innehåller felaktiga poster." };

    const extraErrors = validateImportExtras(data);
    if (extraErrors.length > 0) {
      log.warn("import", "filen innehåller fel och avvisades");
      return {
        ok: false,
        error: "Importfilen innehåller fel:\n• " + extraErrors.slice(0, 10).join("\n• "),
      };
    }

    if (data.type === "tidsdata" || data.type === "full") {
      const { errors, sanitized } = validateImportRecords(data);
      if (errors.length > 0) {
        log.warn("import", "filen innehåller fel och avvisades");
        return {
          ok: false,
          error: "Importfilen innehåller fel:\n• " + errors.slice(0, 10).join("\n• "),
        };
      }
      data = sanitized;
    }

    const db = openDb();

    const doImport = db.transaction(() => {
      if (data.type === "settings" || data.type === "full") {
        if (Array.isArray(data.settings)) {
          db.prepare("DELETE FROM settings").run();
          const ins = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)");
          for (const r of data.settings) ins.run(r.key, r.value);
        }
        if (Array.isArray(data.yearConfigs)) {
          db.prepare("DELETE FROM year_config").run();
          const ins = db.prepare(
            "INSERT INTO year_config (year, fullday_start, fullday_end, halfday_start, halfday_end, lunch_minutes, vacation_days_per_year, vacation_days_carryover) VALUES (?,?,?,?,?,?,?,?)"
          );
          for (const r of data.yearConfigs)
            ins.run(
              r.year,
              r.fullday_start,
              r.fullday_end,
              r.halfday_start,
              r.halfday_end,
              r.lunch_minutes,
              r.vacation_days_per_year,
              r.vacation_days_carryover ?? 0
            );
        }
      }
      if (data.type === "holidays" || data.type === "settings" || data.type === "full") {
        if (Array.isArray(data.holidays)) {
          db.prepare("DELETE FROM day_exception").run();
          const ins = db.prepare("INSERT INTO day_exception (date, name, type) VALUES (?,?,?)");
          for (const r of data.holidays) ins.run(r.date, r.name, r.type);
        }
      }
      if (data.type === "tidsdata" || data.type === "full") {
        db.prepare("DELETE FROM pass").run();
        db.prepare("DELETE FROM day").run();
        db.prepare("DELETE FROM activity_entry").run();
        db.prepare("DELETE FROM month_project").run();
        db.prepare("DELETE FROM project").run();
        db.prepare("DELETE FROM on_call_week").run();
        if (Array.isArray(data.days)) {
          const ins = db.prepare(
            "INSERT INTO day (date, workplace, note, updated_at) VALUES (?,?,?,?)"
          );
          for (const r of data.days)
            ins.run(
              r.date,
              r.workplace ?? null,
              r.note ?? null,
              r.updated_at ?? new Date().toISOString()
            );
        }
        if (Array.isArray(data.passes)) {
          const ins = db.prepare(
            "INSERT INTO pass (date, start_time, end_time, type, sort_order) VALUES (?,?,?,?,?)"
          );
          for (const r of data.passes)
            ins.run(r.date, r.start_time ?? null, r.end_time ?? null, r.type, r.sort_order ?? 0);
        }
        if (Array.isArray(data.projects)) {
          const ins = db.prepare("INSERT INTO project (id, name) VALUES (?,?)");
          for (const r of data.projects) ins.run(r.id, r.name);
        }
        if (Array.isArray(data.monthProjects)) {
          const ins = db.prepare(
            "INSERT INTO month_project (year, month, project_id, sort_order) VALUES (?,?,?,?)"
          );
          for (const r of data.monthProjects)
            ins.run(r.year, r.month, r.project_id, r.sort_order ?? 0);
        }
        if (Array.isArray(data.activityEntries)) {
          const ins = db.prepare(
            "INSERT INTO activity_entry (date, project_id, minutes) VALUES (?,?,?)"
          );
          for (const r of data.activityEntries) ins.run(r.date, r.project_id, r.minutes);
        }
        if (Array.isArray(data.onCallWeeks)) {
          const ins = db.prepare("INSERT OR IGNORE INTO on_call_week (week) VALUES (?)");
          for (const w of data.onCallWeeks) ins.run(w);
        }
      }
      return { ok: true, type: data.type };
    });

    try {
      const result = doImport();
      log.info("import", `${data.type}: ${describeCounts(data)}`);
      return result;
    } catch (err) {
      return { ok: false, error: friendlyDbError(err) };
    }
  });

  // ── Reset / wipe ──────────────────────────────────────────────────────────

  handle("data:wipeTimedata", (_evt, month) => {
    check(month == null || (typeof month === "string" && /^\d{4}-\d{2}$/.test(month)));
    log.info("reset", month ? "tidsdata för en månad rensad" : "all tidsdata rensad");
    const db = openDb();
    db.transaction(() => {
      if (month) {
        db.prepare("DELETE FROM pass WHERE date LIKE ?").run(`${month}-%`);
        db.prepare("DELETE FROM day  WHERE date LIKE ?").run(`${month}-%`);
        db.prepare("DELETE FROM activity_entry WHERE date LIKE ?").run(`${month}-%`);
      } else {
        db.prepare("DELETE FROM pass").run();
        db.prepare("DELETE FROM day").run();
        db.prepare("DELETE FROM activity_entry").run();
        db.prepare("DELETE FROM month_project").run();
        db.prepare("DELETE FROM project").run();
        db.prepare("DELETE FROM on_call_week").run();
      }
    })();
    return { ok: true };
  });

  handle("data:wipeHolidays", () => {
    log.info("reset", "helgdagar rensade");
    openDb().prepare("DELETE FROM day_exception").run();
    return { ok: true };
  });

  handle("data:wipeSettings", () => {
    log.info("reset", "inställningar återställda");
    const db = openDb();
    db.transaction(() => resetSettingsToDefaults(db))();
    return { ok: true };
  });

  handle("data:factoryReset", () => {
    log.info("reset", "fabriksåterställning");
    const db = openDb();
    db.transaction(() => {
      db.prepare("DELETE FROM pass").run();
      db.prepare("DELETE FROM day").run();
      db.prepare("DELETE FROM day_exception").run();
      db.prepare("DELETE FROM activity_entry").run();
      db.prepare("DELETE FROM month_project").run();
      db.prepare("DELETE FROM project").run();
      db.prepare("DELETE FROM on_call_week").run();
      db.prepare("DELETE FROM year_config WHERE year != ?").run(new Date().getFullYear());
      resetSettingsToDefaults(db);
    })();
    return { ok: true };
  });

  // ── Activity distribution ─────────────────────────────────────────────────

  handle("onCall:list", () =>
    openDb()
      .prepare("SELECT week FROM on_call_week ORDER BY week")
      .all()
      .map((r) => r.week)
  );

  handle("onCall:set", (_evt, week, onCall) => {
    if (!v.isWeek(week)) return { ok: false };
    const db = openDb();
    if (onCall) db.prepare("INSERT OR IGNORE INTO on_call_week (week) VALUES (?)").run(week);
    else db.prepare("DELETE FROM on_call_week WHERE week = ?").run(week);
    return { ok: true };
  });

  handle("project:listAll", () => {
    return listAllProjects(openDb());
  });

  handle("project:addToMonth", (_, year, month, name) => {
    check(v.isYear(year) && v.isMonth(month) && v.isName(name));
    const db = openDb();
    let projId;
    db.transaction(() => {
      projId = getOrCreateProject(db, String(name).trim());
      addProjectToMonth(db, year, month, projId);
    })();
    return { ok: true, id: projId };
  });

  handle("project:removeFromMonth", (_, year, month, projId) => {
    check(v.isYear(year) && v.isMonth(month) && v.isId(projId));
    removeProjectFromMonth(openDb(), year, month, projId);
    return { ok: true };
  });

  handle("project:listMonth", (_, year, month) => {
    check(v.isYear(year) && v.isMonth(month));
    return listMonthProjects(openDb(), year, month);
  });

  handle("project:copyPrevMonth", (_, year, month) => {
    check(v.isYear(year) && v.isMonth(month));
    copyPrevMonthProjects(openDb(), year, month);
    return { ok: true };
  });

  handle("activity:getYear", (_, year) => {
    check(v.isYear(year));
    const db = openDb();
    const yearCfg = yearConfigFor(year);

    const settings = {
      fulldayStart: yearCfg.fullday_start,
      fulldayEnd: yearCfg.fullday_end,
      halfdayStart: yearCfg.halfday_start,
      halfdayEnd: yearCfg.halfday_end,
      lunchMinutes: yearCfg.lunch_minutes,
      workplaceDefault: getSetting("defaults.workplaceDefault") || "office",
    };

    const yyyy = String(year).padStart(4, "0");
    const start = `${yyyy}-01-01`;
    const end = `${year + 1}-01-01`;

    const passRows = db
      .prepare(
        `SELECT date, start_time, end_time, type FROM pass
         WHERE date >= ? AND date < ? ORDER BY date, sort_order, id`
      )
      .all(start, end);

    const exRows = db
      .prepare(`SELECT date, type FROM day_exception WHERE date >= ? AND date < ?`)
      .all(start, end);

    const passMap = new Map();
    for (const p of passRows) {
      if (!passMap.has(p.date)) passMap.set(p.date, []);
      passMap.get(p.date).push(p);
    }
    const exMap = new Map(exRows.map((r) => [r.date, r.type]));

    const isLeap = (y) => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
    const totalDays = isLeap(year) ? 366 : 365;
    const dayTotals = {};
    // Full-day absence per date, so the activity table can colour those
    // columns by type
    const dayAbsence = {};
    const ABSENCE_STATUSES = new Set(["vacation", "parental", "flexleave", "sick", "vab"]);

    for (let d = 0; d < totalDays; d++) {
      const dateObj = new Date(Date.UTC(year, 0, 1 + d));
      const iso = dateObj.toISOString().slice(0, 10);
      const passes = passMap.get(iso) ?? [];
      const exType = exMap.get(iso) ?? null;
      const s = computeDaySummary(iso, passes, exType, settings);
      if (s.workedMinutes > 0) {
        dayTotals[iso] = s.workedMinutes / 60;
      }
      if (ABSENCE_STATUSES.has(s.status)) {
        dayAbsence[iso] = s.status;
      }
    }

    const entries = listActivityEntries(db, year);
    return { entries, dayTotals, dayAbsence };
  });

  handle("activity:set", (_, date, projectId, minutes) => {
    check(v.isDate(date) && v.isId(projectId) && v.isActivityMinutes(minutes));
    setActivity(openDb(), date, projectId, minutes);
    return { ok: true };
  });

  handle("project:rename", (_, projectId, newName) => {
    check(v.isId(projectId) && v.isName(newName));
    renameProject(openDb(), projectId, newName);
    return { ok: true };
  });

  // ── Troubleshooting log ───────────────────────────────────────────────────

  // The window reports its own errors and, with detailed logging on, what it
  // does. A cap per minute keeps a misbehaving window from filling the file.
  const LOG_LEVELS = new Set(["error", "warn", "info", "debug"]);
  let logBudget = { minute: 0, lines: 0 };
  handle("log:write", (_evt, level, scope, message, stack) => {
    if (!LOG_LEVELS.has(level) || typeof scope !== "string" || !/^[a-z]{1,20}$/.test(scope)) {
      return { ok: false };
    }
    if (typeof message !== "string") return { ok: false };
    const minute = Math.floor(Date.now() / 60000);
    if (logBudget.minute !== minute) logBudget = { minute, lines: 0 };
    if (++logBudget.lines > 200) return { ok: false };
    const err =
      typeof stack === "string" && stack ? Object.assign(new Error(message), { stack }) : null;
    log.write(level, scope, err ? "fel i gränssnittet" : message, err);
    return { ok: true };
  });

  handle("log:getState", () => ({ verbose: log.isVerbose() }));

  handle("log:setVerbose", async (_evt, on) => {
    check(typeof on === "boolean");
    await setSetting("app.verboseLog", on);
    log.setVerbose(on);
    return { ok: true };
  });

  handle("log:openFolder", async () => {
    const dir = log.getLogDir();
    if (!dir) return { ok: false };
    fs.mkdirSync(dir, { recursive: true });
    const error = await shell.openPath(dir);
    return { ok: !error };
  });

  // Copies the current log file to the clipboard so it can be pasted in an e-mail
  handle("log:copy", () => {
    const file = log.getLogFile();
    let text;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch {
      return { ok: false };
    }
    clipboard.writeText(text);
    return { ok: true, lines: text.split("\n").filter(Boolean).length };
  });
}

module.exports = { registerIpc };
