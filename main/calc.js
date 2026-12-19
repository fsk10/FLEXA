// main/calc.js
// Calculation engine for daily/monthly totals.

const FULL_DAY_TYPES = new Set(["vacation", "flexleave"]); // no times

function timeToMinutes(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

// An end time of 00:00 means midnight at the end of the day, so a pass
// 22:00 to 00:00 lasts two hours.
function endTimeToMinutes(hhmm) {
  const m = timeToMinutes(hhmm);
  return m === 0 ? 24 * 60 : m;
}

function minutesBetween(startHHMM, endHHMM) {
  return endTimeToMinutes(endHHMM) - timeToMinutes(startHHMM);
}

function clampMin0(n) {
  return n < 0 ? 0 : n;
}

/**
 * Day type logic:
 * - weekend => holiday-like day (expected = 0)
 * - day_exception.type = holiday => expected = 0
 * - day_exception.type = halfday => expected = halfday duration (no lunch)
 * - otherwise weekday => expected = fullday duration minus lunchMinutes
 */
function getDayType(isoDate, exceptionType) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const jsDay = new Date(y, m - 1, d).getDay(); // Sun=0 .. Sat=6
  const isWeekend = jsDay === 0 || jsDay === 6;

  if (exceptionType === "holiday") return "holiday";
  if (exceptionType === "halfday") return "halfday";
  if (isWeekend) return "holiday";
  return "fullday";
}

function computeExpectedWorkMinutes(dayType, settings) {
  const lunch = Number(settings.lunchMinutes);

  if (dayType === "holiday") return 0;

  if (dayType === "halfday") {
    const start = timeToMinutes(settings.halfdayStart);
    const end = timeToMinutes(settings.halfdayEnd);
    return clampMin0(end - start);
  }

  // fullday
  const start = timeToMinutes(settings.fulldayStart);
  const end = timeToMinutes(settings.fulldayEnd);
  const fullday = clampMin0(end - start);
  return clampMin0(fullday - lunch);
}

/**
 * For weekday day types, overtime only counts outside normal working hours,
 * before the normal start or after the normal end. The part inside counts as work.
 * - fullday => settings.fulldayStart to settings.fulldayEnd
 * - halfday => settings.halfdayStart to settings.halfdayEnd
 * For holiday => all overtime counts as overtime.
 */
function splitOvertimeIntoWorkAndOvertime(dayType, startHHMM, endHHMM, settings) {
  const s = timeToMinutes(startHHMM);
  const e = endTimeToMinutes(endHHMM);
  const dur = e - s;

  if (dur <= 0) return { asWork: 0, asOvertime: 0 };

  // Holiday: all counted as overtime
  if (dayType === "holiday") {
    return { asWork: 0, asOvertime: dur };
  }

  const normalStart =
    dayType === "halfday"
      ? timeToMinutes(settings.halfdayStart)
      : timeToMinutes(settings.fulldayStart);
  const normalEnd =
    dayType === "halfday" ? timeToMinutes(settings.halfdayEnd) : timeToMinutes(settings.fulldayEnd);

  const workPart = Math.max(0, Math.min(e, normalEnd) - Math.max(s, normalStart));
  const overtimePart = dur - workPart;

  return { asWork: workPart, asOvertime: overtimePart };
}

function computeDaySummary(isoDate, passes, exceptionType, settings) {
  const dayType = getDayType(isoDate, exceptionType);

  // Full-day types (no times). If present, the day is "occupied" by that type.
  // Special case: flexleave should consume expected minutes as negative flex.
  const fullDay = (passes ?? []).find((p) => FULL_DAY_TYPES.has(p.type));
  if (fullDay) {
    // Leave on a free day (weekend or public holiday) takes no day: it is
    // shown as registered, but leaveDay, which is what gets counted, is empty.
    const leaveDay = dayType === "holiday" ? null : fullDay.type;

    if (fullDay.type === "flexleave") {
      const expected = computeExpectedWorkMinutes(dayType, settings);
      return {
        isoDate,
        dayType,
        status: "flexleave",
        leaveDay,
        expectedWorkMinutes: expected,
        workMinutes: 0,
        overtimeMinutes: 0,
        workedMinutes: 0,
        flexMinutes: -expected,
        lunchAutoApplied: 0,
        vabMinutes: 0,
        sickMinutes: 0,
        parentalMinutes: 0,
        isFullDayVab: false,
        isFullDaySick: false,
        isFullDayParental: false,
      };
    }

    // vacation
    return {
      isoDate,
      dayType,
      status: fullDay.type, // "vacation"
      leaveDay,
      expectedWorkMinutes: 0,
      workMinutes: 0,
      overtimeMinutes: 0,
      workedMinutes: 0,
      flexMinutes: 0,
      lunchAutoApplied: 0,
      vabMinutes: 0,
      sickMinutes: 0,
      parentalMinutes: 0,
      isFullDayVab: false,
      isFullDaySick: false,
      isFullDayParental: false,
    };
  }

  const expectedWorkMinutes = computeExpectedWorkMinutes(dayType, settings);

  let workMinutes = 0;
  let overtimeMinutes = 0;
  let lunchMinutesExplicit = 0;

  // Absence minutes (time-based)
  let vabMinutes = 0;
  let sickMinutes = 0;
  let parentalMinutes = 0;

  for (const p of passes ?? []) {
    // time-based only
    if (!p.start_time || !p.end_time) continue;

    const dur = minutesBetween(p.start_time, p.end_time);
    if (dur <= 0) continue;

    if (p.type === "work") {
      workMinutes += dur;
    } else if (p.type === "overtime") {
      const split = splitOvertimeIntoWorkAndOvertime(dayType, p.start_time, p.end_time, settings);
      workMinutes += split.asWork;
      overtimeMinutes += split.asOvertime;
    } else if (p.type === "lunch") {
      if (dayType === "holiday") {
        // On holidays and weekends all presence counts, so a lunch pass that
        // documents a break does not reduce flex. Count it as worked time.
        workMinutes += dur;
      } else {
        // On workdays: track to suppress auto-lunch deduction (fullday only).
        lunchMinutesExplicit += dur;
      }
    } else if (p.type === "vab") {
      vabMinutes += dur;
    } else if (p.type === "sick") {
      sickMinutes += dur;
    } else if (p.type === "parental") {
      parentalMinutes += dur;
    }
  }

  // Lunch handling (only relevant if there is work/overtime)
  let lunchAutoApplied = 0;
  if (dayType === "fullday") {
    const defaultLunch = Number(settings.lunchMinutes);
    const hasExplicitLunch = lunchMinutesExplicit > 0;

    if (!hasExplicitLunch && defaultLunch > 0 && workMinutes + overtimeMinutes > 0) {
      lunchAutoApplied = Math.min(defaultLunch, workMinutes);
      workMinutes -= lunchAutoApplied;
    }
  }

  const hasAnyEntries =
    workMinutes + overtimeMinutes + vabMinutes + sickMinutes + parentalMinutes > 0;

  if (!hasAnyEntries) {
    return {
      isoDate,
      dayType,
      status: "workday",
      expectedWorkMinutes,
      workMinutes: 0,
      overtimeMinutes: 0,
      workedMinutes: 0,
      flexMinutes: 0,
      lunchAutoApplied: 0,
      vabMinutes: 0,
      sickMinutes: 0,
      parentalMinutes: 0,
      isFullDayVab: false,
      isFullDaySick: false,
      isFullDayParental: false,
    };
  }

  const workedMinutes = clampMin0(workMinutes + overtimeMinutes);

  // Flex: sick/vab/parental minutes reduce the expected work requirement,
  // since hours spent absent cannot be expected to be worked.
  const absenceMinutes = sickMinutes + vabMinutes + parentalMinutes;
  const effectiveExpected = Math.max(0, expectedWorkMinutes - absenceMinutes);
  const flexMinutes = workedMinutes > 0 ? workMinutes - effectiveExpected : 0;

  // Full day vs part day for VAB, sick and parental leave:
  // full day = no work or overtime, and the absence covers expectedWorkMinutes.
  // part day = absence mixed with work, or not covering the expected minutes.
  const hasAnyWorkOrOt = workMinutes + overtimeMinutes > 0;

  const isFullDaySick = !hasAnyWorkOrOt && sickMinutes > 0 && sickMinutes >= expectedWorkMinutes;

  const isFullDayVab = !hasAnyWorkOrOt && vabMinutes > 0 && vabMinutes >= expectedWorkMinutes;

  const isFullDayParental =
    !hasAnyWorkOrOt && parentalMinutes > 0 && parentalMinutes >= expectedWorkMinutes;

  // A full-day absence gets its own status. A part day stays "workday", and the
  // absence minutes are passed on for the calendar's chip and icon.
  let status = "workday";
  if (isFullDaySick) status = "sick";
  else if (isFullDayVab) status = "vab";
  else if (isFullDayParental) status = "parental";

  return {
    isoDate,
    dayType,
    status,
    expectedWorkMinutes,
    workMinutes,
    overtimeMinutes,
    workedMinutes,
    flexMinutes,
    lunchAutoApplied,
    vabMinutes,
    sickMinutes,
    parentalMinutes,
    isFullDayVab,
    isFullDaySick,
    isFullDayParental,
  };
}

// What a year without stored settings starts with, given the nearest earlier
// year that has them: the same working hours and vacation days per year, plus
// the vacation days left over. Years in between are rolled through one by one.
// usedDays(year) gives the vacation days taken that year.
function rollYearConfig(base, year, usedDays) {
  let cfg = base;
  for (let y = base.year + 1; y <= year; y++) {
    const left = cfg.vacation_days_per_year + cfg.vacation_days_carryover - usedDays(y - 1);
    cfg = { ...cfg, year: y, vacation_days_carryover: Math.max(0, left) };
  }
  return cfg;
}

// FLEXA 1.0.0 gave every new year the app's default vacation days per year,
// whatever the year before had. Given the days per year of a year and of the
// year before it, this returns the number to put back, or null when the year
// does not look like that fault: it has another number than the default, or
// the year before had the default too.
function repairedDaysPerYear(current, previous, defaultDays) {
  if (current == null || previous == null) return null;
  return current === defaultDays && previous !== defaultDays ? previous : null;
}

// FLEXA 1.0.0 asked for "saved days" on top of the year's own days. It came
// out in December, and those who started with it then gave the days they had
// left to take, so the year showed its own days on top of them. This reads
// the saved days as the days left instead.
// `first` is the settings of the year 1.0.0 was set up in and `next` those of
// the year after, if 1.0.0 has rolled the days on to it. `used` is the
// vacation days counted in the first year, `usedOld` the same the way 1.0.0
// counted them. Returns the values to store, or null when the next year does
// not hold what 1.0.0 rolled on to it (it has been changed since).
function savedDaysAsDaysLeft(first, next, used, usedOld, defaultDays) {
  const perYear = first.vacation_days_per_year;
  const left = first.vacation_days_carryover;
  const result = {
    left,
    firstCarryover: left - perYear + used,
    nextCarryover: null,
    nextPerYear: perYear,
  };
  if (!next) return result;

  if (next.vacation_days_carryover !== Math.max(0, perYear + left - usedOld)) return null;
  result.nextCarryover = left;
  result.nextPerYear =
    repairedDaysPerYear(next.vacation_days_per_year, perYear, defaultDays) ??
    next.vacation_days_per_year;
  return result;
}

module.exports = {
  computeDaySummary,
  getDayType,
  repairedDaysPerYear,
  savedDaysAsDaysLeft,
  rollYearConfig,
  timeToMinutes,
  endTimeToMinutes,
};
