// main/validate.js
// Checks for values that reach the main process from the window (IPC) or from
// an import file. The window only ever shows the app's own page, so these are
// a second line of defence: anything malformed is refused before it reaches
// the database or the file system.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;
const WEEK_RE = /^\d{4}-W\d{2}$/;
const SETTING_KEY_RE = /^(app|ui|defaults|balance|activity)\.[A-Za-z]+$/;
const VERSION_RE = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/;

const NAME_MAX = 100;
const NOTE_MAX = 2000;
const SETTING_VALUE_MAX = 10000;

const VALID_WORKPLACES = new Set(["office", "remote", "both"]);
const VALID_PASS_TYPES = new Set([
  "work",
  "overtime",
  "lunch",
  "sick",
  "vab",
  "parental",
  "vacation",
  "flexleave",
]);
const VALID_DAY_EXCEPTION_TYPES = new Set(["holiday", "halfday"]);

// A real calendar date, so 2026-02-30 is refused
function isDate(v) {
  if (typeof v !== "string" || !DATE_RE.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

function isTime(v) {
  if (typeof v !== "string" || !TIME_RE.test(v)) return false;
  const [h, m] = v.split(":").map(Number);
  return h <= 23 && m <= 59;
}

function isWeek(v) {
  if (typeof v !== "string" || !WEEK_RE.test(v)) return false;
  const w = Number(v.slice(6));
  return w >= 1 && w <= 54;
}

const isYear = (v) => Number.isInteger(v) && v >= 1900 && v <= 2200;
const isMonth = (v) => Number.isInteger(v) && v >= 1 && v <= 12;
const isId = (v) => Number.isInteger(v) && v > 0;
const isIntInRange = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const isName = (v) => typeof v === "string" && v.trim().length > 0 && v.length <= NAME_MAX;
const isNote = (v) => v == null || (typeof v === "string" && v.length <= NOTE_MAX);
const isSettingKey = (v) => typeof v === "string" && SETTING_KEY_RE.test(v);

// An app version such as 1.2.0
const isVersion = (v) => typeof v === "string" && VERSION_RE.test(v);

// Negative when version a is older than b, positive when newer, 0 when equal
function compareVersions(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

// Activity time is stored in minutes, at most a whole day per activity
const isActivityMinutes = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1440;

// An error with a message meant for the user, such as overlapping passes. It
// is expected, so the log records it as a short warning without a stack trace.
function userError(message) {
  const err = new Error(message);
  err.expected = true;
  return err;
}

// Throws a generic error for the window; the details are not needed there
function check(ok) {
  if (!ok) throw userError("Ogiltiga uppgifter.");
}

module.exports = {
  DATE_RE,
  TIME_RE,
  NAME_MAX,
  NOTE_MAX,
  SETTING_VALUE_MAX,
  VALID_WORKPLACES,
  VALID_PASS_TYPES,
  VALID_DAY_EXCEPTION_TYPES,
  isDate,
  isTime,
  isWeek,
  isYear,
  isMonth,
  isId,
  isIntInRange,
  isName,
  isNote,
  isSettingKey,
  isVersion,
  compareVersions,
  isActivityMinutes,
  userError,
  check,
};
