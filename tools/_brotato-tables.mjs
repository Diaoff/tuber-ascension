import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const SRC = ".sim/brotato";
const pages = ["Waves", "Shop", "Materials", "Experience", "Endless_Mode", "Dangers"];
const browser = await chromium.launch();
const page = await browser.newPage();
const csv = (rows) =>
  rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");

for (const name of pages) {
  const file = path.resolve(SRC, `${name}.html`);
  await page.goto("file:///" + file.replace(/\\/g, "/"));
  const tables = await page.evaluate(() => {
    const out = [];
    for (const t of document.querySelectorAll("table")) {
      const rows = [];
      for (const tr of t.querySelectorAll("tr")) {
        const cells = [];
        for (const td of tr.querySelectorAll("th,td")) cells.push(td.innerText.replace(/\s+/g, " ").trim());
        if (cells.length) rows.push(cells);
      }
      if (rows.length > 1) out.push(rows);
    }
    return out;
  });
  fs.writeFileSync(path.resolve(SRC, `${name}.json`), JSON.stringify(tables), "utf8");
  console.log(`== ${name}: ${tables.length} 表`);
  tables.forEach((t, i) => {
    console.log(`  表${i}: ${t.length - 1} 行 × ${t[0].length} 列 | ${t[0].slice(0, 6).join(" / ")}`);
    fs.writeFileSync(path.join(SRC, `${name}-t${i}.csv`), csv(t), "utf8");
  });
}
await browser.close();
