/**
 * 近战落地实拍：狐尾鞭 2.2 弧度横扫（右）+ 石锁 1.7 弧度击退扇环（左）
 * 用法：node tools/shot-melee.mjs [url] [out]
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const OUT = process.argv[3] || "docs/m5-melee.png";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("pageerror", (e) => console.log("PAGEERR", e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForTimeout(2600);

// 冻结主循环：斩光 0.2 秒的生命就不会衰减，弧能停住等截图
await page.evaluate(() => {
  const w = window.__world;
  w.update = () => {};
});

await page.evaluate(async () => {
  const { WEAPONS } = await import("/src/config.ts");
  const w = window.__world;
  w.startRun("tulingzi");
  w.startWave(9);
  w.enemies = [];
  w.bossTimer = 0;
  w.floaters = [];
  w.bursts = [];
  w.slashes = [];
  w.shake = 0;

  const px = w.player.x;
  const py = w.player.y;
  const fox = WEAPONS.find((x) => x.id === "fox_whip");
  const lock = WEAPONS.find((x) => x.id === "stone_lock");

  const place = (deg, d) => {
    const a = (deg * Math.PI) / 180;
    w.spawnAt("mountain_imp", px + Math.cos(a) * d, py + Math.sin(a) * d);
    const e = w.enemies[w.enemies.length - 1];
    e.maxHp = 1e6;
    e.hp = 1e6;
    e.actCd = 9;
    return e;
  };

  // 右侧：狐尾鞭扇内的五只（±55° < arc/2 = 63°）
  const fan = [-55, -28, 0, 28, 55].map((deg) => place(deg, 95));
  // 左侧：石锁击退圈（±48.7° 内三只）
  const push = [160, 180, 200].map((deg) => place(deg, 78));

  const mid = fan[2];
  w.meleeStrike(fox, mid, true);
  w.meleeStrike(lock, push[1], true);
});

await page.waitForTimeout(700);
await page.screenshot({ path: OUT });
console.log("saved", OUT);
await browser.close();
