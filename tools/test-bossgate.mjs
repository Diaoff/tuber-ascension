/**
 * 劫主锁波冒烟
 * 1. 非劫主波：倒计时走完直接过劫
 * 2. 劫主波：倒计时走完而劫主仍在 → 不过劫，进锁波
 * 3. 锁波只提示一次，且不再补兵
 * 4. 锁波中斩掉劫主 → 正常过劫、满额劫赏
 * 5. 锁波期满 → 劫主遁走、只给三成劫赏
 * 6. 锁波状态在下一劫开局被清空
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const VW = 1440;
const VH = 900;

let pass = 0;
const check = (name, cond, extra = "") => {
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

// 一局到指定劫：世界冻住，手动驱动 update
const boot = (wave) =>
  page.evaluate((wave) => {
    const w = window.__world;
    w.update = () => {};
    w.phase = "title";
    w.setDifficulty(0);
    w.meta.daohen = 999;
    w.startRun("tulingzi");
    w.stats.maxHp = 9999;
    w.player.hp = 9999;
    w.startWave(wave);
    w.timeLeft = 0.02;
    return { wave: w.wave, boss: !!w.waveCfg.boss, budget: w.waveBudget };
  }, wave);

const tick = (dt, times = 1) =>
  page.evaluate(
    ({ dt, times }) => {
      const w = window.__world;
      const proto = Object.getPrototypeOf(w);
      for (let i = 0; i < times; i++) proto.update.call(w, dt, { x: 0, y: 0 });
      const boss = w.enemies.find((e) => e.boss && e.hp > 0);
      return {
        phase: w.phase,
        timeLeft: w.timeLeft,
        gateLeft: w.gateLeft,
        gateStarted: w.gateStarted,
        escaped: w.bossEscaped,
        bossHp: boss ? boss.hp : 0,
        spawned: w.spawned,
        reward: w.lastReward,
        material: w.material,
      };
    },
    { dt, times },
  );

// 1) 非劫主波：直接过劫
const w4 = await boot(4);
check("第 4 劫不是劫主波", w4.boss === false, `boss ${w4.boss}`);
const a = await tick(0.1);
check("非劫主波倒计时走完直接过劫", a.phase === "insight" && !a.gateStarted, `phase ${a.phase} / gate ${a.gateStarted}`);

// 2) 劫主波：倒计时走完但劫主仍在 → 进锁波
const w5 = await boot(5);
check("第 5 劫是劫主波", w5.boss === true, `boss ${w5.boss}`);
await page.evaluate(() => {
  const w = window.__world;
  w.spawnBoss("bone_daoist");
});
const b = await tick(0.1);
check(
  "劫主仍在时不许过劫，改入锁波",
  b.phase === "wave" && b.gateStarted && b.timeLeft === 0 && b.gateLeft > 29.8,
  `phase ${b.phase} / gateLeft ${b.gateLeft.toFixed(2)}`,
);
check("锁波后劫主还站着", b.bossHp > 0, `boss hp ${Math.round(b.bossHp)}`);

// 3) 锁波不再补兵
await page.evaluate(() => {
  const w = window.__world;
  w.spawned = 0;
  w.spawnTimer = 0;
});
const c = await tick(1, 3);
check("锁波期间不再刷小怪", c.spawned === 0 && c.phase === "wave", `spawned ${c.spawned} / gateLeft ${c.gateLeft.toFixed(1)}`);
check("锁波只提示一次（gateStarted 不复位）", c.gateStarted === true, `gateStarted ${c.gateStarted}`);

// 4) 锁波中斩掉劫主 → 正常过劫、满额劫赏
const beforeMat = c.material;
const reapBefore = await page.evaluate(() => window.__world.reapNow());
await page.evaluate(() => {
  const w = window.__world;
  const boss = w.enemies.find((e) => e.boss);
  if (boss) boss.hp = 0;
});
const d = await tick(0.1);
check("斩掉劫主后正常过劫", d.phase === "insight" && !d.escaped, `phase ${d.phase} / escaped ${d.escaped}`);
check(
  "斩首给满额劫赏（3 + 5，外加采灵）",
  d.reward === 8 && d.material - beforeMat === 8 + reapBefore,
  `reward ${d.reward} / 灵石 +${d.material - beforeMat}（其中采灵 ${reapBefore}）`,
);

// 5) 锁波期满未斩 → 劫主遁走、只给三成
const w5b = await boot(5);
await page.evaluate(() => {
  const w = window.__world;
  w.spawnBoss("bone_daoist");
  // 早期伤害系数收紧后，站桩挨劫主 61 秒会先死；本用例只验「期满遁走」，给足血量
  w.player.maxHp = 100000;
  w.player.hp = 100000;
});
const e1 = await tick(0.1); // 进锁波，gateLeft = 60
const e2 = await tick(1, 61); // 走满 61 秒
check("锁波期满劫主遁走", e2.escaped === true && e2.phase === "insight", `escaped ${e2.escaped} / phase ${e2.phase}`);
check(
  "遁走只给三成劫赏（ceil(8/3) = 3）",
  e2.reward === 3,
  `reward ${e2.reward}（斩首为 8）`,
);
check("gateLeft 归零", e2.gateLeft === 0, `gateLeft ${e2.gateLeft}`);

// 6) 下一劫清空锁波状态
await page.evaluate(() => {
  const w = window.__world;
  w.phase = "shop";
  w.continueFromShop();
});
const f = await page.evaluate(() => {
  const w = window.__world;
  return { phase: w.phase, wave: w.wave, gateLeft: w.gateLeft, gateStarted: w.gateStarted, escaped: w.bossEscaped };
});
check(
  "新一劫锁波状态清零",
  f.wave === 6 && f.gateLeft === 0 && f.gateStarted === false && f.escaped === false,
  `第 ${f.wave} 劫 / gate ${f.gateStarted} / escaped ${f.escaped}`,
);

// 7) 最后一劫：劫主遁走不算通关
const w20 = await boot(20);
await page.evaluate(() => {
  const w = window.__world;
  // 只留劫主，免得 30 只小怪在 31 秒里把玩家磨死（这里测的是锁波，不是抗压）
  w.enemies = [];
  w.player.hp = 99999;
  w.spawnBoss("bone_daoist");
  const b = w.enemies.find((e) => e.boss);
  if (b) {
    b.hp = 9e6;
    b.maxHp = 9e6;
    b.damage = 1;
  }
});
const g1 = await tick(0.1);
const g2 = await tick(1, 61); // 斩首窗 60 秒
check(
  "第 20 劫劫主遁走 → 不算通关",
  w20.boss === true && g2.escaped === true && g2.phase === "dead",
  `phase ${g2.phase} / escaped ${g2.escaped}`,
);

console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
await browser.close();
console.log(`${pass} 项全部 PASS`);
