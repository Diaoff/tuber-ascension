/**
 * 材料冒烟：一份材料 = 经验 + 金币；纯赏银只给钱；地面 50 份合并；袋中剩料下波释放。
 * 用法：node tools/test-loot.mjs [url]
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(1400);

const run = await page.evaluate(() => {
  const w = window.__world;
  w.update = () => {}; // 冻住主循环：这里要手动喂帧给 updateLoot
  w.startRun("tulingzi");
  w.phase = "wave";
  w.timeLeft = 999;

  const resetXp = () => {
    w.xp = 0;
    w.level = 0;
    w.xpNext = 16;
    w.pendingPicks = 0;
  };
  const put = (kind, value, xp, dx = 0, dy = 0) => {
    w.loots.push({
      kind,
      lured: false,
      x: w.player.x + dx,
      y: w.player.y + dy,
      vx: 0,
      vy: 0,
      value,
      xp,
      spin: 0,
      life: 999,
    });
  };
  const sweep = (frames = 24, dt = 0.1) => {
    for (let i = 0; i < frames; i++) w.updateLoot(dt);
  };

  // 1) 材料：一份同时给经验与金币
  resetXp();
  w.material = 100;
  put("mat", 8, 8, 2, 0);
  sweep();
  const matPick = {
    material: w.material,
    xp: w.xp,
    level: w.level,
    picks: w.pendingPicks,
    left: w.loots.length,
  };

  // 2) 纯赏银：只给钱，一点经验都不给
  resetXp();
  w.material = 100;
  put("gold", 10, undefined, 2, 0);
  sweep();
  const goldPick = { material: w.material, xp: w.xp, level: w.level };

  // 3) 升级只看经验：经验够了就升，金币不被扣
  resetXp();
  w.material = 100;
  w.gainXp(17);
  const levelUp = {
    level: w.level,
    xp: w.xp,
    xpNext: w.xpNext,
    material: w.material,
    picks: w.pendingPicks,
  };
  // 再灌一大笔，连着升好几级，灵石仍不该动
  w.gainXp(200);
  const levelUp2 = { level: w.level, material: w.material, picks: w.pendingPicks };

  // 4) 地面 50 份上限：超出的并到最近一份，价值不丢
  resetXp();
  w.loots = [];
  const px = w.player.x;
  const py = w.player.y;
  for (let i = 0; i < 60; i++) w.pushLoot("mat", px + 40 + i * 3, py, 1, 1);
  const ground = {
    count: w.loots.length,
    gold: w.loots.reduce((a, l) => a + l.value, 0),
    xp: w.loots.reduce((a, l) => a + (l.xp ?? 0), 0),
    bulk: w.loots.filter((l) => l.bulk).length,
  };

  // 5) 没捡完的打包：本波清场时进袋子，物料不直接变钱
  //    先把手上的采灵归零，免得波末复利把账搅混（采灵单独在最后测）
  resetXp();
  w.stats.harvesting = 0;
  w.loots = [];
  w.material = 0;
  put("mat", 8, 8, 400, 0);
  put("gold", 6, undefined, 420, 0);
  put("mat", 5, 5, 440, 0);
  const beforeBag = { material: w.material, xp: w.xp, loots: w.loots.length };
  w.endWave();
  const bagAfter = { ...w.bag, material: w.material, phase: w.phase, picks: w.pendingPicks };

  // 6) 下一波开场释放：捡起来，金币与经验一起补发
  w.startWave(2);
  const released = { loots: w.loots.length, bag: { ...w.bag }, bulk: w.loots.filter((l) => l.bulk).length };
  const matBefore = w.material;
  const xpBefore = w.xp;
  sweep(30, 0.1);
  const afterRelease = { material: w.material - matBefore, xp: w.xp - xpBefore, level: w.level, loots: w.loots.length };

  // 7) 灵果仍是回血，不掺和材料账
  w.player.hp = w.player.maxHp - 20;
  put("fruit", 12, undefined, 2, 0);
  sweep();
  const fruit = { hp: w.player.hp, max: w.player.maxHp };

  // 8) 采灵复利：波末按采灵值发材料（经验金币都发），发完自己涨 5%
  w.stats.harvesting = 10;
  w.reapMul = 1;
  w.reapTotal = 0;
  w.loots = [];
  w.wave = 1;
  w.material = 0;
  w.endWave();
  const reap1 = { material: w.material, reapTotal: w.reapTotal, mul: w.reapMul, picked: w.pendingPicks };
  w.material = 0;
  w.wave = 2;
  w.endWave();
  const reap2 = { material: w.material, reapTotal: w.reapTotal, mul: w.reapMul };
  w.material = 0;
  w.wave = 3;
  w.endWave();
  const reap3 = { material: w.material, reapTotal: w.reapTotal, mul: w.reapMul };

  return { matPick, goldPick, levelUp, levelUp2, ground, beforeBag, bagAfter, released, afterRelease, fruit, reap1, reap2, reap3 };
});

console.log(JSON.stringify(run, null, 1));

const fail = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
fail(run.matPick.material === 108, "材料没给金币：" + run.matPick.material);
fail(run.matPick.xp === 8 && run.matPick.level === 0 && run.matPick.picks === 0, "材料没把修为记进经验池：" + JSON.stringify(run.matPick));
fail(run.matPick.left === 0, "材料没被拾取");
fail(run.goldPick.material === 110, "纯赏银没给金币：" + run.goldPick.material);
fail(run.goldPick.xp === 0, "纯赏银不该给经验：" + run.goldPick.xp);
fail(run.levelUp.level === 1, "经验够了没升级：" + run.levelUp.level);
fail(run.levelUp.xp === 1, "升级后经验没扣干净：" + run.levelUp.xp);
fail(run.levelUp.xpNext > 16, "下一档阈值没变高：" + run.levelUp.xpNext);
fail(run.levelUp.material === 100, "升级动了金币：" + run.levelUp.material);
fail(run.levelUp.picks === 1, "升级没攒下悟道次数");
fail(run.levelUp2.level > 3, "连升没生效：" + run.levelUp2.level);
fail(run.levelUp2.material === 100, "连升动了金币：" + run.levelUp2.material);
fail(run.ground.count <= 50, "地面超过 50 份：" + run.ground.count);
fail(run.ground.gold === 60 && run.ground.xp === 60, "合并后价值丢了：" + JSON.stringify(run.ground));
fail(run.ground.bulk > 0, "合并出来的份没标 bulk");
fail(run.bagAfter.count === 3, "打包份数不对：" + run.bagAfter.count);
fail(run.bagAfter.gold === 19 && run.bagAfter.xp === 13, "打包价值不对：" + JSON.stringify(run.bagAfter));
fail(run.beforeBag.material === 0, "打包前就不该有收入");
fail(run.bagAfter.material === run.beforeBag.material + 3 + 1, "劫赏之外不该进账：" + run.bagAfter.material);
fail(run.released.loots > 0 && run.released.bag.count === 0, "袋子没释放：" + JSON.stringify(run.released));
fail(run.afterRelease.material >= 19, "释放的材料没补金币：" + run.afterRelease.material);
fail(run.afterRelease.xp >= 13, "释放的材料没补经验：" + run.afterRelease.xp);
fail(run.afterRelease.loots === 0, "释放的材料没捡干净：" + run.afterRelease.loots);
fail(run.fruit.hp === run.fruit.max - 8, "灵果回血不对：" + JSON.stringify(run.fruit));
fail(run.reap1.reapTotal === 10, "采灵首劫没发 10 份：" + JSON.stringify(run.reap1));
fail(run.reap1.material === 4 + 10, "采灵没进灵石：" + run.reap1.material);
fail(Math.abs(run.reap1.mul - 1.05) < 1e-9, "复利没涨 5%：" + run.reap1.mul);
fail(run.reap2.reapTotal === 20, "第二劫采灵没累计：" + JSON.stringify(run.reap2));
fail(run.reap2.material === 5 + 10, "第二劫采灵份数不对：" + run.reap2.material);
fail(run.reap3.material === 6 + 11, "第三劫没吃到 5% 复利：" + run.reap3.material);
if (errs.length) throw new Error("页面报错：" + errs.join(" | "));

await browser.close();
console.log("PASS");
