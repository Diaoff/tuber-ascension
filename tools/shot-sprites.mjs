import playwright from "playwright";
const { chromium } = playwright;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1360, height: 1000 }, deviceScaleFactor: 2 });
const errs = []; p.on("pageerror", (e) => errs.push(e.message));
await p.goto("http://localhost:5174/", { waitUntil: "load" });
await p.waitForTimeout(1200);
const data = await p.evaluate(async () => {
  const M = await import("/src/render/pixels.ts");
  const K = 6;
  const cols = 6, cell = 190;
  const rows = Math.ceil(12 / cols) + Math.ceil(15 / cols) + 2;
  const cv = document.createElement("canvas");
  cv.width = cols * cell; cv.height = rows * cell;
  const c = cv.getContext("2d");
  c.imageSmoothingEnabled = false;
  c.fillStyle = "#12100e"; c.fillRect(0, 0, cv.width, cv.height);
  c.font = "13px sans-serif"; c.textAlign = "center";
  let i = 0;
  const draw = (art, label, tint) => {
    const x = (i % cols) * cell + cell / 2, y = Math.floor(i / cols) * cell + cell / 2;
    const img = M.bakeArt(art, { scale: K, tint });
    c.drawImage(img, x - img.width / 2, y - img.height / 2 + 10);
    c.fillStyle = "#9d9483"; c.fillText(label, x, y + cell / 2 - 14);
    i++;
  };
  for (const [k, v] of Object.entries(M.ENEMY_ART)) draw(v, k, null);
  for (const [k, v] of Object.entries(M.WEAPON_ART)) draw(v, k, null);
  for (const id of Object.keys(M.CHAMP_LOOK)) {
    const x = (i % cols) * cell + cell / 2, y = Math.floor(i / cols) * cell + cell / 2;
    const img = M.champBody(id);
    c.drawImage(img, x - img.width * 3, y - img.height * 3 + 20, img.width * 6, img.height * 6);
    const m = M.champMark(id);
    const mi = M.bakeArt(m.art, { scale: 6 });
    c.drawImage(mi, x + 26, y - 96);
    c.fillStyle = "#9d9483"; c.fillText(id, x, y + cell / 2 - 14);
    i++;
  }
  return cv.toDataURL().slice("data:image/png;base64,".length);
});
const fs = await import("node:fs");
fs.writeFileSync("docs/m23-sprites.png", Buffer.from(data, "base64"));
console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
await b.close();
