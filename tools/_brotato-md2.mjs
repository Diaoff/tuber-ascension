import fs from "node:fs";
import path from "node:path";

const DATA = "docs/brotato/data";
const OUT = "docs/brotato";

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

const pretty = (s) =>
  s
    .replace(/(\d) %/g, "$1%")
    .replace(/\s+/g, " ")
    .replace(/\|/g, "\\|")
    .trim();

const mdTable = (rows) => {
  const head = rows[0].map(pretty);
  const body = rows.slice(1).map((r) => r.map(pretty));
  const cols = head.length;
  const line = (cells) => `| ${cells.join(" | ")} |`;
  const out = [line(head.slice(0, cols)), `|${" --- |".repeat(cols)}`];
  for (const b of body) out.push(line(b.slice(0, cols)));
  return out.join("\n");
};

const src = (name) => parseCsv(fs.readFileSync(path.join(DATA, `${name}.csv`), "utf8"));

const cover = (csvs) =>
  "> 数据来源：Brotato Wiki（brotato.wiki.spellsandguns.com），采集于 2026-11-29。原始表：" +
  csvs.map((c) => `\`data/${c}.csv\``).join("、") +
  "。";

const write = (file, body) => {
  fs.writeFileSync(path.join(OUT, file), body.replace(/\n{3,}/g, "\n\n"), "utf8");
  console.log(file, body.length);
};

// ---- 敌人：修正归类 ----
write(
  "10-敌人图鉴-普通.md",
  `# 普通敌人图鉴（Crash Zone · 22 种）

最基础的一张敌人表。\`Health\` 与 \`+hp/wave\`、\`Damage\` 与 \`+dmg/wave\` 是**线性成长**：第 n 波的数值 ≈ 基础值 + 每波增量 ×(n-1)。\`Speed\` 可以是固定值也可以是区间（部分敌人出生速度随机，例如 Baby Alien 200–300、Fly 325–375）。

三类掉率要分开看：Materials（材料，同时也算经验）、Consumable（回血果子）、Loot Crate（箱子/道具）。这三个数才是波次压力的真正来源，不是血量。

${cover(["enemies-0"])}

${mdTable(src("enemies-0"))}
`,
);

write(
  "10-敌人图鉴-精英.md",
  `# 精英敌人（Crash Zone · 8 种）

精英在危险 2 以上出现，必定掉一个 **Legendary Crate**（内含随机 T4 道具，拾取回 100 血而不是常规 3 点）。危险 2/3 只出 1 轮（第 11 或 12 波），危险 4/5 出 3 轮（第 11–18 波）。12 波及以前出生的精英只有 75% 血量，避免早期被堵死。

「Behavior」一列写的是完整的**变异（Mutation）阶段机**：血量降到某个阈值、或开场若干秒后切换形态，换招式换速度。这是 Brotato 精英设计的核心——不是加血，而是加阶段。

${cover(["enemies-1"])}

${mdTable(src("enemies-1"))}
`,
);

write(
  "10-敌人图鉴-头目.md",
  `# 头目（Crash Zone · 第 20 波）

第 20 波固定 90 秒。危险 5 会同时刷**两只**头目，但每只血量 -25%（合计仍是单只的 1.5 倍）。头目的血量在表里直接给了绝对值，并附了 D5 的换算值。

${cover(["enemies-2"])}

${mdTable(src("enemies-2"))}
`,
);

write(
  "10-敌人图鉴-DLC-深渊.md",
  `# DLC「Abyssal Terrors」敌人

深渊（The Abyss）是第一个 DLC 区域，敌人普遍带 Armor（原版没有这一列）。三档分别是常规 23 种、精英 9 种、头目 1 种。

${cover(["enemies-3", "enemies-4", "enemies-5"])}

## 常规

${mdTable(src("enemies-3"))}

## 精英

${mdTable(src("enemies-4"))}

## 头目

${mdTable(src("enemies-5"))}
`,
);

write(
  "10-敌人图鉴-DLC-丛林.md",
  `# DLC「Primal Dread」敌人（数据未完整）

丛林（The Jungle）是第二个 DLC 区域。Wiki 上这批条目的数值大量标着 \`TBD\`，属官方未公开或未补全，照原样保留——不要拿它当准确数值用。

${cover(["enemies-6", "enemies-7"])}

## 常规

${mdTable(src("enemies-6"))}

## 精英

${mdTable(src("enemies-7"))}
`,
);

// ---- 经济/波次/经验/商店数值表 ----
const waves = src("Waves-t0");
const matDrops = src("Materials-t0");
const xp = src("Experience-t0");
const reroll = src("Shop-t0");
const rare0 = src("Shop-t2");
const rare50 = src("Shop-t3");
const rare100 = src("Shop-t4");
const shopBase = src("Shop-t1");
const shopBonus = src("Shop-t5");

const transpose = (rows) => {
  const out = [];
  const cols = rows[0].length;
  for (let c = 0; c < cols; c++) {
    const r = [];
    for (let i = 0; i < rows.length; i++) r.push(rows[i][c] ?? "");
    out.push(r);
  }
  return out;
};

write(
  "01-波次与节奏.md",
  `# 波次与节奏

一局是 **20 波**。每波结束的流程固定：材料回收 → 拾取所有消耗品与箱子 → 开箱（拿道具或回收）→ 选升级 → 逛商店 → 开下一波。

## 波次时长

第 1 波 20 秒，之后每波 +5 秒，到第 9 波封顶 60 秒；第 20 波（头目波）单独给 90 秒。

| 波次 | 时长 |
| --- | --- |
${transpose(waves)
  .slice(1)
  .map(([w, d]) => `| ${w} | ${d} |`)
  .join("\n")}

${cover(["Waves-t0"])}

## 精英波与兽潮波

- 危险 0–1：不出现。
- 危险 2–3：**1 轮**，落在第 11 或 12 波。
- 危险 4–5：**3 轮**，落在第 11–18 波之间（一轮必在 11/12，第二轮在 14/15，第三轮在 17/18）。

## 无尽波

打完第 20 波后可继续。头目波仍按 90 秒算，但杀掉头目不立即结束波次；此后难度按「Endless Factor」逐波放大（见 \`06-危险等级与无尽.md\`）。
`,
);

write(
  "03-经验与升级.md",
  `# 经验与升级

升级是唯一的「免费成长」通道：每次升级 **+1 最大生命**，并在波末多给一个升级选项（从候选里挑一个属性加成）。

## 经验曲线

第 n 次升级所需经验 = **(n+3)²**。也就是 0→1 要 16 点，1→2 要 25 点，2→3 要 36 点…… 这条二次曲线是「经验收益递减」的来源：+20% 经验获取并不会让你多升 20% 级。

| 等级 | 本级所需 | 累计所需 |
| --- | --- | --- |
${transpose(xp)
  .slice(1)
  .map(([lv, need, tot]) => `| ${lv} | ${need} | ${tot} |`)
  .join("\n")}

${cover(["Experience-t0"])}

## 经验来源

- 主要来源是敌人掉的材料（材料同时算经验与金币，二者等量）。
- 收获（Harvesting）在波末按属性值给材料 + 经验，且每次生效后自身 +5%（向上取整）。
- 少数角色有独立经验源（例如 Pacifist 对每个活着的敌人在波末给 0.65 XP）。
- \`% XP Gain\` 乘在所有经验来源上。
`,
);

write(
  "04-材料与经济.md",
  `# 材料与经济

材料（Materials）是唯一货币，同时也是经验。**没有独立的金币系统**——捡到的材料一份钱两份用（钱 + 经验）。这决定了整个经济设计：击杀越多，成长越快，商店购买力也越强。

## 掉落率随波次衰减

前 4 波每个敌人 100% 掉材料，之后每波 -1.5%，到第 20 波降到 70%。这是官方用来对抗「后期清场收益爆炸」的刹车。

| 波次 | 掉落率 |
| --- | --- |
${transpose(matDrops)
  .slice(1)
  .map(([w, p]) => `| ${w} | ${p} |`)
  .join("\n")}

${cover(["Materials-t0"])}

## 收获（Harvesting）

波末结算，给 \`Harvesting\` 值的材料与经验；每次触发后 Harvesting 自身 +5%（向上取整）。所以收获是复利型属性——早买的收益远大于晚买。

## 其它来源

- Metal Detector：材料有概率翻倍。
- 兽潮波（Horde Wave）材料产出高于普通波（见下）。

## 兽潮波

${mdTable(src("Materials-t2"))}
`,
);

write(
  "05-商店与稀有度.md",
  `# 商店与稀有度

商店是**武器的唯一来源**（道具还能从箱子里掉，武器只能买）。每波结束开一次店。

## 重掷价格

首掷价格随波次上涨（1 → 23），每一次后续重掷再加一个随波次增长的固定值（1 → 8）。重掷是这个游戏里最贵的操作之一，也是「把钱花在属性还是刷新上」的核心取舍。

| 波次 | ${[...Array(20)].map((_, i) => i + 1).join(" | ")} |
| --- |${" --- |".repeat(20)}
${transpose(reroll)
  .slice(1)
  .map(([k, ...v]) => `| ${pretty(k)} | ${v.map(pretty).join(" | ")} |`)
  .join("\n")}

${cover(["Shop-t0"])}

## 稀有度出现率（Luck = 0）

每一档有「最早出现的波次」与「随波次增长的概率」，并各自封顶。这张表是「前期只能买 T1、后期才见 T4」的骨架。

| | ${[...Array(19)].map((_, i) => i + 1).join(" | ")} |
| --- |${" --- |".repeat(19)}
${transpose(rare0)
  .slice(1)
  .map(([k, ...v]) => `| ${pretty(k)} | ${v.map(pretty).join(" | ")} |`)
  .join("\n")}

## 稀有度出现率（Luck = 50）

| | ${[...Array(19)].map((_, i) => i + 1).join(" | ")} |
| --- |${" --- |".repeat(19)}
${transpose(rare50)
  .slice(1)
  .map(([k, ...v]) => `| ${pretty(k)} | ${v.map(pretty).join(" | ")} |`)
  .join("\n")}

## 稀有度出现率（Luck = 100）

${mdTable(src("Shop-t4")).slice(0, 800)}…

（完整表见 \`data/Shop-t4.csv\`：Luck 100 时 T4 从 0.6% 起步、峰值 5.9%。）

## 档位的基础概率规则

${mdTable(shopBase)}

## 每件货的加价

${mdTable(shopBonus)}

## 道具 / 武器 / tag 池

- 大部分道具带 tag，大部分角色也带 tag。商店或箱子出货时，有 **5%** 概率从「角色 tag 匹配的道具池」里抽，保证刷出来的是契合构筑的货。
- 两个同名同档武器可以合成高一档（T1+T1→T2），这是把手里的废件变成强件的唯一路径。
- 锁定（lock）可以跨波保留货位；回收（recycle）可以把多余武器/道具换钱。
`,
);

console.log("机制表文档完成");
