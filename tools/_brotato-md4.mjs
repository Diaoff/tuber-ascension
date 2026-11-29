import fs from "node:fs";
import path from "node:path";

const DATA = "docs/brotato/data";

const parseCsv = (txt) => {
  const rows = [];
  let row = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i];
    if (q) {
      if (ch === '"') {
        if (txt[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = false;
      } else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") {
      row.push(cur);
      cur = "";
    } else if (ch === "\n") {
      row.push(cur);
      cur = "";
      if (row.length && row.some((c) => c !== "")) rows.push(row);
      row = [];
    } else if (ch !== "\r") cur += ch;
  }
  if (cur || row.length) {
    row.push(cur);
    if (row.some((c) => c !== "")) rows.push(row);
  }
  return rows;
};

const load = (n) => parseCsv(fs.readFileSync(path.join(DATA, n + ".csv"), "utf8"));

// t0: 行=指标，列=波次 → 转成 波次 × 指标
const t0 = load("Shop-t0");
const waves = t0[0].slice(1);
const rerollRows = t0.slice(1);
const rerollTable = [
  "| 波次 | 首掷价格 | 每次重掷递增 |",
  "| --- | --- | --- |",
  ...waves.map((w, i) =>
    "| " + w + " | " + rerollRows.map((r) => r[i + 1]).join(" | ") + " |",
  ),
].join("\n");

// tier 规则
const rules = load("Shop-t1");
const ruleTable = [
  "| 档位 | 最早波次 | 基础概率 | 每波增幅 | 概率上限 |",
  "| --- | --- | --- | --- | --- |",
  ...rules.slice(1).map((r) => "| " + r.slice(0, 5).join(" | ") + " |"),
].join("\n");

// 概率表：行=Tier，列=波次 → 转成 波次 × T1..T4
const luckTable = (name) => {
  const rows = load(name);
  const head = rows[0].slice(1);
  const tiers = rows.slice(1);
  return [
    "| 波次 | " + tiers.map((t) => t[0]).join(" | ") + " |",
    "| --- |" + " --- |".repeat(tiers.length),
    ...head.map((w, i) =>
      "| " + w + " | " + tiers.map((t) => t[i + 1]).join(" | ") + " |",
    ),
  ].join("\n");
};

const body = [
  "# 商店与稀有度",
  "",
  "商店是**武器的唯一来源**（道具还能从箱子里掉，武器只能买）。每波结束开一次店。",
  "",
  "## 重掷价格",
  "",
  "首掷价格随波次上涨（1 → 23），每多掷一次再加一个随波次增长的固定值（1 → 8）。重掷是本作最贵的操作之一，也是「钱花在属性还是刷新上」的核心取舍。",
  "",
  rerollTable,
  "",
  "> 数据来源：Brotato Wiki（brotato.wiki.spellsandguns.com），采集于 2026-11-29。原始表：`data/Shop-t0.csv`。",
  "",
  "## 四档的基础出现规则",
  "",
  "每一档都有「最早出现的波次」与「随波次增长的线性概率」，并各自有上限。这是「前期只能买 T1、后期才见 T4」的骨架。",
  "",
  ruleTable,
  "",
  "换算成直观口径：T2 从第 2 波起步、每波 +6%，到第 11 波碰到 60% 上限；T3 从第 4 波起步、每波 +2%，到第 10 波左右上游；T4 从第 8 波才有，每波 +0.23%，到第 20 波也才 8%。",
  "",
  "## 实际出现率（受 Luck 影响）",
  "",
  "Luck 不给「更多货」，而是把概率从低档往高档搬。下面三张是 Luck = 0 / 50 / 100 时的逐波分布，注意 T1 在三张表里都会掉到 40% 就停、T2 会先涨回落到 35%——两条曲线交叉位置就在第 11 波前后。",
  "",
  "### Luck = 0",
  "",
  luckTable("Shop-t2"),
  "",
  "### Luck = 50",
  "",
  luckTable("Shop-t3"),
  "",
  "### Luck = 100",
  "",
  luckTable("Shop-t4"),
  "",
  "> 原始表：`data/Shop-t2.csv`（Luck 0）、`Shop-t3.csv`（Luck 50）、`Shop-t4.csv`（Luck 100）。",
  "",
  "## 每件货的加价",
  "",
  "货架上的价格 = 基础价 × (1 + 波次加成)。加成随波次线性下滑，从 30%（15% 基础 + 15% 波次加成）降到 15%，第 6 波以后就稳定在 15% 基础。也就是**早买的道具本身不贵，贵的是必要性与稀缺性**。",
  "",
  "| 波次 | 1 | 2 | 3 | 4 | 5 | 6–20 |",
  "| --- | --- | --- | --- | --- | --- | --- |",
  "| 波次加成 | 15% | 12% | 9% | 6% | 3% | 0% |",
  "| 合计（含 15% 基础） | 30% | 27% | 24% | 21% | 18% | 15% |",
  "",
  "## 道具 / 武器 / tag 池",
  "",
  "- 大部分道具带 tag，大部分角色也带 tag。商店或箱子出货时有 **5%** 概率从「角色 tag 匹配的道具池」里抽，保证刷出来的是契合构筑的货。",
  "- 两个同名同档武器可以合成高一档（T1+T1→T2），这是把手里的废件变成强件的唯一路径。",
  "- 锁定（lock）可以跨波保留货位；回收（recycle）可以把多余武器/道具换钱。",
  "",
].join("\n");

fs.writeFileSync("docs/brotato/05-商店与稀有度.md", body, "utf8");
console.log("05 ok", body.length);
