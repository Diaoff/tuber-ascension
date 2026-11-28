/**
 * 图鉴数据模型（照《土豆兄弟》官方数据模板的字段口径）：
 * 每册一张表——法宝（品阶 / 器类 / 伤害 / 冷却 / 暴击 / 射程 / 占窍 / 价 / 特效）、
 * 道具（品阶 / 类别 / 价格 / 效果 / 来源）、妖物（气血 / 速度 / 伤害 / 行为 / 起始劫 / 弱点）、
 * 悟道（档位 / 权重 / 效果）、道体（灵窍 / 特性 / 规则 / 解锁）。
 *
 * 纯数据：不碰画布、不碰 localStorage。渲染层要什么就喂什么，测试脚本也能直接断言。
 */
import { CHARACTERS, ENEMIES, INSIGHTS, ITEMS, WEAPONS } from "../config";
import type { CodexKind, MetaState } from "./meta";
import {
  BEHAVIOR_NAME,
  CLASS_NAME,
  ELEMENT_NAME,
  INSIGHT_TIER_NAME,
  ITEM_CATEGORY_NAME,
  STAT_NAME,
  TIER_NAME,
  WEAPON_SPECIAL_NAME,
  fmtStat,
} from "./labels";

export interface CodexEntry {
  id: string;
  tab: CodexKind;
  name: string;
  /** 品阶色条（1–5）：妖物按气血倍率折算，悟道按三档折算 */
  tier: number;
  /** 卡片右上角的类别小字 */
  tag: string;
  /** 卡片上的那一行 */
  line: string;
  /** 详情面板的键值行 */
  rows: Array<[string, string]>;
  /** 说明 / 特效 */
  note: string;
  /** 没识得时告诉玩家怎么才会记上 */
  howto: string;
}

export interface CodexTabDef {
  kind: CodexKind;
  name: string;
  unit: string;
  howto: string;
}

export const CODEX_TABS: CodexTabDef[] = [
  { kind: "weapons", name: "法 宝", unit: "件", howto: "坊市购得或开局自带，才算识得" },
  { kind: "items", name: "道 具", unit: "件", howto: "在坊市买定一件，才算识得" },
  { kind: "enemies", name: "妖 物", unit: "种", howto: "在劫中与它交手，才算识得" },
  { kind: "insights", name: "悟 道", unit: "条", howto: "在悟道四选一里遇见，才算识得" },
  { kind: "chars", name: "道 体", unit: "尊", howto: "以此道体开一局，才算识得" },
];

export function tabDef(kind: CodexKind): CodexTabDef {
  return CODEX_TABS.find((t) => t.kind === kind) ?? CODEX_TABS[0]!;
}

const SPECIAL_TAG: Record<string, string> = {};

function weaponEntries(): CodexEntry[] {
  return WEAPONS.map((w) => {
    const cls = CLASS_NAME[w.class] ?? w.class;
    const rows: Array<[string, string]> = [
      ["品阶", `${TIER_NAME[w.tier] ?? ""} · T${w.tier}`],
      ["器类", cls],
      ["伤害", `${w.damage}`],
      ["冷却", `${w.cooldown}s`],
      ["射程", `${w.range}`],
      ["占窍", `${w.slots}`],
      ["价格", `${w.price}`],
    ];
    const sp = (w.special ?? {}) as Record<string, unknown>;
    const spName = WEAPON_SPECIAL_NAME[String(sp.type ?? "")] ?? SPECIAL_TAG[String(sp.type ?? "")];
    if (spName) rows.push(["特效", spName]);
    if (w.critBonus) rows.push(["暴击加成", `+${w.critBonus}`]);
    if (w.element) rows.push(["五行", ELEMENT_NAME[w.element] ?? w.element]);
    return {
      id: w.id,
      tab: "weapons",
      name: w.name,
      tier: w.tier,
      tag: cls,
      line: w.desc,
      rows,
      note: spName ? `${spName}：${w.desc}` : w.desc,
      howto: tabDef("weapons").howto,
    };
  });
}

function itemEntries(): CodexEntry[] {
  return ITEMS.map((it) => {
    const cat = ITEM_CATEGORY_NAME[it.category] ?? it.category;
    const rows: Array<[string, string]> = [
      ["品阶", `${TIER_NAME[it.tier] ?? ""} · T${it.tier}`],
      ["类别", cat],
      ["价格", `${it.price}`],
    ];
    for (const [k, v] of Object.entries(it.effect ?? {})) {
      rows.push([STAT_NAME[k] ?? k, fmtStat(k, Number(v))]);
    }
    if (it.consume) rows.push(["用法", "服下即效"]);
    else if (it.category === "material") rows.push(["用法", "买断 · 常驻"]);
    else rows.push(["用法", "买断 · 常驻"]);
    if (it.curse > 0) rows.push(["业障", `${it.curse} 条（气血上限 -${it.curse * 2}%）`]);
    const linked = it.linked as { of?: string; per?: number; key?: string; add?: number } | undefined;
    if (linked) {
      rows.push([
        "随局面",
        `每 ${linked.per} ${statLabelOf(linked.of)} +${linked.add} ${STAT_NAME[linked.key ?? ""] ?? ""}`,
      ]);
    }
    return {
      id: it.id,
      tab: "items",
      name: it.name,
      tier: it.tier,
      tag: cat,
      line: it.desc,
      rows,
      note: it.note ? `${it.desc}（${it.note}）` : it.desc,
      howto: tabDef("items").howto,
    };
  });
}

function statLabelOf(of?: string): string {
  if (!of) return "件";
  if (of === "weapons") return "件法宝";
  if (of === "slots") return "点灵窍";
  if (of === "level") return "级";
  return `${STAT_NAME[of] ?? of}`;
}

function enemyTier(hpMul: number, boss: boolean): number {
  if (boss) return 5;
  if (hpMul >= 8) return 4;
  if (hpMul >= 4) return 3;
  if (hpMul >= 2) return 2;
  return 1;
}

function enemyEntries(): CodexEntry[] {
  return ENEMIES.map((e) => {
    const boss = e.type === "boss";
    const beh = BEHAVIOR_NAME[e.behavior] ?? e.behavior;
    const rows: Array<[string, string]> = [
      ["气血倍率", `${e.hpMul}×`],
      ["速度", `${e.speedMul}×`],
      ["伤害", `${e.damage}`],
      ["体径", `${e.radius}`],
      ["行为", beh],
      ["初现", `第 ${e.minWave} 劫`],
    ];
    if (e.weakness?.length) {
      rows.push(["弱点", e.weakness.map((x) => ELEMENT_NAME[x] ?? x).join(" / ")]);
    }
    if (boss && e.moves?.length) rows.push(["招式", `${e.moves.length} 式`]);
    return {
      id: e.id,
      tab: "enemies",
      name: e.name,
      tier: enemyTier(e.hpMul, boss),
      tag: boss ? "劫主" : beh,
      line: e.desc ?? "",
      rows,
      note: e.desc ?? "",
      howto: tabDef("enemies").howto,
    };
  });
}

function insightEntries(): CodexEntry[] {
  return INSIGHTS.map((o) => {
    const rows: Array<[string, string]> = [
      ["档位", INSIGHT_TIER_NAME[o.tier] ?? `T${o.tier}`],
      ["权重", `${o.weight}`],
      ["效果", o.desc],
    ];
    return {
      id: o.id,
      tab: "insights",
      name: o.name,
      tier: Math.min(5, o.tier),
      tag: INSIGHT_TIER_NAME[o.tier] ?? "",
      line: o.desc,
      rows,
      note: o.desc,
      howto: tabDef("insights").howto,
    };
  });
}

function charEntries(): CodexEntry[] {
  return CHARACTERS.map((c) => {
    const rows: Array<[string, string]> = [
      ["名号", c.title ?? ""],
      ["灵窍", `${c.slots ?? 6}`],
    ];
    for (const [k, v] of Object.entries(c.stats ?? {})) {
      rows.push([STAT_NAME[k] ?? k, fmtStat(k, Number(v))]);
    }
    const start = WEAPONS.find((w) => w.id === c.startWeapon);
    rows.push(["初始法宝", start ? `${start.name}（${TIER_NAME[start.tier]}）` : "无"]);
    const unlock = String(c.unlock ?? "default");
    const dao = unlock.startsWith("daoguo:") ? Number(unlock.slice(7)) : 0;
    rows.push(["解锁", dao > 0 ? `道行 ${dao}` : "天授"]);
    return {
      id: c.id,
      tab: "chars",
      name: c.name,
      tier: dao >= 150 ? 3 : dao > 0 ? 2 : 1,
      tag: dao > 0 ? `道行 ${dao}` : "天授",
      line: c.playstyle ?? c.desc ?? "",
      rows,
      note: c.desc ?? "",
      howto: tabDef("chars").howto,
    };
  });
}

let cache: Record<CodexKind, CodexEntry[]> | null = null;

/** 五册全量条目（按品阶降序、同阶按名字） */
export function codexEntries(kind: CodexKind): CodexEntry[] {
  if (!cache) {
    cache = {
      weapons: weaponEntries(),
      items: itemEntries(),
      enemies: enemyEntries(),
      insights: insightEntries(),
      chars: charEntries(),
    };
  }
  const list = cache[kind];
  return list.slice().sort((a, b) => b.tier - a.tier || a.name.localeCompare(b.name, "zh"));
}

export function codexTotal(): number {
  return (["weapons", "items", "enemies", "insights", "chars"] as CodexKind[]).reduce(
    (n, k) => n + codexEntries(k).length,
    0,
  );
}

export function seenCount(kind: CodexKind, m: MetaState): number {
  const ids = new Set(m.seen?.[kind] ?? []);
  return codexEntries(kind).filter((e) => ids.has(e.id)).length;
}

export function isSeen(m: MetaState, kind: CodexKind, id: string): boolean {
  return (m.seen?.[kind] ?? []).includes(id);
}

/** 筛选：品阶（0 = 全部）+ 见闻（all / seen / unseen） */
export function filterEntries(
  kind: CodexKind,
  m: MetaState,
  tier = 0,
  mode: "all" | "seen" | "unseen" = "all",
): CodexEntry[] {
  const ids = new Set(m.seen?.[kind] ?? []);
  return codexEntries(kind).filter((e) => {
    if (tier > 0 && e.tier !== tier) return false;
    const seen = ids.has(e.id);
    if (mode === "seen") return seen;
    if (mode === "unseen") return !seen;
    return true;
  });
}

export const CODEX_PER_PAGE = 15;

export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / CODEX_PER_PAGE));
}

export function pageSlice<T>(list: T[], page: number): T[] {
  const p = Math.max(0, Math.min(pageCount(list.length) - 1, page));
  return list.slice(p * CODEX_PER_PAGE, p * CODEX_PER_PAGE + CODEX_PER_PAGE);
}

/** 某一册最高品阶（筛选按钮的死格要灰掉） */
export function maxTier(kind: CodexKind): number {
  return codexEntries(kind).reduce((n, e) => Math.max(n, e.tier), 1);
}
