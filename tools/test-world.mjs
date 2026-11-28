/**
 * 世界与拾取：世界尺寸、相机夹取、生成环距、灵石寿命、吸附半径
 * 用法：node tools/test-world.mjs [url]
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
  w.update = () => {}; // 冻结，逐条手动推进
});

const results = [];
const check = (name, ok, info) => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${info ?? ""}`);
};
const run = (fn, arg) => page.evaluate(fn, arg);

// 世界尺寸与相机边界
const size = await run(async () => {
  const { WORLD_W, WORLD_H } = await import("/src/game/world.ts");
  const w = window.__world;
  // 视口不再是固定 1280×720（横屏会延伸），问 main.ts 要真实值
  const v = window.__view();
  return { WORLD_W, WORLD_H, VIEW_W: v.w, VIEW_H: v.h, cam: { ...w.cam } };
});
check(
  "世界 2400×1350，视野至少 1280×720",
  size.WORLD_W === 2400 && size.WORLD_H === 1350 && size.VIEW_W >= 1280 && size.VIEW_H >= 720,
  JSON.stringify(size),
);

// 相机跟随：把玩家挪到世界的右下角，相机应贴到最大偏移
const cam = await run(() => {
  const w = window.__world;
  const v = window.__view();
  w.startRun("tulingzi");
  w.startWave(8);
  w.enemies = [];
  w.player.x = 2390;
  w.player.y = 1340;
  w.updateCamera(10); // 一大步，直接到位
  return {
    cam: { x: Math.round(w.cam.x), y: Math.round(w.cam.y) },
    want: { x: 2400 - v.w, y: 1350 - v.h },
  };
});
check(
  `玩家到右下角时相机夹在 (${cam.want.x}, ${cam.want.y})`,
  cam.cam.x === cam.want.x && cam.cam.y === cam.want.y,
  JSON.stringify(cam.cam),
);

// 生成环距：连刷 40 只，全部落在玩家 380 以外
const spawn = await run(() => {
  const w = window.__world;
  w.enemies = [];
  const px = w.player.x;
  const py = w.player.y;
  const ds = [];
  for (let i = 0; i < 40; i++) {
    w.spawnOne(w.waveCfg);
    const e = w.enemies[w.enemies.length - 1];
    ds.push(Math.round(Math.hypot(e.x - px, e.y - py)));
  }
  return { min: Math.min(...ds), max: Math.max(...ds) };
});
check("刷怪都在玩家 380 距离以外（不会贴脸出现）", spawn.min >= 380, JSON.stringify(spawn));

// 吸附半径：逐个距离放一颗，只推 0.02 秒，看它有没有被锁定
const lure = await run(() => {
  const w = window.__world;
  // 前面的相机测试把玩家挪到了右下角，这里放回世界中心再测
  w.player.x = 1200;
  w.player.y = 675;
  const px = w.player.x;
  const py = w.player.y;
  const probe = (d) => {
    w.loots = [
      { kind: "stone", lured: false, x: px + d, y: py, vx: 0, vy: 0, value: 3, spin: 0, life: 14 },
    ];
    w.updateLoot(0.02);
    return w.loots[0] ? w.loots[0].lured : "eaten";
  };
  const out = {};
  for (const d of [60, 90, 110, 140, 180, 240]) out[d] = probe(d);
  return { out, harvesting: w.stats.harvesting ?? 0 };
});
const near = lure.out[60] === true;
const far = lure.out[240] === false;
check(
  "60 距离被锁定、240 距离不锁（吸附只在贴身一圈）",
  near && far,
  JSON.stringify(lure),
);

// 灵石寿命：14 秒后消失
const expire = await run(() => {
  const w = window.__world;
  w.enemies = [];
  w.loots = [
    { kind: "stone", lured: false, x: 200, y: 200, vx: 0, vy: 0, value: 5, spin: 0, life: 1.2 },
  ];
  w.updateLoot(1.5);
  return { left: w.loots.length };
});
check("寿命耗尽的灵石被清掉", expire.left === 0, JSON.stringify(expire));

// 世界放大后玩家仍被夹在世界内
const player = await run(() => {
  const w = window.__world;
  const { WORLD_W, WORLD_H } = { WORLD_W: 2400, WORLD_H: 1350 };
  w.player.x = WORLD_W + 400;
  w.player.y = -200;
  const proto = Object.getPrototypeOf(w);
  proto.update.call(w, 1 / 60, { x: 1, y: 0 });
  return { x: Math.round(w.player.x), y: Math.round(w.player.y) };
});
check("玩家不会被推出世界边界", player.x <= 2400 && player.y >= 0, JSON.stringify(player));

const failed = results.filter((r) => !r.ok);
console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
console.log(failed.length ? "FAIL" : "PASS");
await browser.close();
process.exit(failed.length || errs.length ? 1 : 0);
