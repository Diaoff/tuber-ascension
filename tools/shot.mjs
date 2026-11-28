/**
 * 开发用截图：启动无头 chromium 打开 dev server，抓一帧游戏画面并收集报错。
 * 用法：node tools/shot.mjs [url] [输出路径] [等待毫秒]
 */
import { chromium } from "playwright";

const url = process.argv[2] || "http://localhost:5174/";
const out = process.argv[3] || "docs/m0-shot.png";
const wait = Number(process.argv[4] || 4500);
const holdKey = process.argv[5] || "";
const forceWave = Number(process.argv[6] || 0);

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
});

const errors = [];
page.on("pageerror", (e) => errors.push(`PAGEERROR ${e.message}`));
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") {
    errors.push(`${m.type().toUpperCase()} ${m.text()}`);
  }
});

await page.goto(url, { waitUntil: "load" });

// HMR 首次连接会推一次重载，等它落下再动世界状态
await page.waitForTimeout(2600);
if (process.env.TITLE !== "1") {
  await page.evaluate((c) => window.__world.startRun(c), process.env.TITLE_CHAR || "tulingzi");
}

if (process.env.GIVE) {
  await page.waitForTimeout(200);
  const ids =
    process.env.GIVE === "1"
      ? ["peach_sword", "peach_sword", "spirit_bow", "fire_talisman", "bronze_bell"]
      : process.env.GIVE.split(",").map((x) => x.trim()).filter(Boolean);
  const waveNum = Number(process.env.WAVE || 6);
  const keepMerge = !!process.env.KEEPMERGE;
  await page.evaluate(async ({ list, wave, keep }) => {
    const { WEAPONS } = await import("/src/config.ts");
    const w = window.__world;
    w.weapons = [];
    for (const id of list) {
      const def = WEAPONS.find((x) => x.id === id);
      if (def && w.usedSlots + def.slots <= w.slotLimit) {
        w.weapons.push({ def, cd: 0.2, baseId: def.id, baseName: def.name, tier: def.tier });
      }
    }
    if (!keep && typeof w.tryMergeAll === "function") w.tryMergeAll();
    w.startWave(wave);
  }, { list: ids, wave: waveNum, keep: keepMerge });
  const chk = await page.evaluate(() => ({ wave: window.__world.wave, n: window.__world.weapons.length }));
  console.log("GIVE ->", JSON.stringify(chk));
}

if (process.env.SHOP === "1") {
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const w = window.__world;
    w.material = 42;
    w.timeLeft = 0.01;
  });
  await page.waitForTimeout(700);
  // 渡劫结束会先进悟道，取第一条再进坊市
  await page.evaluate(() => {
    const w = window.__world;
    if (w.phase === "insight") w.chooseInsight(0);
  });
  await page.waitForTimeout(400);
}
if (forceWave) {
  // HMR 首次连接会推一次重载，必须等它落下再改世界状态
  await page.waitForTimeout(2200);
  await page.evaluate((n) => window.__world.startWave(n), forceWave);
  await page.waitForTimeout(500);
  const chk = await page.evaluate(() => ({
    wave: window.__world.wave,
    phase: window.__world.phase,
    enemies: window.__world.enemies.length,
  }));
  console.log("FORCE ->", JSON.stringify(chk));
}
// BOSS=1：强制第 5 波、玩家不死、可指定劫主血量百分比（BOSSHPP）
if (process.env.BOSS === "1") {
  await page.waitForTimeout(2200);
  await page.evaluate(() => {
    const w = window.__world;
    w.damagePlayer = () => {};
    w.startWave(5);
    w.bossTimer = 0.4;
  });
  await page.waitForTimeout(2600);
  const pct = Number(process.env.BOSSHPP || "100");
  await page.evaluate((p) => {
    const w = window.__world;
    const b = w.enemies.find((e) => e.boss);
    if (b) b.hp = b.maxHp * (p / 100);
  }, pct);
  const chk = await page.evaluate(() => {
    const w = window.__world;
    const b = w.enemies.find((e) => e.boss);
    return { boss: !!b, hp: b ? Math.round(b.hp) : 0, shots: w.bossShots.length };
  });
  console.log("BOSS ->", JSON.stringify(chk));
}

// INSIGHT=1：直接跳到悟道三选一界面
if (process.env.INSIGHT === "1") {
  await page.waitForTimeout(2200);
  await page.evaluate(() => {
    const w = window.__world;
    w.startWave(2);
    w.timeLeft = 0.01;
  });
  await page.waitForTimeout(1100);
  const ph = await page.evaluate(() => ({
    phase: window.__world.phase,
    options: window.__world.insightOptions.map((o) => o.name),
  }));
  console.log("INSIGHT ->", JSON.stringify(ph));
  // 悬停第一张卡，展示高亮态
  await page.mouse.move(1440 / 2 - 314 + 20, 900 / 2);
  await page.waitForTimeout(200);
}

// SELLSEL=1：把已装法宝的第一件置为选中态（炼化二次确认的样子）
if (process.env.SELLSEL === "1") {
  await page.waitForTimeout(Math.max(0, wait - 2700 - 300));
  const info = await page.evaluate(() => {
    const w = window.__world;
    if (w.phase !== "shop" || !w.weapons.length) return "not-in-shop";
    w.shop.sellSelect = 0;
    return w.weapons[0].def.name;
  });
  console.log("SELLSEL ->", info);
  await page.mouse.move(200, 480);
  await page.waitForTimeout(150);
  await page.screenshot({ path: out });
  await browser.close();
  console.log(errors.length ? errors.join("\n") : "NO_ERRORS");
  console.log("saved", out);
  process.exit(0);
}

// CASTPIERCE=1：把三个敌人摆成一条线，强制暴击，抓青霜剑的贯穿刀光
if (process.env.CASTPIERCE === "1") {
  await page.waitForTimeout(Math.max(0, wait - 2700 - 700));
  const tag = await page.evaluate(async () => {
    const { WEAPONS } = await import("/src/config.ts");
    const w = window.__world;
    const def = WEAPONS.find((x) => x.id === "frost_sword");
    if (w.enemies.length < 2) return "no-target";
    w.stats.crit = 100;
    const px = w.player.x;
    const py = w.player.y;
    w.enemies.slice(0, 3).forEach((e, i) => {
      e.x = px + 110 + i * 110;
      e.y = py + (i === 2 ? -10 : 4);
      e.speed = 0;
    });
    w.swordStrike(def, w.enemies[0]);
    return "ok";
  });
  console.log("PIERCE ->", tag);
  await page.waitForTimeout(70);
} else {
// CASTARRAY=1：手动起一座诛仙剑阵，专门抓阵的形态
if (process.env.CASTARRAY === "1") {
  await page.waitForTimeout(Math.max(0, wait - 2700 - 700));
  const tag = await page.evaluate(async () => {
    const { WEAPONS } = await import("/src/config.ts");
    const w = window.__world;
    const def = WEAPONS.find((x) => x.id === "immortal_slayer");
    const t = w.enemies
      .slice()
      .sort(
        (a, b) =>
          (a.x - w.player.x) ** 2 + (a.y - w.player.y) ** 2 -
          ((b.x - w.player.x) ** 2 + (b.y - w.player.y) ** 2),
      )[0];
    if (!t) return "no-target";
    w.castSwordArray(def, t);
    return "ok";
  });
  console.log("ARRAY ->", tag);
  await page.waitForTimeout(320);
} else {
  await page.waitForTimeout(Math.max(0, wait - 2700));
}
}
if (holdKey) {
  await page.keyboard.down(holdKey);
  await page.waitForTimeout(1200);
  await page.keyboard.up(holdKey);
}
await page.waitForTimeout(300);
await page.screenshot({ path: out });
await browser.close();

console.log(errors.length ? errors.join("\n") : "NO_ERRORS");
console.log("saved", out);
