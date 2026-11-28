// 武器类别套装回归：2/3/4/5/6 把阶梯加成、属性回落、合璧降档
import { chromium } from "playwright";

const URL = process.env.URL ?? "http://localhost:5174/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(URL);
await page.waitForFunction(() => window.__world, null, { timeout: 15000 });

const run = await page.evaluate(() => {
  const w = window.__world;
  w.startRun("tulingzi");
  w.update = () => {}; // 冻主循环，免得敌人乱动

  const swordDef = w.weapons[0].def; // 起始桃木剑，class = sword
  const base = {
    melee: w.stats.melee,
    crit: w.stats.crit,
    attackSpeed: w.stats.attackSpeed,
    damagePct: w.stats.damagePct,
  };

  const setCount = (n) => {
    w.weapons = [];
    for (let i = 0; i < n; i++) w.weapons.push(w.makeWeapon(swordDef, 0.3));
    w.recomputeStats();
  };

  const snap = (n) => {
    setCount(n);
    const info = w.classSetInfo("sword");
    return {
      n,
      melee: w.stats.melee - base.melee,
      crit: w.stats.crit - base.crit,
      attackSpeed: w.stats.attackSpeed - base.attackSpeed,
      damagePct: w.stats.damagePct - base.damagePct,
      tier: info.tier,
      next: info.next,
      name: info.name,
      count: info.count,
    };
  };

  const one = snap(1);
  const two = snap(2);
  const three = snap(3);
  const six = snap(6);
  const zero = snap(0);

  // 未登记类别：不认识的 class 不应报错，也不给加成
  setCount(0);
  w.weapons.push(w.makeWeapon({ ...swordDef, class: "unknown_cls" }, 0.3));
  w.recomputeStats();
  const unknown = {
    melee: w.stats.melee - base.melee,
    info: w.classSetInfo("unknown_cls"),
    counts: w.weaponClassCount(),
  };

  return { base, one, two, three, six, zero, unknown };
});

console.log(JSON.stringify(run, null, 1));

const fail = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

fail(run.one.melee === 0 && run.one.crit === 0, "1 把不该有套装：" + JSON.stringify(run.one));
fail(run.two.melee === 1 && run.two.crit === 1, "2 把剑没给 +1 近战 +1 暴击：" + JSON.stringify(run.two));
fail(run.two.tier === 2 && run.two.next === 3, "2 把档位/下一档不对：" + JSON.stringify(run.two));
fail(run.three.melee === 2, "3 把剑近战应是 2：" + JSON.stringify(run.three));
fail(run.six.melee === 6, "6 把剑近战应是 6：" + JSON.stringify(run.six));
fail(run.six.crit === 3, "6 把剑暴击应是 3：" + JSON.stringify(run.six));
fail(run.six.attackSpeed === 5, "6 把剑攻速应是 5：" + JSON.stringify(run.six));
fail(run.six.damagePct === 3, "6 把剑增伤应是 3：" + JSON.stringify(run.six));
fail(run.six.tier === 6 && run.six.next === 0, "满档判定不对：" + JSON.stringify(run.six));
fail(run.zero.melee === 0 && run.zero.crit === 0 && run.zero.attackSpeed === 0, "清空后属性没回落：" + JSON.stringify(run.zero));
fail(run.unknown.melee === 0, "未登记类别不该有加成：" + JSON.stringify(run.unknown));
fail(run.unknown.info.name === "" && run.unknown.info.tier === 0, "未登记类别档位应归零：" + JSON.stringify(run.unknown.info));

// 合璧降档：4 把同款同阶 → 合成一件（还连锁到不能合），类别数会掉
const merge = await page.evaluate(() => {
  const w = window.__world;
  w.startRun("tulingzi");
  w.update = () => {};
  const def = w.weapons[0].def;
  w.weapons = [];
  for (let i = 0; i < 4; i++) w.weapons.push(w.makeWeapon(def, 0.3));
  w.recomputeStats();
  w.phase = "shop";
  const before = {
    tier: w.classSetInfo("sword").tier,
    melee: w.stats.melee,
    attackSpeed: w.stats.attackSpeed,
    count: w.weapons.length,
  };
  const ok = w.mergeAt(0);
  const after = {
    tier: w.classSetInfo("sword").tier,
    melee: w.stats.melee,
    attackSpeed: w.stats.attackSpeed,
    count: w.weapons.length,
  };
  // 2 合 1 升一阶，剩下两件老阶的凑不回去，所以 4 件收成 3 件
  return { ok, before, after, canAgain: w.canMergeAt(0) };
});
console.log(JSON.stringify(merge, null, 1));

fail(merge.ok === true, "4 件同款应能合璧");
fail(merge.after.count === 3, "4 件合成后应剩 3 件：" + merge.after.count);
fail(merge.after.tier === 3, "合成后套装应掉到 3 档：" + merge.after.tier);
fail(merge.after.attackSpeed < merge.before.attackSpeed, "掉档后 4 档攻速加成应消失");

await browser.close();
console.log("PASS");
