// preload/preload.js
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("tids", {
  getAppInfo: () => ipcRenderer.invoke("app:getInfo"),
  fitToScreen: (opts) => ipcRenderer.invoke("window:fitToScreen", opts),
  setZoom: (percent) => ipcRenderer.invoke("window:setZoom", percent),
  getSetting: (key) => ipcRenderer.invoke("settings:get", key),
  setSetting: (key, value) => ipcRenderer.invoke("settings:set", { key, value }),
  getDay: (isoDate) => ipcRenderer.invoke("day:get", isoDate),
  saveDay: (payload) => ipcRenderer.invoke("day:save", payload),
  listYearsWithData: () => ipcRenderer.invoke("stats:listYearsWithData"),
  getMonthSummaries: (year, month) => ipcRenderer.invoke("month:getSummaries", year, month),
  getCumulativeFlex: (year, month) => ipcRenderer.invoke("month:getCumulativeFlex", year, month),
  getYearConfig: (year) => ipcRenderer.invoke("yearConfig:get", year),
  setYearConfig: (year, data) => ipcRenderer.invoke("yearConfig:set", year, data),
  getYearSummary: (year) => ipcRenderer.invoke("year:getSummary", year),
  dayExceptions: {
    list: (year) => ipcRenderer.invoke("dayException:list", year),
    listYears: () => ipcRenderer.invoke("dayException:listYears"),
    upsert: (date, name, type) => ipcRenderer.invoke("dayException:upsert", date, name, type),
    delete: (date) => ipcRenderer.invoke("dayException:delete", date),
  },
  listAllProjects: () => ipcRenderer.invoke("project:listAll"),
  addProjectToMonth: (y, m, name) => ipcRenderer.invoke("project:addToMonth", y, m, name),
  removeProjectFromMonth: (y, m, projId) =>
    ipcRenderer.invoke("project:removeFromMonth", y, m, projId),
  listMonthProjects: (y, m) => ipcRenderer.invoke("project:listMonth", y, m),
  copyPrevMonthProjects: (y, m) => ipcRenderer.invoke("project:copyPrevMonth", y, m),
  getActivityYear: (year) => ipcRenderer.invoke("activity:getYear", year),
  listOnCallWeeks: () => ipcRenderer.invoke("onCall:list"),
  setOnCallWeek: (week, onCall) => ipcRenderer.invoke("onCall:set", week, !!onCall),
  setActivity: (date, projId, mins) => ipcRenderer.invoke("activity:set", date, projId, mins),
  renameProject: (projectId, newName) => ipcRenderer.invoke("project:rename", projectId, newName),
  writeClipboard: (text) => ipcRenderer.invoke("clipboard:writeText", text),
  database: {
    move: () => ipcRenderer.invoke("db:move"),
    resetLocation: () => ipcRenderer.invoke("db:resetLocation"),
    reloadWindow: () => ipcRenderer.invoke("window:reload"),
  },
  dataTransfer: {
    openSaveDialog: (name) => ipcRenderer.invoke("data:openSaveDialog", name),
    openOpenDialog: () => ipcRenderer.invoke("data:openOpenDialog"),
    export: (type, filePath) => ipcRenderer.invoke("data:export", type, filePath),
    import: (filePath) => ipcRenderer.invoke("data:import", filePath),
    wipeTimedata: (month) => ipcRenderer.invoke("data:wipeTimedata", month ?? null),
    wipeHolidays: () => ipcRenderer.invoke("data:wipeHolidays"),
    wipeSettings: () => ipcRenderer.invoke("data:wipeSettings"),
    factoryReset: () => ipcRenderer.invoke("data:factoryReset"),
  },
  log: {
    write: (level, scope, message, stack) =>
      ipcRenderer.invoke("log:write", level, scope, message, stack ?? null),
    getState: () => ipcRenderer.invoke("log:getState"),
    setVerbose: (on) => ipcRenderer.invoke("log:setVerbose", !!on),
    openFolder: () => ipcRenderer.invoke("log:openFolder"),
    copy: () => ipcRenderer.invoke("log:copy"),
  },
});
