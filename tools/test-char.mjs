/**
 * 道体特性冒烟：multipliers 五项 + rules 五条 + 道行解锁
 * 1. 白狐暴击倍率 1.8 × 2.2 = 3.96
 * 2. 铁牛击退 ×2、孟婆噬灵 ×2 且上限跟着放大
 * 3. 诸葛自家法宝六成伤害、阵眼全场上限 4
 * 4. 药老丹药 ×1.8（只乘丹药）
 * 5. 紫霄每劫自损 12%、暴击引雷打第二只
 * 6. 无序每劫随机给 / 坊市不出法宝
 * 7. 道行不够不许入道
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

// 统一入口：把世界冻住，换成指定道体，摆一只假敌人
const setup = (id, daohen = 999) =>
  page.evaluate(
    ({ id, daohen }) => {
      const w = window.__world;
      w.update = () => {};
      w.meta.daohen = daohen;
      const okStart = w.startRun(id);
      w.enemies = [];
      w.slashes = [];
      w.bursts = [];
      w.floaters = [];
      w.projectiles = [];
      w.stats.crit = -100; // 默认不暴击，要暴击的用例自己打开
      return { okStart, charId: w.characterId, hp: w.player.hp, maxHp: w.player.maxHp };
    },
    { id, daohen },
  );

const mk = (x = 700, y = 360) =>
  page.evaluate(
    ({ x, y }) => {
      const w = window.__world;
      w.spawnAt("mountain_imp", x, y);
      const e = w.enemies[w.enemies.length - 1];
      e.hp = e.maxHp = 99999;
      return {
        x: e.x,
        y: e.y,
        r: e.r,
        hp: e.hp,
      };
    },
    { x, y },
  );

// ---- 1. 白狐暴击倍率
await setup("baihu");
const crit = await page.evaluate(() => {
  const w = window.__world;
  return w.critMultiplier();
});
check("白狐暴伤 1.8×2.2 = 3.96", Math.abs(crit - 3.96) < 1e-6, `暴击倍率 ${crit}`);

// ---- 2a. 铁牛击退 ×2
await setup("tieniu");
{
  const e = await mk(700, 360);
  const kx = await page.evaluate(() => {
    const w = window.__world;
    const e2 = w.enemies[0];
    w.applyHit(e2, 20, false, "");
    return e2.kx;
  });
  const base = await page.evaluate(() => {
    const w = window.__world;
    w.meta.daohen = 999;
    w.startRun("tulingzi");
    w.enemies = [];
    w.slashes = [];
    w.bursts = [];
    w.spawnAt("mountain_imp", 700, 360);
    const e3 = w.enemies[0];
    w.applyHit(e3, 20, false, "");
    return { kx: e3.kx, r: e3.r };
  });
  const ratio = Math.abs(base.kx) > 0 ? Math.abs(kx / base.kx) : 0;
  check("铁牛击退 ×2（同怪同伤害对比）", Math.abs(ratio - 2) < 0.06, `铁牛 ${kx.toFixed(1)} / 土灵子 ${base.kx.toFixed(1)} ×${ratio.toFixed(2)} r=${base.r}`);
}

// ---- 2b. 孟婆噬灵 ×2
await setup("mengpo");
{
  const e = await mk(700, 360);
  const heal = await page.evaluate(() => {
    const w = window.__world;
    w.bonuses.lifesteal = 50; // 50% → 上限 15%，孟婆 ×2 到 30%
    w.recomputeStats();
    w.player.maxHp = 1000; // 上限调高，避免「单次噬灵封顶 5%」卡住百分比对比
    w.player.hp = 40;
    const before = w.player.hp;
    w.applyHit(w.enemies[0], 100, false, "");
    return { before, after: w.player.hp, gain: w.player.hp - before };
  });
  check("孟婆噬灵上限翻倍（100 伤害回 20）", Math.abs(heal.gain - 20) < 0.2, `回血 ${heal.gain.toFixed(2)}`);
}

// ---- 3a. 诸葛自家法宝六成伤害
await setup("zhuge");
const own = await page.evaluate(() => {
  const w = window.__world;
  w.stats.damagePct = 0;
  w.stats.melee = 0;
  w.stats.ranged = 0;
  w.stats.elemental = 0;
  w.enemies = [];
  w.spawnAt("mountain_imp", 700, 360);
  const e = w.enemies[0];
  const def = w.weapons[0].def;
  return { dmg: w.rollDamage(def, e, false), base: def.damage };
});
check("诸葛自家法宝 ×0.6", Math.abs(own.dmg / own.base - 0.6) < 1e-6, `${own.base} → ${own.dmg.toFixed(2)}`);

// ---- 3b. 诸葛阵眼全场上限 4（用别款阵眼也占不上）
const turretCap = await page.evaluate(async () => {
  const { WEAPONS } = await import("/src/config.ts");
  const run = (id) => {
    const w = window.__world;
    w.meta.daohen = 999;
    w.startRun(id);
    w.enemies = [];
    w.turrets = [];
    w.spawnAt("mountain_imp", 700, 360);
    const target = w.enemies[0];
    // 先占 4 枚「不同款」的假阵眼
    w.turrets = [0, 1, 2, 3].map((k) => ({
      id: `fake${k}`,
      x: 500 + k * 30,
      y: 300,
      r: 16,
      life: 9,
      interval: 1,
      damage: 1,
      range: 100,
      cd: 0,
      flash: 0,
    }));
    const nine = WEAPONS.find((d) => d.id === "nine_palace");
    w.placeTurret(nine, target);
    return w.turrets.length;
  };
  return { zhuge: run("zhuge"), tulingzi: run("tulingzi") };
});
check(
  "诸葛阵眼上限 6（同场景土灵子仍按 mirrors 加）",
  turretCap.zhuge === 6 && turretCap.tulingzi === 7,
  `诸葛 ${turretCap.zhuge} 枚 / 土灵子 ${turretCap.tulingzi} 枚`,
);

// ---- 3c. 阵眼手感：阵师单款不限、威力 ×2 且久驻、吃攻速；非阵师不受影响
const turretFeel = await page.evaluate(async () => {
  const { WEAPONS } = await import("/src/config.ts");
  const run = (id, haste) => {
    const w = window.__world;
    w.meta.daohen = 999;
    w.startRun(id);
    w.enemies = [];
    w.turrets = [];
    w.stats.attackSpeed = haste;
    w.spawnAt("mountain_imp", 700, 360);
    const target = w.enemies[0];
    const disk = WEAPONS.find((d) => d.id === "array_disk");
    for (let i = 0; i < 6; i++) w.placeTurret(disk, target);
    const t = w.turrets[0];
    return {
      count: w.turrets.length,
      dmg: t.damage,
      interval: t.interval,
      life: t.life,
    };
  };
  return {
    zhuge: run("zhuge", 0),
    zhugeHaste: run("zhuge", 100),
    tulingzi: run("tulingzi", 0),
  };
});
check(
  "阵师单款可重复布（阵盘 6 枚 vs 土灵子 1 枚）",
  turretFeel.zhuge.count === 6 && turretFeel.tulingzi.count === 1,
  `诸葛 ${turretFeel.zhuge.count} / 土灵子 ${turretFeel.tulingzi.count}`,
);
check(
  "阵眼威力 ×2 且久驻（8 → 32，6 秒 → 15 秒）",
  Math.abs(turretFeel.zhuge.dmg - 32) < 1e-6 && Math.abs(turretFeel.zhuge.life - 15) < 0.6,
  `dmg ${turretFeel.zhuge.dmg.toFixed(1)} / life ${turretFeel.zhuge.life.toFixed(2)}s`,
);
check(
  "阵眼吃攻速（+100 攻速把 0.43 秒压到 0.214 秒）",
  Math.abs(turretFeel.zhugeHaste.interval - turretFeel.zhuge.interval / 2) < 0.02,
  `${turretFeel.zhuge.interval.toFixed(3)} → ${turretFeel.zhugeHaste.interval.toFixed(3)}`,
);
check(
  "土灵子阵眼不受阵师规则影响（8 伤 / 6 秒）",
  Math.abs(turretFeel.tulingzi.dmg - 8 * 1.05) < 1.2 && Math.abs(turretFeel.tulingzi.life - 6) < 0.2,
  `dmg ${turretFeel.tulingzi.dmg.toFixed(1)} / life ${turretFeel.tulingzi.life.toFixed(2)}s`,
);

// ---- 4. 药老丹药 ×1.8
await setup("yaolao");
const pill = await page.evaluate(() => {
  const w = window.__world;
  w.phase = "shop";
  w.material = 100;
  w.bonuses = {};
  w.recomputeStats();
  w.shop.slots = [
    { kind: "pill", id: "fake_pill", name: "试丹", tier: 1, price: 10, desc: "", effect: { damagePct: 10 } },
  ];
  w.shop.locked = [false];
  w.buy(0);
  return { damagePct: w.bonuses.damagePct ?? 0 };
});
check("药老丹药 ×1.8（+10 → +18）", Math.abs(pill.damagePct - 18) < 1e-6, `术威 +${pill.damagePct}`);

// ---- 5a. 紫霄每劫自损 12%
await setup("zixiao");
const selfHarm = await page.evaluate(() => {
  const w = window.__world;
  w.player.hp = w.player.maxHp;
  w.startWave(2);
  return { maxHp: w.player.maxHp, hp: w.player.hp };
});
{
  const loss = (selfHarm.maxHp - selfHarm.hp) / selfHarm.maxHp;
  check("紫霄每劫自损 12%", Math.abs(loss - 0.12) < 1e-6, `掉 ${(loss * 100).toFixed(1)}%`);
}

// ---- 5b. 紫霄暴击引雷
await setup("zixiao");
{
  await mk(700, 360);
  await mk(820, 360);
  const chain = await page.evaluate(() => {
    const w = window.__world;
    const a = w.enemies[0];
    const b = w.enemies[1];
    const hpBefore = 99999 - b.hp;
    w.applyHit(a, 10, true, "");
    return { bLost: 99999 - b.hp - hpBefore, slashes: w.slashes.length };
  });
  check("紫霄暴击引雷（第二只吃 6）", Math.abs(chain.bLost - 6) < 0.3, `第二只掉 ${chain.bLost.toFixed(2)} / 雷线 ${chain.slashes}`);
}

// ---- 6a. 无序每劫随机
await setup("wuxu");
const gamble = await page.evaluate(() => {
  const w = window.__world;
  w.weapons = [];
  w.bonuses = {};
  w.recomputeStats();
  const before = { weapons: w.weapons.length, keys: Object.keys(w.bonuses).length };
  w.startWave(3);
  return {
    before,
    after: { weapons: w.weapons.length, keys: Object.keys(w.bonuses).length },
    floaters: w.floaters.map((f) => f.text),
  };
});
check(
  "无序每劫赌一把（得多一件法宝或 +8 属性）",
  gamble.after.weapons > gamble.before.weapons || gamble.after.keys > gamble.before.keys,
  `法宝 ${gamble.before.weapons}→${gamble.after.weapons} / 属性 ${gamble.before.keys}→${gamble.after.keys} / ${gamble.floaters.join("、")}`,
);

// ---- 6b. 无序坊市不出法宝
await setup("wuxu");
const noWeapon = await page.evaluate(async () => {
  const w = window.__world;
  const { fillShop } = await import("/src/game/shop.ts");
  w.phase = "shop";
  w.shop.slots = [null, null, null, null];
  w.shop.locked = [false, false, false, false];
  let weaponSeen = 0;
  for (let i = 0; i < 30; i++) {
    fillShop(w.shop, 4, { wave: 8, noWeapon: true, classes: null });
    if (w.shop.slots.some((g) => g && g.kind === "weapon")) weaponSeen++;
  }
  return weaponSeen;
});
check("无序坊市不出法宝（30 次重铺 0 次）", noWeapon === 0, `出现法宝货 ${noWeapon} 次`);

// ---- 7. 道行不够不许入道
const gate = await page.evaluate(() => {
  const w = window.__world;
  w.meta.daohen = 0;
  const r1 = w.startRun("baihu");
  const tip1 = w.titleTip;
  w.meta.daohen = 200;
  const r2 = w.startRun("baihu");
  return { r1, tip1, r2, char: w.characterId };
});
check(
  "道行 0 不能选白狐、200 可以",
  gate.r1 === false && gate.r2 === true && gate.char === "baihu" && gate.tip1.includes("道行不足"),
  `${gate.r1} → ${gate.r2} / ${gate.tip1}`,
);

console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
console.log(pass + " 项全部 PASS");
await browser.close();

