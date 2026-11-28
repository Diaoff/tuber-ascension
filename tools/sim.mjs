/**
 * 无头逻辑仿真：不依赖浏览器，验证波次推进、敌人生成、伤害与存活。
 * 用法：npm run sim [kite|engage|mixed]
 */
import { World } from "../.sim/world.mjs";

const DT = 1 / 60;
const MODE = process.argv[2] || "kite";
const CHAR = process.argv[3] || "tulingzi";

function nearestOf(w) {
  const p = w.player;
  let nearest = null;
  let nd = Infinity;
  for (const e of w.enemies) {
    if (e.hp <= 0) continue;
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (d < nd) {
      nd = d;
      nearest = e;
    }
  }
  return { nearest, nd };
}

function decide(w) {
  const p = w.player;
  const { nearest, nd } = nearestOf(w);
  if (!nearest) return { x: 0, y: 0 };

  const mode = MODE === "mixed" ? (nearest.def.radius > 20 ? "kite" : "engage") : MODE;
  let dx = 0;
  let dy = 0;

  if (mode === "kite") {
    // 保距 160 并沿场地中心绕行
    const rx = p.x - nearest.x;
    const ry = p.y - nearest.y;
    const rl = Math.hypot(rx, ry) || 1;
    const toCenterX = 640 - p.x;
    const toCenterY = 360 - p.y;
    dx = (rx / rl) * 0.55 + toCenterX * 0.0035;
    dy = (ry / rl) * 0.55 + toCenterY * 0.0035;
    if (nd < 160) {
      dx += rx / rl * 0.5;
      dy += ry / rl * 0.5;
    }
  } else {
    // 贴到 110 再横向绕，保持输出窗口
    const ax = nearest.x - p.x;
    const ay = nearest.y - p.y;
    const al = Math.hypot(ax, ay) || 1;
    if (nd > 115) {
      dx = ax / al;
      dy = ay / al;
    } else {
      dx = -ay / al;
      dy = ax / al;
    }
    dx += (640 - p.x) * 0.002;
    dy += (360 - p.y) * 0.002;
  }

  const l = Math.hypot(dx, dy) || 1;
  dx /= l;
  dy /= l;
  // 贴墙时强制回中心
  if (p.x < 90 || p.x > 1190 || p.y < 80 || p.y > 640) {
    dx = (640 - p.x) * 0.01;
    dy = (360 - p.y) * 0.01;
    const bl = Math.hypot(dx, dy) || 1;
    dx /= bl;
    dy /= bl;
  }
  return { x: dx, y: dy };
}


// 坊市决策：法宝优先（按有效 DPS），其次灵石够的丹药/灵材
const bought = [];
const insightsTaken = [];

/** 悟道打分：优先开窍与术威，其余按攻防收益排序 */
function insightScore(def) {
  let sc = 0;
  for (const [k, v] of Object.entries(def.effect)) {
    const w =
      k === "slots" ? 30
      : k === "damagePct" || k === "maxHpPct" ? 24
      : k === "attackSpeed" || k === "melee" || k === "ranged" || k === "elemental" ? 20
      : k === "crit" || k === "lifesteal" || k === "rangePct" ? 17
      : 12;
    sc += w * Math.abs(v);
  }
  return sc;
}

function insightStep(w) {
  const opts = w.insightOptions;
  let best = 0;
  let bestSc = -1;
  for (let i = 0; i < opts.length; i++) {
    const sc = insightScore(opts[i]);
    if (sc > bestSc) { bestSc = sc; best = i; }
  }
  const name = opts[best]?.name ?? "?";
  w.chooseInsight(best);
  insightsTaken.push(name);
}

function shopStep(w) {
  let rounds = 0;
  while (rounds < 3) {
    rounds++;
    let best = -1;
    let bestScore = -1;
    const slots = w.shop.slots;
    for (let i = 0; i < slots.length; i++) {
      const g = slots[i];
      if (!g) continue;
      if (g.price > w.material) continue;
      if (g.kind === "weapon") {
        if (w.usedSlots + (g.slots || 1) > w.slotLimit) continue;
        const d = g.weapon ? g.weapon.damage / g.weapon.cooldown : 0;
        const score = 200 + d;
        if (score > bestScore) { bestScore = score; best = i; }
      } else {
        const score = 100 + (g.price || 0) / 50;
        if (score > bestScore) { bestScore = score; best = i; }
      }
    }
    if (best < 0) break;
    const g = w.shop.slots[best];
    const r = w.buy(best);
    if (r === "ok") bought.push(`${g.name}(${g.price})`);
    else break;
  }
  w.continueFromShop();
}

function run() {
  const w = new World();
  w.startRun(CHAR);
  let t = 0;
  let lastWave = w.wave;
  let lastPhase = w.phase;
  const rows = [];
  let markKills = 0;
  let markTime = 0;
  let waveBudget = 0;
  let bossSeen = false;
  let bossEnd = null;
  let bossLow = Infinity;
  let bossKillFlag = false;
  const bossLog = [];

  while (t < 300 && w.phase !== "dead" && w.phase !== "win") {
    if (w.phase === "insight") {
      insightStep(w);
      lastPhase = w.phase;
      markTime = t;
      continue;
    }
    if (w.phase === "shop") {
      shopStep(w);
      lastPhase = w.phase;
      markTime = t;
      continue;
    }
    w.update(DT, decide(w));
    t += DT;

    const boss = w.enemies.find((e) => e.boss);
    if (boss && boss.hp > 0) {
      if (!bossSeen) {
        bossSeen = true;
        bossLog.push(`t=${t.toFixed(1)}s 劫主现身 hp=${Math.round(boss.hp)}`);
      }
      bossLow = Math.min(bossLow, boss.hp);
    } else if (bossSeen && bossEnd === null) {
      bossEnd = t;
      if (w.phase === "shop" || w.phase === "win") {
        bossLog.push(`t=${t.toFixed(1)}s 劫主遁走（波结束清场，残命 ${Math.round(bossLow)}）`);
      } else {
        bossLog.push(`t=${t.toFixed(1)}s 劫主伏诛（残命 ${Math.round(bossLow)}→0）`);
      }
    }

    if (w.wave !== lastWave || w.phase !== lastPhase) {
      rows.push({
        wave: w.wave,
        phase: lastPhase,
        sec: t - markTime,
        kills: w.kills - markKills,
        hp: Math.round(w.player.hp),
        dps: w.avgDps,
      });
      markKills = w.kills;
      markTime = t;
      lastWave = w.wave;
      lastPhase = w.phase;
    }
  }
  return { w, t, rows, bossLog, bossSeen, bossEnd, bossLow };
}

const { w, t, rows, bossLog, bossSeen, bossEnd, bossLow } = run();

console.log(`\n策略 ${MODE} · 道体 ${CHAR}`);
console.log("波次  阶段   本段秒  击杀  剩余气血  均伤DPS");
for (const r of rows) {
  console.log(
    `${String(r.wave).padStart(4)}  ${r.phase.padEnd(6)} ${r.sec
      .toFixed(1)
      .padStart(7)} ${String(r.kills).padStart(5)} ${String(r.hp).padStart(9)} ${r.dps
      .toFixed(1)
      .padStart(8)}`,
  );
}

console.log(
  `\n结果：${w.phase} | 用时 ${t.toFixed(1)}s | 击杀 ${w.kills} | 灵石 ${w.material} | 波次 ${w.wave} | 法宝 ${w.weapons.length} 件` ,
);
if (bought.length) console.log(`购得：${bought.join("、")}`);
if (insightsTaken.length) console.log(`悟道：${insightsTaken.join("、")}`);
if (bossLog.length) console.log(`劫主：${bossLog.join(" / ")}`);
else console.log("劫主：本局未触发");
console.log(`最终法宝：${w.weapons.map((x) => `${x.def.name}(${x.def.damage.toFixed(0)})`).join("、")}`);
