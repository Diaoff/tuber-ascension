/**
 * 阵法实拍：九宫阵三枚阵眼 + 周天星斗阵弹幕 + 一只阵盘
 * 用法：node tools/shot-array.mjs [url] [out]
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const OUT = process.argv[3] || "docs/m6-array.png";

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
  w.startRun("tulingzi");
  w.startWave(12);
  w.enemies = [];
  w.bossTimer = 0;
  w.material = 900;

  const mk = (id, x, y) => w.spawnAt(id, x, y);
  // 星斗要打得到人，先在视野里铺几波怪
  const ring = [
    [-260, -140], [-120, -230], [160, -200], [300, -90],
    [320, 120], [180, 240], [-60, 260], [-250, 150],
  ];
  for (const [dx, dy] of ring) mk("mountain_imp", w.player.x + dx, w.player.y + dy);

  // 九宫阵：右侧一群怪里成阵
  const nine = WEAPONS.find((x) => x.id === "nine_palace");
  w.enemies.push(...[]);
  mk("snake_demon", w.player.x + 150, w.player.y + 20);
  const t1 = w.enemies[w.enemies.length - 1];
  w.updateWeapon({ def: nine, cd: 0, baseId: nine.id, baseName: nine.name, tier: nine.tier }, 0.016);

  // 阵盘：左下方单独一枚
  const disk = WEAPONS.find((x) => x.id === "array_disk");
  mk("fox_spirit", w.player.x - 130, w.player.y + 110);
  w.updateWeapon({ def: disk, cd: 0, baseId: disk.id, baseName: disk.name, tier: disk.tier }, 0.016);

  // 开星斗，跑三轮，让星星铺满视野
  const star = WEAPONS.find((x) => x.id === "star_array");
  w.stats.engineering = 0;
  w.castBarrage(star);
  for (let i = 0; i < 3; i++) w.updateBarrages(0.16);
  for (let i = 0; i < 4; i++) w.updateProjectiles(0.03);

  // 阵眼也开两枪，让 flash 亮着
  w.updateTurrets(0.5);

  w.floaters = [];
  w.shake = 0;
});

await page.waitForTimeout(600);
await page.screenshot({ path: OUT });
console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
console.log("saved " + OUT);
await browser.close();
