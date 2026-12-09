// Unit tests for the troubleshooting log (main/log.js). Run with: npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const log = require("../main/log");

test("the user's folder, user name and computer name never reach the log", () => {
  const home = os.homedir();
  const line = log.sanitize(`Fel i ${path.join(home, "AppData", "x.js")} på ${os.hostname()}`);
  assert.ok(!line.includes(home));
  assert.ok(!line.toLowerCase().includes(os.hostname().toLowerCase()));
  assert.ok(line.includes("%USERPROFILE%"));
  assert.ok(line.includes("<computer>"));
  const user = os.userInfo().username;
  if (user.length >= 3) assert.ok(!log.sanitize(`user ${user}`).includes(user));
});

test("dates, times of day and e-mail addresses are masked", () => {
  const line = log.sanitize("Pass 2026-03-02 08:00-16:27, kontakt namn@example.com");
  assert.equal(line, "Pass <date> <time>-<time>, kontakt <email>");
});

test("line and column numbers in stack traces are kept", () => {
  assert.equal(log.sanitize("at renderer.js:12:34"), "at renderer.js:12:34");
  assert.equal(log.sanitize("at main/ipc.js:1042:9"), "at main/ipc.js:1042:9");
});

test("names the user has entered are masked", () => {
  log.setNamesProvider(() => ["Kundprojekt Alpha", "Midsommarafton"]);
  assert.equal(
    log.sanitize("Fel i kundprojekt alpha före Midsommarafton"),
    "Fel i <name> före <name>"
  );
  log.setNamesProvider(() => {
    throw new Error("no database");
  });
  assert.equal(log.sanitize("inget namn"), "inget namn");
  log.setNamesProvider(null);
});

test("very long messages are cut", () => {
  assert.ok(log.sanitize("x".repeat(5000)).length < 2100);
});

test("errors are always written, details only with detailed logging on", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flexa-log-"));
  log.start({ userDataPath: dir, appVersion: "0.0.0-test" });
  log.setVerbose(false);
  log.error("test", "ett fel");
  log.info("test", "detalj som inte ska synas");
  log.setVerbose(true);
  log.debug("test", "detalj som ska synas");
  const text = fs.readFileSync(path.join(dir, "logs", "flexa.log"), "utf8");
  assert.match(text, /START FLEXA 0\.0\.0-test/);
  assert.match(text, /ERROR test: ett fel/);
  assert.doesNotMatch(text, /detalj som inte ska synas/);
  assert.match(text, /DEBUG test: detalj som ska synas/);
  log.setVerbose(false);
});

test("a full log is moved aside so the file stays small", () => {
  const dir = log.getLogDir();
  const file = path.join(dir, "flexa.log");
  fs.writeFileSync(file, "x".repeat(1024 * 1024 + 10));
  log.error("test", "efter rotering");
  assert.ok(fs.existsSync(path.join(dir, "flexa.old.log")));
  assert.ok(fs.statSync(file).size < 1000);
});
