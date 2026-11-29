/**
 * 精英节点冒烟：每 N 波一次强制精英、早出生血量折扣、必掉宝箱（回血 + 高阶货）
 * 照 Brotato 的精英设计：可控的高风险高收益节点。
 * 用法：node tools/test-elite.mjs [url]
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

const results = [];
const check = (name, ok, info = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${info}`);
};
const run = (fn, arg) => page.evaluate(fn, arg);

/** 触发一次生成：把 spawnTimer 清零后跑一帧 update，让 updateSpawn 出怪 */
const tickSpawn = () =>
  run(() => {
    const w = window.__world;
    w.timeLeft = 999;
    w.spawnTimer = 0;
    w.update(0.02, { x: 0, y: 0 });
  });

// ---- 1) 精英波（第 3 劫）出场精英
await run(() => window.__world.startRun("tulingzi"));
await run(() => window.__world.startWave(3));
await tickSpawn();
const eliteWave = await run(() => {
  const w = window.__world;
  const elite = w.enemies.find((e) => e.elite);
  return {
    hasElite: !!elite,
    eliteId: elite?.def.id ?? null,
    eliteHp: elite?.hp ?? 0,
    spawned: w.spawned,
  };
});
check("第 3 劫（精英波）出场精英", eliteWave.hasElite, JSON.stringify(eliteWave));

// ---- 2) 非精英波（第 4 劫）不出精英
await run(() => window.__world.startWave(4));
await tickSpawn();
const noElite = await run(() => ({
  hasElite: window.__world.enemies.some((e) => e.elite),
  spawned: window.__world.spawned,
}));
check("第 4 劫（非精英波）不出精英", !noElite.hasElite, JSON.stringify(noElite));

// ---- 3) 早出生精英（wave 3 < 12）血量 = 普通 × hpMul × earlyHpMul = ×1.875
await run(() => window.__world.startWave(3));
await tickSpawn();
const earlyHp = await run(() => {
  const w = window.__world;
  const elite = w.enemies.find((e) => e.elite);
  const id = elite.def.id;
  const eliteHp = elite.hp;
  w.enemies = [];
  w.spawnAt(id, 100, 100); // 同波同 id 的普通怪
  const normal = w.enemies[w.enemies.length - 1];
  return { eliteHp, normalHp: normal.hp, ratio: eliteHp / normal.hp };
});
check(
  "早出生精英血量 = 普通 × 1.875（2.5×0.75）",
  Math.abs(earlyHp.ratio - 1.875) < 0.01,
  JSON.stringify(earlyHp),
);

// ---- 4) 晚期精英（wave 12 ≥ 12）无折扣，血量 = 普通 × hpMul = ×2.5
await run(() => window.__world.startWave(12));
await tickSpawn();
const lateHp = await run(() => {
  const w = window.__world;
  const elite = w.enemies.find((e) => e.elite);
  const id = elite.def.id;
  const eliteHp = elite.hp;
  w.enemies = [];
  w.spawnAt(id, 100, 100);
  const normal = w.enemies[w.enemies.length - 1];
  return { eliteHp, normalHp: normal.hp, ratio: eliteHp / normal.hp };
});
check(
  "晚期精英血量 = 普通 × 2.5（无早出生折扣）",
  Math.abs(lateHp.ratio - 2.5) < 0.01,
  JSON.stringify(lateHp),
);

// ---- 5) 精英死亡必掉宝箱
await run(() => window.__world.startWave(3));
await tickSpawn();
const crateDrop = await run(() => {
  const w = window.__world;
  const elite = w.enemies.find((e) => e.elite);
  w.loots = [];
  elite.hp = 0;
  w.killEnemy(elite);
  const crate = w.loots.find((l) => l.kind === "crate");
  return { hasCrate: !!crate, crateValue: crate?.value ?? 0 };
});
check("精英死亡必掉宝箱", crateDrop.hasCrate, JSON.stringify(crateDrop));

// ---- 6) 宝箱拾取：回血 + 高阶货（tier ≥ 4 全是永久件，进 heldItems）
await run(() => window.__world.startWave(3));
await tickSpawn();
const cratePickup = await run(() => {
  const w = window.__world;
  const elite = w.enemies.find((e) => e.elite);
  w.loots = [];
  elite.hp = 0;
  w.killEnemy(elite);
  const crate = w.loots.find((l) => l.kind === "crate");
  w.player.x = crate.x;
  w.player.y = crate.y;
  w.player.hp = 10;
  const heldBefore = w.heldItems.length;
  w.updateLoot(0.02);
  return {
    hp: w.player.hp,
    crateGone: !w.loots.find((l) => l.kind === "crate"),
    gainedItem: w.heldItems.length > heldBefore,
  };
});
check("宝箱拾取回血", cratePickup.hp > 10, JSON.stringify(cratePickup));
check("宝箱拾取给高阶货", cratePickup.gainedItem, JSON.stringify(cratePickup));

const failed = results.filter((r) => !r.ok);
console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
await browser.close();
process.exit(failed.length || errs.length ? 1 : 0);
