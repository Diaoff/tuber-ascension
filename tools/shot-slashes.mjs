/**
 * 法宝斩光配色对比图：四件不同五行法宝各打一记，冻结世界截图
 * 用法：node tools/shot-slashes.mjs [url] [out]
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const OUT = process.argv[3] || "docs/m5-slashes.png";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForTimeout(2600);

await page.evaluate(async () => {
  const { WEAPONS } = await import("/src/config.ts");
  const w = window.__world;
  w.update = () => {}; // 先冻结主循环，否则斩光 0.14 秒就衰减掉、抓不全
  w.startRun("tulingzi");
  w.startWave(6);
  w.enemies = [];
  w.bossTimer = 0;

  // 木 / 水 / 金 / 土 四系，各朝一个象限出手
  const plan = [
    { id: "peach_sword", dx: 95, dy: -85 },   // 桃木剑：木，青绿
    { id: "frost_sword", dx: -100, dy: -80 }, // 青霜剑：水，冰蓝
    { id: "duannian_sword", dx: -95, dy: 95 },// 断念剑：金，银白重剑
    { id: "stone_lock", dx: 58, dy: 46 },     // 石锁：土，土黄（射程只有 95，得贴脸）
  ];

  const made = [];
  for (const p of plan) {
    const def = WEAPONS.find((x) => x.id === p.id);
    if (!def) continue;
    const inst = { def, cd: 0, baseId: def.id, baseName: def.name, tier: def.tier };
    made.push(inst);
    w.weapons = [inst];
    w.enemies = [];
    w.spawnAt("mountain_imp", w.player.x + p.dx, w.player.y + p.dy);
    w.updateWeapon(inst, 0.016);
  }
  w.weapons = made;

  w.floaters = [];
  w.bursts = [];
  w.shake = 0;
});

await page.waitForTimeout(500);
await page.screenshot({ path: OUT });
console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
console.log("saved " + OUT);
await browser.close();
