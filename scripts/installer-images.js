// Draws the installer's sidebar and header bitmaps from the app's own logo,
// font and Hav colours. Run with: npm run installer-images
const { app, BrowserWindow } = require("electron");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const outDir = path.join(root, "installer");
const fontUrl = (file) =>
  "file:///" + path.join(root, "renderer", "assets", "fonts", file).replace(/\\/g, "/");
const tmpDir = path.join(require("os").tmpdir(), "flexa-installer-images");

// The hourglass X, taken from the sidebar wordmark so both stay identical
const html = fs.readFileSync(path.join(root, "renderer", "index.html"), "utf8");
const markSvg = html
  .match(/<svg class="brandMark"[\s\S]*?<\/svg/)[0]
  .replace(/class="brandMark"|role="img"|aria-label="X"/g, "")
  .concat(">");

const base = `
  @font-face { font-family: Inter; src: url("${fontUrl("inter-400.woff2")}"); font-weight: 400; }
  @font-face { font-family: Inter; src: url("${fontUrl("inter-700.woff2")}"); font-weight: 700; }
  html, body { margin: 0; overflow: hidden; font-family: Inter, sans-serif; color: #1d2633; }
  svg { display: block; }
  .word { font-weight: 400; letter-spacing: 0.15em; }
  .sub { font-weight: 700; letter-spacing: 0.18em; color: #1a6470; }
`;

const images = [
  {
    file: "sidebar.bmp",
    width: 164,
    height: 314,
    css: `
      body { width: 164px; height: 314px; display: flex; flex-direction: column; align-items: center;
        background: linear-gradient(160deg, #bdd5ef 0%, #c0e0e8 50%, #cae5da 100%); }
      svg { height: 92px; margin-top: 70px; }
      .word { font-size: 26px; margin-top: 22px; padding-left: 0.15em; }
      .sub { font-size: 8px; margin-top: 4px; }`,
    body: `${markSvg}<div class="word">FLEXA</div><div class="sub">TIDSREGISTRERING</div>`,
  },
  {
    file: "header.bmp",
    width: 150,
    height: 57,
    css: `
      body { width: 150px; height: 57px; background: #fff; display: flex; align-items: center;
        justify-content: flex-end; gap: 9px; padding-right: 12px; box-sizing: border-box; }
      svg { height: 34px; }
      .word { font-size: 18px; line-height: 1; padding-left: 0.15em; }`,
    body: `${markSvg}<div class="word">FLEXA</div>`,
  },
];

// 24-bit bottom-up BMP, the format NSIS expects
function toBmp(bgra, width, height) {
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const buf = Buffer.alloc(54 + rowSize * height);
  buf.write("BM", 0);
  buf.writeUInt32LE(buf.length, 2);
  buf.writeUInt32LE(54, 10);
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(height, 22);
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(24, 28);
  buf.writeUInt32LE(rowSize * height, 34);
  for (let y = 0; y < height; y++) {
    const row = 54 + (height - 1 - y) * rowSize;
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * 4;
      bgra.copy(buf, row + x * 3, src, src + 3);
    }
  }
  return buf;
}

app.commandLine.appendSwitch("force-device-scale-factor", "1");
// Grey antialiasing; ClearType's coloured fringes show in a bitmap
app.commandLine.appendSwitch("disable-lcd-text");
// Own profile, so a running FLEXA does not lock the cache
app.setPath("userData", path.join(tmpDir, "profile"));
// Each image gets its own window; closing one must not end the run
app.on("window-all-closed", () => {});

async function render() {
  fs.mkdirSync(tmpDir, { recursive: true });
  for (const img of images) {
    const win = new BrowserWindow({
      width: img.width,
      height: img.height,
      useContentSize: true,
      show: false,
      frame: false,
    });
    const page = `<!doctype html><meta charset="utf-8"><style>${base}${img.css}</style><body>${img.body}</body>`;
    const pageFile = path.join(tmpDir, img.file + ".html");
    fs.writeFileSync(pageFile, page);
    await win.loadFile(pageFile);
    await win.webContents.executeJavaScript("document.fonts.ready.then(() => true)");
    // A hidden window has no frame to capture until it has painted once
    await new Promise((resolve) => setTimeout(resolve, 500));
    const shot = await win.webContents.capturePage();
    const size = shot.getSize();
    if (size.width !== img.width || size.height !== img.height) {
      throw new Error(`${img.file}: got ${size.width}x${size.height}`);
    }
    fs.writeFileSync(path.join(outDir, img.file), toBmp(shot.toBitmap(), img.width, img.height));
    console.log(`installer/${img.file} ${img.width}x${img.height}`);
    win.destroy();
  }
}

app.whenReady().then(() =>
  render().then(
    () => app.quit(),
    (err) => {
      console.error(err);
      app.exit(1);
    }
  )
);
