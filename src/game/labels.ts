/** 图鉴要用的中文标签：品阶、器类、道具类别、属性名、敌人行为、五行、法宝特效 */
export const TIER_NAME: Record<number, string> = {
  1: "凡品",
  2: "灵品",
  3: "宝品",
  4: "仙品",
  5: "道品",
};

export const TIER_COLOR: Record<number, string> = {
  1: "#cfc8b6",
  2: "#7cc47f",
  3: "#6fb3e0",
  4: "#b58ce0",
  5: "#e2c069",
};

export const CLASS_NAME: Record<string, string> = {
  sword: "剑",
  blade: "钝器",
  talisman: "符箓",
  sound: "乐器",
  array: "阵旗",
  ranged: "弓弩",
  special: "奇门",
};

export const ITEM_CATEGORY_NAME: Record<string, string> = {
  pill: "丹药",
  material: "灵材",
  daoMark: "道纹",
  accessory: "配饰",
};

export const STAT_NAME: Record<string, string> = {
  maxHp: "气血",
  regen: "回春",
  lifesteal: "噬灵",
  damage: "术威",
  damagePct: "术威%",
  melee: "近战",
  ranged: "远程",
  elemental: "五行",
  engineering: "器道",
  armor: "罡气",
  dodge: "遁光",
  speed: "移速",
  speedPct: "移速%",
  attackSpeed: "疾手",
  crit: "破妄",
  luck: "气运",
  pickup: "采灵",
  range: "器长",
  rangePct: "器长%",
  slots: "灵窍",
  harvesting: "采灵",
  materialDropPct: "灵石%",
  materialPct: "灵石%",
  shopSlots: "货位",
  slowOnHitPct: "寒滞%",
  thunderOnHit: "雷击",
  thunderDamagePct: "雷伤%",
  revive: "还魂",
  damageToShieldPct: "护体%",
  shieldDuration: "护体时长",
  everyNthHit: "连击",
  healOnKillPct: "击杀回春%",
  knockbackBonusPct: "击退%",
  knockedDamageBonusPct: "追伤%",
  afterimageOnDodge: "遁影",
  tauntDuration: "引仇",
  autoTurretPerWave: "灵阵",
  turretPowerPct: "阵威%",
  shopGuaranteeTier: "保底品阶",
};

export const BEHAVIOR_NAME: Record<string, string> = {
  chaser: "追击",
  ranged: "远程",
  dasher: "俯冲",
  summoner: "召唤",
  exploder: "自爆",
  splitter: "分裂",
  float: "漂移",
  boss: "劫主",
};

export const ELEMENT_NAME: Record<string, string> = {
  wood: "木",
  fire: "火",
  water: "水",
  metal: "金",
  earth: "土",
  spirit: "灵",
  thunder: "雷",
  "" : "无",
};

export const INSIGHT_TIER_NAME: Record<number, string> = {
  1: "常悟",
  2: "妙悟",
  3: "顿悟",
};

export const WEAPON_SPECIAL_NAME: Record<string, string> = {
  bonusVsTag: "克类增伤",
  explode: "爆裂",
  ring: "环击",
  pierce: "贯穿",
  pierceOnCrit: "暴击贯穿",
  multiHit: "多段",
  burstArray: "连环阵",
  cleave: "横扫",
  sweep: "扇扫",
  turret: "落阵",
  screenBarrage: "弹幕",
  knockback: "击退",
  rampingAttackSpeed: "越战越勇",
  healOnHit: "命中回春",
  chain: "连锁雷",
  rain: "剑雨",
  stun: "定身",
  root: "缠根",
  homing: "追踪",
  chargeShot: "光束",
  reflect: "反照",
  suction: "吸摄",
  summon: "召唤",
};

/** 属性值带符号的展示：整数直接写，带 % 的键加个百分号 */
export function fmtStat(key: string, value: number): string {
  const sign = value > 0 ? "+" : "";
  const pct = key.endsWith("Pct") || key === "attackSpeed" || key === "crit" || key === "dodge"
    ? "%"
    : "";
  return `${sign}${value}${pct}`;
}
