#!/usr/bin/env python3
"""
灵薯问道 · 数据表校验器
用法：python3 tools/validate_data.py
无第三方依赖，只读 src/data/*.json。
"""

import json
import sys
from pathlib import Path
from collections import Counter

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "src" / "data"

RED = "\033[91m"
YEL = "\033[93m"
GRN = "\033[92m"
DIM = "\033[2m"
END = "\033[0m"

errors = []
warns = []


def load(name):
    with open(DATA / f"{name}.json", encoding="utf-8") as f:
        return json.load(f)


balance = load("balance")
weapons = load("weapons")["weapons"]
items = load("items")["items"]
chars = load("characters")["characters"]
enemies = load("enemies")["enemies"]
waves = load("waves")["waves"]
insights = load("insights")["insights"]
realms = load("realms")["realms"]


def err(msg):
    errors.append(msg)


def warn(msg):
    warns.append(msg)


def check_unique(rows, label):
    dup = [k for k, v in Counter(r["id"] for r in rows).items() if v > 1]
    if dup:
        err(f"{label} 存在重复 id：{dup}")


check_unique(weapons, "stream 法宝")
check_unique(items, "商品")
check_unique(chars, "道体")
check_unique(enemies, "敌人")


# ---------- 通用字段校验 ----------
for w in weapons:
    for field in ("damage", "cooldown", "range", "price"):
        if w[field] <= 0:
            err(f"法宝[{w['name']}] 字段 {field} 非正数：{w[field]}")
    if w["tier"] not in (1, 2, 3, 4, 5):
        err(f"法宝[{w['name']}] tier 越界：{w['tier']}")
    lo, hi = balance["economy"]["priceByTier"][str(w["tier"])]
    if not (lo <= w["price"] <= hi):
        warn(f"法宝[{w['name']}] 价格 {w['price']} 不在 tier{w['tier']} 区间 {lo}-{hi}")
    if w["slots"] not in (1, 2, 3):
        err(f"法宝[{w['name']}] slots 非法：{w['slots']}")

for it in items:
    if it["tier"] not in (1, 2, 3, 4, 5):
        err(f"商品[{it['name']}] tier 越界")
    lo, hi = balance["economy"]["priceByTier"][str(it["tier"])]
    # 大额灵石出口白名单：刻意贵出档位的商品（M26 渡劫护符），价格就是设计的一部分
    PRICE_EXCEPTIONS = {"dujie_amulet"}
    if not (lo <= it["price"] <= hi) and it["id"] not in PRICE_EXCEPTIONS:
        warn(f"商品[{it['name']}] 价格 {it['price']} 不在 tier{it['tier']} 区间 {lo}-{hi}")
    if it["category"] not in ("pill", "material", "daoMark", "accessory"):
        err(f"商品[{it['name']}] category 非法")
    if it["category"] == "pill" and not it.get("consume"):
        err(f"丹药[{it['name']}] 未标记 consume")


# ---------- 引用完整性 ----------
wid = {w["id"] for w in weapons}
eid = {e["id"] for e in enemies}
iid = {i["id"] for i in items}

for c in chars:
    if c["startWeapon"] and c["startWeapon"] not in wid:
        err(f"道体[{c['name']}] 初始法宝不存在：{c['startWeapon']}")
    if c["slots"] > balance["player"]["slots"]:
        warn(f"道体[{c['name']}] 灵窍 {c['slots']} 高于基线 {balance['player']['slots']}")

# ---------- 境界 ----------
check_unique(realms, "境界")
effect_keys = set()
for row in list(insights) + list(items):
    for k in row.get("effect") or []:
        effect_keys.add(k)
if realms and realms[0]["fromWave"] != 1:
    err(f"境界首层 inWave 应为 1，实际 {realms[0]['fromWave']}")
prev = 0
for r in realms:
    if r["fromWave"] <= prev:
        err(f"境界[{r['name']}] fromWave {r['fromWave']} 未递增（应大于 {prev}）")
    prev = r["fromWave"]
    for k, v in (r.get("effect") or {}).items():
        if k not in effect_keys:
            err(f"境界[{r['name']}] 增益键 {k} 从未在悟道/商品里出现过，疑似拼错或死属性")
        if not isinstance(v, (int, float)):
            err(f"境界[{r['name']}] 增益 {k} 不是数字")
if realms and realms[-1]["fromWave"] > len(waves):
    warn(f"最高境界 {realms[-1]['name']} 起始劫 {realms[-1]['fromWave']} 超出波表长度 {len(waves)}，一局摸不到")

for w in waves:
    for k in w["pool"]:
        if k not in eid:
            err(f"波{w['wave']} 引用了不存在的敌人：{k}")
    if w.get("boss") and w["boss"] not in eid:
        err(f"波{w['wave']} 的 BOSS 不存在：{w['boss']}")
    if sum(w["pool"].values()) <= 0:
        err(f"波{w['wave']} 刷怪池权重为 0")


# ---------- 劫主招式校验（moves / stages / armor / rage） ----------
def parse_slot(slot):
    """把 "k/n" 解成 (k, n)；格式非法返回 None。"""
    try:
        k, n = (int(x) for x in str(slot).split("/"))
        return k, n
    except (ValueError, TypeError):
        return None


PATTERNS = {
    "barrage",
    "summon",
    "pillar",
    "hazard",
    "burrow",
    "drain",
    "rain",
    "stormRing",
    "homing",
}
TONES = {"ghost", "poison", "blood", "thunder"}
ZONE_KINDS = {"poison", "blood", "spike", "storm"}

for e in enemies:
    if e.get("type") != "boss" and not e.get("moves"):
        continue
    if e.get("type") == "boss" and not e.get("moves"):
        err(f"劫主[{e['name']}] 没有 moves，运行时只会空转冷却")

    marks_from_stages = {st.get("mark") for st in (e.get("stages") or [])}
    has_fallback = False
    for i, m in enumerate(e.get("moves") or []):
        tag = f"劫主[{e['name']}] 第 {i + 1} 招"
        if m.get("pattern") not in PATTERNS:
            err(f"{tag} pattern 非法：{m.get('pattern')}")
        if m.get("tone") and m["tone"] not in TONES:
            err(f"{tag} tone 非法：{m['tone']}")
        if m.get("kind") and m["kind"] not in ZONE_KINDS:
            err(f"{tag} kind 非法：{m['kind']}")
        slot = m.get("slot")
        if slot:
            kv = parse_slot(slot)
            if kv is None:
                err(f"{tag} slot 格式应为 k/n：{slot}")
            else:
                k, n = kv
                if n <= 0 or k < 0 or k >= n:
                    err(f"{tag} slot 越界：{slot}")
        else:
            if not m.get("rageOnly") and not m.get("pctAbove") and not m.get("pctBelow") and not m.get("marks"):
                has_fallback = True
        for f in ("pctAbove", "pctBelow"):
            if f in m and not (0 < m[f] <= 1):
                err(f"{tag} {f} 越界（应在 0-1）：{m[f]}")
        for f in ("cd", "cdRaged"):
            if f in m and m[f] <= 0:
                err(f"{tag} {f} 非正数：{m[f]}")
        if m.get("countRaged") and not m.get("count"):
            err(f"{tag} 有 countRaged 但没有 count 作基准")
        for mk in m.get("marks") or []:
            if mk not in marks_from_stages:
                err(f"{tag} 依赖 mark「{mk}」，但该劫主的 stages 里没有它，招式永不解锁")
    # slot 分母被完整覆盖（某 n 的 k=0..n-1 都有招）也算有兜底
    by_n = {}
    for m in e.get("moves") or []:
        slot = m.get("slot")
        if slot:
            kv = parse_slot(slot)
            if kv:
                k, n = kv
                by_n.setdefault(n, set()).add(k)
    slot_covered = any(len(ks) == n for n, ks in by_n.items())
    if not has_fallback and not slot_covered and e.get("type") == "boss":
        warn(f"劫主[{e['name']}] 每一招都带条件，某些 castCount 会没有招可放（空转 1.2s）")

    for st in e.get("stages") or []:
        tag = f"劫主[{e['name']}] 阶段 {st.get('mark')}"
        if not (0 < st.get("pct", 0) <= 1):
            err(f"{tag} pct 越界：{st.get('pct')}")
        frag = st.get("frag")
        if frag:
            if frag.get("id") not in eid:
                err(f"{tag} 召唤了不存在的敌人：{frag.get('id')}")
            if frag.get("count", 0) <= 0:
                err(f"{tag} frag.count 非正数")
            if not (0 < frag.get("hpRatio", 0) <= 1):
                err(f"{tag} frag.hpRatio 越界：{frag.get('hpRatio')}")

    ar = e.get("armor")
    if ar:
        m = ar.get("dmgTakenMul", 1)
        if not (0 < m < 1):
            warn(f"劫主[{e['name']}] 骨甲减伤倍率 {m} 不在 (0,1)，等于没减伤")
    rg = e.get("rage")
    if rg and not (0 < rg.get("pctBelow", 0.35) <= 1):
        err(f"劫主[{e['name']}] rage.pctBelow 越界：{rg.get('pctBelow')}")
    dc = e.get("drain")
    if dc:
        for f in ("radius", "time", "gap"):
            if f in dc and dc[f] <= 0:
                err(f"劫主[{e['name']}] drain.{f} 非正数：{dc[f]}")
        if not (0 < dc.get("dmgMul", 0.5) <= 1):
            err(f"劫主[{e['name']}] drain.dmgMul 越界：{dc.get('dmgMul')}")


# ---------- 有效 DPS 估算 ----------
def effective_dps(w):
    """把 special 折算成"等效每秒伤害"，仅用于横向比较，非运行时真值。"""
    base = w["damage"] / w["cooldown"]
    s = w.get("special") or {}
    t = s.get("type")
    if t == "multiHit":
        return w["damage"] * s["count"] * s.get("falloff", 1) / w["cooldown"]
    if t == "rain":
        return w["damage"] * s["count"] / w["cooldown"]
    if t == "screenBarrage":
        hits = s["count"] * max(1, int(s["duration"] / s["interval"]))
        return w["damage"] * hits / w["cooldown"]
    if t == "burstArray":
        return w["damage"] * (1 + s["ticks"] * s["damageRatio"]) / w["cooldown"]
    if t == "chain":
        return w["damage"] * (1 + s.get("falloff", 0.7)) / w["cooldown"]
    if t == "turret":
        return w["damage"] / s.get("interval", 0.6) * s.get("mirrors", 1)
    if t == "summon":
        return None  # 召唤物由阵道实时计算
    if t == "chargeShot":
        return w["damage"] / (w["cooldown"] + s.get("chargeTime", 0))
    return base


print(f"\n{'=' * 62}\n 法宝有效伤害（仅横向比较，运行时以引擎计算为准）\n{'=' * 62}")
rows = []
for w in weapons:
    dps = effective_dps(w)
    rows.append((w, dps))
rows.sort(key=lambda r: (r[1] is not None, -(r[1] or 0)))
for w, dps in rows:
    d = "召唤物" if dps is None else f"{dps:5.1f}"
    print(f"  {w['name']:<8} t{w['tier']} 窍{w['slots']}  {d}")

print(f"\n{'=' * 62}\n 波次压力：血池 / 时长 = 理论需求 DPS\n{'=' * 62}")
hpG = balance["enemy"]["hpGrowthPerWave"]
hpBase = balance["enemy"]["hpBase"]
target = {1: 15, 5: 60, 10: 160, 15: 260, 20: 420}


def target_dps(w):
    keys = sorted(target)
    if w in target:
        return target[w]
    lo = max(k for k in keys if k < w)
    hi = min(k for k in keys if k > w)
    return target[lo] + (target[hi] - target[lo]) * (w - lo) / (hi - lo)


for wv in waves:
    pool = wv["pool"]
    total_w = sum(pool.values())
    avgMul = sum(pool[k] * next(e["hpMul"] for e in enemies if e["id"] == k) for k in pool) / total_w
    hp_pool = wv["spawnBudget"] * hpBase * avgMul * (1 + hpG) ** (wv["wave"] - 1)
    need = hp_pool / wv["duration"]
    tgt = target_dps(wv["wave"])
    # 通过条件是计时结束而非清场，按 70% 击杀率折算实际压力
    eff = need * 0.70
    flag = ""
    if eff > tgt * 1.4:
        flag = f"{YEL} 偏紧{END}"
    elif eff < tgt * 0.6:
        flag = f"{DIM} 偏松{END}"
    line = f"  波{wv['wave']:>2}  {wv['duration']:>3}s  血池{hp_pool:>8.0f}  需求{need:>6.1f}  目标{tgt:>6.0f}{flag}"
    if wv.get("boss"):
        line += "  [劫主]"
    print(line)

# ---------- 灵窍 ----------
print(f"\n{'=' * 62}\n 灵窍占用分布\n{'=' * 62}")
for n in (1, 2, 3):
    names = [w["name"] for w in weapons if w["slots"] == n]
    print(f"  占{n}窍 {len(names):>2} 件：{'、'.join(names)}")

print(f"\n{'=' * 62}")
if errors:
    print(f"{RED}✗ {len(errors)} 个错误{END}")
    for e in errors:
        print(f"   - {e}")
else:
    print(f"{GRN}✓ 结构与引用校验通过{END}")

if warns:
    print(f"\n{YEL}! {len(warns)} 个提示{END}")
    for w in warns:
        print(f"   - {w}")

sys.exit(1 if errors else 0)
