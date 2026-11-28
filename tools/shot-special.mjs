/**
 * 器符特效同帧实拍：落日弓光束（水平贯穿一排）+ 万剑符剑雨 + 定身钟罩 + 追魂弩 + 吸妖葫芦
 * 用法：node tools/shot-special.mjs [url] [out]
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const OUT = process.argv[3] || "docs/m6-special.png";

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

  const px = w.player.x;
  const py = w.player.y;
  const mk = (id, x, y) => {
    w.spawnAt(id, x, y);
    const e = w.enemies[w.enemies.length - 1];
    e.hp = e.maxHp = 99999;
    return e;
  };

  // ① 右侧水平一排：光束要贯穿的三只（此时离玩家最近，光束自然朝右）
  const l1 = mk("mountain_imp", px + 190, py - 1);
  const l2 = mk("snake_demon", px + 300, py + 2);
  const l3 = mk("mountain_imp", px + 420, py - 3);
  // 走廊外对照：偏上 110，光束不该碰到它
  mk("fox_spirit", px + 300, py - 118);

  // ② 落日弓先打，方向被右侧最近目标钉住
  const bow = WEAPONS.find((x) => x.id === "sunset_bow");
  w.updateWeapon({ def: bow, cd: 0, baseId: bow.id, baseName: bow.name, tier: bow.tier }, 0.016);

  // ③ 上方两只：万剑符落点（先落一把，留三把在空中）
  const top1 = mk("mountain_imp", px + 40, py - 210);
  const top2 = mk("snake_demon", px + 150, py - 232);
  const rain = WEAPONS.find((x) => x.id === "myriad_swords");
  w.castRain(rain, top2);
  w.updateRains(0.13);

  // ④ 左下定身两只：一只梵钟（只有定身）、一只镇魂符（定身 + DOT）
  const stunned = mk("fox_spirit", px - 200, py - 96);
  const rooted = mk("mountain_imp", px - 236, py + 40);
  stunned.stunT = 0.7;
  rooted.stunT = 1.2;
  rooted.dotDps = 6;
  rooted.dotT = 1.2;
  rooted.dotTick = 0.3;

  // ⑤ 追魂弩：朝贴身怪打一发，弹停半路
  const near = mk("mountain_imp", px + 66, py + 64);
  const cross = WEAPONS.find((x) => x.id === "soul_crossbow");
  w.updateWeapon({ def: cross, cd: 0, baseId: cross.id, baseName: cross.name, tier: cross.tier }, 0.016);
  w.updateProjectiles(0.06);

  // ⑥ 吸妖葫芦：把身边两只拽一下，紫环亮着
  const gourd = WEAPONS.find((x) => x.id === "demon_gourd");
  w.weapons = [{ def: gourd, cd: 0, baseId: gourd.id, baseName: gourd.name, tier: gourd.tier }];
  w.suckEnemies(gourd, near);

  w.floaters = [];
  w.shake = 0;
});

await page.waitForTimeout(500);
await page.screenshot({ path: OUT });
console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
console.log("saved " + OUT);
await browser.close();
