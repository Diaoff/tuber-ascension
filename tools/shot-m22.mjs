/**
 * M22 坊市档位截图：把当前波次拉到中后期，看货架实际出什么档位
 * 用法：node tools/shot-m22.mjs [wave] [url] [out]
 */
import { chromium } from "playwright";

const WAVE = Number(process.argv[2] ?? 16);
const URL = process.argv[3] || "http://localhost:5174/";
const OUT = process.argv[4] || `docs/m22-shop-w${WAVE}.png`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 });
await page.evaluate(() => window.__world.startRun("tulingzi"));
await page.evaluate((wave) => {
  const w = window.__world;
  w.update = () => {};
  w.wave = wave;
  w.material = 400;
  // 直接进坊市：enterShop 里会按当前 wave 调 fillShop
  w.enterShop();
}, WAVE);

await page.waitForTimeout(300);

const info = await page.evaluate(() => {
  const w = window.__world;
  return {
    phase: w.phase,
    wave: w.wave,
    slots: w.shop.slots.map((g) => (g ? { name: g.name, tier: g.tier, price: g.price, kind: g.kind } : null)),
  };
});
console.log(JSON.stringify(info, null, 1));

await page.waitForTimeout(400);
await page.screenshot({ path: OUT });
console.log("saved", OUT, errs.length ? errs : "NO_ERRORS");
await browser.close();
