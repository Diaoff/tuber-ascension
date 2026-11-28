/**
 * 阵师实拍：诸葛一波六枚阵眼环绕，阵眼同时开火
 * 用法：node tools/shot-zhuge.mjs [url] [out]
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const OUT = process.argv[3] || "docs/m7-zhuge.png";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForTimeout(2600);

await page.evaluate(async () => {
  const { WEAPONS } = await import("/src/config.ts");
  const w = window.__world;
  w.update = () => {};
  w.meta.daohen = 999; // 诸葛要 150 道行才解锁，截图得先开满
  if (!w.startRun("zhuge")) throw new Error("诸葛未解锁");
  w.startWave(12);
  w.enemies = [];
  w.bossTimer = 0;
  w.material = 900;

  const disk = WEAPONS.find((x) => x.id === "array_disk");
  const inst = { def: disk, cd: 0, baseId: disk.id, baseName: disk.name, tier: disk.tier };

  // 六处成阵：环绕玩家一圈，每处先扔一只怪当落点
  const spots = [
    [-130, -60], [-40, -135], [105, -85],
    [140, 35], [45, 125], [-125, 65],
  ];
  for (const [dx, dy] of spots) {
    w.spawnAt("mountain_imp", w.player.x + dx, w.player.y + dy);
    const t = w.enemies[w.enemies.length - 1];
    inst.cd = 0;
    w.placeTurret(disk, t);
  }

  // 再散一圈怪，让阵眼有活可打
  const ring = [
    [-160, -80], [20, -160], [180, -60], [200, 120],
    [40, 170], [-150, 60], [-250, -40], [260, 200],
  ];
  for (const [dx, dy] of ring) w.spawnAt("fox_spirit", w.player.x + dx, w.player.y + dy);

  // 阵眼开火两轮，让 flash 亮着、弹丸在空中
  for (let i = 0; i < 2; i++) {
    w.updateTurrets(0.42);
    w.updateProjectiles(0.05);
  }
  w.floaters = [];
  w.shake = 0;
});

await page.waitForTimeout(600);
await page.screenshot({ path: OUT });
console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
console.log("saved " + OUT);
await browser.close();
