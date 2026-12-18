// Unit tests for the input checks in the main process (main/validate.js). Run with: npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const v = require("../main/validate");

test("dates must be real calendar dates in YYYY-MM-DD form", () => {
  assert.ok(v.isDate("2026-02-28"));
  assert.ok(v.isDate("2028-02-29"));
  assert.ok(!v.isDate("2026-02-29"));
  assert.ok(!v.isDate("2026-13-01"));
  assert.ok(!v.isDate("2026-1-1"));
  assert.ok(!v.isDate("../../2026-01-01"));
  assert.ok(!v.isDate(20260101));
  assert.ok(!v.isDate(null));
});

test("times must be HH:MM within one day", () => {
  assert.ok(v.isTime("00:00"));
  assert.ok(v.isTime("23:59"));
  assert.ok(!v.isTime("24:00"));
  assert.ok(!v.isTime("08:60"));
  assert.ok(!v.isTime("8:00"));
  assert.ok(!v.isTime(""));
});

test("weeks must be ISO weeks like 2026-W03", () => {
  assert.ok(v.isWeek("2026-W03"));
  assert.ok(v.isWeek("2026-W54"));
  assert.ok(!v.isWeek("2026-W00"));
  assert.ok(!v.isWeek("2026-W55"));
  assert.ok(!v.isWeek("2026-3"));
});

test("years, months and ids are whole numbers in range", () => {
  assert.ok(v.isYear(2026));
  assert.ok(!v.isYear("2026"));
  assert.ok(!v.isYear(2026.5));
  assert.ok(v.isMonth(12));
  assert.ok(!v.isMonth(13));
  assert.ok(v.isId(1));
  assert.ok(!v.isId(0));
  assert.ok(!v.isId(-1));
});

test("names need text and have a maximum length", () => {
  assert.ok(v.isName("Kundprojekt"));
  assert.ok(!v.isName("   "));
  assert.ok(!v.isName("x".repeat(v.NAME_MAX + 1)));
  assert.ok(!v.isName(42));
});

test("notes may be empty but not too long", () => {
  assert.ok(v.isNote(null));
  assert.ok(v.isNote(""));
  assert.ok(!v.isNote("x".repeat(v.NOTE_MAX + 1)));
});

test("setting keys must belong to a known group", () => {
  assert.ok(v.isSettingKey("ui.themeId"));
  assert.ok(v.isSettingKey("activity.weekMode"));
  assert.ok(!v.isSettingKey("__proto__"));
  assert.ok(!v.isSettingKey("ui.theme Id"));
  assert.ok(!v.isSettingKey("evil.key"));
});

test("activity time is at most one day", () => {
  assert.ok(v.isActivityMinutes(0));
  assert.ok(v.isActivityMinutes(90));
  assert.ok(!v.isActivityMinutes(1441));
  assert.ok(!v.isActivityMinutes(Number.NaN));
  assert.ok(!v.isActivityMinutes("60"));
});

test("check throws a general error for invalid input", () => {
  assert.doesNotThrow(() => v.check(true));
  assert.throws(() => v.check(false), /Ogiltiga uppgifter/);
});

test("app versions have three numeric parts and compare part by part", () => {
  assert.ok(v.isVersion("1.2.0"));
  assert.ok(v.isVersion("10.0.12"));
  assert.ok(!v.isVersion("1.2"));
  assert.ok(!v.isVersion("1.2.0-beta"));
  assert.ok(!v.isVersion("v1.2.0"));
  assert.ok(!v.isVersion(120));
  assert.ok(!v.isVersion(null));

  assert.equal(v.compareVersions("1.1.0", "1.1.0"), 0);
  assert.ok(v.compareVersions("1.2.0", "1.1.9") > 0);
  assert.ok(v.compareVersions("1.1.0", "1.2.0") < 0);
  assert.ok(v.compareVersions("1.10.0", "1.9.0") > 0);
  assert.ok(v.compareVersions("2.0.0", "1.99.99") > 0);
  assert.ok(v.compareVersions("1.0.1", "1.0.10") < 0);
});
