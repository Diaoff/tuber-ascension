/**
 * 元进度（转世重修）与还愿冒烟测试：
 * 1. 清档后道行为 0，跑完一局按 kills + wave×10 (+300) 结算
 * 2. 结算只算一次（重复调用不加道行）
 * 3. 买「淬体」→ 下一局气血 +10；买「聚灵」→ 灵窍 +1
 * 4. 买「起财」→ 开局灵石 +20；买「天工」→ 洗练价 -12%
 * 5. 存档持久：刷新页面后道行与天赋还在
 * 6. 还愿：清掉最近一条业障、属性对冲、价格递增
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const VW = 1440;
const VH = 900;

let pass = 0;
const ok = (name, cond, extra = "") => {
  if (!cond) throw new Error(`FAIL ${name} ${extra}`);
  pass++;
  console.log(`PASS ${name} ${extra}`);
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: VW, height: VH } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 }).catch(() => {});
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(1600);

// --- 1. 清档
const fresh = await page.evaluate(() => ({ ...window.__world.meta, talents: {} }));
ok("清档后道行为 0", fresh.daohen === 0, JSON.stringify(fresh));

// --- 2. 结算
const settle = await page.evaluate(() => {
  const w = window.__world;
  w.startRun("tulingzi");
  w.kills = 120;
  w.wave = 9;
  w.phase = "dead";
  w.settleRun();
  const first = { ...w.meta };
  w.settleRun(); // 第二次应被吞掉
  const second = { ...w.meta };
  return { first, second, gain: w.lastGain, expect: 120 + 9 * 10 };
});
ok("道行按 kills + 劫×10 结算", settle.first.daohen === settle.expect, `${settle.first.daohen} vs ${settle.expect}`);
ok("只结算一次", settle.second.daohen === settle.first.daohen, JSON.stringify(settle.second));
ok("runs 累加", settle.second.runs === 1, `runs=${settle.second.runs}`);
ok("best 记录最远劫", settle.second.best === 9, `best=${settle.second.best}`);

// --- 3. 买天赋：淬体 / 聚灵
const tal = await page.evaluate(() => {
  const w = window.__world;
  w.meta.daohen = 600;
  const c1 = w.buyTalent("cuiti");
  const j1 = w.buyTalent("juling");
  const q1 = w.buyTalent("qicai");
  const t1 = w.buyTalent("tiangong");
  return {
    c1,
    j1,
    q1,
    t1,
    daohen: w.meta.daohen,
    talents: { ...w.meta.talents },
  };
});
ok("四项天赋都能买", tal.c1 && tal.j1 && tal.q1 && tal.t1, JSON.stringify(tal.talents));
ok(
  "道行扣的是 base×(lv+1)",
  600 - tal.daohen === 50 + 300 + 40 + 120,
  `new=${tal.daohen}`,
);

const run = await page.evaluate(() => {
  const w = window.__world;
  w.startRun("tulingzi");
  return {
    maxHp: w.player.maxHp,
    slots: w.slotLimit,
    material: w.material,
    reforgeT1: w.reforgeCost(0),
  };
});
ok("淬体 +10 气血", Math.round(run.maxHp) === 110, `maxHp=${run.maxHp}`);
ok("聚灵 +1 灵窍", run.slots === 7, `slots=${run.slots}`);
ok("起财开局多给灵石", run.material >= 20, `material=${run.material}`);
ok("天工洗练价打折", run.reforgeT1 === Math.ceil(9 * 0.88), `t1 洗练价 ${run.reforgeT1}`);

// --- 4. 存档持久
await page.reload({ waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(1600);
const persisted = await page.evaluate(() => ({
  daohen: window.__world.meta.daohen,
  talents: { ...window.__world.meta.talents },
  runs: window.__world.meta.runs,
}));
ok("刷新后道行保留", persisted.daohen === 90, `daohen=${persisted.daohen}`);
ok(
  "刷新后天赋保留",
  persisted.talents.cuiti === 1 && persisted.talents.juling === 1,
  JSON.stringify(persisted.talents),
);

// --- 5. 还愿
const redeem = await page.evaluate(() => {
  const w = window.__world;
  w.startRun("tulingzi");
  w.phase = "shop";
  w.material = 400;
  w.bonuses.damagePct = -8;
  w.recomputeStats();
  w.debts = [{ id: "fenshen", name: "焚身", desc: "术威受损", effect: { damagePct: -8 } }];
  const before = { stat: w.stats.damagePct, cost: w.redeemCost(), debt: w.debts.length, mat: w.material };
  const r = w.redeemDebt();
  const after = { stat: w.stats.damagePct, debt: w.debts.length, mat: w.material, redeemed: w.redeemed };
  return { before, after, r, tip: w.shopTip };
});
ok("还愿成功", redeem.r === true, redeem.tip);
ok("业障被清掉", redeem.after.debt === 0, `debts=${redeem.after.debt}`);
ok(
  "属性对冲回去（-5 基准）",
  Math.abs(redeem.after.stat - -5) < 1e-6,
  `${redeem.before.stat} → ${redeem.after.stat}`,
);
ok(
  "扣的是还愿价",
  redeem.before.mat - redeem.after.mat === redeem.before.cost,
  `${redeem.before.cost}`,
);
ok("还愿次数累加", redeem.after.redeemed === 1, `redeemed=${redeem.after.redeemed}`);

const nextCost = await page.evaluate(() => {
  const w = window.__world;
  w.debts = [{ id: "zheshou", name: "折寿", desc: "气血受损", effect: { maxHpPct: -8 } }];
  return w.redeemCost();
});
ok("第二条更贵", nextCost === 150, `cost=${nextCost}`);

// --- 6. 无业障时不可还
const noDebt = await page.evaluate(() => {
  const w = window.__world;
  w.debts = [];
  return { cost: w.redeemCost(), r: w.redeemDebt() };
});
ok("无业障时拒绝还愿", noDebt.cost === 0 && noDebt.r === false, JSON.stringify(noDebt));

if (errs.length) throw new Error("页面报错: " + errs.join(" | "));
await browser.close();
console.log(`\n${pass} 项全部 PASS`);
