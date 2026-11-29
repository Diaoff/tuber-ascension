import fs from "node:fs";

/**
 * 悟道词条重制：属性 × 三档矩阵。
 * 每一档的强度是上一档的约 1.8 倍，tier 决定出现权重与保底（T1 weight 3 / T2 2 / T3 1）。
 * 单属性词条按「属性键」参与同批去重与连选衰减，多属性的独特词条不占属性名额。
 */

// [属性键, 三档数值] —— 数值口径见 docs 第三十三章：气血 1 分 / 术威 1.6 / 攻速 1.6 / 罡气 2.6 …
const LINES = [
  ["maxHp", [10, 20, 34], "气血上限", ["淬体诀", "洗髓诀", "换骨诀"]],
  ["damagePct", [7, 13, 21], "术威", ["玄元诀", "玄阳诀", "焚天诀"]],
  ["melee", [10, 18, 30], "近战伤害", ["锋锐诀", "破军诀", "斩岳诀"]],
  ["ranged", [10, 18, 30], "远程伤害", ["灵射诀", "穿云诀", "贯日诀"]],
  ["elemental", [10, 18, 30], "元素伤害", ["五行诀", "八卦诀", "周天诀"]],
  ["attackSpeed", [7, 13, 20], "出手速度", ["疾手诀", "电光诀", "无影诀"]],
  ["crit", [8, 13, 21], "暴击率", ["破妄诀", "洞玄诀", "天眼诀"]],
  ["armor", [4, 8, 13], "罡气", ["罡气诀", "玄甲诀", "金刚诀"]],
  ["dodge", [5, 9, 14], "闪避", ["遁光诀", "无相诀", "化虚诀"]],
  ["speedPct", [8, 14, 22], "移速", ["御风诀", "踏云诀", "缩地诀"]],
  ["regen", [3, 5, 8], "每秒回血", ["回春诀", "生生诀", "长春诀"]],
  ["lifesteal", [1, 2, 3], "噬灵", ["噬灵诀", "吞元诀", "蚀天诀"]],
  ["luck", [12, 22, 36], "气运", ["气运诀", "鸿运诀", "天眷诀"]],
  ["harvesting", [10, 18, 30], "采灵", ["采灵诀", "聚宝诀", "纳须诀"]],
  ["rangePct", [10, 18, 30], "法宝射程", ["器长诀", "千机诀", "万里诀"]],
  ["engineering", [12, 22, 36], "阵道", ["阵道诀", "奇门诀", "天罗诀"]],
];

const PCT = new Set(["damagePct", "speedPct", "maxHpPct"]);
const SUFFIX = ["", "2", "3"];
const rows = [];

function pct(key) {
  return PCT.has(key) ? "%" : "";
}

for (const [key, vals, label, names] of LINES) {
  for (let i = 0; i < 3; i++) {
    const v = vals[i];
    const tier = i + 1;
    rows.push({
      id: `${key}${SUFFIX[i]}`,
      // id 一律用「属性键 + 档位」，与显示名解耦，改动名字不影响存档与图鉴
      name: names[i],
      tier,
      weight: 4 - tier,
      desc: `${label} +${v}${pct(key)}`,
      effect: { [key]: v },
    });
  }
}

// ---------- 独特词条（多键，不占属性名额） ----------
rows.push({
  id: "kaiqiao",
  name: "开窍诀",
  tier: 3,
  weight: 1,
  desc: "灵窍 +1（可多持一件法宝）",
  effect: { slots: 1 },
});
rows.push({
  id: "yongdong",
  name: "永动诀",
  tier: 3,
  weight: 1,
  desc: "出手速度 +26%，移速 -6%",
  effect: { attackSpeed: 26, speedPct: -6 },
});
rows.push({
  id: "xueran",
  name: "血燃诀",
  tier: 3,
  weight: 1,
  desc: "术威 +30%，气血上限 -10%",
  effect: { damagePct: 30, maxHpPct: -10 },
});
rows.push({
  id: "kuxiu",
  name: "苦修诀",
  tier: 2,
  weight: 2,
  desc: "术威 +16%，每秒回血 -2",
  effect: { damagePct: 16, regen: -2 },
});
rows.push({
  id: "jixing",
  name: "疾行诀",
  tier: 2,
  weight: 2,
  desc: "移速 +18%，罡气 -3",
  effect: { speedPct: 18, armor: -3 },
});
rows.push({
  id: "daoji",
  name: "道基诀",
  tier: 3,
  weight: 1,
  desc: "气血上限 +20%（按比例）",
  effect: { maxHpPct: 20 },
});

// ---------- 输出（保持原文件的多行排版） ----------
const body = rows
  .map(
    (r) =>
      "    {\n" +
      `      "id": "${r.id}",\n` +
      `      "name": "${r.name}",\n` +
      `      "tier": ${r.tier},\n` +
      `      "weight": ${r.weight},\n` +
      `      "desc": "${r.desc}",\n` +
      `      "effect": ${JSON.stringify(r.effect).replace(/"/g, '"').replace(/,"/g, ', "').replace(/":/g, '": ')}\n` +
      "    }",
  )
  .join(",\n");

const doc =
  "{\n" +
  '  "version": "0.2",\n' +
  '  "note": "悟道词条：每渡一劫免费四选一。改为一套「属性 × 三重」的矩阵（同名不同重），tier 决定权重（T1 3 / T2 2 / T3 1）与保底门槛；单属性词条按属性键同批去重、按已选次数衰减，防止一条属性点满。多键的独特词条不占属性名额。",\n' +
  '  "insights": [\n' +
  body +
  "\n  ]\n}\n";

fs.writeFileSync("src/data/insights.json", doc, "utf8");
console.log("rows", rows.length);
console.log(rows.slice(0, 3).map((r) => `${r.id} ${r.name} T${r.tier} ${r.desc}`).join("\n"));
