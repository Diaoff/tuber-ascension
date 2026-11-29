// 站桩压力探针：不给任何操作，让主角原地站满一段波次，量「承伤 / 回血 / 剩余气血」。
// 用来守「中后期站着不动不掉血」这条底线：任何一波站满 20 秒还满血，就是数值又漏了。
//
// 用法：
//   npm run probe                       # 默认青霜 + 四剑一合璧 + 噬灵 5，扫第 5–20 波
//   npm run probe -- 12 qingshuang 1 5 4   # 波次 道体 合璧层 噬灵% 护甲
//   npm run probe -- --sweep            # 只扫波次（同默认配装）

import { World } from "../.sim/world.mjs";
import fs from "node:fs";

const WEAPONS = JSON.parse(fs.readFileSync(new URL("../src/data/weapons.json", import.meta.url), "utf8")).weapons;
const DEFAULT_IDS = ["frost_sword", "duannian_sword", "zhuyue_sword", "taixu_sword"];
const DUration = 20;

/** 造一局指定配装，然后原地站 20 秒 */
function standOnce({ wave, char, merge, lifesteal, armor, ids = DEFAULT_IDS }) {
  const w = new World();
  w.meta.daohen = 9999;
  w.phase = "title";
  w.startRun(char);
  w.weapons = [];
  for (const id of ids) {
    const base = WEAPONS.find((d) => d.id === id);
    if (!base) throw new Error(`没有这件法宝：${id}`);
    const def =
      merge > 0
        ? {
            ...base,
            damage: Math.round(base.damage * Math.pow(2.2, merge)),
            cooldown: Number((base.cooldown * Math.pow(0.92, merge)).toFixed(3)),
            tier: Math.min(5, base.tier + merge),
          }
        : base;
    w.weapons.push({ def, cd: 0.25, baseId: base.id, baseName: base.name, tier: def.tier });
  }
  w.bonuses = { lifesteal, armor, maxHpPct: 0 };
  w.recomputeStats();
  w.startWave(wave);

  let t = 0;
  let dmg = 0;
  let healed = 0;
  let prev = w.player.hp;
  while (t < DUration && w.phase === "wave") {
    w.update(1 / 60, { x: 0, y: 0 });
    t += 1 / 60;
    const hp = w.player.hp;
    if (hp < prev) dmg += prev - hp;
    else healed += hp - prev;
    prev = hp;
  }
  return {
    wave,
    secs: Number(t.toFixed(1)),
    hp: Math.round(w.player.hp),
    maxHp: Math.round(w.player.maxHp),
    dmg: Math.round(dmg),
    healed: Math.round(healed),
    kills: w.kills,
    alive: w.enemies.length,
    lost: Math.round(w.player.maxHp - w.player.hp),
  };
}

const argv = process.argv.slice(2);
const sweep = argv.length === 0 || argv[0] === "--sweep";
const wave = Number(argv[0] || 12);
const char = argv[1] || "qingshuang";
const merge = Number(argv[2] ?? 1);
const lifesteal = Number(argv[3] ?? 5);
const armor = Number(argv[4] ?? 4);
const waves = sweep ? [5, 7, 9, 12, 15, 18, 20] : [wave];
const ids = argv[5] ? argv[5].split(",") : DEFAULT_IDS;

const rows = waves.map((n) => standOnce({ wave: n, char, merge, lifesteal, armor, ids }));
const tag = `${char} · 四剑×${2.2 ** merge} dmg · 噬灵 ${lifesteal}% · 护甲 ${armor}`;
console.log(`\n站桩探针 · ${tag}（每波原地 20 秒）\n`);
console.log("波次  击杀  剩余/上限   本波承伤  本波回血  判定");
for (const r of rows) {
  const bare = r.lost === 0 && r.hp === r.maxHp;
  console.log(
    `${String(r.wave).padStart(3)}  ${String(r.kills).padStart(4)}  ${String(r.hp).padStart(3)}/${String(r.maxHp).padEnd(4)}  ${String(r.dmg).padStart(8)}  ${String(r.healed).padStart(8)}  ${bare ? "❌ 满血站桩" : r.hp <= 0 ? "☠ 站桩阵亡（正常）" : `-${r.lost} 有压力`}`,
  );
}
const free = rows.filter((r) => r.lost === 0 && r.hp === r.maxHp).map((r) => r.wave);
if (free.length) console.log(`\n⚠ 这些波次站着不动也不掉血：${free.join("、")}`);
else console.log("\n✓ 每一波站着不动都会掉血");
