/**
 * 敌人行为冒烟：六类 behavior 各验一次
 * 远程吐弹 / 俯冲蓄力位移 / 自爆伤人 / 召唤纸人 / 蜈蚣分裂 / 鬼火慢飘
 * 用法：node tools/test-enemies.mjs [url]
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
  w.startRun("tulingzi");
  w.startWave(16);
  w.enemies = [];
  w.bossShots = [];
  w.bossTimer = 0;
  w.update = () => {}; // 冻结主循环，手动逐帧推进，避免随机干扰
});

const results = [];
const check = (name, ok, info) => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${info ?? ""}`);
};

const run = (fn, arg) => page.evaluate(fn, arg);

// ---- 远程：吐弹
const ranged = await run(() => {
  const w = window.__world;
  const e = w.spawnAt("scorpion", w.player.x + 260, w.player.y);
  const s = w.enemies[w.enemies.length - 1];
  s.actCd = 0;
  for (let i = 0; i < 40; i++) w.updateEnemy(s, 0.05);
  return { shots: w.bossShots.length, tone: w.bossShots[0]?.tone ?? null, dist: Math.round(Math.abs(s.x - w.player.x)) };
});
check("蝎妖在射程边吐毒针", ranged.shots >= 1 && ranged.tone === "poison", JSON.stringify(ranged));

// ---- 远程不再「一路后退」：近战够得着的距离内它必须站住
const nearStand = await run(() => {
  const w = window.__world;
  w.enemies = [];
  const e = w.spawnAt("scorpion", w.player.x + 170, w.player.y);
  const s = w.enemies[w.enemies.length - 1];
  s.actCd = 1e9; // 只看走位，别让它出手
  const x0 = s.x;
  for (let i = 0; i < 60; i++) w.updateEnemy(s, 0.05);
  return { moved: Math.round(Math.abs(s.x - x0)), dist: Math.round(Math.abs(s.x - w.player.x)) };
});
check("远程在近战射程内站住不后退（170 → 位移 < 12）", nearStand.moved < 12, JSON.stringify(nearStand));

// ---- 贴脸才退，且退两步就停（不会把玩家拖到地图另一头）
const nearFlee = await run(() => {
  const w = window.__world;
  w.enemies = [];
  const e = w.spawnAt("scorpion", w.player.x + 80, w.player.y);
  const s = w.enemies[w.enemies.length - 1];
  s.actCd = 1e9;
  let far = 0;
  for (let i = 0; i < 60; i++) {
    w.updateEnemy(s, 0.05);
    far = Math.max(far, Math.abs(s.x - w.player.x));
  }
  return { far: Math.round(far) };
});
check("贴脸才退且止步于 150 内（不无限绕圈）", nearFlee.far <= 150 && nearFlee.far > 100, JSON.stringify(nearFlee));

// ---- 俯冲：先蓄力后位移
const dash = await run(() => {
  const w = window.__world;
  w.enemies = [];
  const e = w.spawnAt("flying_head", w.player.x + 320, w.player.y);
  const s = w.enemies[w.enemies.length - 1];
  s.actCd = 0;
  const x0 = s.x;
  let sawWindup = false;
  let sawDash = false;
  for (let i = 0; i < 40; i++) {
    w.updateEnemy(s, 0.05);
    if (s.windup > 0) sawWindup = true;
    if (s.dashT > 0) sawDash = true;
  }
  return { sawWindup, sawDash, moved: Math.round(x0 - s.x) };
});
check("飞头蛮蓄力后直线俯冲", dash.sawWindup && dash.sawDash && dash.moved > 60, JSON.stringify(dash));

// ---- 自爆：贴脸点引信并炸到人
const bomb = await run(() => {
  const w = window.__world;
  w.enemies = [];
  w.player.hp = w.player.maxHp;
  w.player.iframes = 0;
  const hp0 = w.player.hp;
  const e = w.spawnAt("powder_corpse", w.player.x + 90, w.player.y);
  const s = w.enemies[w.enemies.length - 1];
  s.windup = 0;
  let fuse = false;
  for (let i = 0; i < 30; i++) {
    w.updateEnemy(s, 0.04);
    if (s.windup > 0) fuse = true;
  }
  return { fuse, dead: s.hp <= 0, hpLoss: Math.round(hp0 - w.player.hp) };
});
check("火药尸点引信后自爆伤人", bomb.fuse && bomb.dead && bomb.hpLoss >= 15, JSON.stringify(bomb));

// ---- 召唤：傀儡师放纸人
const summon = await run(() => {
  const w = window.__world;
  w.enemies = [];
  w.spawnAt("puppeteer", w.player.x + 240, w.player.y);
  const s = w.enemies[w.enemies.length - 1];
  s.actCd = 0;
  w.updateEnemy(s, 0.05);
  return {
    total: w.enemies.length,
    papers: w.enemies.filter((x) => x.def.id === "paper_man").length,
  };
});
check("傀儡师一次召出两只纸人", summon.papers === 2, JSON.stringify(summon));

// ---- 分裂：蜈蚣断成两截
const split = await run(() => {
  const w = window.__world;
  w.enemies = [];
  const e = w.spawnAt("centipede", w.player.x + 300, w.player.y);
  const s = w.enemies[w.enemies.length - 1];
  w.killEnemy(s);
  const babies = w.enemies.filter((x) => x.def.id === "centipede" && x.gen === 1);
  const hpRatio = babies.length ? babies[0].hp / s.maxHp : 0;
  return { babies: babies.length, hpRatio: Number(hpRatio.toFixed(2)) };
});
check("蜈蚣死亡分裂成两只半血小体", split.babies === 2 && split.hpRatio < 0.5, JSON.stringify(split));

// ---- 鬼火：不追人，只会慢慢飘
const float = await run(() => {
  const w = window.__world;
  w.enemies = [];
  const e = w.spawnAt("ghost_fire", w.player.x + 400, w.player.y);
  const s = w.enemies[w.enemies.length - 1];
  const x0 = s.x;
  for (let i = 0; i < 30; i++) w.updateEnemy(s, 0.05);
  // 鬼火 0.4 倍速 → 1.5 秒约 82 像素；同样时间普通追兵（狸猫 1.25 倍速）会走 200+
  return { moved: Math.round(x0 - s.x) };
});
check("鬼火飘而不冲（1.5 秒内位移 < 100）", float.moved < 100, JSON.stringify(float));

const failed = results.filter((r) => !r.ok);
console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
console.log(failed.length ? "FAIL" : "PASS");
await browser.close();
process.exit(failed.length || errs.length ? 1 : 0);
