/**
 * 满窍坊市实拍：同款标「可合璧 · 不占窍」，非同款标「占 N 窍」。
 * 用法：node tools/shot-slots.mjs [url]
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

const info = await page.evaluate(async () => {
  const { WEAPONS } = await import("/src/config.ts");
  const w = window.__world;
  w.update = () => {};
  w.setDifficulty(0);
  w.startRun("tulingzi");
  const byId = (id) => WEAPONS.find((d) => d.id === id);
  // 三件各占 2 窍 = 满 6 窍，其中石锁是凡品
  w.weapons = [
    w.makeWeapon(byId("stone_lock"), 0.3),
    w.makeWeapon(byId("demon_subdue"), 0.3),
    w.makeWeapon(byId("myriad_swords"), 0.3),
  ];
  const mk = (def, extra = {}) => ({
    kind: "weapon",
    id: def.id,
    name: def.name,
    tier: def.tier,
    price: def.price,
    desc: def.desc,
    weapon: def,
    slots: def.slots,
    ...extra,
  });
  w.material = 45;
  w.phase = "shop";
  w.timeLeft = 0;
  w.shop.slots = [
    mk(byId("stone_lock")), // 同款同阶 → 可合璧
    mk(byId("soul_seal")), // 非同款占 2 窍 → 满窍拦
    mk(byId("peach_sword")), // 占 1 窍的凡品，同样买不进
    null,
  ];
  w.shop.locked = [false, false, false, false];
  w.shop.sellSelect = -1;
  w.shopTip = "";
  w.floaters = [];
  w.bursts = [];
  return { used: w.usedSlots, limit: w.slotLimit, mat: w.material, view: window.__view() };
});

console.log(JSON.stringify(info));
await page.waitForTimeout(900);
await page.screenshot({ path: "docs/m15-slots.png" });
console.log("docs/m15-slots.png");
await browser.close();
