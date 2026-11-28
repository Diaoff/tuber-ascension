/** 黑市截图：坊市一格黑市货（道品诛仙剑六折 + 业障焚身），右上角显示业障计数 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const OUT = process.argv[3] || "docs/m6-blackmarket.png";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(URL, { waitUntil: "load" });
await page.waitForTimeout(1600);
await page.evaluate(() => window.__world.startRun("tulingzi"));
await page.evaluate(() => {
  window.__world.material = 320;
  window.__world.timeLeft = 0.01;
});
for (let i = 0; i < 60; i++) {
  await page.waitForTimeout(100);
  const ph = await page.evaluate(() => window.__world.phase);
  if (ph === "shop") break;
  if (ph === "insight") await page.evaluate(() => window.__world.chooseInsight(0));
}

const info = await page.evaluate(async () => {
  const { WEAPONS } = await import("/src/config.ts");
  const w = window.__world;
  const def = WEAPONS.find((x) => x.id === "immortal_slayer");
  const base = {
    kind: "weapon",
    id: def.id,
    name: def.name,
    tier: def.tier,
    price: def.price,
    desc: def.desc,
    weapon: def,
    slots: def.slots,
  };
  w.shop.slots[1] = {
    ...base,
    name: `黑市 · ${def.name}`,
    listPrice: def.price,
    price: Math.round(def.price * 0.6),
    curse: { id: "fenshen", name: "焚身", desc: "术威受损", effect: { damagePct: -30 } },
  };
  w.shop.locked[1] = false;
  w.debts = ["焚身"];
  w.shop.sellSelect = -1;
  w.shopTip = "已购得 黑市 · 诛仙剑（受业障 · 焚身）";
  w.shopTipTimer = 1.8;
  return { price: w.shop.slots[1].price, list: def.price, tier: def.tier };
});
console.log("BLACK ->", JSON.stringify(info));
await page.waitForTimeout(2400);
await page.screenshot({ path: OUT });
console.log("shot", OUT);
await browser.close();
