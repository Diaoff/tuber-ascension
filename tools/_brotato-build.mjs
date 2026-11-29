import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const SRC = ".sim/brotato";
const OUT = "docs/brotato";
const DATA = path.join(OUT, "data");
fs.mkdirSync(DATA, { recursive: true });

const pages = [
  "Weapons",
  "Items",
  "Characters",
  "Stats",
  "Enemies",
  "Dangers",
  "Waves",
  "Shop",
  "Materials",
  "Experience",
  "Endless_Mode",
  "Achievements",
];

const browser = await chromium.launch();
const page = await browser.newPage();
const parsed = {};
const digest = [];

for (const name of pages) {
  const file = path.resolve(SRC, `${name}.html`);
  await page.goto("file:///" + file.replace(/\\/g, "/"));
  parsed[name] = await page.evaluate(() => {
    const tables = [];
    for (const t of document.querySelectorAll("table")) {
      const rows = [];
      for (const tr of t.querySelectorAll("tr")) {
        const cells = [];
        for (const td of tr.querySelectorAll("th,td")) {
          cells.push(td.innerText.replace(/\s+/g, " ").trim());
        }
        if (cells.length) rows.push(cells);
      }
      if (rows.length > 1) tables.push(rows);
    }
    return tables;
  });
  // 正文摘要：标题 + 段首
  const texts = await page.evaluate(() => {
    const out = [];
    const main = document.querySelector("#mw-content-text") || document.body;
    for (const el of main.querySelectorAll("h2, h3, h4, p, ul, li")) {
      if (el.tagName.startsWith("H")) {
        const t = el.innerText.replace(/\s+/g, " ").trim();
        if (t && !/^[0-9. ]+$/.test(t)) out.push({ k: "h", t });
        continue;
      }
      if (el.tagName === "LI" && el.parentElement && el.parentElement.tagName === "UL") {
        const t = el.innerText.replace(/\s+/g, " ").trim();
        if (t) out.push({ k: "li", t });
        continue;
      }
      if (el.tagName === "P") {
        const t = el.innerText.replace(/\s+/g, " ").trim();
        if (t.length > 40) out.push({ k: "p", t });
      }
    }
    return out;
  });
  digest.push({ page: name, texts });
}

// ---------------- CSV --------------
const csv = (rows) =>
  rows
    .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
    .join("\n");

const saveCsv = (name, rows) => {
  fs.writeFileSync(path.join(DATA, `${name}.csv`), csv(rows), "utf8");
  console.log(`${name}.csv  ${rows.length - 1} 行 × ${rows[0].length} 列`);
};

const W = parsed.Weapons;
saveCsv("weapons-melee", W[0]);
saveCsv("weapons-ranged", W[1]);
saveCsv("weapon-classes", W[2]);

const I = parsed.Items;
saveCsv("items", I[0]);
saveCsv("item-tags", I[1]);

const C = parsed.Characters;
saveCsv("characters", C[1]);
saveCsv("character-starting-gear", C[2]);

const S = parsed.Stats;
saveCsv("stats", S[1]);
saveCsv("stats-extra", S[2]);
saveCsv("stats-notes", S[3]);

const E = parsed.Enemies;
E.forEach((t, i) => saveCsv(`enemies-${i}`, t));

saveCsv("dangers", parsed.Dangers[0]);

// ---------------- digest --------------
let md = "# Brotato wiki 正文摘要（自动抽取）\n\n";
for (const d of digest) {
  md += `\n## ${d.page}\n\n`;
  let n = 0;
  for (const t of d.texts) {
    if (n > 1200) break;
    const s = t.k === "li" ? `- ${t.t.slice(0, 200)}` : t.k === "h" ? `\n### ${t.t}` : t.t.slice(0, 300);
    md += s + "\n";
    n += s.length;
  }
}
fs.writeFileSync(path.join(SRC, "_digest.md"), md, "utf8");
console.log("digest 字符数", md.length);

await browser.close();
