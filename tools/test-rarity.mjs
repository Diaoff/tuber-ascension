// 悟道稀有度与重投：保底档位、等级加权、换一批价格与扣费
import { chromium } from "playwright";

const URL = process.env.URL ?? "http://localhost:5174/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(URL);
await page.waitForFunction(() => window.__world, null, { timeout: 15000 });

const run = await page.evaluate(() => {
  const w = window.__world;
  w.startRun("tulingzi");
  w.update = () => {};
  w.insightPicks = [];

  const rollFor = (level, times) => {
    w.level = level;
    w.pendingPicks = 1;
    w.phase = "insight";
    const first = [];
    const all = [];
    for (let i = 0; i < times; i++) {
      w.rollInsights();
      first.push(w.insightOptions[0].tier);
      for (const o of w.insightOptions) all.push(o.tier);
    }
    return {
      firstMin: Math.min(...first),
      threeInAll: all.filter((t) => t === 3).length / all.length,
      twoInAll: all.filter((t) => t === 2).length / all.length,
      unique: new Set(w.insightOptions.map((o) => o.id)).size,
      len: w.insightOptions.length,
    };
  };

  const lv1 = rollFor(1, 60);
  const lv5 = rollFor(5, 60);
  const lv12 = rollFor(12, 60);
  const lv20 = rollFor(20, 60);

  const floor = { l1: (w.level = 1, w.insightFloorTier()), l5: (w.level = 5, w.insightFloorTier()), l12: (w.level = 12, w.insightFloorTier()) };

  // 重投：价格、扣费、涨档、钱不够拒绝
  w.level = 8;
  w.pendingPicks = 1;
  w.phase = "insight";
  w.wave = 5;
  w.insightRerollWave = 5;
  w.insightRerolls = 0;
  w.material = 50;
  w.rollInsights();
  const cost1 = w.insightRerollCost();
  const ok1 = w.rerollInsights();
  const after1 = { cost: w.insightRerollCost(), material: w.material, rerolls: w.insightRerolls, len: w.insightOptions.length };
  w.material = 0;
  const ok2 = w.rerollInsights();
  const after2 = { material: w.material, rerolls: w.insightRerolls };

  return { lv1, lv5, lv12, lv20, floor, cost1, ok1, after1, ok2, after2 };
});

console.log(JSON.stringify(run, null, 1));

const fail = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

fail(run.lv1.len === 4 && run.lv1.unique === 4, "四张应互不相同：" + JSON.stringify(run.lv1));
fail(run.floor.l1 === 1, "Lv1 不该保底：" + run.floor.l1);
fail(run.floor.l5 === 2, "Lv5 应保妙悟：" + run.floor.l5);
fail(run.floor.l12 === 3, "Lv12 应保顿悟：" + run.floor.l12);
fail(run.lv5.firstMin >= 2, "Lv5 首张没吃到保底：" + run.lv5.firstMin);
fail(run.lv12.firstMin === 3, "Lv12 首张没吃到顿悟保底：" + run.lv12.firstMin);
fail(run.lv20.threeInAll > run.lv1.threeInAll * 2, `高等级顿悟没变多：Lv1=${run.lv1.threeInAll} Lv20=${run.lv20.threeInAll}`);
fail(
  run.lv20.twoInAll + run.lv20.threeInAll > run.lv1.twoInAll + run.lv1.threeInAll,
  `高等级稀有卡没变多：Lv1=${run.lv1.twoInAll + run.lv1.threeInAll} Lv20=${run.lv20.twoInAll + run.lv20.threeInAll}`,
);

fail(run.cost1 === 5, "第 5 劫的首抽价应是 5：" + run.cost1);
fail(run.ok1 === true, "有灵石时应能换一批");
fail(run.after1.material === 50 - 5, "换一批没扣灵石：" + run.after1.material);
fail(run.after1.cost === 7, "换一批后价格应涨到 7：" + run.after1.cost);
fail(run.after1.len === 4, "换一批后仍应是四张：" + run.after1.len);
fail(run.ok2 === false, "灵石不够时应拒绝");
fail(run.after2.rerolls === 1, "被拒绝时不该计次：" + run.after2.rerolls);

await browser.close();
console.log("PASS");
