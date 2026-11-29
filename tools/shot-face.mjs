/**
 * 朝向验片：主角朝左 / 朝右 两联，中心裁剪 3 倍最近邻
 * 用来确认本体、头顶标志物、眼睛不会分家
 * 用法：node tools/shot-face.mjs [url] [out]
 */
import playwright from "playwright";
import fs from "node:fs";

const URL = process.argv[2] || "http://localhost:5174/";
const OUT = process.argv[3] || "docs/m24-face";
const { chromium } = playwright;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, null, { timeout: 20000 });
await page.waitForTimeout(2200);
await page.evaluate(() => window.__setQuality?.(false));

await page.evaluate(async () => {
  const w = window.__world;
  w.startRun("tulingzi");
  w.startWave(16);
  w.enemies = [];
  w.bossTimer = 0;
  w.bossShots = [];

  const px = w.player.x;
  const py = w.player.y;
  w.spawnAt("fox_spirit", px + 150, py - 20);
  w.enemies[w.enemies.length - 1].actCd = 99;

  // 手里挂两件，顺便看法宝在被镜像朝向时是否跑位
  const cfg = await import("/src/config.ts");
  w.weapons = [];
  for (const id of ["peach_sword", "herb_pestle"]) {
    const def = cfg.WEAPONS.find((x) => x.id === id);
    if (!def) continue;
    w.weapons.push({ def, cd: 0.2, baseId: def.id, baseName: def.name, tier: def.tier ?? 1 });
  }
  w.recomputeStats();
  w.slashes = [];
  w.floaters = [];
  w.bursts = [];
  w.shake = 0;
  w.update = () => {};
});

const shot = async (faceX) => {
  await page.evaluate((fx) => {
    const w = window.__world;
    w.player.faceX = fx;
    w.player.faceY = 0.55;
  }, faceX);
  await page.waitForTimeout(260);
  return page.evaluate(() => {
    const src = document.getElementById("game");
    const W = 220;
    const H = 180;
    const K = 3;
    const cut = document.createElement("canvas");
    cut.width = W * K;
    cut.height = H * K;
    const c = cut.getContext("2d");
    c.imageSmoothingEnabled = false;
    const sx = Math.round(src.width * 0.5 - W * 0.5);
    const sy = Math.round(src.height * 0.5 - H * 0.5);
    c.drawImage(src, sx, sy, W, H, 0, 0, cut.width, cut.height);
    return cut.toDataURL("image/png");
  });
};

const left = await shot(-1);
const right = await shot(1);

await page.setContent(`<body style="margin:0;background:#12100e;font-family:'Microsoft YaHei',sans-serif">
<div style="display:flex;gap:14px;padding:16px">
 <div><div style="color:#c9b892;font-size:15px;margin:0 0 6px 2px">faceX = -1（向左走）</div>
  <img src="${left}" style="display:block;border:1px solid #2a2620"></div>
 <div><div style="color:#c9b892;font-size:15px;margin:0 0 6px 2px">faceX = +1（向右走）</div>
  <img src="${right}" style="display:block;border:1px solid #2a2620"></div>
</div>
<div style="color:#7d7568;font-size:13px;padding:0 18px 14px">判据：本体、身形件、头顶标志物、眼睛四者始终同轴；眼睛允许整格随朝向位移，本体不许</div>
</body>`);
await page.screenshot({ path: `${OUT}.png`, fullPage: true });
await browser.close();
console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
console.log(`saved ${OUT}.png`);
