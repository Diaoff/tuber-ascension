/**
 * 四类「假 special」落地验证：雷珠链跳、万剑符剑雨、梵钟眩晕、镇魂符定身+DOT。
 * 用法：node tools/test-special.mjs [url]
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

const setup = (spots) =>
  page.evaluate(async (list) => {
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
      actCd: 0,
      windup: 0,
      dashT: 0,
      dirX: 0,
      dirY: 0,
    });
    w.enemies = list.map(([x, y]) => mk(x, y));
    w.player.x = 640;
    w.player.y = 360;
    w.projectiles = [];
    w.rains = [];
    w.turrets = [];
    w.barrages = [];
    w.pending = [];
    w.slashes = [];
    w.bursts = [];
    w.stats.damagePct = 0;
    w.stats.ranged = 0;
    w.stats.melee = 0;
    w.stats.elemental = 0;
    w.stats.crit = 0;
    window.__W = WEAPONS;
    return w.enemies.length;
  }, spots);

// ---- 雷珠：命中第一只后跳两个，各 70% / 49%
await setup([
  [820, 360],
  [880, 360],
  [940, 360],
]);
const chain = await page.evaluate(() => {
  const w = window.__world;
  const def = window.__W.find((d) => d.id === "thunder_pearl");
  w.updateWeapon({ def, cd: 0, baseId: def.id, baseName: def.name, tier: def.tier }, 0.016);
  const bolt = w.projectiles.find((p) => p.chain);
  for (let i = 0; i < 20; i++) w.updateProjectiles(0.02);
  return {
    bolt: !!bolt,
    hits: w.enemies.map((e) => 9999 - e.hp),
    slashes: w.slashes.length,
  };
});
check(
  "雷珠链跳（主目标满伤、跳两个各 70%/49%）",
  chain.bolt &&
    chain.hits[0] > 0 &&
    Math.abs(chain.hits[1] - chain.hits[0] * 0.7) < 0.5 &&
    Math.abs(chain.hits[2] - chain.hits[0] * 0.49) < 0.5,
  `弹数带 chain ${chain.bolt} / 伤害 ${chain.hits.map((d) => d.toFixed(1)).join(" → ")}`,
);

// ---- 万剑符：6 个落点、延迟递增、全落后清空
await setup([
  [820, 300],
  [860, 360],
  [800, 400],
  [900, 330],
  [840, 250],
  [880, 420],
  [760, 360],
  [940, 380],
]);
const rain = await page.evaluate(() => {
  const w = window.__world;
  const def = window.__W.find((d) => d.id === "myriad_swords");
  w.updateWeapon({ def, cd: 0, baseId: def.id, baseName: def.name, tier: def.tier }, 0.016);
  const delays = w.rains.map((r) => Number(r.delay.toFixed(2)));
  const n = w.rains.length;
  w.updateRains(0.05);
  const mid = w.rains.length;
  w.updateRains(0.8);
  const total = w.enemies.reduce((s, e) => s + (9999 - e.hp), 0);
  return { n, delays, mid, left: w.rains.length, total };
});
check(
  "万剑符剑雨（6 把、延迟递增、落完即清）",
  rain.n === 6 &&
    rain.delays[0] === 0 &&
    rain.delays[5] === 0.6 &&
    rain.mid === 5 &&
    rain.left === 0 &&
    rain.total > 0,
  `落点 ${rain.n} / 延迟 ${rain.delays.join(",")} / 落完剩 ${rain.left} / 总伤 ${rain.total.toFixed(1)}`,
);

// ---- 梵钟：音波命中后定身，定身期间不靠近
await setup([
  [740, 360],
  [860, 360],
]);
const stun = await page.evaluate(() => {
  const w = window.__world;
  const def = window.__W.find((d) => d.id === "bang_bell" || d.id === "brahma_bell");
  w.updateWeapon({ def, cd: 0, baseId: def.id, baseName: def.name, tier: def.tier }, 0.016);
  for (let i = 0; i < 20; i++) w.updateProjectiles(0.02);
  const before = { x: w.enemies[0].x, stunT: w.enemies[0].stunT };
  for (let i = 0; i < 10; i++) w.updateEnemy(w.enemies[0], 0.03);
  const after = { x: w.enemies[0].x, stunT: w.enemies[0].stunT };
  return { before, after, hp: 9999 - w.enemies[0].hp };
});
check(
  "梵钟眩晕（命中 0.8 秒、定身期间不移动）",
  stun.before.stunT > 0.5 &&
    Math.abs(stun.after.x - stun.before.x) < 0.01 &&
    stun.after.stunT < stun.before.stunT,
  `stunT ${stun.before.stunT?.toFixed(2)} → ${stun.after.stunT?.toFixed(2)} / 位移 ${Math.abs(stun.after.x - stun.before.x).toFixed(3)} / 掉血 ${stun.hp.toFixed(1)}`,
);

// ---- 镇魂符：落地定身 1.5 秒 + 每秒 6 真伤
await setup([
  [760, 360],
  [790, 380],
]);
const root = await page.evaluate(() => {
  const w = window.__world;
  const def = window.__W.find((d) => d.id === "soul_seal");
  w.updateWeapon({ def, cd: 0, baseId: def.id, baseName: def.name, tier: def.tier }, 0.016);
  for (let i = 0; i < 30; i++) w.updateProjectiles(0.02);
  const e = w.enemies[0];
  const mark = { stunT: e.stunT, dotDps: e.dotDps, dotT: e.dotT, hp: 9999 - e.hp };
  const freezeX = e.x;
  for (let i = 0; i < 31; i++) w.updateEnemy(e, 0.01);
  const after = { hp: 9999 - e.hp, x: e.x, dotT: e.dotT };
  return { mark, after, freezeX };
});
check(
  "镇魂符定身 + 持续真伤（1.5 秒 / 6 DPS）",
  root.mark.stunT >= 1.4 &&
    root.mark.dotDps === 6 &&
    root.after.hp - root.mark.hp > 1.4 &&
    root.after.hp - root.mark.hp < 2.2 &&
    Math.abs(root.after.x - root.freezeX) < 0.01,
  `落地伤害 ${root.mark.hp.toFixed(1)} / 定身 ${root.mark.stunT}s / 0.31 秒后额外 ${(root.after.hp - root.mark.hp).toFixed(2)}`,
);

// ---- 追魂弩：目标横向挪位后子弹仍能拐弯命中
await setup([[820, 360], [1200, 600]]);
const homing = await page.evaluate(() => {
  const w = window.__world;
  const def = window.__W.find((d) => d.id === "soul_crossbow");
  w.updateWeapon({ def, cd: 0, baseId: def.id, baseName: def.name, tier: def.tier }, 0.016);
  const p = w.projectiles[0];
  const hadHome = !!p?.home;
  // 目标瞬移 120px，直线弹会打空
  w.enemies[0].y -= 120;
  for (let i = 0; i < 20; i++) w.updateProjectiles(0.02);
  return { hadHome, hp: 9999 - w.enemies[0].hp, left: w.projectiles.length };
});
check(
  "追魂弩追踪（目标挪位仍命中）",
  homing.hadHome && homing.hp > 0,
  `home ${homing.hadHome} / 掉血 ${homing.hp.toFixed(1)} / 剩余弹 ${homing.left}`,
);

// ---- 落日弓：90 宽长廊内三人全中并被打退
await setup([
  [820, 360],
  [900, 362],
  [1000, 358],
  [820, 500],
]);
const beam = await page.evaluate(() => {
  const w = window.__world;
  const def = window.__W.find((d) => d.id === "sunset_bow");
  w.stats.crit = -100; // 排掉随机暴击，比的是同一束光
  const inst = { def, cd: 0, baseId: def.id, baseName: def.name, tier: def.tier };
  w.updateWeapon(inst, 0.016);
  return {
    hps: w.enemies.map((e) => 9999 - e.hp),
    kx: w.enemies.map((e) => e.kx),
    cd: inst.cd,
    slashes: w.slashes.length,
  };
});
{
  const onLine = beam.hps.slice(0, 3).every((d) => d > 0);
  const offLine = beam.hps[3] === 0;
  const pushed = beam.kx[0] > 0 && beam.kx[1] > 0;
  check(
    "落日弓光束（长廊三人全中、侧边不打、击退）",
    onLine && offLine && pushed && beam.cd > 0.9 && beam.slashes === 1,
    `伤害 ${beam.hps.map((d) => d.toFixed(0)).join("/")} / kx ${beam.kx.map((k) => k.toFixed(0)).join("/")} / cd ${beam.cd?.toFixed(2)}`,
  );
}

// ---- 照妖镜：把射程内的敌方弹打回去，伤害 ×1.5
await setup([[820, 360]]);
const mirror = await page.evaluate(() => {
  const w = window.__world;
  const def = window.__W.find((d) => d.id === "demon_mirror");
  w.stats.crit = -100;
  w.bossShots = [
    { x: 700, y: 360, vx: 0, vy: 0, r: 5.5, damage: 10, life: 2, maxLife: 2, tone: "ghost" },
  ];
  w.updateWeapon({ def, cd: 0, baseId: def.id, baseName: def.name, tier: def.tier }, 0.016);
  const p = w.projectiles[0];
  const left = w.bossShots.length;
  for (let i = 0; i < 25; i++) w.updateProjectiles(0.02);
  return { left, dmg: p?.damage, hasHome: !!p?.home, hp: 9999 - w.enemies[0].hp };
});
check(
  "照妖镜反射（吞掉敌弹、伤害 10→15、打回敌人）",
  mirror.left === 0 && Math.abs(mirror.dmg - 15) < 0.01 && mirror.hasHome && mirror.hp > 0,
  `剩余敌弹 ${mirror.left} / 反射伤害 ${mirror.dmg} / 命中 ${mirror.hp.toFixed(1)}`,
);

// ---- 吸妖葫芦：把怪往身上拽、抓一把、灵石 +15%
await setup([[700, 360]]);
const gourd = await page.evaluate(() => {
  const w = window.__world;
  const def = window.__W.find((d) => d.id === "demon_gourd");
  w.stats.crit = -100;
  const inst = { def, cd: 0, baseId: def.id, baseName: def.name, tier: def.tier };
  w.weapons = [inst];
  const x0 = w.enemies[0].x;
  w.updateWeapon(inst, 0.016);
  return { x0, x1: w.enemies[0].x, hp: 9999 - w.enemies[0].hp, bonus: w.suctionBonus };
});
check(
  "吸妖葫芦（拽近、抓伤、灵石 +15%）",
  gourd.x1 < gourd.x0 - 15 && gourd.hp > 0 && Math.abs(gourd.bonus - 0.15) < 0.001,
  `x ${gourd.x0} → ${gourd.x1.toFixed(1)} / 掉血 ${gourd.hp.toFixed(1)} / 灵石加成 ${(gourd.bonus * 100).toFixed(0)}%`,
);

// ---- 回归：火符仍走爆裂弹，不是 chain
await setup([[760, 360]]);
const fire = await page.evaluate(() => {
  const w = window.__world;
  const def = window.__W.find((d) => d.id === "fire_talisman" || d.id === "fire_run");
  w.updateWeapon({ def, cd: 0, baseId: def.id, baseName: def.name, tier: def.tier }, 0.016);
  const p = w.projectiles[0];
  return { kind: p?.kind, chain: !!p?.chain, root: !!p?.root, explode: p?.explodeRadius };
});
check(
  "火符仍是爆裂弹（不误触 chain/root）",
  fire.kind === "shell" && !fire.chain && !fire.root && fire.explode > 0,
  JSON.stringify(fire),
);

const failed = results.filter((r) => !r.ok);
console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
console.log(failed.length ? "FAIL" : "PASS");
await browser.close();
process.exit(failed.length || errs.length ? 1 : 0);
