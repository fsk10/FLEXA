// Unit tests for the day calculation (main/calc.js). Run with: npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  computeDaySummary,
  timeToMinutes,
  endTimeToMinutes,
  rollYearConfig,
  repairedDaysPerYear,
  savedDaysAsDaysLeft,
} = require("../main/calc");

// The app's default working hours: 08:00-16:27 with 30 minutes lunch (7:57)
const SETTINGS = {
  fulldayStart: "08:00",
  fulldayEnd: "16:27",
  halfdayStart: "08:00",
  halfdayEnd: "11:57",
  lunchMinutes: 30,
};

const MONDAY = "2026-03-02";
const SATURDAY = "2026-03-07";
const pass = (type, start_time, end_time) => ({ type, start_time, end_time });
const day = (date, passes, exceptionType = null) =>
  computeDaySummary(date, passes, exceptionType, SETTINGS);

test("time strings convert to minutes, and an end time of 00:00 is midnight", () => {
  assert.equal(timeToMinutes("08:00"), 480);
  assert.equal(timeToMinutes("16:27"), 987);
  assert.equal(endTimeToMinutes("00:00"), 1440);
  assert.equal(endTimeToMinutes("16:27"), 987);
});

test("a normal working day gives no flex and deducts lunch automatically", () => {
  const r = day(MONDAY, [pass("work", "08:00", "16:27")]);
  assert.equal(r.dayType, "fullday");
  assert.equal(r.expectedWorkMinutes, 477);
  assert.equal(r.workMinutes, 477);
  assert.equal(r.lunchAutoApplied, 30);
  assert.equal(r.flexMinutes, 0);
});

test("working longer or shorter than expected gives positive or negative flex", () => {
  assert.equal(day(MONDAY, [pass("work", "08:00", "18:00")]).flexMinutes, 93);
  assert.equal(day(MONDAY, [pass("work", "09:30", "16:27")]).flexMinutes, -90);
});

test("an explicit lunch pass replaces the automatic lunch", () => {
  const r = day(MONDAY, [
    pass("work", "08:00", "12:00"),
    pass("lunch", "12:00", "12:45"),
    pass("work", "12:45", "16:42"),
  ]);
  assert.equal(r.lunchAutoApplied, 0);
  assert.equal(r.workMinutes, 477);
  assert.equal(r.flexMinutes, 0);
});

test("overtime after working hours is kept apart from flex", () => {
  const r = day(MONDAY, [pass("work", "08:00", "16:27"), pass("overtime", "17:00", "19:00")]);
  assert.equal(r.overtimeMinutes, 120);
  assert.equal(r.flexMinutes, 0);
  assert.equal(r.workedMinutes, 597);
});

test("an overtime pass inside working hours counts that part as work", () => {
  const r = day(MONDAY, [pass("overtime", "07:00", "09:00"), pass("work", "09:00", "16:27")]);
  assert.equal(r.overtimeMinutes, 60);
  assert.equal(r.workMinutes, 477);
});

test("all time on a weekend is overtime, also a pass that ends at midnight", () => {
  assert.equal(day(SATURDAY, [pass("overtime", "10:00", "12:00")]).overtimeMinutes, 120);
  const late = day(SATURDAY, [pass("overtime", "22:00", "00:00")]);
  assert.equal(late.dayType, "holiday");
  assert.equal(late.overtimeMinutes, 120);
  assert.equal(late.expectedWorkMinutes, 0);
});

test("a half day expects the half-day hours without lunch", () => {
  const r = day("2026-04-30", [pass("work", "08:00", "11:57")], "halfday");
  assert.equal(r.dayType, "halfday");
  assert.equal(r.expectedWorkMinutes, 237);
  assert.equal(r.lunchAutoApplied, 0);
  assert.equal(r.flexMinutes, 0);
});

test("a public holiday on a weekday expects no work", () => {
  const r = day("2026-04-03", [], "holiday");
  assert.equal(r.dayType, "holiday");
  assert.equal(r.expectedWorkMinutes, 0);
  assert.equal(r.flexMinutes, 0);
});

test("flex leave uses the whole day from the flex balance, vacation does not", () => {
  assert.equal(day(MONDAY, [{ type: "flexleave" }]).flexMinutes, -477);
  const vacation = day(MONDAY, [{ type: "vacation" }]);
  assert.equal(vacation.status, "vacation");
  assert.equal(vacation.flexMinutes, 0);
});

test("leave counts on working days and half days, not on free days", () => {
  const vacation = [pass("vacation", null, null)];
  assert.equal(day(MONDAY, vacation).leaveDay, "vacation");
  assert.equal(day(MONDAY, vacation, "halfday").leaveDay, "vacation");
  assert.equal(day(MONDAY, [pass("flexleave", null, null)]).leaveDay, "flexleave");

  // Still shown as registered, but it takes no day
  const weekend = day(SATURDAY, vacation);
  assert.equal(weekend.status, "vacation");
  assert.equal(weekend.leaveDay, null);
  assert.equal(day(MONDAY, vacation, "holiday").leaveDay, null);
  assert.equal(day(SATURDAY, [pass("flexleave", null, null)]).leaveDay, null);

  // A half day laid in on a weekend is a working day
  assert.equal(day(SATURDAY, vacation, "halfday").leaveDay, "vacation");
});

test("sickness for the whole day is a full-day absence without flex", () => {
  const r = day(MONDAY, [pass("sick", "08:00", "16:27")]);
  assert.equal(r.status, "sick");
  assert.equal(r.isFullDaySick, true);
  assert.equal(r.flexMinutes, 0);
});

test("sickness for part of the day fills the rest of it", () => {
  const r = day(MONDAY, [pass("work", "08:00", "12:00"), pass("sick", "12:00", "16:27")]);
  assert.equal(r.status, "workday");
  assert.equal(r.sickMinutes, 267);
  assert.equal(r.flexMinutes, 0);
});

test("a weekday without registrations gives no flex", () => {
  const r = day(MONDAY, []);
  assert.equal(r.workedMinutes, 0);
  assert.equal(r.flexMinutes, 0);
});

test("a year without settings carries on from the year before, with its unused vacation", () => {
  const base = {
    year: 2026,
    fullday_start: "07:00",
    fullday_end: "15:30",
    lunch_minutes: 30,
    vacation_days_per_year: 35,
    vacation_days_carryover: 30,
  };
  const used = { 2026: 5, 2027: 100 };
  const usedDays = (y) => used[y] ?? 0;

  const next = rollYearConfig(base, 2027, usedDays);
  assert.equal(next.year, 2027);
  assert.equal(next.fullday_start, "07:00");
  assert.equal(next.vacation_days_per_year, 35);
  assert.equal(next.vacation_days_carryover, 60);

  // More days taken than there were: nothing is carried on, never a negative number
  const after = rollYearConfig(base, 2028, usedDays);
  assert.equal(after.vacation_days_carryover, 0);
  assert.equal(after.vacation_days_per_year, 35);

  // Years in between are rolled through: 0 from 2027, then 35 unused in 2028
  assert.equal(rollYearConfig(base, 2029, usedDays).vacation_days_carryover, 35);
  assert.equal(base.vacation_days_carryover, 30);
});

test("days per year reset to the default by 1.0.0 are taken from the year before", () => {
  assert.equal(repairedDaysPerYear(25, 35, 25), 35);
  // Another number than the default was set by the user
  assert.equal(repairedDaysPerYear(30, 35, 25), null);
  // The default both years is what the user has
  assert.equal(repairedDaysPerYear(25, 25, 25), null);
  // A year or the year before it without settings
  assert.equal(repairedDaysPerYear(undefined, 35, 25), null);
  assert.equal(repairedDaysPerYear(25, undefined, 25), null);
});

const yearRow = (perYear, carryover) => ({
  vacation_days_per_year: perYear,
  vacation_days_carryover: carryover,
});

test("saved days from 1.0.0 become the days left to take that year", () => {
  // 35 a year and 10 saved, nothing registered: 10 left instead of 45
  const r = savedDaysAsDaysLeft(yearRow(35, 10), null, 0, 0, 25);
  assert.deepEqual(r, { left: 10, firstCarryover: -25, nextCarryover: null, nextPerYear: 35 });
  assert.equal(35 + r.firstCarryover - 0, 10);

  // Days registered before the upgrade are taken as included in the number given
  const used = savedDaysAsDaysLeft(yearRow(35, 10), null, 3, 3, 25);
  assert.equal(35 + used.firstCarryover - 3, 10);

  // No saved days: nothing is left of the year
  assert.equal(savedDaysAsDaysLeft(yearRow(30, 0), null, 0, 0, 25).firstCarryover, -30);
});

test("the year after is put right too when 1.0.0 has rolled the days on to it", () => {
  // 1.0.0 made the next year with 25 a year and 35 + 10 - 2 rolled on
  const r = savedDaysAsDaysLeft(yearRow(35, 10), yearRow(25, 43), 2, 2, 25);
  assert.deepEqual(r, { left: 10, firstCarryover: -23, nextCarryover: 10, nextPerYear: 35 });

  // The user has 25 a year: nothing to repair in the days per year
  assert.equal(savedDaysAsDaysLeft(yearRow(25, 5), yearRow(25, 30), 0, 0, 25).nextPerYear, 25);

  // 1.0.0 counted every vacation pass, this version not those on free days
  assert.equal(savedDaysAsDaysLeft(yearRow(35, 10), yearRow(25, 42), 2, 3, 25).nextCarryover, 10);

  // The next year holds something else than 1.0.0 rolled on: left alone
  assert.equal(savedDaysAsDaysLeft(yearRow(35, 10), yearRow(35, 0), 0, 0, 25), null);
});
