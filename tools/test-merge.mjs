/**
 * 合璧冒烟：同款同阶买进来当场合璧；已并存的仍可手动点「合璧」；占窍、连锁、UI 点击都要对。
 * 用法：node tools/test-merge.mjs [url]
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(1600);

let view = await page.evaluate(() => window.__view());
const toScreen = (x, y) => ({ x: x * view.scale + view.offX, y: y * view.scale + view.offY });

await page.evaluate(() => {
  const w = window.__world;
  w.startRun("tulingzi");
  w.material = 400;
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
const state = () =>
  page.evaluate(() => ({
    used: window.__world.usedSlots,
    limit: window.__world.slotLimit,
    tip: window.__world.shopTip,
    canMerge0: window.__world.canMergeAt(0),
    sel: window.__world.shop.sellSelect,
  }));

const putSword = (slot = 0) =>
  page.evaluate(async (slot) => {
    const { WEAPONS } = await import("/src/config.ts");
    const w = window.__world;
    const def = WEAPONS.find((x) => x.id === "peach_sword");
    w.shop.slots[slot] = {
      kind: "weapon",
      id: def.id,
      name: def.name,
      tier: def.tier,
      price: def.price,
      desc: def.desc,
      weapon: def,
      slots: def.slots,
    };
    w.shop.locked[slot] = false;
  }, slot);

const setTwoSwords = () =>
  page.evaluate(async () => {
    const { WEAPONS } = await import("/src/config.ts");
    const w = window.__world;
    const def = WEAPONS.find((x) => x.id === "peach_sword");
    w.phase = "shop";
    w.weapons = [w.makeWeapon(def, 0.3), w.makeWeapon(def, 0.3)];
  });

let list = await weapons();
console.log("初始", JSON.stringify(list));
if (list.length !== 1) throw new Error("初始应只有一把桃木剑");

// 1) 买同款：买进来当场合璧，件数不增、窍位不增
await putSword(0);
console.log("购买同款:", await page.evaluate(() => window.__world.buy(0)));
await page.waitForTimeout(120);
list = await weapons();
let st = await state();
console.log("买第二把后", JSON.stringify({ list, used: st.used, canMerge0: st.canMerge0, tip: st.tip }));
if (list.length !== 1) throw new Error("同款买进来应当场合璧成一件");
if (list[0].tier !== 2) throw new Error("当场合璧应升到灵品，实际 " + list[0].tier);
if (st.used !== 1) throw new Error(`合璧后仍占 1 窍，实际 ${st.used}`);
if (!/合璧成/.test(st.tip)) throw new Error("买入应当场合璧并给提示：" + st.tip);

// 2) 已并存的两件仍可手动合璧：点卡片选中，再点「合璧」按钮
await setTwoSwords();
await page.waitForTimeout(100);
st = await state();
if (!st.canMerge0) throw new Error("两件同款同阶应可手动合璧");
await page.evaluate(async () => {
  const { sellRect } = await import("/src/render/shop-ui.ts");
  const r = sellRect(0);
  window.__mergePoint = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
});
const selPt = await page.evaluate(() => window.__mergePoint);
let sp = toScreen(selPt.x, selPt.y);
await page.mouse.click(sp.x, sp.y);
await page.waitForTimeout(200);
st = await state();
if (st.sel !== 0) throw new Error("第一次点卡片应进入选中态");

const mergeBox = await page.evaluate(async () => {
  const { sellActionRects } = await import("/src/render/shop-ui.ts");
  const b = sellActionRects(0).merge;
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
});
sp = toScreen(mergeBox.x, mergeBox.y);
await page.mouse.click(sp.x, sp.y);
await page.waitForTimeout(220);
list = await weapons();
st = await state();
console.log("点合璧后", JSON.stringify({ list, used: st.used, tip: st.tip, sel: st.sel }));
if (list.length !== 1) throw new Error("点合璧后应只剩一件");
if (list[0].tier !== 2) throw new Error("品阶应升到灵品：" + list[0].tier);
if (!list[0].name.includes("灵品")) throw new Error("产物名没带品阶：" + list[0].name);
// 伤害倍率按数据算，不写死基数（数值重设时不用再回来改测试）
const baseDmg = await page.evaluate(async () => {
  const { WEAPONS } = await import("/src/config.ts");
  return WEAPONS.find((x) => x.id === "peach_sword").damage;
});
if (list[0].dmg !== Math.round(baseDmg * 2.2)) throw new Error("伤害倍率不对：" + list[0].dmg + " vs " + Math.round(baseDmg * 2.2));
if (list[0].slot !== 1) throw new Error("占窍被改了");
if (st.used !== 1) throw new Error(`合璧占窍应回到 1，实际 ${st.used}`);
if (!/合璧/.test(st.tip)) throw new Error("合璧没给提示：" + st.tip);
if (st.sel !== -1) throw new Error("合璧后应清掉选中态");

// 3) 连锁：手里一把灵品，买两把凡品——第二把买入时自动合璧，再与灵品续合到宝品
await putSword(0);
await putSword(1);
await page.evaluate(() => window.__world.buy(0));
await page.evaluate(() => window.__world.buy(1));
await page.waitForTimeout(120);
list = await weapons();
st = await state();
console.log("连锁合璧", JSON.stringify({ list: list.map((x) => `${x.name}:${x.tier}`), tip: st.tip, used: st.used }));
if (list.length !== 1) throw new Error("连锁后应只剩一件");
if (list[0].tier !== 3) throw new Error(`连锁应到宝品，实际 ${list[0].tier}`);
if (!/宝品/.test(st.tip)) throw new Error("连锁提示不对：" + st.tip);

// 4) 战场里不给合：phase wave 时 mergeAt 应拒绝
await page.evaluate(() => {
  const w = window.__world;
  w.weapons.push(w.makeWeapon(w.weapons[0].def, 0.3));
  w.phase = "wave";
});
const inWave = await page.evaluate(() => window.__world.mergeAt(0));
if (inWave !== false) throw new Error("战场里不该允许合璧");

console.log(errs.length ? errs : "NO_ERRORS");
await browser.close();
console.log("PASS");
