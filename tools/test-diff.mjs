/**
 * 劫数（难度分级）冒烟
 * 1. 敌人气血按档放大（0 → 5 共 ×2.4）
 * 2. 敌人伤害按档放大（×1.6）
 * 3. 每劫生成预算按密度放大（×1.75）
 * 4. 劫主气血 = 气血档 × 劫主档（×2.4 × 2.5 = ×6）
 * 5. 道行结算按 reward 放大，并把最高档写进存档
 * 6. 只在标题界面能改档，开局后拒绝
 * 7. 标题界面左下角六枚按钮命中正确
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

// 把世界冻住，切到指定难度后开一局第 13 劫（满坡，系数不再被打折）
const runAt = (d, wave = 13) =>
  page.evaluate(({ d, wave }) => {
    const w = window.__world;
    w.update = () => {};
    w.phase = "title";
    w.setDifficulty(d);
    w.meta.daohen = 9999;
    w.startRun("tulingzi");
    w.startWave(wave);
    w.enemies = [];
    w.spawnAt("mountain_imp", 700, 360);
    const e = w.enemies[0];
    return {
      hp: e.hp,
      dmg: e.damage,
      budget: w.waveBudget,
      rawBudget: w.waveCfg.spawnBudget,
      ramp: w.diffRamp(),
    };
  }, { d, wave });

const d0 = await runAt(0);
const d5 = await runAt(5);

check("第 13 劫吃满坡", Math.abs(d5.ramp - 1) < 1e-9, `d5 ramp ${d5.ramp}`);
check(
  "敌人气血 ×2.4（0 凡劫 → 5 无间劫）",
  Math.abs(d5.hp / d0.hp - 2.4) < 1e-6,
  `${d0.hp.toFixed(1)} → ${d5.hp.toFixed(1)} ×${(d5.hp / d0.hp).toFixed(2)}`,
);
const d5w1 = await runAt(5, 1);
const d0w1 = await runAt(0, 1);
check(
  "第 1 劫恒基线（爬坡不压开局）",
  Math.abs(d5w1.ramp) < 1e-9 && Math.abs(d5w1.hp / d0w1.hp - 1) < 1e-6 && Math.abs(d5w1.budget - d0w1.budget) < 1e-9,
  `ramp ${d5w1.ramp} / 5 档 ${d5w1.hp.toFixed(1)} 血 ${d5w1.budget} 只 vs 0 档 ${d0w1.hp.toFixed(1)} 血 ${d0w1.budget} 只`,
);
check(
  "敌人伤害 ×1.6",
  Math.abs(d5.dmg / d0.dmg - 1.6) < 0.06,
  `${d0.dmg} → ${d5.dmg} ×${(d5.dmg / d0.dmg).toFixed(2)}`,
);
check(
  "每劫生成预算 ×1.75",
  d5.budget === Math.ceil(d0.rawBudget * 1.75) && d5.budget > d0.budget,
  `${d0.budget} → ${d5.budget}（原 ${d0.rawBudget}）`,
);

// 劫主：直接跑 spawnBoss（第 15 劫是劫主波，且已吃满坡）
const boss = await page.evaluate(() => {
  const w = window.__world;
  const one = (d) => {
    w.phase = "title";
    w.setDifficulty(d);
    w.startRun("tulingzi");
    w.startWave(15);
    w.spawnBoss("bone_daoist");
    const b = w.enemies.find((e) => e.boss);
    return { hp: b.hp, dmg: b.damage };
  };
  return { a: one(0), b: one(5) };
});
check(
  "劫主气血 ×6（气血档 2.4 × 劫主档 2.5）",
  Math.abs(boss.b.hp / boss.a.hp - 6) < 0.02,
  `${boss.a.hp.toFixed(0)} → ${boss.b.hp.toFixed(0)} ×${(boss.b.hp / boss.a.hp).toFixed(2)}`,
);
check(
  "劫主伤害也走伤害档（×1.6）",
  boss.b.dmg > boss.a.dmg,
  `${boss.a.dmg} → ${boss.b.dmg}`,
);

// 结算：道行 ×2.6，并记住最高档
const settle = await page.evaluate(() => {
  const w = window.__world;
  const one = (d) => {
    w.phase = "title";
    w.setDifficulty(d);
    w.meta.maxDiff = 0;
    w.meta.daohen = 0;
    w.meta.runs = 0;
    w.meta.wins = 0;
    w.meta.best = 0;
    w.startRun("tulingzi");
    w.kills = 100;
    w.wave = 10;
    w.phase = "dead";
    w.settleRun();
    return { gain: w.lastGain, daohen: w.meta.daohen, maxDiff: w.meta.maxDiff };
  };
  return { a: one(0), b: one(5) };
});
check(
  "道行结算 ×2.6（100 击杀 + 第 10 劫 = 200 → 520）",
  settle.a.gain === 200 && settle.b.gain === 520,
  `${settle.a.gain} → ${settle.b.gain}`,
);
check(
  "最高劫数写进存档（0 → 5）",
  settle.b.maxDiff === 5,
  `maxDiff ${settle.b.maxDiff}`,
);

// 只有标题界面能改档
const guard = await page.evaluate(() => {
  const w = window.__world;
    w.phase = "wave";
  const during = w.setDifficulty(3);
  const kept = w.difficulty;
  w.phase = "title";
  const inTitle = w.setDifficulty(3);
  return { during, kept, inTitle, now: w.difficulty };
});
check(
  "开局中拒绝改档，标题界面允许",
  guard.during === false && guard.kept === 5 && guard.inTitle === true && guard.now === 3,
  `wave ${guard.during} / title ${guard.inTitle} / ${guard.kept}→${guard.now}`,
);

// 标题界面：六枚按钮的位置与命中
const ui = await page.evaluate(async () => {
  const { difficultyRects, hitDifficulty } = await import("/src/render/title-ui.ts");
  const rects = difficultyRects();
  const hits = rects.map((r) => hitDifficulty(r.x + r.w / 2, r.y + r.h / 2));
  const miss = hitDifficulty(rects[0].x - 10, rects[0].y - 10);
  return { count: rects.length, hits, miss, last: rects[5] };
});
check(
  "六枚难度按钮各命中自己（0..5）",
  ui.count === 6 && ui.hits.join(",") === "0,1,2,3,4,5" && ui.miss === null,
  `${ui.count} 枚 / 命中 ${ui.hits.join(",")}`,
);
check(
  "难度条不压住卡片与天赋按钮（y 在 590..625）",
  ui.last.y >= 590 && ui.last.y + ui.last.h <= 625,
  `y ${ui.last.y}..${ui.last.y + ui.last.h}`,
);

console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
console.log(`${pass} 项全部 PASS`);
await browser.close();
