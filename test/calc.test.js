// Unit tests for the day calculation (main/calc.js). Run with: npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const { computeDaySummary, timeToMinutes, endTimeToMinutes } = require("../main/calc");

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
