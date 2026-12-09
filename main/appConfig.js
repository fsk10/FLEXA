// main/appConfig.js
// Global configuration defaults for the app (not user-specific).
// User-editable settings will be stored in SQLite.

// Zoom is out-only (100 % ceiling, 80 % floor) and scales the page content
// only. The sidebar and nav bar keep their size, so only the content part of
// the window minimum shrinks with it.
const ZOOM_MIN = 80;
const ZOOM_MAX = 100;
const WINDOW_MIN = {
  chromeW: 254, // sidebar + paddings
  contentW: 1260, // 1514 total at 100 %
  chromeH: 82, // month nav bar + body padding
  contentH: 839, // 921 total at 100 %
};

function clampZoom(percent) {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(Number(percent) || ZOOM_MAX)));
}

function zoomedMinSize(percent) {
  const factor = clampZoom(percent) / 100;
  return {
    width: Math.round(WINDOW_MIN.chromeW + WINDOW_MIN.contentW * factor),
    height: Math.round(WINDOW_MIN.chromeH + WINDOW_MIN.contentH * factor),
  };
}

module.exports = {
  ZOOM_MAX,
  clampZoom,
  zoomedMinSize,

  // Default working hours (can be overridden by user settings in DB)
  defaults: {
    fulldayStart: "08:00",
    fulldayEnd: "16:27",
    halfdayStart: "08:00",
    halfdayEnd: "11:57",
    lunchMinutes: 30,

    vacationDaysPerYear: 25,
    workplaceDefault: "office", // "office" | "remote" | "both"
    officeTargetPercent: 51, // share of workdays at the office, 0 = no target
  },
};
