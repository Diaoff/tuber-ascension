/**
 * 道具系统实拍：坊市里出到「买定」道具卡（道纹/配饰），底栏「道具 N 件」。
 * 用法：node tools/shot-items.mjs [url]
 */
import { chromium } from "playwright";

const BASE = process.argv[2] || "http://localhost:5174/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, null, { timeout: 20000 }).catch(() => {});
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, null, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(700);

const info = await page.evaluate(() => {
  const w = window.__world;
  w.update = () => {};
  w.setDifficulty(0);
  w.startRun("tulingzi");
  w.material = 999999;
  w.wave = 9; // 品阶上限 4：能出顿悟级道具
  w.level = 7;
  w.xp = 12;
  w.xpNext = 121;
  w.phase = "shop";
  w.shop.sellSelect = -1;
  w.shop.rerollCost = 1;
  // 先买三件道具（随便哪三张），供「道具 N 件」与 linked 行展示
  for (let t = 0; t < 3; t++) {
    let idx = -1;
    for (let i = 0; i < 80; i++) {
      idx = w.shop.slots.findIndex((g) => g && g.item);
      if (idx >= 0) break;
      w.reroll();
    }
    if (idx < 0) break;
    if (!w.buy(idx)) break;
  }
  // 铺货到出道具卡为止（最多 40 次，避免一直抽不到）
  let guard = 0;
  while (guard++ < 120) {
    const items = w.shop.slots.filter((g) => g && g.item);
    if (items.length >= 2 && items.some((g) => g.item.linked?.length)) break;
    w.reroll();
  }
  w.material = 268;
  w.floaters = [];
  w.bursts = [];
  return {
    held: w.heldItems.length,
    items: w.heldItems.map((h) => h.def.name),
    goods: w.shop.slots.filter(Boolean).map((g) => (g.item ? `${g.item.id}@${g.item.tier}` : g.kind)),
  };
});
console.log(JSON.stringify(info, null, 1));

await page.waitForTimeout(600);
const out = "docs/m18-items.png";
await page.screenshot({ path: out, clip: { x: 0, y: 0, width: 1440, height: 900 } });
await browser.close();
console.log("saved " + out);
