/**
 * 材料坊市实拍：底部修为条 + 采灵复利 + 袋中剩料。
 * 用法：node tools/shot-loot.mjs [url]
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 }).catch(() => {});
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(800);

const info = await page.evaluate(() => {
  const w = window.__world;
  w.update = () => {};
  w.setDifficulty(0);
  w.startRun("tulingzi");
  w.wave = 3;
  w.material = 120;
  w.loots = [];
  w.endWave();          // 渡劫：采灵结算 + 攒下一次悟道
  // 采灵让这一劫攒了好几次悟道，全领完才进坊市
  for (let guard = 0; guard < 12 && w.phase === "insight"; guard++) w.chooseInsight(0);
  w.level = 4;
  w.xp = 5;
  w.xpNext = 17;
  w.reapMul = 1.1025;
  w.reapTotal = 31;
  w.bag = { xp: 18, gold: 18, count: 5 };
  w.shopTip = "";
  w.floaters = [];
  w.bursts = [];
  return {
    phase: w.phase,
    level: w.level,
    xp: w.xp,
    xpNext: w.xpNext,
    harvest: w.stats.harvesting,
    reapNow: w.reapNow(),
    bag: w.bag,
    slots: w.shop.slots.filter(Boolean).length,
    view: window.__view(),
  };
});
console.log(JSON.stringify(info));
await page.waitForTimeout(900);
await page.screenshot({ path: "docs/m16-loot.png" });
console.log("docs/m16-loot.png");
await browser.close();
