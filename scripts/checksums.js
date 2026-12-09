// Writes dist/SHA256SUMS.txt for the release files, so a downloaded installer
// can be checked against the hash published on the release page.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const { version } = require("../package.json");
const dist = path.join(__dirname, "..", "dist");
const files = fs
  .readdirSync(dist)
  .filter((f) => f.includes(version) && /\.(exe|zip)$/.test(f))
  .sort();

if (files.length === 0) {
  console.error(`No release files for ${version} in dist/`);
  process.exit(1);
}

const lines = files.map((f) => {
  const hash = crypto.createHash("sha256").update(fs.readFileSync(path.join(dist, f)));
  return `${hash.digest("hex")}  ${f}`;
});
fs.writeFileSync(path.join(dist, "SHA256SUMS.txt"), lines.join("\n") + "\n");
console.log(lines.join("\n"));
