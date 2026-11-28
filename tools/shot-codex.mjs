// 图鉴截图：五册 + 已识/待录混排 / 详情面板
import { chromium } from "playwright";

const BASE = process.env.URL ?? "http://localhost:5174/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(BASE);
await page.waitForFunction(() => window.__world, null, { timeout: 15000 });

await page.evaluate(async () => {
  const m = await import("/src/game/meta.ts");
  const c = await import("/src/game/codex.ts");
  localStorage.clear();
  const w = window.__world;
  w.update = () => {};
  w.meta = m.loadMeta();
  // 造一份"识得一半"的存档：每册记前 60%
  for (const kind of ["weapons", "items", "enemies", "insights", "chars"]) {
    const list = c.codexEntries(kind);
    // 散着识：每 5 条记 3 条，翻页时已识/待录混排
    for (let i = 0; i < list.length; i++) if (i % 5 < 3) m.markSeen(w.meta, kind, list[i].id);
  }
  m.saveMeta(w.meta);
  window.__openCodex("items");
});

await page.waitForTimeout(500);
await page.screenshot({ path: "docs/m19-codex.png" });

// 点第一张卡开详情（逻辑 160,251 → CSS 180,282）
await page.mouse.click(180, 282);
await page.waitForTimeout(300);
await page.screenshot({ path: "docs/m19-codex-detail.png" });

await browser.close();
console.log("docs/m19-codex.png / docs/m19-codex-detail.png");
