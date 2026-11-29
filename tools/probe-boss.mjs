/**
 * 劫主站桩探针：主角一步不动，量「劫主血量 / 击杀耗时 / 玩家承伤」。
 * 守的是「Brotato 里 boss 不能被站着撸死」这条底线：
 *   - TTK 太短（< 10 秒）→ 劫主血量按玩家 DPS 重定
 *   - 承伤为 0 且满血 → 劫主压制失效（招式打不中 / 被撞击回收弹开 / 被吸血抵平）
 *
 * 用法：node tools/probe-boss.mjs [5|10|15|20] [道体]
 * 默认四种劫主各用一档「该波次应有」的配装。
 */
import { World } from "../.sim/world.mjs";
import fs from "node:fs";

const WEAPONS = JSON.parse(fs.readFileSync(new URL("../src/data/weapons.json", import.meta.url), "utf8")).weapons;

// 每档劫主的「该波应有」配装：按经济曲线，w5 只有一两件一阶货
const PLAN = {
  5: { weapons: ["peach_sword", "fire_talisman"], lifesteal: 2, armor: 3, maxHpPct: 0 },
  10: { weapons: ["frost_sword", "fire_talisman", "thunder_pearl"], lifesteal: 3, armor: 6, maxHpPct: 10 },
  15: { weapons: ["frost_sword", "duannian_sword", "zhuyue_sword", "thunder_pearl"], lifesteal: 4, armor: 8, maxHpPct: 20 },
  20: { weapons: ["frost_sword", "duannian_sword", "zhuyue_sword", "taixu_sword"], lifesteal: 5, armor: 10, maxHpPct: 30 },
};

// 「滚起来了」的成型配装：四剑合璧一次 + 满悟道口径。用来量劫主血池够不够厚
const STRONG = {
  weapons: ["frost_sword", "duannian_sword", "zhuyue_sword", "taixu_sword"],
  merge: 1,
  lifesteal: 5,
  armor: 15,
  maxHpPct: 40,
  regen: 4,
};

function build(wave, char, strong = false) {
  const plan = strong ? STRONG : PLAN[wave] ?? PLAN[5];
  const w = new World();
  w.meta.daohen = 9999;
  w.phase = "title";
  w.startRun(char);
  w.weapons = [];
  for (const id of plan.weapons) {
    const base = WEAPONS.find((d) => d.id === id);
    if (!base) throw new Error(`没有这件法宝：${id}`);
    const merge = plan.merge ?? 0;
    const def =
      merge > 0
        ? {
            ...base,
            damage: Math.round(base.damage * Math.pow(2.2, merge)),
            cooldown: Number((base.cooldown * Math.pow(0.92, merge)).toFixed(3)),
            tier: Math.min(5, base.tier + merge),
          }
        : base;
    w.weapons.push({ def, cd: 0.2, baseId: base.id, baseName: base.name, tier: def.tier });
  }
  w.bonuses = {
    lifesteal: plan.lifesteal,
    armor: plan.armor,
    maxHpPct: plan.maxHpPct,
    regen: plan.regen ?? 0,
  };
  w.recomputeStats();
  w.startWave(wave);
  return w;
}

function run(wave, char, strong = false) {
  const w = build(wave, char, strong);
  const secsLimit = 75;
  let t = 0;
  let dmg = 0;
  let healed = 0;
  let prev = w.player.hp;
  let boss = null;
  let born = -1;
  let dead = -1;
  let minDist = 9999;
  let bossMax = 0;
  let bossHpAt = [];
  while (t < secsLimit && w.phase === "wave") {
    w.update(1 / 60, { x: 0, y: 0 });
    t += 1 / 60;
    const hp = w.player.hp;
    if (hp < prev) dmg += prev - hp;
    else healed += hp - prev;
    prev = hp;
    const b = w.enemies.find((e) => e.boss);
    if (b) {
      if (!boss) {
        boss = b;
        born = t;
        bossMax = b.maxHp;
      }
      const d = Math.hypot(b.x - w.player.x, b.y - w.player.y);
      if (d < minDist) minDist = d;
      if (Math.round(t * 4) !== Math.round((t - 1 / 60) * 4)) bossHpAt.push(Math.round(b.hp));
    }
    if (boss && dead < 0 && boss.hp <= 0) dead = t;
  }
  const killed = boss && boss.hp <= 0;
  return {
    wave,
    char,
    bossName: boss?.def?.name ?? w.waveCfg?.boss ?? "?",
    bossMax,
    born: +born.toFixed(1),
    ttk: dead < 0 ? null : +(dead - born).toFixed(1),
    minDist: Math.round(minDist),
    hp: Math.round(w.player.hp),
    maxHp: Math.round(w.player.maxHp),
    dmg: Math.round(dmg),
    healed: Math.round(healed),
    killed,
    aliveEnemies: w.enemies.length,
    bossHpCurve: bossHpAt,
  };
}

const args = process.argv.slice(2);
const strong = args.includes("strong");
const rest = args.filter((a) => a !== "strong");
const waves = rest[0] ? [Number(rest[0])] : [5, 10, 15, 20];
const char = rest[1] || "qingshuang";
const tag = strong ? "成型配装（合璧一次 + 满口径）" : "该波应有配装";
console.log(`\n劫主站桩探针 · ${tag} · ${char}`);

for (const n of waves) {
  const r = run(n, char, strong);
  console.log(
    `\n第 ${r.wave} 劫 · ${r.bossName}（${r.char}）` +
      `\n  血量 ${r.bossMax}｜现身 t=${r.born}s｜击杀耗时 ${r.ttk ?? "未杀"}s｜最近距离 ${r.minDist}px` +
      `\n  玩家 ${r.hp}/${r.maxHp}｜本场承伤 ${r.dmg}｜本场回血 ${r.healed}｜场上余 ${r.aliveEnemies}` +
      `\n  判定：${r.ttk !== null && r.ttk < 10 ? "❌ 站撸速杀（TTK < 10s）" : r.dmg === 0 ? "❌ 零承伤" : "✓ 有压力"}`,
  );
  if (strong) console.log(`  气血曲线（每 0.25s）：${r.bossHpCurve.slice(0, 48).join(",")}`);
}
