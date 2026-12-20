/* global Chart */
const calendarEl = document.getElementById("calendar");
const yearSelect = document.getElementById("yearSelect");
const monthSelect = document.getElementById("monthSelect");
const btnPrevMonth = document.getElementById("btnPrevMonth");
const btnNextMonth = document.getElementById("btnNextMonth");
const btnToday = document.getElementById("btnToday");
const btnSettings = document.getElementById("btnSettings");
const btnViewCalendar = document.getElementById("btnViewCalendar");
const btnViewReport = document.getElementById("btnViewReport");
const btnViewActivity = document.getElementById("btnViewActivity");
const settingsPage = document.getElementById("settingsPage");
const reportPage = document.getElementById("reportPage");
const activityPage = document.getElementById("activityPage");
const btnCancelSettings = document.getElementById("btnCancelSettings");
const btnSaveSettings = document.getElementById("btnSaveSettings");
const mainContent = document.getElementById("mainContent");
const noteTooltipEl = document.getElementById("noteTooltip");
const modalBackdrop = document.getElementById("modalBackdrop");
const modalTitle = document.getElementById("modalTitle");
const btnCloseModal = document.getElementById("btnCloseModal");
const btnResetDay = document.getElementById("btnResetDay");
const btnCancel = document.getElementById("btnCancel");
const btnSave = document.getElementById("btnSave");
const workplaceEl = document.getElementById("workplace");
const passesEl = document.getElementById("passes");
const btnAddPass = document.getElementById("btnAddPass");
const noteEl = document.getElementById("note");
const summaryBox1 = document.getElementById("summaryBox1");
const summaryBox2 = document.getElementById("summaryBox2");
const summaryBox3 = document.getElementById("summaryBox3");
const modalErrorEl = document.getElementById("modalError");
const monthLabelEl = document.getElementById("monthLabel");
const btnMonthLabel = document.getElementById("btnMonthLabel");
const monthPickerBackdrop = document.getElementById("monthPickerBackdrop");
const btnCloseMonthPicker = document.getElementById("btnCloseMonthPicker");
const pickerYearLabel = document.getElementById("pickerYearLabel");
const pickerMonthsEl = document.getElementById("pickerMonths");
const btnYearPrev = document.getElementById("btnYearPrev");
const btnYearNext = document.getElementById("btnYearNext");
const TIME_REQUIRED_TYPES = new Set(["work", "overtime", "lunch", "vab", "sick", "parental"]);
const monthNamesSv = [
  "Januari",
  "Februari",
  "Mars",
  "April",
  "Maj",
  "Juni",
  "Juli",
  "Augusti",
  "September",
  "Oktober",
  "November",
  "December",
];
const weekdayNamesSv = ["Måndag", "Tisdag", "Onsdag", "Torsdag", "Fredag", "Lördag", "Söndag"];
const FULL_DAY_TYPES = new Set(["vacation", "flexleave"]);

// --- Report state ---
let reportYear = new Date().getFullYear();
let reportYearData = null;
let reportRunningFlex = null; // flex across all years up to the end of reportYear
let reportYearsAvail = [];
let reportTimeFormat = localStorage.getItem("tids.reportTimeFormat") || "hhmm"; // "hhmm" | "decimal"
let monthlyChart = null;
let flexChart = null;
let flexViewMode = "monthly"; // "monthly" | "weekly"
let flexDataMode = "accum"; // "accum" | "period"
let reportVacDays = new Array(12).fill(0); // vacation days per month, for tooltip
let reportAbsMonths = new Array(12).fill(null).map(() => ({
  // absence breakdown for tooltip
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

// --- Activity distribution state ---
let activityYear = new Date().getFullYear();
let activityMonth = new Date().getMonth() + 1; // month whose periods are shown
let activityPeriodStart = null; // first date of the selected report period
let activityPeriods = []; // report periods of activityYear (periods.js)
let activityWeekMode = "report"; // activity.weekMode: "report" | "month" | "week"
let activityYearEndPeriod = true; // activity.yearEndPeriod: 31 December as its own week 53
let activityViewMode = "week"; // "week" = editable sheet, "month" = read-only summary
let activityData = null; // { entries, dayTotals, dayAbsence }
let activityAllProjects = []; // [{ id, name }]
let activityMonthProjects = []; // 12-element array of [{id, name, sort_order}]

// --- On-call weeks (beredskapsveckor), stored in the database ---
let beredskapsveckor = new Set();

async function loadBeredskapsveckor() {
  try {
    beredskapsveckor = new Set(await window.tids.listOnCallWeeks());
  } catch (err) {
    console.error("Could not load on-call weeks:", err);
    beredskapsveckor = new Set();
  }
}

function activityWeekKey(year, weekNum) {
  return `${year}-W${String(weekNum).padStart(2, "0")}`;
}

// --- Holiday state ---
let holidays = []; // { date, name, type }
let holidayFilterYear = new Date().getFullYear();
let holidaySearchText = "";
let holidayPage = 0; // current page (0-indexed), 8 rows per page
let dataImportFilePath = null;

// UI setting: which time picker to use
// "analog": Timepicker-UI (clock) / "dropdown": native time input (Scroller)
let timePickerMode = "dropdown";

// DB-backed calendar view settings
let showWeeklyColumn = true;
let showOverflow = true;
let compactTable = false; // ui.compactTable: denser rows in the table view
// Office attendance target in percent, 0 = no target (defaults.officeTargetPercent)
let officeTargetPercent = 51;

// Quick-toggle view options (localStorage)
let viewOptions = {
  decimalTime: false,
  hideSummary: false,
  workplaceMode: false,
  flexView: false,
  tableView: false,
};

function loadViewOptions() {
  try {
    // Only known keys, so options that have been removed are dropped
    const saved = JSON.parse(localStorage.getItem("tids.viewOptions") || "{}");
    for (const k of Object.keys(viewOptions)) if (k in saved) viewOptions[k] = saved[k];
  } catch {
    /* ignore */
  }
}

function saveViewOptions() {
  localStorage.setItem("tids.viewOptions", JSON.stringify(viewOptions));
}

function syncFilterPanel() {
  document
    .querySelectorAll(".timeFormatBtn[data-fmt]")
    .forEach((btn) =>
      btn.classList.toggle("active", (btn.dataset.fmt === "decimal") === viewOptions.decimalTime)
    );
  // Every toolbar chip means the same thing: lit when what it names is on
  document
    .getElementById("filterWorkplaceMode")
    ?.classList.toggle("active", viewOptions.workplaceMode);
  document.getElementById("filterFlexView")?.classList.toggle("active", viewOptions.flexView);
  document.getElementById("btnQuickCalendar")?.classList.toggle("active", !viewOptions.tableView);
  document.getElementById("btnQuickTable")?.classList.toggle("active", viewOptions.tableView);
  // Overview cards: always hidden in table view, otherwise folded away when the
  // toolbar button is off or fit-to-screen needed the vertical space.
  const overview = document.getElementById("secOverview");
  overview?.classList.toggle("hidden", viewOptions.tableView);
  overview?.classList.toggle("collapsed", viewOptions.hideSummary);
  document.getElementById("filterOverview")?.classList.toggle("active", !viewOptions.hideSummary);
  const btnOverview = document.getElementById("filterOverview");
  if (btnOverview) btnOverview.title = viewOptions.hideSummary ? "Visa översikt" : "Dölj översikt";
  document
    .querySelector(".calendarLayout")
    ?.classList.toggle("noSummary", viewOptions.hideSummary || viewOptions.tableView);
  document.querySelector(".calendarLayout")?.classList.toggle("tableMode", viewOptions.tableView);
  document.querySelector(".calendarLegend")?.classList.toggle("hidden", viewOptions.tableView);
  document.getElementById("calendar")?.classList.toggle("hidden", viewOptions.tableView);
  document.getElementById("calCard")?.classList.toggle("hidden", viewOptions.tableView);
  document.getElementById("tableViewContainer")?.classList.toggle("hidden", !viewOptions.tableView);
  document.getElementById("tableSummaryPanel")?.classList.toggle("hidden", !viewOptions.tableView);
}

if (!yearSelect || !monthSelect) {
  console.error("Missing #yearSelect / #monthSelect in index.html. Add hidden selects back.");
  alert("Fel: yearSelect/monthSelect saknas i HTML. Lägg tillbaka de dolda selects.");
  throw new Error("Missing yearSelect/monthSelect");
}

workplaceEl.addEventListener("click", (e) => {
  const btn = e.target.closest(".workplaceBtn");
  if (!btn || btn.classList.contains("active")) return;
  workplaceEl.querySelectorAll(".workplaceBtn").forEach((b) => b.classList.remove("active"));
  btn.classList.add("active");
  clearModalError();
});

function getWorkplace() {
  return workplaceEl.querySelector(".workplaceBtn.active")?.dataset.value || "office";
}

function setWorkplace(val) {
  workplaceEl.querySelectorAll(".workplaceBtn").forEach((b) => {
    b.classList.toggle("active", b.dataset.value === val);
  });
}

noteEl.addEventListener("input", clearModalError);

function isRowEmptyDefault(p) {
  // A blank row the user has not touched:
  // - no times
  // - type is the default "work"
  return !p.start_time && !p.end_time && p.type === "work";
}

function isRowTouched(p) {
  // The user has started on the row if:
  // - any time is filled in, or
  // - the type is anything but the default "work"
  return !!(p.start_time || p.end_time || p.type !== "work");
}

// ── Troubleshooting log ──────────────────────────────────────────────────────
// Unexpected errors in the window always go to the log file. With detailed
// logging on, logDebug() also records what the user does (which view, zoom).
// Messages say what happened, never registered times, notes or names.
let verboseLog = false;

function logDebug(scope, message) {
  if (verboseLog) window.tids.log.write("debug", scope, message).catch(() => {});
}

window.addEventListener("error", (e) => {
  const err = e.error instanceof Error ? e.error : new Error(String(e.message));
  window.tids.log.write("error", "renderer", err.message, err.stack ?? "").catch(() => {});
});
window.addEventListener("unhandledrejection", (e) => {
  const err = e.reason instanceof Error ? e.reason : new Error(String(e.reason));
  window.tids.log.write("error", "renderer", err.message, err.stack ?? "").catch(() => {});
});

let _errorDialogText = "";

// Clears a result message after a while. A newer message restarts the wait,
// so an earlier timer never wipes it.
function clearResultLater(el, ms) {
  clearTimeout(el._clearTimer);
  el._clearTimer = setTimeout(() => {
    el.textContent = "";
    el.className = "ieResultMsg";
  }, ms);
}

function showErrorPopup(message) {
  _errorDialogText = message;
  window.tids.log.write("warn", "dialog", message).catch(() => {});
  const content = document.getElementById("errorDialogContent");
  content.innerHTML = "";

  // Split on bullet-point lines: "Importfilen innehåller fel:\n• foo\n• bar"
  const bulletSplit = message.split(/\n[•·-] /);
  if (bulletSplit.length > 1) {
    const intro = document.createElement("p");
    intro.className = "errorDialogIntro";
    intro.textContent = bulletSplit[0].replace(/:\s*$/, ":");
    content.appendChild(intro);
    const ul = document.createElement("ul");
    for (let i = 1; i < bulletSplit.length; i++) {
      const li = document.createElement("li");
      li.textContent = bulletSplit[i];
      ul.appendChild(li);
    }
    content.appendChild(ul);
  } else {
    const p = document.createElement("p");
    p.className = "errorDialogSingle";
    p.textContent = message;
    content.appendChild(p);
  }

  document.getElementById("errorDialog").classList.remove("hidden");
}

function showCopyableError(el, message) {
  clearTimeout(el._clearTimer); // an earlier success message must not clear the error
  el.className = "ieResultMsg ieResultErr";
  el.innerHTML = "";
  const txt = document.createElement("span");
  txt.textContent = "Fel";
  const btn = document.createElement("button");
  btn.className = "ieCopyErrBtn";
  btn.title = "Visa felmeddelande";
  btn.textContent = "Visa detaljer";
  btn.addEventListener("click", () => showErrorPopup(message));
  el.appendChild(txt);
  el.appendChild(btn);
  showErrorPopup(message);
}

function showModalError(message) {
  modalErrorEl.textContent = message;
  modalErrorEl.classList.remove("hidden");
}

function clearModalError() {
  modalErrorEl.textContent = "";
  modalErrorEl.classList.add("hidden");
}

let activeDate = null;

let originalDaySnapshot = null;

// Escapes text for use in HTML, both as content and inside quoted attributes
function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// ===== Note tooltip ===========================================================
let _noteTooltipTimer = null;

function showNoteTooltip(anchorEl, text, delay = 500) {
  clearTimeout(_noteTooltipTimer);
  _noteTooltipTimer = setTimeout(() => {
    noteTooltipEl.textContent = text;
    noteTooltipEl.classList.add("visible");

    const rect = anchorEl.getBoundingClientRect();
    const ttW = noteTooltipEl.offsetWidth;
    const ttH = noteTooltipEl.offsetHeight;

    let left = rect.left + rect.width / 2 - ttW / 2;
    let top = rect.top - ttH - 8;

    // Flip below if not enough space above
    if (top < 8) top = rect.bottom + 8;
    // Keep within viewport horizontally
    left = Math.max(8, Math.min(left, window.innerWidth - ttW - 8));

    noteTooltipEl.style.left = left + "px";
    noteTooltipEl.style.top = top + "px";
  }, delay);
}

function hideNoteTooltip() {
  clearTimeout(_noteTooltipTimer);
  noteTooltipEl.classList.remove("visible");
}

// Help icons (.helpIcon[data-help]) explain a setting on hover or keyboard focus
document.addEventListener("mouseover", (e) => {
  const icon = e.target.closest?.(".helpIcon");
  if (icon) showNoteTooltip(icon, icon.dataset.help, 150);
});
document.addEventListener("mouseout", (e) => {
  if (e.target.closest?.(".helpIcon")) hideNoteTooltip();
});
document.addEventListener("focusin", (e) => {
  if (e.target.classList?.contains("helpIcon")) showNoteTooltip(e.target, e.target.dataset.help, 0);
});
document.addEventListener("focusout", (e) => {
  if (e.target.classList?.contains("helpIcon")) hideNoteTooltip();
});

function pad2(n) {
  return String(n).padStart(2, "0");
}

function toIsoDate(y, m, d) {
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

function getDaysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

function getPrevYearMonth(year, month) {
  return month === 1 ? [year - 1, 12] : [year, month - 1];
}
function getNextYearMonth(year, month) {
  return month === 12 ? [year + 1, 1] : [year, month + 1];
}

function getWeekdayIndexMondayFirst(year, month, day) {
  // Monday=0 ... Sunday=6
  const js = new Date(year, month - 1, day).getDay(); // Sunday=0
  return (js + 6) % 7;
}

function parseTimeToMinutes(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

// An end time of 00:00 means midnight at the end of the day.
function endTimeToMinutes(hhmm) {
  const m = parseTimeToMinutes(hhmm);
  return m === 0 ? 24 * 60 : m;
}

function minutesBetween(startHHMM, endHHMM) {
  return endTimeToMinutes(endHHMM) - parseTimeToMinutes(startHHMM);
}

// A pass whose end is before its start continues past midnight.
function isOvernightPass(startHHMM, endHHMM) {
  return endHHMM !== "00:00" && parseTimeToMinutes(endHHMM) < parseTimeToMinutes(startHHMM);
}

function nextIsoDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const next = new Date(y, m - 1, d + 1);
  const mm = String(next.getMonth() + 1).padStart(2, "0");
  const dd = String(next.getDate()).padStart(2, "0");
  return `${next.getFullYear()}-${mm}-${dd}`;
}

function getAllPassesFromUI(includeEmpty = false) {
  const rows = [...passesEl.querySelectorAll(".passRow")];

  const passes = rows.map((row, idx) => {
    const startEl = row.querySelector("[data-role='start']");
    const endEl = row.querySelector("[data-role='end']");
    const typeEl = row.querySelector("select[data-role='type']");

    const type = typeEl ? typeEl.value : "work";

    const startRaw = startEl ? startEl.value : "";
    const endRaw = endEl ? endEl.value : "";

    const start = startEl && !startEl.disabled ? normalizeHHMM(startRaw) : "";
    const end = endEl && !endEl.disabled ? normalizeHHMM(endRaw) : "";

    return {
      start_time: start,
      end_time: end,
      type,
      sort_order: idx,
      _row: row,
    };
  });

  return includeEmpty
    ? passes
    : passes.filter((p) => FULL_DAY_TYPES.has(p.type) || (p.start_time && p.end_time));
}

function isoLocalToday() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function enforceLunchRules() {
  const passes = getAllPassesFromUI(true);

  // Find earliest start among work/overtime rows that have a start time
  const workStarts = passes
    .filter((p) => (p.type === "work" || p.type === "overtime") && p.start_time)
    .map((p) => parseTimeToMinutes(p.start_time));

  const earliestWorkStart = workStarts.length ? Math.min(...workStarts) : null;

  for (const p of passes) {
    const typeSelect = p._row.querySelector("select[data-role='type']");

    // If no work/overtime exists yet, disable selecting lunch for all rows
    if (earliestWorkStart === null) {
      // Disable lunch option entirely
      const lunchOpt = [...typeSelect.options].find((o) => o.value === "lunch");
      if (lunchOpt) lunchOpt.disabled = true;

      // If row currently is lunch, revert to work
      if (typeSelect.value === "lunch") typeSelect.value = "work";
      continue;
    }

    // Enable lunch option
    const lunchOpt = [...typeSelect.options].find((o) => o.value === "lunch");
    if (lunchOpt) lunchOpt.disabled = false;

    // If this row is lunch, ensure it has a start time and that it starts after work has started
    if (typeSelect.value === "lunch") {
      if (!p.start_time) {
        typeSelect.value = "work";
        continue;
      }

      const lunchStart = parseTimeToMinutes(p.start_time);
      if (lunchStart <= earliestWorkStart) {
        // Lunch cannot start before (or at) first work start
        typeSelect.value = "work";
      }
    }
  }
}

// ISO week number (Monday-first)
function getIsoWeekNumber(dateObj) {
  const d = new Date(Date.UTC(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate()));
  const dayNum = d.getUTCDay() || 7; // Mon=1..Sun=7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return weekNo;
}

const DEFAULT_FULLDAY_START = "08:00";
const DEFAULT_FULLDAY_END = "16:27";
const DEFAULT_HALFDAY_END = "11:57";

// --- Versionshistorik ---
// Shown under Inställningar, Om appen, newest version first. Only what a user
// notices most goes here; the full list of changes is in the release notes on
// GitHub. An entry is either a plain string, shown without a label, or
// { type, text } where type is "new", "change" or "fix". Within a version the
// entries are shown grouped by type, in the order below.
const CHANGELOG_ORDER = { new: 0, fix: 1, change: 2 };
const CHANGELOG = [
  {
    version: "1.1.0",
    date: "2026-12-20",
    entries: [
      {
        type: "new",
        text: "Databasen kan läggas i en egen mapp, till exempel hemkatalogen eller OneDrive, och användas från flera datorer",
      },
      {
        type: "fix",
        text: "Semesterdagarna räknas rätt över årsskiftet: dagar per år behålls och dagar du har kvar följer med",
      },
      {
        type: "change",
        text: "Semester anges som dagar per år och dagar kvar att ta ut i år, och kan ändras i Inställningar",
      },
      {
        type: "change",
        text: "Semester och flexledighet kan inte läggas på en helg eller helgdag",
      },
      { type: "change", text: "Fönstrets storlek, plats och zoom sparas per dator" },
    ],
  },
  {
    version: "1.0.0",
    date: "2026-12-10",
    entries: [
      "Kalendervy och tabellvy för hela månaden",
      "Flera arbetspass per dag, även pass över midnatt",
      "Frånvaro för hel eller del av dag: semester, flexledighet, sjukdom, VAB och föräldraledighet",
      "Arbetsplats per dag: kontor, distans eller delad",
      "Anteckningar per dag",

      "Automatiskt flexsaldo som löper över årsskiften",
      "Övertid räknas för sig, skild från flexen",
      "Semestersaldo med överföring till nästa år",
      "Arbetstider och semesterdagar per år",

      "Helgdagar, halvdagar och egna undantag",
      "Automatisk helgdagsgenerering",

      "Översikt med grafer per månad och vecka",
      "Statistik över arbetsplats och kontorsnärvaro",
      "Aktiviteter: fördela tiden på projekt vecka för vecka, med månadsöversikt",

      "All data lagras lokalt, ingen internetanslutning behövs",
      "Import och export av data",
      "Återställning i flera nivåer",
      "Automatisk säkerhetskopia av databasen före uppgraderingar",
      "Felsökningslogg utan personuppgifter",

      "Elva teman, ljusa och mörka",
      "Zoom, kompakt tabell och valbar tidväljare",
      "Guide vid första start",
    ],
  },
];

// Settings for the currently displayed month, updated by renderMonth().
// Used so that the day modal pre-fills times from saved settings.
let currentMonthSettings = null;
let currentDaySummaries = {}; // isoDate → summary, for halfday-aware default times

// Weekend = Sat/Sun
function isWeekendIso(isoDate) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const js = new Date(y, m - 1, d).getDay(); // 0=Sun..6=Sat
  return js === 0 || js === 6;
}

function getDefaultTimesForDate(isoDate) {
  const dayType = currentDaySummaries[isoDate]?.dayType;
  const isHalfday = dayType === "halfday";
  return {
    start: currentMonthSettings?.fulldayStart || DEFAULT_FULLDAY_START,
    end: isHalfday
      ? currentMonthSettings?.halfdayEnd || DEFAULT_HALFDAY_END
      : currentMonthSettings?.fulldayEnd || DEFAULT_FULLDAY_END,
  };
}

function formatMinutesHHMM(mins) {
  const sign = mins < 0 ? "-" : "";
  const m = Math.abs(mins);
  const hh = Math.floor(m / 60);
  const mm = m % 60;
  return `${sign}${pad2(hh)}:${pad2(mm)}`;
}

function formatMinutesHHMMNoSign(mins) {
  const m = Math.max(0, Math.round(Number(mins) || 0));
  const hh = Math.floor(m / 60);
  const mm = m % 60;
  return `${pad2(hh)}:${pad2(mm)}`;
}

function formatMinutesDecimal(mins) {
  return (mins / 60).toFixed(2).replace(".", ",");
}

function formatMinutesDecimalNoSign(mins) {
  return (Math.abs(mins) / 60).toFixed(2).replace(".", ",");
}

function fmtSigned(mins) {
  return viewOptions.decimalTime ? formatMinutesDecimal(mins) : formatMinutesHHMM(mins);
}

function fmtNoSign(mins) {
  return viewOptions.decimalTime ? formatMinutesDecimalNoSign(mins) : formatMinutesHHMMNoSign(mins);
}

// workedMinutes includes overtime. Wherever overtime is shown next to the worked
// time, the worked time is the ordinary part, so no minute is shown twice.
function ordinaryMinutes(s) {
  return Math.max(0, (Number(s?.workedMinutes) || 0) - (Number(s?.overtimeMinutes) || 0));
}

// Hover text with the day's total, only for days with both ordinary time and
// overtime. Otherwise the total equals the one figure already shown.
function dayTotalTooltip(s) {
  const ordinary = ordinaryMinutes(s);
  const ot = Number(s?.overtimeMinutes) || 0;
  if (ordinary <= 0 || ot <= 0) return null;
  return `Totalt ${fmtNoSign(ordinary + ot)} (${fmtNoSign(ordinary)} ordinarie + ${fmtNoSign(ot)} övertid)`;
}

// Inline SVG icon with optional tooltip; inherits colour via stroke="currentColor"
function iconSvgHtml(svgPaths, label, tooltip, className = "badgeIcon") {
  const t = tooltip ? ` data-tooltip="${escapeHtml(tooltip)}"` : "";
  return `<svg class="${className}"${t} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-label="${escapeHtml(label)}">${svgPaths}</svg>`;
}

// ===== Report / overview page =================================================

// Hours and minutes the Swedish way: SI symbols with a space, "5 h 44 min"
function fmtHoursMinutes(totalMin) {
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m > 0 ? `${h} h ${m} min` : `${h} h`;
}

function fmtReportTime(minutes, { signed = false } = {}) {
  const sign = minutes < 0 ? "-" : signed ? "+" : "";
  const abs = Math.abs(minutes);
  if (reportTimeFormat === "decimal") {
    return `${sign}${(abs / 60).toFixed(2).replace(".", ",")} h`;
  }
  return sign + fmtHoursMinutes(Math.round(abs));
}

function fmtAbsenceTooltip(label, fullDays, partialDays, partialMinutes) {
  const parts = [];
  if (fullDays > 0) parts.push(`${fullDays} heldag${fullDays !== 1 ? "ar" : ""}`);
  if (partialDays > 0) {
    parts.push(
      `${partialDays} deltidsdag${partialDays !== 1 ? "ar" : ""} (${fmtHoursMinutes(partialMinutes)})`
    );
  }
  if (parts.length === 0) return null;
  return `${label}: ${parts.join(" + ")}`;
}

function syncReportTimeFormat() {
  document.querySelectorAll("[data-reportfmt]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.reportfmt === reportTimeFormat);
  });
}

async function openReport() {
  switchView("report");
  syncReportTimeFormat();
  reportYearsAvail = await window.tids.listYearsWithData();
  if (!reportYearsAvail.includes(reportYear) && reportYearsAvail.length > 0) {
    reportYear = reportYearsAvail.at(-1);
  }
  document.getElementById("reportYearLabel").textContent = reportYear;
  await loadReportData();
}

async function loadReportData() {
  reportYearData = await window.tids.getYearSummary(reportYear);
  // The year summary only accumulates the selected year on top of the opening
  // balance, so it is not a running total once there is history. Ask for the
  // same figure the calendar and table views use (every year up to the end of
  // this one), so the pages cannot disagree.
  // Month 13 is 1 January of the next year, so this covers everything through
  // December of the selected year.
  const running = await window.tids.getCumulativeFlex(reportYear, 13);
  reportRunningFlex = running?.cumulativeFlexMinutes ?? null;
  renderReportSummaryCards();
  renderMonthlyChart();
  renderMonthlyTable();
  renderFlexChart();
  renderWorkplaceList();
}

function renderReportSummaryCards() {
  if (!reportYearData) return;
  const { months, monthCumulativeFlex, vacationDaysTotal } = reportYearData;

  const totVacationDays = months.reduce((s, m) => s + m.vacationDays, 0);
  const totWorkdays = months.reduce((s, m) => s + m.workdays, 0);
  const totExpected = months.reduce((s, m) => s + m.expectedWorkdays, 0);
  const totOvertime = months.reduce((s, m) => s + m.overtimeMinutes, 0);
  const totOfficeDays = months.reduce((s, m) => s + m.officeDays, 0);
  const totRemoteDays = months.reduce((s, m) => s + m.remoteDays, 0);
  const totFlexYear = months.reduce((s, m) => s + m.flexMinutes, 0);
  const totalFlexBalance = reportRunningFlex ?? monthCumulativeFlex.at(-1);
  const totalWorkDays = totOfficeDays + totRemoteDays;

  // Semesterdagar kvar
  const vacLeft = vacationDaysTotal - totVacationDays;
  const statVac = document.getElementById("statVacation");
  if (statVac) {
    statVac.querySelector(".statCardValue").textContent = `${vacLeft}`;
    statVac.querySelector(".statCardSub").textContent =
      `${totVacationDays} av ${vacationDaysTotal} dagar uttagna`;
  }

  // Arbetade dagar
  const statWd = document.getElementById("statWorkdays");
  if (statWd) {
    statWd.querySelector(".statCardValue").textContent = `${totWorkdays}`;
    statWd.querySelector(".statCardSub").textContent = `av ${totExpected} planerade`;
  }

  // Flex-saldo: the running total across every year, matching the calendar
  const statFlex = document.getElementById("statFlex");
  if (statFlex) {
    const sign = totalFlexBalance >= 0 ? "+" : "";
    statFlex.querySelector(".statCardValue").textContent =
      `${sign}${fmtReportTime(totalFlexBalance)}`;
    // Only worth a second line once the year differs from the running total.
    // With no history the two are the same number.
    const sub = statFlex.querySelector(".statCardSub");
    if (totFlexYear === totalFlexBalance) {
      sub.textContent = " ";
    } else {
      const yearSign = totFlexYear >= 0 ? "+" : "";
      sub.textContent = `varav ${reportYear}: ${yearSign}${fmtReportTime(totFlexYear)}`;
    }
  }

  // Overtime
  const statOt = document.getElementById("statOvertime");
  if (statOt) {
    statOt.querySelector(".statCardValue").textContent = fmtReportTime(totOvertime);
    statOt.querySelector(".statCardSub").textContent = "\u00a0";
  }

  // Kontor %
  const statWp = document.getElementById("statWorkplace");
  if (statWp) {
    if (totalWorkDays > 0) {
      // One decimal, not rounded to a whole number: the figure is measured
      // against a percentage target, and 50,6 rounded to 51 would report a
      // miss as a pass.
      const pct = ((totOfficeDays / totalWorkDays) * 100).toFixed(1).replace(".", ",");
      statWp.querySelector(".statCardValue").textContent = `${pct} %`;
      statWp.querySelector(".statCardSub").textContent =
        `${fmtDays(totOfficeDays)} av ${fmtDays(totalWorkDays)} dagar`;
    } else {
      statWp.querySelector(".statCardValue").textContent = "–";
      statWp.querySelector(".statCardSub").textContent = "Ingen data";
    }
  }
}

// ===== Chart token bridge ==================================================
// Charts read their colours from the CSS custom properties so the report
// always matches the status palette used by calendar, tables and legend.

function cssToken(name) {
  return getComputedStyle(document.body).getPropertyValue(name).trim();
}

function chartPalette() {
  return {
    work: cssToken("--stWorkStrong"),
    overtime: cssToken("--stOvertimeStrong"),
    vacation: cssToken("--stVacationStrong"),
    sick: cssToken("--stSickStrong"),
    vab: cssToken("--stVabStrong"),
    parental: cssToken("--stParentalStrong"),
    pos: cssToken("--pos"),
    neg: cssToken("--neg"),
    accent: cssToken("--accent"),
    grid: cssToken("--chartGrid"),
    tick: cssToken("--chartTick"),
  };
}

function chartScaleColors(scaleOpts) {
  const pal = chartPalette();
  return {
    ...scaleOpts,
    grid: { ...(scaleOpts?.grid || {}), color: pal.grid },
    ticks: { ...(scaleOpts?.ticks || {}), color: pal.tick },
  };
}

// Re-reads the palette after a theme change and recolours live charts in place
function syncChartTheme() {
  const pal = chartPalette();

  if (monthlyChart) {
    const order = [pal.work, pal.overtime, pal.vacation, pal.sick, pal.vab, pal.parental];
    monthlyChart.data.datasets.forEach((ds, i) => {
      ds.backgroundColor = order[i] ?? ds.backgroundColor;
    });
    for (const scale of Object.values(monthlyChart.options.scales || {})) {
      scale.grid = { ...(scale.grid || {}), color: pal.grid };
      scale.ticks = { ...(scale.ticks || {}), color: pal.tick };
    }
    monthlyChart.update();
  }

  if (flexChart) {
    const ds = flexChart.data.datasets[0];
    if (ds) {
      if (flexChart.config.type === "bar") {
        ds.backgroundColor = ds.data.map((v) => ((v ?? 0) >= 0 ? pal.pos : pal.neg));
        ds.borderColor = ds.backgroundColor;
      } else {
        ds.backgroundColor = pal.accent;
        ds.borderColor = pal.accent;
      }
    }
    for (const scale of Object.values(flexChart.options.scales || {})) {
      scale.grid = { ...(scale.grid || {}), color: pal.grid };
      scale.ticks = { ...(scale.ticks || {}), color: pal.tick };
    }
    flexChart.update();
  }
}

function renderMonthlyChart() {
  if (!reportYearData) return;
  const { months, yearConfig } = reportYearData;

  // Expected hours per workday for vacation conversion
  const toMin = (hhmm) => {
    const [h, m] = hhmm.split(":").map(Number);
    return h * 60 + m;
  };
  const dayMinutes =
    toMin(yearConfig.fullday_end) -
    toMin(yearConfig.fullday_start) -
    (yearConfig.lunch_minutes || 0);
  const expectedHours = dayMinutes / 60;

  const labels = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "Maj",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Okt",
    "Nov",
    "Dec",
  ];

  // Keep per-month data accessible to the tooltip callback (updated on every call)
  reportVacDays = months.map((m) => m.vacationDays);
  reportAbsMonths = months.map((m) => ({
    sickFullDays: m.sickFullDays ?? 0,
    sickPartialDays: m.sickPartialDays ?? 0,
    sickPartialMinutes: m.sickPartialMinutes ?? 0,
    vabFullDays: m.vabFullDays ?? 0,
    vabPartialDays: m.vabPartialDays ?? 0,
    vabPartialMinutes: m.vabPartialMinutes ?? 0,
    parentalFullDays: m.parentalFullDays ?? 0,
    parentalPartialDays: m.parentalPartialDays ?? 0,
    parentalPartialMinutes: m.parentalPartialMinutes ?? 0,
  }));

  const pal = chartPalette();
  const datasets = [
    {
      label: "Ordinarie",
      data: months.map((m) => +(ordinaryMinutes(m) / 60).toFixed(1)),
      backgroundColor: pal.work,
    },
    {
      label: "Övertid",
      data: months.map((m) => +(m.overtimeMinutes / 60).toFixed(1)),
      backgroundColor: pal.overtime,
    },
    {
      label: "Semester",
      data: months.map((m) => +(m.vacationDays * expectedHours).toFixed(1)),
      backgroundColor: pal.vacation,
    },
    {
      label: "Sjukdom",
      data: months.map((m) => +(m.sickMinutes / 60).toFixed(1)),
      backgroundColor: pal.sick,
    },
    {
      label: "VAB",
      data: months.map((m) => +(m.vabMinutes / 60).toFixed(1)),
      backgroundColor: pal.vab,
    },
    {
      label: "Föräldra",
      data: months.map((m) => +(m.parentalMinutes / 60).toFixed(1)),
      backgroundColor: pal.parental,
    },
  ];

  // Keep the types the checkboxes have switched off hidden when the data is rebuilt
  datasets.forEach((ds, i) => {
    const box = document.querySelector(`#monthlyChartToggles [data-dataset="${i}"] input`);
    if (box) ds.hidden = !box.checked;
  });

  if (monthlyChart) {
    monthlyChart.data.labels = labels;
    monthlyChart.data.datasets = datasets;
    monthlyChart.update();
    return;
  }

  const ctx = document.getElementById("monthlyChart");
  if (!ctx) return;

  monthlyChart = new Chart(ctx, {
    type: "bar",
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (item) => {
              const mIdx = item.dataIndex;
              const d = reportAbsMonths[mIdx];
              if (item.datasetIndex === 2) {
                const days = reportVacDays[mIdx];
                if (days === 0) return null;
                return `Semester: ${days} dag${days !== 1 ? "ar" : ""} (${String(item.raw).replace(".", ",")} h)`;
              }
              if (item.datasetIndex === 3)
                return fmtAbsenceTooltip(
                  "Sjukdom",
                  d.sickFullDays,
                  d.sickPartialDays,
                  d.sickPartialMinutes
                );
              if (item.datasetIndex === 4)
                return fmtAbsenceTooltip(
                  "VAB",
                  d.vabFullDays,
                  d.vabPartialDays,
                  d.vabPartialMinutes
                );
              if (item.datasetIndex === 5)
                return fmtAbsenceTooltip(
                  "Föräldraledig",
                  d.parentalFullDays,
                  d.parentalPartialDays,
                  d.parentalPartialMinutes
                );
              if (item.raw === 0) return null;
              return `${item.dataset.label}: ${fmtReportTime(item.raw * 60)}`;
            },
          },
        },
      },
      scales: {
        x: chartScaleColors({ stacked: true }),
        y: chartScaleColors({ stacked: true, ticks: { callback: (v) => fmtReportTime(v * 60) } }),
      },
    },
  });

  // Wire up checkbox toggles
  const togglesEl = document.getElementById("monthlyChartToggles");
  if (togglesEl) {
    togglesEl.addEventListener("change", (e) => {
      const label = e.target.closest("[data-dataset]");
      if (!label) return;
      const idx = Number(label.dataset.dataset);
      monthlyChart.data.datasets[idx].hidden = !e.target.checked;
      monthlyChart.update();
    });
  }
}

function renderMonthlyTable() {
  const tableEl = document.getElementById("monthlyDataTable");
  if (!tableEl || !reportYearData) return;

  const { months } = reportYearData;
  const monthLabels = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "Maj",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Okt",
    "Nov",
    "Dec",
  ];
  const todayMonth = new Date().getMonth(); // 0-indexed

  // The table follows the HH:MM / Decimal toggle like the calendar does
  // (131:42 or 131,70). "131 h 42 min" in twelve columns does not fit.
  function fmtClock(min) {
    if (reportTimeFormat === "decimal") return (min / 60).toFixed(2).replace(".", ",");
    const total = Math.round(min);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  }

  function fmtTime(min) {
    return min > 0 ? fmtClock(min) : "–";
  }

  function fmtVac(m) {
    if (m.vacationDays === 0) return "–";
    return `${m.vacationDays} d`;
  }

  function fmtAbs(fullDays, partialDays, partialMinutes) {
    const parts = [];
    if (fullDays > 0) parts.push(`${fullDays} hel${fullDays !== 1 ? "a" : ""}`);
    if (partialDays > 0) {
      parts.push(`${partialDays} del (${fmtClock(partialMinutes)})`);
    }
    return parts.length > 0 ? parts.join(" + ") : "–";
  }

  const isCurrentYear = reportYear === new Date().getFullYear();
  const curMonth = isCurrentYear ? todayMonth : -1;

  // Month columns with data get width:1px so they shrink to their content
  const monthHasData = months.map(
    (m) =>
      m.workedMinutes > 0 ||
      m.overtimeMinutes > 0 ||
      m.vacationDays > 0 ||
      m.sickMinutes > 0 ||
      m.vabMinutes > 0 ||
      m.parentalMinutes > 0
  );

  function colClass(i, extra = "") {
    const cls = ["mdtNum"];
    if (monthHasData[i]) cls.push("mdtHasData");
    if (i === curMonth) cls.push("mdtCurrentCol");
    if (extra) cls.push(extra);
    return cls.join(" ");
  }

  // Month header row
  const monthThs = monthLabels.map((lbl, i) => `<th class="${colClass(i)}">${lbl}</th>`).join("");

  // One row per type, each with a totalFn for the year total cell
  const rows = [
    {
      label: "Ordinarie",
      type: "work",
      cells: months.map((m) => fmtTime(ordinaryMinutes(m))),
      total: fmtTime(months.reduce((s, m) => s + ordinaryMinutes(m), 0)),
    },
    {
      label: "Övertid",
      type: "overtime",
      cells: months.map((m) => fmtTime(m.overtimeMinutes)),
      total: fmtTime(months.reduce((s, m) => s + m.overtimeMinutes, 0)),
    },
    {
      label: "Semester",
      type: "vacation",
      cells: months.map((m) => fmtVac(m)),
      total: (() => {
        const d = months.reduce((s, m) => s + (m.vacationDays || 0), 0);
        return d > 0 ? `${d} d` : "–";
      })(),
    },
    {
      label: "Sjukdom",
      type: "sick",
      cells: months.map((m) =>
        fmtAbs(m.sickFullDays ?? 0, m.sickPartialDays ?? 0, m.sickPartialMinutes ?? 0)
      ),
      total: fmtAbs(
        months.reduce((s, m) => s + (m.sickFullDays ?? 0), 0),
        months.reduce((s, m) => s + (m.sickPartialDays ?? 0), 0),
        months.reduce((s, m) => s + (m.sickPartialMinutes ?? 0), 0)
      ),
    },
    {
      label: "VAB",
      type: "vab",
      cells: months.map((m) =>
        fmtAbs(m.vabFullDays ?? 0, m.vabPartialDays ?? 0, m.vabPartialMinutes ?? 0)
      ),
      total: fmtAbs(
        months.reduce((s, m) => s + (m.vabFullDays ?? 0), 0),
        months.reduce((s, m) => s + (m.vabPartialDays ?? 0), 0),
        months.reduce((s, m) => s + (m.vabPartialMinutes ?? 0), 0)
      ),
    },
    {
      label: "Föräldraledig",
      type: "parental",
      cells: months.map((m) =>
        fmtAbs(m.parentalFullDays ?? 0, m.parentalPartialDays ?? 0, m.parentalPartialMinutes ?? 0)
      ),
      total: fmtAbs(
        months.reduce((s, m) => s + (m.parentalFullDays ?? 0), 0),
        months.reduce((s, m) => s + (m.parentalPartialDays ?? 0), 0),
        months.reduce((s, m) => s + (m.parentalPartialMinutes ?? 0), 0)
      ),
    },
  ];

  // Totalt row (bottom): all worked time, ordinary plus overtime
  const totalRowCells = months
    .map((m, i) => `<td class="${colClass(i, "mdtTotalRow")}">${fmtTime(m.workedMinutes)}</td>`)
    .join("");
  const totalRowGrand = fmtTime(months.reduce((s, m) => s + m.workedMinutes, 0));

  let html = `<thead><tr><th class="mdtTypeCol"></th>${monthThs}<th class="mdtNum mdtTotalCol">Totalt</th></tr></thead><tbody>`;

  for (const row of rows) {
    const tds = row.cells.map((val, i) => `<td class="${colClass(i)}">${val}</td>`).join("");
    html += `<tr><th class="mdtTypeCol" data-row-type="${row.type}">${row.label}</th>${tds}<td class="mdtNum mdtTotalCol">${row.total}</td></tr>`;
  }

  html += `<tr class="mdtTotalRow"><th class="mdtTypeCol">Totalt</th>${totalRowCells}<td class="mdtNum mdtTotalCol mdtTotalRow">${totalRowGrand}</td></tr>`;
  html += "</tbody>";
  tableEl.innerHTML = html;
}

function setMonthlyViewMode(mode) {
  document.getElementById("monthlyViewChart")?.classList.toggle("active", mode === "chart");
  document.getElementById("monthlyViewTable")?.classList.toggle("active", mode === "table");
  document.getElementById("monthlyChartWrap")?.classList.toggle("hidden", mode === "table");
  document.getElementById("monthlyTableWrap")?.classList.toggle("hidden", mode === "chart");
  document.getElementById("monthlyChartToggles")?.classList.toggle("hidden", mode === "table");
  if (mode === "table") renderMonthlyTable();
}

function renderFlexChart() {
  if (!reportYearData) return;
  const { months, weeks, monthCumulativeFlex } = reportYearData;

  const monthLabels = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "Maj",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Okt",
    "Nov",
    "Dec",
  ];

  // Last month with actual work/flex data. Planned vacation and leave are left
  // out, so future months with only planned absence don't extend the line.
  const lastActiveMonth = months.reduce((last, m, i) => {
    const hasFlex =
      m.workedMinutes > 0 ||
      m.overtimeMinutes > 0 ||
      m.flexMinutes !== 0 ||
      m.sickMinutes > 0 ||
      m.vabMinutes > 0 ||
      m.parentalMinutes > 0;
    return hasFlex ? i : last;
  }, -1);

  let labels, data, chartType;

  if (flexViewMode === "monthly") {
    labels = monthLabels;
    if (flexDataMode === "accum") {
      chartType = "line";
      // null out months beyond last active so the line stops there
      data = monthCumulativeFlex.map((v, i) =>
        i <= lastActiveMonth ? +(v / 60).toFixed(2) : null
      );
    } else {
      chartType = "bar";
      data = months.map((m) => +(m.flexMinutes / 60).toFixed(2));
    }
  } else {
    // Weekly: the weeks array only contains weeks with data, so nothing to cut
    labels = weeks.map((w) => `v${w.week}`);
    if (flexDataMode === "accum") {
      chartType = "line";
      data = weeks.map((w) => +((w.cumulativeFlex || 0) / 60).toFixed(2));
    } else {
      chartType = "bar";
      data = weeks.map((w) => +(w.flexMinutes / 60).toFixed(2));
    }
  }

  const pal = chartPalette();
  const bgColors =
    chartType === "bar" ? data.map((v) => ((v ?? 0) >= 0 ? pal.pos : pal.neg)) : pal.accent;

  if (flexChart) {
    flexChart.destroy();
    flexChart = null;
  }

  const ctx = document.getElementById("flexChart");
  if (!ctx) return;

  flexChart = new Chart(ctx, {
    type: chartType,
    data: {
      labels,
      datasets: [
        {
          label: flexDataMode === "accum" ? "Ackumulerat flex (h)" : "Flex per period (h)",
          data,
          backgroundColor: bgColors,
          borderColor: chartType === "line" ? pal.accent : bgColors,
          borderWidth: chartType === "line" ? 2 : 0,
          tension: 0.3,
          fill: false,
          spanGaps: false,
          pointRadius: chartType === "line" ? 3 : 0,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: { label: (item) => (item.raw !== null ? fmtReportTime(item.raw * 60) : "") },
        },
      },
      scales: {
        x: chartScaleColors({}),
        y: chartScaleColors({ ticks: { callback: (v) => fmtReportTime(v * 60) } }),
      },
    },
  });
}

function renderWorkplaceList() {
  if (!reportYearData) return;
  const { months, weeks } = reportYearData;

  const monthLabels = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "Maj",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Okt",
    "Nov",
    "Dec",
  ];
  const barsEl = document.getElementById("workplaceMonthBars");
  const statsEl = document.getElementById("workplaceStats");
  if (!barsEl || !statsEl) return;
  barsEl.innerHTML = "";

  let totalOffice = 0,
    totalRemote = 0;

  for (let i = 0; i < 12; i++) {
    const m = months[i];
    const total = m.officeDays + m.remoteDays;
    totalOffice += m.officeDays;
    totalRemote += m.remoteDays;

    const row = document.createElement("div");
    row.className = "wpMonthRow";

    const label = document.createElement("span");
    label.className = "wpMonthLabel";
    label.textContent = monthLabels[i];

    const bar = document.createElement("div");
    bar.className = total === 0 ? "wpBar wpBarEmpty" : "wpBar";

    if (total > 0) {
      const offPct = Math.round((m.officeDays / total) * 100);
      const remPct = 100 - offPct;

      const offSeg = document.createElement("div");
      offSeg.className = "summaryBarOffice wpBarSeg";
      offSeg.style.flex = String(offPct);
      const offText =
        offPct >= 20
          ? `${offPct} % (${fmtDays(m.officeDays)} d)`
          : offPct >= 10
            ? `${offPct} %`
            : "";
      if (offText) offSeg.innerHTML = `<span class="wpBarLabel">${offText}</span>`;

      const remSeg = document.createElement("div");
      remSeg.className = "summaryBarRemote wpBarSeg";
      remSeg.style.flex = String(remPct);
      const remText =
        remPct >= 20
          ? `${remPct} % (${fmtDays(m.remoteDays)} d)`
          : remPct >= 10
            ? `${remPct} %`
            : "";
      if (remText) remSeg.innerHTML = `<span class="wpBarLabel">${remText}</span>`;

      bar.appendChild(offSeg);
      bar.appendChild(remSeg);
    }

    row.appendChild(label);
    row.appendChild(bar);
    barsEl.appendChild(row);
  }

  // Stats footer
  const totalDays = totalOffice + totalRemote;
  const weeksWorked = weeks.filter((w) => w.workedMinutes > 0).length || 1;
  const avgOffice = (totalOffice / weeksWorked).toFixed(1).replace(".", ",");
  const avgRemote = (totalRemote / weeksWorked).toFixed(1).replace(".", ",");
  // One decimal like the Kontor card, so a figure just under the target never rounds up to it
  const officePct = totalDays > 0 ? (totalOffice / totalDays) * 100 : 0;
  const officePctText = officePct.toFixed(1).replace(".", ",");
  const hasTarget = officeTargetPercent > 0 && totalDays > 0;
  const belowTarget = hasTarget && officePct < officeTargetPercent;

  statsEl.innerHTML = `
    <div class="wpStatsRow">
      <span class="wpStatItem">Snitt/vecka: <strong>${avgOffice} d</strong> kontor · <strong>${avgRemote} d</strong> distans</span>
      <span class="wpThreshold ${belowTarget ? "wpThresholdWarn" : ""}">
        ${belowTarget ? "⚠ " : ""}Kontor: ${officePctText} %${hasTarget ? `&nbsp;(mål ${officeTargetPercent} %)` : ""}
      </span>
    </div>`;
}

function changeReportYear(delta) {
  // Same years as the month picker: years with data plus last, this and next year.
  // Step to the nearest one in that direction so gaps between years are skipped.
  const currentYear = new Date().getFullYear();
  const years = [...new Set([...reportYearsAvail, currentYear - 1, currentYear, currentYear + 1])];
  const candidates = years.filter((y) => (delta > 0 ? y > reportYear : y < reportYear));
  if (candidates.length === 0) return;
  reportYear = delta > 0 ? Math.min(...candidates) : Math.max(...candidates);
  document.getElementById("reportYearLabel").textContent = reportYear;
  loadReportData();
}

function setFlexView(mode) {
  flexViewMode = mode;
  document.getElementById("flexViewMonthly")?.classList.toggle("active", mode === "monthly");
  document.getElementById("flexViewWeekly")?.classList.toggle("active", mode === "weekly");
  renderFlexChart();
}

function setFlexMode(mode) {
  flexDataMode = mode;
  document.getElementById("flexModeAccum")?.classList.toggle("active", mode === "accum");
  document.getElementById("flexModePeriod")?.classList.toggle("active", mode === "period");
  renderFlexChart();
}

// ===== View switching =========================================================

let previousView = "calendar";

function switchView(name) {
  const views = {
    calendar: { page: mainContent, btn: btnViewCalendar },
    report: { page: reportPage, btn: btnViewReport },
    activity: { page: activityPage, btn: btnViewActivity },
    settings: { page: settingsPage, btn: btnSettings },
  };
  const current = Object.keys(views).find((k) => !views[k].page?.classList.contains("hidden"));
  if (current !== name) logDebug("view", `${current ?? "-"} -> ${name}`);
  if (current && current !== "settings" && name === "settings") previousView = current;
  if (current === "settings" && name !== "settings") revertAppearancePreview();
  for (const [key, v] of Object.entries(views)) {
    v.page?.classList.toggle("hidden", key !== name);
    v.btn?.classList.toggle("active", key === name);
  }
  applySidebarState();
}

// ===== Theme ===============================================================
// A theme sets light or dark mode plus its own background, accent and weekend
// tones. Mode is the theme-light/theme-dark class the token blocks in
// style.css key on; the rest hangs off body[data-theme].
const THEMES = [
  { id: "linne", name: "Linne", mode: "light" },
  { id: "dimma", name: "Dimma", mode: "light" },
  { id: "sand", name: "Sand", mode: "light" },
  { id: "salvia", name: "Salvia", mode: "light" },
  { id: "hav", name: "Hav", mode: "light" },
  { id: "glod", name: "Glöd", mode: "light" },
  { id: "lavendel", name: "Lavendel", mode: "light" },
  { id: "midnatt", name: "Midnatt", mode: "dark" },
  { id: "skog", name: "Skog", mode: "dark" },
  { id: "djuphav", name: "Djuphav", mode: "dark" },
  { id: "plommon", name: "Plommon", mode: "dark" },
];
const THEME_DEFAULT = "hav";

// Glass level: 0 = fully transparent cards, 1 = solid
const GLASS_LEVELS = [1, 0.7, 0.5, 0.3];
const GLASS_DEFAULT = 0.7;

// Last saved values. The settings page previews changes live and falls back
// to these when it is left without saving.
let savedThemeId = THEME_DEFAULT;
let savedGlass = GLASS_DEFAULT;

function findTheme(id) {
  return THEMES.find((t) => t.id === id) || null;
}

function applyTheme(id) {
  const theme = findTheme(id) || findTheme(THEME_DEFAULT);
  document.body.dataset.theme = theme.id;
  document.body.classList.toggle("theme-dark", theme.mode === "dark");
  document.body.classList.toggle("theme-light", theme.mode !== "dark");
  // Charts cache resolved colours, so re-read the palette after the switch
  syncChartTheme();
  return theme.id;
}

function applyGlass(value) {
  const n = Number(value);
  const v = GLASS_LEVELS.includes(n) ? n : GLASS_DEFAULT;
  document.body.style.setProperty("--glass", String(v));
  return v;
}

// localStorage holds a copy of the saved theme so the first paint is already
// right, before the database answers. The database is the source of truth.
function cacheAppearance(themeId, glass) {
  try {
    localStorage.setItem("tids.theme", themeId);
    localStorage.setItem("tids.glass", String(glass));
  } catch {
    /* cache only */
  }
}

function applyCachedAppearance() {
  let themeId = null;
  let glass = null;
  try {
    themeId = localStorage.getItem("tids.theme");
    glass = localStorage.getItem("tids.glass");
  } catch {
    /* fall through to defaults */
  }
  applyTheme(themeId || THEME_DEFAULT);
  applyGlass(glass ?? GLASS_DEFAULT);
}

// Unknown or missing values fall back to the defaults in applyTheme/applyGlass
async function loadAppearance() {
  const themeId = await window.tids.getSetting("ui.themeId");
  const glass = await window.tids.getSetting("ui.glass");
  savedThemeId = applyTheme(themeId);
  savedGlass = applyGlass(glass);
  cacheAppearance(savedThemeId, savedGlass);
}

async function saveAppearance(themeId, glass) {
  const id = findTheme(themeId) ? themeId : savedThemeId;
  const v = GLASS_LEVELS.includes(Number(glass)) ? Number(glass) : savedGlass;
  await window.tids.setSetting("ui.themeId", id);
  await window.tids.setSetting("ui.glass", v);
  savedThemeId = id;
  savedGlass = v;
  cacheAppearance(id, v);
}

function revertAppearancePreview() {
  applyTheme(savedThemeId);
  applyGlass(savedGlass);
}

// ===== Zoom ================================================================
// Out-only: 100 % is the ceiling so the UI is never blown up, 80 % the floor.
const ZOOM_MIN = 80;
const ZOOM_MAX = 100;
const ZOOM_STEP = 5;
let zoomPercent = ZOOM_MAX;

async function applyZoom(percent, { persist = true } = {}) {
  const pct = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(percent / ZOOM_STEP) * ZOOM_STEP));
  if (pct !== zoomPercent) logDebug("zoom", `${zoomPercent} % -> ${pct} %`);
  zoomPercent = pct;

  // Scale the page content only. The sidebar and top-right controls keep
  // their size, so the chrome stays put while the content gets denser.
  document.body.style.setProperty("--contentZoom", String(pct / 100));

  // Main process shrinks the window's minimum size to match
  await window.tids.setZoom(pct);

  const slider = document.getElementById("zoomSlider");
  if (slider) slider.value = String(pct);
  const label = document.getElementById("zoomValue");
  if (label) label.textContent = `${pct} %`;
  document.getElementById("btnZoomOut")?.toggleAttribute("disabled", pct <= ZOOM_MIN);
  document.getElementById("btnZoomIn")?.toggleAttribute("disabled", pct >= ZOOM_MAX);

  // Zoom changes the effective width, which decides the sidebar auto-collapse
  applySidebarState();

  if (persist) {
    try {
      await window.tids.setSetting("ui.zoomLevel", pct);
    } catch (err) {
      console.warn("Could not persist zoom level:", err);
    }
  }
}

async function initZoom() {
  let saved = ZOOM_MAX;
  try {
    const stored = await window.tids.getSetting("ui.zoomLevel");
    if (stored != null && !Number.isNaN(Number(stored))) saved = Number(stored);
  } catch {
    /* fall back to 100 % */
  }
  await applyZoom(saved, { persist: false });

  document.getElementById("zoomSlider")?.addEventListener("input", (e) => {
    applyZoom(Number(e.target.value));
  });
  document.getElementById("btnZoomOut")?.addEventListener("click", () => {
    applyZoom(zoomPercent - ZOOM_STEP);
  });
  document.getElementById("btnZoomIn")?.addEventListener("click", () => {
    applyZoom(zoomPercent + ZOOM_STEP);
  });
}

// ===== Sidebar collapse ====================================================

// Below this window width the calendar's day cells clip long status chips
// (e.g. "Föräldraledig"), so the sidebar collapses to buy back the width.
// Zooming out shrinks the content, so the calendar needs proportionally less
// window width before it starts clipping.
const SIDEBAR_CHROME_WIDTH = 254; // sidebar + paddings, unaffected by zoom
const SIDEBAR_CONTENT_THRESHOLD = 1361; // calendar width where chips start clipping

function applySidebarState() {
  const userCollapsed = localStorage.getItem("sidebarCollapsed") === "true";
  const onCalendar = !mainContent?.classList.contains("hidden");
  const threshold = SIDEBAR_CONTENT_THRESHOLD * (zoomPercent / 100) + SIDEBAR_CHROME_WIDTH;
  const forced = onCalendar && window.innerWidth < threshold;
  document.body.classList.toggle("sidebarCollapsed", userCollapsed || forced);
}

// Sizes the wordmark's subtitle so its width matches the word above it. The
// subtitle is made as large as it can be at that width, then any remainder is
// spread as letter-spacing. Call fitBrand() from the console after changing
// the sizes in DevTools to re-fit.
function fitBrand() {
  const name = document.querySelector(".brandName");
  const sub = document.querySelector(".brandSub");
  if (!name || !sub) return;

  // Every value below describes the expanded wordmark, so measure it expanded
  // even when the rail starts collapsed. Otherwise the collapsed sizes get
  // baked in as if they were the full ones. Transitions are killed
  // for the round trip so the user never sees the state flick over.
  const body = document.body;
  const wasCollapsed = body.classList.contains("sidebarCollapsed");
  body.classList.add("brandMeasuring");
  body.classList.remove("sidebarCollapsed");
  try {
    measureBrand(name, sub);
    alignCollapsedMark(name);
  } finally {
    body.classList.toggle("sidebarCollapsed", wasCollapsed);
    void body.offsetWidth; // flush, so restoring the state does not animate
    body.classList.remove("brandMeasuring");
  }
}

// Where the mark lands once collapsed depends on the header's uneven padding
// and on the line box the mark sits in, both awkward to model and easy to get
// wrong. Switch to the collapsed state with the offsets zeroed, read how far
// off centre it actually is, and store that as the offset.
function alignCollapsedMark(name) {
  const brand = document.querySelector(".sidebarBrand");
  const mark = name.querySelector(".brandMark");
  const header = document.querySelector(".sidebarTop");
  const rail = document.querySelector(".sidebar");
  if (!brand || !mark || !header || !rail) return;

  brand.style.setProperty("--brandCollapseX", "0px");
  brand.style.setProperty("--brandCollapseY", "0px");
  document.body.classList.add("sidebarCollapsed");

  const m = mark.getBoundingClientRect();
  const h = header.getBoundingClientRect();
  const r = rail.getBoundingClientRect();
  brand.style.setProperty(
    "--brandCollapseX",
    `${(r.left + r.width / 2 - (m.left + m.width / 2)).toFixed(2)}px`
  );
  brand.style.setProperty(
    "--brandCollapseY",
    `${(h.top + h.height / 2 - (m.top + m.height / 2)).toFixed(2)}px`
  );

  document.body.classList.remove("sidebarCollapsed");
}

function measureBrand(name, sub) {
  const cs = getComputedStyle(name);
  const track = parseFloat(cs.letterSpacing) || 0;
  const ctx = document.createElement("canvas").getContext("2d");
  ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;

  // Size the dot mark off the font's own cap height so it reads as a letter
  // rather than a pasted-in graphic. --markScale > 1 makes it overhang the cap
  // band, and the translate keeps that overhang equal above and below.
  const mark = name.querySelector(".brandMark");
  if (mark) {
    const cap = ctx.measureText("H").actualBoundingBoxAscent;
    const box = mark.viewBox.baseVal;
    if (cap > 0 && box.height > 0) {
      const scale = parseFloat(getComputedStyle(mark).getPropertyValue("--markScale")) || 1;
      const h = cap * scale;
      mark.style.height = `${h.toFixed(2)}px`;
      mark.style.width = `${((h * box.width) / box.height).toFixed(2)}px`;
      // A var, not an inline transform: the collapsed state composes a scale on
      // top of this, and an inline transform would win over the stylesheet.
      mark.style.setProperty("--markShiftY", `${((h - cap) / 2).toFixed(2)}px`);
    }
  }

  // letter-spacing trails the final "A" too, so it is not part of the word's
  // visible width: the subtitle has to match the ink, not the box. Pulling it
  // back also makes both lines centre on their ink rather than their boxes.
  const target = name.getBoundingClientRect().width - track;
  if (target <= 0) return;
  name.style.marginRight = `${-track}px`;

  // --subTrack fixes the subtitle's texture; its size is then solved so the two
  // lines end up the same width. Tracking is held proportional to the size
  // during the search, so the two do not chase each other.
  const trackEm = parseFloat(getComputedStyle(sub).getPropertyValue("--subTrack")) || 0;
  const gaps = Math.max(sub.textContent.length - 1, 1);
  const inkAt = (px) => {
    sub.style.fontSize = `${px}px`;
    sub.style.letterSpacing = `${px * trackEm}px`;
    // letter-spacing trails the final glyph as well, so it inflates the box
    return sub.getBoundingClientRect().width - px * trackEm;
  };

  let lo = 4;
  let hi = 40;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (inkAt(mid) > target) hi = mid;
    else lo = mid;
  }
  const size = Math.floor(lo * 10) / 10;
  // Whatever the 0.1px size step leaves over goes into the tracking
  const subTrack = size * trackEm + (target - inkAt(size)) / gaps;
  sub.style.letterSpacing = `${subTrack.toFixed(3)}px`;
  sub.style.marginRight = `${(-subTrack).toFixed(3)}px`;

  // Optical centring. Both lines' boxes are centred exactly, but a glyph carries
  // blank space of its own at each edge, and the two ends rarely carry the same
  // amount. Calibri's "F" has 2px of it where "A" has none, which reads as the
  // whole wordmark sitting too far right. Shift the block by half the
  // difference so the ink, not the box, is what looks centred.
  const brand = document.querySelector(".sidebarBrand");
  const word = name.textContent.replace(/\s+/g, "");
  if (!brand || !word.length) return;

  const head = ctx.measureText(word[0]);
  const tail = ctx.measureText(word[word.length - 1]);
  const lsb = -head.actualBoundingBoxLeft;
  const rsb = tail.width - tail.actualBoundingBoxRight;
  brand.style.setProperty("--brandShiftX", `${(-(lsb - rsb) / 2).toFixed(2)}px`);

  // Everything the collapse animation needs to interpolate between. Measuring
  // it here means the animation follows whatever the wordmark has been tuned
  // to, instead of hard-coded heights that drift out of date.
  brand.style.removeProperty("--subH");
  brand.style.setProperty("--subH", `${sub.getBoundingClientRect().height.toFixed(2)}px`);

  const top = document.querySelector(".sidebarTop");
  if (!top || !mark) return;

  const markRect = mark.getBoundingClientRect();
  const ts = getComputedStyle(top);
  const padV = (parseFloat(ts.paddingTop) || 0) + (parseFloat(ts.paddingBottom) || 0);
  // --markCollapsed lives on .sidebarBrand; custom properties inherit down, so
  // reading it off the header (an ancestor) silently yields nothing
  const grown =
    markRect.height *
    (parseFloat(getComputedStyle(brand).getPropertyValue("--markCollapsed")) || 1);
  top.style.setProperty(
    "--headerExpanded",
    `${(brand.getBoundingClientRect().height + padV).toFixed(2)}px`
  );
  top.style.setProperty("--headerCollapsed", `${(grown + padV).toFixed(2)}px`);
}
window.fitBrand = fitBrand;

function initSidebar() {
  applySidebarState();
  // wait for the webfont so the measurement is done on real glyphs
  if (document.fonts?.ready) document.fonts.ready.then(fitBrand);
  else fitBrand();
}

window.addEventListener("resize", applySidebarState);

document.getElementById("btnToggleSidebar")?.addEventListener("click", () => {
  const isCollapsed = document.body.classList.toggle("sidebarCollapsed");
  localStorage.setItem("sidebarCollapsed", String(isCollapsed));
});

// ===== Table summary panel collapse ==========================================

function initTableSummaryPanel() {
  const collapsed = localStorage.getItem("tableSummaryCollapsed") === "true";
  const panel = document.getElementById("tableSummaryPanel");
  if (panel) panel.classList.toggle("tblSummaryCollapsed", collapsed);
  const btn = document.getElementById("btnToggleTableSummary");
  if (btn) btn.title = collapsed ? "Expandera" : "Minimera";
}

document.getElementById("btnToggleTableSummary")?.addEventListener("click", () => {
  const panel = document.getElementById("tableSummaryPanel");
  if (!panel) return;
  const isCollapsed = panel.classList.toggle("tblSummaryCollapsed");
  localStorage.setItem("tableSummaryCollapsed", String(isCollapsed));
  const btn = document.getElementById("btnToggleTableSummary");
  if (btn) btn.title = isCollapsed ? "Expandera" : "Minimera";
});

// ===== Settings ===============================================================

const timePickerModeSelect = document.getElementById("timePickerModeSelect");
const settingFulldayStartEl = document.getElementById("settingFulldayStart");
const settingFulldayEndEl = document.getElementById("settingFulldayEnd");
const settingHalfdayStartEl = document.getElementById("settingHalfdayStart");
const settingHalfdayEndEl = document.getElementById("settingHalfdayEnd");
const settingLunchMinutesEl = document.getElementById("settingLunchMinutes");
const SETTINGS_DEFAULTS = {
  fulldayStart: "08:00",
  fulldayEnd: "16:27",
  halfdayStart: "08:00",
  halfdayEnd: "11:57",
  lunchMinutes: 30,
};

// ── Vacation days ────────────────────────────────────────────────────────────
// The user gives two numbers: the days they get each year and the days they
// have left to take this year, saved days included. The rest is worked out.

// Says what the two numbers give next year
function vacationSummaryText(perYear, left, year) {
  if (!Number.isInteger(perYear) || !Number.isInteger(left)) return "";
  const days = (n) => `${n} ${n === 1 ? "dag" : "dagar"}`;
  return left > 0
    ? `${year + 1} börjar du med ${left} + ${perYear} = ${days(left + perYear)} ` +
        `om du inte tar ut fler i år.`
    : `${year + 1} börjar du med ${days(perYear)}.`;
}

// Ties a pair of vacation fields to the text under them. With stored numbers
// (the settings page) "left to take" follows "per year" until the user types
// a number of their own in it. The welcome guide starts empty instead and has
// to be filled in: nobody has a number yet, and a guess is easily left as it is.
function bindVacationFields(perYearId, leftId, summaryId, { startEmpty = false } = {}) {
  const perYearEl = document.getElementById(perYearId);
  const leftEl = document.getElementById(leftId);
  const summaryEl = document.getElementById(summaryId);
  const year = new Date().getFullYear();
  let loaded = { perYear: 0, left: 0 };
  let follows = true;

  const number = (el) => {
    const raw = el.value.trim();
    return raw !== "" && Number.isInteger(Number(raw)) ? Number(raw) : null;
  };
  const refresh = () => {
    summaryEl.textContent = vacationSummaryText(number(perYearEl), number(leftEl), year);
  };
  perYearEl.addEventListener("input", () => {
    const perYear = number(perYearEl);
    if (follows && perYear !== null) leftEl.value = loaded.left + perYear - loaded.perYear;
    refresh();
  });
  leftEl.addEventListener("input", () => {
    follows = false;
    refresh();
  });

  return {
    perYear: () => number(perYearEl),
    left: () => number(leftEl),
    changed: () => number(perYearEl) !== loaded.perYear || number(leftEl) !== loaded.left,
    async load() {
      loaded = await window.tids.getVacationStatus(year);
      follows = !startEmpty;
      perYearEl.value = loaded.perYear;
      leftEl.value = startEmpty ? "" : loaded.left;
      refresh();
    },
  };
}

const settingsVacation = bindVacationFields(
  "settingVacationDaysPerYear",
  "settingVacationLeft",
  "settingVacationSummary"
);
const guideVacation = bindVacationFields("frVacationDays", "frVacationLeft", "frVacationSummary", {
  startEmpty: true,
});
for (const el of document.querySelectorAll(".vacationYear")) {
  el.textContent = String(new Date().getFullYear());
}

function getSelectedTimePickerModeFromSettingsUI() {
  return timePickerModeSelect ? timePickerModeSelect.value : null;
}

function setSettingsUIFromMode(mode) {
  const value = mode === "dropdown" ? "dropdown" : "analog";
  if (timePickerModeSelect) timePickerModeSelect.value = value;
}

async function openSettings() {
  if (!settingsPage) return;
  setSettingsUIFromMode(timePickerMode);

  // Load year config for current year and populate fields
  const currentYear = new Date().getFullYear();
  let cfg = null;
  try {
    cfg = await window.tids.getYearConfig(currentYear);
  } catch (err) {
    console.warn("Could not load year config:", err);
  }

  const d = SETTINGS_DEFAULTS;
  if (settingFulldayStartEl) settingFulldayStartEl.value = cfg?.fullday_start ?? d.fulldayStart;
  if (settingFulldayEndEl) settingFulldayEndEl.value = cfg?.fullday_end ?? d.fulldayEnd;
  if (settingHalfdayStartEl) settingHalfdayStartEl.value = cfg?.halfday_start ?? d.halfdayStart;
  if (settingHalfdayEndEl) settingHalfdayEndEl.value = cfg?.halfday_end ?? d.halfdayEnd;
  if (settingLunchMinutesEl) settingLunchMinutesEl.value = cfg?.lunch_minutes ?? d.lunchMinutes;
  try {
    await settingsVacation.load();
  } catch (err) {
    console.warn("Could not load vacation days:", err);
  }
  loadHolidayRules();

  const settingShowWeeklyEl = document.getElementById("settingShowWeekly");
  const settingShowOverflowEl = document.getElementById("settingShowOverflow");
  if (settingShowWeeklyEl) settingShowWeeklyEl.checked = showWeeklyColumn;
  if (settingShowOverflowEl) settingShowOverflowEl.checked = showOverflow;
  const settingCompactEl = document.getElementById("settingCompactTable");
  if (settingCompactEl) settingCompactEl.checked = compactTable;
  const settingOfficeTargetEl = document.getElementById("settingOfficeTarget");
  if (settingOfficeTargetEl) settingOfficeTargetEl.value = officeTargetPercent;
  const settingWeekModeEl = document.getElementById("settingActivityWeekMode");
  if (settingWeekModeEl) settingWeekModeEl.value = activityWeekMode;
  const settingYearEndEl = document.getElementById("settingActivityYearEnd");
  if (settingYearEndEl) settingYearEndEl.checked = activityYearEndPeriod;
  syncYearEndSetting();

  const themeEl = document.getElementById("settingTheme");
  if (themeEl) themeEl.value = savedThemeId;
  const glassEl = document.getElementById("settingGlass");
  if (glassEl) glassEl.value = String(savedGlass);

  switchView("settings");
}

function closeSettings() {
  if (!settingsPage) return;
  switchView(previousView);
}

async function applyTimePickerMode(newMode) {
  const mode = newMode === "dropdown" ? "dropdown" : "analog";
  timePickerMode = mode;

  // If day modal is open, re-render pass rows so controls swap, but keep values.
  if (modalBackdrop && !modalBackdrop.classList.contains("hidden")) {
    const currentPasses = getAllPassesFromUI(true).map((p) => ({
      start_time: p.start_time || "",
      end_time: p.end_time || "",
      type: p.type || "work",
    }));

    passesEl.innerHTML = "";

    if (currentPasses.length === 0) {
      passesEl.appendChild(createPassRow(undefined, activeDate));
    } else {
      currentPasses.forEach((p) => passesEl.appendChild(createPassRow(p, activeDate)));
    }

    enforceFullDayRules();
    enforceLunchRules();
  }
}

// ===== Timepicker-UI ==========================================================

function isValidHHMM(value) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || ""));
}

function normalizeHHMM(raw) {
  if (raw === null || raw === undefined) return "";
  let v = String(raw).trim();
  if (!v) return "";

  // allow "8.30" => "8:30"
  v = v.replace(".", ":");

  // digits-only: "8" "08" "830" "0830"
  if (/^\d+$/.test(v)) {
    if (v.length === 1) v = `0${v}:00`;
    else if (v.length === 2) v = `${v}:00`;
    else if (v.length === 3) v = `0${v[0]}:${v.slice(1)}`;
    else if (v.length === 4) v = `${v.slice(0, 2)}:${v.slice(2)}`;
    else return "";
  } else {
    // "8:3" => "08:03"
    const m = v.match(/^(\d{1,2})\s*:\s*(\d{1,2})$/);
    if (!m) return "";
    const hh = m[1].padStart(2, "0");
    const mm = m[2].padStart(2, "0");
    v = `${hh}:${mm}`;
  }

  return isValidHHMM(v) ? v : "";
}

function attachAutoSelectHHMM(inputEl) {
  const selectPart = () => {
    const val = inputEl.value || "";
    if (val.length < 4) {
      inputEl.select();
      return;
    }

    const pos = typeof inputEl.selectionStart === "number" ? inputEl.selectionStart : 0;
    if (pos <= 2)
      inputEl.setSelectionRange(0, 2); // HH
    else inputEl.setSelectionRange(3, 5); // MM
  };

  inputEl.addEventListener("focus", () => {
    requestAnimationFrame(() =>
      inputEl.setSelectionRange(0, Math.min(2, (inputEl.value || "").length))
    );
  });

  inputEl.addEventListener("click", () => requestAnimationFrame(selectPart));
  inputEl.addEventListener("mouseup", () => requestAnimationFrame(selectPart));
}

function resolveTimepickerCtor() {
  // Try common UMD globals (depends on how the dist file exposes it)
  return (
    window.TimepickerUI ||
    (window.timepickerUI && window.timepickerUI.TimepickerUI) ||
    (window.tui && window.tui.TimepickerUI) ||
    null
  );
}

function getScrollbarWidthPx() {
  // window.innerWidth includes scrollbar, clientWidth excludes it
  const w = window.innerWidth - document.documentElement.clientWidth;
  return w > 0 ? w : 0;
}

function applyScrollLockCompensation(enable) {
  const px = getScrollbarWidthPx();
  if (enable && px > 0) {
    document.documentElement.style.setProperty("--scrollbar-comp", `${px}px`);
    document.documentElement.classList.add("scrollLockCompensate");
    document.body.classList.add("scrollLockCompensate");
  } else {
    document.documentElement.style.removeProperty("--scrollbar-comp");
    document.documentElement.classList.remove("scrollLockCompensate");
    document.body.classList.remove("scrollLockCompensate");
  }
}

function attachTimepickerToInput(inputEl) {
  if (!inputEl) return;

  if (inputEl._tpuiAttached) return;
  inputEl._tpuiAttached = true;

  const TimepickerUI = resolveTimepickerCtor();
  if (!TimepickerUI) {
    console.error("TimepickerUI not found on window. Check index.html script src.");
    return;
  }

  if (!inputEl.id) {
    inputEl.id = `time_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  }

  let picker = null;
  let created = false;
  let opening = false;

  function ensureCreated() {
    if (created) return true;
    if (!inputEl.isConnected) return false;

    try {
      picker = new TimepickerUI(inputEl, {
        clock: {
          type: "24h",
          autoSwitchToMinutes: false,
        },
        ui: {
          editable: true,
          enableScrollbar: true,
          cssClass: "tids-tp",
        },
        behavior: { id: inputEl.id },
        labels: {
          ok: "OK",
          cancel: "Avbryt",
          clear: "Rensa",
          clockTitle: "Välj tid",
          keyboardTitle: "Ange tid",
          hour: "Timme",
          minute: "Minut",
          valueText: "{value} av {count}",
          clock: "Klocka",
          timeFields: "Tid",
          switchToKeyboard: "Byt till tangentbord",
          switchToClock: "Byt till klocka",
        },
        callbacks: {
          onConfirm: (data) => {
            const hh = String(data?.hour ?? "").padStart(2, "0");
            const mm = String(data?.minutes ?? data?.minute ?? "").padStart(2, "0");
            const v = normalizeHHMM(`${hh}:${mm}`);

            inputEl.value = v;
            inputEl.dispatchEvent(new Event("input", { bubbles: true }));
            inputEl.dispatchEvent(new Event("change", { bubbles: true }));
          },
        },
      });

      picker.create();

      // Try to un-compensate when picker closes (event names vary)
      try {
        picker.on("cancel", () => applyScrollLockCompensation(false));
        picker.on("close", () => applyScrollLockCompensation(false));
        picker.on("confirm", () => applyScrollLockCompensation(false));
      } catch {
        /* ignore */
      }

      created = true;
      return true;
    } catch (err) {
      console.error("TimepickerUI create() failed:", err);
      picker = null;
      created = false;
      return false;
    }
  }

  function syncPickerFromInput() {
    if (!picker) return;

    const current = normalizeHHMM(inputEl.value || "");
    const fallback = normalizeHHMM(inputEl.dataset.defaultValue || "");
    const toUse = current || fallback;

    if (toUse) {
      picker.setValue(toUse, false);
    }
  }

  function openPickerSynced() {
    if (opening) return;
    opening = true;

    if (!inputEl.value && inputEl.dataset.defaultValue) {
      inputEl.value = inputEl.dataset.defaultValue;
      inputEl.dispatchEvent(new Event("input", { bubbles: true }));
      inputEl.dispatchEvent(new Event("change", { bubbles: true }));
    }

    if (inputEl.value) {
      inputEl.value = normalizeHHMM(inputEl.value);
    }

    if (!ensureCreated()) {
      opening = false;
      return;
    }

    syncPickerFromInput();

    // Force layout and paint before opening, otherwise it can open and close at once inside the modal
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        try {
          applyScrollLockCompensation(true);
          picker.open();
          try {
            inputEl.select();
          } catch {
            /* ignore */
          }
        } finally {
          opening = false;
        }
      });
    });
  }

  // IMPORTANT:
  // - Stop propagation to avoid "outside click" closing it instantly
  // - Open on pointerup (after click chain), NOT on focus/pointerdown
  inputEl.addEventListener(
    "pointerdown",
    (e) => {
      if (inputEl.disabled) return;
      e.stopPropagation();
    },
    true
  );

  inputEl.addEventListener(
    "pointerup",
    (e) => {
      if (inputEl.disabled) return;
      e.stopPropagation();
      inputEl.focus({ preventScroll: true });
      openPickerSynced();
    },
    true
  );

  // Keyboard/tab navigation
  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      openPickerSynced();
    }
  });

  // Normalize on blur (manual typing)
  inputEl.addEventListener("blur", () => {
    const v = normalizeHHMM(inputEl.value || "");
    if (v !== (inputEl.value || "")) {
      inputEl.value = v;
      inputEl.dispatchEvent(new Event("input", { bubbles: true }));
      inputEl.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });

  inputEl._tpuiEnsureCreated = ensureCreated;
  inputEl._tpuiOpenPickerSynced = openPickerSynced;
}

let timeInputIdSeq = 0;

function createTimeInput(role, initialValue = "") {
  const input = document.createElement("input");
  input.type = "text";
  input.className = "timeInput";
  input.dataset.role = role;
  input.placeholder = "--:--";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.inputMode = "numeric";
  input.value = initialValue || "";

  // Give it a stable id (required for Timepicker-UI v4 stability in many cases)
  timeInputIdSeq += 1;
  input.id = `time_${role}_${timeInputIdSeq}`;

  // Select the hour or minute part on focus
  attachAutoSelectHHMM(input);

  input.addEventListener("blur", () => {
    input.value = normalizeHHMM(input.value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });

  // Attach timepicker (lazy create/open handled inside)
  attachTimepickerToInput(input);

  return input;
}

function createTimeSelect(role, initialValue = "") {
  const input = document.createElement("input");
  input.type = "time";
  input.className = "timeInput";
  input.dataset.role = role;

  // Native time supports HH:MM directly
  const normalized = normalizeHHMM(initialValue || "");
  if (normalized) input.value = normalized;

  // Apply the default time on first interaction if empty
  let appliedDefault = false;

  function applyDefaultIfEmpty() {
    if (input.disabled) return;
    if (appliedDefault) return;
    if (input.value) {
      appliedDefault = true;
      return;
    }

    const def = normalizeHHMM(input.dataset.defaultValue || "");
    if (def) {
      input.value = def;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
    appliedDefault = true;
  }

  // First focus/click => set default if empty
  input.addEventListener("focus", applyDefaultIfEmpty, { once: false });
  input.addEventListener("pointerdown", applyDefaultIfEmpty, { once: false });

  // Normalize on blur (in case some platform gives odd value, or user typed)
  input.addEventListener("blur", () => {
    const v = normalizeHHMM(input.value || "");
    if (v !== (input.value || "")) {
      input.value = v;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });

  return input;
}

function createTimeControl(role, initialValue = "") {
  if (timePickerMode === "dropdown") {
    return createTimeSelect(role, initialValue);
  }

  return createTimeInput(role, initialValue);
}

function createPassRow(
  pass = { start_time: "", end_time: "", type: "work" },
  isoDate = activeDate
) {
  const row = document.createElement("div");
  row.className = "passRow";

  const start = createTimeControl("start", pass.start_time || "");
  const end = createTimeControl("end", pass.end_time || "");

  const def = getDefaultTimesForDate(isoDate);
  start.dataset.defaultValue = def.start;
  end.dataset.defaultValue = def.end;

  const type = document.createElement("select");
  type.dataset.role = "type";
  type.className = "typeSelect";
  type.innerHTML = `
        <option value="work">Normaltid</option>
        <option value="lunch">Lunch</option>
        <option value="overtime">Övertid</option>
        <option value="flexleave">Flexledig</option>
        <option value="vacation">Semester</option>
        <option value="vab">VAB</option>
        <option value="sick">Sjukdom</option>
        <option value="parental">Föräldraledig</option>
    `;
  type.value = pass.type || "work";

  start.addEventListener("change", () => {
    clearModalError();
    enforceLunchRules();
    enforceFullDayRules();
  });
  end.addEventListener("change", () => {
    clearModalError();
    enforceLunchRules();
    enforceFullDayRules();
  });
  type.addEventListener("change", () => {
    clearModalError();
    enforceLunchRules();
    enforceFullDayRules();
  });

  const del = document.createElement("button");
  del.className = "iconBtn deleteBtn";
  del.type = "button";
  del.title = "Ta bort pass";
  del.innerHTML = `<svg class="passIconImg" xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-label="Ta bort"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>`;

  del.addEventListener("click", () => {
    row.remove();
    enforceLunchRules();
  });

  row.appendChild(start);
  row.appendChild(end);
  row.appendChild(type);
  row.appendChild(del);

  return row;
}

function openModalForDate(isoDate) {
  activeDate = isoDate;
  modalTitle.textContent = `Redigera dag: ${isoDate}`;

  // Reset UI
  passesEl.innerHTML = "";
  noteEl.value = "";
  setWorkplace("office");

  clearModalError();

  // Show modal immediately (even if DB call is slow)
  modalBackdrop.classList.remove("hidden");

  window.tids
    .getDay(isoDate)
    .then(({ day, passes }) => {
      setWorkplace(day?.workplace || "office");
      noteEl.value = day?.note || "";

      originalDaySnapshot = {
        workplace: day?.workplace || "office",
        note: day?.note || "",
        passCount: Array.isArray(passes) ? passes.length : 0,
      };

      // Render pass rows
      passesEl.innerHTML = "";

      if (!passes || passes.length === 0) {
        passesEl.appendChild(createPassRow(undefined, isoDate));
      } else {
        passes.forEach((p) => {
          passesEl.appendChild(
            createPassRow(
              {
                start_time: p.start_time ?? "",
                end_time: p.end_time ?? "",
                type: p.type,
              },
              isoDate
            )
          );
        });
      }

      // IMPORTANT: enforce rules after rows exist
      enforceFullDayRules();
      enforceLunchRules();
    })
    .catch((err) => {
      console.error("getDay failed:", err);

      // Still allow editing
      passesEl.innerHTML = "";
      passesEl.appendChild(createPassRow(undefined, isoDate));

      enforceFullDayRules();
      enforceLunchRules();

      originalDaySnapshot = { workplace: "office", note: "", passCount: 0 };

      showModalError("Kunde inte läsa dagen från databasen. Se konsolen för detaljer.");
    });
}

function closeModal() {
  modalBackdrop.classList.add("hidden");
  activeDate = null;
}

btnCloseModal.addEventListener("click", closeModal);
btnCancel.addEventListener("click", closeModal);

// Error dialog
function closeErrorDialog() {
  document.getElementById("errorDialog").classList.add("hidden");
}
document.getElementById("btnCloseErrorDialog").addEventListener("click", closeErrorDialog);
document.getElementById("btnCloseErrorDialog2").addEventListener("click", closeErrorDialog);
document.getElementById("errorDialog").addEventListener("click", (e) => {
  if (e.target === e.currentTarget) closeErrorDialog();
});
// Confirm dialog
let _confirmResolve = null;

function showConfirm({ title, message, confirmLabel = "OK", danger = false }) {
  return new Promise((resolve) => {
    document.getElementById("confirmDialogTitle").textContent = title;
    document.getElementById("confirmDialogMessage").textContent = message;
    const okBtn = document.getElementById("btnConfirmDialogOk");
    okBtn.textContent = confirmLabel;
    okBtn.className = "btn " + (danger ? "btnDanger" : "btnPrimary");
    _confirmResolve = resolve;
    document.getElementById("confirmDialog").classList.remove("hidden");
  });
}

function _closeConfirmDialog(result) {
  document.getElementById("confirmDialog").classList.add("hidden");
  const r = _confirmResolve;
  _confirmResolve = null;
  r?.(result);
}

document
  .getElementById("btnConfirmDialogCancel")
  .addEventListener("click", () => _closeConfirmDialog(false));
document
  .getElementById("btnConfirmDialogOk")
  .addEventListener("click", () => _closeConfirmDialog(true));
document.getElementById("confirmDialog").addEventListener("click", (e) => {
  if (e.target === e.currentTarget) _closeConfirmDialog(false);
});

// Escape closes open dialogs/modal in priority order
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!document.getElementById("errorDialog").classList.contains("hidden")) {
    closeErrorDialog();
    return;
  }
  if (!document.getElementById("confirmDialog").classList.contains("hidden")) {
    _closeConfirmDialog(false);
    return;
  }
  if (!document.getElementById("newsDialog").classList.contains("hidden")) {
    closeNewsDialog();
    return;
  }
  if (!modalBackdrop.classList.contains("hidden")) {
    closeModal();
    return;
  }
  if (!settingsPage?.classList.contains("hidden")) {
    closeSettings();
    return;
  }
});

// Ctrl+, opens settings, the shortcut many desktop apps use
document.addEventListener("keydown", (e) => {
  if (!e.ctrlKey || e.altKey || e.shiftKey || e.key !== ",") return;
  if (!modalBackdrop.classList.contains("hidden")) return;
  if (!settingsPage?.classList.contains("hidden")) return;
  if (!document.getElementById("firstRunBackdrop")?.classList.contains("hidden")) return;
  e.preventDefault();
  openSettings();
});

// Click outside day-modal closes it
modalBackdrop.addEventListener("click", (e) => {
  if (e.target === e.currentTarget) closeModal();
});

document.getElementById("btnCopyErrorDialog").addEventListener("click", () => {
  const btn = document.getElementById("btnCopyErrorDialog");
  window.tids.writeClipboard(_errorDialogText);
  btn.textContent = "✓ Kopierat";
  setTimeout(() => {
    btn.textContent = "Kopiera";
  }, 1500);
});

btnAddPass.addEventListener("click", () => {
  // Find last row and use its end time as the new start time (if available)
  const rows = [...passesEl.querySelectorAll(".passRow")];
  let prefillStart = "";

  if (rows.length > 0) {
    const lastRow = rows[rows.length - 1];
    const lastType = lastRow.querySelector("select[data-role='type']")?.value || "work";

    // Only apply when last row is not a full-day type
    if (!FULL_DAY_TYPES.has(lastType)) {
      const lastEndEl = lastRow.querySelector("[data-role='end']");
      const lastEnd = lastEndEl ? lastEndEl.value : "";
      if (lastEnd) prefillStart = lastEnd;
    }
  }

  // Create new row with prefilled start time
  passesEl.appendChild(
    createPassRow({ start_time: prefillStart, end_time: "", type: "work" }, activeDate)
  );

  enforceLunchRules();
});

btnResetDay?.addEventListener("click", async (e) => {
  e.preventDefault();

  if (!activeDate) return;

  clearModalError();

  let workplaceDefault = "office";
  try {
    workplaceDefault = (await window.tids.getSetting("defaults.workplaceDefault")) || "office";
  } catch (err) {
    console.warn("Could not read defaults.workplaceDefault, using 'office':", err);
  }

  setWorkplace(workplaceDefault);
  noteEl.value = "";

  passesEl.innerHTML = "";
  passesEl.appendChild(createPassRow(undefined, activeDate));

  enforceFullDayRules();
  enforceLunchRules();
});

btnSave.addEventListener("click", async () => {
  if (!activeDate) return;

  clearModalError();

  const passesAll = getAllPassesFromUI(true);

  // ===== VAB and sick leave require times =====
  for (const p of passesAll) {
    if (p.type === "vab" || p.type === "sick" || p.type === "parental") {
      const hasAnyTime = !!(p.start_time && p.end_time);
      if (!hasAnyTime) {
        showModalError(
          "VAB, Sjukdom och Föräldraledig kräver att du anger både start- och sluttid."
        );
        return;
      }
    }
  }

  // ===== Full-day typer =====
  const fullDayRow = passesAll.find((p) => FULL_DAY_TYPES.has(p.type));

  // Leave takes a working day: none can be taken on a weekend or holiday
  if (fullDayRow && currentDaySummaries[activeDate]?.dayType === "holiday") {
    const what = fullDayRow.type === "vacation" ? "Semester" : "Flexledig";
    showModalError(`${what} kan inte läggas på en ledig dag (helg eller helgdag).`);
    return;
  }

  let passesToSave;
  let nextDayPass = null;

  if (fullDayRow) {
    passesToSave = [
      {
        start_time: null,
        end_time: null,
        type: fullDayRow.type,
        sort_order: 0,
      },
    ];
  } else {
    const touched = passesAll.filter(isRowTouched);
    const hasNote = (noteEl.value || "").trim().length > 0;

    const hasAnyRealPassNow =
      passesAll.some((p) => FULL_DAY_TYPES.has(p.type)) ||
      passesAll.some((p) => p.start_time && p.end_time) ||
      passesAll.some((p) => p.start_time && !p.end_time); // an open pass counts

    const hadOriginalNote = (originalDaySnapshot?.note || "").trim().length > 0;
    const hadOriginalPasses = (originalDaySnapshot?.passCount || 0) > 0;

    const originalWorkplace = originalDaySnapshot?.workplace || "office";
    const workplaceChanged = getWorkplace() !== originalWorkplace;

    const isClearingDay = (hadOriginalNote || hadOriginalPasses) && !hasNote && !hasAnyRealPassNow;

    // ===== Clear the day (but keep the workplace) =====
    if (isClearingDay) {
      try {
        await window.tids.saveDay({
          date: activeDate,
          workplace: getWorkplace(),
          note: "",
          passes: [],
        });

        closeModal();
        await renderMonth();
      } catch (err) {
        console.error("saveDay failed:", err);
        showModalError("Kunde inte spara. Se konsolen för detaljer.");
      }
      return;
    }

    // ===== Completely empty day =====
    if (touched.length === 0 && !hasNote && !workplaceChanged) {
      showModalError(
        "Det finns inget att spara. Lägg in tid, ändra arbetsplats eller skriv en anteckning."
      );
      return;
    }

    // ===== Validate started passes =====
    for (const p of touched) {
      if (TIME_REQUIRED_TYPES.has(p.type)) {
        const hasStart = !!p.start_time;
        const hasEnd = !!p.end_time;

        if (hasStart && !hasEnd) continue; // open pass OK

        if (!hasStart && hasEnd) {
          showModalError("Du har ett pass som saknar starttid.");
          return;
        }

        if (!hasStart && !hasEnd) continue;

        if (!isValidHHMM(p.start_time) || !isValidHHMM(p.end_time)) {
          showModalError("Tid måste vara i format HH:mm.");
          return;
        }

        if (isOvernightPass(p.start_time, p.end_time)) {
          if (p.type === "lunch") {
            showModalError("Lunch kan inte gå över midnatt.");
            return;
          }
          continue;
        }

        if (minutesBetween(p.start_time, p.end_time) <= 0 || p.start_time === p.end_time) {
          showModalError("Varje pass måste ha en sluttid som är efter starttiden.");
          return;
        }
      }
    }

    const overnight = touched.filter(
      (p) => p.start_time && p.end_time && isOvernightPass(p.start_time, p.end_time)
    );
    if (overnight.length > 1) {
      showModalError("Bara ett pass per dag kan gå över midnatt.");
      return;
    }

    // ===== Build the list to save =====
    // The overnight pass is cut at 00:00 here; the rest goes to the next day.
    if (overnight.length === 1) {
      nextDayPass = { type: overnight[0].type, end_time: overnight[0].end_time };
    }

    passesToSave = passesAll
      .filter((p) => !isRowEmptyDefault(p))
      .filter((p) => TIME_REQUIRED_TYPES.has(p.type) || FULL_DAY_TYPES.has(p.type))
      .map((p, idx) => ({
        start_time: p.start_time ? p.start_time : null,
        end_time: p === overnight[0] ? "00:00" : p.end_time ? p.end_time : null,
        type: p.type,
        sort_order: idx,
      }))
      .filter((p) => p.type && (FULL_DAY_TYPES.has(p.type) || p.start_time || p.end_time));

    if (passesToSave.length === 0 && !hasNote && !workplaceChanged) {
      showModalError("Det finns inget att spara.");
      return;
    }

    const completePasses = passesToSave.filter((p) => p.start_time && p.end_time);

    // ===== Lunch validation =====
    const workStarts = completePasses
      .filter((p) => p.type === "work" || p.type === "overtime")
      .map((p) => parseTimeToMinutes(p.start_time));

    const earliestWorkStart = workStarts.length ? Math.min(...workStarts) : null;

    for (const p of completePasses) {
      if (p.type === "lunch") {
        if (earliestWorkStart === null) {
          showModalError("Du kan inte lägga in lunch utan att ha lagt in arbetstid först.");
          return;
        }
        const lunchStart = parseTimeToMinutes(p.start_time);
        if (lunchStart <= earliestWorkStart) {
          showModalError("Lunch måste ligga efter att arbetet påbörjats.");
          return;
        }
      }
    }

    // ===== Overlap validation =====
    const normalized = completePasses
      .map((p) => ({
        start: parseTimeToMinutes(p.start_time),
        end: endTimeToMinutes(p.end_time),
      }))
      .sort((a, b) => a.start - b.start || a.end - b.end);

    for (let i = 0; i < normalized.length; i++) {
      const cur = normalized[i];

      if (cur.end <= cur.start) {
        showModalError("Ett pass har sluttid som inte är efter starttiden.");
        return;
      }

      if (i > 0) {
        const prev = normalized[i - 1];
        if (cur.start < prev.end) {
          showModalError(
            "Pass får inte överlappa varandra.\n\n" + "Dela upp arbetspasset före och efter lunch."
          );
          return;
        }
      }
    }
  }

  // ===== Passes over midnight =====
  if (nextDayPass) {
    const nextDate = nextIsoDate(activeDate);
    const [ny, nm, nd] = nextDate.split("-").map(Number);
    const nextLabel = `${weekdayNamesSv[getWeekdayIndexMondayFirst(ny, nm, nd)].toLowerCase()} ${nd}/${nm}`;

    let nextPasses;
    try {
      nextPasses = (await window.tids.getDay(nextDate)).passes ?? [];
    } catch (err) {
      console.error("getDay failed:", err);
      showModalError("Kunde inte läsa nästa dag. Försök igen.");
      return;
    }
    if (nextPasses.some((p) => FULL_DAY_TYPES.has(p.type))) {
      showModalError(`Passet går över midnatt, men ${nextLabel} är redan registrerad som ledig.`);
      return;
    }
    const carryEnd = parseTimeToMinutes(nextDayPass.end_time);
    if (nextPasses.some((p) => p.start_time && parseTimeToMinutes(p.start_time) < carryEnd)) {
      showModalError(
        `Passet går över midnatt och krockar med ett pass som redan finns ${nextLabel}.

` + "Ändra eller ta bort det passet först."
      );
      return;
    }

    const ok = await showConfirm({
      title: "Pass över midnatt",
      message:
        `Passet delas vid midnatt. Tiden fram till 00:00 sparas på den här dagen ` +
        `och 00:00 till ${nextDayPass.end_time} läggs på ${nextLabel}.`,
      confirmLabel: "Spara",
    });
    if (!ok) return;
  }

  // ===== SAVE =====
  try {
    const savedDate = activeDate;
    await window.tids.saveDay({
      date: savedDate,
      workplace: getWorkplace(),
      note: noteEl.value,
      passes: passesToSave,
      nextDayPass,
    });

    closeModal();
    await renderMonth();
    if (passesToSave.some((p) => p.type === "vacation")) {
      warnIfVacationOverdrawn(Number(savedDate.slice(0, 4)));
    }
  } catch (err) {
    console.error("saveDay failed:", err);
    showModalError("Kunde inte spara. Se konsolen för detaljer.");
  }
});

// More vacation days than there are can be registered: the number of days may
// be wrong, and then the days taken still have to go in. The user is told.
async function warnIfVacationOverdrawn(year) {
  try {
    const { left } = await window.tids.getVacationStatus(year);
    if (left >= 0) return;
    showToast(
      `Du har registrerat fler semesterdagar än du har kvar ${year}. ` +
        "Kontrollera talet under Inställningar.",
      { ms: 15000, key: "vacationOverdrawn" }
    );
  } catch (err) {
    console.warn("Could not read vacation days:", err);
  }
}

function getSelectedYearMonth() {
  return {
    year: Number(yearSelect.value),
    month: Number(monthSelect.value),
  };
}

function formatMonthYearLabel(year, month) {
  return `${monthNamesSv[month - 1]} ${year}`;
}

function syncTopLabel() {
  const { year, month } = getSelectedYearMonth();
  if (monthLabelEl) monthLabelEl.textContent = formatMonthYearLabel(year, month);
}

let pickerYear = null;

function openMonthPicker() {
  const { year } = getSelectedYearMonth();
  pickerYear = year;

  buildMonthPickerUI();
  monthPickerBackdrop.classList.remove("hidden");
}

function closeMonthPicker() {
  monthPickerBackdrop.classList.add("hidden");
}

function buildMonthPickerUI() {
  const { month } = getSelectedYearMonth();

  pickerYearLabel.textContent = String(pickerYear);

  pickerMonthsEl.innerHTML = "";
  for (let m = 1; m <= 12; m++) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "pickerMonthBtn";
    b.textContent = monthNamesSv[m - 1];

    if (pickerYear === Number(yearSelect.value) && m === month) {
      b.classList.add("active");
    }

    b.addEventListener("click", async () => {
      // Ensure year exists in dropdown
      if (![...yearSelect.options].some((o) => Number(o.value) === pickerYear)) {
        const opt = document.createElement("option");
        opt.value = String(pickerYear);
        opt.textContent = String(pickerYear);
        yearSelect.appendChild(opt);
      }

      yearSelect.value = String(pickerYear);
      monthSelect.value = String(m);

      closeMonthPicker();
      await renderMonth();
      syncTopLabel();
    });

    pickerMonthsEl.appendChild(b);
  }
}

function enforceFullDayRules() {
  const rows = [...passesEl.querySelectorAll(".passRow")];
  if (!rows.length) return;

  // Find first full-day row (if any)
  let fullDayRow = null;
  for (const row of rows) {
    const type = row.querySelector("select[data-role='type']").value;
    if (FULL_DAY_TYPES.has(type)) {
      fullDayRow = row;
      break;
    }
  }

  if (fullDayRow) {
    // Remove all other rows
    for (const row of rows) {
      if (row !== fullDayRow) row.remove();
    }

    // Disable & clear time inputs on the full-day row
    const start = fullDayRow.querySelector("[data-role='start']");
    const end = fullDayRow.querySelector("[data-role='end']");
    start.value = "";
    end.value = "";
    start.disabled = true;
    end.disabled = true;
    start.classList.add("disabledTime");
    end.classList.add("disabledTime");

    // Hide add button (only one full-day pass allowed)
    btnAddPass.style.display = "none";
  } else {
    // Ensure time inputs are enabled again
    for (const row of rows) {
      const start = row.querySelector("[data-role='start']");
      const end = row.querySelector("[data-role='end']");
      start.disabled = false;
      end.disabled = false;
      start.classList.remove("disabledTime");
      end.classList.remove("disabledTime");
    }
    btnAddPass.style.display = "";
  }
}

function stepMonth(delta) {
  const { year, month } = getSelectedYearMonth();
  let y = year;
  let m = month + delta;

  if (m <= 0) {
    m = 12;
    y -= 1;
  }
  if (m >= 13) {
    m = 1;
    y += 1;
  }

  // A year missing from the dropdown is only added if it is the current year
  if (![...yearSelect.options].some((o) => Number(o.value) === y)) {
    const nowY = new Date().getFullYear();
    if (y === nowY) {
      const opt = document.createElement("option");
      opt.value = String(y);
      opt.textContent = String(y);
      yearSelect.appendChild(opt);
      yearSelect.value = String(y);
    } else {
      return;
    }
  } else {
    yearSelect.value = String(y);
  }

  monthSelect.value = String(m);
  renderMonth();
}

btnPrevMonth.addEventListener("click", () => stepMonth(-1));
btnNextMonth.addEventListener("click", () => stepMonth(1));

btnToday.addEventListener("click", async () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;

  // The dropdown only lists years with data, so make sure this year is there
  if (![...yearSelect.options].some((o) => Number(o.value) === y)) {
    const opt = document.createElement("option");
    opt.value = String(y);
    opt.textContent = String(y);
    yearSelect.appendChild(opt);
  }

  yearSelect.value = String(y);
  monthSelect.value = String(m);
  await renderMonth();
});

btnSettings?.addEventListener("click", () => {
  if (!settingsPage?.classList.contains("hidden")) closeSettings();
  else openSettings();
});
document.getElementById("btnCloseSettings")?.addEventListener("click", closeSettings);
btnCancelSettings?.addEventListener("click", closeSettings);

// Appearance: preview theme/glass immediately as the user picks. Saving
// keeps it, leaving the settings page any other way reverts it.
function buildThemeOptions() {
  const select = document.getElementById("settingTheme");
  if (!select) return;
  const groups = [
    { mode: "light", label: "Ljusa" },
    { mode: "dark", label: "Mörka" },
  ];
  for (const g of groups) {
    const optgroup = document.createElement("optgroup");
    optgroup.label = g.label;
    const themes = THEMES.filter((t) => t.mode === g.mode).sort((a, b) =>
      a.name.localeCompare(b.name, "sv")
    );
    for (const t of themes) {
      const opt = document.createElement("option");
      opt.value = t.id;
      opt.textContent = t.name;
      optgroup.appendChild(opt);
    }
    select.appendChild(optgroup);
  }
}
buildThemeOptions();

document.getElementById("settingTheme")?.addEventListener("change", (e) => {
  applyTheme(e.target.value);
});
document.getElementById("settingGlass")?.addEventListener("change", (e) => {
  applyGlass(e.target.value);
});

document.getElementById("btnFitToScreen")?.addEventListener("click", async () => {
  // The fitted window sizes are tuned for 100 %, so reset the zoom first. This
  // also restores the 100 % minimum window size before the window is resized.
  await applyZoom(ZOOM_MAX);

  // Measure the window frame so main can convert between outer (setBounds) and viewport height
  const frameH = window.outerHeight - window.innerHeight;

  const result = await window.tids.fitToScreen({ frameH });

  if (result.hideSummary !== viewOptions.hideSummary) {
    viewOptions.hideSummary = !!result.hideSummary;
    saveViewOptions();
    syncFilterPanel();
  }

  const wantCollapsed = !!result.collapseSidebar;
  const isCollapsed = document.body.classList.contains("sidebarCollapsed");
  if (wantCollapsed !== isCollapsed) {
    document.body.classList.toggle("sidebarCollapsed", wantCollapsed);
    localStorage.setItem("sidebarCollapsed", String(wantCollapsed));
  }
});
btnViewCalendar?.addEventListener("click", () => switchView("calendar"));

// Quick calendar/table switcher in the month nav bar
async function setQuickTableView(on) {
  if (viewOptions.tableView === on) return;
  viewOptions.tableView = on;
  saveViewOptions();
  syncFilterPanel();
  await renderMonth();
}
document
  .getElementById("btnQuickCalendar")
  ?.addEventListener("click", () => setQuickTableView(false));
document.getElementById("btnQuickTable")?.addEventListener("click", () => setQuickTableView(true));

btnViewReport?.addEventListener("click", () => openReport());
btnViewActivity?.addEventListener("click", () => openActivity());

document.getElementById("reportYearPrev")?.addEventListener("click", () => changeReportYear(-1));
document.getElementById("reportYearNext")?.addEventListener("click", () => changeReportYear(+1));

document.querySelectorAll("[data-reportfmt]").forEach((btn) => {
  btn.addEventListener("click", () => {
    reportTimeFormat = btn.dataset.reportfmt;
    localStorage.setItem("tids.reportTimeFormat", reportTimeFormat);
    syncReportTimeFormat();
    loadReportData();
  });
});
document
  .getElementById("activityPrevMonth")
  ?.addEventListener("click", () => changeActivityMonth(-1));
document
  .getElementById("activityNextMonth")
  ?.addEventListener("click", () => changeActivityMonth(+1));
document.getElementById("activityToday")?.addEventListener("click", () => showActivityToday());

// "31 december som egen period" only applies when short parts are joined
function syncYearEndSetting() {
  const mode = document.getElementById("settingActivityWeekMode")?.value;
  const box = document.getElementById("settingActivityYearEnd");
  if (box) box.disabled = mode !== "report";
}
document.getElementById("settingActivityWeekMode")?.addEventListener("change", syncYearEndSetting);
document
  .getElementById("activityViewWeek")
  ?.addEventListener("click", () => setActivityViewMode("week"));
document
  .getElementById("activityViewMonth")
  ?.addEventListener("click", () => setActivityViewMode("month"));
document
  .getElementById("monthlyViewChart")
  ?.addEventListener("click", () => setMonthlyViewMode("chart"));
document
  .getElementById("monthlyViewTable")
  ?.addEventListener("click", () => setMonthlyViewMode("table"));
document.getElementById("flexViewMonthly")?.addEventListener("click", () => setFlexView("monthly"));
document.getElementById("flexViewWeekly")?.addEventListener("click", () => setFlexView("weekly"));
document.getElementById("flexModeAccum")?.addEventListener("click", () => setFlexMode("accum"));
document.getElementById("flexModePeriod")?.addEventListener("click", () => setFlexMode("period"));

// Sidebar section switching
settingsPage?.querySelectorAll(".settingsNavItem").forEach((btn) => {
  btn.addEventListener("click", () => {
    const section = btn.dataset.section;
    settingsPage.querySelectorAll(".settingsNavItem").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    settingsPage.querySelectorAll(".settingsSection").forEach((s) => s.classList.add("hidden"));
    document.getElementById(`settingsSection_${section}`)?.classList.remove("hidden");
  });
});

function showSettingsError(msg) {
  const el = document.getElementById("settingsValidationError");
  if (!el) return;
  el.textContent = msg;
  el.classList.remove("hidden");
}

function clearSettingsError() {
  const el = document.getElementById("settingsValidationError");
  if (!el) return;
  el.textContent = "";
  el.classList.add("hidden");
}

btnSaveSettings?.addEventListener("click", async () => {
  const mode = getSelectedTimePickerModeFromSettingsUI() || "analog";

  clearSettingsError();

  // --- Validate and collect working-hours fields ---
  const fulldayStart = normalizeHHMM(settingFulldayStartEl?.value || "");
  const fulldayEnd = normalizeHHMM(settingFulldayEndEl?.value || "");
  const halfdayStart = normalizeHHMM(settingHalfdayStartEl?.value || "");
  const halfdayEnd = normalizeHHMM(settingHalfdayEndEl?.value || "");
  const lunchMinutes = parseInt(settingLunchMinutesEl?.value || "0", 10);
  const vacationDaysPerYear = settingsVacation.perYear();
  const vacationDaysLeft = settingsVacation.left();

  if (!fulldayStart || !fulldayEnd) {
    showSettingsError("Fulldag: Ange start- och sluttid i format HH:MM.");
    return;
  }
  if (fulldayStart >= fulldayEnd) {
    showSettingsError("Fulldag: Starttid måste vara före sluttid.");
    return;
  }
  if (!halfdayStart || !halfdayEnd) {
    showSettingsError("Halvdag: Ange start- och sluttid i format HH:MM.");
    return;
  }
  if (halfdayStart >= halfdayEnd) {
    showSettingsError("Halvdag: Starttid måste vara före sluttid.");
    return;
  }
  if (isNaN(lunchMinutes) || lunchMinutes < 0) {
    showSettingsError("Lunchtid måste vara 0 eller fler minuter.");
    return;
  }
  if (vacationDaysPerYear === null || vacationDaysPerYear < 0 || vacationDaysPerYear > 365) {
    showSettingsError("Semesterdagar per år måste vara ett heltal mellan 0 och 365.");
    return;
  }
  if (vacationDaysLeft === null || vacationDaysLeft < -365 || vacationDaysLeft > 730) {
    showSettingsError("Semesterdagar kvar att ta ut måste vara ett heltal, högst 730.");
    return;
  }
  const officeTarget = Number(document.getElementById("settingOfficeTarget")?.value || "0");
  if (!Number.isInteger(officeTarget) || officeTarget < 0 || officeTarget > 100) {
    showSettingsError("Mål för kontorsnärvaro måste vara ett heltal mellan 0 och 100.");
    return;
  }

  const currentYear = new Date().getFullYear();

  try {
    await window.tids.setYearConfig(currentYear, {
      fullday_start: fulldayStart,
      fullday_end: fulldayEnd,
      halfday_start: halfdayStart,
      halfday_end: halfdayEnd,
      lunch_minutes: lunchMinutes,
      vacation_days_per_year: vacationDaysPerYear,
      // Left out when untouched, so the stored number stays as it is
      vacation_days_left: settingsVacation.changed() ? vacationDaysLeft : undefined,
    });

    await window.tids.setSetting("ui.timePickerMode", mode);

    const newShowWeekly = document.getElementById("settingShowWeekly")?.checked ?? true;
    const newShowOverflow = document.getElementById("settingShowOverflow")?.checked ?? true;
    await window.tids.setSetting("ui.showWeeklyColumn", newShowWeekly);
    await window.tids.setSetting("ui.showOverflow", newShowOverflow);
    const newCompact = document.getElementById("settingCompactTable")?.checked ?? false;
    await window.tids.setSetting("ui.compactTable", newCompact);
    await window.tids.setSetting("defaults.officeTargetPercent", officeTarget);
    officeTargetPercent = officeTarget;
    const weekMode = document.getElementById("settingActivityWeekMode")?.value;
    if (window.FlexaPeriods.MODES.includes(weekMode) && weekMode !== activityWeekMode) {
      await window.tids.setSetting("activity.weekMode", weekMode);
      activityWeekMode = weekMode;
      activityPeriodStart = null; // the periods change, pick again on next open
    }
    const yearEnd = document.getElementById("settingActivityYearEnd")?.checked ?? true;
    if (yearEnd !== activityYearEndPeriod) {
      await window.tids.setSetting("activity.yearEndPeriod", yearEnd);
      activityYearEndPeriod = yearEnd;
      activityPeriodStart = null;
    }
    await saveAppearance(
      document.getElementById("settingTheme")?.value,
      document.getElementById("settingGlass")?.value
    );
    showWeeklyColumn = newShowWeekly;
    showOverflow = newShowOverflow;
    compactTable = newCompact;
    document.body.classList.toggle("compactTable", compactTable);

    await applyTimePickerMode(mode);
    closeSettings();
    syncFilterPanel();
    await renderMonth();
  } catch (err) {
    console.error("Failed to save settings:", err);
    showErrorPopup("Kunde inte spara inställningar. Se konsolen för detaljer.");
  }
});

btnMonthLabel?.addEventListener("click", openMonthPicker);
btnCloseMonthPicker?.addEventListener("click", closeMonthPicker);

// Click outside closes
monthPickerBackdrop?.addEventListener("click", (e) => {
  if (e.target === monthPickerBackdrop) closeMonthPicker();
});

// Year stepper in picker
btnYearPrev?.addEventListener("click", () => {
  pickerYear -= 1;
  buildMonthPickerUI();
});
btnYearNext?.addEventListener("click", () => {
  pickerYear += 1;
  buildMonthPickerUI();
});

// A "both" day is split between office and remote, so it counts as half of each.
function countWorkplaceDays(daySummaries) {
  let office = 0,
    remote = 0,
    both = 0;
  for (const s of Object.values(daySummaries)) {
    if ((s.workedMinutes || 0) <= 0 && (s.overtimeMinutes || 0) <= 0) continue;
    if (s.workplace === "both") {
      office += 0.5;
      remote += 0.5;
      both++;
    } else if (s.workplace === "remote") {
      remote++;
    } else {
      office++;
    }
  }
  return { office, remote, both };
}

// Day counts can be halves, shown as "9,5" rather than "9.5"
function fmtDays(n) {
  return Number.isInteger(n) ? String(n) : String(n).replace(".", ",");
}

function buildSummaryBoxes(daySummaries, totals, cumulativeData = null) {
  // ---- Aggregate per-day data ----
  let vacationDays = 0,
    flexleaveDays = 0;
  let sickFullDays = 0,
    sickPartialMin = 0;
  let vabFullDays = 0,
    vabPartialMin = 0;
  let parentalFullDays = 0,
    parentalPartialMin = 0;
  for (const s of Object.values(daySummaries)) {
    if (s.leaveDay === "vacation") vacationDays++;
    if (s.leaveDay === "flexleave") flexleaveDays++;

    if (s.isFullDaySick) sickFullDays++;
    else if ((s.sickMinutes || 0) > 0) sickPartialMin += s.sickMinutes;

    if (s.isFullDayVab) vabFullDays++;
    else if ((s.vabMinutes || 0) > 0) vabPartialMin += s.vabMinutes;

    if (s.isFullDayParental) parentalFullDays++;
    else if ((s.parentalMinutes || 0) > 0) parentalPartialMin += s.parentalMinutes;
  }

  const {
    office: officeDays,
    remote: remoteDays,
    both: bothDays,
  } = countWorkplaceDays(daySummaries);

  function fmtAbsence(fullDays, partialMin) {
    const parts = [];
    if (fullDays > 0) parts.push(`${fullDays} d`);
    if (partialMin > 0) {
      parts.push(fmtHoursMinutes(partialMin));
    }
    return parts.length > 0 ? parts.join(" + ") : null;
  }

  // ---- BOX 1: Arbetstid ----
  const flex = totals.flexMinutes || 0;
  const ot = totals.overtimeMinutes || 0;
  const flexSign = flex >= 0 ? "+" : "";

  let flexTotalCell = `<span class="summaryColTotal summaryColTotalEmpty">–</span>`;
  let otTotalCell = `<span class="summaryColTotal summaryColTotalEmpty">–</span>`;
  let colHeaders = "";

  if (cumulativeData !== null) {
    const totalFlex = (cumulativeData.cumulativeFlexMinutes ?? 0) + flex;
    const totalFlexSign = totalFlex >= 0 ? "+" : "";
    flexTotalCell = `<span class="summaryColTotal">${totalFlexSign}${fmtSigned(totalFlex)}</span>`;

    const totalOt = (cumulativeData.ytdOvertimeMinutes ?? 0) + ot;
    otTotalCell = `<span class="summaryColTotal">${fmtNoSign(totalOt)}</span>`;

    colHeaders = `<span class="summaryBoxColHeaders"><span>Månad</span><span>Totalt</span></span>`;
  }

  summaryBox1.innerHTML = `
    <div class="summaryBoxTitle">
      <span class="summaryBoxTitleText">Arbetstid</span>
      ${colHeaders}
    </div>
    <div class="summaryBoxHero">${fmtNoSign(totals.workedMinutes || 0)}</div>
    <div class="summaryBoxHeroLabel">Arbetad tid denna månad, inkl. övertid</div>
    <div class="summaryTableRows">
      <div class="summaryTableRow">
        <span class="summaryColLabel">Flex</span>
        <span class="summaryColMonth">${flexSign}${fmtSigned(flex)}</span>
        ${flexTotalCell}
      </div>
      <div class="summaryTableRow">
        <span class="summaryColLabel">Övertid</span>
        <span class="summaryColMonth">${fmtNoSign(ot)}</span>
        ${otTotalCell}
      </div>
    </div>`;

  // ---- BOX 2: Absence & leave ----
  function absCell(swatchClass, label, fullDays, partialMin) {
    const val = fmtAbsence(fullDays, partialMin);
    const muted = val ? "" : "absCell--muted";
    return `
      <div class="absCell ${muted}">
        <span class="swatch ${swatchClass}"></span>
        <span class="absCellLabel">${label}</span>
        <span class="absCellValue">${val ?? "0"}</span>
      </div>`;
  }
  summaryBox2.innerHTML = `
    <div class="summaryBoxTitle">Frånvaro &amp; ledighet</div>
    <div class="summaryAbsGrid">
      ${absCell("swVacation", "Semester", vacationDays, 0)}
      ${absCell("swFlexLeave", "Flexledig", flexleaveDays, 0)}
      ${absCell("swSick", "Sjukdom", sickFullDays, sickPartialMin)}
      ${absCell("swVab", "VAB", vabFullDays, vabPartialMin)}
      ${absCell("swParental", "Föräldraledig", parentalFullDays, parentalPartialMin)}
    </div>`;

  // ---- BOX 3: Kontor vs distans ----
  const totalDays = officeDays + remoteDays;
  let barContent;
  if (totalDays === 0) {
    barContent = `<div class="summaryNoData">Ingen registrerad arbetstid</div>`;
  } else {
    const offPct = Math.round((officeDays / totalDays) * 100);
    const remPct = 100 - offPct;
    barContent = `
      <div class="summaryBarLabels">
        <span>Kontor <strong>${fmtDays(officeDays)}</strong> d</span>
        <span>Distans <strong>${fmtDays(remoteDays)}</strong> d</span>
      </div>
      <div class="summaryBar">
        <div class="summaryBarOffice" style="flex:${offPct}"><span class="barLabel">${offPct} %</span></div>
        <div class="summaryBarRemote" style="flex:${remPct}"><span class="barLabel">${remPct} %</span></div>
      </div>
      ${bothDays > 0 ? `<div class="summaryBarNote">varav ${bothDays} delad${bothDays === 1 ? "" : "e"} dag${bothDays === 1 ? "" : "ar"}</div>` : ""}`;
  }
  summaryBox3.innerHTML = `
    <div class="summaryBoxTitle">Arbetsplats</div>
    <div class="summaryBarWrap">${barContent}</div>`;
}

// ===== Table summary panel ====================================================

function renderTableSummaryPanel(daySummaries, totals, cumulativeData) {
  const content = document.getElementById("tableSummaryContent");
  if (!content) return;

  // Aggregate per-day data (same logic as buildSummaryBoxes)
  let vacationDays = 0,
    flexleaveDays = 0;
  let sickFullDays = 0,
    sickPartialMin = 0;
  let vabFullDays = 0,
    vabPartialMin = 0;
  let parentalFullDays = 0,
    parentalPartialMin = 0;
  for (const s of Object.values(daySummaries)) {
    if (s.leaveDay === "vacation") vacationDays++;
    if (s.leaveDay === "flexleave") flexleaveDays++;
    if (s.isFullDaySick) sickFullDays++;
    else if ((s.sickMinutes || 0) > 0) sickPartialMin += s.sickMinutes;
    if (s.isFullDayVab) vabFullDays++;
    else if ((s.vabMinutes || 0) > 0) vabPartialMin += s.vabMinutes;
    if (s.isFullDayParental) parentalFullDays++;
    else if ((s.parentalMinutes || 0) > 0) parentalPartialMin += s.parentalMinutes;
  }

  const {
    office: officeDays,
    remote: remoteDays,
    both: bothDays,
  } = countWorkplaceDays(daySummaries);

  function fmtAbsence(fullDays, partialMin) {
    const parts = [];
    if (fullDays > 0) parts.push(`${fullDays} d`);
    if (partialMin > 0) {
      parts.push(fmtHoursMinutes(partialMin));
    }
    return parts.length > 0 ? parts.join(" + ") : "0";
  }

  const flex = totals.flexMinutes || 0;
  const ot = totals.overtimeMinutes || 0;
  const flexSign = flex >= 0 ? "+" : "";

  // Section 1: Month totals
  let html = `
    <div class="tblSummaryCard">
      <div class="tblSummaryCardTitle">Summa månad</div>
      <div class="tblSummaryRow">
        <span class="tblSumLabel">Ordinarie</span>
        <span class="tblSumVal">${fmtNoSign(ordinaryMinutes(totals))}</span>
      </div>
      <div class="tblSummaryRow">
        <span class="tblSumLabel">Flex</span>
        <span class="tblSumVal ${flex >= 0 ? "tblSumPos" : "tblSumNeg"}">${flexSign}${fmtSigned(flex)}</span>
      </div>
      <div class="tblSummaryRow">
        <span class="tblSumLabel">Övertid</span>
        <span class="tblSumVal">${fmtNoSign(ot)}</span>
      </div>
    </div>`;

  // Section 2: Cumulative totals (if available)
  if (cumulativeData !== null) {
    const totalFlex = (cumulativeData.cumulativeFlexMinutes ?? 0) + flex;
    const totalFlexSign = totalFlex >= 0 ? "+" : "";
    const totalOt = (cumulativeData.ytdOvertimeMinutes ?? 0) + ot;
    html += `
    <div class="tblSummaryCard">
      <div class="tblSummaryCardTitle">Summa totalt</div>
      <div class="tblSummaryRow">
        <span class="tblSumLabel">Flex</span>
        <span class="tblSumVal ${totalFlex >= 0 ? "tblSumPos" : "tblSumNeg"}">${totalFlexSign}${fmtSigned(totalFlex)}</span>
      </div>
      <div class="tblSummaryRow">
        <span class="tblSumLabel">Övertid</span>
        <span class="tblSumVal">${fmtNoSign(totalOt)}</span>
      </div>
    </div>`;
  }

  // Section 3: Workplace
  const totalDays = officeDays + remoteDays;
  let workplaceContent;
  if (totalDays === 0) {
    workplaceContent = `<div class="summaryNoData">Ingen registrerad arbetstid</div>`;
  } else {
    const offPct = Math.round((officeDays / totalDays) * 100);
    const remPct = 100 - offPct;
    workplaceContent = `
      <div class="summaryBarLabels">
        <span>Kontor <strong>${fmtDays(officeDays)}</strong> d</span>
        <span>Distans <strong>${fmtDays(remoteDays)}</strong> d</span>
      </div>
      <div class="summaryBar">
        <div class="summaryBarOffice" style="flex:${offPct}"><span class="barLabel">${offPct} %</span></div>
        <div class="summaryBarRemote" style="flex:${remPct}"><span class="barLabel">${remPct} %</span></div>
      </div>
      ${bothDays > 0 ? `<div class="summaryBarNote">varav ${bothDays} delad${bothDays === 1 ? "" : "e"} dag${bothDays === 1 ? "" : "ar"}</div>` : ""}`;
  }
  html += `
    <div class="tblSummaryCard">
      <div class="tblSummaryCardTitle">Arbetsplats</div>
      <div class="summaryBarWrap">${workplaceContent}</div>
    </div>`;

  // Section 4: Absence
  function absRow(swatchClass, label, fullDays, partialMin) {
    const val = fmtAbsence(fullDays, partialMin);
    const muted = fullDays === 0 && partialMin === 0 ? "absCell--muted" : "";
    return `
      <div class="absCell ${muted}">
        <span class="swatch ${swatchClass}"></span>
        <span class="absCellLabel">${label}</span>
        <span class="absCellValue">${val}</span>
      </div>`;
  }
  html += `
    <div class="tblSummaryCard">
      <div class="tblSummaryCardTitle">Frånvaro</div>
      <div class="summaryAbsGrid">
        ${absRow("swVacation", "Semester", vacationDays, 0)}
        ${absRow("swFlexLeave", "Flexledig", flexleaveDays, 0)}
        ${absRow("swSick", "Sjukdom", sickFullDays, sickPartialMin)}
        ${absRow("swVab", "VAB", vabFullDays, vabPartialMin)}
        ${absRow("swParental", "Föräldraledig", parentalFullDays, parentalPartialMin)}
      </div>
    </div>`;

  content.innerHTML = html;
}

// ===== Table view =============================================================

const TABLE_STATUS_LABELS = {
  vacation: "Semester",
  parental: "Föräldraledig",
  sick: "Sjukdom",
  vab: "VAB",
  flexleave: "Flexledig",
};

const FULL_WEEKDAYS = ["Söndag", "Måndag", "Tisdag", "Onsdag", "Torsdag", "Fredag", "Lördag"];

function renderTableView(daySummaries, daysInMonth, year, month) {
  const container = document.getElementById("tableViewContainer");
  if (!container) return;

  const todayIso = isoLocalToday();
  const yyyy = String(year).padStart(4, "0");
  const mm = String(month).padStart(2, "0");

  function fmtMins(mins) {
    if (!mins) return "";
    return fmtNoSign(mins);
  }

  function flexCell(mins) {
    if (mins === 0 || mins == null) return '<td class="tblFlex tblNum"></td>';
    const cls = mins > 0 ? "tblFlexPos" : "tblFlexNeg";
    return `<td class="tblFlex tblNum ${cls}">${fmtSigned(mins)}</td>`;
  }

  let rows = "";

  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${yyyy}-${mm}-${String(d).padStart(2, "0")}`;
    const s = daySummaries[iso];
    const sSafe = s || {};

    const date = new Date(iso + "T00:00:00");
    const dow = date.getDay(); // 0=Sun, 6=Sat
    const isWeekend = dow === 0 || dow === 6;
    const isToday = iso === todayIso;

    // Row CSS classes
    const rowClasses = [
      "tblRow",
      isWeekend ? "tblWeekend" : "",
      sSafe.holidayName && sSafe.dayType === "holiday" && !isWeekend ? "tblHoliday" : "",
      sSafe.holidayName && sSafe.dayType === "halfday" ? "tblHalfday" : "",
      isToday ? "tblToday" : "",
      sSafe.status === "vacation" ? "tblVacation" : "",
      sSafe.status === "sick" ? "tblSick" : "",
      sSafe.status === "vab" ? "tblVab" : "",
      sSafe.status === "parental" ? "tblParental" : "",
      sSafe.status === "flexleave" ? "tblFlexLeave" : "",
    ]
      .filter(Boolean)
      .join(" ");

    // Type label. Absence rows are already coloured, so they get plain text;
    // workdays get a muted badge.
    let typeLabel = "";
    let typeCls = "";
    const isAbsenceRow =
      sSafe.status === "vacation" ||
      sSafe.status === "sick" ||
      sSafe.status === "vab" ||
      sSafe.status === "parental" ||
      sSafe.status === "flexleave";

    if (sSafe.holidayName) {
      // Holiday: no text in the Typ column, the date ring and tooltip show it
    } else if (isAbsenceRow) {
      typeLabel = TABLE_STATUS_LABELS[sSafe.status] || sSafe.status;
      const isFullDay =
        sSafe.isFullDaySick ||
        sSafe.isFullDayVab ||
        sSafe.isFullDayParental ||
        sSafe.status === "vacation" ||
        sSafe.status === "flexleave";
      if (!isFullDay) typeLabel += " (del)";
    } else if (!isWeekend) {
      const hasWork = (sSafe.workedMinutes || 0) > 0;
      const hasOt = (sSafe.overtimeMinutes || 0) > 0;
      if (hasOt) {
        typeLabel = "Övertid";
        typeCls = "tblTypeWorkday";
      } else if (hasWork) {
        typeLabel = "Normaltid";
        typeCls = "tblTypeWorkday";
      }
    }

    // Workplace, only shown when time has been registered
    const fullAbsence =
      sSafe.isFullDaySick ||
      sSafe.isFullDayVab ||
      sSafe.isFullDayParental ||
      sSafe.status === "vacation" ||
      sSafe.status === "flexleave";
    const hasAnyWork = (sSafe.workedMinutes || 0) > 0 || (sSafe.overtimeMinutes || 0) > 0;
    let wpLabel = "";
    if (hasAnyWork && !fullAbsence) {
      if (sSafe.workplace === "both") {
        wpLabel = '<span class="tblWpBadge tblWpBoth">Delad</span>';
      } else if (sSafe.workplace === "remote") {
        wpLabel = '<span class="tblWpBadge tblWpRemote">Distans</span>';
      } else {
        wpLabel = '<span class="tblWpBadge tblWpOffice">Kontor</span>';
      }
    }

    // Note indicator, data-note feeds the tooltip
    const noteText = sSafe.notePreview ? sSafe.notePreview.trim() : "";
    const noteCell = sSafe.hasNote
      ? `<td class="tblNote tblNoteHas" data-note="${escapeHtml(noteText)}"><span class="tblNoteBadge">
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
        </span></td>`
      : '<td class="tblNote"></td>';

    // Open pass indicator on time-out
    const timeOut = sSafe.lastEndTime
      ? sSafe.lastEndTime
      : sSafe.hasOpenPass
        ? '<span class="tblOpenPass">pågår</span>'
        : "";

    // Lunch
    const lunchMins = sSafe.lunchMinutes || 0;
    const lunchCell = lunchMins > 0 ? fmtNoSign(lunchMins) : "";

    // Type cell: badge only for workday/holiday; plain text for colored absence rows
    let typeHtml = isAbsenceRow
      ? `<span class="tblTypeAbsence">${escapeHtml(typeLabel)}</span>`
      : typeLabel
        ? `<span class="tblTypeBadge ${typeCls}">${escapeHtml(typeLabel)}</span>`
        : "";

    // Part-day absence gets small chips like the calendar; the exact times are in the day dialog
    if (!isAbsenceRow) {
      const partChips = [
        sSafe.vabMinutes > 0 && '<span class="tblAbsChip dayVab">VAB</span>',
        sSafe.sickMinutes > 0 && '<span class="tblAbsChip daySick">Sjuk</span>',
        sSafe.parentalMinutes > 0 &&
          '<span class="tblAbsChip dayParental" title="Föräldraledig">Föräldr.</span>',
      ].filter(Boolean);
      if (partChips.length) typeHtml += `<span class="tblAbsChips">${partChips.join("")}</span>`;
    }

    const holidayTooltip = sSafe.holidayName
      ? sSafe.dayType === "halfday"
        ? `${sSafe.holidayName} (halvdag)`
        : sSafe.holidayName
      : null;
    const dateHolidayAttr = holidayTooltip
      ? ` tblDateHoliday" data-holiday="${escapeHtml(holidayTooltip)}`
      : "";
    const dateNumCls = sSafe.holidayName ? " tblDateNumHoliday" : "";
    const totalTip = dayTotalTooltip(sSafe);
    const totalAttr = totalTip ? ` tblTotalTip" data-total="${escapeHtml(totalTip)}"` : '"';
    rows += `<tr class="${rowClasses}" data-date="${iso}">
      <td class="tblDate${dateHolidayAttr}"><span class="tblDateNum${dateNumCls}">${d}</span></td>
      <td class="tblDay">${FULL_WEEKDAYS[dow]}</td>
      <td class="tblTimeIn tblTime">${sSafe.firstStartTime || ""}</td>
      <td class="tblTimeOut tblTime">${timeOut}</td>
      <td class="tblLunch tblNum">${lunchCell}</td>
      <td class="tblType">${typeHtml}</td>
      <td class="tblWorkplace">${wpLabel}</td>
      ${noteCell}
      ${flexCell(sSafe.flexMinutes ?? 0)}
      <td class="tblOvertime tblNum${totalAttr}>${fmtMins(sSafe.overtimeMinutes)}</td>
      <td class="tblWork tblNum${totalAttr}>${fmtMins(ordinaryMinutes(sSafe))}</td>
    </tr>`;
  }

  const decActive = viewOptions.decimalTime;
  container.innerHTML = `
    <div class="tblCard">
      <table class="monthTable">
        <thead>
          <tr class="tblHeaderRow">
            <th class="tblDate">Dag</th>
            <th class="tblDay" style="min-width:96px">Veckodag</th>
            <th class="tblTimeIn tblTime">Tid in</th>
            <th class="tblTimeOut tblTime">Tid ut</th>
            <th class="tblLunch tblNum" style="min-width:72px">Lunch</th>
            <th class="tblType" style="min-width:200px">Typ</th>
            <th class="tblWorkplace" style="min-width:76px">Plats</th>
            <th class="tblNote" title="Anteckning">
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
            </th>
            <th class="tblFlex tblNum" style="min-width:90px">Flex</th>
            <th class="tblOvertime tblNum" style="min-width:80px">Övertid</th>
            <th class="tblWork tblNum" style="min-width:88px">
              <div class="tblWorkHeader">
                <span>Ordinarie</span>
                <button class="tblDecBtn${decActive ? " active" : ""}" type="button" title="Växla decimalformat">
                  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="12" viewBox="0 0 14 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><line x1="1" y1="3.5" x2="8" y2="3.5"/><line x1="1" y1="8" x2="6" y2="8"/><circle cx="12" cy="8" r="1.5" fill="currentColor" stroke="none"/></svg>
                </button>
              </div>
            </th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;

  // Delegated click: open edit modal for any day row (not on note cell)
  container.querySelector(".monthTable tbody")?.addEventListener("click", (e) => {
    if (e.target.closest(".tblNoteHas")) return;
    const row = e.target.closest("tr[data-date]");
    if (row) openModalForDate(row.dataset.date);
  });

  // Time format toggle
  container.querySelector(".tblDecBtn")?.addEventListener("click", () => {
    viewOptions.decimalTime = !viewOptions.decimalTime;
    saveViewOptions();
    renderMonth();
  });

  // Note tooltips using the shared noteTooltip element
  container.querySelectorAll(".tblNoteHas").forEach((cell) => {
    cell.addEventListener("mouseenter", () => showNoteTooltip(cell, cell.dataset.note || ""));
    cell.addEventListener("mouseleave", hideNoteTooltip);
  });

  // Day total on the ordinary and overtime cells of days with overtime
  container.querySelectorAll(".tblTotalTip").forEach((cell) => {
    cell.addEventListener("mouseenter", () => showNoteTooltip(cell, cell.dataset.total || ""));
    cell.addEventListener("mouseleave", hideNoteTooltip);
  });

  // Holiday name tooltips on the date cell
  container.querySelectorAll(".tblDateHoliday").forEach((cell) => {
    cell.addEventListener("mouseenter", () => showNoteTooltip(cell, cell.dataset.holiday || ""));
    cell.addEventListener("mouseleave", hideNoteTooltip);
  });
}

// Chip with a full and a short label; CSS container queries pick one by the
// width of the day cell
function fillChipLabels(chip, { label, short }) {
  chip.title = label;
  const full = document.createElement("span");
  full.className = "chipFull";
  full.textContent = label;
  const abbr = document.createElement("span");
  abbr.className = "chipShort";
  abbr.textContent = short;
  chip.append(full, abbr);
}

async function renderMonth() {
  const { year, month } = getSelectedYearMonth();
  const daysInMonth = getDaysInMonth(year, month);
  const todayIso = isoLocalToday();

  let monthData, cumulativeFlexResult;
  try {
    [monthData, cumulativeFlexResult] = await Promise.all([
      window.tids.getMonthSummaries(year, month),
      window.tids.getCumulativeFlex(year, month).catch(() => null),
    ]);
  } catch (err) {
    console.error("getMonthSummaries failed:", err);
    return;
  }

  const daySummaries = monthData.days || {};
  currentMonthSettings = monthData.settings || null;
  currentDaySummaries = daySummaries;

  // Everything that changes days or holidays ends up here
  refreshFreeDayLeaveNotice();

  // Month totals at top
  buildSummaryBoxes(monthData.days || {}, monthData.totals, cumulativeFlexResult ?? null);

  // Table view: render list instead of calendar grid
  if (viewOptions.tableView) {
    renderTableView(daySummaries, daysInMonth, year, month);
    renderTableSummaryPanel(daySummaries, monthData.totals, cumulativeFlexResult ?? null);
    syncTopLabel();
    return;
  }

  // Weekday header row (Week + Mon..Sun)
  calendarEl.innerHTML = "";

  calendarEl.classList.toggle("workplaceMode", viewOptions.workplaceMode);
  calendarEl.classList.toggle("flexViewMode", viewOptions.flexView);
  calendarEl.classList.toggle("noWeeklyCol", !showWeeklyColumn);

  const weekHeader = document.createElement("div");
  weekHeader.className = "weekHeaderCell";
  weekHeader.textContent = "V";
  calendarEl.appendChild(weekHeader);

  for (const name of weekdayNamesSv) {
    const h = document.createElement("div");
    h.className = "weekHeaderCell";
    h.textContent = name;
    calendarEl.appendChild(h);
  }

  if (showWeeklyColumn) {
    const weeklyHeader = document.createElement("div");
    weeklyHeader.className = "weekHeaderCell weeklyHeaderCell";
    weeklyHeader.textContent = "Per vecka";
    calendarEl.appendChild(weeklyHeader);
  }

  const offset = getWeekdayIndexMondayFirst(year, month, 1);
  const trailingCount = (offset + daysInMonth) % 7 === 0 ? 0 : 7 - ((offset + daysInMonth) % 7);

  // Adjacent months
  const [py, pm] = getPrevYearMonth(year, month);
  const [ny, nm] = getNextYearMonth(year, month);

  // Build cells: overflow-prev + current month + overflow-next (no nulls)
  const cells = [];
  const overflowSet = new Set();

  if (offset > 0) {
    const daysInPrev = getDaysInMonth(py, pm);
    for (let i = offset - 1; i >= 0; i--) {
      const iso = toIsoDate(py, pm, daysInPrev - i);
      cells.push(iso);
      overflowSet.add(iso);
    }
  }
  for (let d = 1; d <= daysInMonth; d++) cells.push(toIsoDate(year, month, d));
  for (let d = 1; d <= trailingCount; d++) {
    const iso = toIsoDate(ny, nm, d);
    cells.push(iso);
    overflowSet.add(iso);
  }

  // Fetch data for overflow days (parallel, silent on error)
  let adjSummaries = {};
  const fetchAdj = [];
  if (offset > 0) fetchAdj.push(window.tids.getMonthSummaries(py, pm));
  if (trailingCount > 0) fetchAdj.push(window.tids.getMonthSummaries(ny, nm));
  if (fetchAdj.length) {
    const results = await Promise.allSettled(fetchAdj);
    for (const r of results) {
      if (r.status === "fulfilled") Object.assign(adjSummaries, r.value.days || {});
    }
  }

  for (let rowStart = 0; rowStart < cells.length; rowStart += 7) {
    const row = cells.slice(rowStart, rowStart + 7);

    const firstIso = row[0];
    let weekNoText = "";
    if (firstIso) {
      const [yy, mm, dd] = firstIso.split("-").map(Number);
      weekNoText = String(getIsoWeekNumber(new Date(yy, mm - 1, dd)));
    }

    const weekCell = document.createElement("div");
    weekCell.className = "weekCell";
    weekCell.textContent = weekNoText;
    calendarEl.appendChild(weekCell);

    for (const iso of row) {
      const isOverflow = overflowSet.has(iso);

      if (isOverflow && !showOverflow) {
        const emptyCell = document.createElement("div");
        emptyCell.className = "dayEmpty";
        calendarEl.appendChild(emptyCell);
        continue;
      }

      const dayNr = Number(iso.slice(8, 10));
      const s = isOverflow ? adjSummaries[iso] : daySummaries[iso];

      // Always use a safe object so we never crash on undefined
      const sSafe = s || {
        workedMinutes: 0,
        overtimeMinutes: 0,
        workMinutes: 0,
        hasNote: false,
        workplace: "office",
      };

      const cell = document.createElement("div");
      cell.className = "dayCell";
      if (isOverflow) cell.classList.add("dayOverflow");

      // --- Status classes (priority order), also used for chip colours ---
      const status = sSafe.status || "workday";

      // Full-day types
      if (status === "vacation") {
        cell.classList.add("dayVacation");
      } else if (status === "parental") {
        cell.classList.add("dayParental");
      } else if (status === "flexleave") {
        cell.classList.add("dayFlexLeave");
      }

      // Time-based absence that covers the whole day
      else if (status === "sick") {
        cell.classList.add("daySick");
      } else if (status === "vab") {
        cell.classList.add("dayVab");
      }
      // Holidays (weekday holidays too, not only weekends)
      else if (sSafe.dayType === "holiday") {
        cell.classList.add("dayHoliday");
      }

      // Halfday exception: a workday with half the expected time
      if (sSafe.dayType === "halfday" && sSafe.holidayName) {
        cell.classList.add("dayHalfholiday");
      }

      if (typeof isWeekendIso === "function" && isWeekendIso(iso)) {
        cell.classList.add("dayWeekend");
      }

      // Highlight if any worked/overtime entered
      const hasAnyWork =
        sSafe.workedMinutes > 0 || sSafe.overtimeMinutes > 0 || sSafe.workMinutes > 0;

      if (hasAnyWork) cell.classList.add("dayHasData");
      if (iso === todayIso) cell.classList.add("dayToday");

      if (hasAnyWork) {
        cell.dataset.workplace = sSafe.workplace || "office";
      }

      const top = document.createElement("div");
      top.className = "dayTop";

      const left = document.createElement("div");
      left.className = "dayNumber";
      left.textContent = String(dayNr);
      if (sSafe.holidayName) {
        left.classList.add("dayNumberHoliday");
        const tooltipText =
          sSafe.dayType === "halfday" ? `${sSafe.holidayName} (halvdag)` : sSafe.holidayName;
        left.addEventListener("mouseenter", () => showNoteTooltip(left, tooltipText));
        left.addEventListener("mouseleave", hideNoteTooltip);
      }

      // Right side: icons + plus button
      const rightWrap = document.createElement("div");
      rightWrap.style.display = "flex";
      rightWrap.style.gap = "6px";
      rightWrap.style.alignItems = "center";

      // Workplace badge, hidden by default and shown in workplaceMode via CSS
      const WP_BADGES = {
        office: { cls: "calWpOffice", label: "Kontor" },
        remote: { cls: "calWpRemote", label: "Distans" },
        both: { cls: "calWpBoth", label: "Delad" },
      };
      if (hasAnyWork && WP_BADGES[sSafe.workplace]) {
        const wp = WP_BADGES[sSafe.workplace];
        const wpBadge = document.createElement("span");
        wpBadge.className = `calWpBadge ${wp.cls}`;
        wpBadge.textContent = wp.label;
        rightWrap.appendChild(wpBadge);
      }

      const icons = document.createElement("div");
      icons.className = "dayIcons";

      // NOTE icon
      if (sSafe.hasNote) {
        const ic = document.createElement("span");
        ic.className = "dayIcon note dayIconChip";
        ic.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-label="Anteckning"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>`;
        const noteText =
          sSafe.notePreview && sSafe.notePreview.trim() ? sSafe.notePreview : "Anteckning";
        ic.addEventListener("mouseenter", () => showNoteTooltip(ic, noteText));
        ic.addEventListener("mouseleave", hideNoteTooltip);
        icons.appendChild(ic);
      }

      // Workplace icon: house for remote, half-filled house for a split day.
      // Office is the baseline and stays iconless.
      const HOUSE_OUTLINE = `<path d="M3 9.5L12 3l9 6.5V20a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9.5z"/><path d="M9 21V12h6v9"/>`;
      if (sSafe.workplace === "remote" || sSafe.workplace === "both") {
        const isSplit = sSafe.workplace === "both";
        // Filled left half signals "part of the day", same language as the
        // half-circle used for partial sick/vab/parental
        const splitFill = isSplit
          ? `<path d="M12 3 3 9.5V20a1 1 0 0 0 1 1h8V3z" fill="currentColor" stroke="none" opacity="0.55"/>`
          : "";
        const label = isSplit ? "Kontor + distans" : "Distans";
        const ic = document.createElement("span");
        ic.className = `dayIcon ${isSplit ? "bothPlaces" : "remote"} dayIconChip`;
        ic.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-label="${label}">${splitFill}${HOUSE_OUTLINE}</svg>`;
        const tip = isSplit ? "Halva dagen på kontoret, halva på distans" : "Distansarbete";
        ic.addEventListener("mouseenter", () => showNoteTooltip(ic, tip));
        ic.addEventListener("mouseleave", hideNoteTooltip);
        icons.appendChild(ic);
      }

      const fullSick = !!sSafe.isFullDaySick;
      const fullVab = !!sSafe.isFullDayVab;
      const partialSick = (sSafe.sickMinutes || 0) > 0 && !fullSick;
      const partialVab = (sSafe.vabMinutes || 0) > 0 && !fullVab;
      const partialParental = (sSafe.parentalMinutes || 0) > 0 && !sSafe.isFullDayParental;

      // Add banner class for partial-day absence types (full-day already set above via status)
      if (partialSick) cell.classList.add("daySick");
      if (partialVab) cell.classList.add("dayVab");
      if (partialParental) cell.classList.add("dayParental");

      // Shared half-circle SVG for "partial day" indicator
      const HALF_CIRCLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 12 12" fill="currentColor"><path d="M6 1a5 5 0 0 1 0 10V1z"/><circle cx="6" cy="6" r="5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`;

      // Partial-day indicator, one icon for sick, VAB and parental leave
      if (partialSick || partialVab || partialParental) {
        const label =
          [partialSick && "Sjukdom", partialVab && "VAB", partialParental && "Föräldraledig"]
            .filter(Boolean)
            .join(" + ") + " (del av dag)";
        const ic = document.createElement("span");
        ic.className = "dayIcon partialDay dayIconChip";
        ic.innerHTML = HALF_CIRCLE_SVG;
        ic.addEventListener("mouseenter", () => showNoteTooltip(ic, label));
        ic.addEventListener("mouseleave", hideNoteTooltip);
        icons.appendChild(ic);
      }

      // ONGOING icon (open pass)
      if (sSafe.hasOpenPass) {
        const ic = document.createElement("span");
        ic.className = "dayIcon ongoing dayIconChip";
        ic.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-label="Pågår"><path d="M12 2a10 10 0 0 1 7.38 16.75"/><path d="M12 6v6l4 2"/><path d="M2.5 8.875a10 10 0 0 0-.5 3"/><path d="M2.83 16a10 10 0 0 0 2.43 3.4"/><path d="M4.636 5.235a10 10 0 0 1 .891-.857"/><path d="M8.644 21.42a10 10 0 0 0 7.631-.38"/></svg>`;
        ic.addEventListener("mouseenter", () => showNoteTooltip(ic, "Påbörjad registrering"));
        ic.addEventListener("mouseleave", hideNoteTooltip);
        icons.appendChild(ic);
      }

      rightWrap.appendChild(icons);

      top.appendChild(left);

      // Absence chips. A full-day absence gets one large chip centred in the
      // cell (like the flex view); part-day absence gets a chip per type right
      // of the day number, next to the half-circle icon.
      const STATUS_CHIP = {
        vacation: { label: "Semester", short: "Sem.", cls: "dayVacation" },
        parental: { label: "Föräldraledig", short: "Föräldr.", cls: "dayParental" },
        flexleave: { label: "Flexledig", short: "Flex", cls: "dayFlexLeave" },
        sick: { label: "Sjukdom", short: "Sjuk", cls: "daySick" },
        vab: { label: "VAB", short: "VAB", cls: "dayVab" },
      };
      const partialTypes = [
        partialVab && "vab",
        partialSick && "sick",
        partialParental && "parental",
      ].filter(Boolean);
      if (partialTypes.length) {
        const chips = document.createElement("span");
        chips.className = "dayStatusChips";
        for (const t of partialTypes) {
          const chip = document.createElement("span");
          chip.className = `dayStatusChip ${STATUS_CHIP[t].cls}`;
          fillChipLabels(chip, STATUS_CHIP[t]);
          chips.appendChild(chip);
        }
        top.appendChild(chips);
      }
      let absenceCenter = null;
      if (STATUS_CHIP[status]) {
        const center = document.createElement("div");
        center.className = "dayAbsenceCenter";
        const chip = document.createElement("span");
        chip.className = `dayAbsenceChip ${STATUS_CHIP[status].cls}`;
        // The centred chip has room for every label but Föräldraledig
        const { label, short } = STATUS_CHIP[status];
        fillChipLabels(chip, { label, short: status === "parental" ? short : label });
        center.appendChild(chip);
        cell.classList.add("dayFullAbsence");
        absenceCenter = center;
      }

      top.appendChild(rightWrap);

      cell.appendChild(top);
      if (absenceCenter) cell.appendChild(absenceCenter);

      const badge = document.createElement("div");
      badge.className = "dayBadge";

      const worked = ordinaryMinutes(sSafe);
      const flex = Number(sSafe.flexMinutes || 0);
      const ot = Number(sSafe.overtimeMinutes || 0);

      if (viewOptions.flexView) {
        // Flex view: show only flex per day
        if (!sSafe.hasOpenPass && flex !== 0) {
          const flexSign = flex > 0 ? "+" : "";
          const flexClass = flex > 0 ? "flexPlus" : flex < 0 ? "flexMinus" : "";
          badge.innerHTML = `<span class="dayFlexOnly ${flexClass}">${flexSign}${fmtSigned(flex)}</span>`;
        }
      } else {
        // Inline SVG badge icons: clock (worked time) and clock-plus (overtime)
        const ICON_TIME = `<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>`;
        const ICON_OT = `<circle cx="10" cy="13" r="7"/><path d="M10 9.5V13l2.5 1.5"/><path d="M18 3v6"/><path d="M15 6h6"/>`;

        const htmlLines = [];
        // With a total on hover, the whole badge shows it instead of the icons
        const totalTip = dayTotalTooltip(sSafe);
        if (totalTip) badge.dataset.tooltip = totalTip;

        // Ordinary time, with flex. A weekday with only overtime still shows
        // its flex (00:00 and the whole day as minus). A flex leave day has
        // flex but no worked time; its chip in the middle says it all.
        const showFlex = !sSafe.hasOpenPass && flex !== 0;
        const hasWorked = (Number(sSafe.workedMinutes) || 0) > 0;
        if (worked > 0 || (showFlex && hasWorked)) {
          let line = `${iconSvgHtml(ICON_TIME, "Arbetstid", totalTip ? null : "Arbetstid utan övertid")} ${fmtNoSign(worked)}`;

          // Show flex only when there is no open pass
          if (showFlex) {
            const flexStr = `${flex > 0 ? "+" : ""}${fmtSigned(flex)}`;
            const flexClass = flex > 0 ? "flexPlus" : "flexMinus";
            line += ` (<span class="${flexClass}">${flexStr}</span>)`;
          }

          htmlLines.push(line);
        }

        // Overtime
        if (ot > 0) {
          htmlLines.push(
            `${iconSvgHtml(ICON_OT, "Övertid", totalTip ? null : "Övertid")} ${fmtNoSign(ot)}`
          );
        }

        badge.innerHTML = htmlLines.join("<br>");
      }

      [badge, ...badge.querySelectorAll("[data-tooltip]")].forEach((el) => {
        if (!el.dataset.tooltip) return;
        el.addEventListener("mouseenter", () => showNoteTooltip(el, el.dataset.tooltip));
        el.addEventListener("mouseleave", hideNoteTooltip);
      });

      cell.appendChild(badge);

      // Both the flex figure and a full-day absence chip are centred over the
      // whole cell. On a flex leave day both exist, so the figure keeps the
      // centre and the chip moves up next to the day number, like part-day chips.
      if (viewOptions.flexView && absenceCenter && badge.firstChild) {
        absenceCenter.remove();
        const chips = document.createElement("span");
        chips.className = "dayStatusChips";
        const chip = document.createElement("span");
        chip.className = `dayStatusChip ${STATUS_CHIP[status].cls}`;
        fillChipLabels(chip, STATUS_CHIP[status]);
        chips.appendChild(chip);
        top.insertBefore(chips, rightWrap);
      }

      if (!isOverflow) {
        cell.addEventListener("click", () => openModalForDate(iso));
      }
      calendarEl.appendChild(cell);
    }

    // Weekly stat cell (8th column)
    if (showWeeklyColumn) {
      let weekWorked = 0;
      let weekFlex = 0;
      let weekOvertime = 0;
      for (const iso of row) {
        const s = overflowSet.has(iso) ? adjSummaries[iso] : daySummaries[iso];
        if (s) {
          weekWorked += ordinaryMinutes(s);
          weekFlex += s.flexMinutes || 0;
          weekOvertime += s.overtimeMinutes || 0;
        }
      }

      const wCell = document.createElement("div");
      wCell.className = "weeklyStatCell";

      // A week with only flex leave still has flex to show
      if (weekWorked > 0 || weekOvertime > 0 || weekFlex !== 0) {
        const workedEl = document.createElement("div");
        workedEl.className = "weeklyStatWorked";
        workedEl.textContent = fmtNoSign(weekWorked);
        wCell.appendChild(workedEl);

        if (weekFlex !== 0) {
          const flexEl = document.createElement("div");
          flexEl.className = "weeklyStatFlex " + (weekFlex > 0 ? "flexPlus" : "flexMinus");
          flexEl.textContent = (weekFlex > 0 ? "+" : "") + fmtSigned(weekFlex) + " flex";
          wCell.appendChild(flexEl);
        }

        if (weekOvertime > 0) {
          const otEl = document.createElement("div");
          otEl.className = "weeklyStatOvertime";
          otEl.textContent = "+" + fmtNoSign(weekOvertime) + " övertid";
          wCell.appendChild(otEl);
        }
      }

      calendarEl.appendChild(wCell);
    }
  }

  // Week range badge in the calendar card head (e.g. "v.27–31")
  const weekNos = [...calendarEl.querySelectorAll(".weekCell")]
    .map((c) => c.textContent.trim())
    .filter(Boolean);
  const rangeEl = document.getElementById("calWeekRange");
  if (rangeEl) {
    rangeEl.textContent = weekNos.length ? `v.${weekNos[0]}–${weekNos[weekNos.length - 1]}` : "";
  }

  syncTopLabel();
}

async function populateYearMonthSelectors() {
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  const yearsFromDb = await window.tids.listYearsWithData();
  const yearSet = new Set(yearsFromDb);

  // Always show current year, previous year, next year
  yearSet.add(currentYear);
  yearSet.add(currentYear - 1);
  yearSet.add(currentYear + 1);

  const years = [...yearSet].sort((a, b) => a - b);

  yearSelect.innerHTML = "";
  for (const y of years) {
    const opt = document.createElement("option");
    opt.value = String(y);
    opt.textContent = String(y);
    if (y === currentYear) opt.selected = true;
    yearSelect.appendChild(opt);
  }

  monthSelect.innerHTML = "";
  for (let m = 1; m <= 12; m++) {
    const opt = document.createElement("option");
    opt.value = String(m);
    opt.textContent = monthNamesSv[m - 1];
    if (m === currentMonth) opt.selected = true;
    monthSelect.appendChild(opt);
  }

  yearSelect.addEventListener("change", renderMonth);
  monthSelect.addEventListener("change", renderMonth);
}

// ===== Swedish holiday generation =============================================

// Company rules on top of the statutory holidays. Each rule picks a day type:
// "holiday", "halfday" or false for an ordinary working day. `def` is the
// company's value; defaults.holidayRules only stores the rules that differ.
const HOLIDAY_RULES = [
  { id: "christmasEve", label: "Julafton", def: "holiday" },
  { id: "newYearsEve", label: "Nyårsafton", def: "holiday" },
  { id: "epiphanyEve", label: "Trettondagsafton", def: "halfday" },
  { id: "maundyThursday", label: "Skärtorsdag", def: "halfday" },
  { id: "walpurgisEve", label: "Valborgsmässoafton (måndag till fredag)", def: "halfday" },
  { id: "ascensionFriday", label: "Fredag efter Kristi himmelsfärdsdag", def: "holiday" },
  {
    id: "midsummerThursday",
    label: "Torsdag före midsommarafton (när 6 juni är en helg)",
    def: "holiday",
  },
  { id: "allSaintsEve", label: "Dagen före Alla helgons dag", def: "halfday" },
  { id: "dec23", label: "23 december (när det är en fredag)", def: "halfday" },
];

let holidayRules = {};

// Stores the choice from one rule control. Returns false when the event did
// not come from a rule control.
async function applyHolidayRuleChange(target) {
  const rule = HOLIDAY_RULES.find((r) => r.id === target?.dataset?.rule);
  if (!rule) return false;
  const value = target.value === "false" ? false : target.value;
  if (value === rule.def) delete holidayRules[rule.id];
  else holidayRules[rule.id] = value;
  await window.tids.setSetting("defaults.holidayRules", holidayRules);
  return true;
}

// Reads the stored rule choices and draws the rule controls in a list
// (the settings page and the first-run wizard use the same list)
async function loadHolidayRules(listId = "holidayRuleList") {
  const listEl = document.getElementById(listId);
  if (!listEl) return;
  try {
    const stored = await window.tids.getSetting("defaults.holidayRules");
    holidayRules = stored && typeof stored === "object" ? stored : {};
  } catch {
    holidayRules = {};
  }
  const option = (value, text, current) =>
    `<option value="${value}"${value === current ? " selected" : ""}>${text}</option>`;
  listEl.innerHTML = HOLIDAY_RULES.map((r) => {
    const cur = String(dayTypeRule(holidayRules, r.id));
    return `<label class="holidayRuleItem"><span>${escapeHtml(r.label)}</span><select class="settingsSelect" data-rule="${r.id}">${
      option("holiday", "Ledig", cur) +
      option("halfday", "Halvdag", cur) +
      option("false", "Arbetsdag", cur)
    }</select></label>`;
  }).join("");
}

// Day type for a rule: "holiday", "halfday" or false (working day)
function dayTypeRule(rules, id) {
  const v = rules[id];
  if (v === "holiday" || v === "halfday" || v === false) return v;
  return HOLIDAY_RULES.find((r) => r.id === id)?.def ?? "holiday";
}

function generateSwedishHolidays(year, rules = {}) {
  const dayType = (id) => dayTypeRule(rules, id);
  function easterSunday(y) {
    const a = y % 19,
      b = Math.floor(y / 100),
      c = y % 100;
    const d = Math.floor(b / 4),
      e = b % 4,
      f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4),
      k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31);
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(y, month - 1, day);
  }

  function midsummerEve(y) {
    for (let day = 19; day <= 25; day++) {
      const d = new Date(y, 5, day);
      if (d.getDay() === 5) return d;
    }
  }

  function allSaintsDay(y) {
    for (let offset = 0; offset <= 6; offset++) {
      const d = new Date(y, 10, offset); // Nov 0..6 = Oct 31..Nov 5
      if (d.getDay() === 6) return d;
    }
  }

  function addDays(date, n) {
    const d = new Date(date);
    d.setDate(d.getDate() + n);
    return d;
  }

  function fmt(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  const items = [];
  const add = (date, name, type) => items.push({ date: fmt(date), name, type });
  // Company rule: added with the chosen day type, left out on a working day
  const addRule = (id, date, name) => {
    if (dayType(id)) add(date, name, dayType(id));
  };

  // Fixed red days
  add(new Date(year, 0, 1), "Nyårsdagen", "holiday");
  add(new Date(year, 0, 6), "Trettondedag jul", "holiday");
  add(new Date(year, 4, 1), "Första maj", "holiday");
  add(new Date(year, 5, 6), "Nationaldagen", "holiday");
  add(new Date(year, 11, 25), "Juldagen", "holiday");
  add(new Date(year, 11, 26), "Annandag jul", "holiday");

  // Fixed company days
  addRule("christmasEve", new Date(year, 11, 24), "Julafton");
  addRule("newYearsEve", new Date(year, 11, 31), "Nyårsafton");
  addRule("epiphanyEve", new Date(year, 0, 5), "Trettondagsafton");

  // Movable from Easter
  const easter = easterSunday(year);
  addRule("maundyThursday", addDays(easter, -3), "Skärtorsdag");
  add(addDays(easter, -2), "Långfredagen", "holiday");
  add(addDays(easter, -1), "Påskafton", "holiday");
  add(easter, "Påskdagen", "holiday");
  add(addDays(easter, 1), "Annandag påsk", "holiday");
  add(addDays(easter, 39), "Kristi himmelsfärdsdag", "holiday");
  addRule("ascensionFriday", addDays(easter, 40), "Fredag efter Kristi himmelsfärdsdag");

  // Midsummer
  const midEve = midsummerEve(year);
  add(midEve, "Midsommarafton", "holiday");
  add(addDays(midEve, 1), "Midsommardagen", "holiday");

  // Thursday before midsummer only if June 6 is Sat/Sun
  const natDay = new Date(year, 5, 6).getDay();
  if (natDay === 0 || natDay === 6)
    addRule("midsummerThursday", addDays(midEve, -1), "Torsdagen före midsommarafton");

  // All Saints
  const allSaints = allSaintsDay(year);
  add(allSaints, "Alla helgons dag", "holiday");
  addRule("allSaintsEve", addDays(allSaints, -1), "Dagen före Alla helgons dag");

  // Valborg: only Mon-Fri
  const valborg = new Date(year, 3, 30);
  if (valborg.getDay() >= 1 && valborg.getDay() <= 5)
    addRule("walpurgisEve", valborg, "Valborgsmässoafton");

  // 23 dec: only if Friday
  const dec23 = new Date(year, 11, 23);
  if (dec23.getDay() === 5) addRule("dec23", dec23, "23 december");

  // Deduplicate and sort by date
  const seen = new Set();
  const unique = items.filter((h) => {
    const key = h.date + "|" + h.name;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  unique.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  return unique;
}

// ===== Holiday management =====================================================

async function loadHolidays() {
  holidays = await window.tids.dayExceptions.list(holidayFilterYear);
  renderHolidayList();
}

async function renderHolidayYearOptions() {
  const currentYear = new Date().getFullYear();
  const dbYears = await window.tids.dayExceptions.listYears();
  const years = new Set(dbYears);
  years.add(currentYear);
  const sorted = [...years].sort((a, b) => a - b);

  ["holidayYearFilter", "holidayExportYear"].forEach((id) => {
    const sel = document.getElementById(id);
    if (!sel) return;
    const prevVal = id === "holidayYearFilter" ? String(holidayFilterYear) : sel.value;
    sel.innerHTML = "";
    if (id === "holidayExportYear") {
      const allOpt = document.createElement("option");
      allOpt.value = "";
      allOpt.textContent = "Alla år";
      sel.appendChild(allOpt);
    }
    for (const y of sorted) {
      const opt = document.createElement("option");
      opt.value = String(y);
      opt.textContent = String(y);
      if (String(y) === prevVal) opt.selected = true;
      sel.appendChild(opt);
    }
    if (!sel.value && id === "holidayYearFilter") sel.value = String(currentYear);
  });
}

const HOLIDAY_PAGE_SIZE = 8;

function renderHolidayList() {
  const listEl = document.getElementById("holidayList");
  if (!listEl) return;

  const search = holidaySearchText.trim().toLowerCase();
  const filtered = holidays.filter(
    (h) =>
      !search ||
      h.date.includes(search) ||
      h.name.toLowerCase().includes(search) ||
      (h.type === "holiday" ? "helgdag" : "halvdag").includes(search)
  );

  if (!filtered.length) {
    listEl.innerHTML = `<p class="holidayEmpty">Inga helgdagar för det valda året.</p>`;
    return;
  }

  const totalPages = Math.ceil(filtered.length / HOLIDAY_PAGE_SIZE);
  // Clamp page in case filtering reduced the total
  holidayPage = Math.min(holidayPage, totalPages - 1);

  const pageItems = filtered.slice(
    holidayPage * HOLIDAY_PAGE_SIZE,
    (holidayPage + 1) * HOLIDAY_PAGE_SIZE
  );

  const table = document.createElement("table");
  table.innerHTML = `<thead><tr>
        <th>Datum</th><th>Namn</th><th>Typ</th><th></th>
    </tr></thead>`;
  const tbody = document.createElement("tbody");

  for (const h of pageItems) {
    const tr = document.createElement("tr");
    tr.dataset.date = h.date;
    tr.innerHTML = `
            <td class="holidayDateCell">${h.date}</td>
            <td class="holidayNameCell">${escapeHtml(h.name)}</td>
            <td><span class="holidayTypeTag ${h.type === "holiday" ? "tagHoliday" : "tagHalfday"}">${h.type === "holiday" ? "Helgdag" : "Halvdag"}</span></td>
            <td class="holidayActions">
                <button class="holidayIconBtn btnEditHoliday" data-date="${h.date}" type="button" title="Redigera">
                    <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                </button>
                <button class="holidayIconBtn btnDeleteHoliday" data-date="${h.date}" type="button" title="Ta bort">
                    <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                </button>
            </td>`;
    tbody.appendChild(tr);
  }

  table.appendChild(tbody);
  listEl.innerHTML = "";
  listEl.appendChild(table);

  // Pagination bar (only when more than one page)
  if (totalPages > 1) {
    const pager = document.createElement("div");
    pager.className = "holidayPager";

    const btnPrev = document.createElement("button");
    btnPrev.className = "holidayPagerBtn";
    btnPrev.type = "button";
    btnPrev.innerHTML = "&#8249;";
    btnPrev.disabled = holidayPage === 0;
    btnPrev.addEventListener("click", () => {
      holidayPage--;
      renderHolidayList();
    });

    const info = document.createElement("span");
    info.className = "holidayPagerInfo";
    info.textContent = `${holidayPage + 1} / ${totalPages}`;

    const btnNext = document.createElement("button");
    btnNext.className = "holidayPagerBtn";
    btnNext.type = "button";
    btnNext.innerHTML = "&#8250;";
    btnNext.disabled = holidayPage >= totalPages - 1;
    btnNext.addEventListener("click", () => {
      holidayPage++;
      renderHolidayList();
    });

    pager.appendChild(btnPrev);
    pager.appendChild(info);
    pager.appendChild(btnNext);
    listEl.appendChild(pager);
  }

  listEl.querySelectorAll(".btnEditHoliday").forEach((btn) => {
    btn.addEventListener("click", () => startEditHoliday(btn.dataset.date));
  });
  listEl.querySelectorAll(".btnDeleteHoliday").forEach((btn) => {
    btn.addEventListener("click", () => deleteHoliday(btn.dataset.date));
  });
}

function startEditHoliday(date) {
  const h = holidays.find((x) => x.date === date);
  if (!h) return;
  const listEl = document.getElementById("holidayList");
  const tr = listEl?.querySelector(`tr[data-date="${date}"]`);
  if (!tr) return;

  tr.innerHTML = `
        <td><input type="date" class="timeInput editHolidayDate" value="${h.date}"></td>
        <td><input type="text" class="timeInput editHolidayName" maxlength="100" value="${escapeHtml(h.name)}"></td>
        <td><select class="timeInput editHolidayType">
            <option value="holiday" ${h.type === "holiday" ? "selected" : ""}>Helgdag</option>
            <option value="halfday" ${h.type === "halfday" ? "selected" : ""}>Halvdag</option>
        </select></td>
        <td class="holidayActions">
            <button class="holidayIconBtn holidayIconBtnSave btnSaveHoliday" data-olddate="${date}" type="button" title="Spara">
                <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
            </button>
            <button class="holidayIconBtn btnCancelEditHoliday" type="button" title="Avbryt">
                <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
        </td>`;

  tr.querySelector(".btnSaveHoliday").addEventListener("click", () => saveEditHoliday(date, tr));
  tr.querySelector(".btnCancelEditHoliday").addEventListener("click", () => renderHolidayList());
}

async function saveEditHoliday(oldDate, tr) {
  const newDate = tr.querySelector(".editHolidayDate").value;
  const newName = tr.querySelector(".editHolidayName").value.trim();
  const newType = tr.querySelector(".editHolidayType").value;

  if (!newDate) {
    showErrorPopup("Välj ett datum.");
    return;
  }
  if (!newName) {
    showErrorPopup("Namn får inte vara tomt.");
    return;
  }

  if (newDate !== oldDate) {
    await window.tids.dayExceptions.delete(oldDate);
  }
  await window.tids.dayExceptions.upsert(newDate, newName, newType);
  await loadHolidays();
  await renderHolidayYearOptions();
  renderMonth();
}

async function deleteHoliday(date) {
  if (
    !(await showConfirm({
      title: "Ta bort helgdag",
      message: `Ta bort helgdagen ${date}?`,
      confirmLabel: "Ta bort",
      danger: true,
    }))
  )
    return;
  await window.tids.dayExceptions.delete(date);
  await loadHolidays();
  await renderHolidayYearOptions();
  renderMonth();
}

async function init() {
  // Sidebar collapse state (localStorage, instant)
  initSidebar();
  initTableSummaryPanel();
  applyCachedAppearance();
  await initZoom();

  try {
    await loadAppearance();
  } catch (err) {
    console.warn("Could not load theme:", err);
  }

  loadViewOptions();
  try {
    verboseLog = (await window.tids.log.getState()).verbose;
  } catch {
    verboseLog = false;
  }

  await populateYearMonthSelectors();

  try {
    const mode = await window.tids.getSetting("ui.timePickerMode");
    await applyTimePickerMode(mode || "dropdown");
  } catch (err) {
    console.warn("Could not read ui.timePickerMode, using default:", err);
    await applyTimePickerMode("dropdown");
  }

  try {
    const showWeekly = await window.tids.getSetting("ui.showWeeklyColumn");
    showWeeklyColumn = showWeekly === null || showWeekly === undefined ? true : Boolean(showWeekly);
    const showOvfl = await window.tids.getSetting("ui.showOverflow");
    showOverflow = showOvfl === null || showOvfl === undefined ? true : Boolean(showOvfl);
    compactTable = (await window.tids.getSetting("ui.compactTable")) === true;
    document.body.classList.toggle("compactTable", compactTable);
    const target = await window.tids.getSetting("defaults.officeTargetPercent");
    if (Number.isInteger(target)) officeTargetPercent = target;
    const weekMode = await window.tids.getSetting("activity.weekMode");
    if (window.FlexaPeriods.MODES.includes(weekMode)) activityWeekMode = weekMode;
    const yearEnd = await window.tids.getSetting("activity.yearEndPeriod");
    if (typeof yearEnd === "boolean") activityYearEndPeriod = yearEnd;
  } catch (err) {
    console.warn("Could not read calendar view settings, using defaults:", err);
  }

  syncFilterPanel();

  // Filter panel event handlers
  document.querySelectorAll(".timeFormatBtn[data-fmt]").forEach((btn) => {
    btn.addEventListener("click", () => {
      viewOptions.decimalTime = btn.dataset.fmt === "decimal";
      saveViewOptions();
      syncFilterPanel();
      renderMonth();
    });
  });

  document.getElementById("filterWorkplaceMode")?.addEventListener("click", () => {
    viewOptions.workplaceMode = !viewOptions.workplaceMode;
    saveViewOptions();
    syncFilterPanel();
    renderMonth();
  });

  document.getElementById("filterFlexView")?.addEventListener("click", () => {
    viewOptions.flexView = !viewOptions.flexView;
    saveViewOptions();
    syncFilterPanel();
    renderMonth();
  });

  // Show or hide the three overview cards. No renderMonth() needed, the cards
  // are only folded away and their contents stay current underneath.
  document.getElementById("filterOverview")?.addEventListener("click", () => {
    viewOptions.hideSummary = !viewOptions.hideSummary;
    saveViewOptions();
    syncFilterPanel();
  });

  // --- Holiday event handlers ---
  document.getElementById("btnAddHoliday")?.addEventListener("click", async () => {
    const dateVal = document.getElementById("holidayDate")?.value ?? "";
    const nameVal = document.getElementById("holidayName")?.value.trim() ?? "";
    const typeVal = document.getElementById("holidayType")?.value ?? "holiday";
    const errEl = document.getElementById("holidayAddError");

    if (!dateVal) {
      errEl.textContent = "Välj ett datum.";
      errEl.classList.remove("hidden");
      return;
    }
    if (!nameVal) {
      errEl.textContent = "Namn får inte vara tomt.";
      errEl.classList.remove("hidden");
      return;
    }
    errEl.classList.add("hidden");

    await window.tids.dayExceptions.upsert(dateVal, nameVal, typeVal);
    document.getElementById("holidayDate").value = "";
    document.getElementById("holidayName").value = "";
    const addedYear = Number(dateVal.slice(0, 4));
    if (addedYear !== holidayFilterYear) {
      holidayFilterYear = addedYear;
    }
    await loadHolidays();
    await renderHolidayYearOptions();
    renderMonth();
  });

  document.getElementById("holidaySearch")?.addEventListener("input", (e) => {
    holidaySearchText = e.target.value;
    holidayPage = 0;
    renderHolidayList();
  });

  document.getElementById("holidayYearFilter")?.addEventListener("change", async (e) => {
    holidayFilterYear = Number(e.target.value);
    holidayPage = 0;
    await loadHolidays();
  });

  // --- Generate holidays ---
  const genYearEl = document.getElementById("holidayGenYear");
  const genPreviewEl = document.getElementById("holidayGenPreview");
  if (genYearEl) {
    const curYear = new Date().getFullYear();
    genYearEl.innerHTML = "";
    for (let y = curYear; y <= curYear + 5; y++) {
      const opt = document.createElement("option");
      opt.value = y;
      opt.textContent = y;
      if (y === curYear + 1) opt.selected = true;
      genYearEl.appendChild(opt);
    }
  }

  loadHolidayRules();

  document.getElementById("holidayRuleList")?.addEventListener("change", async (e) => {
    if (!(await applyHolidayRuleChange(e.target))) return;
    // Keep an open preview in step with the rules
    if (genPreviewEl && !genPreviewEl.classList.contains("hidden")) {
      showHolidayPreview(Number(document.getElementById("btnConfirmGenHolidays").dataset.year));
    }
  });

  document.getElementById("btnGenerateHolidays")?.addEventListener("click", () => {
    showHolidayPreview(Number(genYearEl?.value));
  });

  function showHolidayPreview(year) {
    const generated = generateSwedishHolidays(year, holidayRules);

    const summaryEl = document.getElementById("holidayGenSummary");
    const listEl = document.getElementById("holidayGenList");
    if (!summaryEl || !listEl || !genPreviewEl) return;

    const holidays = generated.filter((h) => h.type === "holiday").length;
    const halfdays = generated.filter((h) => h.type === "halfday").length;
    summaryEl.textContent = `${generated.length} dagar genererade för ${year}: ${holidays} helgdagar, ${halfdays} halvdagar`;

    listEl.innerHTML = generated
      .map((h) => {
        const typeBadge =
          h.type === "halfday"
            ? `<span class="holidayGenBadgeHalf">Halvdag</span>`
            : `<span class="holidayGenBadgeFull">Helgdag</span>`;
        return `<div class="holidayGenRow">${typeBadge} <span class="holidayGenDate">${h.date}</span> <span class="holidayGenName">${escapeHtml(h.name)}</span></div>`;
      })
      .join("");

    genPreviewEl.classList.remove("hidden");
    document.getElementById("btnConfirmGenHolidays").dataset.year = year;
  }

  document.getElementById("btnConfirmGenHolidays")?.addEventListener("click", async () => {
    const year = Number(document.getElementById("btnConfirmGenHolidays").dataset.year);
    const mode = document.querySelector("input[name='holidayGenMode']:checked")?.value ?? "ignore";
    const generated = generateSwedishHolidays(year, holidayRules);
    const existing = await window.tids.dayExceptions.list(year);
    const existingDates = new Set(mode === "ignore" ? existing.map((e) => e.date) : []);

    if (mode === "overwrite") {
      // A generated day that the current rules no longer give is removed.
      // Days added by hand have other names or dates and are left alone.
      const key = (h) => h.date + "|" + h.name;
      const allRules = new Set(generateSwedishHolidays(year).map(key));
      const keep = new Set(generated.map((h) => h.date));
      for (const e of existing) {
        if (allRules.has(key(e)) && !keep.has(e.date)) {
          await window.tids.dayExceptions.delete(e.date);
        }
      }
    }

    for (const h of generated) {
      if (mode === "ignore" && existingDates.has(h.date)) continue;
      await window.tids.dayExceptions.upsert(h.date, h.name, h.type);
    }

    holidayFilterYear = year;
    await loadHolidays();
    await renderHolidayYearOptions();
    renderMonth();
    genPreviewEl?.classList.add("hidden");
  });

  // Hook: load app info when the Om appen section is activated
  settingsPage?.querySelectorAll(".settingsNavItem").forEach((btn) => {
    if (btn.dataset.section === "about") {
      btn.addEventListener("click", async () => {
        const info = await window.tids.getAppInfo();
        const verboseBox = document.getElementById("settingVerboseLog");
        if (verboseBox) verboseBox.checked = verboseLog;
        const verEl = document.getElementById("aboutVersion");
        const pathEl = document.getElementById("aboutDbPath");
        if (verEl) verEl.textContent = info.version;
        if (pathEl) pathEl.textContent = info.dbPath;
        const noteEl = document.getElementById("aboutVersionNote");
        if (noteEl) {
          noteEl.textContent = info.dbNewerVersion ? newerVersionText(info) : "";
          noteEl.classList.toggle("hidden", !info.dbNewerVersion);
        }

        // Where the database is: standard place, a folder of the user's own,
        // or next to the program in the portable version
        const descEl = document.getElementById("aboutDbDesc");
        if (descEl) {
          descEl.textContent = info.portable
            ? "Portabel version: all data ligger i mappen data bredvid programmet och följer med när du flyttar mappen."
            : info.dbMoved
              ? "Databasen ligger i en mapp du själv har valt."
              : "Datan lagras lokalt på din dator.";
        }
        document.getElementById("aboutDbMove")?.classList.toggle("hidden", !!info.portable);
        document.getElementById("btnResetDbLocation")?.classList.toggle("hidden", !info.dbMoved);

        const clEl = document.getElementById("aboutChangelog");
        if (clEl) {
          clEl.innerHTML = CHANGELOG.map(
            (rel) => `
            <div class="changelogRelease">
              <div class="changelogReleaseHeader">
                <span class="changelogVersion">v${rel.version}</span>
                <span class="changelogDate">${rel.date}</span>
              </div>
              <ul class="changelogList">
                ${[...rel.entries]
                  .sort((a, b) => (CHANGELOG_ORDER[a.type] ?? 0) - (CHANGELOG_ORDER[b.type] ?? 0))
                  .map((e) => {
                    // Plain strings get no label
                    if (typeof e === "string") {
                      return `<li class="changelogEntry changelogEntry--plain">${escapeHtml(e)}</li>`;
                    }
                    const labels = { new: "Nytt", change: "Ändrat", fix: "Fixat" };
                    const tooltips = {
                      new: "Ny funktion",
                      change: "Förändring eller förbättring",
                      fix: "Buggfix",
                    };
                    const label = labels[e.type] ?? e.type;
                    const tooltip = tooltips[e.type] ?? e.type;
                    return `<li class="changelogEntry changelogEntry--${e.type}"><span class="changelogBadge changelogBadge--${e.type}" title="${escapeHtml(tooltip)}">${escapeHtml(label)}</span>${escapeHtml(e.text)}</li>`;
                  })
                  .join("")}
              </ul>
            </div>
          `
          ).join("");
        }
      });
    }
  });

  // Troubleshooting: detailed logging and the log file
  const verboseEl = document.getElementById("settingVerboseLog");
  const logResultEl = document.getElementById("logActionResult");
  const showLogResult = (text) => {
    if (!logResultEl) return;
    logResultEl.textContent = text;
    setTimeout(() => {
      if (logResultEl.textContent === text) logResultEl.textContent = "";
    }, 3000);
  };
  verboseEl?.addEventListener("change", async () => {
    await window.tids.log.setVerbose(verboseEl.checked);
    verboseLog = verboseEl.checked;
  });
  document.getElementById("btnOpenLogFolder")?.addEventListener("click", async () => {
    const r = await window.tids.log.openFolder();
    if (!r.ok) showLogResult("Loggmappen kunde inte öppnas.");
  });
  document.getElementById("btnCopyLog")?.addEventListener("click", async () => {
    const r = await window.tids.log.copy();
    showLogResult(r.ok ? `Loggen är kopierad (${r.lines} rader).` : "Det finns ingen logg ännu.");
  });

  // Change where the database is. The folder is picked in a dialog owned by
  // the main process; afterwards the whole window is loaded again so that
  // everything comes from the database now in use.
  const changeDbLocation = async (action, doneText) => {
    const el = document.getElementById("dbMoveResult");
    el.textContent = "";
    el.className = "ieResultMsg";
    const result = await action();
    if (result.ok) {
      sessionStorage.setItem(
        "flexa.notice",
        result.mode === "adopt" ? "FLEXA använder nu databasen i den valda mappen." : doneText
      );
      await window.tids.database.reloadWindow();
    } else if (!result.canceled) {
      showCopyableError(el, result.error);
    }
  };
  document
    .getElementById("btnMoveDb")
    ?.addEventListener("click", () =>
      changeDbLocation(window.tids.database.move, "Databasen är flyttad till den valda mappen.")
    );
  document
    .getElementById("btnResetDbLocation")
    ?.addEventListener("click", () =>
      changeDbLocation(
        window.tids.database.resetLocation,
        "Databasen är flyttad tillbaka till standardplatsen."
      )
    );

  // A "Kopiera" button puts the text of another element on the clipboard. The
  // address to the releases is copied, not opened: the window never leaves the app.
  const wireCopyButton = (buttonId, sourceId) => {
    const btn = document.getElementById(buttonId);
    btn?.addEventListener("click", () => {
      window.tids.writeClipboard(document.getElementById(sourceId)?.textContent ?? "");
      const orig = btn.textContent;
      btn.textContent = "Kopierat!";
      setTimeout(() => {
        btn.textContent = orig;
      }, 1500);
    });
  };
  wireCopyButton("btnCopyDbPath", "aboutDbPath");
  wireCopyButton("btnCopyReleasesUrl", "aboutReleasesUrl");

  // Hook: load holidays when the holidays section is activated
  settingsPage?.querySelectorAll(".settingsNavItem").forEach((btn) => {
    if (btn.dataset.section === "holidays") {
      btn.addEventListener("click", async () => {
        await loadHolidays();
        await renderHolidayYearOptions();
      });
    }
  });

  // --- Export ---
  document.getElementById("btnExportData")?.addEventListener("click", async () => {
    const type = document.querySelector('input[name="exportType"]:checked')?.value ?? "full";
    const labels = {
      settings: "installningar",
      holidays: "helgdagar",
      tidsdata: "tidsdata",
      full: "full_export",
    };
    const date = new Date().toISOString().slice(0, 10);
    const { filePath } = await window.tids.dataTransfer.openSaveDialog(
      `flexa_${labels[type]}_${date}.json`
    );
    if (!filePath) return;
    const result = await window.tids.dataTransfer.export(type, filePath);
    const el = document.getElementById("exportDataResult");
    if (result.ok) {
      el.textContent = "Export klar!";
      el.className = "ieResultMsg ieResultOk";
      clearResultLater(el, 4000);
    } else {
      showCopyableError(el, result.error);
    }
  });

  // --- Choose import file ---
  document.getElementById("btnChooseDataImportFile")?.addEventListener("click", async () => {
    const { filePath } = await window.tids.dataTransfer.openOpenDialog();
    if (!filePath) return;
    dataImportFilePath = filePath;
    document.getElementById("dataImportFileName").textContent = filePath.split(/[\\/]/).pop();
    document.getElementById("btnImportData").disabled = false;
    document.getElementById("importDataResult").textContent = "";
    document.getElementById("importDataResult").className = "ieResultMsg";
  });

  // --- Importera ---
  document.getElementById("btnImportData")?.addEventListener("click", async () => {
    if (!dataImportFilePath) return;
    const ok = await showConfirm({
      title: "Importera data",
      message:
        "All befintlig data av samma typ raderas och ersätts med den importerade filen.\n\nVill du fortsätta?",
      confirmLabel: "Importera",
      danger: true,
    });
    if (!ok) return;

    const result = await window.tids.dataTransfer.import(dataImportFilePath);
    const el = document.getElementById("importDataResult");

    if (result.ok) {
      el.textContent = "Import klar!";
      el.className = "ieResultMsg ieResultOk";
      // Always re-render calendar (settings import changes working hours / lunch)
      await renderMonth();
      // If settings were imported, also refresh the settings form fields
      if (result.type === "settings" || result.type === "full") await openSettings();
      // If holidays were imported, refresh the holiday list
      if (result.type === "holidays" || result.type === "settings" || result.type === "full") {
        await loadHolidays();
        await renderHolidayYearOptions();
      }
    } else {
      showCopyableError(el, result.error);
    }

    dataImportFilePath = null;
    document.getElementById("dataImportFileName").textContent = "Ingen fil vald";
    document.getElementById("btnImportData").disabled = true;
    if (result.ok) {
      clearResultLater(el, 5000);
    }
  });

  // --- Reset ---

  // Enable the month select from the radio button
  document.querySelectorAll('input[name="wipeTimedataScope"]').forEach((radio) => {
    radio.addEventListener("change", () => {
      const sel = document.getElementById("wipeTimedataMonthSelect");
      if (sel) sel.disabled = radio.value !== "month";
    });
  });

  // Load the month options when the section is activated
  settingsPage?.querySelectorAll(".settingsNavItem").forEach((btn) => {
    if (btn.dataset.section === "reset") {
      btn.addEventListener("click", async () => {
        const years = await window.tids.listYearsWithData();
        const months = [];
        for (const y of years)
          for (let m = 1; m <= 12; m++) months.push(`${y}-${String(m).padStart(2, "0")}`);
        const sel = document.getElementById("wipeTimedataMonthSelect");
        if (sel)
          sel.innerHTML = months.map((mo) => `<option value="${mo}">${mo}</option>`).join("");
      });
    }
  });

  // Tidsdata
  document.getElementById("btnWipeTimedata")?.addEventListener("click", async () => {
    const scope = document.querySelector('input[name="wipeTimedataScope"]:checked')?.value;
    const month =
      scope === "month" ? document.getElementById("wipeTimedataMonthSelect")?.value : null;
    const msg = month
      ? `Radera all tidsdata för ${month}? Detta går inte att ångra.`
      : "Radera ALL tidsdata? Detta går inte att ångra.";
    if (
      !(await showConfirm({
        title: "Radera tidsdata",
        message: msg,
        confirmLabel: "Radera",
        danger: true,
      }))
    )
      return;
    const result = await window.tids.dataTransfer.wipeTimedata(month);
    const el = document.getElementById("wipeTimedataResult");
    if (result.ok) {
      el.textContent = "Raderat!";
      el.className = "ieResultMsg ieResultOk";
      await renderMonth();
      clearResultLater(el, 4000);
    } else {
      showCopyableError(el, result.error);
    }
  });

  // Helgdagar
  document.getElementById("btnWipeHolidays")?.addEventListener("click", async () => {
    if (
      !(await showConfirm({
        title: "Radera helgdagar",
        message: "Radera alla sparade helgdagar? Detta går inte att ångra.",
        confirmLabel: "Radera",
        danger: true,
      }))
    )
      return;
    const result = await window.tids.dataTransfer.wipeHolidays();
    const el = document.getElementById("wipeHolidaysResult");
    if (result.ok) {
      el.textContent = "Raderat!";
      el.className = "ieResultMsg ieResultOk";
      clearResultLater(el, 4000);
    } else {
      showCopyableError(el, result.error);
    }
  });

  // A reset leaves the app as at a first start. The window is loaded again so
  // that it also behaves like one: the welcome guide comes up, the holidays
  // are generated and theme and zoom go back to the defaults.
  const restartAfterReset = () => window.tids.database.reloadWindow();

  // Settings
  document.getElementById("btnWipeSettings")?.addEventListener("click", async () => {
    if (
      !(await showConfirm({
        title: "Återställ inställningar",
        message:
          "Återställa alla inställningar till fabriksvärden?\nTidsdata och helgdagar påverkas inte.",
        confirmLabel: "Återställ",
        danger: true,
      }))
    )
      return;
    const result = await window.tids.dataTransfer.wipeSettings();
    if (result.ok) await restartAfterReset();
    else showCopyableError(document.getElementById("wipeSettingsResult"), result.error);
  });

  // Factory reset, two confirmation dialogs
  document.getElementById("btnFactoryReset")?.addEventListener("click", async () => {
    if (
      !(await showConfirm({
        title: "Fabriksåterställning",
        message:
          "All tidsdata, alla helgdagar och alla inställningar raderas permanent.\n\nÄr du helt säker?",
        confirmLabel: "Ja, fortsätt",
        danger: true,
      }))
    )
      return;
    if (
      !(await showConfirm({
        title: "Sista chansen",
        message: "Detta går inte att ångra. Fortsätta?",
        confirmLabel: "Återställ allt",
        danger: true,
      }))
    )
      return;
    const result = await window.tids.dataTransfer.factoryReset();
    if (result.ok) await restartAfterReset();
    else showCopyableError(document.getElementById("factoryResetResult"), result.error);
  });

  // --- First Run ---
  const setupDone = await window.tids.getSetting("app.setupDone");
  if (!setupDone) {
    await showFirstRunWizard();
    syncFilterPanel(); // view options may have changed inside the wizard
  }

  await autoGenerateHolidays();

  syncTopLabel();
  await renderMonth();

  // A notice left for after the window was loaded again, see changeDbLocation
  const notice = sessionStorage.getItem("flexa.notice");
  if (notice) {
    sessionStorage.removeItem("flexa.notice");
    showToast(notice);
  }

  // A database shared with another computer may have been used by a newer
  // FLEXA there. The app still works; the user is told to update this one.
  try {
    const info = await window.tids.getAppInfo();
    if (info.dbNewerVersion) showToast(newerVersionText(info), { ms: 20000 });
  } catch (err) {
    console.warn("Could not read app info:", err);
  }

  // What the main process did to the vacation days on the user's behalf
  try {
    for (const notice of await window.tids.takeNotices()) {
      const text = startNoticeText(notice);
      if (text) showToast(text, { sticky: true });
    }
  } catch (err) {
    console.warn("Could not read start-up notices:", err);
  }

  await showNewsIfAny(!setupDone);
}

function startNoticeText(notice) {
  if (notice.type === "vacationRepaired") {
    return (
      `Semesterdagar per år för ${notice.year} har rättats till ${notice.perYear}. ` +
      "Kontrollera under Inställningar."
    );
  }
  if (notice.type === "savedDaysAsLeft") {
    const { year, left, perYear } = notice;
    const what =
      year === new Date().getFullYear()
        ? `dagar kvar att ta ut ${year}`
        : `dagar kvar från ${year}`;
    const days = left > 0 ? `${left} + ${perYear} = ${left + perYear}` : `${perYear}`;
    return (
      `Dina sparade dagar från 1.0.0 räknas nu som ${what}: ${left}. ` +
      `${year + 1} börjar du med ${days} semesterdagar. ` +
      "Ändra under Inställningar om det inte stämmer."
    );
  }
  if (notice.type === "newYear") {
    const { year, perYear, saved } = notice;
    const days = saved > 0 ? `${saved} + ${perYear} = ${saved + perYear}` : `${perYear}`;
    return (
      `${year} börjar du med ${days} semesterdagar. ` +
      "Ändra under Inställningar om det inte stämmer."
    );
  }
  return "";
}

// --- Automatic holidays ---
// At every start: the current year, and from 1 December also the next year,
// get holidays generated from the chosen rules. Each year is handled once
// (app.holidayAutoYears), and a year that already has days of its own, from
// an import or added by hand, is left as it is.
async function autoGenerateHolidays() {
  try {
    const now = new Date();
    const years = [now.getFullYear()];
    if (now.getMonth() === 11) years.push(now.getFullYear() + 1);

    const stored = await window.tids.getSetting("app.holidayAutoYears");
    const done = Array.isArray(stored) ? stored : [];
    const pending = years.filter((y) => !done.includes(y));
    if (!pending.length) return;

    const rules = (await window.tids.getSetting("defaults.holidayRules")) || {};
    const added = [];
    for (const year of pending) {
      if ((await window.tids.dayExceptions.list(year)).length === 0) {
        for (const h of generateSwedishHolidays(year, rules)) {
          await window.tids.dayExceptions.upsert(h.date, h.name, h.type);
        }
        added.push(year);
      }
      done.push(year);
    }
    await window.tids.setSetting("app.holidayAutoYears", done.slice(-10));

    if (added.length) {
      showToast(
        `Helgdagar för ${added.join(" och ")} har lagts in. ` +
          "Du kan se och ändra dem under Inställningar, Helgdagar."
      );
    }
  } catch (err) {
    console.warn("Could not generate holidays automatically:", err);
  }
}

// --- Leave on free days ---
// Vacation or flex leave on a weekend or public holiday takes no day. The day
// editor refuses it, but a holiday may be laid in afterwards and an imported
// file may hold such days. They are left in the calendar and not counted, and
// the user is told which days they are: at start, and when the list changes.
let freeDayLeaveShown = null;

async function refreshFreeDayLeaveNotice() {
  let days;
  try {
    days = await window.tids.listLeaveOnFreeDays();
  } catch (err) {
    console.warn("Could not look for leave on free days:", err);
    return;
  }
  const shown = days.map((d) => `${d.date}:${d.type}`).join(",");
  if (shown === freeDayLeaveShown) return;
  freeDayLeaveShown = shown;

  if (!days.length) hideToast("freeDayLeave");
  else showToast(freeDayLeaveText(days), { sticky: true, key: "freeDayLeave" });
}

function freeDayLeaveText(days) {
  const thisYear = new Date().getFullYear();
  const dateText = (iso) => {
    const [y, m, d] = iso.split("-").map(Number);
    return `${d} ${monthNamesSv[m - 1].toLowerCase()}${y === thisYear ? "" : ` ${y}`}`;
  };
  const named = days.slice(0, 3).map((d) => dateText(d.date));
  const more = days.length - named.length;
  if (more > 0) named.push(more === 1 ? "en dag till" : `${more} dagar till`);
  const list =
    named.length === 1 ? named[0] : `${named.slice(0, -1).join(", ")} och ${named.at(-1)}`;

  const types = new Set(days.map((d) => d.type));
  const what =
    types.size > 1
      ? "semester eller flexledighet"
      : types.has("vacation")
        ? "semester"
        : "flexledighet";

  return days.length === 1
    ? `${list} har ${what} inlagd men är en ledig dag och räknas inte. ` +
        "Öppna dagen och ta bort passet."
    : `${list} har ${what} inlagd men är lediga dagar och räknas inte. ` +
        "Öppna dagarna och ta bort passen.";
}

function newerVersionText(info) {
  return (
    `Databasen har använts med FLEXA ${info.dbNewerVersion}, och den här datorn har ` +
    `${info.version}. Uppdatera FLEXA här när du kan, så att datorerna har samma version.`
  );
}

// Notices in the corner, each in a box of its own. An ordinary one goes away
// by itself or on click. A sticky one stays until it is clicked: it is shown
// once, or tells of something the user has to act on. A notice with a key
// takes the place of an earlier one with the same key.
function showToast(message, { ms = 10000, sticky = false, key = null } = {}) {
  const stack = document.getElementById("appToast");
  if (!stack) return;
  if (key) hideToast(key);

  const item = document.createElement("div");
  item.className = "appToast";
  if (key) item.dataset.key = key;
  const text = document.createElement("span");
  text.textContent = message;
  item.appendChild(text);

  const close = () => {
    item.remove();
    stack.classList.toggle("hidden", !stack.children.length);
  };
  item.addEventListener("click", close);
  if (sticky) {
    item.classList.add("appToastSticky");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "appToastClose";
    btn.setAttribute("aria-label", "Stäng");
    btn.textContent = "×";
    item.appendChild(btn);
  } else {
    setTimeout(close, ms);
  }

  stack.appendChild(item);
  stack.classList.remove("hidden");
}

function hideToast(key) {
  const stack = document.getElementById("appToast");
  if (!stack) return;
  for (const item of stack.querySelectorAll(".appToast")) {
    if (item.dataset.key === key) item.remove();
  }
  stack.classList.toggle("hidden", !stack.children.length);
}

// --- News dialog ---
// Content lives in news.js. Shown at every start until "Visa inte igen" is
// ticked for the current news id; a new user starts with it ticked.
async function showNewsIfAny(isFirstRun) {
  const news = window.FLEXA_NEWS;
  if (!news?.enabled || !news.id || !Array.isArray(news.items) || !news.items.length) return;

  try {
    if (isFirstRun) {
      await window.tids.setSetting("ui.newsHiddenId", news.id);
      return;
    }
    if ((await window.tids.getSetting("ui.newsHiddenId")) === news.id) return;
  } catch (err) {
    console.warn("Could not read news setting:", err);
    return;
  }

  document.getElementById("newsDialogTitle").textContent = news.title || "Nytt i FLEXA";
  const introEl = document.getElementById("newsDialogIntro");
  introEl.textContent = news.intro || "";
  introEl.classList.toggle("hidden", !news.intro);
  const listEl = document.getElementById("newsDialogList");
  listEl.replaceChildren(
    ...news.items.map((text) => {
      const li = document.createElement("li");
      li.textContent = text;
      return li;
    })
  );
  document.getElementById("newsDialogHide").checked = false;
  document.getElementById("newsDialog").classList.remove("hidden");
  document.getElementById("btnCloseNewsDialog").focus();
}

async function closeNewsDialog() {
  const dialog = document.getElementById("newsDialog");
  if (dialog.classList.contains("hidden")) return;
  dialog.classList.add("hidden");
  if (document.getElementById("newsDialogHide").checked) {
    try {
      await window.tids.setSetting("ui.newsHiddenId", window.FLEXA_NEWS.id);
    } catch (err) {
      console.warn("Could not save news setting:", err);
    }
  }
}

document.getElementById("btnCloseNewsDialog").addEventListener("click", closeNewsDialog);

async function showFirstRunWizard() {
  const backdrop = document.getElementById("firstRunBackdrop");
  if (!backdrop) return;

  // Pre-fill from stored defaults
  const [fdStart, fdEnd, hdStart, hdEnd, lunch] = await Promise.all([
    window.tids.getSetting("defaults.fulldayStart"),
    window.tids.getSetting("defaults.fulldayEnd"),
    window.tids.getSetting("defaults.halfdayStart"),
    window.tids.getSetting("defaults.halfdayEnd"),
    window.tids.getSetting("defaults.lunchMinutes"),
  ]);
  document.getElementById("frFulldayStart").value = fdStart ?? "08:00";
  document.getElementById("frFulldayEnd").value = fdEnd ?? "16:27";
  document.getElementById("frHalfdayStart").value = hdStart ?? "08:00";
  document.getElementById("frHalfdayEnd").value = hdEnd ?? "11:57";
  document.getElementById("frLunchMinutes").value = lunch ?? 30;
  await guideVacation.load();
  document.getElementById("frFlexHours").value = 0;
  document.getElementById("frFlexMinutes").value = 0;
  document.getElementById("frFlexSign").value = "1";

  // Holiday rules: stored as soon as they change, used by the automatic
  // generation that runs when the wizard closes
  await loadHolidayRules("frHolidayRuleList");
  document.getElementById("frHolidayRuleList").onchange = (e) => applyHolidayRuleChange(e.target);

  // Tab logic
  backdrop.querySelectorAll(".firstRunTab").forEach((tab) => {
    tab.addEventListener("click", () => {
      backdrop.querySelectorAll(".firstRunTab").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      const target = tab.dataset.tab;
      document.getElementById("frTabSetup").classList.toggle("hidden", target !== "setup");
      document.getElementById("frTabImport").classList.toggle("hidden", target !== "import");
      document.getElementById("btnFirstRunSave").classList.toggle("hidden", target === "import");
    });
  });

  backdrop.classList.remove("hidden");

  // Import tab: file picker state
  let importFilePath = null;
  document.getElementById("btnFirstRunChooseFile").onclick = async () => {
    const { filePath } = await window.tids.dataTransfer.openOpenDialog();
    if (!filePath) return;
    importFilePath = filePath;
    const name = filePath.split(/[\\/]/).pop();
    document.getElementById("firstRunImportFileName").textContent = name;
    document.getElementById("btnFirstRunImport").disabled = false;
  };

  return new Promise((resolve) => {
    const finish = async () => {
      await window.tids.setSetting("app.setupDone", true);
      backdrop.classList.add("hidden");
      resolve();
    };

    // Save. Times may be typed as 8:00, 8.00 or 0800, like elsewhere in the app.
    const errEl = document.getElementById("firstRunError");
    const showError = (msg) => {
      errEl.textContent = msg;
      errEl.classList.remove("hidden");
    };
    // The message goes away as soon as the user corrects something
    document.getElementById("firstRunBackdrop").oninput = () => errEl.classList.add("hidden");
    const field = (id) => document.getElementById(id).value.trim();
    const wholeNumber = (id, min, max) => {
      const raw = field(id);
      const n = raw === "" ? 0 : Number(raw);
      return Number.isInteger(n) && n >= min && n <= max ? n : null;
    };
    document.getElementById("btnFirstRunSave").onclick = async () => {
      errEl.classList.add("hidden");
      const fulldayStart = normalizeHHMM(field("frFulldayStart"));
      const fulldayEnd = normalizeHHMM(field("frFulldayEnd"));
      const halfdayStart = normalizeHHMM(field("frHalfdayStart"));
      const halfdayEnd = normalizeHHMM(field("frHalfdayEnd"));
      const lunch = wholeNumber("frLunchMinutes", 0, 480);
      const vacation = wholeNumber("frVacationDays", 0, 365);
      // Empty counts as 0 in the other fields; this one has to be filled in
      const vacationLeft =
        field("frVacationLeft") === "" ? null : wholeNumber("frVacationLeft", 0, 730);
      const hours = wholeNumber("frFlexHours", 0, 9999);
      const mins = wholeNumber("frFlexMinutes", 0, 59);

      if (!fulldayStart || !fulldayEnd || fulldayStart >= fulldayEnd)
        return showError("Fulldag: ange start- och sluttid, till exempel 08:00 och 16:27.");
      if (!halfdayStart || !halfdayEnd || halfdayStart >= halfdayEnd)
        return showError("Halvdag: ange start- och sluttid, till exempel 08:00 och 11:57.");
      if (lunch === null) return showError("Lunch: ange ett heltal mellan 0 och 480 minuter.");
      if (vacation === null)
        return showError("Semester: ange dagar per år som ett heltal mellan 0 och 365.");
      if (vacationLeft === null) {
        document.getElementById("frVacationLeft").focus();
        return showError(
          field("frVacationLeft") === ""
            ? `Semester: ange hur många dagar du har kvar att ta ut ${new Date().getFullYear()}.`
            : "Semester: ange dagar kvar att ta ut som ett heltal mellan 0 och 730."
        );
      }
      if (hours === null || mins === null)
        return showError("Flex-saldo: ange hela timmar och minuter mellan 0 och 59.");

      try {
        const year = new Date().getFullYear();
        await window.tids.setYearConfig(year, {
          fullday_start: fulldayStart,
          fullday_end: fulldayEnd,
          halfday_start: halfdayStart,
          halfday_end: halfdayEnd,
          lunch_minutes: lunch,
          vacation_days_per_year: vacation,
          vacation_days_left: vacationLeft,
        });
        const sign = Number(document.getElementById("frFlexSign").value) < 0 ? -1 : 1;
        await window.tids.setSetting("balance.openingFlexMinutes", sign * (hours * 60 + mins));
      } catch {
        return showError(
          "Inställningarna kunde inte sparas. Kontrollera uppgifterna och försök igen."
        );
      }
      viewOptions.tableView = document.getElementById("frViewTable")?.checked ?? false;
      saveViewOptions();
      await finish();
    };

    // Skip
    document.getElementById("btnFirstRunSkip").onclick = () => finish();

    // Import
    document.getElementById("btnFirstRunImport").onclick = async () => {
      if (!importFilePath) return;
      const result = await window.tids.dataTransfer.import(importFilePath);
      const el = document.getElementById("firstRunImportResult");
      if (result.ok) {
        el.textContent = "Importerat! Stänger guiden…";
        el.className = "ieResultMsg ieResultOk";
        setTimeout(() => finish(), 1200);
      } else {
        showCopyableError(el, result.error);
      }
    };
  });
}

// ===== Activity distribution =================================================
// One report period at a time (periods.js decides how weeks are cut). Hours are
// stored per day and the activity list per month. A period stays inside one
// month, except in the "week" mode where a week across a month end shows the
// activities of both months.

const ACTIVITY_DOW = ["Mån", "Tis", "Ons", "Tor", "Fre", "Lör", "Sön"];

function fmtActivityHours(hours) {
  return hours.toFixed(1).replace(".", ",");
}

function parseActivityHours(value) {
  return parseFloat(String(value).replace(",", ".")) || 0;
}

/**
 * Shows a styled native <dialog> confirmation box.
 * Returns a Promise<boolean>, true if the user confirmed.
 */
function showActivityConfirm({ title, message, items = [], confirmLabel = "Bekräfta" }) {
  return new Promise((resolve) => {
    const dlg = document.createElement("dialog");
    dlg.className = "activityConfirmDialog";

    const body = document.createElement("div");
    body.className = "activityConfirmBody";

    const h = document.createElement("p");
    h.className = "activityConfirmTitle";
    h.textContent = title;
    body.appendChild(h);

    if (message) {
      const msg = document.createElement("p");
      msg.className = "activityConfirmMsg";
      msg.textContent = message;
      body.appendChild(msg);
    }

    if (items.length > 0) {
      const ul = document.createElement("ul");
      ul.className = "activityConfirmList";
      for (const name of items) {
        const li = document.createElement("li");
        li.textContent = name;
        ul.appendChild(li);
      }
      body.appendChild(ul);
    }

    const btns = document.createElement("div");
    btns.className = "activityConfirmBtns";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "activityConfirmCancel";
    cancelBtn.textContent = "Avbryt";
    cancelBtn.addEventListener("click", () => dlg.close("cancel"));

    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = "activityConfirmOk";
    okBtn.textContent = confirmLabel;
    okBtn.addEventListener("click", () => dlg.close("confirm"));

    btns.appendChild(cancelBtn);
    btns.appendChild(okBtn);
    body.appendChild(btns);
    dlg.appendChild(body);
    document.body.appendChild(dlg);
    dlg.showModal();

    dlg.addEventListener("close", () => {
      document.body.removeChild(dlg);
      resolve(dlg.returnValue === "confirm");
    });
  });
}

function getActivityMinutes(date, projectId) {
  if (!activityData?.entries) return 0;
  const entry = activityData.entries.find((e) => e.date === date && e.project_id === projectId);
  return entry?.minutes ?? 0;
}

function activityMonthList(month) {
  return activityMonthProjects[month - 1] ?? [];
}

function activityMonthOf(iso) {
  return Number(iso.slice(5, 7));
}

function selectedActivityPeriod() {
  return activityPeriods.find((p) => p.start === activityPeriodStart) ?? null;
}

// The rows of a period: the activity lists of its months, in list order
function periodProjects(period) {
  const byId = new Map();
  for (const m of period.months) {
    for (const proj of activityMonthList(m)) if (!byId.has(proj.id)) byId.set(proj.id, proj);
  }
  return [...byId.values()];
}

// Weekdays always get a column, weekend days only when time was worked
function periodColumns(period) {
  return period.days.filter((iso) => {
    const dow = new Date(iso).getUTCDay();
    return (dow !== 0 && dow !== 6) || (activityData?.dayTotals?.[iso] ?? 0) > 0;
  });
}

function pickActivityPeriod(month, preferIso) {
  const inMonth = activityPeriods.filter((p) => p.month === month);
  return inMonth.find((p) => p.days.includes(preferIso)) ?? inMonth[0] ?? null;
}

const ABSENCE_COL_LABELS = {
  vacation: "Semester",
  parental: "Föräldraledig",
  flexleave: "Flexledig",
  sick: "Sjukdom",
  vab: "VAB",
};

// Full-day absence columns take the type's colour, so a vacation day reads
// differently from a day off
function markAbsenceCol(el, iso) {
  const type = activityData?.dayAbsence?.[iso];
  if (!ABSENCE_COL_LABELS[type]) return;
  el.classList.add("actAbs", `actAbs-${type}`);
}

function activityIcon(paths) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  for (const [k, v] of Object.entries({
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  })) {
    svg.setAttribute(k, v);
  }
  for (const d of paths) {
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
  }
  return svg;
}

const ICON_RENAME = ["M12 20h9", "M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"];
const ICON_REMOVE = ["M3 6h18", "M8 6V4h8v2", "M6 6l1 14h10l1-14"];

// ── Table ────────────────────────────────────────────────────────────────────

function buildDayHeader(iso) {
  const th = document.createElement("th");
  th.className = "actDayHead";
  th.dataset.date = iso;
  const worked = activityData?.dayTotals?.[iso] ?? 0;
  const dow = (new Date(iso).getUTCDay() + 6) % 7;

  const name = document.createElement("span");
  name.className = "actDayName";
  name.textContent = `${ACTIVITY_DOW[dow]} ${Number(iso.slice(8))}`;
  const sub = document.createElement("span");
  sub.className = "actDaySub";
  const absence = ABSENCE_COL_LABELS[activityData?.dayAbsence?.[iso]];
  sub.textContent = worked > 0 ? `${fmtActivityHours(worked)} h` : (absence ?? "Ledig");
  th.append(name, sub);

  if (worked === 0) th.classList.add("activityHolidayCol");
  markAbsenceCol(th, iso);
  if (iso === isoLocalToday()) th.classList.add("isToday");
  return th;
}

function buildProjectRow(period, proj, columns) {
  const row = document.createElement("tr");
  row.className = "projectRow";
  row.dataset.projectId = proj.id;

  const tdName = document.createElement("td");
  tdName.className = "colName";
  const nameSpan = document.createElement("span");
  nameSpan.className = "projName";
  nameSpan.textContent = proj.name;
  nameSpan.title = proj.name;

  const btns = document.createElement("span");
  btns.className = "actRowBtns";
  const renameBtn = document.createElement("button");
  renameBtn.type = "button";
  renameBtn.className = "actRowBtn";
  renameBtn.title = "Byt namn";
  renameBtn.appendChild(activityIcon(ICON_RENAME));
  renameBtn.addEventListener("click", () => renameActivity(proj, nameSpan));
  const removeBtn = document.createElement("button");
  removeBtn.type = "button";
  removeBtn.className = "actRowBtn actRowBtnDanger";
  removeBtn.title = "Ta bort från månaden";
  removeBtn.appendChild(activityIcon(ICON_REMOVE));
  removeBtn.addEventListener("click", () => removeActivity(period, proj));
  btns.append(renameBtn, removeBtn);

  const nameWrap = document.createElement("div");
  nameWrap.className = "actNameCell";
  nameWrap.append(nameSpan, btns);
  tdName.appendChild(nameWrap);
  row.appendChild(tdName);

  let rowTotal = 0;
  for (const iso of columns) {
    const td = document.createElement("td");
    td.dataset.date = iso;
    markAbsenceCol(td, iso);
    const avail = activityData?.dayTotals?.[iso] ?? 0;
    const listed = activityMonthList(activityMonthOf(iso)).some((p) => p.id === proj.id);
    const savedHours = getActivityMinutes(iso, proj.id) / 60;
    rowTotal += savedHours;

    const input = document.createElement("input");
    input.type = "text";
    input.inputMode = "decimal";
    input.dataset.date = iso;
    input.dataset.projectId = proj.id;
    input.className = "activityInput";
    input.setAttribute("aria-label", `${proj.name}, ${iso}`);
    if (avail === 0 || !listed) {
      input.disabled = true;
    } else {
      // Unbooked cells stay empty, so they don't compete with the real figures
      input.value = savedHours > 0 ? fmtActivityHours(savedHours) : "";
    }
    input.addEventListener("blur", handleActivityInput);
    input.addEventListener("keydown", handleActivityTabKey);
    input.addEventListener("input", () => updateRowTotal(row));
    input.addEventListener("focus", () => setTimeout(() => input.select(), 0));
    td.appendChild(input);
    row.appendChild(td);
  }

  const tdTotal = document.createElement("td");
  tdTotal.className = "colTotal rowTotalCell";
  tdTotal.textContent = rowTotal > 0 ? fmtActivityHours(rowTotal) : "–";
  row.appendChild(tdTotal);
  return row;
}

function buildAddRow(period, colCount, hasProjects) {
  const row = document.createElement("tr");
  row.className = "actAddRow";
  const td = document.createElement("td");
  td.colSpan = colCount;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "actAddBtn";
  btn.textContent = "+ Ny aktivitet";
  btn.addEventListener("click", () => startAddActivity(period, td));
  td.appendChild(btn);
  if (!hasProjects) {
    const months = period.months.map((m) => monthNamesSv[m - 1].toLowerCase()).join(" och ");
    const hint = document.createElement("span");
    hint.className = "actEmptyHint";
    hint.textContent = `Lägg till de aktiviteter du rapporterar tid på. Listan gäller hela ${months}.`;
    td.appendChild(hint);
  }
  row.appendChild(td);
  return row;
}

function buildSumRow(columns) {
  const row = document.createElement("tr");
  row.className = "sumRow";
  const tdName = document.createElement("td");
  tdName.className = "colName";
  tdName.textContent = "Fördelat";
  row.appendChild(tdName);
  for (const iso of columns) {
    const td = document.createElement("td");
    td.dataset.date = iso;
    const meter = document.createElement("div");
    meter.className = "actMeter";
    meter.appendChild(document.createElement("i"));
    const txt = document.createElement("div");
    txt.className = "actFootTxt";
    const sum = document.createElement("span");
    sum.className = "actSum";
    const left = document.createElement("span");
    left.className = "actLeft";
    txt.append(sum, left);
    td.append(meter, txt);
    row.appendChild(td);
  }
  const tdTotal = document.createElement("td");
  tdTotal.className = "colTotal";
  row.appendChild(tdTotal);
  return row;
}

function buildPeriodTable(period) {
  const columns = periodColumns(period);
  const projects = periodProjects(period);
  const table = document.createElement("table");
  table.className = "activityTable";

  const thead = document.createElement("thead");
  const hr = document.createElement("tr");
  const thName = document.createElement("th");
  thName.className = "colName";
  thName.textContent = "Aktivitet";
  hr.appendChild(thName);
  for (const iso of columns) hr.appendChild(buildDayHeader(iso));
  const thTotal = document.createElement("th");
  thTotal.className = "colTotal";
  thTotal.textContent = "Vecka";
  hr.appendChild(thTotal);
  thead.appendChild(hr);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  for (const proj of projects) tbody.appendChild(buildProjectRow(period, proj, columns));
  table.appendChild(tbody);

  const tfoot = document.createElement("tfoot");
  if (projects.length > 0) tfoot.appendChild(buildSumRow(columns));
  tfoot.appendChild(buildAddRow(period, columns.length + 2, projects.length > 0));
  table.appendChild(tfoot);

  updatePeriodSums(table);
  return table;
}

function updateRowTotal(row) {
  let total = 0;
  row.querySelectorAll(".activityInput").forEach((inp) => (total += parseActivityHours(inp.value)));
  const totalCell = row.querySelector(".rowTotalCell");
  if (totalCell) totalCell.textContent = total > 0 ? fmtActivityHours(total) : "–";
}

// Per day: how much of the worked time is distributed and how much is left
function updatePeriodSums(table) {
  const sumRow = table.querySelector(".sumRow");
  if (!sumRow) return;
  let grandTotal = 0;
  for (const td of sumRow.querySelectorAll("td[data-date]")) {
    const date = td.dataset.date;
    let total = 0;
    table
      .querySelectorAll(`tbody .activityInput[data-date="${date}"]`)
      .forEach((inp) => (total += parseActivityHours(inp.value)));
    grandTotal += total;
    const avail = activityData?.dayTotals?.[date] ?? 0;
    const left = Math.max(0, avail - total);
    const done = avail > 0 && left < 0.05;
    const pct = avail > 0 ? Math.min(100, (total / avail) * 100) : 0;
    td.querySelector(".actMeter i").style.width = `${pct}%`;
    td.classList.toggle("actDone", done);
    td.classList.toggle("actPartial", avail > 0 && !done && total > 0);
    td.classList.toggle("actNoTime", avail === 0);
    td.querySelector(".actSum").textContent = total > 0 ? fmtActivityHours(total) : "";
    td.querySelector(".actLeft").textContent =
      avail === 0 ? "" : done ? "Klart" : `Kvar ${fmtActivityHours(left)}`;
  }
  const totalCell = sumRow.querySelector(".colTotal");
  if (totalCell) totalCell.textContent = grandTotal > 0 ? fmtActivityHours(grandTotal) : "–";
}

async function handleActivityInput(e) {
  const input = e.target;
  const date = input.dataset.date;
  const projectId = Number(input.dataset.projectId);

  const raw = input.value.trim().replace(",", ".");
  const hours = raw === "" ? 0 : parseFloat(raw);

  if (isNaN(hours) || hours < 0) {
    input.classList.add("overAllocated");
    input.title = "Ogiltigt värde. Ange timmar som tal, t.ex. 4,5 eller 4.5";
    return;
  }

  // The day's activities together may not exceed the worked time
  const availHours = activityData?.dayTotals?.[date] ?? 0;
  const tbody = input.closest("tbody");
  if (tbody) {
    let totalForDate = 0;
    tbody.querySelectorAll(`.activityInput[data-date="${date}"]`).forEach((inp) => {
      totalForDate += inp === input ? hours : parseActivityHours(inp.value);
    });
    if (parseFloat(totalForDate.toFixed(1)) > parseFloat(availHours.toFixed(1))) {
      input.classList.add("overAllocated");
      input.title = `Summan (${fmtActivityHours(totalForDate)} h) överstiger tillgänglig tid (${fmtActivityHours(availHours)} h)`;
      return;
    }
  }

  input.classList.remove("overAllocated");
  input.title = "";

  const minutes = hours * 60;
  await window.tids.setActivity(date, projectId, minutes);

  // Update local cache
  if (!activityData.entries) activityData.entries = [];
  const existing = activityData.entries.find((x) => x.date === date && x.project_id === projectId);
  if (minutes <= 0) {
    activityData.entries = activityData.entries.filter(
      (x) => !(x.date === date && x.project_id === projectId)
    );
    input.value = "";
  } else {
    if (existing) {
      existing.minutes = minutes;
    } else {
      const proj = activityMonthProjects.flat().find((p) => p.id === projectId);
      activityData.entries.push({ date, project_id: projectId, minutes, name: proj?.name ?? "" });
    }
    input.value = fmtActivityHours(hours);
  }

  updateRowTotal(input.closest("tr"));
  const table = input.closest(".activityTable");
  if (table) updatePeriodSums(table);
  renderActivitySide();
}

// Tab walks down the activities of a day before moving to the next day, the
// order hours are usually entered in. Enter moves down one row.
function handleActivityTabKey(e) {
  const input = e.target;
  const table = input.closest(".activityTable");
  if (!table) return;
  const allInputs = [...table.querySelectorAll(".activityInput:not(:disabled)")];
  const date = input.dataset.date;
  const sameDateInputs = allInputs.filter((i) => i.dataset.date === date);
  const sameDateIdx = sameDateInputs.indexOf(input);

  if (e.key === "Enter") {
    e.preventDefault();
    if (sameDateIdx < sameDateInputs.length - 1) sameDateInputs[sameDateIdx + 1].focus();
    else input.blur();
    return;
  }
  if (e.key !== "Tab" || allInputs.length === 0) return;

  const dates = [...new Set(allInputs.map((i) => i.dataset.date))].sort();
  const dateIdx = dates.indexOf(date);

  if (!e.shiftKey) {
    if (sameDateIdx < sameDateInputs.length - 1) {
      e.preventDefault();
      sameDateInputs[sameDateIdx + 1].focus();
    } else if (dateIdx < dates.length - 1) {
      const nextInputs = allInputs.filter((i) => i.dataset.date === dates[dateIdx + 1]);
      if (nextInputs.length > 0) {
        e.preventDefault();
        nextInputs[0].focus();
      }
    }
  } else if (sameDateIdx > 0) {
    e.preventDefault();
    sameDateInputs[sameDateIdx - 1].focus();
  } else if (dateIdx > 0) {
    const prevInputs = allInputs.filter((i) => i.dataset.date === dates[dateIdx - 1]);
    if (prevInputs.length > 0) {
      e.preventDefault();
      prevInputs[prevInputs.length - 1].focus();
    }
  }
}

// ── Activity list actions ────────────────────────────────────────────────────

async function reloadActivityMonths(months) {
  for (const m of months) {
    activityMonthProjects[m - 1] = await window.tids.listMonthProjects(activityYear, m);
  }
  activityAllProjects = await window.tids.listAllProjects();
  renderActivityView();
}

function startAddActivity(period, cell) {
  if (cell.querySelector(".actNewInput")) return;
  const existingIds = new Set(periodProjects(period).map((p) => p.id));
  const dl = document.getElementById("activityProjectSuggestions");
  if (dl) {
    dl.replaceChildren();
    for (const p of activityAllProjects) {
      if (existingIds.has(p.id)) continue;
      const opt = document.createElement("option");
      opt.value = p.name;
      dl.appendChild(opt);
    }
  }

  const form = document.createElement("div");
  form.className = "actNewForm";
  const input = document.createElement("input");
  input.type = "text";
  input.className = "actNewInput";
  input.maxLength = 100;
  input.placeholder = "Aktivitetsnamn…";
  input.setAttribute("list", "activityProjectSuggestions");
  const addBtn = document.createElement("button");
  addBtn.type = "button";
  addBtn.className = "actAddBtn";
  addBtn.textContent = "Lägg till";
  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "actAddBtn actAddBtnGhost";
  cancelBtn.textContent = "Avbryt";

  const close = () => renderActivityView();
  const doAdd = async () => {
    const name = input.value.trim();
    if (!name) return close();
    for (const m of period.months) await window.tids.addProjectToMonth(activityYear, m, name);
    await reloadActivityMonths(period.months);
  };
  addBtn.addEventListener("click", doAdd);
  cancelBtn.addEventListener("click", close);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") doAdd();
    if (e.key === "Escape") close();
  });

  form.append(input, addBtn, cancelBtn);
  cell.replaceChildren(form);
  input.focus();
}

function renameActivity(proj, nameSpan) {
  const editInput = document.createElement("input");
  editInput.type = "text";
  editInput.className = "activityInlineEdit";
  editInput.maxLength = 100;
  editInput.value = proj.name;
  nameSpan.replaceWith(editInput);
  editInput.focus();
  editInput.select();

  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    const newName = editInput.value.trim();
    if (save && newName && newName !== proj.name) {
      await window.tids.renameProject(proj.id, newName);
      activityData?.entries?.forEach((x) => {
        if (x.project_id === proj.id) x.name = newName;
      });
      await reloadActivityMonths(activityMonthProjects.map((_, i) => i + 1));
    } else {
      editInput.replaceWith(nameSpan);
    }
  };
  editInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      finish(true);
    } else if (e.key === "Escape") {
      finish(false);
    }
  });
  editInput.addEventListener("blur", () => finish(true));
}

async function removeActivity(period, proj) {
  const months = period.months.filter((m) => activityMonthList(m).some((p) => p.id === proj.id));
  const monthText = months.map((m) => monthNamesSv[m - 1].toLowerCase()).join(" och ");
  const ok = await showActivityConfirm({
    title: "Ta bort aktiviteten?",
    message: `Aktiviteten tas bort från ${monthText}. Timmar som är fördelade på den i ${monthText} raderas.`,
    items: [proj.name],
    confirmLabel: "Ta bort",
  });
  if (!ok) return;
  for (const m of months) await window.tids.removeProjectFromMonth(activityYear, m, proj.id);
  const prefixes = months.map((m) => `${activityYear}-${String(m).padStart(2, "0")}-`);
  activityData.entries = (activityData.entries ?? []).filter(
    (x) => !(x.project_id === proj.id && prefixes.some((pre) => x.date.startsWith(pre)))
  );
  await reloadActivityMonths(months);
}

async function copyPreviousMonthActivities(month) {
  await window.tids.copyPrevMonthProjects(activityYear, month);
  await reloadActivityMonths([month]);
}

// ── Page ─────────────────────────────────────────────────────────────────────

function renderActivityPeriodTabs() {
  const tabs = document.getElementById("activityPeriodTabs");
  if (!tabs) return;
  tabs.replaceChildren();
  for (const p of activityPeriods.filter((x) => x.month === activityMonth)) {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = "actTab";
    tab.setAttribute("role", "tab");
    const selected = p.start === activityPeriodStart;
    tab.classList.toggle("active", selected);
    tab.setAttribute("aria-selected", String(selected));
    if (p.days.includes(isoLocalToday())) tab.classList.add("isToday");
    const wk = document.createElement("b");
    wk.textContent = `v.${p.week}`;
    const range = document.createElement("span");
    range.textContent = window.FlexaPeriods.periodRangeLabel(p);
    tab.append(wk, range);
    tab.addEventListener("click", () => {
      activityPeriodStart = p.start;
      renderActivityView();
    });
    tabs.appendChild(tab);
  }
}

function renderActivitySheet() {
  const sheet = document.getElementById("activitySheet");
  if (!sheet) return;
  sheet.replaceChildren();
  const period = selectedActivityPeriod();
  if (!period) return;

  const head = document.createElement("div");
  head.className = "actSheetHead";
  const titleWrap = document.createElement("div");
  titleWrap.className = "actSheetTitleWrap";
  const title = document.createElement("h3");
  title.className = "actSheetTitle";
  title.textContent = `Vecka ${period.week}`;
  const range = document.createElement("span");
  range.className = "actSheetRange";
  range.textContent = window.FlexaPeriods.periodRangeLabel(period);
  titleWrap.append(title, range);

  // Days taken in from the neighbouring week because of the month end
  if (period.extra.length > 0) {
    const nums = period.extra.map((iso) => Number(iso.slice(8)));
    const days = nums.length > 2 ? `${nums[0]}–${nums[nums.length - 1]}` : nums.join(" och ");
    const month = monthNamesSv[activityMonthOf(period.extra[0]) - 1].toLowerCase();
    const note = document.createElement("span");
    note.className = "actSheetNote";
    note.textContent = `Inkluderar ${days} ${month} på grund av månadsskiftet`;
    titleWrap.appendChild(note);
  }

  const onCall = document.createElement("label");
  onCall.className = "actOnCall";
  const cb = document.createElement("input");
  cb.type = "checkbox";
  const wKey = activityWeekKey(activityYear, period.week);
  cb.checked = beredskapsveckor.has(wKey);
  cb.addEventListener("change", () => {
    if (cb.checked) beredskapsveckor.add(wKey);
    else beredskapsveckor.delete(wKey);
    window.tids.setOnCallWeek(wKey, cb.checked);
    head.classList.toggle("isOnCall", cb.checked);
  });
  onCall.append(cb, document.createTextNode("Beredskapsvecka"));
  head.classList.toggle("isOnCall", cb.checked);

  head.append(titleWrap, onCall);
  const wrap = document.createElement("div");
  wrap.className = "activityTableWrap";
  wrap.appendChild(buildPeriodTable(period));
  sheet.append(head, wrap);
}

// The month of the selected period: hours per activity and what is left
function renderActivitySide() {
  const side = document.getElementById("activitySide");
  const period = selectedActivityPeriod();
  if (!side) return;
  side.replaceChildren();
  if (!period) return;

  const month = period.month;
  const prefix = `${activityYear}-${String(month).padStart(2, "0")}-`;
  let worked = 0;
  for (const [iso, h] of Object.entries(activityData?.dayTotals ?? {})) {
    if (iso.startsWith(prefix)) worked += h;
  }
  const perProject = new Map();
  let booked = 0;
  for (const x of activityData?.entries ?? []) {
    if (!x.date.startsWith(prefix)) continue;
    perProject.set(x.project_id, (perProject.get(x.project_id) ?? 0) + x.minutes / 60);
    booked += x.minutes / 60;
  }

  const card = document.createElement("div");
  card.className = "actSideCard";
  const h = document.createElement("div");
  h.className = "actSideTitle";
  h.textContent = `${monthNamesSv[month - 1]} ${activityYear}`;
  card.appendChild(h);

  const list = activityMonthList(month);
  if (list.length === 0) {
    const none = document.createElement("p");
    none.className = "actSideMuted";
    none.textContent = "Inga aktiviteter den här månaden.";
    card.appendChild(none);
  }
  for (const proj of list) {
    const hours = perProject.get(proj.id) ?? 0;
    const line = document.createElement("div");
    line.className = "actSideLine";
    const top = document.createElement("div");
    top.className = "actSideLineTop";
    const name = document.createElement("span");
    name.textContent = proj.name;
    name.title = proj.name;
    const val = document.createElement("b");
    val.textContent = fmtActivityHours(hours);
    top.append(name, val);
    const meter = document.createElement("div");
    meter.className = "actMeter";
    const fill = document.createElement("i");
    fill.style.width = `${worked > 0 ? Math.min(100, (hours / worked) * 100) : 0}%`;
    meter.appendChild(fill);
    line.append(top, meter);
    card.appendChild(line);
  }

  if (worked > 0) {
    const left = Math.max(0, worked - booked);
    const sum = document.createElement("div");
    sum.className = "actSideSum";
    const a = document.createElement("span");
    a.textContent = `Fördelat ${fmtActivityHours(booked)} av ${fmtActivityHours(worked)} h`;
    const b = document.createElement("span");
    b.className = left < 0.05 ? "actSideDone" : "actSideLeft";
    b.textContent = left < 0.05 ? "Klart" : `Kvar ${fmtActivityHours(left)}`;
    sum.append(a, b);
    card.appendChild(sum);
  }

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "actSideBtn";
  const prevName = monthNamesSv[(month + 10) % 12].toLowerCase();
  copyBtn.textContent = `Kopiera aktiviteter från ${prevName}`;
  copyBtn.title = `Lägger till aktivitetslistan från ${prevName}. Timmarna kopieras inte.`;
  copyBtn.addEventListener("click", () => copyPreviousMonthActivities(month));
  card.appendChild(copyBtn);

  side.appendChild(card);
}

// ── Month summary (read-only) ────────────────────────────────────────────────

const ICON_ON_CALL = ["M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3Z"];

function sumActivityHours(days, projectId) {
  const set = new Set(days);
  let total = 0;
  for (const x of activityData?.entries ?? []) {
    if (set.has(x.date) && (projectId == null || x.project_id === projectId)) {
      total += x.minutes / 60;
    }
  }
  return total;
}

function sumWorkedHours(days) {
  return days.reduce((t, iso) => t + (activityData?.dayTotals?.[iso] ?? 0), 0);
}

function openActivityPeriod(period) {
  activityViewMode = "week";
  activityMonth = period.month;
  activityPeriodStart = period.start;
  renderActivityView();
}

function buildMonthWeekHead(col) {
  const th = document.createElement("th");
  th.className = "actWeekHead";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "actWeekBtn";
  btn.title = "Öppna veckan";
  const wk = document.createElement("span");
  wk.className = "actDayName";
  wk.textContent = `v.${col.period.week}`;
  const range = document.createElement("span");
  range.className = "actDaySub";
  range.textContent = window.FlexaPeriods.periodRangeLabel({
    start: col.days[0],
    end: col.days[col.days.length - 1],
  });
  btn.append(wk, range);
  if (beredskapsveckor.has(activityWeekKey(activityYear, col.period.week))) {
    th.classList.add("isOnCall");
    const badge = document.createElement("span");
    badge.className = "actOnCallBadge";
    badge.append(activityIcon(ICON_ON_CALL), document.createTextNode("Beredskap"));
    btn.appendChild(badge);
  }
  if (col.days.includes(isoLocalToday())) th.classList.add("isToday");
  btn.addEventListener("click", () => openActivityPeriod(col.period));
  th.appendChild(btn);
  return th;
}

// One column per period in the month. Only the month's own days count, so the
// columns add up to the month total also when a whole week crosses the month end.
function buildActivityMonthTable(month) {
  const cols = activityPeriods
    .map((p) => ({ period: p, days: p.days.filter((iso) => activityMonthOf(iso) === month) }))
    .filter((c) => c.days.length > 0);
  const monthDays = cols.flatMap((c) => c.days);
  const allCols = [...cols.map((c) => c.days), monthDays];
  const projects = activityMonthList(month);

  const table = document.createElement("table");
  table.className = "activityTable activityMonthTable";

  const thead = document.createElement("thead");
  const hr = document.createElement("tr");
  const thName = document.createElement("th");
  thName.className = "colName";
  thName.textContent = "Aktivitet";
  hr.appendChild(thName);
  for (const c of cols) hr.appendChild(buildMonthWeekHead(c));
  const thTotal = document.createElement("th");
  thTotal.className = "colTotal";
  thTotal.textContent = "Månad";
  hr.appendChild(thTotal);
  thead.appendChild(hr);
  table.appendChild(thead);

  const addRow = (parent, label, className, fill) => {
    const row = document.createElement("tr");
    if (className) row.className = className;
    const td = document.createElement("td");
    td.className = "colName";
    const name = document.createElement("span");
    name.className = "projName";
    name.textContent = label;
    name.title = label;
    td.appendChild(name);
    row.appendChild(td);
    allCols.forEach((days, i) => {
      const cell = document.createElement("td");
      cell.className = i === allCols.length - 1 ? "colTotal" : "actMonthCell";
      fill(cell, days);
      row.appendChild(cell);
    });
    parent.appendChild(row);
  };

  const tbody = document.createElement("tbody");
  for (const proj of projects) {
    addRow(tbody, proj.name, "", (cell, days) => {
      const h = sumActivityHours(days, proj.id);
      cell.textContent = h > 0 ? fmtActivityHours(h) : "–";
    });
  }
  table.appendChild(tbody);

  const tfoot = document.createElement("tfoot");
  addRow(tfoot, "Fördelat", "actMonthFoot", (cell, days) => {
    cell.textContent = fmtActivityHours(sumActivityHours(days));
  });
  addRow(tfoot, "Arbetat", "actMonthFoot", (cell, days) => {
    cell.textContent = fmtActivityHours(sumWorkedHours(days));
  });
  addRow(tfoot, "Kvar", "actMonthFoot actMonthLeft", (cell, days) => {
    const worked = sumWorkedHours(days);
    const left = Math.max(0, worked - sumActivityHours(days));
    if (worked === 0) {
      cell.textContent = "–";
    } else if (left < 0.05) {
      cell.textContent = "Klart";
      cell.classList.add("actDone");
    } else {
      cell.textContent = fmtActivityHours(left);
      cell.classList.add("actPartial");
    }
  });
  table.appendChild(tfoot);
  return { table, hasProjects: projects.length > 0 };
}

function renderActivityMonth() {
  const sheet = document.getElementById("activitySheet");
  if (!sheet) return;
  sheet.replaceChildren();

  const head = document.createElement("div");
  head.className = "actSheetHead";
  const titleWrap = document.createElement("div");
  titleWrap.className = "actSheetTitleWrap";
  const title = document.createElement("h3");
  title.className = "actSheetTitle";
  title.textContent = `${monthNamesSv[activityMonth - 1]} ${activityYear}`;
  const sub = document.createElement("span");
  sub.className = "actSheetRange";
  sub.textContent = "Timmar per vecka. Klicka på en vecka för att ändra den.";
  titleWrap.append(title, sub);
  head.appendChild(titleWrap);

  const { table, hasProjects } = buildActivityMonthTable(activityMonth);
  const wrap = document.createElement("div");
  wrap.className = "activityTableWrap";
  wrap.appendChild(table);
  sheet.append(head, wrap);
  if (!hasProjects) {
    const empty = document.createElement("p");
    empty.className = "actMonthEmpty";
    const month = monthNamesSv[activityMonth - 1].toLowerCase();
    empty.textContent = `Inga aktiviteter i ${month}. Lägg till dem i veckovyn.`;
    sheet.appendChild(empty);
  }
}

function setActivityViewMode(mode) {
  if (mode === activityViewMode) return;
  activityViewMode = mode;
  if (mode === "week" && selectedActivityPeriod()?.month !== activityMonth) {
    activityPeriodStart = pickActivityPeriod(activityMonth, isoLocalToday())?.start ?? null;
  }
  renderActivityView();
}

function renderActivityView() {
  const label = document.getElementById("activityMonthLabel");
  if (label) label.textContent = `${monthNamesSv[activityMonth - 1]} ${activityYear}`;
  const monthMode = activityViewMode === "month";
  document.getElementById("activityViewWeek")?.classList.toggle("active", !monthMode);
  document.getElementById("activityViewMonth")?.classList.toggle("active", monthMode);
  document.getElementById("activityPeriodTabs")?.classList.toggle("hidden", monthMode);
  document.getElementById("activitySide")?.classList.toggle("hidden", monthMode);
  document.querySelector(".activityLayout")?.classList.toggle("monthMode", monthMode);
  if (monthMode) {
    renderActivityMonth();
    return;
  }
  renderActivityPeriodTabs();
  renderActivitySheet();
  renderActivitySide();
}

async function loadActivityData() {
  [activityData, activityAllProjects] = await Promise.all([
    window.tids.getActivityYear(activityYear),
    window.tids.listAllProjects(),
    loadBeredskapsveckor(),
  ]);
  activityMonthProjects = await Promise.all(
    Array.from({ length: 12 }, (_, i) => window.tids.listMonthProjects(activityYear, i + 1))
  );
  activityPeriods = window.FlexaPeriods.buildReportPeriods(activityYear, activityWeekMode, {
    yearEndPeriod: activityYearEndPeriod,
  });
  if (selectedActivityPeriod()?.month !== activityMonth) {
    activityPeriodStart = pickActivityPeriod(activityMonth, isoLocalToday())?.start ?? null;
  }
  renderActivityView();
}

async function openActivity() {
  switchView("activity");
  await loadActivityData();
}

async function changeActivityMonth(delta) {
  const d = new Date(activityYear, activityMonth - 1 + delta, 1);
  const yearChanged = d.getFullYear() !== activityYear;
  activityYear = d.getFullYear();
  activityMonth = d.getMonth() + 1;
  activityPeriodStart = null;
  if (yearChanged) {
    await loadActivityData();
    return;
  }
  activityPeriodStart = pickActivityPeriod(activityMonth, isoLocalToday())?.start ?? null;
  renderActivityView();
}

async function showActivityToday() {
  activityViewMode = "week";
  const today = isoLocalToday();
  const year = Number(today.slice(0, 4));
  activityMonth = Number(today.slice(5, 7));
  activityPeriodStart = null;
  if (year !== activityYear) {
    activityYear = year;
    await loadActivityData();
    return;
  }
  const period = activityPeriods.find((p) => p.days.includes(today));
  if (period) {
    activityMonth = period.month;
    activityPeriodStart = period.start;
  }
  renderActivityView();
}

init();
