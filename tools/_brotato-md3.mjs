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

const table = (rows) => {
  const head = rows[0].map(pretty);
  const body = rows.slice(1).map((r) => r.map(pretty));
  const cols = head.length;
  const line = (c) => `| ${c.join(" | ")} |`;
  return [line(head), `|${" --- |".repeat(cols)}`, ...body.map(line)].join("\n");
};

const load = (name) => {
  const rows = parseCsv(fs.readFileSync(path.join(DATA, name + ".csv"), "utf8"));
  const dirty = rows.slice(1).filter((r) => r.join(" ").includes("not found"));
  const clean = rows.filter((r) => !r.join(" ").includes("not found"));
  return { rows, clean, dirty };
};

const write = (f, body) => {
  fs.writeFileSync(path.join(OUT, f), body.replace(/\n{3,}/g, "\n\n"), "utf8");
  console.log(f, body.length);
};

const cover = (csvs) =>
  "> 数据来源：Brotato Wiki（brotato.wiki.spellsandguns.com），采集于 2026-11-29。原始表：" +
  csvs.map((c) => "`data/" + c + ".csv`").join("、") +
  "。";

const dirtyNote = (d) =>
  d.length
    ? "\n> **数据缺口**：Wiki 上另有 " +
      d.length +
      " 条（" +
      d.map((r) => r[0]).join("、") +
      "）因为模板缺字段显示成「name not found」，取不到数值，已从主表剔除，原始行仍保留在 CSV 里。"
    : "";

// 07 角色
const C = load("characters");
write(
  "07-角色图鉴.md",
  [
    "# 角色图鉴（74 位）",
    "",
    "默认解锁 5 位（Well Rounded / Brawler / Crazy / Ranger / Mage），其余靠挑战解锁。每个角色 = **一套属性** + **一条规则**。规则几乎都是一进一出：给一个方向的强项，同时砍掉另一个方向（不能装备某类武器、某属性修饰效率减半、闪避上限改变…）。",
    "",
    "「Item Tags」是角色的道具偏好：商店或箱子出货时有 5% 概率从该标签的道具池抽，保证刷到契合构筑的货。",
    "",
    "> 读 Stats 一列时按正负号拆开：正号是收益，负号是代价。部分代价写成「modifications are reduced by X%」，意思是你**再获得**该属性时只有 X% 生效，不是直接扣属性。",
    "",
    cover(["characters"]),
    "",
    table(C.clean),
    "",
  ].join("\n"),
);

// 08 近战
const M = load("weapons-melee");
write(
  "08-武器图鉴-近战.md",
  [
    "# 近战武器图鉴（52 件）",
    "",
    "近战攻击会挥击／突刺，**命中路径上的所有敌人**（直线 AOE），这是近战相对远程的结构性优势。",
    "",
    "## 四档数值怎么读",
    "",
    "Damage / Attack Speed / DPS / Crit / Range / Knockback / Lifesteal / Base price 这些列，单元格里是**按 T1 → T4 顺序排列的 4 个 token，用空格分隔**；「-」表示该武器不出这一档。例如 `- 45(100%+75%) 70(...) 110(...)` 表示「T1 无、T2 是 45、T3 是 70、T4 是 110」——因为它最低档就是 T2。",
    "",
    "- 括号里的百分比 = 该武器的伤害有多少来自对应属性（「100% Melee Damage」就完全吃近战伤害）。",
    "- DPS 列不算暴击与特殊效果，是裸值。",
    "- 攻速列是**每次攻击的间隔秒数**，不是每秒次数。",
    "- 同档两把同名武器可合成高一档（T1+T1→T2），这是游戏里唯一的升档路径。",
    "",
    cover(["weapons-melee"]),
    dirtyNote(M.dirty),
    "",
    table(M.clean),
    "",
  ].join("\n"),
);

// 08 远程
const R = load("weapons-ranged");
write(
  "08-武器图鉴-远程.md",
  [
    "# 远程武器图鉴（38 件）",
    "",
    "远程武器发射弹丸，**默认只命中一个敌人**；想打多个必须靠 Bounce（弹射）与 Piercing（穿透）——这两个是道具提供的副属性，不是武器自带的。所以远程的强度一半在武器本身、一半在你凑到的穿透／弹射装备。",
    "",
    "四档口径与近战表完全一致（T1→T4 空格分隔，「-」为缺档）。",
    "",
    cover(["weapons-ranged"]),
    dirtyNote(R.dirty),
    "",
    table(R.clean),
    "",
  ].join("\n"),
);

// 08 职业
write(
  "08-武器职业与加成.md",
  [
    "# 武器职业（Class）与职业加成",
    "",
    "每把武器带一个职业标签。职业同时决定三件事：角色能不能装备、商店可能刷到什么、以及角色的职业专属加成是否生效。这是 Brotato 里最主要的「构筑约束」来源。",
    "",
    cover(["weapon-classes"]),
    "",
    table(load("weapon-classes").clean),
    "",
  ].join("\n"),
);

// 09 道具
const I = load("items");
write(
  "09-道具图鉴.md",
  [
    "# 道具图鉴（265 条，含 DLC）",
    "",
    "原版 208 件 + Abyssal Terrors 33 件。绝大多数道具是**一进一出**：加一个属性、减另一个属性。纯增益的道具极少，而且都很贵——这是整个游戏「不能无脑堆」的设计基础。",
    "",
    "- Rarity 是档位，决定最早从第几波开始可能刷到：T2 第 2 波、T3 第 4 波、T4 第 8 波。",
    "- Limit 是同一局最多能带几件（空 = 不限）。",
    "- Base Price 是基准价，实际售价随波次上浮（见 `05-商店与稀有度.md`）。",
    "",
    cover(["items"]),
    dirtyNote(I.dirty),
    "",
    table(I.clean),
    "",
  ].join("\n"),
);

// 02 属性
write(
  "02-属性系统.md",
  [
    "# 属性系统（16 条主属性）",
    "",
    "游戏里所有成长最终都落在这 16 条主属性上。每条都有一条「负数时怎么算」的规则——这正是「道具一进一出」能成立的原因：负属性不是无效，而是走另一套惩罚公式。",
    "",
    "## 三条要记住的公式",
    "",
    "**护甲**：每 1 点护甲让「杀死你所需的伤害」+6.66%，等价于减伤 `armor × 0.0666 / (1 + armor × 0.0666)`。也就是护甲的边际收益是**线性有效血量**，不是线性减伤——越往上越不划算，但永远不亏。负护甲时同一公式会翻成「受伤增加」。",
    "",
    "**闪避**：按概率完全免疫一次伤害，上限 60%（个别角色 70% / 90%）。和护甲是两条独立的生存线：护甲吃小伤害密集，闪避吃大伤害单发。",
    "",
    "**攻速**：收益递减，上限每秒 12 次攻击（近战武器的上限更低）。射程属性会**增加**近战武器的冷却——因为要挥得更远，这是近战吃射程的真实代价。",
    "",
    "## 主属性总表",
    "",
    cover(["stats"]),
    "",
    table(load("stats").clean),
    "",
  ].join("\n"),
);

// 02 副属性
write(
  "02-属性系统-副属性.md",
  [
    "# 副属性（22 条，只由道具/角色提供）",
    "",
    "这些不出现在升级选项里，只能靠特定道具或角色拿到，每条都指向一个明确流派：爆炸、穿透、货架、重掷、树、敌人数量…",
    "",
    cover(["stats-notes"]),
    "",
    table(load("stats-notes").clean),
    "",
  ].join("\n"),
);

console.log("done");
