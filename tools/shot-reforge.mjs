/** 坊市洗练截图：6 件法宝各带一条灵纹，选中一件展示「炼化 / 洗练」两按钮 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const OUT = process.argv[3] || "docs/m6-reforge.png";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(URL, { waitUntil: "load" });
await page.waitForTimeout(1500);
await page.evaluate(() => window.__world.startRun("tulingzi"));
await page.evaluate(() => {
  window.__world.material = 260;
  window.__world.timeLeft = 0.01;
});
for (let i = 0; i < 50; i++) {
  await page.waitForTimeout(100);
  const ph = await page.evaluate(() => window.__world.phase);
  if (ph === "shop") break;
  if (ph === "insight") await page.evaluate(() => window.__world.chooseInsight(0));
}

const info = await page.evaluate(async () => {
  const { weaponById } = await import("/src/config.ts");
  const w = window.__world;
  w.weapons.length = 0;
  const rows = [
    ["peach_sword", null],
    ["frost_sword", { id: "shuwei", name: "术威", stat: "damagePct", value: 8, rolls: 1 }],
    ["duannian_sword", { id: "jifeng", name: "疾风", stat: "attackSpeed", value: 9, rolls: 1 }],
    ["stone_lock", { id: "cailing", name: "采灵", stat: "harvesting", value: 12, rolls: 1 }],
    ["fox_whip", { id: "tipo", name: "体魄", stat: "maxHpPct", value: 15, rolls: 2 }],
    ["wujiu_sword", { id: "lingxi", name: "灵犀", stat: "crit", value: 8, rolls: 1 }],
  ];
  for (const [id, affix] of rows) {
    const inst = w.makeWeapon(weaponById(id), 0.3);
    if (affix) inst.affix = affix;
    w.weapons.push(inst);
  }
  w.recomputeStats();
  w.shop.sellSelect = 1;
  w.shopTip = "";
  w.shopTipTimer = 0;
  return {
    names: w.weapons.map((x) => x.def.name),
    cost0: w.reforgeCost(0),
    cost1: w.reforgeCost(1),
    mat: w.material,
  };
});
console.log("SELL ->", JSON.stringify(info));
await page.waitForTimeout(2400);
await page.screenshot({ path: OUT });
console.log("shot", OUT);
await browser.close();
