/**
 * 剑类特殊机制冒烟：青霜剑暴击贯穿、三才剑三段、诛仙剑剑阵。
 * 用法：node tools/test-sword.mjs [url]
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));
page.on("console", (m) => {
  if (m.type() === "error") errs.push("CONSOLE " + m.text());
});

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(2600);
await page.evaluate(() => window.__world.startRun("qingshuang"));

const setup = () =>
  page.evaluate(async () => {
    const { WEAPONS, ENEMIES } = await import("/src/config.ts");
    const w = window.__world;
    const dummy = (ENEMIES ?? []).find((e) => !e.boss) ?? (ENEMIES ?? [])[0];
    const mk = (x, y) => ({
      def: dummy,
      x,
      y,
      r: 16,
      hp: 9999,
      maxHp: 9999,
      speed: 0,
      damage: 0,
      tags: dummy?.tags ?? [],
      flash: 0,
      kx: 0,
      ky: 0,
      wobble: 0,
      spawnT: 1,
    });
    w.enemies = [mk(760, 360), mk(880, 366), mk(1000, 352)];
    w.player.x = 640;
    w.player.y = 360;
    w.projectiles = [];
    w.pending = [];
    w.arrays = [];
    w.slashes = [];
    w.bursts = [];
    window.__W = WEAPONS;
    window.__mk = mk;
    return w.enemies.length;
  });

const results = [];
const check = (name, ok, info) => {
  results.push({ name, ok, info });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${info ?? ""}`);
};

// ---- 青霜剑：暴击必中时，顺剑势贯穿身后两个敌人
await setup();
await page.evaluate(() => {
  const w = window.__world;
  w.stats.crit = 100; // 暴击拉满，排除随机
  const def = window.__W.find((d) => d.id === "frost_sword");
  window.__before = w.enemies.map((e) => e.hp);
  w.swordStrike(def, w.enemies[0]);
});
const pierce = await page.evaluate(() => {
  const w = window.__world;
  return {
    after: w.enemies.map((e) => e.hp),
    slashes: w.slashes.length,
  };
});
{
  const dmg0 = 9999 - pierce.after[0];
  const dmg1 = 9999 - pierce.after[1];
  const dmg2 = 9999 - pierce.after[2];
  // count: 2 —— 顺着剑势连穿身后两人，各 60%
  const ok =
    dmg0 > 0 &&
    Math.abs(dmg1 - dmg0 * 0.6) < 1 &&
    Math.abs(dmg2 - dmg0 * 0.6) < 1;
  check("青霜剑暴击贯穿（身后两个各吃 60%）", ok, `主目标 ${dmg0.toFixed(1)} / 身后 ${dmg1.toFixed(1)} / 更远 ${dmg2.toFixed(1)}`);
}

// ---- 三才剑：一次出手 = 三段，后两段延迟结算
await setup();
await page.evaluate(() => {
  const w = window.__world;
  w.stats.crit = 0;
  const def = window.__W.find((d) => d.id === "trinity_sword");
  w.swordStrike(def, w.enemies[0]);
});
const t1 = await page.evaluate(() => ({
  pending: window.__world.pending.length,
  hp: window.__world.enemies[0].hp,
}));
await page.evaluate(() => window.__world.updateFx(0.2));
const t2 = await page.evaluate(() => ({
  pending: window.__world.pending.length,
  hp: window.__world.enemies[0].hp,
  dmg: 9999 - window.__world.enemies[0].hp,
}));
check(
  "三才剑三段（首击即落、两段进队列并在 0.2 秒内结算完）",
  t1.pending === 2 && t2.pending === 0 && t2.dmg > 9999 - t1.hp,
  `首段伤害 ${(9999 - t1.hp).toFixed(1)} / 三段合计 ${t2.dmg.toFixed(1)}`,
);

// ---- 诛仙剑：剑阵落地、四段结算、范围覆盖
await setup();
await page.evaluate(() => {
  const w = window.__world;
  const def = window.__W.find((d) => d.id === "immortal_slayer");
  w.castSwordArray(def, w.enemies[0]);
});
const a0 = await page.evaluate(() => ({
  arrays: window.__world.arrays.length,
  radius: window.__world.arrays[0]?.radius,
  ticks: window.__world.arrays[0]?.ticks,
}));
await page.evaluate(() => {
  // 剑阵 life = 4 × 0.22 + 0.5 = 1.38s，多推一点让阵自然散掉
  for (let i = 0; i < 16; i++) window.__world.updateFx(0.1);
});
const a1 = await page.evaluate(() => {
  const w = window.__world;
  return {
    arrays: w.arrays.length,
    hp: w.enemies.map((e) => 9999 - e.hp),
  };
});
{
  const allHit = a1.hp.every((d) => d > 0);
  const fourTicks = a1.hp[0] > 0 && a1.arrays === 0;
  check(
    "诛仙剑剑阵（320 半径内全员 4 段、阵散）",
    a0.arrays === 1 && a0.radius >= 300 && a0.ticks === 4 && allHit && fourTicks,
    `半径 ${a0.radius} / 段数 ${a0.ticks} / 三人受伤 ${a1.hp.map((d) => d.toFixed(0)).join(",")}`,
  );
}

// ---- 逐月剑：对人族 +25%（邪修、傀儡师）
await setup();
await page.evaluate(() => {
  const w = window.__world;
  w.stats.crit = 0;
  w.enemies[0].tags = ["ren"];
  const def = window.__W.find((d) => d.id === "zhuyue_sword");
  w.swordStrike(def, w.enemies[0]);
  window.__vsRen = 9999 - w.enemies[0].hp;
});
await setup();
await page.evaluate(() => {
  const w = window.__world;
  w.stats.crit = 0;
  w.enemies[0].tags = ["yao"];
  const def = window.__W.find((d) => d.id === "zhuyue_sword");
  w.swordStrike(def, w.enemies[0]);
  window.__vsYao = 9999 - w.enemies[0].hp;
});
{
  const vsRen = await page.evaluate(() => window.__vsRen);
  const vsYao = await page.evaluate(() => window.__vsYao);
  check(
    "逐月剑对人 +25%",
    Math.abs(vsRen - vsYao * 1.25) < 1,
    `对人 ${vsRen.toFixed(1)} / 对妖 ${vsYao.toFixed(1)}`,
  );
}

// ---- 疾风剑：每次命中堆攻速
await setup();
const ramp = await page.evaluate(() => {
  const w = window.__world;
  w.rampSpeed = 0;
  w.stats.crit = 0;
  const def = window.__W.find((d) => d.id === "gale_sword");
  w.swordStrike(def, w.enemies[0]);
  return { ramp: w.rampSpeed, timer: w.rampTimer, hp: 9999 - w.enemies[0].hp };
});
check("疾风剑命中堆攻速", ramp.ramp >= 0.029 && ramp.timer > 0, `+${(ramp.ramp * 100).toFixed(0)}% 攻速 / 首击 ${ramp.hp.toFixed(1)}`);

// ---- 太虚剑：不靠暴击的直线贯通（身后两个各 70%）
await setup();
const tx = await page.evaluate(() => {
  const w = window.__world;
  w.stats.crit = 0;
  const def = window.__W.find((d) => d.id === "taixu_sword");
  w.swordStrike(def, w.enemies[0]);
  return w.enemies.map((e) => 9999 - e.hp);
});
check(
  "太虚剑直线贯通（身后两个各 70%）",
  tx[0] > 0 && Math.abs(tx[1] - tx[0] * 0.7) < 1 && Math.abs(tx[2] - tx[0] * 0.7) < 1,
  tx.map((d) => d.toFixed(1)).join(" / "),
);

// ---- 回归：普通剑（竹叶剑）仍是单段、无贯穿
await setup();
const plain = await page.evaluate(() => {
  const w = window.__world;
  w.stats.crit = 0;
  // 拉近到射程内：扇面里两只 + 身后一只
  w.enemies = [window.__mk(700, 372), window.__mk(722, 336), window.__mk(560, 360)];
  const def = window.__W.find((d) => d.id === "bamboo_sword");
  w.swordStrike(def, w.enemies[0]);
  return w.enemies.map((e) => 9999 - e.hp);
});
check(
  "普通剑挥砍打全体：扇内副目标 80%、身后不中",
  plain[0] > 0 && Math.abs(plain[1] - plain[0] * 0.8) < 1 && plain[2] === 0,
  plain.map((d) => d.toFixed(1)).join(" / "),
);

const failed = results.filter((r) => !r.ok);
console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
console.log(failed.length ? "FAIL" : "PASS");
await browser.close();
process.exit(failed.length || errs.length ? 1 : 0);
