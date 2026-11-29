import fs from "node:fs";

/**
 * 悟道词条生成：属性 × 三重矩阵。
 * - 三重数值 1.6~1.8 倍递进：常悟只给很小一口，妙悟中档，顿悟高档。
 * - **顿悟档一律带代价**：力量有价格，避免整套词条都是免费正 buff。
 * - 代价只挑安全的键：maxHpPct / speedPct / melee / ranged / elemental / rangePct / luck /
 *   dodge / attackSpeed / crit / harvesting / engineering。
 *   不用 armor（负值会把 armor/(armor+15) 从减伤翻成增伤甚至除零）、不用 regen（代码只处理 >0）。
 * - attr 为主属性键：同批去重与连选衰减都按它算，多键独特牌的主键同样占名额。
 */

const NUM = {
  maxHp: [6, 11, 18],
  damagePct: [4, 7, 12],
  melee: [6, 11, 18],
  ranged: [6, 11, 18],
  elemental: [6, 11, 18],
  attackSpeed: [4, 7, 11],
  crit: [5, 8, 13],
  armor: [3, 5, 8],
  dodge: [3, 5, 8],
  speedPct: [5, 9, 14],
  regen: [2, 3, 5],
  lifesteal: [1, 2, 3],
  luck: [8, 14, 21],
  harvesting: [6, 11, 18],
  rangePct: [6, 11, 18],
  engineering: [8, 14, 21],
};

const LABEL = {
  maxHp: "气血上限",
  maxHpPct: "气血上限",
  damagePct: "术威",
  melee: "近战伤害",
  ranged: "远程伤害",
  elemental: "元素伤害",
  attackSpeed: "出手速度",
  crit: "暴击率",
  armor: "罡气",
  dodge: "闪避",
  speedPct: "移速",
  regen: "每秒回血",
  lifesteal: "噬灵",
  luck: "气运",
  harvesting: "采灵",
  rangePct: "法宝射程",
  engineering: "阵道",
};

const NAMES = {
  maxHp: ["淬体诀", "洗髓诀", "换骨诀"],
  damagePct: ["玄元诀", "玄阳诀", "焚天诀"],
  melee: ["锋锐诀", "破军诀", "斩岳诀"],
  ranged: ["灵射诀", "穿云诀", "贯日诀"],
  elemental: ["五行诀", "八卦诀", "周天诀"],
  attackSpeed: ["疾手诀", "电光诀", "无影诀"],
  crit: ["破妄诀", "洞玄诀", "天眼诀"],
  armor: ["罡气诀", "玄甲诀", "金刚诀"],
  dodge: ["遁光诀", "无相诀", "化虚诀"],
  speedPct: ["御风诀", "踏云诀", "缩地诀"],
  regen: ["回春诀", "生生诀", "长春诀"],
  lifesteal: ["噬灵诀", "吞元诀", "蚀天诀"],
  luck: ["气运诀", "鸿运诀", "天眷诀"],
  harvesting: ["采灵诀", "聚宝诀", "纳须诀"],
  rangePct: ["器长诀", "千机诀", "万里诀"],
  engineering: ["阵道诀", "奇门诀", "天罗诀"],
};

// 顿悟档的代价：[键, 值]，约为主收益分值的 20%~30%
const COST = {
  maxHp: ["speedPct", -4],
  damagePct: ["maxHpPct", -5],
  melee: ["luck", -8],
  ranged: ["speedPct", -4],
  elemental: ["luck", -8],
  attackSpeed: ["rangePct", -10],
  crit: ["maxHpPct", -4],
  armor: ["speedPct", -5],
  dodge: ["damagePct", -5],
  speedPct: ["melee", -8],
  regen: ["speedPct", -3],
  lifesteal: ["maxHpPct", -6],
  luck: ["damagePct", -5],
  harvesting: ["melee", -8],
  rangePct: ["melee", -6],
  engineering: ["speedPct", -4],
};

const PCT = new Set(["damagePct", "speedPct", "maxHpPct", "rangePct", "dodge", "crit", "attackSpeed", "harvesting"]);
const pct = (k) => (PCT.has(k) ? "%" : "");
const sign = (k, v) => `${v > 0 ? "+" : "−"}${Math.abs(v)}${pct(k)}`;
const TIER_TAG = ["·一重", "·二重", "·三重"];

const rows = [];
for (const key of Object.keys(NUM)) {
  for (let i = 0; i < 3; i++) {
    const tier = i + 1;
    const v = NUM[key][i];
    const effect = { [key]: v };
    let desc = `${LABEL[key]} ${sign(key, v)}`;
    if (tier === 3) {
      const [ck, cv] = COST[key];
      effect[ck] = cv;
      desc += `，${LABEL[ck]} −${Math.abs(cv)}${pct(ck)}`;
    }
    rows.push({
      id: `${key}${i === 0 ? "" : tier}`,
      name: NAMES[key][i] + TIER_TAG[i],
      tier,
      weight: 4 - tier,
      desc,
      effect,
      attr: key,
    });
  }
}

// ---------- 独特词条（多键，attr 占对应属性名额） ----------
const UNIQUE = [
  ["kaiqiao", "开窍诀", 3, { slots: 1 }, "slots", "灵窍 +1（可多持一件法宝）"],
  ["daoji", "道基诀", 3, { maxHpPct: 16, dodge: -4 }, "maxHpPct", "气血上限 +16%，闪避 −4%"],
  ["yongdong", "永动诀", 3, { attackSpeed: 18, speedPct: -6 }, "attackSpeed", "出手速度 +18%，移速 −6%"],
  ["xueran", "血燃诀", 3, { damagePct: 20, maxHpPct: -10 }, "damagePct", "术威 +20%，气血上限 −10%"],
  ["kuxiu", "苦修诀", 2, { damagePct: 10, speedPct: -3 }, "damagePct", "术威 +10%，移速 −3%"],
  ["jixing", "疾行诀", 2, { speedPct: 16, dodge: -4 }, "speedPct", "移速 +16%，闪避 −4%"],
];
for (const [id, name, tier, effect, attr, desc] of UNIQUE) {
  rows.push({ id, name, tier, weight: tier === 3 ? 1 : 2, desc, effect, attr });
}

// ---------- 输出 ----------
const body = rows
  .map(
    (r) =>
      "    {\n" +
      `      "id": "${r.id}",\n` +
      `      "name": "${r.name}",\n` +
      `      "tier": ${r.tier},\n` +
      `      "weight": ${r.weight},\n` +
      `      "desc": "${r.desc}",\n` +
      `      "effect": ${JSON.stringify(r.effect).replace(/,"/g, ', "').replace(/":/g, '": ')},\n` +
      `      "attr": "${r.attr}"\n` +
      "    }",
  )
  .join(",\n");

const doc =
  "{\n" +
  '  "version": "0.3",\n' +
  '  "note": "悟道词条：每渡一劫免费四选一。16 类属性各三重（常悟/妙悟/顿悟），数值 1.6~1.8 倍递进，顿悟档一律带代价；另加 6 条多键独特牌。attr 为主属性键：同批四张不许撞 attr、同一 attr 每选一次权重 −20%、满 6 次断供，单条最多读两遍。",\n' +
  '  "insights": [\n' +
  body +
  "\n  ]\n}\n";

fs.writeFileSync("src/data/insights.json", doc, "utf8");
console.log("rows", rows.length);
