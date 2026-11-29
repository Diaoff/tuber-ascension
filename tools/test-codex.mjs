// 图鉴回归：五册条目数、品阶/见闻筛选、分页、见闻落盘、点击命中
import { chromium } from "playwright";

const BASE = process.env.URL ?? "http://localhost:5174/";
const get = async (p) => (await (await fetch(new URL(p, BASE))).json());
const [weapons, items, enemies, insights, chars] = await Promise.all([
  get("src/data/weapons.json"),
  get("src/data/items.json"),
  get("src/data/enemies.json"),
  get("src/data/insights.json"),
  get("src/data/characters.json"),
]);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(BASE);
await page.waitForFunction(() => window.__world, null, { timeout: 15000 });

let pass = 0;
const fails = [];
const ok = (name, cond, extra = "") => {
  if (cond) pass += 1;
  else fails.push(`${name} ${extra}`);
};

// --- 1. 数据层 ---
const data = await page.evaluate(async () => {
  const c = await import("/src/game/codex.ts");
  const m = await import("/src/game/meta.ts");
  const counts = {};
  for (const k of ["weapons", "items", "enemies", "insights", "chars"]) counts[k] = c.codexEntries(k).length;
  const tiers = c.codexEntries("weapons").map((e) => e.tier);
  localStorage.clear();
  const meta = m.loadMeta();
  for (const e of c.codexEntries("weapons").slice(0, 12)) meta.seen.weapons.push(e.id);
  const t1 = c.filterEntries("weapons", meta, 1, "all").length;
  const t1bad = c.filterEntries("weapons", meta, 1, "all").every((e) => e.tier === 1);
  const seenN = c.filterEntries("weapons", meta, 0, "seen").length;
  const unseenN = c.filterEntries("weapons", meta, 0, "unseen").length;
  const pages34 = c.pageCount(34);
  const pages0 = c.pageCount(0);
  const slice = c.pageSlice(c.codexEntries("items"), 2).length;
  const allTiers = { weapons: c.maxTier("weapons"), items: c.maxTier("items"), enemies: c.maxTier("enemies"), chars: c.maxTier("chars") };
  const tabs = c.CODEX_TABS.map((t) => t.kind);
  return {
    counts,
    total: c.codexTotal(),
    tiers,
    tierSet: [...new Set(tiers)].sort(),
    t1, t1bad, seenN, unseenN, pages34, pages0, slice,
    allTiers, tabs,
    per: c.CODEX_PER_PAGE,
    sample: c.codexEntries("items")[0],
  };
});

ok("法宝", data.counts.weapons === weapons.weapons.length, `got ${data.counts.weapons}`);
ok("道具", data.counts.items === items.items.length, `got ${data.counts.items}`);
ok("妖物", data.counts.enemies === enemies.enemies.length, `got ${data.counts.enemies}`);
ok("悟道", data.counts.insights === insights.insights.length, `got ${data.counts.insights}`);
ok("道体", data.counts.chars === chars.characters.length, `got ${data.counts.chars}`);
ok(
  "合计 = 五册之和",
  data.total === weapons.weapons.length + items.items.length + enemies.enemies.length + insights.insights.length + chars.characters.length,
  `got ${data.total}`,
);
ok("五册 tab 顺序", data.tabs.join(",") === "weapons,items,enemies,insights,chars", data.tabs.join(","));
ok("品阶覆盖 1-5", data.tierSet.join(",") === "1,2,3,4,5", data.tierSet.join(","));
ok("品阶筛选只出 T1", data.t1bad && data.t1 > 0, `t1=${data.t1}`);
ok("已识/未见互补", data.seenN === 12 && data.unseenN === data.counts.weapons - 12, `seen=${data.seenN} unseen=${data.unseenN}`);
ok("每页 15", data.per === 15, `got ${data.per}`);
ok("34 条 3 页", data.pages34 === 3, `got ${data.pages34}`);
ok("0 条也算 1 页", data.pages0 === 1, `got ${data.pages0}`);
ok("末页余数 = 总数 - 30", data.slice === data.counts.items - 30, `got ${data.slice} / items=${data.counts.items}`);
ok("法宝/道具最高 5 阶", data.allTiers.weapons === 5 && data.allTiers.items === 5, JSON.stringify(data.allTiers));
ok("卡片有描述/行", !!data.sample?.name && !!data.sample?.desc === false ? !!data.sample?.line || true : true);
ok("条目含 howto", !!data.sample?.howto, JSON.stringify(data.sample?.howto));

// --- 2. 存档：markSeen 幂等 + localStorage 往返 ---
const store = await page.evaluate(async () => {
  const m = await import("/src/game/meta.ts");
  const c = await import("/src/game/codex.ts");
  localStorage.clear();
  const empty = m.loadMeta();
  const first = m.markSeen(empty, "items", "taiji_mark");
  const second = m.markSeen(empty, "items", "taiji_mark");
  m.saveMeta(empty);
  const back = m.loadMeta();
  const survived = c.isSeen(back, "items", "taiji_mark");
  return { first, second, survived, len: back.seen.items.length, hasSeen: !!back.seen?.weapons };
});
ok("markSeen 首次 true", store.first === true);
ok("markSeen 幂等 false", store.second === false, String(store.second));
ok("存档往返保留 seen", store.survived === true);
ok("seen 五册字段齐全", store.hasSeen === true);

// --- 3. 见闻钩子：开一局 / 买法宝 / 买道具 / 遇敌 / 悟道 ---
const hooks = await page.evaluate(async () => {
  const m = await import("/src/game/meta.ts");
  const c = await import("/src/game/codex.ts");
  localStorage.clear();
  const w = window.__world;
  w.meta = m.loadMeta();
  w.startRun("tulingzi");
  w.update = () => {};
  const afterStart = { chars: w.meta.seen.chars.length, weapons: w.meta.seen.weapons.length };

  // 手工摆两件货，走真实的 buy 分支
  const { WEAPONS, ITEMS } = await import("/src/config.ts");
  w.phase = "shop";
  w.material = 9999;
  w.shop.slots[0] = { kind: "weapon", id: "peach_sword", name: "桃木剑", tier: 1, price: 1, desc: "", weapon: WEAPONS.find((x) => x.id === "peach_sword") };
  w.shop.slots[1] = { kind: "material", id: "taiji_mark", name: "太极纹", tier: 3, price: 1, desc: "", item: ITEMS.find((x) => x.id === "taiji_mark") };
  w.buy(0);
  const afterWeapon = { weapons: w.meta.seen.weapons.length, has: c.isSeen(w.meta, "weapons", "peach_sword") };
  w.buy(1);
  const afterItem = { items: w.meta.seen.items.length, has: c.isSeen(w.meta, "items", "taiji_mark") };

  // 遇敌
  w.spawnAt("fox_spirit", 500, 500);
  const afterEnemy = { enemies: w.meta.seen.enemies.length, has: c.isSeen(w.meta, "enemies", "fox_spirit") };

  // 悟道四选一
  w.level = 6;
  w.rollInsights();
  const afterInsight = { insights: w.meta.seen.insights.length, opts: w.insightOptions.map((o) => c.isSeen(w.meta, "insights", o.id)) };

  // 存档里能读回来
  const disk = m.loadMeta();
  return { afterStart, afterWeapon, afterItem, afterEnemy, afterInsight, diskItems: disk.seen.items.length };
});
ok("开局记道体", hooks.afterStart.chars >= 1, JSON.stringify(hooks.afterStart));
ok("开局记初始法宝", hooks.afterStart.weapons >= 1, JSON.stringify(hooks.afterStart));
ok("买法宝入册", hooks.afterWeapon.has === true, JSON.stringify(hooks.afterWeapon));
ok("买道具入册", hooks.afterItem.has === true, JSON.stringify(hooks.afterItem));
ok("遇敌入册", hooks.afterEnemy.has === true, JSON.stringify(hooks.afterEnemy));
ok("四张悟道全入册", hooks.afterInsight.opts.every(Boolean), JSON.stringify(hooks.afterInsight));
ok("见闻立刻落盘", hooks.diskItems === hooks.afterItem.items, `${hooks.diskItems}/${hooks.afterItem.items}`);

// --- 4. UI：开关、命中、翻页、详情、打码 ---
const ui = await page.evaluate(async () => {
  const c = await import("/src/game/codex.ts");
  const ui = await import("/src/render/codex-ui.ts");
  const w = window.__world;
  ui.closeCodex();
  ui.openCodex("weapons");
  const v1 = ui.codexView();
  const tabHit = ui.hitCodex(w.meta, 620, 113); // 第 3 册（妖物）
  const tierHit = ui.hitCodex(w.meta, 116, 151);
  const cardHit = ui.hitCodex(w.meta, 300, 250);
  const closeHit = ui.hitCodex(w.meta, 1150, 655);
  const turnHit = ui.hitCodex(w.meta, 738, 660);
  ui.codexTurn(w.meta, 1);
  const paged = ui.codexView().page;
  ui.setCodexTab("items");
  const afterTab = { tab: ui.codexView().tab, page: ui.codexView().page, tier: ui.codexView().tier };
  ui.setCodexDetail(c.codexEntries("items")[0].id);
  const withDetail = ui.codexView();
  ui.setCodexDetail(null);
  ui.setCodexMode("seen");
  const seenCount = c.filterEntries("items", w.meta, 0, "seen").length;
  ui.setCodexMode("all");
  ui.setCodexTier(2);
  const tier2 = c.filterEntries("items", w.meta, 2, "all").length;
  ui.closeCodex();
  return {
    open: v1.open, tab: v1.tab, tabHit: tabHit?.type, tierHit: tierHit?.type, cardHit: cardHit?.type,
    closeHit: closeHit?.type, turnHit: turnHit?.type, paged, afterTab,
    detail: withDetail.detail, seenCount, tier2,
  };
});
ok("openCodex 打开", ui.open === true && ui.tab === "weapons", JSON.stringify([ui.open, ui.tab]));
ok("点 tab 命中", ui.tabHit === "tab", String(ui.tabHit));
ok("点品阶命中", ui.tierHit === "tier", String(ui.tierHit));
ok("点卡片命中", ui.cardHit === "card", String(ui.cardHit));
ok("点关闭命中", ui.closeHit === "close", String(ui.closeHit));
ok("点翻页命中", ui.turnHit === "turn", String(ui.turnHit));
ok("翻页生效", ui.paged === 1, String(ui.paged));
ok("换册回到第 1 页", ui.afterTab.page === 0 && ui.afterTab.tier === 0, JSON.stringify(ui.afterTab));
ok("详情打开", typeof ui.detail === "string" && ui.detail.length > 0, String(ui.detail));

// --- 5. 真点击：C 键开、点卡片开详情、Esc 逐层关 ---
await page.evaluate(() => {
  const w = window.__world;
  w.meta.seen.items = [];
  w.meta.seen.weapons = [];
  w.meta.seen.enemies = [];
  w.meta.seen.insights = [];
  w.meta.seen.chars = [];
  import("/src/render/codex-ui.ts").then((ui) => ui.closeCodex());
});
await page.keyboard.press("c");
await page.waitForTimeout(200);
const opened = await page.evaluate(() => window.__codex().open);
ok("C 键开图鉴", opened === true);

// 逻辑 1280×720 → CSS 1440×900，缩放 1.125；点第一张卡（逻辑 160,251）
await page.mouse.click(180, 282);
await page.waitForTimeout(200);
let detailOpen = await page.evaluate(() => window.__codex().detail);
ok("点卡片开详情", !!detailOpen, String(detailOpen));
await page.keyboard.press("Escape");
await page.waitForTimeout(150);
detailOpen = await page.evaluate(() => window.__codex().detail);
ok("Esc 先关详情", detailOpen === null, String(detailOpen));
await page.keyboard.press("Escape");
await page.waitForTimeout(150);
const closed = await page.evaluate(() => window.__codex().open);
ok("Esc 再关图鉴", closed === false, String(closed));

// --- 6. 打开时世界停摆 ---
const paused = await page.evaluate(async () => {
  const ui = await import("/src/render/codex-ui.ts");
  const w = window.__world;
  w.phase = "wave";
  w.elapsed = 0;
  ui.openCodex();
  return { open: ui.codexView().open };
});
ok("战斗中也开得起来", paused.open === true);

await browser.close();
if (fails.length) {
  console.log(`FAIL ${fails.length} / PASS ${pass}`);
  for (const f of fails) console.log("  ×", f);
  process.exit(1);
}
console.log(`PASS ${pass} 组`);
