/**
 * 近战冒烟：贴身加价、石锁击退、金刚拳攻速堆叠、药杵回血、狐尾鞭扇形
 * 用法：node tools/test-melee.mjs [url]
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(2600);
await page.evaluate(() => {
  const w = window.__world;
  w.update = () => {}; // 冻结主循环，逐条手动出手
  w.startRun("tulingzi");
  w.startWave(8);
  w.enemies = [];
  w.bossTimer = 0;
});

const results = [];
const check = (name, ok, info) => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${info ?? ""}`);
};

const run = (fn, arg) => page.evaluate(fn, arg);

// ---- 贴身加价：同样一件石锁，55 距离的平均伤害应高于 105 距离
// 锁死随机数，排除 5% 暴击抖动（否则 24 次采样误差会盖过 13% 的档差）。
// 注意：伤害管线走 util 的 Alea 统一随机源，stub Math.random 管不到它——
// 必须 setSeed（M28：不锁种子时这条断言是掷硬币，ratio 会在 1.07~1.20 间跳）。
const critOff = await run(() => {
  window.__rnd = Math.random;
  Math.random = () => 0.99;
  return true;
});
await run(async () => {
  const { setSeed } = await import("/src/core/util.ts");
  setSeed(7);
  return true;
});
const close = await run(async () => {
  const { WEAPONS } = await import("/src/config.ts");
  const w = window.__world;
  const def = WEAPONS.find((x) => x.id === "stone_lock");
  const px = w.player.x;
  const py = w.player.y;

  const sample = (d) => {
    w.enemies = [];
    w.spawnAt("mountain_imp", px + d, py);
    const e = w.enemies[w.enemies.length - 1];
    e.maxHp = 1e9;
    e.hp = 1e9;
    let total = 0;
    for (let i = 0; i < 24; i++) {
      const before = e.hp;
      w.meleeStrike(def, e, true);
      total += before - e.hp;
      e.hp = 1e9;
    }
    return total / 24;
  };
  const near = sample(55);
  const far = sample(105);
  return { near: Number(near.toFixed(1)), far: Number(far.toFixed(1)), ratio: Number((near / far).toFixed(2)) };
});
check("贴身 55 距离的伤害高于 105 距离（≈1.14 倍）", close.ratio >= 1.12, JSON.stringify(close));
await run(() => {
  Math.random = window.__rnd;
});

// ---- 石锁击退：一圈被推得比普通近战远得多
const kb = await run(async () => {
  const { WEAPONS } = await import("/src/config.ts");
  const w = window.__world;
  const px = w.player.x;
  const py = w.player.y;
  const kick = (id) => {
    const def = WEAPONS.find((x) => x.id === id);
    w.enemies = [];
    w.spawnAt("mountain_imp", px + 80, py);
    const e = w.enemies[w.enemies.length - 1];
    e.maxHp = 1e9;
    e.hp = 1e9;
    e.kx = 0;
    e.ky = 0;
    w.meleeStrike(def, e, true);
    return Math.round(e.kx);
  };
  return { stone: kick("stone_lock"), staff: kick("demon_subdue") };
});
check("石锁击退明显强于无击退的降魔杵", kb.stone > kb.staff * 2.5, JSON.stringify(kb));

// ---- 金刚拳：连续命中堆攻速，且封顶
const ramp = await run(async () => {
  const { WEAPONS } = await import("/src/config.ts");
  const w = window.__world;
  const def = WEAPONS.find((x) => x.id === "vajra_fist");
  const px = w.player.x;
  const py = w.player.y;
  w.enemies = [];
  w.spawnAt("mountain_imp", px + 55, py);
  const e = w.enemies[w.enemies.length - 1];
  e.maxHp = 1e9;
  e.hp = 1e9;
  w.rampSpeed = 0;
  for (let i = 0; i < 20; i++) {
    w.meleeStrike(def, e, true);
    e.hp = 1e9;
  }
  const after20 = Number(w.rampSpeed.toFixed(2));
  for (let i = 0; i < 40; i++) {
    w.meleeStrike(def, e, true);
    e.hp = 1e9;
  }
  return { after20, capped: Number(w.rampSpeed.toFixed(2)) };
});
check("金刚拳命中 20 次堆到 0.4、继续叠不超 0.6", ramp.after20 === 0.4 && ramp.capped <= 0.6, JSON.stringify(ramp));

// ---- 药杵：命中回血
const heal = await run(async () => {
  const { WEAPONS } = await import("/src/config.ts");
  const w = window.__world;
  const def = WEAPONS.find((x) => x.id === "herb_pestle");
  const px = w.player.x;
  const py = w.player.y;
  w.enemies = [];
  w.spawnAt("mountain_imp", px + 60, py);
  const e = w.enemies[w.enemies.length - 1];
  e.maxHp = 1e9;
  e.hp = 1e9;
  w.player.hp = 50;
  const before = w.player.hp;
  w.meleeStrike(def, e, true);
  return { before, after: Number(w.player.hp.toFixed(1)) };
});
check("药杵命中回 1 点气血", heal.after === heal.before + 1, JSON.stringify(heal));

// ---- 狐尾鞭：2.2 弧度扇形，只有扇内吃伤害
const sweep = await run(async () => {
  const { WEAPONS } = await import("/src/config.ts");
  const w = window.__world;
  const def = WEAPONS.find((x) => x.id === "fox_whip");
  const px = w.player.x;
  const py = w.player.y;
  w.enemies = [];
  const place = (deg) => {
    const a = (deg * Math.PI) / 180;
    w.spawnAt("mountain_imp", px + Math.cos(a) * 85, py + Math.sin(a) * 85);
    const e = w.enemies[w.enemies.length - 1];
    e.maxHp = 1e9;
    e.hp = 1e9;
    return e;
  };
  const mid = place(0);
  const left = place(-40);
  const right = place(40);
  const behind = place(120);
  const before = [mid, left, right, behind].map((x) => x.hp);
  w.meleeStrike(def, mid, true);
  const lost = [mid, left, right, behind].map((x, i) => Math.round(before[i] - x.hp));
  return { lost };
});
check("狐尾鞭扇内三个中、扇外一个不中", sweep.lost[0] > 0 && sweep.lost[1] > 0 && sweep.lost[2] > 0 && sweep.lost[3] === 0, JSON.stringify(sweep));

// ---- 石锁同扇面「抡一片」：正面两只都掉血、身后那只不中，副目标 80%
const fan = await run(async () => {
  const { WEAPONS } = await import("/src/config.ts");
  const w = window.__world;
  const def = WEAPONS.find((x) => x.id === "stone_lock");
  const px = w.player.x;
  const py = w.player.y;
  w.enemies = [];
  const put = (x, y) => {
    w.spawnAt("mountain_imp", px + x, py + y);
    const e = w.enemies[w.enemies.length - 1];
    e.maxHp = 1e9;
    e.hp = 1e9;
    return e;
  };
  const main = put(100, 0);
  const side = put(75, -35);
  const back = put(-100, 0);
  const before = [main, side, back].map((x) => x.hp);
  w.meleeStrike(def, main, true);
  const lost = [main, side, back].map((x, i) => Math.round(before[i] - x.hp));
  return { lost, ratio: lost[1] / lost[0] };
});
check(
  "钝器扇形：正面两只都中、扇外不中，副目标 80%",
  fan.lost[0] > 0 && Math.abs(fan.ratio - 0.8) < 0.06 && fan.lost[2] === 0,
  JSON.stringify(fan.lost) + ` ×${fan.ratio.toFixed(2)}`,
);

const failed = results.filter((r) => !r.ok);
console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
console.log(failed.length ? "FAIL" : "PASS");
await browser.close();
process.exit(failed.length || errs.length ? 1 : 0);
