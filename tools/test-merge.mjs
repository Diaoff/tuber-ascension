/** 合璧冒烟测试：同名同阶两件 → 上一阶，占窍不变，支持连锁。 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(1800);
await page.evaluate(() => window.__world.startRun("tulingzi"));
await page.evaluate(() => {
  const w = window.__world;
  w.material = 200;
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

const weapons = () =>
  page.evaluate(() =>
    window.__world.weapons.map((x) => ({
      name: x.def.name,
      tier: x.tier,
      dmg: x.def.damage,
      cd: x.def.cooldown,
      slot: x.def.slots,
      base: x.baseId,
    })),
  );

// 在坊市里塞一把桃木剑并购买，触发与初始桃木剑的合璧
const buySword = () =>
  page.evaluate(async () => {
    const { WEAPONS } = await import("/src/config.ts");
    const w = window.__world;
    const def = WEAPONS.find((x) => x.id === "peach_sword");
    w.shop.slots[0] = {
      kind: "weapon",
      id: def.id,
      name: def.name,
      tier: def.tier,
      price: def.price,
      desc: def.desc,
      weapon: def,
      slots: def.slots,
    };
    w.shop.locked[0] = false;
    return w.buy(0);
  });

let list = await weapons();
console.log("初始", JSON.stringify(list));
if (list.length !== 1) throw new Error("初始应只有一把桃木剑");

console.log("第 1 次购买:", await buySword());
await page.waitForTimeout(150);
list = await weapons();
console.log("合璧 1 次后", JSON.stringify(list));
if (list.length !== 1) throw new Error("两把同名同阶没合成");
if (list[0].tier !== 2) throw new Error("品阶没升");
if (!list[0].name.includes("灵品")) throw new Error("产物名没带品阶: " + list[0].name);
if (list[0].dmg !== Math.round(8 * 2.2)) throw new Error("伤害倍率不对: " + list[0].dmg);
if (list[0].slot !== 1) throw new Error("占窍被改了");

console.log("第 2 次购买:", await buySword());
await page.waitForTimeout(150);
list = await weapons();
console.log("再买一把后", JSON.stringify(list));
if (list.length !== 2) throw new Error("不同阶不该合成");

console.log("第 3 次购买:", await buySword());
await page.waitForTimeout(150);
list = await weapons();
console.log("连锁合璧后", JSON.stringify(list));
if (list.length !== 1) throw new Error("三把同名没走连锁合璧");
if (list[0].tier !== 3) throw new Error("连锁后应到宝品: " + list[0].tier);

const tip = await page.evaluate(() => window.__world.shopTip);
console.log("坊市提示:", tip);

console.log(errs.length ? errs : "NO_ERRORS");
await browser.close();
console.log("PASS");
