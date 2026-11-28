// 道具系统 + 事件总线回归：永久道具、链接属性、special 回调、续命、噬灵冷却、商店出货
import { chromium } from "playwright";

const BASE = process.env.URL ?? "http://localhost:5174/";
const items = await (await fetch(new URL("src/data/items.json", BASE))).json();
const enemies = await (await fetch(new URL("src/data/enemies.json", BASE))).json();

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(BASE);
await page.waitForFunction(() => window.__world, null, { timeout: 15000 });

const defs = items.items;
const enemyId = enemies.enemies[0].id;

const run = await page.evaluate(
  ({ defs, enemyId }) => {
    const w = window.__world;
    w.startRun("tulingzi");
    w.update = () => {};
    w.phase = "shop";
    w.material = 999;
    const byId = (id) => defs.find((d) => d.id === id);

    // 1) 配饰：护心镜（护甲 +5，每 2 灵窍再 +1）
    const baseArmor = w.stats.armor;
    w.applyItem(byId("huxin_mirror"));
    const mirror = {
      armor: w.stats.armor - baseArmor,
      held: w.heldItems.length,
      linked: w.linkedRules.length,
      slots: w.stats.slots,
    };

    // 2) 链接随灵窍上限走：开 4 个窍，护甲应再涨 2
    const def = byId("xuantie");
    w.applyEffect({ slots: 4 });
    const mirrorAfterSlots = { armor: w.stats.armor - baseArmor, slots: w.stats.slots };

    // 3) 灵材：玄铁（护甲 +2，每 2 件法宝再 +1）——先凑到 2 件法宝
    w.weapons.push(w.makeWeapon({ ...w.weapons[0].def, slots: 1 }, 0.3));
    const beforeXuan = w.stats.armor;
    w.applyItem(def);
    const xuan = { armor: w.stats.armor - beforeXuan, weapons: w.weapons.length };

    // 4) 道纹开关：贪纹把 materialDropPct 记进 itemFlags（不进属性），并自带一条业障
    const debtBefore = w.debts.length;
    const hpPctBefore = w.stats.maxHpPct ?? 0;
    w.applyItem(byId("greed_mark"));
    const curse = {
      debt: w.debts.length - debtBefore,
      hpPct: (w.stats.maxHpPct ?? 0) - hpPctBefore,
    };
    const greed = {
      flag: w.itemFlags.materialDropPct,
      damagePct: w.stats.damagePct,
      held: w.heldItems.length,
      killSubs: w.bus.count("kill"),
      hitSubs: w.bus.count("hit"),
      curse,
    };

    // 5) 噬纹：击杀回 3% 气血上限
    w.applyItem(byId("devour_mark"));
    const killSubs = w.bus.count("kill");
    w.player.hp = 10;
    const hpBeforeKill = w.player.hp;
    w.bus.emit("kill", { enemy: null });
    const heal = {
      before: hpBeforeKill,
      after: w.player.hp,
      gain: w.player.hp - hpBeforeKill,
      killSubs,
    };

    // 6) 雷纹：每 4 次命中落一道雷（六成伤害）
    w.applyItem(byId("thunder_mark"));
    w.enemies = [];
    w.spawnAt(enemyId, w.player.x + 60, w.player.y);
    w.spawnAt(enemyId, w.player.x + 120, w.player.y);
    const e1 = w.enemies[0];
    const e2 = w.enemies[1];
    const hp2 = e2.hp;
    w.hitCount = 0;
    for (let i = 0; i < 4; i++) w.bus.emit("hit", { enemy: e1, dmg: 10 });
    const thunder = { hits: w.hitCount, e2Lost: hp2 - e2.hp };

    // 7) 噬灵冷却：0.1 秒内第二次命中不回血（先清掉噬纹的击杀回血，免得混淆）
    w.bus.clear();
    w.enemies = [];
    w.spawnAt(enemyId, w.player.x + 60, w.player.y);
    const e1b = w.enemies[0];
    e1b.hp = 9999;
    e1b.maxHp = 9999;
    w.stats.lifesteal = 10;
    w.player.hp = 50;
    w.player.maxHp = 100;
    w.lsCd = 0;
    const hp0 = w.player.hp;
    w.applyHit(e1b, 20, false);
    const hp1 = w.player.hp;
    w.applyHit(e1b, 20, false);
    const hp2nd = w.player.hp;
    const ls = { first: hp1 - hp0, second: hp2nd - hp1, cd: w.lsCd };

    // 8) 续命丹：留一口气
    w.bonuses.revive = 1;
    w.player.hp = 1;
    w.player.maxHp = 100;
    w.damagePlayer(200);
    const revive = {
      hp: w.player.hp,
      maxHp: w.player.maxHp,
      left: w.bonuses.revive,
      phase: w.phase,
    };

    // 9) 商店出货：中后期能刷出道纹与配饰
    w.wave = 8;
    const kinds = {};
    for (let i = 0; i < 120; i++) {
      w.enterShop();
      for (const g of w.shop.slots) {
        if (!g) continue;
        kinds[g.kind] = (kinds[g.kind] ?? 0) + 1;
      }
    }

    // 9b) 心魔镜：坊市必出一件四品以上的货
    w.wave = 9;
    w.material = 999999;
    w.applyItem(byId("demon_mirror_item"));
    let lvl4 = 0;
    for (let i = 0; i < 30; i++) {
      w.enterShop();
      const maxTier = Math.max(0, ...w.shop.slots.filter(Boolean).map((g) => g.tier));
      if (maxTier >= 4) lvl4++;
    }
    const guarantee = { lvl4, runs: 30, flag: w.itemFlags.shopGuaranteeTier };

    // 11) 太极纹：受伤攒盾，第二击先扣盾
    w.applyItem(byId("taiji_mark"));
    w.player.hp = w.player.maxHp;
    w.player.shield = 0;
    w.player.shieldT = 0;
    const hpFull = w.player.hp;
    w.damagePlayer(50);
    const shield1 = w.player.shield ?? 0;
    const hpT1 = w.player.hp;
    const firstDrop = hpFull - hpT1;
    w.damagePlayer(50);
    const shield2 = w.player.shield ?? 0;
    const hpT2 = w.player.hp;
    const taiji = { shield1, firstDrop, hpDrop: hpT1 - hpT2, shield2 };

    // 12) 镇纹：击退更远，被推开的敌人吃更多
    w.enemies = [];
    w.spawnAt(enemyId, w.player.x + 50, w.player.y);
    const eK = w.enemies[0];
    eK.kx = 0;
    eK.ky = 0;
    w.applyHit(eK, 20, false);
    const kb0 = Math.hypot(eK.kx, eK.ky);
    w.enemies = [];
    w.spawnAt(enemyId, w.player.x + 50, w.player.y);
    const eK2 = w.enemies[0];
    eK2.kx = 0;
    eK2.ky = 0;
    w.applyItem(byId("suppress_mark"));
    w.applyHit(eK2, 20, false);
    const kb1 = Math.hypot(eK2.kx, eK2.ky);
    // 还在飞的目标多吃 20%
    w.enemies = [];
    w.spawnAt(enemyId, w.player.x + 50, w.player.y);
    const eS = w.enemies[0];
    eS.kx = 120;
    eS.ky = 0;
    const hpS = eS.hp;
    w.applyHit(eS, 20, false);
    const dmgKnocked = hpS - eS.hp;
    const ePlain = (w.enemies = [], w.spawnAt(enemyId, w.player.x + 50, w.player.y), w.enemies[0]);
    ePlain.kx = 0;
    ePlain.ky = 0;
    const hpP = ePlain.hp;
    w.applyHit(ePlain, 20, false);
    const dmgPlain = hpP - ePlain.hp;
    const zhen = { kb0, kb1, dmgPlain, dmgKnocked };

    // 13) 阵纹：每劫开局送一枚虚阵
    w.applyItem(byId("array_mark"));
    w.startWave(3);
    const turretW3 = w.turrets.length;
    w.startWave(4);
    const turretW4 = w.turrets.length;
    const zhenMark = { turretW3, turretW4, power: w.itemFlags.turretPowerPct };

    // 14) 幻纹：闪避成功留下残影，妖物先扑它
    w.applyItem(byId("illusion_mark"));
    w.player.maxHp = 100000;
    w.player.hp = 100000;
    w.stats.dodge = 60;
    w.decoy = null;
    for (let i = 0; i < 60 && !w.decoy; i++) {
      w.player.iframes = 0;
      w.player.shield = 0;
      w.damagePlayer(10);
    }
    const decoy = w.decoy ? { x: w.decoy.x, y: w.decoy.y, t: w.decoy.t } : null;
    const illusion = { decoy, flag: w.itemFlags.afterimageOnDodge, taunt: w.itemFlags.tauntDuration };

    // 10) 换局清干净：道具 / 链接 / 订阅全撤
    w.startRun("qingshuang");
    w.update = () => {};
    const fresh = {
      held: w.heldItems.length,
      linked: w.linkedRules.length,
      flags: Object.keys(w.itemFlags).length,
      subs: w.bus.count("kill") + w.bus.count("hit") + w.bus.count("waveStart"),
    };

    return {
      mirror,
      mirrorAfterSlots,
      xuan,
      greed,
      heal,
      thunder,
      ls,
      revive,
      kinds,
      guarantee,
      taiji,
      zhen,
      zhenMark,
      illusion,
      fresh,
      enemyId,
    };
  },
  { defs, enemyId },
);

console.log(JSON.stringify(run, null, 1));

const fail = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

// 1) 配饰：5 + 3（6 窍 / 2）= 8 护甲
fail(run.mirror.held === 1 && run.mirror.linked === 1, "道具没进背包或链接没登记：" + JSON.stringify(run.mirror));
fail(run.mirror.armor === 8, "护心镜应给 8 护甲（5 + 6/2）：" + run.mirror.armor);
// 2) 灵窍涨到 10 → 护甲 5 + 5 = 10
fail(run.mirrorAfterSlots.slots === 10, "灵窍计数不对：" + run.mirrorAfterSlots.slots);
fail(run.mirrorAfterSlots.armor === 10, "链接没随灵窍上限重算：" + run.mirrorAfterSlots.armor);
// 3) 玄铁：3 件法宝 → +1 护甲
fail(run.xuan.armor === 3, "玄铁应 +3 护甲（2 固定 + 2 件法宝）：" + run.xuan.armor);
// 4) 贪纹：开关进 itemFlags，不污染属性
fail(run.greed.flag === 30, "贪纹 materialDropPct 没记进开关：" + run.greed.flag);
fail(run.greed.held === 3, "背包件数不对（护心镜/玄铁/贪纹）：" + run.greed.held);
fail(
  run.greed.killSubs === 0 && run.greed.hitSubs === 0,
  "贪纹走开关，不该挂回调：" + JSON.stringify(run.greed),
);
fail(run.heal.killSubs === 1, "噬纹该挂 1 个击杀订阅：" + run.heal.killSubs);
fail(
  run.greed.curse.debt === 1 && run.greed.curse.hpPct === -2,
  "贪纹业障没挂上（应 1 条、气血上限 -2%）：" + JSON.stringify(run.greed.curse),
);
// 5) 噬纹：回 3% 上限
fail(run.heal.after > run.heal.before, "噬纹击杀没回血：" + JSON.stringify(run.heal));
fail(Math.abs(run.heal.gain - 3) <= 1.01, "噬纹回血量不对（应为 3% 上限）：" + run.heal.gain);
// 6) 雷纹：第 4 次命中雷到第二只
fail(run.thunder.hits >= 4, "命中计数不对：" + run.thunder.hits);
fail(run.thunder.e2Lost > 0, "雷纹没劈到第二只：" + run.thunder.e2Lost);
// 7) 噬灵冷却
fail(run.ls.first > 0, "第一次命中该回血：" + run.ls.first);
fail(run.ls.second === 0, "0.1 秒内第二次命中不该再回血：" + run.ls.second);
// 8) 续命
fail(run.revive.hp === 50, "续命应回半血：" + run.revive.hp);
fail(run.revive.left === 0, "续命丹该耗尽：" + run.revive.left);
fail(run.revive.phase !== "dead", "续命后不该死：" + run.revive.phase);
// 9) 商店
fail((run.kinds.daoMark ?? 0) >= 3, "商店几乎不出道纹：" + JSON.stringify(run.kinds));
fail((run.kinds.accessory ?? 0) >= 3, "商店几乎不出配饰：" + JSON.stringify(run.kinds));
fail((run.kinds.weapon ?? 0) > 0, "商店不该没有法宝：" + JSON.stringify(run.kinds));
// 9b) 心魔镜保底
fail(run.guarantee.flag === 4, "心魔镜保底品阶没记进开关：" + run.guarantee.flag);
fail(
  run.guarantee.lvl4 === run.guarantee.runs,
  "心魔镜没保证每局都出四品：" + JSON.stringify(run.guarantee),
);
// 11) 太极纹
fail(run.taiji.shield1 > 0, "太极纹受伤没攒出护盾：" + JSON.stringify(run.taiji));
fail(
  run.taiji.hpDrop < run.taiji.firstDrop - 0.5,
  "第二击没被护盾吃掉一部分：" + JSON.stringify(run.taiji),
);
// 12) 镇纹
fail(run.zhen.kb1 > run.zhen.kb0 * 1.5, "镇纹没把击退推远：" + JSON.stringify(run.zhen));
fail(
  Math.abs(run.zhen.dmgKnocked / run.zhen.dmgPlain - 1.2) < 0.08,
  "镇纹对被推开的妖物该 +20%：" + JSON.stringify(run.zhen),
);
// 13) 阵纹
fail(run.zhenMark.power === 40, "阵纹强度没记进开关：" + run.zhenMark.power);
fail(
  run.zhenMark.turretW3 >= 1 && run.zhenMark.turretW4 >= 1,
  "阵纹没在每劫开局落阵眼：" + JSON.stringify(run.zhenMark),
);
// 14) 幻纹
fail(run.illusion.flag === 1 && run.illusion.taunt === 1, "幻纹开关没记上：" + JSON.stringify(run.illusion));
fail(!!run.illusion.decoy && run.illusion.decoy.t > 0.3, "闪避没留残影：" + JSON.stringify(run.illusion));
// 10) 换局
fail(
  run.fresh.held === 0 && run.fresh.linked === 0 && run.fresh.flags === 0 && run.fresh.subs === 0,
  "换局没清干净：" + JSON.stringify(run.fresh),
);

await browser.close();
console.log("PASS");
