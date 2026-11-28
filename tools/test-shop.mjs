/** 坊市交互冒烟测试：验证购买 / 换货 / 压货 / 继续 四类点击。 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const VW = 1440;
const VH = 900;
const SCALE = Math.min(VW / 1280, VH / 720);
const OFFX = (VW - 1280 * SCALE) / 2;
const OFFY = (VH - 720 * SCALE) / 2;

const toScreen = (x, y) => ({ x: x * SCALE + OFFX, y: y * SCALE + OFFY });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: VW, height: VH } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForTimeout(2000);
await page.evaluate(() => window.__world.startRun("tulingzi"));
await page.evaluate(() => {
  const w = window.__world;
  w.material = 45;
  w.timeLeft = 0.01;
});
for (let i = 0; i < 40; i++) {
  await page.waitForTimeout(100);
  const ph = await page.evaluate(() => window.__world.phase);
  if (ph === "insight") {
    await page.evaluate(() => window.__world.chooseInsight(0));
    continue;
  }
  if (ph === "shop") break;
}

const snap = () => page.evaluate(() => {
  const w = window.__world;
  return {
    phase: w.phase,
    wave: w.wave,
    mat: w.material,
    slots: w.shop.slots.map((g) => (g ? `${g.name}:${g.price}` : null)),
    locked: [...w.shop.locked],
    reroll: w.shop.rerollCost,
    weapons: w.weapons.map((x) => x.def.name),
    slotsUsed: w.usedSlots,
  };
});

let s = await snap();
console.log("初始", JSON.stringify(s));
if (s.phase !== "shop") throw new Error("未进入坊市");

// 找到第一个可买的法宝卡片
const idx = await page.evaluate(async () => {
  const { cardRect } = await import("/src/render/shop-ui.ts");
  const w = window.__world;
  const n = w.shop.slots.length;
  for (let i = 0; i < n; i++) {
    const g = w.shop.slots[i];
    if (g && g.kind === "weapon" && g.price <= w.material) {
      const r = cardRect(i, n);
      return { i, x: r.x + r.w / 2, y: r.y + r.h / 2 };
    }
  }
  return null;
});
if (!idx) throw new Error("没有可买法宝");
const pt = toScreen(idx.x, idx.y);
await page.mouse.click(pt.x, pt.y);
await page.waitForTimeout(250);
s = await snap();
console.log("购买后", JSON.stringify({ mat: s.mat, weapons: s.weapons, used: s.slotsUsed, covered: s.slots.filter(Boolean).length }));
if (s.weapons.length !== 2) throw new Error("购买法宝失败");

// 压货：点第二张卡的压货按钮
const lock = await page.evaluate(async () => {
  const { cardRect } = await import("/src/render/shop-ui.ts");
  const w = window.__world;
  const n = w.shop.slots.length;
  for (let i = 0; i < n; i++) {
    const g = w.shop.slots[i];
    if (!g) continue;
    const r = cardRect(i, n);
    return { i, x: r.x + r.w - 33, y: r.y + 23 };
  }
  return null;
});
let p2 = toScreen(lock.x, lock.y);
await page.mouse.click(p2.x, p2.y);
await page.waitForTimeout(200);
s = await snap();
const lockedName = s.slots[lock.i];
console.log("压货后", JSON.stringify({ idx: lock.i, locked: s.locked }));

// 换货：锁定项应保留
p2 = toScreen(372 + 104, 588 + 29);
await page.mouse.click(p2.x, p2.y);
await page.waitForTimeout(250);
s = await snap();
console.log("换货后", JSON.stringify({ reroll: s.reroll, mat: s.mat, keep: s.slots[lock.i], locked: s.locked }));
if (s.slots[lock.i] !== lockedName) throw new Error("压货未生效（换货后被换掉）");
if (s.reroll <= 2) throw new Error("换货价格未递增");

// 继续
p2 = toScreen(700 + 104, 588 + 29);
await page.mouse.click(p2.x, p2.y);
await page.waitForTimeout(300);
s = await snap();
console.log("继续后", JSON.stringify({ phase: s.phase, wave: s.wave }));
if (s.phase !== "wave" || s.wave !== 2) throw new Error("继续未进入下一波");

console.log(errs.length ? errs : "NO_ERRORS");
await browser.close();
console.log("PASS");
