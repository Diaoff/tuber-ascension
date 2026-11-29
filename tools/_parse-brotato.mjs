import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const DIR = ".sim/brotato";
const browser = await chromium.launch();
const page = await browser.newPage();

for (const name of ["Weapons", "Items", "Characters", "Stats", "Dangers", "Enemies"]) {
  const file = path.resolve(DIR, `${name}.html`);
  await page.goto("file:///" + file.replace(/\\/g, "/"));
  const tables = await page.evaluate(() => {
    const out = [];
    for (const t of document.querySelectorAll("table")) {
      const rows = [];
      for (const tr of t.querySelectorAll("tr")) {
        const cells = [];
        for (const td of tr.querySelectorAll("th,td")) {
          const txt = td.innerText.replace(/\s+/g, " ").trim();
          cells.push(txt);
        }
        if (cells.length) rows.push(cells);
      }
      if (rows.length) out.push(rows);
    }
    return out;
  });
  fs.writeFileSync(path.resolve(DIR, `${name}.json`), JSON.stringify(tables, null, 0), "utf8");
  console.log(`== ${name}: ${tables.length} 张表`);
  tables.slice(0, 6).forEach((t, i) => {
    console.log(`  表${i}: ${t.length} 行 × ${t[0].length} 列 | 头: ${t[0].slice(0, 8).join(" | ")}`);
  });
}

await browser.close();
