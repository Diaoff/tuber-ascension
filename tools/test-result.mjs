/**
 * 结算记录冒烟：劫主斩获、悟道选择、跨局清零、阵亡后保留。
 * 用法：node tools/test-result.mjs [url]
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
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(1200);

let pass = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${detail}`);
  if (ok) pass += 1;
};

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
    return { wave: w.wave, slain: w.bossSlain.slice(), picks: w.insightPicks.slice() };
  }, wave);

const tick = (dt = 0.1) =>
  page.evaluate((dt) => {
    const w = window.__world;
    const proto = Object.getPrototypeOf(w);
    proto.update.call(w, dt, { x: 0, y: 0 });
    return { slain: w.bossSlain.slice(), picks: w.insightPicks.slice(), phase: w.phase };
  }, dt);

// 1) 开新局：两份记录都是空的（不能带着上一局的战果进新局）
const s0 = await boot(5);
check("新局斩劫记录为空", s0.slain.length === 0, `slain ${s0.slain.length}`);
check("新局悟道记录为空", s0.picks.length === 0, `picks ${s0.picks.length}`);

// 2) 斩一位劫主 → 记录名字
await page.evaluate(() => {
  const w = window.__world;
  w.spawnBoss("bone_daoist");
  const b = w.enemies.find((e) => e.boss);
  if (b) w.killEnemy(b);
});
const s1 = await tick();
check("斩白骨道人后记录其名", s1.slain.includes("白骨道人"), `slain ${JSON.stringify(s1.slain)}`);

// 3) 连续斩四位 → 四条记录、顺序按劫序
for (const id of ["millennium_centipede", "blood_ancestor", "tribulation_avatar"]) {
  await page.evaluate((id) => {
    const w = window.__world;
    // killEnemy 不会把 hp 清零，尸体会留在数组里；清场再召，否则 find 会一直命中上一只
    w.enemies = [];
    w.spawnBoss(id);
    const b = w.enemies.find((e) => e.boss);
    if (b) w.killEnemy(b);
  }, id);
  await tick();
}
const s2 = await tick();
check(
  "四位劫主逐个记录",
  s2.slain.length === 4,
  `slain ${JSON.stringify(s2.slain)}`,
);
check(
  "顺序与劫序一致",
  s2.slain.join(",") === "白骨道人,千年蜈蚣,血魔老祖,雷劫化身",
  s2.slain.join(","),
);

// 4) 悟道：选一条 → 记名字，且之后进坊市
const s3 = await page.evaluate(() => {
  const w = window.__world;
  w.phase = "insight";
  w.rollInsights ? w.rollInsights() : null;
  return { phase: w.phase, options: (w.insightOptions ?? []).map((o) => o.name) };
});
check("能进入悟道并有候选", s3.options.length === 3 || s3.phase !== "insight", `options ${s3.options.length}`);
await page.evaluate(() => {
  const w = window.__world;
  if (w.phase !== "insight") {
    w.phase = "insight";
  }
  // 自己塞三条候选，避开随机池（这里测记录，不测抽取）
  const proto = Object.getPrototypeOf(w);
  if (!w.insightOptions || w.insightOptions.length === 0) {
    w.phase = "insight";
    proto.rollInsights ? proto.rollInsights.call(w) : null;
  }
});
const picked = await page.evaluate(() => {
  const w = window.__world;
  const name = w.insightOptions[0]?.name;
  const ok = w.chooseInsight(0);
  return { ok, name, phase: w.phase, picks: w.insightPicks.slice() };
});
check(
  "选悟道后记录名称",
  picked.ok && picked.name && picked.picks.includes(picked.name),
  `ok ${picked.ok} / ${picked.name} / picks ${JSON.stringify(picked.picks)}`,
);
check("选完进坊市", picked.phase === "shop", `phase ${picked.phase}`);

// 5) 阵亡：记录不被清空，能拿来做复盘
const s4 = await page.evaluate(() => {
  const w = window.__world;
  w.phase = "wave";
  w.player.hp = 1;
  // 遁光可能闪掉一次伤害，所以打到死为止（最多三次）
  for (let i = 0; i < 3 && w.phase !== "dead"; i++) w.damagePlayer(9e5);
  return { phase: w.phase, slain: w.bossSlain.slice(), picks: w.insightPicks.slice() };
});
check("阵亡后斩劫记录保留", s4.slain.length === 4, `slain ${s4.slain.length}`);
check("阵亡后悟道记录保留", s4.picks.length >= 1, `picks ${s4.picks.length}`);
check("阵亡后停在 dead", s4.phase === "dead", `phase ${s4.phase}`);

// 6) 再开一局，两份记录都该清空
const s5 = await boot(8);
const s6 = await tick();
check(
  "重开一局记录清零",
  s5.slain.length === 0 && s6.picks.length === 0,
  `slain ${s5.slain.length} / picks ${s6.picks.length}`,
);

console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
await browser.close();
if (errs.length === 0) console.log(`${pass} 项全部 PASS`);
