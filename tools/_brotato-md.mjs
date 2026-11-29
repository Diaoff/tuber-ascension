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

const mdTable = (rows, maxCols) => {
  const head = rows[0].map(pretty);
  const body = rows.slice(1).map((r) => r.map(pretty));
  const cols = maxCols ? maxCols : head.length;
  const line = (cells) => `| ${cells.map((c, i) => (i === 0 ? c : c.replace(/\n/g, "<br>"))).join(" | ")} |`;
  const out = [line(head.slice(0, cols)), `|${" --- |".repeat(cols)}`];
  for (const b of body) out.push(line(b.slice(0, cols)));
  return out.join("\n");
};

const job = (csvName, mdName, title, intro, note, maxCols) => {
  const txt = fs.readFileSync(path.join(DATA, csvName), "utf8");
  const rows = parseCsv(txt);
  const md = `# ${title}\n\n${intro}\n\n> 数据来源：Brotato Wiki（brotato.wiki.spellsandguns.com），采集于 2026-11-29。原始表在 \`data/${csvName}\`。\n>\n> ${note}\n\n${mdTable(rows, maxCols)}\n`;
  fs.writeFileSync(path.join(OUT, mdName), md, "utf8");
  console.log(`${mdName}  ${rows.length - 1} 行`);
};

// 武器：数值列含 T1–T4 四档，压在一格里，按斜杠顺序读
job(
  "weapons-melee.csv",
  "08-武器图鉴-近战.md",
  "近战武器图鉴（52 件）",
  "近战攻击会挥击／突刺，命中路径上的所有敌人；同一件武器的两个同档副本可合并成高一档。伤害、攻速、DPS、暴击四列依次是 **T1 / T2 / T3 / T4** 四档数值（个别武器只出部分档位，缺档显示为空或 `-`）。括号里的百分比表示该武器从这个属性拿到多少加成（`100% Melee Damage` = 完全吃近战伤害）。",
  "「Class」是武器职业标签，决定哪些角色能装备、以及职业专属加成；「Price」是该武器 T1 的基础价，在商店里会随波次与通胀上浮。",
);

job(
  "weapons-ranged.csv",
  "08-武器图鉴-远程.md",
  "远程武器图鉴（38 件）",
  "远程武器发射弹丸，默认只命中一个敌人，可以靠 Bounce（弹射）与 Piercing（穿透）打多个。射程普遍高于近战，但单发伤害通常更低。四档列的口径与近战表一致。",
  "「Static」列指该武器在波的固定位置生成同类武器（炮台类），其数值由 Engineering 驱动而不是玩家属性。",
);

job(
  "weapon-classes.csv",
  "08-武器职业与加成.md",
  "武器职业（Class）与职业加成",
  "每把武器带一个职业标签；部分角色对特定职业有专属加成（如 Brawler 对 Unarmed 武器 +50% 攻速）。这张表列出每个职业包含哪些武器、以及游戏内公开的加成来源。",
  "职业是「构筑约束」的主要来源：它同时决定商店里可能刷到什么，以及角色专属加成是否生效。",
);

job(
  "characters.csv",
  "07-角色图鉴.md",
  "角色图鉴（74 位）",
  "默认解锁 5 位，其余靠进度解锁。每个角色有自己的属性、起始武器、以及一条「规则」——多数规则都是**一进一出**：给一个强项，同时砍一个方向（不能装备某类武器、某属性修饰效率减半、闪避上限变化等）。「Item Tags」是角色的道具偏好标签，商店抽到该标签道具的概率 +5%。",
  "Stats 一列把全部收益/代价压成一段文字，读的时候按「+ 是收益、- 是代价」拆开看。",
);

job(
  "items.csv",
  "09-道具图鉴.md",
  "道具图鉴（265 条，含 DLC）",
  "原版 208 件 + Abyssal Terrors DLC 33 件。绝大多数道具是**一进一出**：加一个属性、减另一个属性，纯增益的道具极少且都很贵。「Limit」是同一局里最多能带几件（空 = 不限）。「Base Price」是 T1 基准价，实际售价随波次上浮。",
  "「Rarity」= Tier，决定它从第几波开始可能出现在商店（T2 第 2 波、T3 第 4 波、T4 第 8 波）。",
);

job(
  "stats.csv",
  "02-属性系统.md",
  "主属性（16 条）",
  "游戏里一切成长都落在这 16 条主属性上。注意每个属性都有一条「负数时怎么算」的规则——这正是「道具一进一出」能成立的原因：负属性不是无效，而是按另一套公式惩罚你。",
  "重点数值：护甲每 1 点让「杀死你所需伤害」+6.66%（等价于减伤 `armor*0.0666/(1+armor*0.0666)`）；闪避上限 60%；攻速上限每秒 12 次；近战武器的射程属性会**增加**冷却（因为要挥得更远）。",
  "Negative stat effect",
);

job(
  "stats-notes.csv",
  "02-属性系统-副属性.md",
  "副属性（22 条，只由道具/角色提供）",
  "这些属性不出现在升级选项里，只能通过特定道具或角色获得，通常带明确的功能指向（爆炸、穿透、货架、重掷、树、敌人数量等）。",
  "副属性是「构筑流派」的分界线：想走爆炸流就得先凑到 Explosion Damage/Size，想走工程流就得有 Structure Attack Speed。",
);

job(
  "enemies-0.csv",
  "10-敌人图鉴-普通.md",
  "普通敌人（22 种，Crash Zone）",
  "最基础的一张敌人表。`Health` 与 `+hp/wave`、`Damage` 与 `+dmg/wave` 是**线性成长**：第 n 波的数值 ≈ 基础 + 每波增量 ×(n-1)。`Speed` 可以是固定值也可以是区间（部分敌人出生速度随机）。`First Wave Appearing` 决定它从第几波开始进池。",
  "三类掉率要分开看：Materials（材料，也等于经验）、Consumable（回血果子）、Loot Crate（箱子/道具）。这三个数是波次压力的真正来源——不是血量。",
);

job(
  "enemies-2.csv",
  "10-敌人图鉴-精英.md",
  "精英敌人",
  "精英在危险 2 以上出现，必定掉一个 Legendary Crate（内含随机 T4 道具，且拾取时回 100 血）。危险 2/3 只出现 1 轮（第 11 或 12 波），危险 4/5 出现 3 轮（第 11–18 波）。",
  "精英在 12 波及以前出生时只有 75% 血量——这是防止早期精英直接堵死路线。",
);

const E = fs.readFileSync(path.join(DATA, "enemies-5.csv"), "utf8").split("\n")[0];
console.log("enemies-5 表头：", E);

job(
  "enemies-5.csv",
  "10-敌人图鉴-头目.md",
  "头目（第 20 波）",
  "第 20 波固定 90 秒，头目在这个波次出现。危险 5 会同时刷两只头目，但每只血量 -25%（总血量仍是 1.5 倍）。",
  "头目的招式与阶段写在 Wiki 的 Enemies 页正文里，本表只保留数值列。",
);

job(
  "dangers.csv",
  "06-危险等级.md",
  "危险等级（D0–D5 与 Nightmare）",
  "每一档都**继承**前面所有档位的改动，倍率是**乘法叠加**（D5 的敌人是 +40% 而不是 12%+26%+40%）。难度倍率还会与游戏内的 Accessibility Slider（25%–200%）相乘。",
  "关键结构：D2 开始出现精英/兽潮，D4 出现 3 轮，D5 双头目；Nightmare 再叠 60% 伤害/血量、+10% 速度，并引入环境弹幕与遮挡视野的雾。",
);

console.log("done");
