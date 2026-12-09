/* global module */
// Report periods for the activity week sheet.
//
// A year is split into the periods time is reported in, built from ISO weeks
// (Monday to Sunday). The mode decides what happens to a week that crosses a
// month end:
//   "report" - the week is split at the month end, and a part with at most
//              REPORT_MERGE_MAX_WEEKDAYS weekdays joins the neighbouring week
//              in the same month: a month-end part the week before it, a
//              month-start part the week after it. This is how many time reports
//              handle e.g. Monday 30 November (reported in week 48) and
//              Thursday 1 to Sunday 4 October (reported in week 41).
//              At the year end the period code holds the year (202552,
//              202601): December days that belong to week 1 of the next year
//              join the week before, and a January part that keeps its week
//              code stands alone (1-4 Jan 2026 is 202601). With the option
//              yearEndPeriod, 31 December is a period of its own with the
//              week number after the year's last week (2025: 22-30 Dec is
//              202552, 31 Dec is 202553; 2026: 28-30 Dec is 202653, 31 Dec is
//              202654). Some time reports keep that week open for
//              corrections before the year is closed.
//   "month"  - the week is split at the month end and both parts are periods.
//   "week"   - whole weeks, never split.
// In the split modes a part that only holds weekend days joins the next period
// in the same month. Periods never reach outside the year. `extra` lists the
// days a period took in from another week.
(() => {
  const REPORT_MERGE_MAX_WEEKDAYS = 2;
  const MODES = ["report", "month", "week"];
  const MONTHS_SHORT = [
    "jan",
    "feb",
    "mar",
    "apr",
    "maj",
    "jun",
    "jul",
    "aug",
    "sep",
    "okt",
    "nov",
    "dec",
  ];

  const pad = (n) => String(n).padStart(2, "0");
  const isoOf = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const dateOf = (iso) => new Date(`${iso}T00:00:00Z`);
  const weekday = (iso) => dateOf(iso).getUTCDay() || 7; // 1 = Monday ... 7 = Sunday
  const monthOf = (iso) => Number(iso.slice(5, 7));
  const weekdayCount = (days) => days.filter((iso) => weekday(iso) <= 5).length;

  function isoWeek(d) {
    const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
    const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    return Math.ceil(((t - yearStart) / 86400000 + 1) / 7);
  }

  function buildReportPeriods(year, mode = "report", { yearEndPeriod = false } = {}) {
    if (!MODES.includes(mode)) mode = "report";
    const split = mode !== "week";

    // Consecutive days that share an ISO week (and a month when splitting)
    let parts = [];
    const d = new Date(Date.UTC(year, 0, 1));
    while (d.getUTCFullYear() === year) {
      const iso = isoOf(d);
      const week = isoWeek(d);
      const last = parts[parts.length - 1];
      if (last && last.week === week && (!split || monthOf(last.days[0]) === monthOf(iso))) {
        last.days.push(iso);
      } else {
        parts.push({ week, days: [iso], extra: [] });
      }
      d.setUTCDate(d.getUTCDate() + 1);
    }

    if (split) {
      // A weekend-only part (e.g. Sunday 1 February) joins the next period
      const joined = [];
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        const next = parts[i + 1];
        const weekendOnly = p.days.every((iso) => weekday(iso) >= 6);
        if (weekendOnly && next && monthOf(next.days[0]) === monthOf(p.days[0])) {
          next.days.unshift(...p.days);
          next.extra.unshift(...p.days);
        } else {
          joined.push(p);
        }
      }
      parts = joined;
    }

    if (mode === "report") {
      // A short split part joins the neighbouring week in the same month: at
      // the month end the week before (Mon 30 Nov into week 48), at the month
      // start the week after (Thu 1 to Sun 4 Oct into week 41)
      const sameMonth = (a, b) => a && b && monthOf(a.days[0]) === monthOf(b.days[0]);
      const isShort = (p) => p.days.length < 7 && weekdayCount(p.days) <= REPORT_MERGE_MAX_WEEKDAYS;
      // The ISO week of the part belongs to the next or the previous year
      const otherYear = (p) =>
        (monthOf(p.days[0]) === 12 && p.week === 1) || (monthOf(p.days[0]) === 1 && p.week >= 52);
      // The part keeps a week whose other part lies in the other year
      const yearEdge = (p) =>
        p.days.length < 7 &&
        (p.days[0].endsWith("-01-01") || p.days[p.days.length - 1].endsWith("-12-31"));
      const merged = [];
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        const prev = merged[merged.length - 1];
        const next = parts[i + 1];
        const monthEnd = weekday(p.days[0]) === 1;
        const monthStart = weekday(p.days[p.days.length - 1]) === 7;
        const join = otherYear(p) || (isShort(p) && !yearEdge(p));
        if (join && monthEnd && sameMonth(prev, p) && prev.week !== p.week) {
          prev.days.push(...p.days);
          prev.extra.push(...p.days);
        } else if (join && monthStart && sameMonth(next, p) && next.week !== p.week) {
          next.days.unshift(...p.days);
          next.extra.unshift(...p.days);
        } else {
          merged.push(p);
        }
      }
      parts = merged;

      const last = parts[parts.length - 1];
      const dec31 = `${year}-12-31`;
      if (yearEndPeriod && last.days.length > 1) {
        last.days.pop();
        last.extra = last.extra.filter((iso) => iso !== dec31);
        parts.push({ week: last.week + 1, days: [dec31], extra: [] });
      }
    }

    return parts.map((p) => {
      const months = [...new Set(p.days.map(monthOf))];
      // A whole week belongs to the month of its Thursday (or of its first
      // day when the Thursday falls outside the year)
      const thursday = p.days.find((iso) => weekday(iso) === 4) ?? p.days[0];
      return {
        week: p.week,
        start: p.days[0],
        end: p.days[p.days.length - 1],
        days: p.days,
        extra: p.extra,
        months,
        month: months.length === 1 ? months[0] : monthOf(thursday),
      };
    });
  }

  // "23–30 nov", or "30 nov–6 dec" across a month end
  function periodRangeLabel(p) {
    const [sm, sd] = [monthOf(p.start), Number(p.start.slice(8))];
    const [em, ed] = [monthOf(p.end), Number(p.end.slice(8))];
    if (sm === em) {
      return sd === ed ? `${sd} ${MONTHS_SHORT[sm - 1]}` : `${sd}–${ed} ${MONTHS_SHORT[em - 1]}`;
    }
    return `${sd} ${MONTHS_SHORT[sm - 1]}–${ed} ${MONTHS_SHORT[em - 1]}`;
  }

  const api = { REPORT_MERGE_MAX_WEEKDAYS, MODES, buildReportPeriods, periodRangeLabel };
  if (typeof window !== "undefined") window.FlexaPeriods = api;
  if (typeof module !== "undefined") module.exports = api;
})();
