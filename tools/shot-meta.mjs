/** 转世界面与还愿按钮截图 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(URL, { waitUntil: "load" });
await page.evaluate(() =>
  localStorage.setItem(
    "lingshu.meta.v1",
    JSON.stringify({
      daohen: 320,
      runs: 7,
      wins: 2,
      best: 20,
      talents: { cuiti: 2, juling: 1, qicai: 1 },
    }),
  ),
);
await page.reload({ waitUntil: "load" });
await page.waitForTimeout(2200);
const meta = await page.evaluate(() => window.__world.meta);
console.log("META ->", JSON.stringify(meta));
await page.screenshot({ path: "docs/m6-rebirth.png" });
console.log("shot docs/m6-rebirth.png");

// 坊市还愿
await page.evaluate(() => window.__world.startRun("tulingzi"));
await page.evaluate(() => {
  window.__world.material = 260;
  window.__world.timeLeft = 0.01;
});
for (let i = 0; i < 60; i++) {
  await page.waitForTimeout(100);
  const ph = await page.evaluate(() => window.__world.phase);
  if (ph === "shop") break;
  if (ph === "insight") await page.evaluate(() => window.__world.chooseInsight(0));
}
const info = await page.evaluate(() => {
  const w = window.__world;
  w.debts = [
    { id: "fenshen", name: "焚身", desc: "术威受损", effect: { damagePct: -6 } },
    { id: "dunqi", name: "钝器", desc: "破妄之机变少", effect: { crit: -4 } },
  ];
  w.bonuses.damagePct = (w.bonuses.damagePct ?? 0) - 6;
  w.bonuses.crit = (w.bonuses.crit ?? 0) - 4;
  w.recomputeStats();
  w.shop.sellSelect = -1;
  return { debts: w.debts.length, cost: w.redeemCost(), mat: w.material };
});
console.log("REDEEM ->", JSON.stringify(info));
await page.waitForTimeout(2400);
await page.screenshot({ path: "docs/m6-redeem.png" });
console.log("shot docs/m6-redeem.png");
await browser.close();
