// Unit tests for the week split in Aktiviteter (renderer/periods.js). Run with: npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const { buildReportPeriods, periodRangeLabel } = require("../renderer/periods");

const YEAR_END = { yearEndPeriod: true };
// "start..end" of each period with the given week number, joined with " | "
const ranges = (periods, week) =>
  periods
    .filter((p) => p.week === week)
    .map((p) => `${p.start}..${p.end}`)
    .join(" | ");

test("every day of the year belongs to exactly one period", () => {
  for (const year of [2024, 2025, 2026, 2027]) {
    for (const mode of ["report", "month", "week"]) {
      const days = buildReportPeriods(year, mode, YEAR_END).flatMap((p) => p.days);
      const length = year % 4 === 0 ? 366 : 365;
      assert.equal(days.length, length, `${year} ${mode}`);
      assert.equal(new Set(days).size, length, `${year} ${mode}`);
    }
  }
});

test("joining short parts: periods never cross a month end", () => {
  const periods = buildReportPeriods(2026, "report");
  assert.ok(periods.every((p) => p.months.length === 1));
});

test("one or two weekdays at a month end join the week before", () => {
  const p = buildReportPeriods(2026, "report");
  assert.equal(ranges(p, 13), "2026-03-23..2026-03-31"); // Mon 30 and Tue 31 March
  assert.equal(ranges(p, 48), "2026-11-23..2026-11-30"); // Mon 30 November
  assert.deepEqual(p.find((x) => x.week === 13).extra, ["2026-03-30", "2026-03-31"]);
});

test("one or two weekdays at a month start join the week after", () => {
  const p = buildReportPeriods(2026, "report");
  assert.equal(ranges(p, 41), "2026-10-01..2026-10-11"); // Thu 1 to Sun 4 October
  assert.equal(ranges(p, 19), "2026-05-01..2026-05-10"); // Fri 1 to Sun 3 May
});

test("three or more weekdays stay a period of their own", () => {
  const p = buildReportPeriods(2026, "report");
  assert.equal(ranges(p, 40), "2026-09-28..2026-09-30"); // Mon to Wed
  assert.equal(ranges(p, 14), "2026-04-01..2026-04-05"); // Wed to Sun
});

test("a part with only weekend days joins the next period", () => {
  const p = buildReportPeriods(2026, "report");
  assert.equal(ranges(p, 6), "2026-02-01..2026-02-08"); // Sun 1 February
  assert.deepEqual(p.find((x) => x.week === 6).extra, ["2026-02-01"]);
});

test("31 December can be a period of its own after the year's last week", () => {
  assert.equal(ranges(buildReportPeriods(2025, "report", YEAR_END), 53), "2025-12-31..2025-12-31");
  assert.equal(ranges(buildReportPeriods(2025, "report", YEAR_END), 52), "2025-12-22..2025-12-30");
  // 2026 has an ISO week 53, so 31 December becomes week 54
  const y2026 = buildReportPeriods(2026, "report", YEAR_END);
  assert.equal(ranges(y2026, 53), "2026-12-28..2026-12-30");
  assert.equal(ranges(y2026, 54), "2026-12-31..2026-12-31");
  // Without the option it follows its week
  assert.equal(ranges(buildReportPeriods(2025, "report"), 52), "2025-12-22..2025-12-31");
});

test("the January part of a week that started in December stands alone", () => {
  assert.equal(ranges(buildReportPeriods(2026, "report"), 1), "2026-01-01..2026-01-04");
});

test("splitting always gives both parts of a week across a month end", () => {
  const p = buildReportPeriods(2026, "month");
  assert.equal(ranges(p, 48), "2026-11-23..2026-11-29");
  assert.equal(ranges(p, 49), "2026-11-30..2026-11-30 | 2026-12-01..2026-12-06");
});

test("whole weeks run Monday to Sunday and belong to the month of their Thursday", () => {
  const p = buildReportPeriods(2026, "week");
  assert.equal(ranges(p, 49), "2026-11-30..2026-12-06");
  assert.equal(p.find((x) => x.week === 49).month, 12);
});

test("an unknown mode falls back to joining short parts", () => {
  assert.deepEqual(buildReportPeriods(2026, "nonsense"), buildReportPeriods(2026, "report"));
});

test("date ranges are written in Swedish", () => {
  assert.equal(periodRangeLabel({ start: "2026-11-23", end: "2026-11-30" }), "23–30 nov");
  assert.equal(periodRangeLabel({ start: "2026-11-30", end: "2026-12-06" }), "30 nov–6 dec");
  assert.equal(periodRangeLabel({ start: "2026-12-31", end: "2026-12-31" }), "31 dec");
});
