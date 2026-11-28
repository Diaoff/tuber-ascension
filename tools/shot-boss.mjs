/**
 * 四劫主实拍：第 5/10/15/20 劫各一张
 * 用法：node tools/shot-boss.mjs [url]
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
await page.waitForTimeout(2000);

/** 一局到指定劫，只留劫主，按脚本摆好招式，再驱动若干步渲染 */
async function shoot(wave, id, castCount, steps, out, hpRatio = 0.62, extra = "") {
  // 先正常跑一局到劫主波：让「劫主降临」与「破境」两行大字自己淡出
  await page.evaluate(
    ({ wave, id }) => {
      const w = window.__world;
      w.phase = "title";
      w.setDifficulty(0);
      w.meta.daohen = 400;
      w.startRun("tulingzi");
      w.stats.maxHp = 999;
      w.player.hp = 999;
      w.startWave(wave);
      w.spawnTimer = 1e9;
      w.timeLeft = 999;
      w.spawnBoss(id);
      const b = w.enemies.find((e) => e.boss);
      w.player.x = b.x;
      w.player.y = b.y + 190;
      w.cam.x = Math.max(0, Math.min(2400 - 1280, w.player.x - 640));
      w.cam.y = Math.max(0, Math.min(1350 - 720, w.player.y - 470));
    },
    { wave, id },
  );
  await page.waitForTimeout(2700);

  // 再冻住，清场，只留劫主并按脚本摆这一招
  await page.evaluate(
    ({ castCount, steps, hpRatio, extra }) => {
      const w = window.__world;
      w.update = () => {};
      const b = w.enemies.find((e) => e.boss);
      w.enemies = b ? [b] : [];
      w.hazards = [];
      w.bossShots = [];
      w.floaters = [];
      w.loot = [];
      w.phase = "wave";
      if (b) {
        b.boss.intro = 0;
        b.boss.cd = 0;
        b.boss.castCount = castCount;
        b.hp = b.maxHp * hpRatio;
        b.x = w.player.x;
        b.y = w.player.y - 210;
        b.boss.teles = null;
        b.boss.drain = null;
      }
      w.cam.x = Math.max(0, Math.min(2400 - 1280, w.player.x - 640));
      w.cam.y = Math.max(0, Math.min(1350 - 720, w.player.y - 470));
      const proto = Object.getPrototypeOf(w);
      for (let i = 0; i < steps; i++) proto.update.call(w, 0.06, { x: 0, y: 0 });
      // 破境大光圈与伤害飘字在冻结后不会自己淡出，这里筛掉，别挡画面
      w.bursts = w.bursts.filter((x) => x.r < 130);
      w.floaters = [];
      // 每张图额外补的道具（冻结后不再推进，所以画出来就是静止的一帧）
      if (extra === "poison") {
        proto.bossHazard.call(w, b.x - 150, b.y + 40, 46, 6, 8, "poison");
        proto.bossHazard.call(w, b.x + 180, b.y + 120, 46, 6, 8, "poison");
      }
      if (extra === "drain") {
        b.boss.drain = { t: 2.6, r: 240, tick: 0.2 };
        w.slashes.push({
          x1: b.x,
          y1: b.y,
          x2: w.player.x,
          y2: w.player.y,
          life: 0.18,
          maxLife: 0.18,
          crit: false,
          color: "rgba(226,96,90,0.85)",
          weight: 3,
        });
        w.slashes.push({
          x1: b.x,
          y1: b.y,
          x2: w.player.x - 70,
          y2: w.player.y + 40,
          life: 0.18,
          maxLife: 0.18,
          crit: false,
          color: "rgba(226,96,90,0.6)",
          weight: 2,
        });
        proto.bossRain.call(w, w.player.x, w.player.y, 4, 48, 3.6, 9, "blood");
      }
      if (extra === "adds") {
        proto.summonAdds.call(w, b, 3, "paper_man", 1);
      }
      if (extra === "homing") {
        proto.fireHoming.call(w, b, 6);
      }
    },
    { castCount, steps, hpRatio, extra },
  );
  const state = await page.evaluate(() => {
    const w = window.__world;
    return {
      hazards: w.hazards.map((h) => `${h.kind}@${Math.round(h.x)},${Math.round(h.y)} r${Math.round(h.r)}`),
      slashes: w.slashes.length,
      shots: w.bossShots.length,
      teles: (w.enemies.find((e) => e.boss)?.boss?.teles ?? []).length,
      adds: w.enemies.filter((e) => !e.boss).length,
      buried: !!w.enemies.find((e) => e.boss)?.boss?.buried,
    };
  });
  console.log(JSON.stringify(state));
  await page.waitForTimeout(330);
  await page.screenshot({ path: out });
  console.log(`saved ${out}`);
}

// 白骨道人：骨甲 + 尸潮
await shoot(5, "bone_daoist", 0, 6, "docs/m10-boss-bone.png", 0.45, "adds");
// 千年蜈蚣：毒痕铺地
await shoot(10, "millennium_centipede", 2, 5, "docs/m10-boss-centipede.png", 0.62, "poison");
// 血魔老祖：吸血通道 + 两只血分身
await shoot(15, "blood_ancestor", 1, 4, "docs/m10-boss-blood.png", 0.62, "drain");
// 雷劫化身：四根雷柱 + 追踪雷珠
await shoot(20, "tribulation_avatar", 2, 4, "docs/m10-boss-avatar.png", 0.55, "homing");

console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
await browser.close();
