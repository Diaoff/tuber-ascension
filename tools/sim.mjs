/**
 * 无头逻辑仿真：不依赖浏览器，验证波次推进、敌人生成、伤害与存活。
 * 用法：npm run sim [kite|engage|mixed]
 */
import { World, WORLD_W, WORLD_H, setSeed } from "../.sim/world.mjs";

// SIM_SEED=任意整数 → 固定种子，同一份数值两次跑结果一致，才谈得上对比平衡
// 不设则沿用默认随机种子（rot.js 每次启动按时间+随机数播种）
const SEED = process.env.SIM_SEED;
if (SEED) {
  const s = setSeed(Number(SEED) >>> 0);
  console.error(`固定种子 seed=${s}`);
}

// 场地中心：世界放大后不能再写死 640×360，否则 AI 一头撞向左上角
const CX = WORLD_W / 2;
const CY = WORLD_H / 2;
const MARGIN_X = 90;
const MARGIN_Y = 80;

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

  if (mode === "stand") {
    return { x: 0, y: 0 };
  } else if (mode === "kite") {
    // 保距 160 并沿场地中心绕行
    const rx = p.x - nearest.x;
    const ry = p.y - nearest.y;
    const rl = Math.hypot(rx, ry) || 1;
    const toCenterX = CX - p.x;
    const toCenterY = CY - p.y;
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
    dx += (CX - p.x) * 0.002;
    dy += (CY - p.y) * 0.002;
  }

  const l = Math.hypot(dx, dy) || 1;
  dx /= l;
  dy /= l;
  // 贴墙时强制回中心
  if (p.x < MARGIN_X || p.x > WORLD_W - MARGIN_X || p.y < MARGIN_Y || p.y > WORLD_H - MARGIN_Y) {
    dx = (CX - p.x) * 0.01;
    dy = (CY - p.y) * 0.01;
    const bl = Math.hypot(dx, dy) || 1;
    dx /= bl;
    dy /= bl;
  }
  return { x: dx, y: dy };
}


// 坊市决策：法宝优先（按有效 DPS），其次灵石够的丹药/灵材
const bought = [];
const sold = [];
const reforges = [];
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

const weaponDps = (g) => (g.weapon ? g.weapon.damage / g.weapon.cooldown : 0);

/** 最弱一件已装法宝：满窍时要靠炼化它给更强的法宝腾位 */
function weakestWeapon(w) {
  const arrayBuild = (w.stats.engineering ?? 0) >= 50;
  let idx = -1;
  let dps = Infinity;
  for (let i = 0; i < w.weapons.length; i++) {
    const inst = w.weapons[i];
    // 阵道流卖货时保住阵法，先卖非阵法宝
    let d = inst.def.damage / inst.def.cooldown;
    if (arrayBuild) d *= inst.def.class === "array" ? 3 : 1;
    if (d < dps) { dps = d; idx = i; }
  }
  return { idx, dps };
}

function shopStep(w) {
  let rounds = 0;
  let items = 0;
  while (rounds < 6) {
    rounds++;
    let best = -1;
    let bestScore = -1;
    let bestIsWeapon = false;
    const slots = w.shop.slots;

    for (let i = 0; i < slots.length; i++) {
      const g = slots[i];
      if (!g) continue;
      if (g.price > w.material) continue;

      if (g.kind === "weapon") {
        const d = weaponDps(g);
        // 同 id 同阶能合璧，买它等于直接上一阶，价值 ×2.2
        const mergeable = w.weapons.some((x) => x.baseId === g.id && x.tier === g.tier);
        // 阵道流（阵道 ≥ 50，即孟婆 / 诸葛）只认阵法：非阵法宝自家只有六成威力
        const isArray = g.weapon?.class === "array";
        const prof = (w.stats.engineering ?? 0) >= 50 ? (isArray ? 1 : 0.35) : (isArray ? 0.6 : 1);
        // 装不下也换不动（满窍 + 新货不够强）的法宝不再参选：否则它永远压住配饰，
        // 后期灵石的大额出口（渡劫护符这类）就轮不到买 —— 仿真买手与真人行为的偏差
        const fits = w.usedSlots + (g.slots || 1) <= w.slotLimit;
        let replaceable = false;
        if (!fits) {
          const weak = weakestWeapon(w);
          replaceable = weak.idx >= 0 && d > weak.dps * 1.15;
        }
        if (!fits && !replaceable) continue;
        const score = (300 + (mergeable ? d * 2.2 : d) * 2) * prof;
        if (score > bestScore) { bestScore = score; best = i; bestIsWeapon = true; }
      } else {
        // 富裕保底的大额出口（渡劫护符）：身家够就优先买，不受「每劫两件」限制——
        // 它本来就是「钱多到没处去」时该买的东西
        const isSink = g.id === "dujie_amulet"; // 与 balance.shop.sinkOffer.itemId 对应
        if (isSink && w.material >= (g.price || 0) + 90) {
          const score = 250;
          if (score > bestScore) { bestScore = score; best = i; bestIsWeapon = false; }
          continue;
        }
        // 灵石先留给法宝：只有余裕时才买丹药灵材，且每劫最多两件
        if (w.material < 90 || items >= 2) continue;
        const score = 100 + (g.price || 0) / 50;
        if (score > bestScore) { bestScore = score; best = i; bestIsWeapon = false; }
      }
    }

    if (best < 0) break;
    const g = w.shop.slots[best];

    // 灵窍不够时，先炼化最弱那件再买（否则 20 波后期永远卡在六件凡品上）
    if (g.kind === "weapon" && w.usedSlots + (g.slots || 1) > w.slotLimit) {
      const weak = weakestWeapon(w);
      if (weak.idx >= 0 && weaponDps(g) > weak.dps * 1.15) {
        const name = w.weapons[weak.idx].def.name;
        w.sellWeapon(weak.idx);
        sold.push(name);
      } else {
        break;
      }
    }

    const r = w.buy(best);
    if (r === "ok") {
      bought.push(`${g.name}(${g.price})`);
      if (!bestIsWeapon) items++;
    } else break;
  }

  // 闲钱够时洗练最强的法宝：这是后期灵石的主要出口（同一件越洗越贵）
  for (let n = 0; n < 1; n++) {
    let best = -1;
    let bestTier = -1;
    for (let i = 0; i < w.weapons.length; i++) {
      const cost = w.reforgeCost(i);
      if (cost <= 0 || w.material - cost < 340) continue;
      if (w.weapons[i].tier > bestTier) {
        bestTier = w.weapons[i].tier;
        best = i;
      }
    }
    if (best < 0) break;
    const cost = w.reforgeCost(best);
    const who = w.weapons[best].def.name;
    if (!w.reforgeWeapon(best)) break;
    reforges.push(`${who}(${cost})`);
  }

  // 还有闲钱就换一轮货，别让后期灵石躺着
  if (w.material > 220) w.reroll();
  w.continueFromShop();
}

function run() {
  const w = new World();
  // 仿真不读浏览器存档，meta 全空；这里直接开满道行，免得解锁门槛把白狐/诸葛挡在外面
  w.meta.daohen = 9999;
  w.phase = "title";
  w.setDifficulty(Number(process.env.DIFF || 0));
  if (!w.startRun(CHAR)) throw new Error(`sim: 道体 ${CHAR} 未解锁`);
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

  const MAX_SIM_SEC = 900; // 20 波长局实测约 700 秒游戏时间
  while (t < MAX_SIM_SEC && w.phase !== "dead" && w.phase !== "win") {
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
    // IMMORTAL=1：血量常满，用来量「玩家输出曲线」本身，不被死亡截断
    if (process.env.IMMORTAL) w.player.hp = w.player.maxHp;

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
      const avgHp = w.enemies.length
        ? Math.round(w.enemies.reduce((a, e) => a + (e.maxHp || 0), 0) / w.enemies.length)
        : 0;
      rows.push({
        wave: w.wave,
        phase: lastPhase,
        sec: t - markTime,
        kills: w.kills - markKills,
        hp: Math.round(w.player.hp),
        maxHp: Math.round(w.player.maxHp),
        dps: w.avgDps,
        alive: w.enemies.length,
        avgHp,
        gear: w.weapons.length,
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

console.log(`\n策略 ${MODE} · 道体 ${CHAR} · 劫数 ${w.difficulty}`);
console.log("波次  阶段   本段秒  击杀  气血/上限  场上  均敌血  法宝  均伤DPS");
for (const r of rows) {
  if (r.phase !== "wave") continue;
  console.log(
    `${String(r.wave).padStart(4)}  ${r.phase.padEnd(6)} ${r.sec
      .toFixed(1)
      .padStart(7)} ${String(r.kills).padStart(5)} ${String(`${r.hp}/${r.maxHp}`).padStart(10)} ${String(
      r.alive ?? 0,
    ).padStart(4)} ${String(r.avgHp ?? 0).padStart(6)} ${String(r.gear ?? 0).padStart(4)} ${r.dps
      .toFixed(1)
      .padStart(8)}`,
  );
}

console.log(
  `\n结果：${w.phase} | 用时 ${t.toFixed(1)}s | 击杀 ${w.kills} | 灵石 ${w.material} | 波次 ${w.wave} | 法宝 ${w.weapons.length} 件` ,
);
if (bought.length) console.log(`购得：${bought.join("、")}`);
if (sold.length) console.log(`炼化：${sold.join("、")}`);
if (w.debts.length) console.log(`业障 ${w.debts.length} 条：${w.debts.map((d) => d.name).join("、")}`);
if (reforges.length) console.log(`洗练 ${reforges.length} 次：${reforges.slice(0, 12).join("、")}${reforges.length > 12 ? "…" : ""}`);
if (insightsTaken.length) console.log(`悟道：${insightsTaken.join("、")}`);
if (bossLog.length) console.log(`劫主：${bossLog.join(" / ")}`);
else console.log("劫主：本局未触发");
console.log(`最终法宝：${w.weapons.map((x) => `${x.def.name}(${x.def.damage.toFixed(0)})`).join("、")}`);
