/**
 * 像素风验片：把一批近身妖物摆到主角周围，出两张图
 *   1) 全屏实拍（看整体读图、HUD 与像素层的分工）
 *   2) 中心 3 倍最近邻放大（看单个像素格、描边、剪影）
 * 用法：node tools/shot-pixel.mjs [url] [outPrefix]
 */
import playwright from "playwright";
import fs from "node:fs";

const URL = process.argv[2] || "http://localhost:5174/";
const OUT = process.argv[3] || "docs/m22-pixel";
const { chromium } = playwright;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, null, { timeout: 20000 });
await page.waitForTimeout(2400);
await page.evaluate(() => window.__setQuality?.(false));

await page.evaluate(async () => {
  const w = window.__world;
  w.startRun("qingshuang");
  w.startWave(16);
  w.enemies = [];
  w.bossTimer = 0;
  w.bossShots = [];

  const px = w.player.x;
  const py = w.player.y;
  const spawn = (id, dx, dy) => {
    w.spawnAt(id, px + dx, py + dy);
    const e = w.enemies[w.enemies.length - 1];
    e.actCd = 99;
    e.windup = 0;
    return e;
  };

  // 一圈近身妖：贴脸的、绕背的、带状态的
  spawn("mountain_imp", -130, -70);
  spawn("fox_spirit", 120, -84);
  spawn("snake_demon", 150, 60);
  spawn("paper_man", -60, 120);
  spawn("corpse_puppet", 30, -150);
  spawn("scorpion", 210, -30);
  spawn("ghost_fire", -210, 20);
  spawn("powder_corpse", 60, 150);

  // 手里挂满法宝（看剪影和阶位色）
  const cfg = await import("/src/config.ts");
  w.weapons = [];
  for (const id of ["peach_sword", "stone_lock", "wujiu_sword", "herb_pestle", "fox_whip", "taixu_sword"]) {
    const def = cfg.WEAPONS.find((x) => x.id === id);
    if (!def) continue;
    w.weapons.push({ def, cd: 0.2, baseId: def.id, baseName: def.name, tier: def.tier ?? 1 });
  }
  w.recomputeStats();

  // 一条斩光：看弧线在像素格上的边缘
  w.slashes = [];
  w.slashes.push({
    x1: px,
    y1: py,
    x2: px + 150,
    y2: py - 40,
    life: 0.18,
    maxLife: 0.18,
    crit: false,
    color: "rgba(140,230,200,0.95)",
    weight: 1.4,
    tier: 3,
  });

  w.floaters = [];
  w.bursts = [];
  w.shake = 0;
  w.update = () => {};
});

await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}-battle.png` });

// 中心放大片：把画布中间 520×300 用最近邻放到 3 倍
const dataUrl = await page.evaluate(() => {
  const src = document.getElementById("game");
  const W = 520;
  const H = 300;
  const cut = document.createElement("canvas");
  cut.width = W * 3;
  cut.height = H * 3;
  const c = cut.getContext("2d");
  c.imageSmoothingEnabled = false;
  const sx = Math.round(src.width * 0.5 - W * 0.5);
  const sy = Math.round(src.height * 0.5 - H * 0.5);
  c.drawImage(src, sx, sy, W, H, 0, 0, cut.width, cut.height);
  return cut.toDataURL("image/png");
});

fs.writeFileSync(`${OUT}-zoom.png`, Buffer.from(dataUrl.split(",")[1], "base64"));
console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
console.log(`saved ${OUT}-battle.png / ${OUT}-zoom.png`);
await browser.close();
