/**
 * 阵法冒烟：阵盘落地成眼 / 自动开火 / 同款上限 / 到寿消失；
 * 九宫阵三枚成阵与射程联动；周天星斗阵全屏星斗；招魂幡仍是召唤物。
 * 用法：node tools/test-array.mjs [url]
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
await page.evaluate(() => window.__world.startRun("tulingzi"));

const results = [];
const check = (name, ok, info) => {
  results.push({ name, ok, info });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${info ?? ""}`);
};

const setup = (count = 2) =>
  page.evaluate(async (n) => {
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
    w.enemies = [];
    for (let i = 0; i < n; i++) w.enemies.push(mk(760 + i * 40, 372));
    w.player.x = 640;
    w.player.y = 360;
    w.projectiles = [];
    w.turrets = [];
    w.barrages = [];
    w.minions = [];
    w.pending = [];
    w.slashes = [];
    w.bursts = [];
    w.stats.rangePct = 0;
    w.stats.damagePct = 0;
    w.stats.engineering = 0;
    w.stats.crit = 0;
    window.__W = WEAPONS;
    return w.enemies.length;
  }, count);

// ---- 阵盘：放一枚、寿命与参数
await setup(2);
const disk = await page.evaluate(() => {
  const w = window.__world;
  const def = window.__W.find((d) => d.id === "array_disk");
  w.updateWeapon({ def, cd: 0, baseId: def.id, baseName: def.name, tier: def.tier }, 0.016);
  const t = w.turrets[0];
  return {
    n: w.turrets.length,
    life: t?.life,
    range: t?.range,
    interval: t?.interval,
    dmg: t?.damage,
    x: t?.x,
    y: t?.y,
    ex: w.enemies[0]?.x,
    ey: w.enemies[0]?.y,
  };
});
check(
  "阵盘落地成眼（1 枚、6 秒、180 射程、落在目标处）",
  disk.n === 1 &&
    disk.life === 6 &&
    disk.range === 180 &&
    Math.abs(disk.x - disk.ex) < 1 &&
    Math.abs(disk.y - disk.ey) < 1,
  `枚数 ${disk.n} / 寿命 ${disk.life}s / 射程 ${disk.range} / 间隔 ${disk.interval}s / 单发 ${disk.dmg?.toFixed(1)}`,
);

// ---- 自动开火：0.6 秒内必出一发，且能命中近处敌人
await setup(2);
const fire = await page.evaluate(() => {
  const w = window.__world;
  const def = window.__W.find((d) => d.id === "array_disk");
  w.updateWeapon({ def, cd: 0, baseId: def.id, baseName: def.name, tier: def.tier }, 0.016);
  w.updateTurrets(0.3); // cd 初始为 interval×0.4 = 0.24
  const shots = w.projectiles.length;
  for (let i = 0; i < 6; i++) w.updateProjectiles(0.02);
  return { shots, hp: 9999 - w.enemies[0].hp, hits: w.enemies.map((e) => 9999 - e.hp) };
});
check("阵眼自动开火并命中", fire.shots === 1 && fire.hp > 0, `弹数 ${fire.shots} / 主目标掉血 ${fire.hp.toFixed(1)}`);

// ---- 同款上限：再放一次还是 1 枚
await setup(2);
const cap = await page.evaluate(() => {
  const w = window.__world;
  const def = window.__W.find((d) => d.id === "array_disk");
  const inst = { def, cd: 0, baseId: def.id, baseName: def.name, tier: def.tier };
  w.updateWeapon(inst, 0.016);
  inst.cd = 0;
  w.updateWeapon(inst, 0.016);
  return w.turrets.length;
});
check("阵盘同款上限（mirrors=1，放第二次仍 1 枚）", cap === 1, `枚数 ${cap}`);

// ---- 到期消失
await setup(2);
const expire = await page.evaluate(() => {
  const w = window.__world;
  const def = window.__W.find((d) => d.id === "array_disk");
  w.updateWeapon({ def, cd: 0, baseId: def.id, baseName: def.name, tier: def.tier }, 0.016);
  const before = w.turrets.length;
  for (let i = 0; i < 7; i++) w.updateTurrets(1);
  return { before, after: w.turrets.length };
});
check("阵眼到寿消失（6 秒后清空）", expire.before === 1 && expire.after === 0, `前 ${expire.before} → 后 ${expire.after}`);

// ---- 九宫阵：一次三枚成三角、射程按三枚互照 +50%
await setup(2);
const nine = await page.evaluate(() => {
  const w = window.__world;
  const def = window.__W.find((d) => d.id === "nine_palace");
  w.updateWeapon({ def, cd: 0, baseId: def.id, baseName: def.name, tier: def.tier }, 0.016);
  const t = w.turrets;
  const d01 = Math.hypot(t[0].x - t[1].x, t[0].y - t[1].y);
  return { n: t.length, range: t[0]?.range, ring: d01, life: t[0]?.life };
});
check(
  "九宫阵三枚成阵（三角 78、射程 200→300）",
  nine.n === 3 && Math.abs(nine.range - 300) < 1 && nine.ring > 120,
  `枚数 ${nine.n} / 三角边长 ${nine.ring.toFixed(1)} / 射程 ${nine.range?.toFixed(1)} / 寿命 ${nine.life}s`,
);

// ---- 周天星斗阵：开阵即来星斗，5 秒后停
await setup(2);
const star = await page.evaluate(() => {
  const w = window.__world;
  const def = window.__W.find((d) => d.id === "star_array");
  w.updateWeapon({ def, cd: 0, baseId: def.id, baseName: def.name, tier: def.tier }, 0.016);
  const opened = w.barrages.length;
  w.updateBarrages(0.17);
  const first = w.projectiles.length;
  w.updateBarrages(0.16);
  const second = w.projectiles.length;
  for (let i = 0; i < 40; i++) w.updateBarrages(0.16);
  return { opened, first, second, left: w.barrages.length };
});
check(
  "周天星斗阵（每 0.16 秒 8 颗、5 秒后收）",
  star.opened === 1 && star.first === 8 && star.second === 16 && star.left === 0,
  `首轮 ${star.first} 颗 / 次轮 ${star.second} 颗 / 结束后 ${star.left} 段`,
);

// ---- 回归：招魂幡仍走召唤物
await setup(2);
const banner = await page.evaluate(() => {
  const w = window.__world;
  const def = window.__W.find((d) => d.id === "soul_banner");
  w.updateWeapon({ def, cd: 0, baseId: def.id, baseName: def.name, tier: def.tier }, 0.016);
  return { minions: w.minions.length, turrets: w.turrets.length, barrages: w.barrages.length };
});
check(
  "招魂幡仍是召唤物（不误触阵眼）",
  banner.minions === 1 && banner.turrets === 0 && banner.barrages === 0,
  JSON.stringify(banner),
);

// ---- 两把招魂幡：各招一只、各占一个站位，不能叠成一个
await setup(2);
const twoBanners = await page.evaluate(() => {
  const w = window.__world;
  const def = window.__W.find((d) => d.id === "soul_banner");
  const mk = () => ({ def, cd: 0, baseId: def.id, baseName: def.name, tier: def.tier });
  w.updateWeapon(mk(), 0.016, 0);
  w.updateWeapon(mk(), 0.016, 1);
  const [a, b] = w.minions;
  return { n: w.minions.length, gap: a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0, slots: [a?.slot, b?.slot] };
});
check(
  "两把招魂幡各招一只且站位错开",
  twoBanners.n === 2 && twoBanners.gap > 20,
  `只数 ${twoBanners.n} / 间距 ${twoBanners.gap.toFixed(0)}`,
);

const failed = results.filter((r) => !r.ok);
console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
console.log(failed.length ? "FAIL" : "PASS");
await browser.close();
process.exit(failed.length || errs.length ? 1 : 0);
