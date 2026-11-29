/**
 * 四劫主分型冒烟
 * 1. 四道劫主波各自绑定不同劫主
 * 2. 千年蜈蚣：血量倍率 36 / 毒痕 / 遁地（不吃索敌）/ 出土到玩家附近 / 40% 断四节
 * 3. 血魔老祖：吸血通道回血、75% 血分身、40% 血雨
 * 4. 雷劫化身：4 根雷柱预警、追踪雷珠、30% 全屏雷暴环会走
 * 5. 白骨道人：骨甲只他一家，火属性破甲 ×1.5，其他属性 ×0.65
 * 6. 弱点：蜈蚣吃雷 ×1.5
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
let pass = 0;
const check = (name, cond, extra = "") => {
  if (!cond) throw new Error(`FAIL ${name} ${extra}`);
  pass++;
  console.log(`PASS ${name} ${extra}`);
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 }).catch(() => {});
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(1600);

// 一局到指定劫，只留劫主，世界冻住手动驱动
const boot = (wave, id) =>
  page.evaluate(
    ({ wave, id }) => {
      const w = window.__world;
      w.update = () => {};
      w.phase = "title";
      w.setDifficulty(0);
      w.meta.daohen = 999;
      w.startRun("tulingzi");
      w.stats.maxHp = 999;
      w.player.hp = 999;
      w.startWave(wave);
      w.enemies = [];
      w.hazards = [];
      w.spawnTimer = 999;
      w.timeLeft = 999;
      w.spawnBoss(id);
      const b = w.enemies.find((e) => e.boss);
      b.hp = b.maxHp * 0.99;
      return { hp: b.hp, maxHp: b.maxHp, r: b.r };
    },
    { wave, id },
  );

const step = (dt, times = 1) =>
  page.evaluate(
    ({ dt, times }) => {
      const w = window.__world;
      const proto = Object.getPrototypeOf(w);
      for (let i = 0; i < times; i++) proto.update.call(w, dt, { x: 0, y: 0 });
      const b = w.enemies.find((e) => e.boss);
      return {
        hp: b ? b.hp : 0,
        maxHp: b ? b.maxHp : 0,
        buried: !!b?.boss?.buried,
        arm: !!b?.boss?.armored,
        teles: b?.boss?.teles ? b.boss.teles.length : 0,
        teleKind: b?.boss?.teles?.[0]?.kind ?? "",
        drain: !!b?.boss?.drain,
        marks: (b?.boss?.marks ?? []).slice(),
        enemies: w.enemies.length,
        hazards: w.hazards.map((h) => ({ kind: h.kind, r: Math.round(h.r) })),
        shots: w.bossShots.length,
        homing: w.bossShots.filter((s) => s.homing).length,
        px: w.player.x,
        py: w.player.y,
        bx: b ? b.x : 0,
        by: b ? b.y : 0,
      };
    },
    { dt, times },
  );

// 1) 波次绑定
const waves = await page.evaluate(async () => {
  const m = await import("/src/data/waves.json");
  const list = m.default.waves ?? m.waves ?? m.default;
  return list.filter((x) => x.boss).map((x) => `${x.wave}:${x.boss}`);
});
check(
  "四道劫主波各绑不同劫主",
  waves.join(",") === "5:bone_daoist,10:millennium_centipede,15:blood_ancestor,20:tribulation_avatar",
  waves.join(" / "),
);

// 2) 千年蜈蚣
const c10 = await boot(10, "millennium_centipede");
const centBase = await page.evaluate(() => {
  const w = window.__world;
  const b = w.enemies.find((e) => e.boss);
  return { hpMul: b.def.hpMul };
});
check("蜈蚣血量倍率 36", centBase.hpMul === 36, `hpMul ${centBase.hpMul}`);

// 毒痕：castCount % 3 === 0 那一招
const c1 = await page.evaluate(() => {
  const w = window.__world;
  const b = w.enemies.find((e) => e.boss);
  const ctrl = b.boss;
  ctrl.intro = 0;
  ctrl.cd = 0;
  ctrl.castCount = 2; // 下一招是 k=0 → 毒痕
  const proto = Object.getPrototypeOf(w);
  proto.update.call(w, 0.1, { x: 0, y: 0 });
  return { hazards: w.hazards.map((h) => h.kind), teles: ctrl.teles ? ctrl.teles.length : 0 };
});
check("蜈蚣吐毒痕（区域伤害入列）", c1.hazards.includes("poison"), `hazards ${c1.hazards.join(",")}`);

// 遁地：castCount % 3 === 1
const c2 = await page.evaluate(() => {
  const w = window.__world;
  const b = w.enemies.find((e) => e.boss);
  const ctrl = b.boss;
  ctrl.cd = 0;
  ctrl.castCount = 3; // k=1 → 遁地
  const proto = Object.getPrototypeOf(w);
  proto.update.call(w, 0.1, { x: 0, y: 0 });
  const buried = !!ctrl.buried;
  const target = Object.getPrototypeOf(w).nearestEnemyFrom.call(w, w.player.x, w.player.y, 9999);
  return { buried, targetIsBoss: !!target?.boss, burrow: ctrl.burrow };
});
check("蜈蚣遁地：埋下去且不被索敌", c2.buried && !c2.targetIsBoss, `buried ${c2.buried} / 目标仍是它 ${c2.targetIsBoss}`);

const c3 = await page.evaluate(() => {
  const w = window.__world;
  const b = w.enemies.find((e) => e.boss);
  const ctrl = b.boss;
  const proto = Object.getPrototypeOf(w);
  for (let i = 0; i < 14; i++) proto.update.call(w, 0.1, { x: 0, y: 0 }); // 1.4 秒
  return {
    buried: !!ctrl.buried,
    dist: Math.hypot(b.x - w.player.x, b.y - w.player.y),
  };
});
check("蜈蚣 1.2 秒后从玩家脚下钻出", !c3.buried && c3.dist < 90, `仍在土里 ${c3.buried} / 距离 ${Math.round(c3.dist)}`);

// 40% 断四节
const c4 = await page.evaluate(() => {
  const w = window.__world;
  const b = w.enemies.find((e) => e.boss);
  b.hp = b.maxHp * 0.39;
  const proto = Object.getPrototypeOf(w);
  proto.update.call(w, 0.05, { x: 0, y: 0 });
  const adds = w.enemies.filter((e) => !e.boss);
  return { adds: adds.length, gen: adds.map((e) => e.gen ?? 0), marks: b.boss.marks ?? [] };
});
check("蜈蚣 40% 断出四节（不带劫主 AI）", c4.adds === 4 && c4.marks.includes("split"), `adds ${c4.adds}`);

// 3) 血魔老祖
await boot(15, "blood_ancestor");
const b1 = await page.evaluate(() => {
  const w = window.__world;
  const b = w.enemies.find((e) => e.boss);
  const ctrl = b.boss;
  ctrl.intro = 0;
  ctrl.cd = 0;
  ctrl.castCount = 0; // +1 = 1 奇数 → 吸血
  // 清空玩家法宝：否则法宝伤害盖过 drain 回血，断言「劫主回血」永远是负的
  w.weapons.length = 0;
  const proto = Object.getPrototypeOf(w);
  proto.update.call(w, 0.1, { x: 0, y: 0 });
  // hunit：把劫主血拉低，方便看出回了多少
  b.hp = b.maxHp * 0.5;
  w.player.x = b.x + 90;
  w.player.y = b.y;
  w.player.hp = 999;
  return { drain: !!ctrl.drain, playerHp: w.player.hp, bossHp: b.hp, cast: ctrl.cast?.name };
});
check("血魔开吸血通道", b1.drain === true, `drain ${b1.drain}`);
check("施招后血条报招名（吸血）", b1.cast === "吸血", `cast ${b1.cast}`);

const b2 = await page.evaluate(() => {
  const w = window.__world;
  const b = w.enemies.find((e) => e.boss);
  const proto = Object.getPrototypeOf(w);
  for (let i = 0; i < 8; i++) proto.update.call(w, 0.1, { x: 0, y: 0 }); // 0.8 秒，够两跳
  return { bossHp: b.hp, maxHp: b.maxHp, playerHp: w.player.hp };
});
check(
  "吸血：劫主回血、玩家掉血",
  b2.bossHp > b1.bossHp && b2.playerHp < b1.playerHp,
  `劫主 ${Math.round(b1.bossHp)}→${Math.round(b2.bossHp)} / 玩家 ${b1.playerHp}→${Math.round(b2.playerHp)}`,
);

// 招名 2.2 秒后自己消失，否则血条下面会一直挂着上一招
const b2b = await page.evaluate(() => {
  const w = window.__world;
  const b = w.enemies.find((e) => e.boss);
  b.boss.cd = 99; // 别让它中途又放一招
  const proto = Object.getPrototypeOf(w);
  for (let i = 0; i < 16; i++) proto.update.call(w, 0.1, { x: 0, y: 0 });
  return { cast: b.boss.cast?.name ?? null };
});
check("招名 2.2 秒后消失", b2b.cast === null, `cast ${b2b.cast}`);

const b3 = await page.evaluate(() => {
  const w = window.__world;
  const b = w.enemies.find((e) => e.boss);
  b.hp = b.maxHp * 0.74;
  b.boss.drain = null;
  const proto = Object.getPrototypeOf(w);
  proto.update.call(w, 0.05, { x: 0, y: 0 });
  return { adds: w.enemies.filter((e) => !e.boss).length, marks: b.boss.marks ?? [] };
});
check("血魔 75% 召两只血分身", b3.adds === 2 && b3.marks.includes("clones"), `adds ${b3.adds}`);

const b4 = await page.evaluate(() => {
  const w = window.__world;
  const b = w.enemies.find((e) => e.boss);
  b.hp = b.maxHp * 0.39;
  const proto = Object.getPrototypeOf(w);
  proto.update.call(w, 0.05, { x: 0, y: 0 });
  return { marks: b.boss.marks ?? [] };
});
check("血魔 40% 解锁血雨", b4.marks.includes("storm"), `marks ${b4.marks.join(",")}`);

// 4) 雷劫化身
await boot(20, "tribulation_avatar");
const t1 = await page.evaluate(() => {
  const w = window.__world;
  const b = w.enemies.find((e) => e.boss);
  const ctrl = b.boss;
  ctrl.intro = 0;
  ctrl.cd = 0;
  ctrl.castCount = 2; // +1 = 3，3%3=0 → 雷柱
  const proto = Object.getPrototypeOf(w);
  b.hp = b.maxHp * 0.9;
  proto.update.call(w, 0.1, { x: 0, y: 0 });
  return { teles: ctrl.teles ? ctrl.teles.length : 0, kind: ctrl.teles?.[0]?.kind ?? "" };
});
check("雷劫四根雷柱预警", t1.teles === 4 && t1.kind === "thunder", `teles ${t1.teles} / ${t1.kind}`);

const t2 = await page.evaluate(() => {
  const w = window.__world;
  const b = w.enemies.find((e) => e.boss);
  const ctrl = b.boss;
  const proto = Object.getPrototypeOf(w);
  ctrl.cd = 0;
  ctrl.castCount = 0;
  proto.update.call(w, 0.1, { x: 0, y: 0 }); // 雷柱在落，不叠加
  ctrl.teles = null;
  ctrl.cd = 0;
  ctrl.castCount = 0;
  proto.update.call(w, 0.1, { x: 0, y: 0 }); // castCount=1 → k=1 追踪
  const shots = w.bossShots.length;
  const homing = w.bossShots.filter((s) => s.homing).length;
  return { shots, homing };
});
check("雷劫召六颗追踪雷珠", t2.homing === 6, `弹 ${t2.shots} / 追踪 ${t2.homing}`);

const t3 = await page.evaluate(() => {
  const w = window.__world;
  const b = w.enemies.find((e) => e.boss);
  b.hp = b.maxHp * 0.29;
  b.boss.marks = [];
  const proto = Object.getPrototypeOf(w);
  proto.update.call(w, 0.05, { x: 0, y: 0 });
  b.boss.cd = 0;
  b.boss.castCount = 2; // +1=3, 3%3=0 → 全屏雷暴
  proto.update.call(w, 0.1, { x: 0, y: 0 });
  const storm = w.hazards.find((h) => h.kind === "storm");
  const r0 = storm ? storm.r : 0;
  for (let i = 0; i < 10; i++) proto.update.call(w, 0.1, { x: 0, y: 0 });
  const storm2 = w.hazards.find((h) => h.kind === "storm");
  return { r0: Math.round(r0), r1: storm2 ? Math.round(storm2.r) : 0, marks: b.boss.marks ?? [] };
});
check(
  "雷劫 30% 全屏雷暴环会扩散",
  t3.marks.includes("storm") && t3.r1 > t3.r0 + 100,
  `环 r ${t3.r0}→${t3.r1}`,
);

// 5) 白骨道人骨甲 + 火属性破甲
await boot(5, "bone_daoist");
const s1 = await page.evaluate(() => {
  const w = window.__world;
  const b = w.enemies.find((e) => e.boss);
  b.boss.intro = 0;
  b.boss.age = 4; // 强制骨甲
  const proto = Object.getPrototypeOf(w);
  proto.update.call(w, 0.02, { x: 0, y: 0 });
  const armored = !!b.boss.armored;
  const hits = {};
  for (const el of ["metal", "fire"]) {
    b.hp = 1e6;
    const before = b.hp;
    proto.applyHit.call(w, b, 100, false, el);
    hits[el] = before - b.hp;
  }
  return { armored, hits };
});
check("白骨道人进骨甲", s1.armored === true, `armored ${s1.armored}`);
check(
  "骨甲：普通属性按 ×0.65 减伤、火属性破甲且吃弱点 ×1.5",
  Math.abs(s1.hits.metal - 65) < 1e-6 && Math.abs(s1.hits.fire - 150) < 1e-6,
  `金 ${s1.hits.metal} / 火 ${s1.hits.fire}`,
);

// 6) 弱点：蜈蚣吃雷 ×1.5
await boot(10, "millennium_centipede");
const w1 = await page.evaluate(() => {
  const w = window.__world;
  const b = w.enemies.find((e) => e.boss);
  const proto = Object.getPrototypeOf(w);
  const hits = {};
  for (const el of ["wood", "thunder"]) {
    b.hp = 1e6;
    const before = b.hp;
    proto.applyHit.call(w, b, 100, false, el);
    hits[el] = before - b.hp;
  }
  return hits;
});
check(
  "弱点：蜈蚣吃雷 ×1.5",
  Math.abs(w1.thunder - 150) < 1e-6 && Math.abs(w1.wood - 100) < 1e-6,
  `木 ${w1.wood} / 雷 ${w1.thunder}`,
);

// 7) 狂暴的三种触发：血量 / 9 秒 / 锁波开始
await boot(5, "bone_daoist");
const r1 = await page.evaluate(() => {
  const w = window.__world;
  const b = w.enemies.find((e) => e.boss);
  const ctrl = b.boss;
  const out = {};
  ctrl.intro = 0;
  ctrl.age = 9.1;
  b.hp = b.maxHp;
  w.timeLeft = 20;
  w.gateStarted = false;
  w.updateBoss(b, 0.016);
  out.byAge = ctrl.raged;
  ctrl.age = 1;
  b.hp = b.maxHp;
  w.timeLeft = 0;
  w.gateStarted = true;
  w.updateBoss(b, 0.016);
  out.byGate = ctrl.raged;
  ctrl.age = 1;
  w.timeLeft = 20;
  w.gateStarted = false;
  b.hp = b.maxHp * 0.3;
  w.updateBoss(b, 0.016);
  out.byHp = ctrl.raged;
  // 蜈蚣不该被狂暴红旗染红
  return out;
});
check("狂暴：9 秒兜底", r1.byAge === true, `byAge ${r1.byAge}`);
check("狂暴：锁波开启即狂暴", r1.byGate === true, `byGate ${r1.byGate}`);
check("狂暴：血量 ≤35%", r1.byHp === true, `byHp ${r1.byHp}`);

await boot(10, "millennium_centipede");
const r2 = await page.evaluate(() => {
  const w = window.__world;
  const b = w.enemies.find((e) => e.boss);
  b.boss.intro = 0;
  b.boss.age = 30;
  b.hp = b.maxHp * 0.3;
  w.updateBoss(b, 0.016);
  return b.boss.raged;
});
check("狂暴只属于白骨道人（蜈蚣不染红）", r2 === false, `rage ${r2}`);

// 8) 劫主在场时压稀杂兵：5/10/15 劫 ×1.6，最后一劫 ×2.0
const spMul = async (wave, id) => {
  await boot(wave, id);
  return page.evaluate(() => {
    const w = window.__world;
    const proto = Object.getPrototypeOf(w);
    w.timeLeft = 20;
    w.spawned = 0;
    w.spawnTimer = -1; // 立刻生成一批，然后读下一批的间隔
    proto.updateSpawn.call(w, 0.016);
    return { timer: w.spawnTimer, interval: w.waveCfg?.interval ?? 0 };
  });
};
const sm10 = await spMul(10, "millennium_centipede");
check(
  "劫主在场，刷怪间隔 ×1.6",
  Math.abs(sm10.timer - sm10.interval * 1.6) < 1e-6,
  `timer ${sm10.timer.toFixed(3)} / interval ${sm10.interval}`,
);
const sm20 = await spMul(20, "tribulation_avatar");
check(
  "最后一劫劫主在场，刷怪间隔 ×2.0",
  Math.abs(sm20.timer - sm20.interval * 2) < 1e-6,
  `timer ${sm20.timer.toFixed(3)} / interval ${sm20.interval}`,
);

console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
await browser.close();
console.log(`${pass} 项全部 PASS`);
