/**
 * 劫主突进实拍：白骨道人冲到玩家脸上的一帧
 * 用法：node tools/shot-boss-lunge.mjs [url]
 */
import { chromium } from "playwright";

const URLS = process.argv[2] || "http://localhost:5174/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URLS, { waitUntil: "load" });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: "load" });
await page.waitForTimeout(1800);

await page.evaluate(() => {
  const w = window.__world;
  w.phase = "title";
  w.setDifficulty(0);
  w.startRun("tulingzi");
  w.startWave(5);
  w.spawnTimer = 1e9;
  w.timeLeft = 999;
  w.spawnBoss("bone_daoist");
  const b = w.enemies.find((e) => e.boss);
  w.player.hp = 999;
  w.player.maxHp = 999;
  w.player.x = b.x;
  w.player.y = b.y + 260;
  w.cam.x = Math.max(0, Math.min(2400 - 1280, w.player.x - 640));
  w.cam.y = Math.max(0, Math.min(1350 - 720, w.player.y - 470));
});
await page.waitForTimeout(2600);

const info = await page.evaluate(() => {
  const w = window.__world;
  w.update = () => {};
  const b = w.enemies.find((e) => e.boss);
  w.enemies = b ? [b] : [];
  w.hazards = [];
  w.bossShots = [];
  w.floaters = [];
  w.loot = [];
  w.phase = "wave";
  b.boss.intro = 0;
  b.boss.cd = 1e9;
  b.hp = b.maxHp * 0.4;
  b.x = w.player.x - 200;
  b.y = w.player.y - 14;
  // 卡在突进期：lungeClock % 7.2 < 1.8
  w.boss = b.boss;
  b.boss.lungeClock = 7.2 * 2; // 整段突进从这里起算，跑 1.3 秒正好还在突进中
  const proto = Object.getPrototypeOf(w);
  for (let i = 0; i < 22; i++) proto.update.call(w, 0.06, { x: 0, y: 0 });
  w.bursts = w.bursts.filter((x) => x.r < 130);
  w.floaters = [];
  w.cam.x = Math.max(0, Math.min(2400 - 1280, w.player.x - 640));
  w.cam.y = Math.max(0, Math.min(1350 - 720, w.player.y - 470));
  const nb = w.enemies.find((e) => e.boss) || b;
  return {
    dist: Math.round(Math.hypot(nb.x - w.player.x, nb.y - w.player.y)),
    lungeClock: Number((nb.boss.lungeClock ?? -1).toFixed(2)),
    playerHp: Math.round(w.player.hp),
  };
});
console.log(JSON.stringify(info));

await page.waitForTimeout(260);
await page.screenshot({ path: "docs/m27-lunge.png" });
console.log("saved docs/m27-lunge.png");
console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
await browser.close();
