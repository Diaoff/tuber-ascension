/**
 * 敌人行为一览图：把六类行为摆到玩家周围并冻结世界，专门抓预警形态
 * 用法：node tools/shot-enemies.mjs [url] [out] [wave]
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const OUT = process.argv[3] || "docs/m5-enemies.png";
const WAVE = Number(process.argv[4] || 16);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForTimeout(2600);

await page.evaluate(
  ({ wave }) => {
    const w = window.__world;
    w.startRun("tulingzi");
    w.startWave(wave);
    w.enemies = [];
    w.bossTimer = 0;

    const spawn = (id, x, y) => {
      w.spawnAt(id, x, y);
      return w.enemies[w.enemies.length - 1];
    };

    // 俯冲：蓄力中，方向线直指玩家
    const dash = spawn("flying_head", 640, 170);
    dash.windup = 0.35;
    dash.dirX = 0;
    dash.dirY = 1;
    const dash2 = spawn("flying_head", 980, 250);
    dash2.windup = 0.3;
    dash2.dirX = -0.85;
    dash2.dirY = 0.3;

    // 自爆：引信已点，杀伤圈在收
    const bomb = spawn("powder_corpse", 760, 372);
    bomb.windup = 0.45;
    const bomb2 = spawn("powder_corpse", 520, 298);
    bomb2.windup = 0.28;

    // 召唤：傀儡师 + 两只纸人
    spawn("puppeteer", 420, 470);
    spawn("paper_man", 380, 420);
    spawn("paper_man", 470, 430);

    // 远程：蝎妖 / 邪修
    spawn("scorpion", 920, 470);
    spawn("evil_cultivator", 300, 420);

    // 分裂：蜈蚣；鬼火：飘着的发光球
    spawn("centipede", 820, 300);
    spawn("ghost_fire", 250, 300);
    spawn("corpse_puppet", 900, 170);

    // 清掉破境浮字与屏震，别挡住画面
    w.floaters = [];
    w.bursts = [];
    w.shake = 0;

    // 冻结世界，方便截图
    w.update = () => {};
  },
  { wave: WAVE },
);

await page.waitForTimeout(400);
await page.screenshot({ path: OUT });
console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
console.log("saved " + OUT);
await browser.close();
